/**
 * payment.js — Korean Saju 결제 어댑터 (USD · 테스트 모드 기본)
 *
 * 지금은 'test' 모드다 — 실제 청구 없이 바로 열람되고, 열람 기록에 mode:'test' 로 남는다.
 *   - 단건 $2.99 (299 cents) / 3개 묶음 $6.99 (699 cents)
 *
 * 실결제 경로 (2026-12-18 조사 반영, docs/global_launch_and_promo_plan.md 참고)
 *   1순위  provider:'paypal' — PayPal Business (KR) + 포트원 PayPal SPB(Smart Payment Button)
 *     · 수수료: 한국 계정 해외 상용거래 4.40% + $0.30 USD (소액결제 승인 시 디지털 상품 5.50% + $0.05)
 *     · 판매자·구매자 모두 한국 PayPal 계정이면 결제 불가 → 해외 고객 전용 상품
 *     · KRW 결제 불가(USD 그대로), 포트원 이용료는 월 순거래액 5,000만원 미만 무료
 *   2순위 자리(slot)  provider:'paddle' — Paddle AUP 제14호(pseudo-science: fortune-telling)로
 *     한국 사주·운세 서비스는 판매 불가. 코드 자리만 남겨 두고 기본 provider 에서는 뺐다.
 *
 * 실결제 전환 체크리스트
 *   1) PAYMENT_CONFIG.mode = 'live'
 *   2) provider 'paypal': PAYMENT_CONFIG.paypal.impKey(포트원 V1 가맹점 식별코드) ·
 *      PAYMENT_CONFIG.paypal.channelKey('paypal_v2' 채널의 채널키) 를 채운다
 *   3) PAYMENT_CONFIG.confirmEndpoint 에 서버(Cloudflare Worker) 검증 URL 을 넣는다
 *      — 서버는 포트원 REST API(GET /payments/{imp_uid})로 status === 'paid' · amount · currency ·
 *        merchant_uid 를 재검증한 뒤 { ok:true, status:'paid', paymentId, orderId, amountCents, currency } 를 돌려준다.
 *   4) 서버 검증이 성공한 경우에만 unlock 을 연다 — 클라이언트만으로 결제를 신뢰하지 않는다.
 *      (Worker 참고 구현: docs/payment_confirm_worker_reference.js)
 *
 * ⚠️ 테스트 모드에서도 열람 기록은 실제와 같은 저장소에 남는다(mode:'test' 표시).
 */

export const PAYMENT_CONFIG = {
  mode: 'test', // 'test' | 'live'
  currency: 'USD',
  priceCents: 299, // $2.99
  bundleCents: 699, // $6.99
  bundleSize: 3,
  businessName: 'kaliquest',
  provider: 'paypal', // 'paypal' (PortOne PayPal SPB — recommended) | 'paddle' (slot only; Paddle AUP §14 blocks fortune-telling)
  confirmEndpoint: '', // e.g. 'https://saju500-ai.halfmoonface77.workers.dev/payments/confirm' — server/Worker verification
  paypal: {
    impKey: '', // PortOne V1 가맹점 식별코드 — IMP.init(impKey)
    channelKey: '', // PortOne 'paypal_v2' 채널 키 (포트원 콘솔 > 결제연동 > 채널관리)
    pg: 'paypal_v2',
    sdkUrl: 'https://cdn.iamport.kr/v1/iamport.js',
  },
  paddle: {
    clientToken: '', // 공개 가능한 클라이언트 토큰
    environment: 'sandbox', // 'sandbox' | 'production'
    priceIdSingle: '',
    priceIdBundle: '',
    sdkUrl: 'https://cdn.paddle.com/paddle/v2/paddle.js',
  },
};

/** 상품(SKU) 정의 — 단건 $2.99 · 3개 묶음 $6.99 */
export const SKUS = {
  single: { id: 'single', kind: 'single', amountCents: 299, bundleSize: 1, label: 'One reading' },
  bundle: { id: 'bundle', kind: 'bundle', amountCents: 699, bundleSize: 3, label: '3-reading bundle' },
};

