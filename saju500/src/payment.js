/**
 * payment.js — 결제 어댑터 (포트원 V2)
 *
 * · test 모드(현재): 포트원 '테스트 채널'로 실제 결제창을 호출한다.
 *   Store ID + Channel Key 로 PortOne.requestPayment() 를 부르면
 *   KG이니시스 테스트 결제창(MID INIpayTest)이 뜬다. 테스트 승인은 실제 과금 대상이 아니며
 *   포트원/이니시스 테스트 정책에 따라 자동 취소된다.
 * · live 모드: 포트원 실연동 채널 키 + 서버 검증(confirmEndpoint) 후 열람을 해제한다.
 *
 * 실결제로 바꿀 때 체크리스트
 *  1) 포트원 콘솔 > 결제 연동 > 채널 관리에서 실연동 채널(KG이니시스 · inicis_v2)을 만들고
 *     PAYMENT_CONFIG.portone.liveChannelKey 에 채널 키를 넣는다.
 *  2) PAYMENT_CONFIG.mode = 'live'
 *  3) 서버 검증 엔드포인트(PortOne V2 결제 조회 → 금액·주문번호 재검증)를 PAYMENT_CONFIG.confirmEndpoint 에 넣는다.
 *  4) 서버 검증 없이 live 모드를 켜지 않는다 — 클라이언트만으로는 결제를 신뢰할 수 없다.
 *
 * ⚠️ 테스트 모드에서도 열람 기록은 실제와 같은 저장소에 남는다(mode:'test' 표시).
 */

export const PAYMENT_CONFIG = {
  mode: 'test', // 'test' | 'live'
  price: 500,
  /** 3개를 골라 한 번에 열면 1,200원 (단건 3개 1,500원에서 300원 할인) */
  bundlePrice: 1200,
  bundleSize: 3,
  currency: 'KRW',
  companyName: '궁금하면 500원',
  provider: 'portone', // 'portone' | 'toss'
  confirmEndpoint: '', // 예: '/api/payments/confirm' (서버 검증, live 전용)
  portone: {
    // 포트원 콘솔 > 결제 연동 > 연동 정보 > 식별코드 · API Keys (V2 API) 의 Store ID
    storeId: 'store-799156a4-2337-486b-ac27-7d2b9b88bbcd',
    // 지금 테스트 결제창을 띄울 PG 모듈 — 'kicc_v2'(이지페이 KICC) 또는 'inicis_v2'(KG이니시스)
    // 2026-12-28: 이지페이(KICC) 사이트 구축 심사(테스트결제창 노출 확인) 대응으로 KICC 테스트 채널을 기본으로 쓴다.
    // KG이니시스 심사용으로는 주소 끝에 ?pg=inicis 를 붙이면 KG이니시스 테스트 채널로 열린다(?pg=kicc 는 KICC).
    pg: 'kicc_v2',
    // 포트원 콘솔 > 결제 연동 > 채널 관리 > 테스트 채널
    //  · 이지페이(KICC) (kicc_v2, MID T0022470) — 현재 기본 테스트 채널
    testChannelKey: 'channel-key-269be820-ad8c-4475-b583-cd965783ea1e',
    //  · KG이니시스 (inicis_v2, MID INIpayTest) — ?pg=inicis 일 때 쓰는 예비 테스트 채널
    inicisTestChannelKey: 'channel-key-9cea128e-e32d-43c5-97cf-c9d289789421',
    // 실연동 채널 키 — PG 계약 후 콘솔의 실연동 채널에서 복사해 넣는다(지금은 비어 있음)
    liveChannelKey: '',
    impKey: '', // 포트원 V1 레거시(사용 안 함)
  },
  toss: {
    clientKey: '', // 클라이언트 키 (공개 가능)
    successUrl: './?payment=success',
    failUrl: './?payment=fail',
  },
};

const STORAGE_KEY = 'saju500.unlocks.v1';

export function isTestMode() {
  return PAYMENT_CONFIG.mode !== 'live';
}

