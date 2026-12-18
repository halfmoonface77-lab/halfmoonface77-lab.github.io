/**
 * astro.js — 태양 황경 계산 + 24절기 시각 산출 + IANA 시간대/DST/진태양시 보정 (Korean Saju 글로벌판)
 *
 * 방식
 *  1) VSOP87D 지구 궤도 급수(황경 L, 황위 B, 반지름 R)로 태양의 시지구 황경을 구한다. (work_saju500/src/astro.js 와 같은 계산)
 *  2) "겉보기 황경 = 목표값" 을 뉴턴 반복으로 풀어 절기 시각(UT 율리우스일)을 얻는다.
 *  3) 출생지의 IANA 시간대(Intl.DateTimeFormat)로 그 날짜·시각의 실제 UTC 오프셋(서머타임 자동 반영)을 구해
 *     출생 벽시계 시각 → UT 율리우스일로 바꾼다.
 *  4) 진태양시 보정: 시간대의 표준 자오선(standard offset × 15°)과 출생지 경도(longitude)의 차이 × 4분.
 *     (서울 127.5°E, 표준자오선 135°E → −30분 — 한국판과 같은 값)
 *
 * 정확도: 절기 계산은 한국판과 동일(1900~2100년 24절기 5,025건 대조 최대 오차 38초).
 *        시간대 오프셋은 브라우저/Node 의 ICU 시간대 데이터(Intl)를 그대로 쓴다.
 */
import { EARTH_L, EARTH_B, EARTH_R } from './vsop87d-earth.js';

const RAD = Math.PI / 180;

export const norm360 = (x) => ((x % 360) + 360) % 360;
export const norm180 = (x) => {
  const v = norm360(x);
  return v > 180 ? v - 360 : v;
};

/* ───────────────────────── 달력 ↔ 율리우스일 ───────────────────────── */

/** 그레고리력 날짜 → 율리우스일 번호(정오 기준 정수) */
export function gregorianToJDN(y, m, d) {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return (
    d +
    Math.floor((153 * mm + 2) / 5) +
    365 * yy +
    Math.floor(yy / 4) -
    Math.floor(yy / 100) +
    Math.floor(yy / 400) -
    32045
  );
}

/** 율리우스일 → 그레고리력 {y,m,d} */
export function jdnToGregorian(jdn) {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const dd = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * dd) / 4);
  const mm = Math.floor((5 * e + 2) / 153);
  return {
    d: e - Math.floor((153 * mm + 2) / 5) + 1,
    m: mm + 3 - 12 * Math.floor(mm / 10),
    y: 100 * b + dd - 4800 + Math.floor(mm / 10),
  };
}

const MS_PER_DAY = 86400000;
/** 1970-01-01T00:00:00Z 의 율리우스일 */
export const UNIX_EPOCH_JD = 2440587.5;

export function utcMsToJd(ms) {
  return ms / MS_PER_DAY + UNIX_EPOCH_JD;
}
export function jdToUtcMs(jd) {
  return (jd - UNIX_EPOCH_JD) * MS_PER_DAY;
}

/* ───────────────────────── IANA 시간대 (Intl) ───────────────────────── */

const dtfCache = new Map();

function partsFormatter(tz) {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    dtfCache.set(tz, f);
  }
  return f;
}

/** IANA 이름이 이 기기의 ICU 데이터에 있는지 */
export function isValidTimeZone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

/**
 * 특정 UTC 시점의 시간대 오프셋(분). 동쪽이 양수 (서울 +540, 뉴욕 표준 −300, 여름 −240).
 * @param {string} tz IANA 시간대
 * @param {number|Date} utcMsOrDate UTC 시점
 */
export function tzOffsetMinutes(tz, utcMsOrDate) {
  const date = utcMsOrDate instanceof Date ? utcMsOrDate : new Date(utcMsOrDate);
  const parts = partsFormatter(tz).formatToParts(date);
  const map = {};
  for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
  const asUTC = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );
  // 초 절삭 오차를 없애기 위해 실제 시각의 밀리초를 뺀다
  const msWithoutSubSecond = date.getTime() - (date.getTime() % 1000);
  return Math.round((asUTC - msWithoutSubSecond) / 60000);
}

/**
 * 시간대의 표준 오프셋(분) — 그 해에 서머타임이 없는 쪽의 오프셋.
 * 남반구(호주 등)는 1월이 서머타임이라 12개월을 모두 표본으로 최솟값을 쓴다.
 */
export function standardOffsetMinutes(tz, year) {
  let min = Infinity;
  for (let m = 0; m < 12; m += 1) {
    const off = tzOffsetMinutes(tz, Date.UTC(year, m, 15, 12, 0, 0));
    if (off < min) min = off;
  }
  return min;
}