export function skuFor({ bundle = false } = {}) {
  return bundle ? SKUS.bundle : SKUS.single;
}

const STORAGE_KEY = 'koreansaju.unlocks.v1';
const PENDING_KEY = 'koreansaju.pendingPayment.v1';
const scriptPromises = {};

export function isTestMode() {
  return PAYMENT_CONFIG.mode !== 'live';
}

/** 299 → '$2.99' */
export function formatUsd(cents) {
  return `$${(Number(cents) / 100).toFixed(2)}`;
}

export function singlePrice() {
  return formatUsd(PAYMENT_CONFIG.priceCents);
}
export function bundlePrice() {
  return formatUsd(PAYMENT_CONFIG.bundleCents);
}

/** 질문 id 목록을 중복 없이 정리한다 */
export function normalizeProductIds(productIds) {
  const list = Array.isArray(productIds) ? productIds : productIds == null ? [] : [productIds];
  return [...new Set(list.map((x) => String(x || '').trim()).filter(Boolean))];
}

/** 상품 목록의 정가(센트) — 1개는 단건, 여러 개는 묶음 가격 */
export function expectedAmountCents(productIds) {
  const ids = normalizeProductIds(productIds);
  return ids.length > 1 ? PAYMENT_CONFIG.bundleCents : PAYMENT_CONFIG.priceCents;
}

function readUnlocks() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function writeUnlocks(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* 저장 불가(사생활 모드 등) — 세션 내 열람만 허용 */
  }
}

export function makeOrderId(productId) {
  const rand =
    (typeof crypto !== 'undefined' && crypto.randomUUID && crypto.randomUUID().replace(/-/g, '').slice(0, 12)) ||
    Math.random().toString(36).slice(2, 14);
  return `ksaju-${productId}-${Date.now()}-${rand}`;
}

/** 이미 열람한 질문인지 */
export function hasUnlock(sajuKey, productId) {
  const all = readUnlocks();
  return Boolean(all[sajuKey] && all[sajuKey][productId]);
}

export function getUnlock(sajuKey, productId) {
  const all = readUnlocks();
  return (all[sajuKey] && all[sajuKey][productId]) || null;
}

export function saveUnlock(sajuKey, productId, record) {
  const all = readUnlocks();
  all[sajuKey] = all[sajuKey] || {};
  all[sajuKey][productId] = record;
  writeUnlocks(all);
}

export function clearUnlocks() {
  writeUnlocks({});
}

/* ───────────────────────── 미결제 주문 (모바일 리다이렉트 복귀용) ───────────────────────── */

export function savePendingOrder(order) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ ...order, at: new Date().toISOString() }));
  } catch {
    /* 저장 불가 환경 무시 */
  }
}

export function readPendingOrder() {
  try {
    const v = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
    return v && v.orderId ? v : null;
  } catch {
    return null;
  }
}

export function clearPendingOrder() {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* 무시 */
  }
}

/* ───────────────────────── 결제 요청 ───────────────────────── */

/**
 * 단건 결제 ($2.99)
 * @returns {Promise<{ok:boolean, mode:string, paymentId?:string, orderId:string, amountCents:number, error?:string}>}
 */
export async function requestPayment({ productId, productName, sajuKey }) {
  const orderId = makeOrderId(productId);
  const amountCents = PAYMENT_CONFIG.priceCents;

  if (isTestMode()) {
    await new Promise((r) => setTimeout(r, 650));
    const record = {
      productId,
      productName,
      amountCents,
      currency: PAYMENT_CONFIG.currency,
      orderId,
      paymentId: `test_${orderId}`,
      mode: 'test',
      paidAt: new Date().toISOString(),
    };
    saveUnlock(sajuKey, productId, record);
    return { ok: true, mode: 'test', paymentId: record.paymentId, orderId, amountCents };
  }

  try {
    return await startLiveCheckout({
      productIds: [productId],
      amountCents,
      orderId,
      productName,
      bundle: false,
      sajuKey,
    });
  } catch (e) {
    return { ok: false, mode: 'live', orderId, amountCents, error: (e && e.message) || 'Could not start checkout.' };
  }
}

