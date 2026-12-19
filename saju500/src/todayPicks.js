/**
 * todayPicks.js — 「오늘의 사주 PICK」 결정론적 재미 엔진 (AI 호출 0원)
 *
 *  오늘(KST)의 실제 일진(일주 천간·지지)과 내 사주의 일간·일지·보완 오행만으로
 *  매일 바뀌는 8종 재미 요소를 규칙·템플릿으로 계산한다.
 *
 *    ① 오늘의 행운 컬러 / 피할 색      ② 오늘 찰떡 성씨 / 조심할 성씨
 *    ③ 오늘의 행운 숫자                ④ 오늘의 음식
 *    ⑤ 좋은 시간대                     ⑥ 오늘의 금기 행동
 *    ⑦ 오늘의 케미 상대                ⑧ 오늘의 행운 미션
 *
 *  · 시드 = KST 날짜 + 오늘 일진 간지 + 내 사주 8글자(일간·일지 중심) → 같은 날 같은 사주면 항상 같은 결과
 *  · 자정(KST)이 지나면 날짜·일진이 바뀌어 다음 날 PICK이 나온다
 *  · AI를 부르지 않는다. 공포·불안 문구 없이 생활형·유머 톤만 쓴다.
 *  · 성씨 케미는 이름 첫소리 오행으로 노는 '재미 게임'이며 실제 궁합·길흉 판정이 아니다.
 */
import { ELEMENTS, elementRelation, elementThatGenerates, elementThatOvercomes } from './saju-engine.js';
import { sajuOfDate, kstTodayString, branchRelation } from './report.js';

/* ───────────────────────── 결정적 난수 ───────────────────────── */

export function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 문자열 시드 하나로 0~1 난수를 뽑는 함수 */
function rngOf(seedStr) {
  return mulberry32(hashSeed(seedStr));
}

/** 시드로 배열에서 하나 고른다 (같은 시드 → 항상 같은 값) */
function pickOf(arr, seedStr) {
  const rnd = rngOf(seedStr);
  return arr[Math.floor(rnd() * arr.length) % arr.length];
}