/**
 * 그날·그 시각(현지 벽시계)의 실제 UTC 오프셋(분). 서머타임이면 +60분이 더 붙는다.
 * 두 번 훑어 DST 전환일 근처에서도 맞는 오프셋을 고른다.
 */
export function resolveOffsetMinutes(tz, y, m, d, hour = 0, minute = 0) {
  const naive = Date.UTC(y, m - 1, d, hour, minute, 0);
  let off = tzOffsetMinutes(tz, naive);
  const utc = naive - off * 60000;
  const off2 = tzOffsetMinutes(tz, utc);
  if (off2 !== off) off = off2;
  return off;
}

/** 현지 벽시계 시각 → UTC 밀리초 */
export function localToUtcMs(tz, y, m, d, hour = 0, minute = 0) {
  const naive = Date.UTC(y, m - 1, d, hour, minute, 0);
  return naive - resolveOffsetMinutes(tz, y, m, d, hour, minute) * 60000;
}

/**
 * 현지 벽시계 시각이 그 시간대에서 실제로 존재하는지 판정한다.
 *  · normal    — 실제로 존재하는 시각 (offsets 1개)
 *  · gap       — 서머타임 시작으로 건너뛴 없는 시각 (예: 뉴욕 3월 전환일 02:30)
 *  · ambiguous — 서머타임 해제로 두 번 반복되는 시각 (offsets 2개, utcMs 는 앞선 해석)
 */
export function localTimeStatus(tz, y, m, d, hour = 0, minute = 0) {
  const naive = Date.UTC(y, m - 1, d, hour, minute, 0);
  const candidates = new Set([
    tzOffsetMinutes(tz, naive - 86400000),
    tzOffsetMinutes(tz, naive),
    tzOffsetMinutes(tz, naive + 86400000),
  ]);
  const matches = [];
  for (const off of candidates) {
    const utcMs = naive - off * 60000;
    const p = utcMsToZonedParts(utcMs, tz);
    if (
      p.y === y && p.m === m && p.d === d && p.hour === hour && p.minute === minute &&
      tzOffsetMinutes(tz, utcMs) === off && !matches.some((x) => x.utcMs === utcMs)
    ) {
      matches.push({ offset: off, utcMs });
    }
  }
  matches.sort((a, b) => a.utcMs - b.utcMs);
  if (!matches.length) return { kind: 'gap', offsets: [], utcMs: null };
  if (matches.length > 1) return { kind: 'ambiguous', offsets: matches.map((x) => x.offset), utcMs: matches[0].utcMs };
  return { kind: 'normal', offsets: [matches[0].offset], utcMs: matches[0].utcMs };
}