/**
 * 3개 묶음 결제 ($6.99) — 고른 3개를 한 주문으로 결제하고 열람 잠금을 한 번에 푼다.
 * 상품 3개 각각에 열람 기록을 남기므로, 묶음으로 산 뒤에도 단건 구매와 똑같이 동작한다.
 */
export async function requestBundlePayment({ productIds, sajuKey, productNames }) {
  const amountCents = PAYMENT_CONFIG.bundleCents;
  const ids = normalizeProductIds(productIds);
  const orderId = makeOrderId('bundle');
  if (ids.length !== PAYMENT_CONFIG.bundleSize) {
    return { ok: false, mode: isTestMode() ? 'test' : 'live', orderId, amountCents, error: `A bundle needs exactly ${PAYMENT_CONFIG.bundleSize} questions.` };
  }
  const already = ids.filter((id) => hasUnlock(sajuKey, id));
  if (already.length) {
    return { ok: false, mode: isTestMode() ? 'test' : 'live', orderId, amountCents, error: 'One of the selected questions is already unlocked.' };
  }

  if (isTestMode()) {
    await new Promise((r) => setTimeout(r, 650));
    const paymentId = `test_${orderId}`;
    saveBundleUnlocks(sajuKey, ids, { orderId, amountCents, paymentId, mode: 'test', productNames });
    return { ok: true, mode: 'test', paymentId, orderId, amountCents, productIds: ids };
  }

  try {
    return await startLiveCheckout({
      productIds: ids,
      amountCents,
      orderId,
      productName: `Korean Saju · 3-question bundle`,
      bundle: true,
      sajuKey,
      productNames,
    });
  } catch (e) {
    return { ok: false, mode: 'live', orderId, amountCents, error: (e && e.message) || 'Could not start checkout.' };
  }
}

/** 묶음으로 열린 상품 3개에 열람 기록을 같이 남긴다 */
export function saveBundleUnlocks(sajuKey, productIds, { orderId, amountCents, paymentId, mode, productNames }) {
  const share = Math.round(amountCents / productIds.length);
  productIds.forEach((id) => {
    saveUnlock(sajuKey, id, {
      productId: id,
      productName: (productNames && productNames[id]) || `Korean Saju · ${id}`,
      amountCents: share,
      bundle: true,
      bundleSize: productIds.length,
      bundleCents: amountCents,
      bundleProducts: [...productIds],
      orderId,
      paymentId,
      mode,
      paidAt: new Date().toISOString(),
    });
  });
}

/* ───────────────────────── 실결제 어댑터 ───────────────────────── */

