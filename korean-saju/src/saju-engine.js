/**
 * saju-engine.js — 만세력(四柱八字) 계산 엔진 · Korean Saju 글로벌판
 *
 * work_saju500/src/saju-engine.js 의 계산 규칙(입춘 기준 년주, 12절 + 오호둔법 월주, 60갑자 일주,
 * 오서둔법 시주, 대운 순행/역행)을 그대로 쓰되, 시간 처리를 전 세계 출생지에 맞게 일반화했다.
 *
 *  · 출생지 IANA 시간대(Intl.DateTimeFormat)로 그 날짜·시각의 실제 UTC 오프셋(서머타임 자동)을 구한다.
 *  · 서머타임이 있으면 벽시계에서 그 차이(+60분 등)를 빼서 '표준시'로 되돌린다.
 *  · 진태양시 보정: 시간대 표준 자오선과 출생지 경도의 차이 × 4분 (solarTimeAdj, 기본 켜짐).
 *  · 시주·일주·일주 경계(23시)는 이렇게 보정한 지방 태양시(pillarClock)로, 년주·월주는 실제 UTC
 *    시점(jdUT)을 절입 시각과 비교해 정한다.
 */
import {
  solarTermsOfYear,
  monthBoundaries,
  JEOL_TO_MONTH,
  gregorianToJDN,
  jdnToGregorian,
  localToUtcMs,
  utcMsToJd,
  resolveOffsetMinutes,
  localTimeStatus,
  standardOffsetMinutes,
  trueSolarCorrectionMinutes,
  isValidTimeZone,
  jdToZonedParts,
  SOLAR_TERM_EN,
} from './astro.js';
import { lunarToSolar, solarToLunar } from './lunar.js';

export { solarTermsOfYear, jdToZonedParts, SOLAR_TERM_EN };

export const KST = 'Asia/Seoul';
export const SEOUL_LONGITUDE = 127.5;

/* ───────────────────────── 기본 데이터 ───────────────────────── */

export const STEMS = [
  { ko: '갑', han: '甲', el: '목', yang: true },
  { ko: '을', han: '乙', el: '목', yang: false },
  { ko: '병', han: '丙', el: '화', yang: true },
  { ko: '정', han: '丁', el: '화', yang: false },
  { ko: '무', han: '戊', el: '토', yang: true },
  { ko: '기', han: '己', el: '토', yang: false },
  { ko: '경', han: '庚', el: '금', yang: true },
  { ko: '신', han: '辛', el: '금', yang: false },
  { ko: '임', han: '壬', el: '수', yang: true },
  { ko: '계', han: '癸', el: '수', yang: false },
];

export const BRANCHES = [
  { ko: '자', han: '子', el: '수', yang: true, animal: '쥐', hidden: ['계'], weights: [1] },
  { ko: '축', han: '丑', el: '토', yang: false, animal: '소', hidden: ['기', '계', '신'], weights: [0.6, 0.25, 0.15] },
  { ko: '인', han: '寅', el: '목', yang: true, animal: '호랑이', hidden: ['갑', '병', '무'], weights: [0.6, 0.25, 0.15] },
  { ko: '묘', han: '卯', el: '목', yang: false, animal: '토끼', hidden: ['을'], weights: [1] },
  { ko: '진', han: '辰', el: '토', yang: true, animal: '용', hidden: ['무', '을', '계'], weights: [0.6, 0.25, 0.15] },
  { ko: '사', han: '巳', el: '화', yang: false, animal: '뱀', hidden: ['병', '경', '무'], weights: [0.6, 0.25, 0.15] },
  { ko: '오', han: '午', el: '화', yang: true, animal: '말', hidden: ['정', '기'], weights: [0.7, 0.3] },
  { ko: '미', han: '未', el: '토', yang: false, animal: '양', hidden: ['기', '정', '을'], weights: [0.6, 0.25, 0.15] },
  { ko: '신', han: '申', el: '금', yang: true, animal: '원숭이', hidden: ['경', '임', '무'], weights: [0.6, 0.25, 0.15] },
  { ko: '유', han: '酉', el: '금', yang: false, animal: '닭', hidden: ['신'], weights: [1] },
  { ko: '술', han: '戌', el: '토', yang: true, animal: '개', hidden: ['무', '신', '정'], weights: [0.6, 0.25, 0.15] },
  { ko: '해', han: '亥', el: '수', yang: false, animal: '돼지', hidden: ['임', '갑'], weights: [0.7, 0.3] },
];