/** 시드로 서로 다른 n개를 고른다 (원래 순서 유지) */
function pickMany(arr, n, seedStr) {
  const rnd = rngOf(seedStr);
  const pool = [...arr];
  const out = [];
  while (pool.length && out.length < n) {
    const i = Math.floor(rnd() * pool.length) % pool.length;
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

/* ───────────────────────── 규칙 표 ───────────────────────── */

/** 오행 → 오늘의 색 (전략 문서 5-2 색 팔레트) */
export const PICK_COLORS = {
  목: { hex: '#2E8B57', name: '숲 초록', match: '초록·청록 계열', tip: '양말·텀블러·배경화면에 한 점' },
  화: { hex: '#D94B45', name: '석류 빨강', match: '빨강·주황 계열', tip: '립·손톱·폰케이스에 한 점' },
  토: { hex: '#C9A45C', name: '꿀 노랑', match: '노랑·베이지 계열', tip: '가방·노트·머그컵에 한 점' },
  금: { hex: '#D9DDE2', name: '새벽 은색', match: '흰색·은색 계열', tip: '셔츠·이어폰·시계줄에 한 점' },
  수: { hex: '#263B63', name: '밤 남색', match: '검정·남색 계열', tip: '코트·가방·양말에 한 점' },
};

/**
 * 주요 성씨 35개 — 이름 첫 글자의 초성 소리로 오행을 놓는다(재미용 규칙).
 *   ㄱ·ㅋ 木 / ㄴ·ㄷ·ㄹ·ㅌ 火 / ㅇ·ㅎ 土 / ㅅ·ㅈ·ㅊ 金 / ㅁ·ㅂ·ㅍ 水
 */
export const SURNAMES = [
  { name: '김', hanja: '金', el: '목' },
  { name: '강', hanja: '姜', el: '목' },
  { name: '고', hanja: '高', el: '목' },
  { name: '권', hanja: '權', el: '목' },
  { name: '구', hanja: '具', el: '목' },
  { name: '곽', hanja: '郭', el: '목' },
  { name: '기', hanja: '奇', el: '목' },
  { name: '남', hanja: '南', el: '화' },
  { name: '노', hanja: '盧', el: '화' },
  { name: '도', hanja: '都', el: '화' },
  { name: '류', hanja: '柳', el: '화' },
  { name: '탁', hanja: '卓', el: '화' },
  { name: '정', hanja: '鄭', el: '금' },
  { name: '조', hanja: '趙', el: '금' },
  { name: '장', hanja: '張', el: '금' },
  { name: '최', hanja: '崔', el: '금' },
  { name: '서', hanja: '徐', el: '금' },
  { name: '신', hanja: '申', el: '금' },
  { name: '송', hanja: '宋', el: '금' },
  { name: '전', hanja: '全', el: '금' },
  { name: '박', hanja: '朴', el: '수' },
  { name: '문', hanja: '文', el: '수' },
  { name: '민', hanja: '閔', el: '수' },
  { name: '백', hanja: '白', el: '수' },
  { name: '배', hanja: '裵', el: '수' },
  { name: '방', hanja: '方', el: '수' },
  { name: '표', hanja: '表', el: '수' },
  { name: '이', hanja: '李', el: '토' },
  { name: '윤', hanja: '尹', el: '토' },
  { name: '임', hanja: '林', el: '토' },
  { name: '한', hanja: '韓', el: '토' },
  { name: '오', hanja: '吳', el: '토' },
  { name: '황', hanja: '黃', el: '토' },
  { name: '안', hanja: '安', el: '토' },
  { name: '홍', hanja: '洪', el: '토' },
];

/** 초성 → 오행 (테스트로 규칙을 고정한다) */
export const INITIAL_ELEMENT = {
  ㄱ: '목', ㅋ: '목',
  ㄴ: '화', ㄷ: '화', ㄹ: '화', ㅌ: '화',
  ㅇ: '토', ㅎ: '토',
  ㅅ: '금', ㅈ: '금', ㅊ: '금',
  ㅁ: '수', ㅂ: '수', ㅍ: '수',
};

/** 초성 19자 → 대표 초성 (된소리·겹받침은 같은 소리 묶음으로) */
const INITIAL_GROUP = {
  ㄲ: 'ㄱ', ㄸ: 'ㄷ', ㅃ: 'ㅂ', ㅆ: 'ㅅ', ㅉ: 'ㅈ',
  ㄳ: 'ㄱ', ㄵ: 'ㄴ', ㄶ: 'ㄴ', ㄺ: 'ㄹ', ㄻ: 'ㅁ', ㄼ: 'ㅂ', ㄽ: 'ㄹ', ㄾ: 'ㅌ', ㄿ: 'ㅍ', ㅀ: 'ㄹ', ㅄ: 'ㅂ',
};

const INITIALS_19 = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

/** 한글 한 글자의 첫소리(초성) */
export function initialOf(name) {
  const code = String(name || '').charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return '';
  const idx = Math.floor((code - 0xac00) / 588);
  return INITIALS_19[idx] || '';
}

/** 성씨 → 이름 첫소리 오행 */
export function surnameElement(name) {
  const ini = initialOf(name);
  return INITIAL_ELEMENT[INITIAL_GROUP[ini] || ini] || '';
}

/** 12지지 시진 — 자 23~01 … 해 21~23 */
export const SIJIN = [
  { branch: '자', start: 23, end: 1, label: '23:00~01:00', text: '밤 11시~새벽 1시' },
  { branch: '축', start: 1, end: 3, label: '01:00~03:00', text: '새벽 1~3시' },
  { branch: '인', start: 3, end: 5, label: '03:00~05:00', text: '새벽 3~5시' },
  { branch: '묘', start: 5, end: 7, label: '05:00~07:00', text: '아침 5~7시' },
  { branch: '진', start: 7, end: 9, label: '07:00~09:00', text: '오전 7~9시' },
  { branch: '사', start: 9, end: 11, label: '09:00~11:00', text: '오전 9~11시' },
  { branch: '오', start: 11, end: 13, label: '11:00~13:00', text: '오전 11시~오후 1시' },
  { branch: '미', start: 13, end: 15, label: '13:00~15:00', text: '오후 1~3시' },
  { branch: '신', start: 15, end: 17, label: '15:00~17:00', text: '오후 3~5시' },
  { branch: '유', start: 17, end: 19, label: '17:00~19:00', text: '오후 5~7시' },
  { branch: '술', start: 19, end: 21, label: '19:00~21:00', text: '오후 7~9시' },
  { branch: '해', start: 21, end: 23, label: '21:00~23:00', text: '오후 9~11시' },
];

/** 보완 오행 → 오늘의 음식 (카테고리 + 대표 메뉴) */
export const FOODS = {
  목: {
    label: '새콤·나물 (나무 기운)',
    dishes: ['비빔밥', '열무국수', '새콤 샐러드', '초밥', '나물 비빔국수', '과일 샐러드', '레몬 에이드'],
  },
  화: {
    label: '뜨끈·매콤 (불 기운)',
    dishes: ['김치찌개', '떡볶이', '마라탕', '매콤 제육볶음', '얼큰 순두부찌개', '불닭', '양념 치킨'],
  },
  토: {
    label: '곡물·뿌리 (흙 기운)',
    dishes: ['고구마', '감자전', '단호박죽', '현미밥 정식', '인절미', '감자탕', '옥수수'],
  },
  금: {
    label: '담백·흰 재료 (쇠 기운)',
    dishes: ['계란찜', '두부 요리', '쌀국수', '무국', '연두부', '배', '요구르트'],
  },
  수: {
    label: '국물·검은 재료 (물 기운)',
    dishes: ['미역국', '된장국', '검은콩밥', '짬뽕', '우동', '생선구이', '냉면'],
  },
};

/** 보완 오행 → 오늘의 행운 미션 */
export const MISSIONS = {
  목: { label: '나무 기운 채우기', list: ['10분 산책하며 초록 나무 한 그루 찾아보기', '새 일 하나 3분 안에 시작해 보기', '창문에 화분 하나 놓기', '초록색 지나가면 하나 세어보기'] },
  화: { label: '불 기운 채우기', list: ['햇빛 5분 쬐기', '좋아하는 노래 한 곡 크게 틀기', '기분 좋은 일 하나 말로 꺼내기', '따뜻한 차 한 잔 마시기'] },
  토: { label: '흙 기운 채우기', list: ['책상 위 5개만 정리하기', '끼니 시간을 평소보다 10분 일찍 챙기기', '오늘 할 일 세 개만 적어보기', '이불 한 번 개고 시작하기'] },
  금: { label: '쇠 기운 채우기', list: ['숨 고르기 3번 하고 시작하기', '안 쓰는 물건 하나 버리기', '알림 하나 정리(끄기)하기', '지갑 속 영수증 하나 버리기'] },
  수: { label: '물 기운 채우기', list: ['물 한 잔 천천히 마시기', '자기 전 10분 멍 때리기', '조용한 산책길 10분 걷기', '잠자는 시간 30분 일찍 정하기'] },
};

/** 오늘의 금기 행동 — 일진 지지 관계별 ({time} 자리는 '오후 3~5시' 같은 조심 시간으로 채운다) */
const AVOID_REL = {
  충: [
    '{time}엔 카톡 먼저 보내지 마 — 답장이 늦다고 마음 상할 일 없어',
    '오늘은 "내가 맞아" 한 번만 참아 — 이겨도 밥은 네가 사게 돼',
    '급한 결정은 내일로 미뤄 — 하루 묵혔다가 다시 보면 답이 보여',
  ],
  원진: [
    '서운한 말은 바로 던지지 마 — 한 박자 쉬면 토라질 일이 줄어들어',
    '"나만 빼고" 생각 금지 — 오늘 그 느낌은 기분 탓이야',
    '옛날 얘기로 서운함 꺼내지 마 — 오늘은 그냥 물어봐 주는 걸로 충분해',
  ],
  '같은 글자': [
    '같은 얘기로 옥신각신하지 마 — 한 번만 말하고 넘어가',
    '평소 습관 그대로 가 — 괜히 바꾸려다 피곤해져',
  ],
  육합: [
    '{time}엔 사람 말 끊지 마 — 오늘은 들어주는 쪽이 더 이득이야',
    '연락은 "바빠서 나중에" 말고 바로 — 오늘은 바로가 좋아',
  ],
  '': [
    '오늘은 충동구매 24시간 보류 — 장바구니에만 넣어둬',
    '냉장고 문 두 번 확인하지 마 — 오늘은 한 번이면 충분해',
    '늦은 밤 결정은 아침으로 미뤄 — 자고 나면 쉬워져',
  ],
};

/** 오늘의 금기 행동 — 오늘 일진 십성 묶음별 */
const AVOID_GROUP = {
  비겁: [
    '{time}엔 친구 지갑 먼저 잡지 마 — 오늘은 더치페이가 평화야',
    '"내가 한 번 해볼게" 하고 다 떠안지 마',
  ],
  식상: [
    '할 말은 한 문장 줄여서 — 오늘은 세게 나가면 더 세게 돌아와',
    'SNS에 쓰기 전 한 번 더 읽기 — 오늘의 댓글은 내일의 나도 본다',
  ],
  재성: [
    '{time}엔 세일 문구에 바로 결제하지 마 — 24시간만 보류해',
    '밥값 정산 미뤄두지 마 — 오늘은 숫자가 또렷하게 보이는 날이야',
  ],
  관성: [
    '윗사람 말에 토 달지 마 — 오늘은 "네, 하겠습니다"가 이기는 카드야',
    '해야 할 일은 셋까지만 — 오늘은 욕심내면 손에 남는 게 없어',
  ],
  인성: [
    '검색만 하다 잠 못 자기 금지 — 오늘은 일찍 덮어',
    '혼자 끙끙대지 말고 한 사람에게 물어보기 — 오늘은 물으면 답이 와',
  ],
};

/** 오늘의 금기 행동 짧은 요약 (카드에 쓸 한 줄) */
const AVOID_SHORT = {
  충: '먼저 연락·급한 결정 미루기',
  원진: '서운한 말 한 박자 참기',
  '같은 글자': '같은 얘기로 옥신각신 금지',
  육합: '들어주기 · 연락은 바로',
  '': '충동구매·밤 결정 보류',
};

/** 오늘의 케미 상대 — 내 기운과 오늘 천간 기운의 관계별 */
export const CHEMI = {
  generatedBy: {
    title: '나를 채워주는 사람',
    lines: [
      '먼저 다가가면 좋은 날 — 처음 보는 사람에게 먼저 웃어봐. 점수 +',
      '나보다 여유 있는 사람 옆에 있으면 에너지가 차올라',
      '웃는 얼굴이 내 편인 날 — 먼저 인사 건네는 사람이 복을 받아',
    ],
  },
  same: {
    title: '같은 온도 사람',
    lines: [
      '동갑·동향 친구와 수다 떨면 기운이 두 배로 차올라',
      '기운이 같은 사람과 있으면 말이 통하고 에너지가 충전돼',
      '나랑 취향 비슷한 사람에게 오늘 한 번 연락해 봐',
    ],
  },
  generates: {
    title: '내가 챙겨주면 좋은 사람',
    lines: [
      '후배·동생 챙겨주면 기운이 돌아와 — 커피 한 잔 어때?',
      '부탁 들어주는 사람보다 내가 손 내미는 쪽이 오늘은 잘 풀려',
      '오늘은 표현이 밖으로 나가는 날 — 고맙다는 말 먼저 건네봐',
    ],
  },
  overcomes: {
    title: '같이 있으면 현실 감각이 사는 사람',
    lines: [
      '일 얘기·돈 얘기 통하는 사람과 대화가 잘 풀려',
      '계획 세우는 친구와 있으면 머리가 맑아져',
      '현실적인 조언 해주는 사람에게 오늘은 귀 기울여 봐',
    ],
  },
  overcomeBy: {
    title: '오늘은 거리 두면 편한 사람',
    lines: [
      '기운 센 사람에게 휘둘리기 쉬운 날 — 말 많은 사람과는 적당히 거리 두기',
      '나랑 온도 다른 사람과는 오늘은 한 발 뒤에서 맞장구만',
      '조용한 사람과 있으면 마음이 편해져 — 시끄러운 자리는 일찍 빠져나와',
    ],
  },
};

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

function weekdayKo(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** '2026-12-19' → '2026.12.19 (토)' */
export function pickDateLabel(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const wd = weekdayKo(dateStr);
  return `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')} (${wd})`;
}

/* ───────────────────────── 계산 ───────────────────────── */

/** 내 사주 8글자 서명 — 시드에 넣어 같은 일주라도 사주가 다르면 다른 템플릿이 나오게 */
function sajuSignature(saju) {
  const p = saju.pillars;
  return `${p.year.ko}${p.month.ko}${p.day.ko}${p.hour ? p.hour.ko : 'X'}`;
}

/**
 * 오늘의 사주 PICK — 결정론적 8종 재미 요소.
 * @param {object} saju computeSaju() 결과
 * @param {string} today 'YYYY-MM-DD' (기본: KST 오늘)
 */
export function todayPicks(saju, today = kstTodayString()) {
  if (!saju || !saju.ok || !saju.pillars || !saju.dayMaster) return null;
  const dateStr = String(today).slice(0, 10);
  const day = sajuOfDate(dateStr);
  if (!day || !day.ok) return null;

  const myEl = saju.dayMaster.el;
  const myStemIdx = saju.dayMaster.stemIdx;
  const myBranchIdx = saju.pillars.day.branchIdx;
  const myDayBranch = saju.pillars.day.branch.ko;
  const todayStemIdx = day.pillars.day.stemIdx;
  const todayBranchIdx = day.pillars.day.branchIdx;
  const dStemEl = day.pillars.day.stem.el;
  const dBranchEl = day.pillars.day.branch.el;
  const todayEls = [...new Set([dStemEl, dBranchEl])];

  const yong = (saju.strength && Array.isArray(saju.strength.yongsin) ? saju.strength.yongsin : []).filter((e) => ELEMENTS.includes(e));
  const counts = saju.counts || {};
  const missing = ELEMENTS.filter((e) => (counts[e] || 0) === 0);
  const genMe = elementThatGenerates(myEl); // 나를 생해주는 오행
  const overcomeMe = elementThatOvercomes(myEl); // 나를 극하는 오행
  const relToday = (e) => elementRelation(myEl, e);

  const seedBase = `${dateStr}|${day.pillars.day.ko}|${sajuSignature(saju)}`;
  const S = (k) => `${seedBase}|${k}`;

  /* ── ① 행운 컬러 / 피할 색 ── */
  let luckyEl = null;
  const yongToday = todayEls.filter((e) => yong.includes(e));
  if (yongToday.length) luckyEl = pickOf(yongToday, S('color-lucky-yongtoday'));
  if (!luckyEl) {
    const goodToday = todayEls.filter((e) => relToday(e) === 'generatedBy' || relToday(e) === 'same');
    if (goodToday.length) luckyEl = pickOf(goodToday, S('color-lucky-today'));
  }
  if (!luckyEl) {
    if (yong.length) luckyEl = pickOf(yong, S('color-lucky-yong'));
    else if (missing.length) luckyEl = pickOf(missing, S('color-lucky-missing'));
    else luckyEl = genMe;
  }

  let avoidEl = todayEls.find((e) => relToday(e) === 'overcomeBy') || overcomeMe;
  if (avoidEl === luckyEl) {
    const alts = ELEMENTS.filter((e) => e !== luckyEl && relToday(e) === 'overcomes' && !yong.includes(e));
    const pool = alts.length ? alts : ELEMENTS.filter((e) => e !== luckyEl && !yong.includes(e));
    avoidEl = pickOf(pool.length ? pool : ELEMENTS.filter((e) => e !== luckyEl), S('color-avoid-alt'));
  }
  const subPool = [...new Set([...yong, genMe, ...missing])].filter((e) => e !== luckyEl && e !== avoidEl);
  const subEl = subPool.length ? pickOf(subPool, S('color-sub')) : ELEMENTS.find((e) => e !== luckyEl && e !== avoidEl);
  const color = {
    lucky: { el: luckyEl, ...PICK_COLORS[luckyEl] },
    avoid: { el: avoidEl, ...PICK_COLORS[avoidEl] },
    sub: { el: subEl, ...PICK_COLORS[subEl] },
  };

  /* ── ② 성씨 케미 ── */
  const goodEls = [
    ...new Set([genMe, ...todayEls.filter((e) => relToday(e) === 'generatedBy' || relToday(e) === 'same')]),
  ];
  const cautionEls = [...new Set([overcomeMe, ...todayEls.filter((e) => relToday(e) === 'overcomeBy')])];
  const goodPool = SURNAMES.filter((x) => goodEls.includes(x.el));
  const cautionPoolBase = SURNAMES.filter((x) => cautionEls.includes(x.el));
  const good = pickMany(goodPool.length ? goodPool : SURNAMES, 2, S('surname-good'));
  const cautionPool = cautionPoolBase.filter((x) => !good.some((g) => g.name === x.name));
  const caution = pickMany(cautionPool.length ? cautionPool : SURNAMES.filter((x) => !good.some((g) => g.name === x.name)), 1, S('surname-caution'));
  const surname = {
    good,
    caution,
    note: '성씨 케미는 이름 첫소리로 노는 재미 게임이야 · 실제 궁합·길흉 판정 아님',
  };

  /* ── ③ 행운 숫자 ── */
  const main = ((todayStemIdx * 3 + todayBranchIdx * 7 + myStemIdx * 5 + myBranchIdx * 11) % 45) + 1;
  const number = {
    main,
    sub: [((main - 1 + 12) % 45) + 1, ((main - 1 + 24) % 45) + 1],
  };

  /* ── ④ 오늘의 음식 ── */
  const foodPool = missing.length ? missing : yong.length ? yong : [genMe];
  const foodEl = pickOf(foodPool, S('food-el'));
  const dish = pickOf(FOODS[foodEl].dishes, S('food-dish'));
  const food = { el: foodEl, label: FOODS[foodEl].label, dish, line: `오늘 한 끼는 ${dish} 어때? ${FOODS[foodEl].label}` };

  /* ── ⑤ 좋은 시간대 ── */
  const scored = SIJIN.map((slot, idx) => {
    const bEl = slotBranchEl(slot.branch);
    let score = 0;
    const rel = relToday(bEl);
    if (rel === 'generatedBy') score += 3;
    else if (rel === 'same') score += 2;
    else if (rel === 'generates') score += 1;
    else if (rel === 'overcomeBy') score -= 3;
    const brel = branchRelation(myDayBranch, slot.branch);
    if (brel === '육합') score += 2;
    else if (brel === '원진') score -= 2;
    else if (brel === '충') score -= 3;
    // 오늘 일진 지지와 그 시간대의 관계 — 날마다 시간대 순서가 달라지게 하는 축
    const trel = branchRelation(day.pillars.day.branch.ko, slot.branch);
    if (trel === '육합') score += 2;
    else if (trel === '원진') score -= 1;
    else if (trel === '충') score -= 2;
    // 같은 점수일 때 날마다·사주마다 순서가 돌도록 아주 작은 시드 지터(0~0.9)만 더한다
    const jitter = rngOf(S(`time-${idx}`))() * 0.9;
    return { slot, idx, score: score + jitter };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const asSlot = (x) => ({ branch: x.slot.branch, label: x.slot.label, text: x.slot.text, start: x.slot.start, end: x.slot.end, score: Math.round(x.score * 100) / 100 });
  const pickSlot = (x) => asSlot(x);
  const times = {
    focus: pickSlot(scored[0]),
    talk: pickSlot(scored[1]),
    go: pickSlot(scored[2]),
    rest: pickSlot(scored[3]),
    avoid: pickSlot(scored[scored.length - 1]),
  };

  /* ── ⑥ 오늘의 금기 행동 ── */
  const rel = branchRelation(myDayBranch, day.pillars.day.branch.ko) || '';
  const relKey = rel === '같은 글자' ? '같은 글자' : rel; // 육합 | 충 | 원진 | 같은 글자 | ''
  const group = tenGodGroupOf(saju, todayStemIdx);
  const relLines = AVOID_REL[relKey] || AVOID_REL[''];
  const groupLines = AVOID_GROUP[group] || [];
  const avoidPool = [...relLines, ...groupLines];
  const avoidTpl = pickOf(avoidPool, S('avoid'));
  const avoidTime = times.avoid;
  const timeBound = avoidTpl.includes('{time}');
  const avoidAction = {
    text: avoidTpl.replace('{time}', avoidTime.text),
    short: AVOID_SHORT[relKey] || AVOID_SHORT[''],
    relation: relKey,
    group,
    time: avoidTime.label,
    timeText: avoidTime.text,
    timeBound,
  };

  /* ── ⑦ 오늘의 케미 상대 ── */
  const chemiKey = relToday(dStemEl);
  const chemiDef = CHEMI[chemiKey] || CHEMI.same;
  const chemi = { key: chemiKey, title: chemiDef.title, text: pickOf(chemiDef.lines, S('chemi')) };

  /* ── ⑧ 오늘의 행운 미션 ── */
  const missionDef = MISSIONS[foodEl];
  const mission = { el: foodEl, label: missionDef.label, text: pickOf(missionDef.list, S('mission')) };

  return {
    date: dateStr,
    dateLabel: pickDateLabel(dateStr),
    weekday: weekdayKo(dateStr),
    dayGanji: day.pillars.day.ko,
    dayGanjiHan: day.pillars.day.han,
    dayMaster: saju.dayMaster.ko,
    myEl,
    todayEls,
    seed: seedBase,
    color,
    surname,
    number,
    food,
    times,
    avoidAction,
    chemi,
    mission,
    funNote: '재미로 보는 오늘의 사주 PICK이야 · 실제 성격·궁합·운세 판정이 아니야 (참고용 놀이)',
    watermark: '궁금하면 500원 · 사주 500원',
  };
}

/** 지지 → 오행 (SIJIN 계산용) */
const BRANCH_ELEMENT = {
  자: '수', 축: '토', 인: '목', 묘: '목', 진: '토', 사: '화',
  오: '화', 미: '토', 신: '금', 유: '금', 술: '토', 해: '수',
};
function slotBranchEl(branch) {
  return BRANCH_ELEMENT[branch] || '';
}

/** 오늘 천간이 내 일간에게 어떤 십성 묶음인지 (표시에는 안 쓰고 금기 템플릿 고르기에만) */
function tenGodGroupOf(saju, targetStemIdx) {
  const rel = elementRelation(saju.dayMaster.el, stemElement(targetStemIdx));
  const samePolarity = stemYang(saju.dayMaster.stemIdx) === stemYang(targetStemIdx);
  if (rel === 'same') return samePolarity ? '비겁' : '비겁';
  if (rel === 'generates') return '식상';
  if (rel === 'overcomes') return '재성';
  if (rel === 'overcomeBy') return '관성';
  return '인성';
}

function stemElement(idx) {
  return STEM_ELEMENTS[idx] || '';
}
function stemYang(idx) {
  return idx % 2 === 0;
}
const STEM_ELEMENTS = ['목', '목', '화', '화', '토', '토', '금', '금', '수', '수'];

/* ───────────────────────── 공유 문구 ───────────────────────── */

/** 공유·복사용 텍스트 한 덩어리 */
export function pickShareText(p) {
  if (!p) return '';
  const good = p.surname.good.map((x) => `${x.name}(${x.hanja})씨`).join(' · ');
  const caution = p.surname.caution.map((x) => `${x.name}(${x.hanja})씨`).join(' · ');
  return [
    `오늘의 사주 PICK · ${p.dateLabel} · ${p.dayGanji}일`,
    `🎨 오늘의 색: ${p.color.lucky.name} (${p.color.lucky.hex}) · 피할 색: ${p.color.avoid.name}`,
    `🍀 오늘 찰떡 성씨: ${good} · 조심: ${caution}`,
    `🔢 행운 숫자: ${p.number.main} (보조 ${p.number.sub.join(', ')})`,
    `🍽️ 오늘의 음식: ${p.food.dish} (${p.food.label})`,
    `⏰ 집중 ${p.times.focus.label} · 대화 ${p.times.talk.label}`,
    `🚫 오늘의 금기: ${p.avoidAction.text}`,
    `🌟 오늘의 미션: ${p.mission.text}`,
    '',
    `${p.funNote}`,
    `${p.watermark}`,
  ].join('\n');
}

/**
 * 테스트·디버그용 서명 — 이 문자열이 다르면 오늘의 PICK이 달라진 것이다.
 */
export function pickSignature(p) {
  if (!p) return '';
  return [
    p.date,
    p.dayGanji,
    p.color.lucky.el,
    p.color.avoid.el,
    p.surname.good.map((x) => x.name).join(''),
    p.surname.caution.map((x) => x.name).join(''),
    p.number.main,
    p.food.dish,
    p.times.focus.branch,
    p.times.talk.branch,
    p.times.avoid.branch,
    p.avoidAction.text,
    p.chemi.text,
    p.mission.text,
  ].join('|');
}