/** 외부 SDK 스크립트를 한 번만 불러온다 */
export function loadScript(src) {
  if (typeof document === 'undefined') return Promise.reject(new Error('No browser document available.'));
  if (scriptPromises[src]) return scriptPromises[src];
  scriptPromises[src] = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-paid-sdk="${src}"]`);
    if (existing && (existing.dataset.loaded === '1' || globalThis.IMP || globalThis.Paddle)) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.dataset.paidSdk = src;
    s.onload = () => {
      s.dataset.loaded = '1';
      resolve();
    };
    s.onerror = () => {
      delete scriptPromises[src];
      reject(new Error('Could not load the payment SDK.'));
    };
    (document.head || document.documentElement).appendChild(s);
  });
  return scriptPromises[src];
}

/**
 * 포트원 PayPal SPB 결제 요청 데이터 (순수 함수 — 테스트 대상).
 * 금액은 센트가 아니라 USD 달러 단위(2.99 / 6.99)로 보낸다.
 */
export function buildPortOnePayPalRequest({ orderId, amountCents, productName, productIds, sajuKey, channelKey, mRedirectUrl }) {
  const request = {
    channelKey: channelKey || PAYMENT_CONFIG.paypal.channelKey,
    pg: PAYMENT_CONFIG.paypal.pg || 'paypal_v2',
    pay_method: 'paypal',
    merchant_uid: orderId,
    name: productName || 'Korean Saju reading',
    amount: Math.round(Number(amountCents)) / 100,
    currency: PAYMENT_CONFIG.currency || 'USD',
    custom_data: { productIds: normalizeProductIds(productIds), sajuKey: sajuKey || '' },
  };
  if (mRedirectUrl) request.m_redirect_url = mRedirectUrl;
  return request;
}

/** Paddle Checkout.open 옵션 (slot — Paddle AUP §14 로 실제 사용 불가) */
export function buildPaddleCheckoutOptions({ orderId, productIds, sajuKey, priceId, bundle, successUrl }) {
  return {
    items: [{ priceId, quantity: 1 }],
    customData: { orderId, productIds: normalizeProductIds(productIds), sajuKey: sajuKey || '', bundle: !!bundle },
    settings: { displayMode: 'overlay', locale: 'en', ...(successUrl ? { successUrl } : {}) },
  };
}

/**
 * 서버(Worker) 결제 검증 응답을 클라이언트에서 한 번 더 대조한다 (순수 함수).
 * 서버가 ok:true 라고 해도 주문번호·금액·통화가 이번 구매와 다르면 열지 않는다.
 */
export function verifyConfirmation(payload, expected = {}) {
  if (!payload || payload.ok !== true) {
    return { ok: false, error: (payload && payload.error) || 'Payment could not be verified.' };
  }
  const status = String(payload.status || '').toLowerCase();
  if (status && status !== 'paid' && status !== 'succeeded') {
    return { ok: false, error: `Payment is not complete yet (status: ${status}).` };
  }
  if (payload.orderId && expected.orderId && String(payload.orderId) !== String(expected.orderId)) {
    return { ok: false, error: 'The confirmed order does not match this purchase.' };
  }
  const paid = Number(payload.amountCents);
  if (!Number.isFinite(paid) || paid !== Number(expected.amountCents)) {
    return { ok: false, error: 'The paid amount does not match the product price.' };
  }
  if (payload.currency && String(payload.currency).toUpperCase() !== (PAYMENT_CONFIG.currency || 'USD')) {
    return { ok: false, error: 'The paid currency does not match the product currency.' };
  }
  return { ok: true };
}

/**
 * 실결제 시작 — provider 별 어댑터로 넘긴다.
 * - paypal: 시트에 렌더된 `.portone-ui-container[data-portone-ui-type="paypal-spb"]` 안에 PayPal 버튼을 붙인다.
 * - paddle: 오버레이 체크아웃을 연다(slot — AUP 로 사용 불가).
 */
async function startLiveCheckout(order) {
  if (!PAYMENT_CONFIG.confirmEndpoint) throw new Error('Payment verification endpoint is not configured.');
  const provider = PAYMENT_CONFIG.provider;
  if (provider === 'paypal') {
    const container =
      typeof document !== 'undefined'
        ? document.querySelector('.portone-ui-container[data-portone-ui-type="paypal-spb"]')
        : null;
    if (!container) throw new Error('Open the payment sheet so the PayPal button can be shown.');
    return await mountPayPalButton({ container, ...order });
  }
  if (provider === 'paddle') return await openPaddleCheckout(order);
  throw new Error(`Unknown payment provider: ${provider}`);
}

/**
 * PayPal SPB 버튼을 컨테이너에 렌더하고, 결제 → 서버 검증이 끝나면 열람 잠금을 연다.
 * 포트원 V1 SDK: IMP.init(impKey) → IMP.loadUI('paypal-spb', 요청데이터, 콜백)
 */
export async function mountPayPalButton({
  container,
  productIds,
  amountCents,
  orderId,
  productName,
  productNames,
  sajuKey,
  onStatus,
}) {
  const cfg = PAYMENT_CONFIG.paypal || {};
  if (!cfg.impKey) throw new Error('PortOne merchant ID (impKey) is not configured yet.');
  if (!cfg.channelKey) throw new Error('PortOne PayPal channel key is not configured yet.');
  await loadScript(cfg.sdkUrl || 'https://cdn.iamport.kr/v1/iamport.js');
  const IMP = globalThis.IMP;
  if (!IMP || typeof IMP.init !== 'function' || typeof IMP.loadUI !== 'function') {
    throw new Error('PortOne SDK did not load.');
  }
  const ids = normalizeProductIds(productIds);
  IMP.init(cfg.impKey);
  const redirectUrl =
    typeof location !== 'undefined' ? `${location.origin}${location.pathname}?payment=return${location.hash || ''}` : undefined;
  const request = buildPortOnePayPalRequest({
    orderId,
    amountCents,
    productName,
    productIds: ids,
    sajuKey,
    channelKey: cfg.channelKey,
    mRedirectUrl: redirectUrl,
  });
  savePendingOrder({ orderId, productIds: ids, amountCents, productName, productNames, sajuKey, provider: 'paypal' });
  if (typeof onStatus === 'function') onStatus('ready');
  return await new Promise((resolve) => {
    IMP.loadUI('paypal-spb', request, async (response) => {
      if (!response || response.error_msg || !response.imp_uid) {
        clearPendingOrder();
        resolve({
          ok: false,
          mode: 'live',
          orderId,
          amountCents,
          error: (response && response.error_msg) || 'PayPal checkout was cancelled or failed.',
        });
        return;
      }
      if (typeof onStatus === 'function') onStatus('verifying');
      const res = await confirmLivePayment({
        sajuKey,
        productIds: ids,
        orderId,
        amountCents,
        paymentId: response.imp_uid,
        productNames,
      });
      if (res.ok) clearPendingOrder();
      resolve({ ...res, mode: 'live', orderId, amountCents, paymentId: response.imp_uid });
    });
  });
}

/** Paddle 오버레이 체크아웃 (slot — Paddle AUP §14 로 사주 서비스는 승인되지 않는다) */
export async function openPaddleCheckout({ productIds, amountCents, orderId, productName, bundle, sajuKey, onStatus }) {
  const cfg = PAYMENT_CONFIG.paddle || {};
  if (!cfg.clientToken) throw new Error('Paddle client token is not configured yet.');
  const priceId = bundle ? cfg.priceIdBundle : cfg.priceIdSingle;
  if (!priceId) throw new Error('Paddle price ID is not configured yet.');
  await loadScript(cfg.sdkUrl || 'https://cdn.paddle.com/paddle/v2/paddle.js');
  const Paddle = globalThis.Paddle;
  if (!Paddle) throw new Error('Paddle.js did not load.');
  if (cfg.environment !== 'production' && Paddle.Environment && typeof Paddle.Environment.set === 'function') {
    Paddle.Environment.set('sandbox');
  }
  const ids = normalizeProductIds(productIds);
  if (typeof onStatus === 'function') onStatus('ready');
  return await new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve({ ...result, mode: 'live', orderId, amountCents });
    };
    const handleEvent = async (ev) => {
      const name = ev && (ev.name || ev.type);
      if (name === 'checkout.completed') {
        const data = ev.data || {};
        const transactionId = data.transaction_id || data.transactionId || (data.transaction && data.transaction.id) || '';
        if (typeof onStatus === 'function') onStatus('verifying');
        const res = await confirmLivePayment({
          sajuKey,
          productIds: ids,
          orderId,
          amountCents,
          paymentId: transactionId,
          productNames: undefined,
        });
        finish({ ...res, paymentId: transactionId });
      } else if (name === 'checkout.closed' || name === 'checkout.error') {
        finish({ ok: false, error: name === 'checkout.error' ? 'Paddle checkout error.' : 'Checkout was closed.' });
      }
    };
    if (typeof Paddle.Initialize === 'function') {
      Paddle.Initialize({ token: cfg.clientToken, eventCallback: handleEvent });
    }
    Paddle.Checkout.open(
      buildPaddleCheckoutOptions({ orderId, productIds: ids, sajuKey, priceId, bundle }),
    );
  });
}

/**
 * 실결제 성공 뒤 서버(Worker) 검증을 거쳐 열람 잠금을 연다.
 * confirmEndpoint 는 { provider, paymentId, orderId, productIds, amountCents, currency } 를 받아
 * 결제 상태를 되돌려준다. 서버 응답은 verifyConfirmation 으로 한 번 더 대조한다.
 */
export async function confirmLivePayment({ sajuKey, productIds, orderId, amountCents, paymentId, productNames }) {
  if (!PAYMENT_CONFIG.confirmEndpoint) return { ok: false, error: 'Payment verification endpoint is not configured.' };
  const ids = normalizeProductIds(productIds);
  const expectedCents = ids.length > 1 ? PAYMENT_CONFIG.bundleCents : PAYMENT_CONFIG.priceCents;
  if (Number.isFinite(Number(amountCents)) && Number(amountCents) !== expectedCents) {
    return { ok: false, error: 'The paid amount does not match the product price.' };
  }
  if (!paymentId) return { ok: false, error: 'Missing payment ID — nothing to verify.' };

  let data;
  try {
    const res = await fetch(PAYMENT_CONFIG.confirmEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: PAYMENT_CONFIG.provider,
        paymentId,
        orderId,
        productIds: ids,
        amountCents: expectedCents,
        currency: PAYMENT_CONFIG.currency,
      }),
    });
    data = await res.json().catch(() => null);
  } catch (e) {
    return { ok: false, error: 'Could not reach the payment verification server.' };
  }
  const check = verifyConfirmation(data, { orderId, amountCents: expectedCents, productIds: ids });
  if (!check.ok) return check;

  const verifiedId = (data && data.paymentId) || paymentId;
  if (ids.length > 1) {
    saveBundleUnlocks(sajuKey, ids, {
      orderId,
      amountCents: expectedCents,
      paymentId: verifiedId,
      mode: 'live',
      productNames,
    });
  } else {
    saveUnlock(sajuKey, ids[0], {
      productId: ids[0],
      productName: (productNames && productNames[ids[0]]) || undefined,
      amountCents: expectedCents,
      currency: PAYMENT_CONFIG.currency,
      orderId,
      paymentId: verifiedId,
      mode: 'live',
      paidAt: new Date().toISOString(),
    });
  }
  return { ok: true, mode: 'live', orderId, productIds: ids, paymentId: verifiedId };
}

/**
 * 모바일 결제창이 m_redirect_url 로 돌아왔을 때(?imp_uid=…&merchant_uid=…) 미결제 주문을 검증·복구한다.
 * 아무 것도 없으면 null.
 */
export async function resumePendingPayment(search) {
  let qs;
  try {
    qs = new URLSearchParams(String(search ?? '').replace(/^\?/, ''));
  } catch {
    return null;
  }
  const paymentId = qs.get('imp_uid') || qs.get('paymentId');
  const orderId = qs.get('merchant_uid') || qs.get('orderId');
  if (!paymentId || !orderId) return null;
  const pending = readPendingOrder();
  if (!pending || pending.orderId !== orderId) {
    return { ok: false, error: 'No matching pending order was found for this payment.' };
  }
  const res = await confirmLivePayment({ ...pending, paymentId });
  if (res.ok) clearPendingOrder();
  return res;
}
