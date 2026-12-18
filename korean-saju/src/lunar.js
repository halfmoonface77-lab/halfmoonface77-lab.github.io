/**
 * lunar.js — 한국 음력 ↔ 양력 변환 (1900~2100, 평달·윤달)
 *
 * · 외부 API·라이브러리 없이 `lunar-table.js` 의 연도별 테이블만으로 변환한다.
 * · 테이블은 한국천문연구원(KARI) 음양력 기준 데이터(1900~2050)와, 같은 한국 규칙으로
 *   계산해 대조를 통과한 값(2051~2100)으로 이루어져 있다. 자세한 출처는 `lunar-table.js` 참고.
 * · 없는 날짜(그 해에 윤달이 없는데 윤달 선택, 29일짜리 달에 30일)는 `{ ok:false, error }` 로 돌려준다.
 */
import { LUNAR_DATA, LUNAR_FIRST_YEAR, LUNAR_LAST_YEAR } from './lunar-table.js';
import { gregorianToJDN, jdnToGregorian } from './astro.js';

export { LUNAR_FIRST_YEAR, LUNAR_LAST_YEAR };

/** 음력 1900년 1월 1일 = 양력 1900년 1월 31일 (테이블 기준점) */
const ANCHOR_JDN = gregorianToJDN(1900, 1, 31);

function rawData(year) {
  const i = year - LUNAR_FIRST_YEAR;
  if (!Number.isInteger(i) || i < 0 || i >= LUNAR_DATA.length) return null;
  return LUNAR_DATA[i] >>> 0;
}

/** 그 해 음력 정보: 윤달 번호(0=없음), 달 길이 12개, 윤달 길이, 연간 일수 */
export function lunarYearInfo(year) {
  const v = rawData(year);
  if (v === null) return null;
  const leap = (v >> 12) & 0xf;
  const months = Array.from({ length: 12 }, (_, i) => ((v >> (12 - (i + 1))) & 1 ? 30 : 29));
  const leapDays = (v >> 16) & 1 ? 30 : 29;
  const totalDays = months.reduce((a, b) => a + b, 0) + (leap ? leapDays : 0);
  return { year, leap, months, leapDays, totalDays };
}

/** 그 해 윤달 번호 (없으면 0) */
export function leapMonthOf(year) {
  const info = lunarYearInfo(year);
  return info ? info.leap : 0;
}

/** 그 해에 윤달이 있는지 */
export function hasLeapMonth(year) {
  return leapMonthOf(year) > 0;
}

/** 특정 음력 달의 일수 (없는 달이면 0) */
export function daysInLunarMonth(year, month, isLeapMonth = false) {
  const info = lunarYearInfo(year);
  if (!info) return 0;
  if (month < 1 || month > 12) return 0;
  if (isLeapMonth) return info.leap === month ? info.leapDays : 0;
  return info.months[month - 1];
}

/* 음력 연도별 1월 1일의 양력 JDN 을 한 번만 계산해 둔다 */
const YEAR_START = (() => {
  const out = [];
  let jdn = ANCHOR_JDN;
  for (let y = LUNAR_FIRST_YEAR; y <= LUNAR_LAST_YEAR; y++) {
    out[y - LUNAR_FIRST_YEAR] = jdn;
    const info = lunarYearInfo(y);
    jdn += info.totalDays;
  }
  return out;
})();

function yearStartJdn(year) {
  const i = year - LUNAR_FIRST_YEAR;
  if (i < 0 || i >= YEAR_START.length) return null;
  return YEAR_START[i];
}

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * 음력 날짜 → 양력 날짜
 * @param {number} year 음력 연
 * @param {number} month 음력 월 (1~12)
 * @param {number} day 음력 일
 * @param {boolean} isLeapMonth 윤달 여부
 */
