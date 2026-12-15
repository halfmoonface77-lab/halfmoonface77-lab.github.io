/**
 * payment.js — 결제 어댑터
 *
 * 지금은 PG 가맹점 키가 없으므로 'test' 모드로 동작한다.
 *  · test 모드: 실제 결제 없이 "500원 테스트 결제(체험)"로 즉시 열람 (금액은 그대로 표기)
 *  · live 모드: PAYMENT_CONFIG.mode='live' + 키를 채우면 토스페이먼츠 / 포트원으로 전환
 *
 * 실결제로 바꿀 때 체크리스트
 *  1) PAYMENT_CONFIG.mode = 'live'
 *  2) 토스: clientKey(공개키) 입력, 결제 승인·검증은 서버에서 처리 (toss payments /v1/payments/confirm)
 *     포트원: storeId·channelKey(또는 impKey) 입력, 결제 조회는 서버에서 /payments/{imp_uid} 로 검증
 *  3) 본 파일의 confirmPaymentOnServer()에 서버 엔드포인트 연결
 *  4) successUrl / failUrl 페이지에서 orderId 로 서버 검증 후 열람 잠금 해제
 *
 * ⚠️ 테스트 모드에서도 열람 기록은 실제와 같은 저장소에 남는다(mode:'test' 표시).
 */

export const PAYMENT_CONFIG = {
  mode: 'test', // 'test' | 'live'
  price: 500,
  currency: 'KRW',
  companyName: '궁금하면 500원',
  provider: 'toss', // 'toss' | 'portone'
  confirmEndpoint: '', // 예: '/api/payments/confirm' (서버 검증)
  toss: {
    clientKey: '', // 클라이언트 키 (공개 가능)
    successUrl: './?payment=success',
    failUrl: './?payment=fail',
  },
  portone: {
    storeId: '',
    channelKey: '',
    impKey: '',
  },
};

const STORAGE_KEY = 'saju500.unlocks.v1';

export function isTestMode() {
  return PAYMENT_CONFIG.mode !== 'live';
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
  return `saju500-${productId}-${Date.now()}-${rand}`;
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
 * @param {string} p.productId 'love'|'money'|'career'|'match'
 * @param {string} p.productName
 * @param {string} p.sajuKey 사주 식별자 (열람 잠금 키)
 * @returns {Promise<{ok:boolean, mode:string, paymentId?:string, orderId:string, amount:number, error?:string}>}
 */
export async function requestPayment({ productId, productName, sajuKey }) {
  const orderId = makeOrderId(productId);
  const amount = PAYMENT_CONFIG.price;

  if (isTestMode()) {
    // 테스트 결제: 실제 승인 없이 체험 열람. 사용자가 모달에서 확인한 뒤 호출된다.
    await new Promise((r) => setTimeout(r, 700));
    const record = {
      productId,
      productName,
      amount,
      orderId,
      paymentId: `test_${orderId}`,
      mode: 'test',
      paidAt: new Date().toISOString(),
    };
    saveUnlock(sajuKey, productId, record);
    return { ok: true, mode: 'test', paymentId: record.paymentId, orderId, amount };
  }

  try {
    if (PAYMENT_CONFIG.provider === 'toss') return await payWithToss({ productId, productName, sajuKey, orderId, amount });
    return await payWithPortOne({ productId, productName, sajuKey, orderId, amount });
  } catch (e) {
    return { ok: false, mode: 'live', orderId, amount, error: e && e.message ? e.message : '결제를 시작하지 못했어요.' };
  }
}

async function payWithToss({ productId, productName, sajuKey, orderId, amount }) {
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
    successUrl: `${successUrl}${successUrl.includes('?') ? '&' : '?'}orderId=${orderId}&productId=${productId}`,
    failUrl: `${failUrl}${failUrl.includes('?') ? '&' : '?'}orderId=${orderId}`,
    customerName: '궁금한 사람',
  });
  // 위 호출은 성공 시 successUrl로 리다이렉트된다. 아래는 도달하지 않는다.
  return { ok: true, mode: 'live', orderId, amount };
}

async function payWithPortOne({ productId, productName, sajuKey, orderId, amount }) {
  const { storeId, channelKey, impKey } = PAYMENT_CONFIG.portone;
  const IMP = window.IMP;
  if (!IMP) throw new Error('포트원 SDK(IMP)를 불러오지 못했어요.');
  if (impKey) IMP.init(impKey);
  const res = await IMP.request_pay({
    storeId: storeId || undefined,
    channelKey: channelKey || undefined,
    pg: channelKey ? undefined : 'tosspayments',
    pay_method: 'card',
    merchant_uid: orderId,
    name: productName,
    amount,
    buyer_name: '궁금한 사람',
    custom_data: { sajuKey, productId },
  });
  if (!res || !res.success) return { ok: false, mode: 'live', orderId, amount, error: (res && res.error_msg) || '결제가 취소됐어요.' };
  saveUnlock(sajuKey, productId, {
    productId, productName, amount, orderId, paymentId: res.imp_uid || res.txId, mode: 'live', paidAt: new Date().toISOString(),
  });
  return { ok: true, mode: 'live', orderId, amount, paymentId: res.imp_uid || res.txId };
}

/**
 * 리다이렉트 결제(토스) 성공 페이지에서 호출하는 서버 검증 훅.
 * 서버 없이 클라이언트만으로는 결제를 신뢰할 수 없으므로 반드시 서버에서 금액을 재확인한다.
 */
export async function confirmPaymentOnServer({ paymentKey, orderId, amount }) {
  if (!PAYMENT_CONFIG.confirmEndpoint) {
    return { ok: false, error: '서버 검증 엔드포인트가 설정되지 않았어요(PAYMENT_CONFIG.confirmEndpoint).' };
  }
  const res = await fetch(PAYMENT_CONFIG.confirmEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentKey, orderId, amount }),
  });
  return res.json();
}