export const ELEMENTS = ['목', '화', '토', '금', '수'];
export const ELEMENT_HANJA = { 목: '木', 화: '火', 토: '土', 금: '金', 수: '水' };
export const ELEMENT_COLOR = { 목: '#3f9d6b', 화: '#e2564d', 토: '#c79a4b', 금: '#8d93a8', 수: '#3f6fa8' };

const STEM_INDEX = Object.fromEntries(STEMS.map((s, i) => [s.ko, i]));
const BRANCH_INDEX = Object.fromEntries(BRANCHES.map((b, i) => [b.ko, i]));

/** 상생: 목→화→토→금→수→목 */
const GENERATES = { 목: '화', 화: '토', 토: '금', 금: '수', 수: '목' };
/** 상극: 목→토→수→화→금→목 */
const OVERCOMES = { 목: '토', 토: '수', 수: '화', 화: '금', 금: '목' };

export function elementThatGenerates(el) {
  return Object.keys(GENERATES).find((k) => GENERATES[k] === el);
}

export function elementThatOvercomes(el) {
  return Object.keys(OVERCOMES).find((k) => OVERCOMES[k] === el);
}

/** 두 오행의 관계: same | generates(내가 생함) | generatedBy(나를 생함) | overcomes | overcomeBy */
export function elementRelation(mine, other) {
  if (mine === other) return 'same';
  if (GENERATES[mine] === other) return 'generates';
  if (GENERATES[other] === mine) return 'generatedBy';
  if (OVERCOMES[mine] === other) return 'overcomes';
  if (OVERCOMES[other] === mine) return 'overcomeBy';
  return 'none';
}

export const TEN_GODS = ['비견', '겁재', '식신', '상관', '편재', '정재', '편관', '정관', '편인', '정인'];

/** 일간 대비 다른 천간의 십성 */
export function tenGodOf(dayStemIdx, targetStemIdx) {
  const day = STEMS[dayStemIdx];
  const tar = STEMS[targetStemIdx];
  const rel = elementRelation(day.el, tar.el);
  const samePolarity = day.yang === tar.yang;
  switch (rel) {
    case 'same':
      return samePolarity ? '비견' : '겁재';
    case 'generates':
      return samePolarity ? '식신' : '상관';
    case 'overcomes':
      return samePolarity ? '편재' : '정재';
    case 'overcomeBy':
      return samePolarity ? '편관' : '정관';
    case 'generatedBy':
      return samePolarity ? '편인' : '정인';
    default:
      return '비견';
  }
}

/** 십성 → 오행 역할군 */
export const TEN_GOD_GROUP = {
  비견: '비겁', 겁재: '비겁',
  식신: '식상', 상관: '식상',
  편재: '재성', 정재: '재성',
  편관: '관성', 정관: '관성',
  편인: '인성', 정인: '인성',
};

/** 지지 → 계절 */
export function seasonOfBranch(branchIdx) {
  if ([2, 3].includes(branchIdx)) return '봄';
  if ([5, 6].includes(branchIdx)) return '여름';
  if ([8, 9].includes(branchIdx)) return '가을';
  if ([11, 0].includes(branchIdx)) return '겨울';
  return '환절기';
}

/** 60갑자 인덱스 → { stemIdx, branchIdx, ko, han } */
export function ganzhiAt(index) {
  const i = ((index % 60) + 60) % 60;
  const s = i % 10;
  const b = i % 12;
  return {
    index: i,
    stemIdx: s,
    branchIdx: b,
    ko: STEMS[s].ko + BRANCHES[b].ko,
    han: STEMS[s].han + BRANCHES[b].han,
  };
}

/* ───────────────────────── 신살 ───────────────────────── */

const SAMHAP = {
  인오술: { 도화: '묘', 역마: '신', 화개: '술' },
  해묘미: { 도화: '자', 역마: '사', 화개: '미' },
  신자진: { 도화: '유', 역마: '인', 화개: '진' },
  사유축: { 도화: '오', 역마: '해', 화개: '축' },
};