export function lunarToSolar(year, month, day, isLeapMonth = false) {
  year = Number(year);
  month = Number(month);
  day = Number(day);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return { ok: false, error: 'Please check the lunar date.' };
  }
  if (year < LUNAR_FIRST_YEAR || year > LUNAR_LAST_YEAR) {
    return { ok: false, error: `Lunar dates are supported for years ${LUNAR_FIRST_YEAR}–${LUNAR_LAST_YEAR}.` };
  }
  if (month < 1 || month > 12) {
    return { ok: false, error: 'Lunar month must be between 1 and 12.' };
  }
  const info = lunarYearInfo(year);
  if (isLeapMonth && info.leap !== month) {
    return {
      ok: false,
      error: info.leap
        ? `${year} has a leap month ${info.leap}; there is no leap month ${month} that year.`
        : `${year} has no leap month in the lunar calendar. Turn off the leap-month option.`,
    };
  }
  const len = daysInLunarMonth(year, month, isLeapMonth);
  if (day < 1 || day > len) {
    return {
      ok: false,
      error: `Lunar ${isLeapMonth ? 'leap month ' : 'month '}${month} in ${year} has ${len} days.`,
    };
  }

  let jdn = yearStartJdn(year);
  for (let m = 1; m < month; m++) {
    jdn += info.months[m - 1];
    if (info.leap === m) jdn += info.leapDays; // 윤달이 앞에 있으면 그만큼 밀린다
  }
  if (isLeapMonth) jdn += info.months[month - 1];
  jdn += day - 1;

  const g = jdnToGregorian(jdn);
  return { ok: true, year: g.y, month: g.m, day: g.d };
}

/**
 * 양력 날짜 → 음력 날짜
 * @returns {{ok:true, year, month, day, isLeapMonth, monthDays, leapMonth}} 또는 {{ok:false, error}}
 */
export function solarToLunar(year, month, day) {
  year = Number(year);
  month = Number(month);
  day = Number(day);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return { ok: false, error: 'Please check the date.' };
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return { ok: false, error: 'Please check the date.' };
  }
  const target = gregorianToJDN(year, month, day);
  const check = jdnToGregorian(target);
  if (check.y !== year || check.m !== month || check.d !== day) {
    return { ok: false, error: 'That date does not exist. Please pick another date.' };
  }

  // 음력 연도 찾기: 그 해 1월 1일 <= target < 다음 해 1월 1일
  let ly = year;
  while (ly >= LUNAR_FIRST_YEAR && yearStartJdn(ly) !== null && target < yearStartJdn(ly)) ly -= 1;
  while (ly < LUNAR_LAST_YEAR && target >= yearStartJdn(ly + 1)) ly += 1;

  const start = yearStartJdn(ly);
  if (start === null || target < start) {
    return { ok: false, error: `Lunar dates are supported for years ${LUNAR_FIRST_YEAR}–${LUNAR_LAST_YEAR}.` };
  }
  const info = lunarYearInfo(ly);
  if (!info) {
    return { ok: false, error: `Lunar dates are supported for years ${LUNAR_FIRST_YEAR}–${LUNAR_LAST_YEAR}.` };
  }

  let rest = target - start;
  for (let m = 1; m <= 12; m++) {
    if (rest < info.months[m - 1]) {
      return {
        ok: true,
        year: ly,
        month: m,
        day: rest + 1,
        isLeapMonth: false,
        monthDays: info.months[m - 1],
        leapMonth: info.leap,
      };
    }
    rest -= info.months[m - 1];
    if (info.leap === m) {
      if (rest < info.leapDays) {
        return {
          ok: true,
          year: ly,
          month: m,
          day: rest + 1,
          isLeapMonth: true,
          monthDays: info.leapDays,
          leapMonth: info.leap,
        };
      }
      rest -= info.leapDays;
    }
  }
  // 여기까지 오면 다음 해 초하루 (연도 경계 계산 오차)
  return { ok: false, error: 'Could not convert the lunar date. Please check the date.' };
}

/** 음력 날짜 표기: "음력 1977년 8월 21일" / 윤달이면 "음력 1977년 윤8월 21일" */
export function formatLunar(year, month, day, isLeapMonth = false) {
  return `음력 ${year}년 ${isLeapMonth ? '윤' : ''}${month}월 ${day}일`;
}

/** 양력 날짜 표기: "양력 1977.10.03" */
export function formatSolar(year, month, day) {
  return `양력 ${year}.${pad2(month)}.${pad2(day)}`;
}
