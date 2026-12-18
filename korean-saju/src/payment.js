/**
 * payment.js — Korean Saju 결제 어댑터 (USD · 테스트 모드)
 *
 * 지금은 'test' 모드다 — 실제 청구 없이 바로 열람되고, 열람 기록에 mode:'test' 로 남는다.
 * 추후 Paddle(Merchant of Record) 또는 PayPal 실결제를 붙일 자리를 잡아 두었다.
 *   - 단건 $2.99 (299 cents) / 3개 묶음 $6.99 (699 cents)
 *   - 실결제 전환 체크리스트
 *      1) PAYMENT_CONFIG.mode = 'live'
 *      2) provider 를 'paddle' 또는 'paypal' 로, 공개 키와 상품/가격 ID 를 채운다
 *      3) 서버(또는 Worker)에서 거래를 검증하는 confirmEndpoint 를 연결한다
 *      4) 서버 검증이 성공한 경우에만 unlock 을 연다 — 클라이언트만으로 결제를 신뢰하지 않는다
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
  provider: 'paddle', // 'paddle' | 'paypal'
  confirmEndpoint: '', // 예: '/api/payments/confirm' — 서버/Worker 검증
  paddle: {
    clientToken: '', // 공개 가능한 클라이언트 토큰
    environment: 'sandbox', // 'sandbox' | 'production'
    priceIdSingle: '',
    priceIdBundle: '',
  },
  paypal: {
    clientId: '',
    planIdSingle: '',
  },
};

const STORAGE_KEY = 'koreansaju.unlocks.v1';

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
    return await startLiveCheckout({ productIds: [productId], amountCents, orderId, productName });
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
  const ids = Array.isArray(productIds) ? [...new Set(productIds.map((x) => String(x || '').trim()).filter(Boolean))] : [];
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

/**
 * 실결제(Paddle / PayPal) 연결 지점.
 * 지금은 공개 키·상품 ID 가 비어 있으므로 명확한 안내와 함께 실패한다.
 * 실제 연동 시에는 각 MoR 의 checkout SDK 로 넘기고, 리다이렉트로 돌아오면 confirmLivePayment() 로 검증한다.
 */
async function startLiveCheckout({ productIds, amountCents, orderId, productName, bundle }) {
  const provider = PAYMENT_CONFIG.provider;
  if (provider === 'paddle' && PAYMENT_CONFIG.paddle.clientToken) {
    const priceId = bundle ? PAYMENT_CONFIG.paddle.priceIdBundle : PAYMENT_CONFIG.paddle.priceIdSingle;
    if (!priceId) throw new Error('Paddle price ID is not configured yet.');
    // 예: window.Paddle.Checkout.open({ items: [{ priceId, quantity: 1 }], customData: { orderId, productIds, sajuKey } })
    throw new Error('Live Paddle checkout is prepared but not switched on yet.');
  }
  if (provider === 'paypal' && PAYMENT_CONFIG.paypal.clientId) {
    throw new Error('Live PayPal checkout is prepared but not switched on yet.');
  }
  throw new Error('Live payments are not connected yet. The app is currently running in test mode.');
}

/**
 * 실결제 성공 페이지에서 서버 검증을 거친 뒤 열람 잠금을 연다.
 */
export async function confirmLivePayment({ sajuKey, productIds, orderId, amountCents, paymentId }) {
  if (!PAYMENT_CONFIG.confirmEndpoint) return { ok: false, error: 'Payment verification endpoint is not configured.' };
  const res = await fetch(PAYMENT_CONFIG.confirmEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId, amountCents, paymentId }),
  });
  const data = await res.json().catch(() => null);
  if (!data || !data.ok) return { ok: false, error: (data && data.error) || 'Payment could not be verified.' };
  const ids = Array.isArray(productIds) ? productIds : [productIds];
  const expected = ids.length > 1 ? PAYMENT_CONFIG.bundleCents : PAYMENT_CONFIG.priceCents;
  if (Number.isFinite(amountCents) && amountCents !== expected) {
    return { ok: false, error: 'The paid amount does not match the product price.' };
  }
  if (ids.length > 1) saveBundleUnlocks(sajuKey, ids, { orderId, amountCents, paymentId, mode: 'live' });
  else saveUnlock(sajuKey, ids[0], { productId: ids[0], orderId, amountCents, paymentId, mode: 'live', paidAt: new Date().toISOString() });
  return { ok: true, orderId, productIds: ids };
}