function samhapKeyOf(branchIdx) {
  const ko = BRANCHES[branchIdx].ko;
  if (['인', '오', '술'].includes(ko)) return '인오술';
  if (['해', '묘', '미'].includes(ko)) return '해묘미';
  if (['신', '자', '진'].includes(ko)) return '신자진';
  return '사유축';
}

const CHEONEUL = {
  갑: ['축', '미'], 을: ['자', '신'], 병: ['해', '유'], 정: ['해', '유'],
  무: ['축', '미'], 기: ['자', '신'], 경: ['축', '미'], 신: ['인', '오'],
  임: ['묘', '사'], 계: ['묘', '사'],
};

function detectSinsal(pillars, dayStemKo) {
  const all = [];
  const branches = [
    ['년지', pillars.year.branchIdx],
    ['월지', pillars.month.branchIdx],
    ['일지', pillars.day.branchIdx],
  ];
  if (pillars.hour) branches.push(['시지', pillars.hour.branchIdx]);

  for (const base of ['년지', '일지']) {
    const bIdx = base === '년지' ? pillars.year.branchIdx : pillars.day.branchIdx;
    const key = samhapKeyOf(bIdx);
    for (const [name, target] of Object.entries(SAMHAP[key])) {
      for (const [pos, b] of branches) {
        if (BRANCHES[b].ko === target) {
          all.push({ name: `${name}살`, where: pos, basis: base, desc: name });
        }
      }
    }
  }
  const targets = CHEONEUL[dayStemKo] || [];
  for (const [pos, b] of branches) {
    if (targets.includes(BRANCHES[b].ko)) {
      all.push({ name: '천을귀인', where: pos, basis: '일간', desc: '천을귀인' });
    }
  }
  const seen = new Set();
  return all.filter((s) => {
    const key = `${s.name}|${s.where}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/* ───────────────────────── 사주 세우기 ───────────────────────── */

/**
 * @param {object} input
 * @param {number} input.year   태어난 해 (양력, 또는 calendar==='lunar' 면 음력)
 * @param {number} input.month
 * @param {number} input.day
 * @param {number} [input.hour]  0~23 (출생지 벽시계)
 * @param {number} [input.minute] 0~59
 * @param {boolean} [input.unknownTime] 태어난 시간 모름
 * @param {'male'|'female'} [input.gender]  ('남'|'여' 도 받는다 — 한국판 호환)
 * @param {string} [input.name]
 * @param {'solar'|'lunar'} [input.calendar]
 * @param {boolean} [input.isLeapMonth]
 * @param {string} [input.tz] IANA 시간대 (기본 'Asia/Seoul')
 * @param {number} [input.longitude] 출생지 경도(동경 +, 서경 −). 없으면 표준 자오선
 * @param {string} [input.location] 도시/지역 이름 (표시용)
 * @param {boolean} [input.solarTimeAdj] 진태양시 보정 (기본: 켬 — 글로벌판)
 * @param {'midnight'|'zi23'} [input.dayBoundary]
 */
export function computeSaju(input) {
  const calendar = input.calendar === 'lunar' ? 'lunar' : 'solar';
  const isLeapMonth = calendar === 'lunar' && !!input.isLeapMonth;
  let solarInput = { year: Number(input.year), month: Number(input.month), day: Number(input.day) };

  if (!Number.isFinite(solarInput.year) || !Number.isFinite(solarInput.month) || !Number.isFinite(solarInput.day)) {
    return { ok: false, error: 'Please check your birth date.' };
  }
  if (calendar === 'lunar') {
    const conv = lunarToSolar(solarInput.year, solarInput.month, solarInput.day, isLeapMonth);
    if (!conv.ok) return { ok: false, error: conv.error || 'That lunar date could not be converted.' };
    solarInput = { year: conv.year, month: conv.month, day: conv.day };
  }

  const { year, month, day } = solarInput;
  const unknownTime = !!input.unknownTime || input.hour === null || input.hour === undefined;
  // 시간을 모를 때는 정오를 기준점으로 쓴다. 자정을 기준점으로 잡으면 DST 보정(−60분)이
  // 날짜를 전날로 넘겨 일주가 하루 어긋나기 때문이다.
  let hour = unknownTime ? 12 : Number(input.hour);
  let minute = unknownTime ? 0 : Number(input.minute || 0);

  if (year < 1900 || year > 2100) {
    return {
      ok: false,
      error: calendar === 'lunar'
        ? 'Lunar dates are supported for solar years 1900–2100. Please pick another date.'
        : 'Only birth dates between 1900 and 2100 can be calculated.',
    };
  }

  // 달력에 실제로 있는 날짜인지 (2월 31일·평년 2월 29일 등 거부)
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return { ok: false, error: 'Please check your birth date.' };
  }
  const dateCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    month < 1 || month > 12 || day < 1 ||
    dateCheck.getUTCFullYear() !== year || dateCheck.getUTCMonth() !== month - 1 || dateCheck.getUTCDate() !== day
  ) {
    return { ok: false, error: 'That date does not exist. Please check your birth date.' };
  }

  if (!unknownTime) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
      return { ok: false, error: 'Please check the birth time.' };
    }
  }

  const dayBoundary = input.dayBoundary === 'zi23' ? 'zi23' : 'midnight';
  // 글로벌판은 진태양시 보정이 기본 켜짐. 명시적으로 false 를 준 경우에만 끈다.
  const solarTimeAdj = input.solarTimeAdj === undefined ? true : !!input.solarTimeAdj;

  const tz = isValidTimeZone(input.tz) ? input.tz : KST;

  // DST 전환일: 건너뛴 시각(gap)은 거부하고, 두 번 반복되는 시각(ambiguous)은 앞선 해석을 쓴다.
  let dstAmbiguous = false;
  if (!unknownTime) {
    const status = localTimeStatus(tz, year, month, day, hour, minute);
    if (status.kind === 'gap') {
      const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
      return {
        ok: false,
        error: `${hhmm} did not exist on ${year}-${month}-${day} in ${tz} — the clocks jumped forward for daylight saving. Please check your birth time.`,
      };
    }
    if (status.kind === 'ambiguous') dstAmbiguous = true;
  }

  const stdOffsetMin = standardOffsetMinutes(tz, year);
  const actualOffsetMin = resolveOffsetMinutes(tz, year, month, day, hour, minute);
  const dstShiftMinutes = actualOffsetMin - stdOffsetMin;

  const givenLongitude = Number(input.longitude);
  const longitude = input.longitude !== undefined && input.longitude !== '' && Number.isFinite(givenLongitude) && Math.abs(givenLongitude) <= 180
    ? givenLongitude
    : tz === KST ? SEOUL_LONGITUDE : (stdOffsetMin / 60) * 15; // 서울은 127.5°E(한국판과 같은 −30분), 그 밖은 표준 자오선(보정 0)
  const solarCorrectionMinutes = solarTimeAdj && !unknownTime
    ? trueSolarCorrectionMinutes(longitude, stdOffsetMin)
    : 0;

  // ① 지방 태양시(표준시로 되돌린 벽시계 + 경도 보정) — 일주·시주·일주 경계에 쓴다
  let t = normalizeClock({
    year,
    month,
    day,
    hour,
    minute: minute - dstShiftMinutes + solarCorrectionMinutes,
  });

  // ② 실제 UTC 시점 — 년주·월주(절입 비교)와 대운에 쓴다
  const utcMs = localToUtcMs(tz, year, month, day, hour, minute);
  const jdUT = utcMsToJd(utcMs);

  /* ── 년주: 입춘 기준 ── */
  const ipchun = solarTermsOfYear(t.year).find((x) => x.name === '입춘');
  const solarYear = jdUT < ipchun.jd ? t.year - 1 : t.year;

  /* ── 월주: 12절 경계 + 오호둔법 ── */
  const boundaries = monthBoundaries(t.year);
  let lastJeol = null;
  for (const b of boundaries) {
    if (b.jd <= jdUT) lastJeol = b;
    else break;
  }
  if (!lastJeol) return { ok: false, error: 'Could not calculate the solar terms.' };
  const monthIndex = JEOL_TO_MONTH[lastJeol.name]; // 0 = 인월

  const yearGz = ganzhiAt(solarYear - 4);
  const yearStemIdx = yearGz.stemIdx;
  const monthStemIdx = ((yearStemIdx % 5) * 2 + 2 + monthIndex) % 10;
  const monthBranchIdx = (2 + monthIndex) % 12; // 인(2)부터

  /* ── 일주: 60갑자 순환 (지방 태양시 날짜 기준) ── */
  let jdnLocal = gregorianToJDN(t.year, t.month, t.day);
  if (dayBoundary === 'zi23' && t.hour === 23) jdnLocal += 1;
  const dayGzIndex = ((jdnLocal + 49) % 60 + 60) % 60;
  const dayGz = ganzhiAt(dayGzIndex);
  const dayStemIdx = dayGz.stemIdx;

  /* ── 시주: 오서둔법 ── */
  let hourPillar = null;
  if (!unknownTime) {
    const hourBranchIdx = Math.floor(((t.hour + 1) % 24) / 2) % 12; // 23,0시 → 자(0)
    const hourStemIdx = (dayStemIdx * 2 + hourBranchIdx) % 10;
    hourPillar = {
      stemIdx: hourStemIdx,
      branchIdx: hourBranchIdx,
      ko: STEMS[hourStemIdx].ko + BRANCHES[hourBranchIdx].ko,
      han: STEMS[hourStemIdx].han + BRANCHES[hourBranchIdx].han,
      stem: STEMS[hourStemIdx],
      branch: BRANCHES[hourBranchIdx],
    };
  }

  const pillars = {
    year: buildPillar(yearGz.stemIdx, yearGz.branchIdx),
    month: buildPillar(monthStemIdx, monthBranchIdx),
    day: buildPillar(dayStemIdx, dayGz.branchIdx),
    hour: hourPillar ? buildPillar(hourPillar.stemIdx, hourPillar.branchIdx) : null,
  };

  /* ── 오행 분포 ── */
  const chars = [];
  const pushChar = (pos, label, part, idx) => {
    const item = part === 'stem' ? STEMS[idx] : BRANCHES[idx];
    chars.push({ pos, label, part, ko: item.ko, han: item.han, el: item.el, yang: item.yang });
  };
  pushChar('년', '년간', 'stem', pillars.year.stemIdx);
  pushChar('년', '년지', 'branch', pillars.year.branchIdx);
  pushChar('월', '월간', 'stem', pillars.month.stemIdx);
  pushChar('월', '월지', 'branch', pillars.month.branchIdx);
  pushChar('일', '일간', 'stem', pillars.day.stemIdx);
  pushChar('일', '일지', 'branch', pillars.day.branchIdx);
  if (pillars.hour) {
    pushChar('시', '시간', 'stem', pillars.hour.stemIdx);
    pushChar('시', '시지', 'branch', pillars.hour.branchIdx);
  }

  const counts = { 목: 0, 화: 0, 토: 0, 금: 0, 수: 0 };
  for (const c of chars) counts[c.el] += 1;

  const weighted = { 목: 0, 화: 0, 토: 0, 금: 0, 수: 0 };
  for (const c of chars) {
    if (c.part === 'stem') weighted[c.el] += 1;
    else {
      const b = BRANCHES[BRANCH_INDEX[c.ko]];
      b.hidden.forEach((h, i) => {
        weighted[STEMS[STEM_INDEX[h]].el] += b.weights[i];
      });
    }
  }
  const totalWeighted = ELEMENTS.reduce((a, e) => a + weighted[e], 0);
  const percents = {};
  for (const e of ELEMENTS) percents[e] = Math.round((weighted[e] / totalWeighted) * 100);

  /* ── 십성 ── */
  const tenGodDetail = [];
  const tenGodCounts = Object.fromEntries(TEN_GODS.map((g) => [g, 0]));
  for (const c of chars) {
    if (c.label === '일간') {
      tenGodDetail.push({ label: c.label, ko: c.ko, tenGod: '일간(나)' });
      continue;
    }
    let god;
    if (c.part === 'stem') {
      god = tenGodOf(dayStemIdx, STEM_INDEX[c.ko]);
    } else {
      const main = BRANCHES[BRANCH_INDEX[c.ko]].hidden[0];
      god = tenGodOf(dayStemIdx, STEM_INDEX[main]);
    }
    tenGodDetail.push({ label: c.label, ko: c.ko, tenGod: god });
    tenGodCounts[god] += 1;
  }

  /* ── 신강·신약 ── */
  const strength = calcStrength(dayStemIdx, pillars);

  /* ── 계절·조후 ── */
  const season = seasonOfBranch(monthBranchIdx);
  const dayEl = STEMS[dayStemIdx].el;
  const seasonal = describeSeason(season, dayEl, monthBranchIdx);

  /* ── 신살 ── */
  const sinsal = detectSinsal(pillars, STEMS[dayStemIdx].ko);

  const dayMaster = {
    stemIdx: dayStemIdx,
    ko: STEMS[dayStemIdx].ko,
    han: STEMS[dayStemIdx].han,
    el: dayEl,
    yang: STEMS[dayStemIdx].yang,
    label: `${STEMS[dayStemIdx].ko}${ELEMENT_HANJA[dayEl]}(${dayEl} ${STEMS[dayStemIdx].yang ? '양' : '음'})`,
  };

  /* ── 대운(大運) ── */
  const genderRaw = input.gender === '남' || input.gender === 'male' ? '남' : '여';
  const monthGzIndex = ganzhiIndexOf(monthStemIdx, monthBranchIdx);
  const daeun = computeDaeun({
    jdUT,
    yearStemYang: STEMS[yearStemIdx].yang,
    monthGzIndex,
    gender: genderRaw,
    birthYear: t.year,
    dayStemIdx,
  });

  /* ── 음력 생일 정보 ── */
  const lunarBirth = solarToLunar(solarInput.year, solarInput.month, solarInput.day);
  const lunarInfo = lunarBirth.ok
    ? {
        ok: true,
        year: lunarBirth.year,
        month: lunarBirth.month,
        day: lunarBirth.day,
        isLeapMonth: lunarBirth.isLeapMonth,
        leapMonth: lunarBirth.leapMonth,
        text: `Lunar ${lunarBirth.year}-${lunarBirth.isLeapMonth ? 'leap ' : ''}${lunarBirth.month}-${lunarBirth.day}`,
      }
    : { ok: false };

  const ipchunLocal = jdToZonedParts(ipchun.jd, tz);
  const monthJeolLocal = jdToZonedParts(lastJeol.jd, tz);

  return {
    ok: true,
    input: { ...input, unknownTime, calendar, isLeapMonth, tz, longitude, solarTimeAdj, gender: genderRaw },
    calendar,
    isLeapMonth,
    solarInput,
    lunarInfo,
    gender: genderRaw,
    daeun,
    jdUT,
    utcMs,
    utcIso: new Date(utcMs).toISOString(),
    birthTz: tz,
    birthLocation: input.location || '',
    longitude,
    stdOffsetMinutes: stdOffsetMin,
    actualOffsetMinutes: actualOffsetMin,
    dstShiftMinutes,
    dstAmbiguous,
    solarCorrectionMinutes,
    /** 현지 벽시계 입력값 */
    birthWall: { year, month, day, hour, minute },
    /** 일주·시주 계산에 쓴 지방 태양시 (표준시로 되돌린 뒤 경도 보정) */
    birthKST: { ...t },
    pillarClock: { ...t },
    pillars,
    chars,
    counts,
    weighted,
    percents,
    dayMaster,
    tenGodDetail,
    tenGodCounts,
    strength,
    seasonal,
    sinsal,
    solarInfo: {
      solarYear,
      ipchunKST: ipchun.kst,
      ipchunJd: ipchun.jd,
      ipchunLocal,
      monthJeol: lastJeol.name,
      monthJeolKST: lastJeol.kst,
      monthJeolJd: lastJeol.jd,
      monthJeolLocal,
      isBeforeIpchun: jdUT < ipchun.jd,
    },
    baekja: makeBaekja(chars),
  };
}

/* ───────────────────────── 대운(大運) ───────────────────────── */

/** (천간, 지지) 쌍의 60갑자 인덱스 */
export function ganzhiIndexOf(stemIdx, branchIdx) {
  let i = ((stemIdx % 10) + 10) % 10;
  for (let k = 0; k < 6; k++) {
    if (i % 12 === ((branchIdx % 12) + 12) % 12) return i;
    i += 10;
  }
  return i % 60;
}

export function computeDaeun({ jdUT, yearStemYang, monthGzIndex, gender, birthYear, dayStemIdx = 0 }) {
  const male = gender !== '여';
  const forward = yearStemYang === male; // 양남음녀 순행
  const bounds = monthBoundaries(birthYear);
  const target = forward
    ? bounds.find((b) => b.jd > jdUT) || bounds[bounds.length - 1]
    : [...bounds].reverse().find((b) => b.jd < jdUT) || bounds[0];
  const days = Math.abs(target.jd - jdUT);
  const yearsF = days / 3;
  let startAge = Math.floor(yearsF);
  let startMonths = Math.round((yearsF - startAge) * 12);
  if (startMonths >= 12) {
    startAge += 1;
    startMonths -= 12;
  }

  const list = [];
  for (let i = 0; i < 10; i++) {
    const gz = ganzhiAt(monthGzIndex + (forward ? i + 1 : -(i + 1)));
    const stemGod = tenGodOf(dayStemIdx, gz.stemIdx);
    const mainHidden = BRANCHES[gz.branchIdx].hidden[0];
    const branchGod = tenGodOf(dayStemIdx, STEMS.findIndex((s) => s.ko === mainHidden));
    list.push({
      index: i,
      ganji: gz.ko,
      han: gz.han,
      stemIdx: gz.stemIdx,
      branchIdx: gz.branchIdx,
      stemGod,
      branchGod,
      group: TEN_GOD_GROUP[stemGod],
      branchGroup: TEN_GOD_GROUP[branchGod],
      startAge: startAge + i * 10,
      endAge: startAge + i * 10 + 9,
      startYear: birthYear + startAge + i * 10,
      endYear: birthYear + startAge + i * 10 + 9,
    });
  }

  return {
    forward,
    direction: forward ? 'forward' : 'reverse',
    startAge,
    startMonths,
    startAgeText: startMonths ? `${startAge} yrs ${startMonths} mo` : `${startAge} yrs`,
    basisJeol: target.name,
    basisJeolKST: target.kst,
    daysToJeol: Number(days.toFixed(3)),
    list,
  };
}

/** 오늘(연도)에 해당하는 대운 · 대운 안에서의 나이 */
export function currentDaeun(saju, dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const birth = saju.solarInput || saju.input || {};
  if (!saju.daeun || !saju.daeun.list || !saju.daeun.list.length) return null;
  const birthJdn = gregorianToJDN(birth.year, birth.month, birth.day);
  const todayJdn = gregorianToJDN(y, m, d);
  const ageDays = todayJdn - birthJdn;
  const age = ageDays / 365.2425;
  const list = saju.daeun.list;
  for (const item of list) {
    if (age >= item.startAge && age < item.startAge + 10) {
      return { ...item, age: Number(age.toFixed(1)), elapsed: Number((age - item.startAge).toFixed(1)) };
    }
  }
  const first = list[0];
  const last = list[list.length - 1];
  if (age < first.startAge) {
    return { ...first, age: Number(age.toFixed(1)), elapsed: Number((age - first.startAge).toFixed(1)), beforeStart: true };
  }
  return { ...last, age: Number(age.toFixed(1)), elapsed: Number((age - last.startAge).toFixed(1)), afterEnd: true };
}

function normalizeClock({ year, month, day, hour, minute }) {
  let dh = 0;
  while (minute < 0) { minute += 60; hour -= 1; }
  while (minute >= 60) { minute -= 60; hour += 1; }
  while (hour < 0) { hour += 24; dh -= 1; }
  while (hour >= 24) { hour -= 24; dh += 1; }
  const out = { year, month, day, hour, minute };
  if (dh !== 0) {
    const jdn = gregorianToJDN(year, month, day) + dh;
    const g = jdnToGregorian(jdn);
    out.year = g.y; out.month = g.m; out.day = g.d;
  }
  return out;
}

function buildPillar(stemIdx, branchIdx) {
  const s = STEMS[stemIdx];
  const b = BRANCHES[branchIdx];
  return {
    stemIdx,
    branchIdx,
    stem: s,
    branch: b,
    ko: s.ko + b.ko,
    han: s.han + b.han,
    el: s.el,
    branchEl: b.el,
  };
}

function makeBaekja(chars) {
  const byPos = { 년: {}, 월: {}, 일: {}, 시: {} };
  for (const c of chars) byPos[c.pos][c.part] = c;
  return ['년', '월', '일', '시']
    .filter((p) => byPos[p].stem)
    .map((p) => ({ pos: p, stem: byPos[p].stem, branch: byPos[p].branch }));
}

function calcStrength(dayStemIdx, pillars) {
  const dayEl = STEMS[dayStemIdx].el;
  const support = { 비겁: 1, 인성: 0.92 };
  const drain = { 식상: 0.55, 재성: 0.62, 관성: 0.68 };

  let sup = 0;
  let dr = 0;
  const detail = [];

  const add = (el, weight, label) => {
    const rel = elementRelation(dayEl, el);
    let group;
    if (rel === 'same') group = '비겁';
    else if (rel === 'generatedBy') group = '인성';
    else if (rel === 'generates') group = '식상';
    else if (rel === 'overcomes') group = '재성';
    else group = '관성';
    const score = (support[group] ?? drain[group] ?? 0) * weight;
    if (support[group]) sup += score;
    else dr += score;
    detail.push({ label, el, group, weight, score: Number(score.toFixed(2)) });
  };

  add(pillars.month.branchEl, 3.0, '월지(월령)');
  add(pillars.day.branchEl, 1.4, '일지');
  add(pillars.year.branchEl, 1.0, '년지');
  if (pillars.hour) add(pillars.hour.branchEl, 1.0, '시지');
  add(pillars.year.stem.el, 1.0, '년간');
  add(pillars.month.stem.el, 1.0, '월간');
  if (pillars.hour) add(pillars.hour.stem.el, 1.0, '시간');

  const total = sup + dr;
  const supportPct = total > 0 ? (sup / total) * 100 : 50;

  let level, label;
  if (supportPct >= 63) { level = '태강'; label = 'Very Strong'; }
  else if (supportPct >= 55) { level = '신강'; label = 'Strong'; }
  else if (supportPct >= 45) { level = '중화'; label = 'Balanced'; }
  else if (supportPct >= 37) { level = '신약'; label = 'Gentle'; }
  else { level = '태약'; label = 'Very Gentle'; }

  const gen = elementThatGenerates(dayEl);
  const gwan = elementThatOvercomes(dayEl);
  const yongsin = level === '신강' || level === '태강'
    ? [GENERATES[dayEl], OVERCOMES[dayEl], gwan]
    : [gen, dayEl];
  const uniqueYongsin = [...new Set(yongsin)];

  return {
    supportPct: Number(supportPct.toFixed(1)),
    supportScore: Number(sup.toFixed(2)),
    drainScore: Number(dr.toFixed(2)),
    level,
    label,
    detail,
    yongsin: uniqueYongsin,
  };
}

function describeSeason(season, dayEl, monthBranchIdx) {
  const branch = BRANCHES[monthBranchIdx];
  const rel = elementRelation(dayEl, branch.el);
  const relText = {
    same: 'the same energy is doubled here',
    generatedBy: 'a supporting energy feeds you here',
    generates: 'you pour your energy outward here',
    overcomes: 'you have to work to hold this energy',
    overcomeBy: 'this energy presses and disciplines you',
  }[rel];
  const 조후 = {
    봄: 'Wood energy is rising — a season of beginnings',
    여름: 'Fire energy is blazing — a season of warmth and visibility',
    가을: 'Metal energy is crisp — a season of clarity and trimming',
    겨울: 'Water energy is sinking — a season of depth and storing',
    환절기: 'Earth energy holds the turning point together',
  }[season];
  const tempHint = {
    목: 'the force that grows and reaches',
    화: 'the force that shines and warms',
    토: 'the force that centers and holds',
    금: 'the force that cuts and refines',
    수: 'the force that flows and seeps in',
  }[dayEl];
  return { season, monthBranch: branch.ko, monthBranchEl: branch.el, relation: rel, relText, 조후, tempHint };
}