/** 지금 쓸 포트원 PG 모듈 — 주소의 ?pg=kicc / ?pg=inicis 로 심사 기관별 테스트 채널을 바꿔 열 수 있다 */
export function activePortonePg() {
  let override = '';
  try {
    if (typeof location !== 'undefined' && location.search) override = new URLSearchParams(location.search).get('pg') || '';
  } catch {
    override = '';
  }
  if (override === 'inicis' || override === 'inicis_v2') return 'inicis_v2';
  if (override === 'kicc' || override === 'kicc_v2') return 'kicc_v2';
  return PAYMENT_CONFIG.portone.pg;
}

/** 현재 모드에서 쓸 포트원 채널 키 (테스트 채널 / 실연동 채널) */
export function portoneChannelKey() {
  const p = PAYMENT_CONFIG.portone;
  if (!isTestMode()) return p.liveChannelKey;
  return activePortonePg() === 'inicis_v2' ? p.inicisTestChannelKey : p.testChannelKey;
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
    (typeof crypto !== 'undefined' && crypto.randomUUID && crypto.randomUUID().replace(/-/g, '').slice(0, 6)) ||
    Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  // KG이니시스(INIStdPay) 주문번호(oid)는 40자까지만 받는다 — 넘치면 상품명 부분을 줄여 맞춘다.
  // saju500- (8) + productId + -시각(14) + -난수(7) ≤ 40
  const tail = `-${Date.now()}-${rand}`;
  const room = 40 - 'saju500-'.length - tail.length;
  const slug = String(productId).slice(0, room);
  return `saju500-${slug}${tail}`;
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
 * @param {object} p
 * @param {string} p.productId 'health'|'money'|'career'|'match' 등
 * @param {string} p.productName
 * @param {string} p.sajuKey 사주 식별자 (열람 잠금 키)
 * @param {object} [p.customer] 구매자 정보 { fullName, phoneNumber, email } — KG이니시스 V2 결제창 필수
 * @returns {Promise<{ok:boolean, mode:string, paymentId?:string, orderId:string, amount:number, error?:string}>}
 */
export async function requestPayment({ productId, productName, sajuKey, customer }) {
  const orderId = makeOrderId(productId);
  const amount = PAYMENT_CONFIG.price;

  if (PAYMENT_CONFIG.provider === 'toss') {
    if (isTestMode()) {
      return { ok: false, mode: 'test', orderId, amount, error: '토스 테스트 결제는 설정되지 않았어요. 포트원 테스트 채널을 사용해 주세요.' };
    }
    try {
      return await payWithToss({ productId, productName, sajuKey, orderId, amount });
    } catch (e) {
      return { ok: false, mode: 'live', orderId, amount, error: e && e.message ? e.message : '결제를 시작하지 못했어요.' };
    }
  }
  return payWithPortOne({ productId, productName, sajuKey, orderId, amount, bundle: false, customer });
}

/* ───────────────────────── 3개 묶음 ───────────────────────── */

export function bundlePrice() {
  return PAYMENT_CONFIG.bundlePrice;
}

/**
 * 3개 묶음 결제 — 고른 3개를 한 주문으로 결제하고 열람 잠금을 한 번에 푼다.
 * 상품 3개 각각에 열람 기록을 남기므로, 묶음으로 산 뒤에도 단건 구매와 똑같이 동작한다.
 * @param {object} p
 * @param {string[]} p.productIds 서로 다른 3개
 * @param {string} p.sajuKey 사주 식별자
 */
export async function requestBundlePayment({ productIds, sajuKey, productNames, customer }) {
  const amount = PAYMENT_CONFIG.bundlePrice;
  const ids = Array.isArray(productIds) ? [...new Set(productIds.map((x) => String(x || '').trim()).filter(Boolean))] : [];
  const orderId = makeOrderId('bundle');
  const mode = isTestMode() ? 'test' : 'live';
  if (ids.length !== PAYMENT_CONFIG.bundleSize) {
    return { ok: false, mode, orderId, amount, error: `묶음은 ${PAYMENT_CONFIG.bundleSize}개를 골라야 해요.` };
  }
  const already = ids.filter((id) => hasUnlock(sajuKey, id));
  if (already.length) {
    return { ok: false, mode, orderId, amount, error: '이미 열린 질문이 섞여 있어요.' };
  }
  const productName = `궁금하면 500원 · 3개 묶음`;

  if (PAYMENT_CONFIG.provider === 'toss') {
    if (isTestMode()) {
      return { ok: false, mode: 'test', orderId, amount, error: '토스 테스트 결제는 설정되지 않았어요. 포트원 테스트 채널을 사용해 주세요.' };
    }
    try {
      return await payWithToss({ productId: ids.join(','), productName, sajuKey, orderId, amount, bundle: true });
    } catch (e) {
      return { ok: false, mode: 'live', orderId, amount, error: e && e.message ? e.message : '결제를 시작하지 못했어요.' };
    }
  }
  return payWithPortOne({
    productId: ids.join(','),
    productName,
    sajuKey,
    orderId,
    amount,
    bundle: true,
    productNames,
    customer,
  });
}

/** 묶음으로 열린 상품 3개에 열람 기록을 같이 남긴다 */
export function saveBundleUnlocks(sajuKey, productIds, { orderId, amount, paymentId, mode, productNames }) {
  const share = Math.round(amount / productIds.length);
  productIds.forEach((id) => {
    saveUnlock(sajuKey, id, {
      productId: id,
      productName: (productNames && productNames[id]) || `궁금하면 500원 · ${id}`,
      amount: share,
      bundle: true,
      bundleSize: productIds.length,
      bundleAmount: amount,
      bundleProducts: [...productIds],
      orderId,
      paymentId,
      mode,
      paidAt: new Date().toISOString(),
    });
  });
}

async function payWithToss({ productId, productName, sajuKey, orderId, amount, bundle }) {
  const { clientKey, successUrl, failUrl } = PAYMENT_CONFIG.toss;
  if (!clientKey) throw new Error('토스 클라이언트 키가 없어요. PAYMENT_CONFIG.toss.clientKey를 채워주세요.');
  if (!window.TossPayments) throw new Error('토스 결제 SDK를 불러오지 못했어요. index.html의 script 주석을 확인해 주세요.');

  const tossPayments = window.TossPayments(clientKey);
  const payment = tossPayments.payment({ customerKey: `anon_${sajuKey}` });
  await payment.requestPayment({
    method: 'CARD',
    amount: { currency: PAYMENT_CONFIG.currency, value: amount },
    orderId,
    orderName: productName,
    successUrl: `${successUrl}${successUrl.includes('?') ? '&' : '?'}orderId=${orderId}&productId=${encodeURIComponent(productId)}${bundle ? '&bundle=1' : ''}`,
    failUrl: `${failUrl}${failUrl.includes('?') ? '&' : '?'}orderId=${orderId}`,
    customerName: '궁금한 사람',
  });
  // 위 호출은 성공 시 successUrl로 리다이렉트된다. 아래는 도달하지 않는다.
  return { ok: true, mode: 'live', orderId, amount };
}

/* ───────────────────────── 포트원 V2 ───────────────────────── */

/** 모바일 리다이렉트로 돌아올 주소 — 상품 정보를 쿼리에 담아 둔다 */
function portOneRedirectUrl({ productId, bundle }) {
  let base = '';
  try {
    base = `${location.origin}${location.pathname}`;
  } catch {
    base = 'https://halfmoonface77-lab.github.io/saju500/';
  }
  const q = new URLSearchParams({ payment: 'portone', productId: String(productId || ''), bundle: bundle ? '1' : '0' });
  return `${base}?${q.toString()}`;
}

/**
 * 포트원 V2 결제창 호출 (테스트 채널 = 실제 테스트 결제창 / 실연동 채널 = 실결제).
 * PC·반환값 방식에서는 결과가 Promise 로 돌아오고, 모바일 리다이렉트 방식에서는
 * redirectUrl(?payment=portone…)로 돌아온다 → completePortOneRedirect() 가 마무리한다.
 */
async function payWithPortOne({ productId, productName, sajuKey, orderId, amount, bundle, productNames, customer }) {
  const mode = isTestMode() ? 'test' : 'live';
  const ids = String(productId).split(',').filter(Boolean);
  const storeId = PAYMENT_CONFIG.portone.storeId;
  const channelKey = portoneChannelKey();
  const PortOne = typeof window !== 'undefined' ? window.PortOne : undefined;

  if (!PortOne || typeof PortOne.requestPayment !== 'function') {
    return { ok: false, mode, orderId, amount, error: '포트원 결제 모듈을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.' };
  }
  if (!storeId || !channelKey) {
    return { ok: false, mode, orderId, amount, error: '포트원 결제 채널이 설정되지 않았어요. 고객문의로 알려주세요.' };
  }

  const payload = {
    storeId,
    channelKey,
    paymentId: orderId,
    orderName: productName,
    totalAmount: amount,
    currency: PAYMENT_CONFIG.currency,
    payMethod: 'CARD',
    redirectUrl: portOneRedirectUrl({ productId: ids.join(','), bundle: !!bundle }),
  };
  if (bundle) {
    // 상품 단가는 합계를 상품 수로 나눈 몫 — 단가×수량 합이 totalAmount 와 같아야 한다
    const share = Math.round(amount / ids.length);
    payload.products = ids.map((id) => ({
      id,
      name: (productNames && productNames[id]) || `궁금하면 500원 · ${id}`,
      amount: share,
      quantity: 1,
    }));
  }
  if (activePortonePg() === 'inicis_v2') {
    // 500원권 결제라 KG이니시스 V2 에 '1,000원 미만 결제 허용' 옵션을 넘긴다 (PC: below1000 / 모바일: below1000=Y)
    payload.bypass = { inicis_v2: { acceptmethod: ['below1000'], P_RESERVED: ['below1000=Y'] } };
  }
  if (customer && (customer.fullName || customer.phoneNumber || customer.email)) {
    payload.customer = {};
    if (customer.fullName) payload.customer.fullName = customer.fullName;
    if (customer.phoneNumber) payload.customer.phoneNumber = customer.phoneNumber;
    if (customer.email) payload.customer.email = customer.email;
  }

  let res;
  try {
    res = await PortOne.requestPayment(payload);
  } catch (e) {
    return { ok: false, mode, orderId, amount, error: (e && e.message) || '결제를 시작하지 못했어요.' };
  }

  // 반환값 방식(PC): 실패·취소면 code 가 들어 있다.
  if (!res || res.code) {
    return {
      ok: false,
      mode,
      orderId,
      amount,
      code: res && res.code,
      error: (res && (res.message || res.pgMessage)) || '결제가 취소됐어요.',
    };
  }

  const paymentId = res.paymentId || orderId;

  if (mode === 'live') {
    const verified = await confirmPaymentOnServer({
      provider: 'portone',
      paymentId,
      paymentKey: paymentId,
      orderId,
      amount,
      productId: ids.join(','),
      bundle: !!bundle,
    });
    if (!verified || !verified.ok) {
      return { ok: false, mode, orderId, amount, error: (verified && (verified.error || verified.message)) || '결제 확인에 실패했어요.' };
    }
  }

  if (bundle) {
    saveBundleUnlocks(sajuKey, ids, { orderId, amount, paymentId, mode, productNames });
    return { ok: true, mode, orderId, amount, paymentId, productIds: ids };
  }
  saveUnlock(sajuKey, productId, {
    productId,
    productName,
    amount,
    orderId,
    paymentId,
    mode,
    paidAt: new Date().toISOString(),
  });
  return { ok: true, mode, orderId, amount, paymentId };
}

/**
 * 모바일 리다이렉트(?payment=portone&productId=…&paymentId=…&code=…)로 돌아왔을 때
 * 결과를 확인하고 열람 잠금을 해제한다. 테스트 결제는 반환된 paymentId 로 바로 열고,
 * 실결제(live)는 서버 검증(confirmEndpoint)을 통과한 경우에만 연다.
 */
export async function completePortOneRedirect({ sajuKey, query }) {
  const params = query && typeof query.get === 'function' ? query : new URLSearchParams(query || '');
  const paymentId = params.get('paymentId') || params.get('txId') || '';
  const code = params.get('code');
  const ids = String(params.get('productId') || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const isBundle = params.get('bundle') === '1' || ids.length > 1;
  const mode = isTestMode() ? 'test' : 'live';
  const amount = isBundle ? PAYMENT_CONFIG.bundlePrice : PAYMENT_CONFIG.price;

  if (code) {
    return { ok: false, mode, code, error: params.get('message') || params.get('pgMessage') || '결제가 취소됐어요.' };
  }
  if (!paymentId) return { ok: false, mode, error: '결제 승인 정보가 없어요.' };
  if (isBundle && ids.length !== PAYMENT_CONFIG.bundleSize) {
    return { ok: false, mode, error: '묶음 상품 정보가 올바르지 않아요.' };
  }
  if (!isBundle && ids.length !== 1) {
    return { ok: false, mode, error: '상품 정보가 올바르지 않아요.' };
  }

  if (mode === 'live') {
    const verified = await confirmPaymentOnServer({
      provider: 'portone',
      paymentId,
      paymentKey: paymentId,
      orderId: paymentId,
      amount,
      productId: ids.join(','),
      bundle: isBundle,
    });
    if (!verified || !verified.ok) {
      return { ok: false, mode, error: (verified && (verified.error || verified.message)) || '결제 확인에 실패했어요.' };
    }
  }

  if (isBundle) {
    saveBundleUnlocks(sajuKey, ids, { orderId: paymentId, amount, paymentId, mode });
    return { ok: true, mode, amount, paymentId, productIds: ids, bundle: true };
  }
  saveUnlock(sajuKey, ids[0], {
    productId: ids[0],
    productName: `궁금하면 500원 · ${ids[0]}`,
    amount,
    orderId: paymentId,
    paymentId,
    mode,
    paidAt: new Date().toISOString(),
  });
  return { ok: true, mode, amount, paymentId, productIds: ids, bundle: false };
}

/**
 * 리다이렉트 결제(토스) 성공 페이지에서 호출하는 서버 검증 훅.
 * 서버 없이 클라이언트만으로는 결제를 신뢰할 수 없으므로 반드시 서버에서 금액을 재확인한다.
 */
/**
 * 토스 successUrl 로 돌아온 화면에서 호출한다.
 * 서버 검증이 성공한 경우에만 이 기기의 열람 잠금을 해제한다.
 */
export async function confirmRedirectPayment({ sajuKey, productId, query }) {
  const params = query && typeof query.get === 'function' ? query : new URLSearchParams(query || '');
  const paymentKey = params.get('paymentKey');
  const orderId = params.get('orderId');
  const amount = Number(params.get('amount') || PAYMENT_CONFIG.price);
  const ids = String(productId || params.get('productId') || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const isBundle = ids.length > 1 || params.get('bundle') === '1';
  if (!paymentKey || !orderId) return { ok: false, error: '결제 승인 정보가 없어요.' };
  const expected = isBundle ? PAYMENT_CONFIG.bundlePrice : PAYMENT_CONFIG.price;
  if (Number.isFinite(amount) && amount !== expected) {
    return { ok: false, error: '결제 금액이 상품 금액과 달라요. 고객문의로 알려주세요.' };
  }
  const res = await confirmPaymentOnServer({ paymentKey, orderId, amount });
  if (!res || !res.ok) return { ok: false, error: (res && (res.error || res.message)) || '결제 확인에 실패했어요.' };
  if (isBundle) {
    if (ids.length !== PAYMENT_CONFIG.bundleSize) return { ok: false, error: '묶음 상품 정보가 올바르지 않아요.' };
    saveBundleUnlocks(sajuKey, ids, { orderId, amount, paymentId: paymentKey, mode: 'live' });
    return { ok: true, orderId, amount, productIds: ids, bundle: true };
  }
  saveUnlock(sajuKey, ids[0], {
    productId: ids[0],
    productName: `궁금하면 500원 · ${ids[0]}`,
    amount,
    orderId,
    paymentId: paymentKey,
    mode: 'live',
    paidAt: new Date().toISOString(),
  });
  return { ok: true, orderId, amount, productIds: ids };
}

export async function confirmPaymentOnServer({ paymentKey, orderId, amount, provider, paymentId, productId, bundle }) {
  if (!PAYMENT_CONFIG.confirmEndpoint) {
    return { ok: false, error: '서버 검증 엔드포인트가 설정되지 않았어요(PAYMENT_CONFIG.confirmEndpoint).' };
  }
  const res = await fetch(PAYMENT_CONFIG.confirmEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentKey, orderId, amount, provider, paymentId, productId, bundle }),
  });
  return res.json();
}