/** UTC 밀리초 → 그 시간대의 벽시계 {y,m,d,hour,minute,weekday} */
export function utcMsToZonedParts(ms, tz) {
  const parts = partsFormatter(tz).formatToParts(new Date(ms));
  const map = {};
  for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
  return {
    y: Number(map.year),
    m: Number(map.month),
    d: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

/** UT 율리우스일 → 그 시간대의 벽시계 */
export function jdToZonedParts(jd, tz) {
  return utcMsToZonedParts(jdToUtcMs(jd), tz);
}

/**
 * 진태양시 보정(분) — 표준 자오선과 출생지 경도의 차이.
 * 1° = 4분. 표준 자오선보다 서쪽이면 음수(시계보다 느리다).
 */
export function trueSolarCorrectionMinutes(longitude, standardOffsetMin) {
  if (!Number.isFinite(longitude)) return 0;
  const meridian = (standardOffsetMin / 60) * 15;
  return Math.round(4 * (longitude - meridian));
}

/* ───────────────────────── KST 기준 (한국판 호환용) ───────────────────────── */

const KST_OFFSET_DAYS = 9 / 24; // UTC+9

/** KST 기준 연/월/일/시/분 → UT 율리우스일 (한국판 호환) */
export function kstToJD(y, m, d, hour = 0, minute = 0, second = 0) {
  const jdn = gregorianToJDN(y, m, d);
  const dayFrac = (hour + minute / 60 + second / 3600) / 24;
  return jdn - 0.5 + dayFrac - KST_OFFSET_DAYS;
}

/** UT 율리우스일 → KST 날짜/시각 */
export function jdToKST(jd) {
  const local = jd + KST_OFFSET_DAYS + 0.5;
  let jdn = Math.floor(local);
  let frac = local - jdn;
  if (frac >= 1) {
    frac -= 1;
    jdn += 1;
  }
  const { y, m, d } = jdnToGregorian(jdn);
  const totalMin = frac * 1440;
  const hour = Math.floor(totalMin / 60);
  const minute = Math.floor(totalMin % 60);
  const second = Math.round((totalMin - Math.floor(totalMin)) * 60);
  return { y, m, d, hour, minute, second: second === 60 ? 59 : second };
}

/* ───────────────────────── ΔT (TT − UT) ───────────────────────── */
/** Espenak & Meeus 다항식 (초 단위). 1900~2150 구간을 촘촘히 덮는다. */
export function deltaTSeconds(jdUT) {
  const year = 2000 + (jdUT - 2451545.0) / 365.25;
  let t, u;
  if (year < 1900) {
    t = (year - 1860) / 100;
    return 7.62 + 0.5737 * t - 0.251754 * t ** 2 + 0.01680668 * t ** 3
      - 0.0004473624 * t ** 4 + t ** 5 / 233174;
  } else if (year < 1920) {
    t = year - 1900;
    return -2.79 + 1.494119 * t - 0.0598939 * t ** 2 + 0.0061966 * t ** 3 - 0.000197 * t ** 4;
  } else if (year < 1941) {
    t = year - 1920;
    return 21.20 + 0.84493 * t - 0.0761 * t ** 2 + 0.0020936 * t ** 3;
  } else if (year < 1961) {
    t = year - 1950;
    return 29.07 + 0.407 * t - t ** 2 / 233 + t ** 3 / 2547;
  } else if (year < 1986) {
    t = year - 1975;
    return 45.45 + 1.067 * t - t ** 2 / 260 - t ** 3 / 718;
  } else if (year < 2005) {
    t = year - 2000;
    return 63.86 + 0.3345 * t - 0.060374 * t ** 2 + 0.0017275 * t ** 3
      + 0.000651814 * t ** 4 + 0.00002373599 * t ** 5;
  } else if (year < 2050) {
    t = year - 2000;
    return 62.92 + 0.32217 * t + 0.005589 * t ** 2;
  } else if (year < 2150) {
    u = (year - 1820) / 100;
    return -20 + 32 * u * u - 0.5628 * (2150 - year);
  }
  u = (year - 1820) / 100;
  return -20 + 32 * u * u;
}

/* ───────────────────────── 태양 겉보기 황경 ───────────────────────── */

function seriesSum(series, tau) {
  let sum = 0;
  let tp = 1;
  for (let p = 0; p < series.length; p++) {
    let s = 0;
    const group = series[p];
    for (let i = 0; i < group.length; i++) {
      s += group[i][0] * Math.cos(group[i][1] + group[i][2] * tau);
    }
    sum += s * tp;
    tp *= tau;
  }
  return sum;
}

/** 태양의 겉보기 지심 황경 (도, 0~360). 입력은 UT 율리우스일. */
export function sunApparentLongitude(jdUT) {
  const jde = jdUT + deltaTSeconds(jdUT) / 86400;
  const tau = (jde - 2451545.0) / 365250;
  const T = tau * 10;
  const L = seriesSum(EARTH_L, tau);
  const B = seriesSum(EARTH_B, tau);
  const R = seriesSum(EARTH_R, tau);

  let lambda = norm360(L / RAD + 180);
  lambda += -0.09033 / 3600; // VSOP87 → FK5 보정

  // 장동(Δψ). 주요 항 4개(정밀도 약 0.5″ ≒ 12초).
  const moonMeanLong = norm360(218.3165 + 481267.8813 * T);
  const sunMeanLong = norm360(280.4665 + 36000.7698 * T);
  const nodeLong = norm360(125.04452 - 1934.136261 * T);
  const dpsi =
    (-17.20 * Math.sin(nodeLong * RAD)
      - 1.32 * Math.sin(2 * sunMeanLong * RAD)
      - 0.23 * Math.sin(2 * moonMeanLong * RAD)
      + 0.21 * Math.sin(2 * nodeLong * RAD)) / 3600;

  const aberration = -20.4898 / 3600 / R;
  void B;
  return norm360(lambda + dpsi + aberration);
}

/** 태양 겉보기 황경이 targetLongitude(도)가 되는 UT 율리우스일을 뉴턴법으로 구한다. */
export function solveSolarLongitude(targetLongitude, jdGuess) {
  let jd = jdGuess;
  for (let i = 0; i < 20; i++) {
    const diff = norm180(targetLongitude - sunApparentLongitude(jd));
    const step = (diff * 365.2422) / 360;
    jd += step;
    if (Math.abs(step) < 1e-8) break;
  }
  return jd;
}

/* ───────────────────────── 24절기 ───────────────────────── */

/** 달력 순서(1월 소한부터)의 24절기. lon = 태양 황경(도). */
export const SOLAR_TERMS = [
  { name: '소한', hanja: '小寒', lon: 285 },
  { name: '대한', hanja: '大寒', lon: 300 },
  { name: '입춘', hanja: '立春', lon: 315, isJeol: true }, // 인월 시작
  { name: '우수', hanja: '雨水', lon: 330 },
  { name: '경칩', hanja: '驚蟄', lon: 345, isJeol: true },
  { name: '춘분', hanja: '春分', lon: 0 },
  { name: '청명', hanja: '淸明', lon: 15, isJeol: true },
  { name: '곡우', hanja: '穀雨', lon: 30 },
  { name: '입하', hanja: '立夏', lon: 45, isJeol: true },
  { name: '소만', hanja: '小滿', lon: 60 },
  { name: '망종', hanja: '芒種', lon: 75, isJeol: true },
  { name: '하지', hanja: '夏至', lon: 90 },
  { name: '소서', hanja: '小暑', lon: 105, isJeol: true },
  { name: '대서', hanja: '大暑', lon: 120 },
  { name: '입추', hanja: '立秋', lon: 135, isJeol: true },
  { name: '처서', hanja: '處暑', lon: 150 },
  { name: '백로', hanja: '白露', lon: 165, isJeol: true },
  { name: '추분', hanja: '秋分', lon: 180 },
  { name: '한로', hanja: '寒露', lon: 195, isJeol: true },
  { name: '상강', hanja: '霜降', lon: 210 },
  { name: '입동', hanja: '立冬', lon: 225, isJeol: true },
  { name: '소설', hanja: '小雪', lon: 240 },
  { name: '대설', hanja: '大雪', lon: 255, isJeol: true },
  { name: '동지', hanja: '冬至', lon: 270 },
];

/** 절기 영문 이름 (화면·프롬프트용) */
export const SOLAR_TERM_EN = {
  소한: 'Sohan (Minor Cold)',
  대한: 'Daehan (Major Cold)',
  입춘: 'Ipchun (Start of Spring)',
  우수: 'Usu (Rain Water)',
  경칩: 'Gyeongchip (Awakening of Insects)',
  춘분: 'Chunbun (Spring Equinox)',
  청명: 'Cheongmyeong (Clear and Bright)',
  곡우: 'Gogu (Grain Rain)',
  입하: 'Ipha (Start of Summer)',
  소만: 'Soman (Grain Buds)',
  망종: 'Mangjong (Grain in Ear)',
  하지: 'Haji (Summer Solstice)',
  소서: 'Soseo (Minor Heat)',
  대서: 'Daeseo (Major Heat)',
  입추: 'Ipchu (Start of Autumn)',
  처서: 'Cheoseo (End of Heat)',
  백로: 'Baengno (White Dew)',
  추분: 'Chubun (Autumn Equinox)',
  한로: 'Hanro (Cold Dew)',
  상강: 'Sanggang (Frost Descent)',
  입동: 'Ipdong (Start of Winter)',
  소설: 'Soseol (Minor Snow)',
  대설: 'Daeseol (Major Snow)',
  동지: 'Dongji (Winter Solstice)',
};

const termCache = new Map();

/**
 * 특정 연도의 24절기 시각 (UT 율리우스일 jd + KST 호환 kst).
 * 1월 소한부터 12월 동지까지 달력 순서.
 */
export function solarTermsOfYear(year) {
  if (termCache.has(year)) return termCache.get(year);
  const out = [];
  for (let i = 0; i < SOLAR_TERMS.length; i++) {
    const t = SOLAR_TERMS[i];
    const guess = kstToJD(year, 1, 6) + i * 15.2184;
    const jd = solveSolarLongitude(t.lon, guess);
    out.push({ ...t, jd, kst: jdToKST(jd) });
  }
  termCache.set(year, out);
  return out;
}

/** 절(節) 경계 목록 — 월주를 가르는 12개 시각. 전후 연도까지 포함해 정렬해 돌려준다. */
export function monthBoundaries(year) {
  const list = [];
  for (let y = year - 1; y <= year + 1; y++) {
    for (const t of solarTermsOfYear(y)) {
      if (isJeolTerm(t.name)) list.push(t);
    }
  }
  return list.sort((a, b) => a.jd - b.jd);
}

const JEOL_NAMES = new Set(['소한', '입춘', '경칩', '청명', '입하', '망종', '소서', '입추', '백로', '한로', '입동', '대설']);
export function isJeolTerm(name) {
  return JEOL_NAMES.has(name);
}

/** 절 이름 → 월지 인덱스(0=인월) */
export const JEOL_TO_MONTH = {
  입춘: 0, 경칩: 1, 청명: 2, 입하: 3, 망종: 4, 소서: 5,
  입추: 6, 백로: 7, 한로: 8, 입동: 9, 대설: 10, 소한: 11,
};
