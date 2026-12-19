/**
 * app.js — Korean Saju · Four Pillars of Destiny · Instant Reading
 *
 *  #/                입력 (출생지 시간대·DST·진태양시 포함)
 *  #/chart           무료 사주 8글자 · 오행 · Day Master · Today's One-Line Energy
 *  #/bundle          3개 묶음 ($6.99)
 *  #/q/<id>          질문별 유료 리포트 ($2.99) — 테스트 결제 → 영문 AI 풀이
 *  #/share           Result Share Card (Canvas PNG)
 */
import { computeSaju, currentDaeun } from './saju-engine.js';
import { leapMonthOf, daysInLunarMonth } from './lunar.js';
import {
  buildReport,
  QUESTIONS,
  QUESTION_BY_ID,
  QUESTION_CATS,
  BUNDLE,
  PRICE,
  freeTeaser,
  freeGuide,
  todayString,
  shareText,
  auspiciousPlan,
  flowPlain,
} from './report.js';
import { DAY_MASTER_STYLES } from './report.js';
import {
  PAYMENT_CONFIG,
  requestPayment,
  requestBundlePayment,
  mountPayPalButton,
  resumePendingPayment,
  makeOrderId,
  hasUnlock,
  getUnlock,
  saveUnlock,
  isTestMode,
  singlePrice,
  bundlePrice,
} from './payment.js';
import { captureRef, track, initTrack, screenOf, questionOf, REF_KEY } from './track.js';
import { isAiEnabled, fetchAiReport, getAiCache, clearAiEntry, aiCacheId, aiErrorText, aiRetryHelpful, fetchSituationReport, getRxCache, clearRxEntry, rxCacheId as rxAiCacheId, fetchSituationFollowUp } from './ai.js';
import { todayPicks, pickShareText } from './todayPicks.js';
import {
  RX_PRODUCT,
  RX_PRIVACY_NOTE,
  RX_TEXT_STORAGE_KEY,
  checkSituation,
  normalizeSituation,
  situationTimeline,
  buildIcs,
  getFollowUp,
  rxUnlockId,
  localPrescription,
  rxShareText,
} from './prescription.js';
import {
  ELEMENT_EN,
  TEN_GOD_EN,
  tenGodEn,
  groupEn,
  strengthEn,
  ganjiEn,
  ganjiRoman,
  stemEn,
  branchEn,
  formatTime12,
  dateLabelEn,
  dateMediumEn,
  weekdayShort,
  monthShort,
  SEASON_EN,
  solarTermEn,
  elementToAddNote,
} from './english.js';
import { CITY_PRESETS, CITY_BY_ID, cityLabel, allTimeZones, guessCityByTimeZone, utcOffsetLabel, formatLongitude } from './cities.js';

const appEl = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const LAST_INPUT_KEY = 'koreansaju.lastInput.v1';
const FONT_KEY = 'koreansaju_large_font';

const BUSINESS = {
  brand: 'Korean Saju',
  businessName: 'kaliquest',
  owner: 'Jin Woo, Roh',
  regNo: '333-27-02166',
  email: 'halfmoonface77@gmail.com',
};
const BASE_PATH = (() => {
  const p = location.pathname;
  return p.endsWith('/') ? p : p.replace(/[^/]*$/, '');
})();

const state = {
  route: parseHash(),
  saju: null,
  input: loadJSON(LAST_INPUT_KEY),
  draft: { solarTimeAdj: true, zi23: false },
  ai: { pending: {}, failed: {}, error: {}, autoRetry: {} },
  lastQuestion: null,
  picks: [],
  ref: loadJSON(REF_KEY),
  /** Saju Prescription — last one-line situation + follow-up progress */
  rxText: loadJSON(RX_TEXT_STORAGE_KEY) || '',
  rx: { followPending: false, followError: null },
};

/* ───────────────────────── 유틸 ───────────────────────── */

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query] = raw.split('?');
  return { path: path || '', params: new URLSearchParams(query || '') };
}

function loadJSON(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}
function saveJSON(key, value) {
  try {
    localStorage.setItem(key, value == null ? 'null' : JSON.stringify(value));
  } catch {
    /* 저장 불가 환경 무시 */
  }
}

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mdLite = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const pad = (n) => String(n).padStart(2, '0');

function toast(msg) {
  let t = document.querySelector('.toast');
  if (!t) {
    t = document.createElement('div');
    t.className = 'toast';
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    document.body.appendChild(t);
  }
  t.textContent = msg;
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toast._timer);
  clearTimeout(toast._removeTimer);
  toast._timer = setTimeout(() => {
    t.classList.remove('show');
    toast._removeTimer = setTimeout(() => {
      if (t.parentNode) t.parentNode.removeChild(t);
    }, 260);
  }, 2600);
}

/** ?ref= / ?utm_source= 유입 파라미터 추적 — track.js 로 기록하고 훅을 노출한다 */
function initRefTracking() {
  try {
    const r = captureRef(location.search);
    if (r.ref) {
      const rec = { ref: r.ref, firstRef: r.firstRef, at: new Date().toISOString(), path: location.pathname + location.search };
      state.ref = rec;
      window.dispatchEvent(new CustomEvent('koreansaju:ref', { detail: rec }));
    }
  } catch {
    /* 무시 */
  }
  initTrack();
  window.koreanSajuRef = () => {
    try {
      return JSON.parse(localStorage.getItem(REF_KEY) || 'null');
    } catch {
      return null;
    }
  };
}

/** 화면 이동 때마다 퍼널 이벤트(page_view · chart_view)를 남긴다 */
function trackScreen() {
  const raw = location.hash.replace(/^#\/?/, '');
  const screen = screenOf(raw);
  track('page_view', { screen });
  if (screen === 'chart') track('chart_view', { screen });
  if (screen === 'question') track('question_view', { question: questionOf(raw) });
}

/** 공유 링크 — ?ref=source 를 붙여 유입 경로를 추적한다 */
function siteUrl(ref = 'share', hash = '') {
  const q = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  return `${location.origin}${BASE_PATH}${q}${hash ? `#/${hash}` : ''}`;
}

const elClass = { 목: 'mok', 화: 'hwa', 토: 'to', 금: 'geum', 수: 'su' };

function sajuKeyOf(saju) {
  const p = saju.pillars;
  return `${p.year.ko}${p.month.ko}${p.day.ko}${p.hour ? p.hour.ko : 'X'}·${saju.gender === '남' ? 'M' : 'F'}`;
}

function defaultInput() {
  let tz = 'Asia/Seoul';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz;
  } catch {}
  const city = guessCityByTimeZone(tz);
  return {
    name: '',
    year: 1990,
    month: 1,
    day: 1,
    hour: 12,
    minute: 0,
    unknownTime: false,
    gender: '여',
    calendar: 'solar',
    isLeapMonth: false,
    cityId: city ? city.id : 'custom',
    tz,
    longitude: city ? city.lon : '',
    location: city ? cityLabel(city) : tz,
  };
}

function inputToSaju(input) {
  if (!input) return null;
  const s = computeSaju({
    name: input.name || '',
    year: input.year,
    month: input.month,
    day: input.day,
    hour: input.unknownTime ? undefined : input.hour,
    minute: input.unknownTime ? undefined : input.minute,
    unknownTime: !!input.unknownTime,
    gender: input.gender === '남' ? '남' : '여',
    calendar: input.calendar === 'lunar' ? 'lunar' : 'solar',
    isLeapMonth: !!input.isLeapMonth,
    tz: input.tz || 'Asia/Seoul',
    longitude: input.longitude === '' || input.longitude == null ? undefined : Number(input.longitude),
    location: input.location || '',
    solarTimeAdj: state.draft.solarTimeAdj,
    dayBoundary: state.draft.zi23 ? 'zi23' : 'midnight',
  });
  return s && s.ok ? s : s;
}

/* ───────────────────────── 시작 ───────────────────────── */

function boot() {
  initRefTracking();
  if (state.input) {
    const s = inputToSaju(state.input);
    state.saju = s && s.ok ? s : null;
  }
  window.addEventListener('hashchange', () => {
    state.route = parseHash();
    render();
    window.scrollTo({ top: 0, behavior: 'auto' });
    trackScreen();
  });
  render();
  trackScreen();
  // 모바일 PayPal 결제창에서 m_redirect_url 로 돌아온 경우(?imp_uid=…&merchant_uid=…) 서버 검증 후 잠금 해제
  if (!isTestMode()) {
    resumePendingPayment(location.search)
      .then((res) => {
        if (!res) return;
        if (res.ok) {
          toast('Payment complete — reading unlocked');
          try {
            history.replaceState(null, '', location.pathname + (location.hash || ''));
          } catch {
            /* 무시 */
          }
          render();
        } else if (res.error) {
          toast(res.error);
        }
      })
      .catch(() => {});
  }
}

function go(path) {
  const next = `#/${path}`;
  if (location.hash === next) {
    state.route = parseHash();
    render();
    window.scrollTo({ top: 0, behavior: 'auto' });
    return;
  }
  location.hash = next;
}

/* ───────────────────────── 렌더 ───────────────────────── */

function render() {
  const { path } = state.route;
  let html = '';
  if (path === '') html = homeView();
  else if (path === 'chart') html = state.saju ? chartView() : homeView();
  else if (path === 'bundle') html = state.saju ? bundleView() : homeView();
  else if (path.startsWith('q/')) html = questionView(path.slice(2));
  else if (path === 'share') html = state.saju ? shareView() : homeView();
  else if (path === 'pick') html = state.saju ? pickView() : homeView();
  else if (path === 'rx') html = state.saju ? rxView() : homeView();
  else if (path === 'rx/result') html = state.saju ? rxResultView() : homeView();
  else html = homeView();

  appEl.innerHTML = html;
  bind();
}

function brandBar(showBack = false, label = '', action = 'back') {
  const large = isLargeFont();
  return `
    <div class="brand">
      <div class="brand-logo"><span class="mark">🔮</span><span>Korean Saju<span class="brand-sub">Four Pillars of Destiny · Instant Reading</span></span></div>
      <div class="brand-tools">
        <button type="button" class="font-toggle" data-action="toggle-large-font" data-role="font-toggle"
          aria-pressed="${large}" aria-label="${large ? 'Switch back to normal text size' : 'Increase text size'}"
          title="Toggle larger / normal text"><span class="ga">Aa+</span>${large ? 'Normal' : 'Larger'}</button>
        ${showBack ? `<button class="brand-link" data-action="${esc(action)}">${esc(label || 'Back')}</button>` : `<span class="brand-link brand-tag">Free chart</span>`}
      </div>
    </div>`;
}

/* ───────── 글씨 크게 토글 (localStorage 유지) ───────── */

function isLargeFont() {
  return document.documentElement.classList.contains('large-text');
}

function applyLargeFont(on) {
  document.documentElement.classList.toggle('large-text', on);
  try {
    localStorage.setItem(FONT_KEY, on ? '1' : '0');
  } catch {}
  document.querySelectorAll('[data-role="font-toggle"]').forEach((b) => {
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Switch back to normal text size' : 'Increase text size');
    b.innerHTML = `<span class="ga">Aa+</span>${on ? 'Normal' : 'Larger'}`;
  });
}

/* ───────── 입력 폼 ───────── */

function dayOptionsFor(calendar, year, month, isLeap) {
  if (calendar === 'lunar') {
    const len = daysInLunarMonth(year, month, isLeap) || 29;
    return Array.from({ length: len }, (_, i) => i + 1);
  }
  const max = new Date(year, month, 0).getDate();
  return Array.from({ length: max }, (_, i) => i + 1);
}

function calendarNote(calendar, year, month, leapMonth, isLeap) {
  if (calendar === 'solar') return 'Solar (Gregorian) birthday — the default. Switch to Lunar if your birthday is given in the Korean lunar calendar.';
  if (!leapMonth) return `${year} has no leap month in the lunar calendar.`;
  if (month !== leapMonth) return `${year}'s leap month is leap month ${leapMonth}. Month ${month} has no leap version.`;
  return `${year}'s leap month is ${leapMonth}. ${isLeap ? 'Leap month is on.' : 'Turn on the leap toggle if you were born in it.'}`;
}

function cityOptionsHtml(selectedCityId) {
  const opts = CITY_PRESETS.map(
    (c) => `<option value="${c.id}" ${c.id === selectedCityId ? 'selected' : ''}>${esc(c.city)}, ${esc(c.country)}</option>`,
  ).join('');
  return `${opts}<option value="custom" ${selectedCityId === 'custom' ? 'selected' : ''}>Other — choose timezone…</option>`;
}

function tzOptionsHtml(selectedTz) {
  const list = allTimeZones();
  if (selectedTz && !list.includes(selectedTz)) list.unshift(selectedTz);
  return list
    .map((t) => `<option value="${esc(t)}" ${t === selectedTz ? 'selected' : ''}>${esc(t)}</option>`)
    .join('');
}

function formHtml(input = {}) {
  const now = new Date();
  const maxYear = now.getFullYear();
  const years = [];
  for (let y = maxYear; y >= 1900; y -= 1) years.push(y);
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const calendar = input.calendar === 'lunar' ? 'lunar' : 'solar';
  const selYear = input.year || 1990;
  const selMonth = input.month || 1;
  const leapMonth = calendar === 'lunar' ? leapMonthOf(selYear) : 0;
  const isLeap = calendar === 'lunar' && !!input.isLeapMonth && leapMonth === selMonth;
  const days = dayOptionsFor(calendar, selYear, selMonth, isLeap);
  const selDay = Math.min(input.day || 1, days.length);
  const unknown = !!input.unknownTime;
  const hour24 = unknown ? 12 : input.hour == null ? 12 : Number(input.hour);
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const ampm = hour24 < 12 ? 'AM' : 'PM';
  const minute = Number(input.minute || 0);
  const cityId = input.cityId || 'custom';
  const tz = input.tz || 'Asia/Seoul';
  const isCustom = cityId === 'custom';
  const leapEnabled = calendar === 'lunar' && leapMonth > 0 && selMonth === leapMonth;
  const large = isLargeFont();

  return `
  <div class="card" data-form="me" data-unknown="${unknown ? '1' : '0'}"
       data-calendar="${calendar}" data-leap="${isLeap ? '1' : '0'}" data-leapmonth="${leapMonth}">
    <div class="card-head">
      <h2>Your birth details</h2>
      <span class="hint" data-role="calendar-hint">${calendar === 'lunar' ? 'Lunar calendar' : 'Solar calendar'}</span>
    </div>

    <div class="form-block">
      <div class="field">
        <label for="me-name">Name (optional)</label>
        <input id="me-name" data-field="name" type="text" inputmode="text" maxlength="24"
          placeholder="What should the reading call you?" value="${esc(input.name || '')}" style="text-align:left" />
      </div>
    </div>

    <div class="form-block">
      <div class="calendar-row">
        <div class="segmented" data-segment="calendar">
          <button type="button" data-calendar="solar" aria-pressed="${calendar === 'solar'}">Solar</button>
          <button type="button" data-calendar="lunar" aria-pressed="${calendar === 'lunar'}">Lunar</button>
        </div>
        <button type="button" class="leap-toggle" data-action="toggle-leap"
          aria-pressed="${isLeap}" ${leapEnabled ? '' : 'disabled'}>
          <span class="switch" aria-checked="${isLeap}"></span> Leap month
        </button>
      </div>
      <p class="tiny" data-role="calendar-note">${calendarNote(calendar, selYear, selMonth, leapMonth, isLeap)}</p>
    </div>

    <div class="form-block">
      <div class="form-row">
        <div class="field">
          <label for="me-year">Birth year</label>
          <select id="me-year" data-field="year">${years
            .map((y) => `<option value="${y}" ${y === selYear ? 'selected' : ''}>${y}</option>`)
            .join('')}</select>
        </div>
        <div class="field">
          <label for="me-month">Month</label>
          <select id="me-month" data-field="month">${months
            .map((m) => `<option value="${m}" ${m === selMonth ? 'selected' : ''}>${m}</option>`)
            .join('')}</select>
        </div>
        <div class="field">
          <label for="me-day">Day</label>
          <select id="me-day" data-field="day">${days
            .map((d) => `<option value="${d}" ${d === selDay ? 'selected' : ''}>${d}</option>`)
            .join('')}</select>
        </div>
      </div>
    </div>

    <div class="form-block">
      <div class="form-row">
        <div class="field">
          <label for="me-hour12">Hour</label>
          <select id="me-hour12" data-field="hour12" ${unknown ? 'disabled' : ''}>
            ${Array.from({ length: 12 }, (_, i) => i + 1)
              .map((h) => `<option value="${h}" ${h === hour12 ? 'selected' : ''}>${h}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label for="me-minute">Minute</label>
          <select id="me-minute" data-field="minute" ${unknown ? 'disabled' : ''}>
            ${Array.from({ length: 60 }, (_, m) => m)
              .map((m) => `<option value="${m}" ${m === minute ? 'selected' : ''}>${pad(m)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label>AM / PM</label>
          <div class="am-pm" data-segment="ampm">
            <button type="button" data-ampm="AM" aria-pressed="${ampm === 'AM'}" ${unknown ? 'disabled' : ''}>AM</button>
            <button type="button" data-ampm="PM" aria-pressed="${ampm === 'PM'}" ${unknown ? 'disabled' : ''}>PM</button>
          </div>
        </div>
      </div>
    </div>

    <div class="switch-row">
      <button type="button" data-action="toggle-unknown" aria-pressed="${unknown}">
        <span class="switch" aria-checked="${unknown}"></span> I don't know my birth time
      </button>
    </div>

    <div class="form-block" style="margin-top:16px">
      <div class="field">
        <label>Gender <span style="font-weight:500;color:var(--ink-faint)">(sets the direction of your 10-year cycles)</span></label>
        <div class="segmented" data-segment="gender">
          <button type="button" data-gender="여" aria-pressed="${(input.gender || '여') === '여'}">Female</button>
          <button type="button" data-gender="남" aria-pressed="${input.gender === '남'}">Male</button>
        </div>
      </div>
    </div>

    <div class="form-block">
      <div class="field">
        <label for="me-city">Birthplace <span style="font-weight:500;color:var(--ink-faint)">(timezone &amp; daylight saving)</span></label>
        <select id="me-city" data-field="city">${cityOptionsHtml(cityId)}</select>
      </div>
      <div class="loc-grid" data-role="custom-tz" ${isCustom ? '' : 'hidden'} style="margin-top:10px">
        <div class="field">
          <label for="me-tz">IANA timezone</label>
          <select id="me-tz" class="tz-select" data-field="tz">${tzOptionsHtml(tz)}</select>
        </div>
        <div class="field">
          <label for="me-lon">Longitude (optional, for true solar time)</label>
          <input id="me-lon" data-field="longitude" type="number" inputmode="decimal" step="0.01" min="-180" max="180"
            placeholder="Leave blank for the timezone's meridian" value="${input.longitude === '' || input.longitude == null ? '' : esc(input.longitude)}" />
        </div>
      </div>
      <p class="loc-hint" data-role="loc-hint">${cityHint(cityId, tz)}</p>
    </div>

    <details class="advanced">
      <summary>Calculation options (defaults are fine for most people)</summary>
      <div class="switch-row">
        <button type="button" data-action="toggle-solar" aria-pressed="${state.draft.solarTimeAdj}">
          <span class="switch" aria-checked="${state.draft.solarTimeAdj}"></span> True solar time correction
        </button>
      </div>
      <div class="switch-row">
        <button type="button" data-action="toggle-zi23" aria-pressed="${state.draft.zi23}">
          <span class="switch" aria-checked="${state.draft.zi23}"></span> The day changes at 11 PM
        </button>
      </div>
      <p class="tiny" style="margin-top:10px">
        Your birth time is read in the birthplace's own timezone — daylight saving (DST) is applied automatically for that exact date.
        True solar time shifts the clock by 4 minutes per degree between the timezone's standard meridian and the city's longitude
        (e.g. −32 min for Seoul at 126.978°E, +7 min for Los Angeles).
      </p>
    </details>
  </div>`;
}

function cityHint(cityId, tz) {
  const c = CITY_BY_ID[cityId];
  if (c) return `${c.city}, ${c.country} — ${c.tz} · longitude ${formatLongitude(c.lon)}`;
  return `Timezone: ${tz}. If you leave longitude blank, the timezone's standard meridian is used (no meridian shift).`;
}

function syncCalendarUi() {
  const root = document.querySelector('[data-form="me"]');
  if (!root) return;
  const calendar = root.dataset.calendar === 'lunar' ? 'lunar' : 'solar';
  const year = Number(root.querySelector('[data-field="year"]').value);
  const month = Number(root.querySelector('[data-field="month"]').value);
  const leapMonth = calendar === 'lunar' ? leapMonthOf(year) : 0;
  const leapEnabled = calendar === 'lunar' && leapMonth > 0 && month === leapMonth;
  let isLeap = root.dataset.leap === '1';
  if (!leapEnabled && isLeap) isLeap = false;
  root.dataset.leap = isLeap ? '1' : '0';
  root.dataset.leapmonth = String(leapMonth);

  root.querySelectorAll('[data-calendar]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.calendar === calendar));
  });
  const leapBtn = root.querySelector('[data-action="toggle-leap"]');
  if (leapBtn) {
    leapBtn.disabled = !leapEnabled;
    leapBtn.setAttribute('aria-pressed', String(isLeap));
    leapBtn.querySelector('.switch').setAttribute('aria-checked', String(isLeap));
    leapBtn.innerHTML = `<span class="switch" aria-checked="${isLeap}"></span> Leap month`;
  }
  const hint = root.querySelector('[data-role="calendar-hint"]');
  if (hint) hint.textContent = calendar === 'lunar' ? 'Lunar calendar' : 'Solar calendar';
  const note = root.querySelector('[data-role="calendar-note"]');
  if (note) note.textContent = calendarNote(calendar, year, month, leapMonth, isLeap);

  const daySel = root.querySelector('[data-field="day"]');
  const days = dayOptionsFor(calendar, year, month, isLeap);
  const cur = Number(daySel.value);
  daySel.innerHTML = days
    .map((d) => `<option value="${d}" ${d === Math.min(cur, days.length) ? 'selected' : ''}>${d}</option>`)
    .join('');
}

function readForm() {
  const root = document.querySelector('[data-form="me"]');
  if (!root) return null;
  const get = (f) => root.querySelector(`[data-field="${f}"]`);
  const unknown = root.dataset.unknown === '1';
  const genderBtn = root.querySelector('[data-gender][aria-pressed="true"]');
  const ampmBtn = root.querySelector('[data-ampm][aria-pressed="true"]');
  const calendar = root.dataset.calendar === 'lunar' ? 'lunar' : 'solar';
  const leapMonth = Number(root.dataset.leapmonth || 0);
  const month = Number(get('month').value);
  const h12 = Number(get('hour12').value);
  const ampm = ampmBtn ? ampmBtn.dataset.ampm : 'PM';
  const hour24 = ampm === 'AM' ? (h12 === 12 ? 0 : h12) : h12 === 12 ? 12 : h12 + 12;

  const cityId = get('city').value;
  let tz;
  let longitude = '';
  let location = '';
  if (cityId === 'custom') {
    tz = get('tz').value;
    longitude = get('longitude').value.trim();
    location = tz;
  } else {
    const c = CITY_BY_ID[cityId] || CITY_BY_ID.seoul;
    tz = c.tz;
    longitude = c.lon;
    location = cityLabel(c);
  }

  return {
    name: get('name').value.trim(),
    year: Number(get('year').value),
    month,
    day: Number(get('day').value),
    hour: unknown ? undefined : hour24,
    minute: unknown ? undefined : Number(get('minute').value),
    unknownTime: unknown,
    gender: genderBtn ? genderBtn.dataset.gender : '여',
    calendar,
    isLeapMonth: calendar === 'lunar' && root.dataset.leap === '1' && leapMonth === month,
    cityId,
    tz,
    longitude,
    location,
  };
}

/** 생년월일 표기 */
function birthPlain(saju) {
  const s = saju.solarInput || saju.input;
  const wall = saju.birthWall || {};
  const tzLabel = saju.birthLocation || saju.birthTz || '';
  const off = utcOffsetLabel(saju.actualOffsetMinutes ?? 540);
  const dst = (saju.dstShiftMinutes || 0) !== 0 ? ' · DST' : '';
  const lunar = saju.lunarInfo && saju.lunarInfo.ok
    ? `Lunar ${saju.lunarInfo.year}-${saju.lunarInfo.isLeapMonth ? 'leap ' : ''}${saju.lunarInfo.month}-${saju.lunarInfo.day}`
    : '';
  const solar = `Solar ${s.year}-${pad(s.month)}-${pad(s.day)}`;
  const main = saju.calendar === 'lunar' && lunar ? lunar : solar;
  const sub = saju.calendar === 'lunar' ? solar : lunar;
  const time = saju.input.unknownTime ? ' · birth time unknown' : ` · ${formatTime12(wall.hour ?? saju.input.hour, wall.minute ?? saju.input.minute ?? 0)}`;
  return `${sub ? `${main} (${sub})` : main}${time} · ${tzLabel ? `${tzLabel} · ` : ''}${off}${dst}`;
}

/* ───────── 홈 ───────── */

function homeView() {
  return `
    ${brandBar()}
    <section class="hero stagger">
      <span class="eyebrow">Four Pillars of Destiny · Free chart</span>
      <h1>Your Korean Saju,<br /><em>in a minute.</em></h1>
      <p>See the eight characters of your birth moment for free — then ask one question you really want answered for ${singlePrice()}.</p>
      <div class="hero-meta">
        <span class="pill gold">No sign-up</span>
        <span class="pill">Plain English</span>
        <span class="pill">Birth time optional</span>
      </div>
    </section>
    ${formHtml(state.input || defaultInput())}
    <div class="sticky-cta">
      <button class="btn btn-primary" data-action="compute">See my free chart</button>
    </div>
    <p class="footer">
      Solar terms are calculated astronomically on your device, with your birthplace's timezone, daylight saving and true solar time.<br />
      For entertainment and self-reflection — you always make the final call.
    </p>
    ${legalFooter()}`;
}

/* ───────── 무료 사주 결과 ───────── */

/** 자유 풀이 문단 목록 → <p> 묶음 */
function guideParas(list) {
  return (list || [])
    .filter(Boolean)
    .map((t) => `<p>${mdLite(t)}</p>`)
    .join('');
}

function pillarsHtml(saju) {
  const order = [
    ['Year', '년', saju.pillars.year],
    ['Month', '월', saju.pillars.month],
    ['Day', '일', saju.pillars.day],
    ['Hour', '시', saju.pillars.hour],
  ];
  return order
    .map(([label, posKo, p]) => {
      if (!p) {
        return `<div class="pillar empty">
          <div class="pos">Hour</div>
          <div class="glyph"><span class="han">?</span></div>
          <div class="divider"></div>
          <div class="glyph"><span class="ko">time<br />unknown</span></div>
          <div class="god"></div>
        </div>`;
      }
      const stemGodKo = posKo === '일' ? '' : saju.tenGodDetail.find((t) => t.label === `${posKo}간`)?.tenGod || '';
      const branchGodKo = saju.tenGodDetail.find((t) => t.label === `${posKo}지`)?.tenGod || '';
      const godStem = posKo === '일' ? 'Day Master' : tenGodEn(stemGodKo).name;
      const godBranch = tenGodEn(branchGodKo).name;
      const st = stemEn(p.stem.ko);
      const br = branchEn(p.branch.ko);
      return `<div class="pillar bar-${elClass[p.stem.el]}">
        <div class="pos">${label}${posKo === '일' ? ' · DM' : ''}</div>
        <div class="glyph">
          <span class="han el-${elClass[p.stem.el]}">${p.stem.han}</span>
          <span class="ko">${st.roman} · ${st.polarity} ${ELEMENT_EN[p.stem.el].name}</span>
        </div>
        <div class="divider"></div>
        <div class="glyph">
          <span class="han el-${elClass[p.branch.el]}">${p.branch.han}</span>
          <span class="ko">${br.roman} · ${br.animal} · ${br.polarity} ${ELEMENT_EN[p.branch.el].name}</span>
        </div>
        <div class="god">${esc(godStem)}${godBranch && godBranch !== godStem ? `<br />${esc(godBranch)}` : ''}</div>
      </div>`;
    })
    .join('');
}

function ohangHtml(saju) {
  const maxPct = Math.max(1, ...Object.values(saju.percents));
  return ['목', '화', '토', '금', '수']
    .map((el) => {
      const info = ELEMENT_EN[el];
      const count = saju.counts[el] || 0;
      const pct = saju.percents[el] || 0;
      const width = pct > 0 ? Math.max(4, Math.round((pct / maxPct) * 100)) : 0;
      return `<div class="ohang-row${count === 0 ? ' zero' : ''}">
        <span class="name"><span class="em">${info.emoji}</span><b class="el-${info.color}">${info.name}</b><small>${info.meaning}</small></span>
        <span class="bar bar-${info.color}"><i style="width:${width}%"></i></span>
        <span class="pct">${pct}%</span>
      </div>`;
    })
    .join('');
}

function elementBalance(saju) {
  const counts = saju.counts || {};
  const sorted = ['목', '화', '토', '금', '수'].sort((a, b) => (counts[b] || 0) - (counts[a] || 0));
  const most = sorted[0];
  const least = sorted[sorted.length - 1];
  const missing = ['목', '화', '토', '금', '수'].filter((e) => !counts[e]);
  const fill = (saju.strength && saju.strength.yongsin && saju.strength.yongsin[0]) || least;
  return { most, least, missing, fill };
}

function elementSummaryHtml(saju) {
  const { most, fill } = elementBalance(saju);
  const m = ELEMENT_EN[most];
  const f = ELEMENT_EN[fill];
  return `<div class="el-summary">
    <div class="line accent"><span class="k">Strongest element</span><span><b>${m.emoji} ${m.name}</b> — ${m.trait}. Use it outward and things move.</span></div>
    <div class="line"><span class="k">Element to add</span><span><b>${f.emoji} ${f.name}</b> — ${elementToAddNote(fill, saju.counts)}</span></div>
  </div>`;
}

function dayMasterSummary(saju) {
  const dm = saju.dayMaster;
  const st = stemEn(dm.ko);
  const info = DAY_MASTER_STYLES[dm.ko] || { keyword: dm.ko, summary: '' };
  return { keyword: info.keyword, summary: info.summary, stem: st };
}

function flowCardHtml(saju, guide) {
  if (!guide || !guide.flow) return '';
  const f = guide.flow;
  const band = f.band.length
    ? `<div class="flow-sub">
        <h3>10-year cycles at a glance</h3>
        <div class="daeun-scroll">${f.band
          .map(
            (x) => `<div class="daeun-item${x.current ? ' current' : ''}">
              <span class="gz">${esc(x.ganji)}</span>
              <span class="age">${esc(x.age)}</span>
              <span class="god">${esc(x.god)}</span>
            </div>`,
          )
          .join('')}</div>
      </div>`
    : '';
  return `<div class="flow-card" style="margin-top:16px">
    <div class="card-head" style="margin-bottom:10px">
      <h2>Your current 10-year flow</h2>
      <span class="hint">10-year cycle</span>
    </div>
    <div class="flow-top">
      <span class="flow-big">${esc(f.ganji)}</span>
      <span class="flow-age">${f.before ? 'Not started yet' : esc(f.title)}</span>
    </div>
    <div class="guide">${guideParas(f.paragraphs)}</div>
    ${band}
    <div class="flow-sub">
      <h3>${esc(guide.year2027.heading)}</h3>
      <div class="guide">${guideParas(guide.year2027.paragraphs)}</div>
    </div>
  </div>`;
}

function expertDetailsHtml(saju) {
  const p = saju.pillars;
  const wall = saju.birthWall || {};
  const clock = saju.pillarClock || {};
  const stdMeridian = ((saju.stdOffsetMinutes || 0) / 60) * 15;
  const term = solarTermEn(saju.solarInfo.monthJeol);
  const ip = saju.solarInfo.ipchunLocal || {};
  const mj = saju.solarInfo.monthJeolLocal || {};
  const gods = Object.entries(saju.tenGodCounts)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${tenGodEn(k).name} ${v}`)
    .join(' · ');
  const daeunItems = (saju.daeun.list || [])
    .map((x) => {
      const cur = currentDaeun(saju, todayString());
      const isCur = cur && !cur.beforeStart && cur.index === x.index;
      return `<div class="daeun-item${isCur ? ' current' : ''}">
        <span class="gz">${ganjiRoman(x.ganji)}</span>
        <span class="age">${x.startAge}–${x.endAge}</span>
        <span class="god">${tenGodEn(x.stemGod).name}</span>
      </div>`;
    })
    .join('');
  const localTime = (part) => (part && part.y ? `${part.y}-${pad(part.m)}-${pad(part.d)} ${pad(part.hour)}:${pad(part.minute)}` : '—');

  return `<details class="expert">
    <summary>
      <span>How this chart was calculated<span class="sub">Timezone · DST · true solar time · solar terms · 10-year cycles</span></span>
      <span class="chev">▼</span>
    </summary>
    <div class="expert-body">
      <div class="block">
        <h4>Ten-god energies &amp; strength</h4>
        <div class="chip-row">
          <span class="chip strong">Day Master ${esc(ganjiEn(saju.dayMaster.ko))}</span>
          <span class="chip">${saju.gender === '남' ? 'Male' : 'Female'}</span>
          <span class="chip">${esc(strengthEn(saju.strength.level).label)}</span>
          <span class="chip">Season: ${esc(SEASON_EN[saju.seasonal.season] || saju.seasonal.season)}</span>
        </div>
        <p style="margin-top:10px">${esc(gods) || '—'}</p>
        <p style="margin-top:8px">Supportive energy ${saju.strength.supportPct}% · Element to add: ${(saju.strength.yongsin || []).map((e) => ELEMENT_EN[e].name).join(', ')}</p>
      </div>
      <div class="block">
        <h4>Birth time, timezone &amp; true solar time</h4>
        <div class="fact-list">
          <div class="fact"><span>Birthplace</span><b>${esc(saju.birthLocation || saju.birthTz)}</b></div>
          <div class="fact"><span>Timezone</span><b>${esc(saju.birthTz)} · ${esc(utcOffsetLabel(saju.actualOffsetMinutes))}${(saju.dstShiftMinutes || 0) !== 0 ? ` (DST +${saju.dstShiftMinutes} min)` : ' (no DST)'}</b></div>
          <div class="fact"><span>Clock time</span><b>${saju.input.unknownTime ? 'unknown' : `${pad(wall.hour)}:${pad(wall.minute)}`}</b></div>
          <div class="fact"><span>True solar time</span><b>${saju.input.unknownTime ? 'not applied' : `${pad(clock.hour)}:${pad(clock.minute)} (${saju.solarCorrectionMinutes >= 0 ? '+' : ''}${saju.solarCorrectionMinutes} min · longitude ${formatLongitude(saju.longitude)} vs meridian ${formatLongitude(stdMeridian)})`}</b></div>
          <div class="fact"><span>Year pillar basis</span><b>Ipchun ${localTime(ip)} local · ${saju.solarInfo.isBeforeIpchun ? 'born before Ipchun → previous year pillar' : 'born after Ipchun'}</b></div>
          <div class="fact"><span>Month pillar basis</span><b>${esc(term)} ${localTime(mj)} local</b></div>
          <div class="fact"><span>Day pillar</span><b>${ganjiEn(p.day.ko)} · 60-day cycle</b></div>
          <div class="fact"><span>Hour pillar</span><b>${p.hour ? `${ganjiEn(p.hour.ko)} · Five-Rats rule` : 'birth time unknown → hour pillar omitted'}</b></div>
          <div class="fact"><span>10-year cycles</span><b>${saju.daeun.direction === 'forward' ? 'Forward' : 'Reverse'} · starts at age ${saju.daeun.startAge} (${esc(saju.daeun.startAgeText)})</b></div>
        </div>
        <div class="daeun-scroll" style="margin-top:12px">${daeunItems}</div>
        ${saju.dstAmbiguous ? `<p class="tiny" style="margin-top:10px">Daylight-saving note: this clock time occurred twice on that date because the clocks fell back. We used the earlier (daylight-saving) occurrence. If you were born in the repeated hour after the clock change, the hour pillar may shift by one hour.</p>` : ''}
        ${saju.input.unknownTime ? `<p class="tiny" style="margin-top:10px">Birth time unknown: the hour pillar is omitted and the day pillar uses your birth date. If your birthday falls on the day of a solar-term change (Ipchun or another monthly term), the year or month pillar could differ depending on the birth hour.</p>` : ''}
        <p style="margin-top:10px">Solar-term moments come from an astronomical solar-longitude calculation run in your browser. Daylight saving is looked up for your exact birth date, and the hour pillar uses local true solar time.</p>
      </div>
    </div>
  </details>`;
}

/* ───────── Today's Saju Pick (free fun card) ───────── */

/** Free-chart top card — lucky colour, initial and number as three big rows, the rest as tiles */
function pickCardHtml(p) {
  if (!p) return '';
  const lucky = p.color.lucky;
  const avoid = p.color.avoid;
  const goodTxt = p.initial.good.map((x) => x.letter).join(' · ');
  const cautionTxt = p.initial.caution.map((x) => x.letter).join(' · ');
  const timeRow = (label, slot) => `<div class="pick-time"><span>${label}</span><b>${esc(slot.label)}</b></div>`;
  const firstInitial = p.initial.good[0] ? p.initial.good[0].letter : '';
  return `
    <section class="pick-card stagger" id="daily-pick" aria-labelledby="pick-title" style="margin-top:16px">
      <div class="pick-head">
        <div>
          <span class="pick-kicker">TODAY'S SAJU PICK · ${esc(p.dateLabel)} · ${esc(p.dayGanji)} day</span>
          <h2 id="pick-title">What colour is lucky for me today?</h2>
        </div>
        <span class="pick-free">Free</span>
      </div>

      <div class="pick-hero">
        <div class="pick-hero-item">
          <span class="pick-swatch" style="background:${esc(lucky.hex)}" aria-hidden="true"></span>
          <div class="pick-hero-txt">
            <span class="pick-label">Lucky colour today</span>
            <b class="pick-big">${esc(lucky.name)}</b>
            <span class="pick-sub">${esc(lucky.match)} · ${esc(lucky.tip)}</span>
            <span class="pick-avoid">Avoid today: <b>${esc(avoid.name)}</b> · Second colour ${esc(p.color.sub.name)}</span>
          </div>
        </div>
        <div class="pick-hero-item">
          <div class="pick-hero-txt">
            <span class="pick-label">Lucky initial today</span>
            <b class="pick-big">Initial ${goodTxt}</b>
            <span class="pick-sub">Someone with this initial has your back — text them first</span>
            <span class="pick-avoid">Caution: <b>Initial ${cautionTxt}</b></span>
          </div>
        </div>
        <div class="pick-hero-item">
          <div class="pick-hero-txt">
            <span class="pick-label">Lucky number today</span>
            <b class="pick-big pick-num">${p.number.main}</b>
            <span class="pick-sub">Also ${p.number.sub.join(', ')}</span>
          </div>
        </div>
      </div>

      <div class="pick-grid">
        <div class="pick-tile pick-wide">
          <span class="pick-label">Food pick</span>
          <b class="pick-tile-big">${esc(p.food.dish)}</b>
          <span class="pick-sub">${esc(p.food.label)}</span>
        </div>
        <div class="pick-tile pick-wide">
          <span class="pick-label">Best hours</span>
          <div class="pick-times">
            ${timeRow('Focus', p.times.focus)}${timeRow('Talk', p.times.talk)}${timeRow('Out', p.times.go)}${timeRow('Rest', p.times.rest)}
          </div>
        </div>
        <div class="pick-tile pick-wide">
          <span class="pick-label">Avoid today</span>
          <b class="pick-tile-big">${esc(p.avoidAction.text)}</b>
          <span class="pick-sub">Careful hour ${esc(p.avoidAction.time)}</span>
        </div>
        <div class="pick-tile">
          <span class="pick-label">Today's chemistry</span>
          <b>${esc(p.chemi.title)}</b>
          <span class="pick-sub">${esc(p.chemi.text)}</span>
        </div>
        <div class="pick-tile">
          <span class="pick-label">Daily mission</span>
          <b>${esc(p.mission.text)}</b>
          <span class="pick-sub">${esc(p.mission.label)}</span>
        </div>
      </div>

      <div class="pick-actions">
        <button class="btn btn-primary btn-small" data-action="open-pick">Save &amp; share today's Pick card</button>
        <button class="btn btn-ghost btn-small" data-action="open-question" data-q="love">Real compatibility with ${esc(firstInitial)}?</button>
      </div>
      <div class="pick-cta">
        <span>Why this colour? What about this month?</span>
        <button class="btn btn-ghost btn-small" data-action="scroll-questions">See ${singlePrice()} questions ↓</button>
      </div>
      <p class="pick-note">${esc(p.funNote)}<br />${esc(p.initial.note)}</p>
    </section>`;
}

function chartView() {
  const s = state.saju;
  const teaser = freeTeaser(s);
  const guide = freeGuide(s);
  const picks = todayPicks(s);
  const dm = dayMasterSummary(s);
  const key = sajuKeyOf(s);
  const lockedCount = QUESTIONS.filter((q) => !hasUnlock(key, q.id)).length;
  const el = guide.elements;

  const tile = (q) => {
    const unlocked = hasUnlock(key, q.id);
    return `<button class="q-tile${unlocked ? ' open' : ''}" data-action="open-question" data-q="${q.id}">
      <span class="emoji">${q.emoji}</span>
      <span class="t">${esc(q.title)}</span>
      <span class="s">${esc(q.sub)}</span>
      <span class="price ${unlocked ? 'open' : ''}">${unlocked ? 'Unlocked' : singlePrice()}</span>
    </button>`;
  };
  const catBlock = (cat) => {
    const list = QUESTIONS.filter((q) => q.cat === cat.id);
    if (!list.length) return '';
    return `<div class="q-cat"><b>${esc(cat.label)}</b><span>${esc(cat.hint)}</span></div>
      <div class="q-grid">${list.map(tile).join('')}</div>`;
  };

  return `
    ${brandBar(true, 'Edit details', 'to-input')}
    <div class="topbar" style="margin-bottom:14px">
      <span class="title-small">${esc(s.input.name || 'Your')} Four Pillars · ${esc(birthPlain(s))}</span>
    </div>

    <div class="card pillars-card stagger">
      <div class="card-head">
        <h2>Four Pillars</h2>
        <span class="hint">${s.pillars.hour ? '8 characters · hanja + element' : '6 characters · birth time unknown'}</span>
      </div>
      <div class="pillars">${pillarsHtml(s)}</div>
      <div class="pillar-legend">
        <span class="el-mok">🌳 Wood</span>
        <span class="el-hwa">🔥 Fire</span>
        <span class="el-to">⛰️ Earth</span>
        <span class="el-geum">🪙 Metal</span>
        <span class="el-su">💧 Water</span>
      </div>
      <div class="chip-row">
        <span class="chip strong">Day Master ${esc(ganjiEn(s.dayMaster.ko))}</span>
        <span class="chip">${s.gender === '남' ? 'Male' : 'Female'}</span>
        <span class="chip">${esc(strengthEn(s.strength.level).label)}</span>
        ${guide.badges.map((b) => `<span class="chip">${esc(b)}</span>`).join('')}
      </div>
      <p class="tiny" style="margin-top:12px">Year · Month · Day · Hour. The Day stem is who you are at the core; the Day branch is your inner seat. Colour marks the element of each character.</p>
    </div>

    <div class="voice-card stagger" style="margin-top:16px">
      <span class="kicker">A word from your reader</span>
      <p>${mdLite(guide.voiceLine)}</p>
    </div>

    ${pickCardHtml(picks)}

    <div class="sum-card stagger" style="margin-top:16px">
      <span class="kicker">Your Day Master · ${esc(ganjiEn(s.dayMaster.ko + s.pillars.day.branch.ko))}</span>
      <h1 class="headline" style="margin-top:8px">${esc(dm.keyword)}</h1>
      <div class="trait-text guide">${guideParas(guide.trait)}</div>
      ${guide.traitCaution ? `<div class="guide-caution"><b>Watch out for</b> ${mdLite(guide.traitCaution)}</div>` : ''}
      <div class="kw-tags">${keywordTagsOf(s).map((t) => `<span class="kw-tag">${esc(t)}</span>`).join('')}</div>
    </div>

    <div class="card" style="margin-top:16px">
      <div class="card-head">
        <h2>Five Elements Balance</h2>
        <span class="hint">longer bar = stronger</span>
      </div>
      <div class="ohang">${ohangHtml(s)}</div>
      ${elementSummaryHtml(s)}
      <div class="guide-tip-box">
        <div class="guide-tip-title">${esc(el.fillLabel)} — practical tips${el.missing ? ' · missing from your chart' : ' · low · needs balance'}</div>
        <div class="guide-tip-grid">
          <div class="guide-tip"><b>Colour</b><span>${esc(el.tip.color)}</span></div>
          <div class="guide-tip"><b>Place</b><span>${esc(el.tip.place)}</span></div>
          <div class="guide-tip"><b>Habit</b><span>${esc(el.tip.habit)}</span></div>
          <div class="guide-tip"><b>People</b><span>${esc(el.tip.people)}</span></div>
        </div>
        ${el.useTip ? `<p class="guide-tip-use"><b>Using your strongest element — ${esc(el.mostName)}</b> ${mdLite(el.useTip)}</p>` : ''}
        ${el.excess ? `<p class="guide-tip-excess"><b>Running high</b> ${mdLite(el.excess)}</p>` : ''}
      </div>
    </div>

    <div class="card free-card" style="margin-top:16px">
      <div class="card-head">
        <h2>Personality — Strengths &amp; Blind Spots</h2>
        <span class="hint">who you are at a glance</span>
      </div>
      <div class="guide">${guideParas(guide.personality)}</div>
    </div>

    <div class="card free-card" style="margin-top:16px">
      <div class="card-head">
        <h2>Work &amp; Money Style</h2>
        <span class="hint">how you work and spend</span>
      </div>
      <div class="guide">${guideParas(guide.workMoney)}</div>
      ${guide.workCaution ? `<div class="guide-caution"><b>Watch out for</b> ${mdLite(guide.workCaution)}</div>` : ''}
    </div>

    <div class="card free-card" style="margin-top:16px">
      <div class="card-head">
        <h2>Relationships &amp; Social Style</h2>
        <span class="hint">people · love at a glance</span>
      </div>
      <div class="guide">${guideParas(guide.relationships)}</div>
    </div>

    ${flowCardHtml(s, guide)}

    <div class="today-line" style="margin-top:16px">
      <div class="ganji">Today's One-Line Energy · ${esc(dateMediumEn(todayString()))}</div>
      <p>&ldquo;${mdLite(teaser.line)}&rdquo;</p>
      <div class="note">${mdLite(teaser.elementNote)}</div>
      ${guide.today.caution ? `<div class="note caution"><b>Watch today</b> ${mdLite(guide.today.caution)}</div>` : ''}
    </div>

    <div class="card" id="questions" style="margin-top:16px">
      <div class="card-head">
        <h2>Ask one question</h2>
        <span class="hint">unlock once</span>
      </div>
      ${rxEntryCard()}
      ${
        lockedCount >= BUNDLE.size
          ? `<button class="bundle-banner" data-action="open-bundle">
              <span class="gift">🎁</span>
              <span class="bb">
                <b>3-question bundle · ${bundlePrice()}</b>
                <small>Save $${BUNDLE.save.toFixed(2)} · pick any 3 questions at once</small>
              </span>
              <span class="go">Choose ›</span>
            </button>`
          : `<div class="bundle-done">${lockedCount === 0 ? `You have unlocked all ${QUESTIONS.length} readings` : `${QUESTIONS.length - lockedCount} unlocked · ${lockedCount} left at ${singlePrice()} each`}</div>`
      }
      ${QUESTION_CATS.map(catBlock).join('')}
    </div>

    ${expertDetailsHtml(s)}

    <div class="btn-row">
      <button class="btn btn-ghost btn-small" data-action="share">Share card</button>
      <button class="btn btn-ghost btn-small" data-action="reset">Start over</button>
    </div>

    <p class="footer">Everything above is free. One deeper question is ${singlePrice()}, three are ${bundlePrice()}.</p>
    ${legalFooter()}`;
}

/** Saju Prescription entry card — sits beside the 8-question grid */
function rxEntryCard() {
  return `<button class="rx-entry" data-action="open-rx">
    <span class="rx-entry-emoji" aria-hidden="true">${RX_PRODUCT.emoji}</span>
    <span class="rx-entry-body">
      <b>${esc(RX_PRODUCT.title)} · Ask about your situation</b>
      <small>One line like “Should I accept the job offer this month?” → prescription note + 1 follow-up + 6-month calendar (.ics)</small>
    </span>
    <span class="rx-entry-price">${singlePrice()}</span>
  </button>`;
}

/* ───────── 3개 묶음 ($6.99) ───────── */

function syncPicks() {
  if (!state.saju) return [];
  const key = sajuKeyOf(state.saju);
  const locked = new Set(QUESTIONS.filter((q) => !hasUnlock(key, q.id)).map((q) => q.id));
  state.picks = state.picks.filter((id) => locked.has(id)).slice(0, BUNDLE.size);
  return [...locked];
}

function bundleView() {
  const lockedIds = syncPicks();
  const rows = QUESTIONS.map((q) => {
    const unlocked = !lockedIds.includes(q.id);
    const picked = state.picks.includes(q.id);
    return `<button class="pick-row${picked ? ' picked' : ''}${unlocked ? ' done' : ''}" data-action="pick" data-q="${q.id}" ${unlocked ? 'disabled' : ''} aria-pressed="${picked}">
      <span class="box">${unlocked ? '✓' : picked ? '✓' : ''}</span>
      <span class="emoji">${q.emoji}</span>
      <span class="txt"><b>${esc(q.title)}</b><small>${unlocked ? 'Already unlocked' : esc(q.sub)}</small></span>
      <span class="tag">${unlocked ? 'Open' : singlePrice()}</span>
    </button>`;
  }).join('');

  const n = state.picks.length;
  const full = n === BUNDLE.size;
  const need = BUNDLE.size - n;

  return `
    ${brandBar(true, 'Back')}
    <div class="report-hero stagger">
      <span class="kicker">🎁 3-question bundle · ${bundlePrice()}</span>
      <h1>Any three questions, one price</h1>
      <p class="one">${singlePrice()} each = $${(PRICE * BUNDLE.size).toFixed(2)} · bundle ${bundlePrice()} — you save $${BUNDLE.save.toFixed(2)}.</p>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="card-head">
        <h2>Pick ${BUNDLE.size} questions</h2>
        <span class="hint">${n} / ${BUNDLE.size} selected</span>
      </div>
      ${lockedIds.length === 0
        ? '<p class="tiny" style="margin-bottom:10px">All 8 readings are already unlocked for this chart. Go back to your chart to enter a different birth.</p>'
        : lockedIds.length < BUNDLE.size
          ? `<p class="tiny" style="margin-bottom:10px">Only ${lockedIds.length} question(s) are still locked, so the bundle is not available — the rest can be opened one at a time for ${singlePrice()}.</p>`
          : ''}
      <div class="pick-list">${rows}</div>
    </div>

    <div class="sticky-cta">
      <button class="btn btn-primary" data-action="bundle-pay" ${full ? '' : 'disabled'}>
        ${full ? `Open all 3 · ${bundlePrice()}` : need === BUNDLE.size ? `Pick ${BUNDLE.size} to continue` : `${need} more to go · ${bundlePrice()}`}
      </button>
    </div>
    <p class="footer">Once a question is unlocked for this chart, you never pay for it again on this device.</p>
    ${legalFooter()}`;
}

/* ───────── 질문 / 결제 / AI ───────── */

function questionView(id) {
  const q = QUESTION_BY_ID[id];
  if (!q || !state.saju) return homeView();
  const saju = state.saju;
  const key = sajuKeyOf(saju);
  const unlocked = hasUnlock(key, id);
  state.lastQuestion = id;

  const report = buildReport(saju, id, { today: todayString() });
  if (!unlocked) return gateView(q, report, saju);
  const unlock = getUnlock(key, id);
  return paidReportView(q, id, report, saju, unlock);
}

function aiFailKey(saju, id) {
  return aiCacheId(saju, id);
}

function paidReportView(q, id, localReport, saju, unlock) {
  const failKey = aiFailKey(saju, id);
  const cached = getAiCache(saju, id);
  if (cached) {
    return reportView(q, id, mergeAi(localReport, cached.report), saju, unlock, { source: 'ai', aiModel: cached.model, aiAt: cached.createdAt });
  }
  if (!isAiEnabled()) {
    return reportView(q, id, localReport, saju, unlock, { source: 'local' });
  }
  if (state.ai.failed[failKey]) {
    return reportView(q, id, localReport, saju, unlock, { source: 'local', aiError: state.ai.error[failKey] });
  }
  if (!state.ai.pending[failKey]) startAiLoad(q, id, failKey, saju);
  return aiLoadingView(q, localReport, saju);
}

function startAiLoad(q, id, failKey, saju) {
  state.ai.pending[failKey] = true;
  const today = todayString();
  fetchAiReport(saju, id, { today })
    .then((res) => {
      delete state.ai.pending[failKey];
      if (!res.ok) {
        state.ai.failed[failKey] = true;
        state.ai.error[failKey] = res.error || 'unknown';
        render();
        return;
      }
      delete state.ai.autoRetry[failKey];
      const path = state.route.path;
      if (path === 'chart' || path.startsWith('q/') || path === 'share') render();
    })
    .catch(() => {
      delete state.ai.pending[failKey];
      state.ai.failed[failKey] = true;
      state.ai.error[failKey] = 'exception';
      render();
    });
}

/** AI 글이 오면 그 글을 쓰고, 비어 있는 항목은 로컬 계산값으로 채운다 */
function mergeAi(localReport, aiReport) {
  if (!aiReport) return localReport;
  return {
    ...localReport,
    kicker: aiReport.kicker || localReport.kicker,
    oneLiner: aiReport.oneLiner || localReport.oneLiner,
    tldr: aiReport.tldr && aiReport.tldr.length ? aiReport.tldr : localReport.tldr,
    keywords: aiReport.keywords && aiReport.keywords.length ? aiReport.keywords : localReport.keywords,
    sections: aiReport.sections && aiReport.sections.length ? aiReport.sections : localReport.sections,
    actions: aiReport.actions && aiReport.actions.length ? aiReport.actions : localReport.actions,
    caution: aiReport.caution || localReport.caution,
    closing: aiReport.closing || localReport.closing,
    aiGenerated: true,
  };
}

function aiLoadingView(q, report, saju) {
  return `
    ${brandBar(true, 'Back')}
    <div class="sum-card stagger">
      <span class="kicker">${q.emoji} ${esc(q.title)}</span>
      <h1 class="headline">${mdLite(report.oneLiner || q.teaser)}</h1>
      <div class="kw-tags">${reportTags(saju, report).map((t) => `<span class="kw-tag">${esc(t)}</span>`).join('')}</div>
    </div>
    <div class="card" style="margin-top:16px;text-align:center">
      <div class="spinner" style="margin:26px auto;width:26px;height:26px;border-width:3px;border-color:#eadcc0;border-top-color:#b8862f"></div>
      <p class="ai-loading-title">Reading your chart…</p>
      <p class="tiny" style="margin-top:10px">
        Your eight characters, five elements, current 10-year flow and this month's energy are all being read together.<br />
        Usually 5–20 seconds. Thank you for waiting.
      </p>
    </div>
    <p class="footer">The chart is calculated on your device; the words are written by AI.</p>`;
}

function gateView(q, report, saju) {
  return `
    ${brandBar(true, 'Back')}
    <div class="sum-card stagger">
      <span class="kicker">${q.emoji} ${esc(q.title)}</span>
      <h1 class="headline">${mdLite(report.oneLiner || q.teaser)}</h1>
      <div class="kw-tags">${reportTags(saju, report).map((t) => `<span class="kw-tag">${esc(t)}</span>`).join('')}</div>
    </div>

    <div class="card" style="margin-top:16px">
      <div class="card-head">
        <h2>What this reading includes</h2>
        <span class="hint">one question</span>
      </div>
      <ul style="margin:0;padding-left:20px;font-size:calc(16px * var(--fs));line-height:1.85;color:var(--ink-mid)">
        <li>${esc(q.sub)}</li>
        <li>${esc(q.teaser)}</li>
        <li>A 3-line TL;DR card you can read in three seconds</li>
        <li>Three things you can do right away</li>
        <li>This month's flow and the year ahead, with what to watch for</li>
      </ul>
      ${q.note ? `<div class="cal-note"><b>✨ ${esc(q.noteTitle || 'Note')}</b>${esc(q.note)}</div>` : ''}
      <div class="mode-note" style="font-size:calc(14px * var(--fs));margin-top:16px;border-left:3px solid #ddd8fa;padding-left:12px;color:var(--ink-dim)">${
        isTestMode()
          ? `Currently in <b>test checkout</b> mode (${singlePrice()}). No real money is charged and the reading opens immediately.`
          : 'Checkout is handled by our payment partner.'
      }</div>
    </div>

    <div class="sticky-cta">
      <button class="btn btn-primary" data-action="pay" data-q="${q.id}">Open for ${singlePrice()}</button>
    </div>
    <p class="footer">Once unlocked for this chart, it stays open on this device.</p>
    ${legalFooter()}`;
}

function reportTags(saju, report) {
  const ai = report && Array.isArray(report.keywords) ? report.keywords.filter(Boolean).slice(0, 3) : [];
  return ai.length >= 2 ? ai : keywordTagsOf(saju);
}

function keywordTagsOf(saju) {
  const dm = dayMasterSummary(saju).keyword;
  const bal = elementBalance(saju);
  const tags = [dm, `${ELEMENT_EN[bal.most].name} strong`];
  const d = currentDaeun(saju, todayString());
  if (d && !d.beforeStart) tags.push(`${ganjiRoman(d.ganji)} flow`);
  return tags.slice(0, 3);
}

function iljuTitleOf(saju) {
  const info = DAY_MASTER_STYLES[saju.dayMaster.ko] || { summary: '' };
  return info.summary || '';
}

/** 택일 날짜 카드 — 앱이 만세력으로 계산한 실제 날짜만 보여준다 */
function auspiciousCard(plan) {
  if (!plan || !plan.days || !plan.days.length) return '';
  const rows = plan.days
    .map(
      (d) => `<div class="day-row">
        <span class="rank">${d.rank}</span>
        <span class="date"><b>${esc(d.label)}</b><small>${esc(ganjiEn(d.ganji))} day</small></span>
        <span class="use">${esc(d.goodFor)}</span>
      </div>`,
    )
    .join('');
  const avoid = (plan.avoid || []).map((d) => dateLabelEn(d.date)).join(' · ');
  return `<div class="card day-card">
    <div class="card-head">
      <h2>Your best days</h2>
      <span class="hint">${esc(dateMediumEn(plan.from))} – ${esc(dateMediumEn(plan.to))}</span>
    </div>
    <div class="day-list">${rows}</div>
    ${avoid ? `<div class="day-avoid"><b>Go gently</b> ${esc(avoid)}</div>` : ''}
  </div>`;
}

function reportView(q, id, report, saju, unlock, ai = {}) {
  const plan = id === 'auspicious' ? (report.meta && report.meta.auspicious) || auspiciousPlan(saju, todayString()) : null;
  const auspiciousBlock = plan ? auspiciousCard(plan) : '';
  const tldr = Array.isArray(report.tldr) ? report.tldr.filter(Boolean).slice(0, 4) : [];
  const sections = report.sections
    .map(
      (s) => `<section>
        <h3>${esc(s.heading)}</h3>
        ${s.paragraphs.map((p) => `<p>${mdLite(p)}</p>`).join('')}
      </section>`,
    )
    .join('');

  return `
    ${brandBar(true, 'Back')}
    <div class="sum-card stagger">
      <span class="kicker">${q.emoji} ${esc(q.title)}</span>
      <h1 class="headline">${mdLite(report.oneLiner)}</h1>
      <div class="kw-tags">${reportTags(saju, report).map((t) => `<span class="kw-tag">${esc(t)}</span>`).join('')}</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px">
        ${unlock ? `<div class="paid-badge" style="margin:0">${unlock.mode === 'test' ? 'Test payment · ' : 'Paid · '}${new Date(unlock.paidAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</div>` : ''}
        ${
          ai.source === 'ai'
            ? `<div class="ai-badge" style="margin:0">✦ AI reading${ai.aiAt ? ` · saved ${new Date(ai.aiAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}</div>`
            : ai.aiError
              ? `<div class="ai-badge local" style="margin:0">${esc(aiErrorText(ai.aiError))}</div>`
              : `<div class="ai-badge local" style="margin:0">Showing the built-in reading</div>`
        }
      </div>
    </div>

    ${
      tldr.length
        ? `<div class="tldr-card">
            <h2>⚡ 3-SECOND SUMMARY</h2>
            <ul class="tldr-list">${tldr.map((t, i) => `<li><span class="num">${i + 1}</span><span>${mdLite(t)}</span></li>`).join('')}</ul>
          </div>`
        : ''
    }

    ${auspiciousBlock}

    <div class="card" style="margin-top:16px">
      <div class="card-head">
        <h2>Read deeper</h2>
        <span class="hint">${report.sections.length} parts</span>
      </div>
      <div class="report">
        ${sections}
      </div>
    </div>

    ${
      report.actions && report.actions.length
        ? `<div class="action-list">
            <h4>3 things to do right now</h4>
            <ul>${report.actions.map((a) => `<li>${mdLite(a)}</li>`).join('')}</ul>
          </div>`
        : ''
    }

    ${report.caution ? `<div class="caution-box"><h4>Watch out for</h4>${mdLite(report.caution)}</div>` : ''}
    ${report.closing ? `<div class="closing">${mdLite(report.closing)}</div>` : ''}

    <div class="btn-row">
      <button class="btn btn-violet btn-small" data-action="share-report" data-q="${q.id}">Share result</button>
      <button class="btn btn-ghost btn-small" data-action="open-chart">Back to my chart</button>
    </div>
    ${
      ai.source === 'ai'
        ? `<div class="btn-row"><button class="btn btn-ghost btn-small" data-action="ai-refresh" data-q="${q.id}">Get a fresh AI reading</button></div>`
        : ai.aiError && aiRetryHelpful(ai.aiError) && isAiEnabled()
          ? `<div class="card" style="text-align:center;padding:18px;margin-top:16px">
              <p class="tiny" style="margin:0 0 12px">The AI reading did not come through this time — the text above is the built-in reading from your chart.</p>
              <button class="btn btn-violet btn-small" data-action="ai-refresh" data-q="${q.id}">Try the AI reading again</button>
            </div>`
          : ''
    }

    <div class="card" style="margin-top:16px;padding:16px 18px">
      <p class="tiny" style="margin:0;line-height:1.65">Disclaimer: Korean Saju readings are a traditional practice offered <b>for entertainment and self-reflection</b> only. They are not medical, legal, financial or psychological advice, and they do not predict facts. You decide what to do with them.</p>
    </div>

    ${expertDetailsHtml(saju)}

    <p class="footer">Payment records are stored on this device only. Open it again to read it right away.</p>
    ${legalFooter()}`;
}

/* ───────── Saju Prescription (one-line situation) ───────── */

function rxFailKey(saju, situation) {
  return rxAiCacheId(saju, situation);
}

function updateRxInputUi(input) {
  if (!input) return;
  const check = checkSituation(input.value);
  const len = normalizeSituation(input.value).length;
  const count = document.getElementById('rx-count');
  if (count) count.textContent = `${len} / ${RX_PRODUCT.maxLen} chars · under ${RX_PRODUCT.recommendedLen} reads sharpest`;
  const guard = document.getElementById('rx-guard');
  if (guard) {
    guard.textContent = check.blocked ? check.notice : check.ok || check.kind === 'empty' ? RX_PRIVACY_NOTE : check.notice;
    guard.classList.toggle('warn', !!check.blocked);
  }
  const btn = document.getElementById('rx-submit');
  if (btn) {
    const key = state.saju ? sajuKeyOf(state.saju) : '';
    const unlocked = check.ok && hasUnlock(key, rxUnlockId(check.text));
    btn.disabled = !check.ok;
    btn.textContent = unlocked ? 'Open the prescription already unlocked' : `Get my prescription · ${singlePrice()}`;
  }
}

function rxView() {
  const key = sajuKeyOf(state.saju);
  const text = normalizeSituation(state.rxText || '');
  const check = checkSituation(text);
  const unlocked = check.ok && hasUnlock(key, rxUnlockId(check.text));
  const guardText = check.blocked ? check.notice : check.kind === 'empty' || check.ok ? RX_PRIVACY_NOTE : check.notice;
  return `
    ${brandBar(true, 'Back')}
    <div class="report-hero rx-hero stagger">
      <span class="kicker">${RX_PRODUCT.emoji} ${esc(RX_PRODUCT.title)} · ${singlePrice()}</span>
      <h1>Your situation, in one line</h1>
      <p class="one">Your Korean saju reader checks your 6-month month table and daily pillars, then writes <b>which month to use and which to hold back in</b>. One follow-up and a .ics calendar included.</p>
    </div>

    <div class="card rx-input-card stagger">
      <div class="card-head">
        <h2>My situation</h2>
        <span class="hint">max ${RX_PRODUCT.maxLen} chars</span>
      </div>
      <label class="sr-only" for="rx-input">My situation in one line</label>
      <textarea id="rx-input" class="rx-textarea" rows="3" maxlength="${RX_PRODUCT.maxLen}" placeholder="e.g., Should I accept the job offer this month?">${esc(text)}</textarea>
      <div class="rx-count-row"><span id="rx-count" class="tiny">${text.length} / ${RX_PRODUCT.maxLen} chars · under ${RX_PRODUCT.recommendedLen} reads sharpest</span></div>
      <div class="rx-examples" role="group" aria-label="Example situations">
        ${RX_PRODUCT.examples.map((ex) => `<button type="button" class="rx-chip" data-action="rx-example" data-text="${esc(ex)}">${esc(ex)}</button>`).join('')}
      </div>
      <p id="rx-guard" class="rx-guard${check.blocked ? ' warn' : ''}" aria-live="polite">${esc(guardText)}</p>
      ${unlocked ? '<p class="rx-unlocked-note">This situation is already unlocked — no need to pay again.</p>' : ''}
    </div>

    <div class="card rx-include-card">
      <div class="card-head">
        <h2>What ${singlePrice()} includes</h2>
        <span class="hint">unlock once</span>
      </div>
      <ul class="rx-include-list">
        <li><b>Prescription note</b> — core diagnosis → best month · caution month → one thing to do today</li>
        <li><b>One follow-up</b> — “Why did it come out this way?” / “Then when is the best time?” / your own line</li>
        <li><b>6-month timing radar</b> — 4 key days: 2 opportunity, 2 caution</li>
        <li><b>Send to my calendar (.ics)</b> — add straight to Google or Apple Calendar</li>
      </ul>
      <div class="mode-note" style="font-size:calc(14px * var(--fs));margin-top:16px;border-left:3px solid #ddd8fa;padding-left:12px;color:var(--ink-dim)">${
        isTestMode()
          ? `Currently in <b>test checkout</b> mode (${singlePrice()}). No real money is charged and the reading opens immediately.`
          : 'Checkout is handled by our payment partner.'
      }</div>
    </div>

    <div class="sticky-cta">
      <button id="rx-submit" class="btn btn-primary" data-action="rx-pay" ${check.ok ? '' : 'disabled'}>
        ${unlocked ? 'Open the prescription already unlocked' : `Get my prescription · ${singlePrice()}`}
      </button>
    </div>
    <p class="footer">Same chart + same situation is unlocked forever. A different situation is a new reading.</p>
    ${legalFooter()}`;
}

function rxLoadingView(local, situation) {
  return `
    ${brandBar(true, 'Back')}
    <div class="sum-card stagger">
      <span class="kicker">${RX_PRODUCT.emoji} ${esc(RX_PRODUCT.title)}</span>
      <p class="rx-situation">“${esc(situation)}”</p>
      <h1 class="headline">${mdLite(local.oneLiner)}</h1>
    </div>
    <div class="card" style="margin-top:16px;text-align:center">
      <div class="spinner" style="margin:26px auto;width:26px;height:26px;border-width:3px;border-color:#eadcc0;border-top-color:#b8862f"></div>
      <p class="ai-loading-title">Reading your situation against the 6-month table…</p>
      <p class="tiny" style="margin-top:10px">Usually 5–20 seconds. Thank you for waiting.</p>
    </div>
    <p class="footer">The chart is calculated on your device; the words are written by AI.</p>`;
}

function rxRadarHtml(timeline) {
  const months = timeline.months || [];
  const events = timeline.events || [];
  const scores = months.map((m) => m.score);
  const mn = Math.min(...scores, 50);
  const mx = Math.max(...scores, 60);
  const pctOf = (s) => Math.round(18 + ((s - mn) / Math.max(1, mx - mn)) * 82);
  return `<div class="card rx-radar" style="margin-top:16px">
    <div class="card-head">
      <h2>6-Month Timing Radar</h2>
      <span class="hint">best · caution</span>
    </div>
    <div class="rx-months" role="list" aria-label="Month-by-month score for the next 6 months">
      ${months
        .map(
          (m) => `<div class="rx-month${m.good ? ' good' : m.caution ? ' caution' : ''}${m.label === '이번 달' || m.label === 'this month' ? ' now' : ''}" role="listitem" aria-label="${esc(`${monthShort(m.month)} ${m.year} ${m.ganjiEn || ''}${m.good ? ' — good month' : m.caution ? ' — caution month' : ''}`)}">
        <span class="rx-bar-wrap"><span class="rx-bar" style="height:${pctOf(m.score)}%"></span></span>
        <b>${esc(monthShort(m.month))}</b>
        <small>${esc(m.ganjiEn ? String(m.ganjiEn).split(' ')[0] : '')}</small>
        <em>${m.good ? 'best' : m.caution ? 'caution' : ''}</em>
      </div>`,
        )
        .join('')}
    </div>
    <div class="rx-events">
      ${events
        .map(
          (e) => `<div class="rx-event ${e.kind}">
        <span class="rx-date"><b>${esc(dateLabelEn(e.date))}</b><small>${esc(e.ganjiEn || '')} day · ${e.kind === 'good' ? 'opportunity' : 'caution'}</small></span>
        <span class="rx-desc">${esc(e.summary)}</span>
      </div>`,
        )
        .join('')}
    </div>
    <button class="btn btn-primary btn-small rx-ics-btn" data-action="download-ics">📅 Send to my calendar (.ics)</button>
    <p class="rx-ics-note">Tap to get a calendar file with <b>${events.length}</b> all-day events — open it and tap Add to drop them into Google or Apple Calendar.</p>
  </div>`;
}

function rxFollowCard(saju, situation) {
  const fu = getFollowUp(saju, situation);
  if (fu.used) {
    const e = fu.entry;
    return `<div class="card rx-follow used" style="margin-top:16px">
      <div class="card-head">
        <h2>Follow-up</h2>
        <span class="hint">used · 1 of 1</span>
      </div>
      <div class="rx-fu-q"><b>Q.</b> ${esc(e.question)}</div>
      <div class="rx-fu-a"><b>A.</b> ${mdLite(e.answer)}</div>
      <p class="tiny" style="margin-top:8px">Each prescription includes one follow-up. For a different situation, write a new one.</p>
    </div>`;
  }
  const pending = !!state.rx.followPending;
  const err = state.rx.followError;
  return `<div class="card rx-follow" style="margin-top:16px">
    <div class="card-head">
      <h2>One follow-up</h2>
      <span class="hint">included</span>
    </div>
    <p class="tiny" style="margin-bottom:10px">If the note was short, ask one more thing — <b>one</b> follow-up per prescription.</p>
    ${
      pending
        ? `<div class="rx-fu-loading"><span class="spinner"></span> Writing the answer…</div>`
        : `<div class="rx-fu-btns">
        ${RX_PRODUCT.followUps.map((f) => `<button class="btn btn-ghost btn-small" data-action="rx-follow" data-kind="${f.id}" data-q="${esc(f.text)}" ${err ? 'disabled' : ''}>${esc(f.text)}</button>`).join('')}
      </div>
      <div class="rx-fu-custom">
        <label class="sr-only" for="rx-follow-input">Write your own follow-up</label>
        <input id="rx-follow-input" type="text" maxlength="${RX_PRODUCT.followMaxLen}" placeholder="Ask one more line (e.g., should I move the interview?)" ${err ? 'disabled' : ''} />
        <button class="btn btn-violet btn-small" data-action="rx-follow-custom" ${err ? 'disabled' : ''}>Ask</button>
      </div>
      ${err ? `<p class="rx-guard warn">${esc(aiErrorText(err))} — tap once more to try again.</p>` : ''}`
    }
  </div>`;
}

function renderRxResult(saju, situation, report, timeline, unlock, ai) {
  const sections = report.sections
    .map(
      (s) => `<section>
        <h3>${esc(s.heading)}</h3>
        ${s.paragraphs.map((p) => `<p>${mdLite(p)}</p>`).join('')}
      </section>`,
    )
    .join('');
  const tags = reportTags(saju, report);
  return `
    ${brandBar(true, 'Back')}
    <div class="sum-card stagger rx-sum">
      <span class="kicker">${RX_PRODUCT.emoji} ${esc(RX_PRODUCT.title)} · prescription note</span>
      <p class="rx-situation">“${esc(situation)}”</p>
      <h1 class="headline">${mdLite(report.oneLiner)}</h1>
      <div class="kw-tags">${tags.map((t) => `<span class="kw-tag">${esc(t)}</span>`).join('')}</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px">
        ${unlock ? `<div class="paid-badge" style="margin:0">${unlock.mode === 'test' ? 'Test payment · ' : 'Paid · '}${new Date(unlock.paidAt || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</div>` : ''}
        ${
          ai.source === 'ai'
            ? `<div class="ai-badge" style="margin:0">✦ AI prescription${ai.aiAt ? ` · saved ${new Date(ai.aiAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}</div>`
            : ai.aiError
              ? `<div class="ai-badge local" style="margin:0">${esc(aiErrorText(ai.aiError))}</div>`
              : `<div class="ai-badge local" style="margin:0">Showing the built-in prescription</div>`
        }
      </div>
    </div>

    <div class="card rx-note-card" style="margin-top:16px">
      <div class="card-head">
        <h2>Prescription note</h2>
        <span class="hint">${report.sections.length} parts</span>
      </div>
      <div class="report">${sections}</div>
    </div>

    ${
      report.actions && report.actions.length
        ? `<div class="action-list">
            <h4>${report.actions.length} things to do today</h4>
            <ul>${report.actions.map((a, i) => `<li${i === 0 ? ' class="rx-first-action"' : ''}>${mdLite(a)}</li>`).join('')}</ul>
          </div>`
        : ''
    }
    ${report.caution ? `<div class="caution-box"><h4>Watch out for</h4>${mdLite(report.caution)}</div>` : ''}
    ${report.closing ? `<div class="closing">${mdLite(report.closing)}</div>` : ''}

    ${rxRadarHtml(timeline)}
    ${rxFollowCard(saju, situation)}

    <div class="btn-row">
      <button class="btn btn-violet btn-small" data-action="share-rx">Share prescription</button>
      <button class="btn btn-ghost btn-small" data-action="rx-edit">Change situation</button>
      <button class="btn btn-ghost btn-small" data-action="open-chart">Back to my chart</button>
    </div>
    ${
      ai.source === 'ai'
        ? `<div class="btn-row"><button class="btn btn-ghost btn-small" data-action="rx-refresh">Get a fresh AI prescription</button></div>`
        : ai.aiError && aiRetryHelpful(ai.aiError) && isAiEnabled()
          ? `<div class="card" style="text-align:center;padding:18px;margin-top:16px">
              <p class="tiny" style="margin:0 0 12px">The AI prescription did not come through this time — the text above is the built-in reading from your chart.</p>
              <button class="btn btn-violet btn-small" data-action="rx-refresh">Try the AI prescription again</button>
            </div>`
          : ''
    }
    <div class="card" style="margin-top:16px;padding:16px 18px">
      <p class="tiny" style="margin:0;line-height:1.65">Disclaimer: Korean Saju readings are a traditional practice offered <b>for entertainment and self-reflection</b> only. They are not medical, legal, financial or psychological advice, and they do not predict facts. You decide what to do with them.</p>
    </div>
    ${expertDetailsHtml(saju)}
    <p class="footer">Payment records are stored on this device only. Open it again to read it right away.</p>
    ${legalFooter()}`;
}

function rxResultView() {
  const saju = state.saju;
  const key = sajuKeyOf(saju);
  const situation = normalizeSituation(state.rxText || '');
  const check = checkSituation(situation);
  if (!situation || !check.ok) return rxView();
  const pid = rxUnlockId(situation);
  if (!hasUnlock(key, pid)) return rxView();
  const unlock = getUnlock(key, pid);
  const today = todayString();
  const timeline = situationTimeline(saju, today);
  const local = localPrescription(saju, situation, today);
  const failKey = rxFailKey(saju, situation);
  const cached = getRxCache(saju, situation, today);
  let report;
  let ai;
  if (cached) {
    report = mergeAi(local, cached.report);
    ai = { source: 'ai', aiAt: cached.createdAt, aiModel: cached.model };
  } else if (!isAiEnabled()) {
    report = local;
    ai = { source: 'local' };
  } else if (state.ai.failed[failKey]) {
    report = local;
    ai = { source: 'local', aiError: state.ai.error[failKey] };
  } else {
    if (!state.ai.pending[failKey]) startRxLoad(saju, situation, failKey, today);
    return rxLoadingView(local, situation);
  }
  return renderRxResult(saju, situation, report, timeline, unlock, ai);
}

function startRxLoad(saju, situation, failKey, today) {
  state.ai.pending[failKey] = true;
  fetchSituationReport(saju, situation, { today, timeline: situationTimeline(saju, today) })
    .then((res) => {
      delete state.ai.pending[failKey];
      if (!res.ok) {
        state.ai.failed[failKey] = true;
        state.ai.error[failKey] = res.error || 'unknown';
        render();
        return;
      }
      delete state.ai.autoRetry[failKey];
      if (state.route.path === 'rx/result') render();
    })
    .catch(() => {
      delete state.ai.pending[failKey];
      state.ai.failed[failKey] = true;
      state.ai.error[failKey] = 'exception';
      render();
    });
}

function startRxFollow(saju, situation, followUp) {
  if (state.rx.followPending) return;
  state.rx.followPending = true;
  state.rx.followError = null;
  render();
  const today = todayString();
  const timeline = situationTimeline(saju, today);
  const local = localPrescription(saju, situation, today);
  const cached = getRxCache(saju, situation, today);
  const previous = cached ? mergeAi(local, cached.report) : local;
  fetchSituationFollowUp(saju, situation, followUp, { today, timeline, previous })
    .then((res) => {
      state.rx.followPending = false;
      if (!res.ok) {
        state.rx.followError = res.error || 'unknown';
        render();
        return;
      }
      state.rx.followError = null;
      if (state.route.path === 'rx/result') render();
    })
    .catch(() => {
      state.rx.followPending = false;
      state.rx.followError = 'exception';
      render();
    });
}

function downloadTextFile(filename, text, type) {
  const blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try {
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }, 1500);
}

function openRxSheet(text) {
  const check = checkSituation(text);
  if (!check.ok) return toast(check.notice);
  const pid = rxUnlockId(check.text);
  const key = sajuKeyOf(state.saju);
  if (hasUnlock(key, pid)) {
    state.rxText = check.text;
    saveJSON(RX_TEXT_STORAGE_KEY, check.text);
    go('rx/result');
    return;
  }
  track('pay_open', { product: 'situation', amount_cents: PAYMENT_CONFIG.priceCents, mode: isTestMode() ? 'test' : 'live' });
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-modal="backdrop">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Saju Prescription checkout">
        <h3>${RX_PRODUCT.emoji} ${esc(RX_PRODUCT.title)}</h3>
        <p class="sub">Unlock once and it stays open for this chart and this situation on this device.</p>
        <p class="rx-sheet-quote">“${esc(check.text)}”</p>
        <div class="amount">
          <span>Total <em style="font-style:normal;color:#8f88a3;font-size:calc(12px * var(--fs))">note + 1 follow-up + .ics calendar</em></span>
          <b>${singlePrice()}</b>
        </div>
        <p class="mode-note">${
          isTestMode()
            ? 'Test checkout — no real charge. Live PayPal checkout (USD) is coming soon.'
            : 'You will be taken to our payment partner to finish checkout.'
        }</p>
        <p class="tiny" style="margin:8px 0 0">By paying you ask us to give you immediate access to this digital reading, and you acknowledge that once it is opened you lose your right to withdraw from the purchase.</p>
        <div class="btn-row">
          <button class="btn btn-ghost" data-modal-close>Cancel</button>
          <button class="btn btn-primary" data-modal-pay="rx">${isTestMode() ? `Pay ${singlePrice()} (test) & unlock` : `Pay ${singlePrice()}`}</button>
        </div>
      </div>
    </div>`;
  modalRoot.querySelector('[data-modal-close]').addEventListener('click', closeModal);
  modalRoot.querySelector('[data-modal="backdrop"]').addEventListener('click', (e) => {
    if (e.target.dataset.modal === 'backdrop') closeModal();
  });
  const payBtn = modalRoot.querySelector('[data-modal-pay]');
  payBtn.addEventListener('click', async () => {
    payBtn.disabled = true;
    payBtn.innerHTML = `<span class="spinner"></span>Processing…`;
    track('pay_start', { product: 'situation', amount_cents: PAYMENT_CONFIG.priceCents, mode: isTestMode() ? 'test' : 'live' });
    const res = await requestPayment({
      productId: pid,
      productName: `Korean Saju · ${RX_PRODUCT.title}`,
      sajuKey: key,
    });
    if (!res.ok) {
      payBtn.disabled = false;
      payBtn.textContent = 'Try again';
      toast(res.error || 'Payment could not be completed.');
      return;
    }
    const rec = getUnlock(key, pid) || {};
    saveUnlock(key, pid, { ...rec, situation: check.text });
    closeModal();
    track('pay_complete', { product: 'situation', amount_cents: res.amountCents || PAYMENT_CONFIG.priceCents, mode: res.mode || 'test' });
    state.rxText = check.text;
    saveJSON(RX_TEXT_STORAGE_KEY, check.text);
    toast(res.mode === 'test' ? 'Test payment complete — prescription unlocked' : 'Payment complete — prescription unlocked');
    go('rx/result');
    render();
  });
}

/* ───────── 공유 화면 ───────── */

function shareView() {
  const s = state.saju;
  const qid = state.lastQuestion;
  const text = shareText(s, qid || 'love', null);
  const link = siteUrl('share');
  return `
    ${brandBar(true, 'Back')}
    <div class="report-hero">
      <span class="kicker">Result Share Card</span>
      <h1>${esc(s.input.name || 'My')} Four Pillars, in one image</h1>
      <p class="one">Save the card as a PNG, copy the link, or share straight to X, WhatsApp or Instagram.</p>
    </div>
    <div class="card" style="margin-top:14px;padding:14px">
      <img id="share-preview" alt="Korean Saju share card preview" style="width:100%;border-radius:14px;display:block" />
    </div>
    <div class="share-grid">
      <button class="btn btn-primary btn-small" data-action="download-card">Save image (PNG)</button>
      <button class="btn btn-ghost btn-small" data-action="share-native">Share…</button>
      <button class="btn btn-ghost btn-small" data-action="share-x">Share on X</button>
      <button class="btn btn-ghost btn-small" data-action="share-whatsapp">WhatsApp</button>
      <button class="btn btn-ghost btn-small" data-action="share-instagram">Instagram</button>
      <button class="btn btn-ghost btn-small" data-action="copy-link">Copy link</button>
    </div>
    <p class="share-note">Instagram does not accept links from the web — the Instagram button saves the card and copies a caption for you to paste in the app. Every shared link carries <b>?ref=share</b> so visits can be traced.</p>
    <div class="card" style="margin-top:14px">
      <div class="card-head"><h2>Copy the text</h2></div>
      <pre style="white-space:pre-wrap;font:inherit;font-size:calc(13px * var(--fs));color:var(--ink-dim);margin:0">${esc(text)}</pre>
      <div class="btn-row"><button class="btn btn-ghost btn-small" data-action="copy-text">Copy text</button></div>
      <p class="tiny" style="margin-top:10px;word-break:break-all;color:var(--ink-faint)">${esc(link)}</p>
    </div>
    ${legalFooter()}`;
}

/* ───────── Today's Pick share view ───────── */

function pickView() {
  const s = state.saju;
  const p = todayPicks(s);
  if (!p) return homeView();
  return `
    ${brandBar(true, 'Back')}
    <div class="report-hero">
      <span class="kicker">Today's Saju Pick card</span>
      <h1>Today's Pick, in one image</h1>
      <p class="one">Save it as a PNG or share straight to X, WhatsApp or Instagram.</p>
    </div>
    <div class="card" style="margin-top:14px;padding:14px">
      <img id="pick-preview" alt="Today's Saju Pick card preview" style="width:100%;border-radius:14px;display:block" />
    </div>
    <div class="btn-row">
      <button class="btn btn-primary btn-small" data-action="download-pick">Save image (PNG)</button>
      <button class="btn btn-ghost btn-small" data-action="share-pick">Share…</button>
    </div>
    <div class="card" style="margin-top:14px">
      <div class="card-head"><h2>Copy the text</h2></div>
      <pre class="pick-share-pre">${esc(pickShareText(p))}</pre>
      <div class="btn-row"><button class="btn btn-ghost btn-small" data-action="copy-pick-text">Copy text</button></div>
    </div>
    ${legalFooter()}`;
}

/* ───────── 이벤트 바인딩 ───────── */

function bind() {
  document.querySelectorAll('[data-form] [data-field]').forEach((f) => {
    f.addEventListener('change', () => {
      const root = f.closest('[data-form]');
      const prefix = root.dataset.form;
      if (f.dataset.field === 'year' || f.dataset.field === 'month') syncCalendarUi(prefix);
      if (f.dataset.field === 'city') {
        const cityId = f.value;
        const box = root.querySelector('[data-role="custom-tz"]');
        const hint = root.querySelector('[data-role="loc-hint"]');
        if (box) box.hidden = cityId !== 'custom';
        const tzSel = root.querySelector('[data-field="tz"]');
        const tz = tzSel ? tzSel.value : 'Asia/Seoul';
        if (hint) hint.textContent = cityHint(cityId, cityId === 'custom' ? tz : '');
      }
      if (f.dataset.field === 'tz') {
        const hint = root.querySelector('[data-role="loc-hint"]');
        if (hint) hint.textContent = cityHint('custom', f.value);
      }
    });
  });

  document.querySelectorAll('[data-gender]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const group = btn.closest('[data-segment="gender"]');
      group.querySelectorAll('[data-gender]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      btn.setAttribute('aria-pressed', 'true');
    });
  });

  document.querySelectorAll('[data-ampm]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const group = btn.closest('[data-segment="ampm"]');
      group.querySelectorAll('[data-ampm]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      btn.setAttribute('aria-pressed', 'true');
    });
  });

  document.querySelectorAll('[data-calendar]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const root = btn.closest('[data-form]');
      if (!root) return;
      root.dataset.calendar = btn.dataset.calendar === 'lunar' ? 'lunar' : 'solar';
      if (root.dataset.calendar === 'solar') root.dataset.leap = '0';
      syncCalendarUi(root.dataset.form);
    });
  });

  appEl.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', (e) => handleAction(btn.dataset.action, btn, e));
  });

  const rxInput = appEl.querySelector('#rx-input');
  if (rxInput) {
    rxInput.addEventListener('input', () => updateRxInputUi(rxInput));
    updateRxInputUi(rxInput);
  }
  const rxFollowInput = appEl.querySelector('#rx-follow-input');
  if (rxFollowInput) {
    rxFollowInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const btn = appEl.querySelector('[data-action="rx-follow-custom"]');
        if (btn) handleAction('rx-follow-custom', btn, e);
      }
    });
  }

  if (state.route.path === 'share' && state.saju) renderShareCard();
  if (state.route.path === 'pick' && state.saju) renderPickCard();

  const strip = document.querySelector('.daeun-scroll');
  const curItem = strip && strip.querySelector('.daeun-item.current');
  if (strip && curItem) {
    const r = curItem.getBoundingClientRect();
    const sr = strip.getBoundingClientRect();
    strip.scrollLeft += r.left - sr.left - (sr.width - r.width) / 2;
  }
}

function handleAction(action, btn) {
  switch (action) {
    case 'compute': {
      const input = readForm();
      const s = inputToSaju(input);
      if (!s || !s.ok) return toast((s && s.error) || 'Please check the birth details.');
      state.input = input;
      state.saju = s;
      saveJSON(LAST_INPUT_KEY, input);
      go('chart');
      break;
    }
    case 'toggle-large-font': {
      applyLargeFont(!isLargeFont());
      break;
    }
    case 'toggle-unknown': {
      const root = btn.closest('[data-form]');
      const next = root.dataset.unknown !== '1';
      root.dataset.unknown = next ? '1' : '0';
      btn.setAttribute('aria-pressed', String(next));
      btn.querySelector('.switch').setAttribute('aria-checked', String(next));
      root.querySelectorAll('[data-field="hour12"], [data-field="minute"], [data-ampm]').forEach((el) => {
        el.disabled = next;
      });
      break;
    }
    case 'toggle-leap': {
      const root = btn.closest('[data-form]');
      if (!root || btn.disabled) break;
      root.dataset.leap = root.dataset.leap === '1' ? '0' : '1';
      syncCalendarUi(root.dataset.form);
      break;
    }
    case 'toggle-zi23':
    case 'toggle-solar': {
      const key = action === 'toggle-zi23' ? 'zi23' : 'solarTimeAdj';
      state.draft[key] = !state.draft[key];
      btn.setAttribute('aria-pressed', String(state.draft[key]));
      btn.querySelector('.switch').setAttribute('aria-checked', String(state.draft[key]));
      break;
    }
    case 'open-question':
      track('question_click', { question: btn.dataset.q });
      go(`q/${btn.dataset.q}`);
      break;
    case 'open-bundle':
      state.picks = [];
      track('bundle_click', { amount_cents: PAYMENT_CONFIG.bundleCents });
      go('bundle');
      break;
    case 'pick': {
      const id = btn.dataset.q;
      if (!id) break;
      if (state.picks.includes(id)) state.picks = state.picks.filter((x) => x !== id);
      else if (state.picks.length < BUNDLE.size) state.picks = [...state.picks, id];
      else {
        toast(`You can pick ${BUNDLE.size} — remove one to swap it out.`);
        return;
      }
      track('bundle_pick', { question: id, count: state.picks.length });
      render();
      break;
    }
    case 'bundle-pay':
      if (state.picks.length === BUNDLE.size) openBundleSheet();
      break;
    case 'pay':
      openPaymentSheet(btn.dataset.q);
      break;
    case 'back':
      history.length > 1 ? history.back() : go('');
      break;
    case 'to-input':
      go('');
      break;
    case 'open-chart':
      go('chart');
      break;
    case 'reset': {
      if (!state.resetArmed) {
        state.resetArmed = true;
        btn.textContent = 'Tap again to clear';
        clearTimeout(state._resetTimer);
        state._resetTimer = setTimeout(() => {
          state.resetArmed = false;
          if (state.route.path === 'chart') render();
        }, 4000);
        return;
      }
      state.resetArmed = false;
      state.saju = null;
      state.input = null;
      state.rxText = '';
      state.rx.followPending = false;
      state.rx.followError = null;
      saveJSON(RX_TEXT_STORAGE_KEY, '');
      saveJSON(LAST_INPUT_KEY, null);
      state.lastQuestion = null;
      go('');
      break;
    }
    case 'share':
    case 'share-report': {
      if (btn.dataset.q) state.lastQuestion = btn.dataset.q;
      track('share_click', { channel: 'share_card', question: btn.dataset.q || state.lastQuestion || '' });
      go('share');
      break;
    }
    case 'ai-refresh': {
      const id = btn.dataset.q || 'love';
      clearAiEntry(state.saju, id);
      const fk = aiFailKey(state.saju, id);
      delete state.ai.failed[fk];
      delete state.ai.error[fk];
      delete state.ai.autoRetry[fk];
      render();
      break;
    }
    case 'download-card': {
      track('share_click', { channel: 'save_png' });
      const canvas = document.getElementById('share-canvas-hidden');
      if (!canvas) return;
      const a = document.createElement('a');
      a.download = 'korean-saju-card.png';
      a.href = canvas.toDataURL('image/png');
      a.click();
      toast('Image saved');
      break;
    }
    case 'copy-link': {
      track('share_click', { channel: 'copy_link' });
      copyText(siteUrl('share'), 'Link copied');
      break;
    }
    case 'copy-text': {
      track('share_click', { channel: 'copy_text' });
      copyText(shareText(state.saju, state.lastQuestion || 'love', null) + `\n${siteUrl('share')}`, 'Text copied');
      break;
    }
    case 'share-x': {
      track('share_click', { channel: 'x' });
      const text = shareText(state.saju, state.lastQuestion || 'love', null).split('\n')[0];
      window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(siteUrl('x'))}`, '_blank', 'noopener');
      break;
    }
    case 'share-whatsapp': {
      track('share_click', { channel: 'whatsapp' });
      const text = `${shareText(state.saju, state.lastQuestion || 'love', null)}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
      break;
    }
    case 'share-instagram': {
      track('share_click', { channel: 'instagram' });
      downloadCard();
      copyText(`${shareText(state.saju, state.lastQuestion || 'love', null)}`, 'Caption copied — paste it with the saved card in Instagram');
      break;
    }
    case 'share-native': {
      track('share_click', { channel: 'native' });
      const canvas = document.getElementById('share-canvas-hidden');
      const caption = shareText(state.saju, state.lastQuestion || 'love', null);
      if (canvas && canvas.toBlob && navigator.canShare) {
        canvas.toBlob(async (blob) => {
          const file = new File([blob], 'korean-saju-card.png', { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            try {
              await navigator.share({ files: [file], text: caption, url: siteUrl('share') });
              return;
            } catch {
              /* user cancelled */
            }
          }
          shareNative('Korean Saju', caption);
        });
      } else {
        shareNative('Korean Saju', caption);
      }
      break;
    }
    case 'open-pick':
      track('share_click', { channel: 'pick_open' });
      go('pick');
      break;
    case 'open-rx':
      track('question_click', { question: 'situation' });
      go('rx');
      break;
    case 'rx-example': {
      const input = appEl.querySelector('#rx-input');
      if (input) {
        input.value = btn.dataset.text || '';
        updateRxInputUi(input);
        input.focus();
      }
      break;
    }
    case 'rx-pay': {
      const input = appEl.querySelector('#rx-input');
      const raw = input ? input.value : state.rxText;
      const check = checkSituation(raw);
      if (!check.ok) return toast(check.notice);
      const key = sajuKeyOf(state.saju);
      if (hasUnlock(key, rxUnlockId(check.text))) {
        state.rxText = check.text;
        saveJSON(RX_TEXT_STORAGE_KEY, check.text);
        go('rx/result');
        return;
      }
      openRxSheet(check.text);
      break;
    }
    case 'rx-edit':
      go('rx');
      break;
    case 'download-ics': {
      const saju = state.saju;
      const situation = normalizeSituation(state.rxText || '');
      if (!saju || !situation) break;
      const today = todayString();
      const timeline = situationTimeline(saju, today);
      const cached = getRxCache(saju, situation, today);
      const report = cached ? mergeAi(localPrescription(saju, situation, today), cached.report) : localPrescription(saju, situation, today);
      const ics = buildIcs(timeline, {
        today,
        url: siteUrl('share'),
        note: report.oneLiner || '',
        name: (saju.input && saju.input.name) || '',
      });
      downloadTextFile(`korean-saju-timing-${today}.ics`, ics, 'text/calendar;charset=utf-8');
      track('share_click', { channel: 'ics', question: 'situation' });
      toast('Calendar file (.ics) ready — open it to add the dates');
      break;
    }
    case 'rx-follow': {
      const kind = btn.dataset.kind || 'custom';
      const q = btn.dataset.q || '';
      startRxFollow(state.saju, normalizeSituation(state.rxText || ''), { kind, question: q });
      break;
    }
    case 'rx-follow-custom': {
      const input = appEl.querySelector('#rx-follow-input');
      const raw = input ? input.value : '';
      const check = checkSituation(raw);
      if (!check.ok) return toast(check.kind === 'empty' || check.kind === 'short' ? 'Write your question in one line.' : check.notice);
      startRxFollow(state.saju, normalizeSituation(state.rxText || ''), { kind: 'custom', question: check.text.slice(0, RX_PRODUCT.followMaxLen) });
      break;
    }
    case 'rx-refresh': {
      const situation = normalizeSituation(state.rxText || '');
      clearRxEntry(state.saju, situation);
      const fk = rxFailKey(state.saju, situation);
      delete state.ai.failed[fk];
      delete state.ai.error[fk];
      render();
      break;
    }
    case 'share-rx': {
      const situation = normalizeSituation(state.rxText || '');
      const today = todayString();
      const cached = getRxCache(state.saju, situation, today);
      const report = cached ? mergeAi(localPrescription(state.saju, situation, today), cached.report) : localPrescription(state.saju, situation, today);
      track('share_click', { channel: 'rx', question: 'situation' });
      shareNative('Saju Prescription', rxShareText(state.saju, situation, report));
      break;
    }
    case 'scroll-questions': {
      const target = document.getElementById('questions');
      if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      track('share_click', { channel: 'pick_to_questions' });
      break;
    }
    case 'download-pick': {
      track('share_click', { channel: 'pick_save_png' });
      const canvas = document.getElementById('pick-canvas');
      if (!canvas) return;
      const p = todayPicks(state.saju);
      const a = document.createElement('a');
      a.download = `korean-saju-today-pick-${p ? p.date : 'today'}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
      toast('Pick card saved');
      break;
    }
    case 'share-pick': {
      track('share_click', { channel: 'pick_card' });
      const canvas = document.getElementById('pick-canvas');
      const p = todayPicks(state.saju);
      const text = pickShareText(p);
      if (canvas && canvas.toBlob && navigator.canShare) {
        canvas.toBlob(async (blob) => {
          const file = new File([blob], `korean-saju-today-pick-${p ? p.date : 'today'}.png`, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            try {
              await navigator.share({ files: [file], text, url: siteUrl('share') });
              return;
            } catch {
              /* user cancelled */
            }
          }
          shareNative("Today's Saju Pick", text);
        });
      } else {
        shareNative("Today's Saju Pick", text);
      }
      break;
    }
    case 'copy-pick-text':
      track('share_click', { channel: 'pick_text' });
      copyText(pickShareText(todayPicks(state.saju)), 'Text copied');
      break;
    default:
      break;
  }
}

function downloadCard() {
  const canvas = document.getElementById('share-canvas-hidden');
  if (!canvas) return;
  const a = document.createElement('a');
  a.download = 'korean-saju-card.png';
  a.href = canvas.toDataURL('image/png');
  a.click();
  toast('Image saved');
}

/* ───────── 결제 시트 ───────── */

function openPaymentSheet(productId) {
  const q = QUESTION_BY_ID[productId];
  if (!q) return;
  const live = !isTestMode();
  const livePayPal = live && PAYMENT_CONFIG.provider === 'paypal';
  track('pay_open', { product: productId, amount_cents: PAYMENT_CONFIG.priceCents, mode: live ? 'live' : 'test' });
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-modal="backdrop">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Checkout">
        <h3>${q.emoji} ${esc(q.title)}</h3>
        <p class="sub">Unlock once and it stays open for this chart on this device.</p>
        <div class="amount">
          <span>Total</span>
          <b>${singlePrice()}</b>
        </div>
        <p class="mode-note">${
          isTestMode()
            ? 'Test checkout — no real charge. Live PayPal checkout (USD) is coming soon.'
            : livePayPal
              ? 'Pay with PayPal — the PayPal button below finishes checkout in US dollars.'
              : 'You will be taken to our payment partner to finish checkout.'
        }</p>
        <p class="tiny" style="margin:8px 0 0">By paying you ask us to give you immediate access to this digital reading, and you acknowledge that once it is opened you lose your right to withdraw from the purchase. EU/UK consumers: the 14-day right of withdrawal does not apply once access begins.</p>
        ${livePayPal ? '<div class="portone-ui-container" data-portone-ui-type="paypal-spb" style="margin-top:12px;min-height:48px"></div>' : ''}
        <div class="btn-row">
          <button class="btn btn-ghost" data-modal-close>Cancel</button>
          ${livePayPal ? '' : `<button class="btn btn-primary" data-modal-pay="${productId}">${isTestMode() ? `Pay ${singlePrice()} (test) & unlock` : `Pay ${singlePrice()}`}</button>`}
        </div>
      </div>
    </div>`;

  modalRoot.querySelector('[data-modal-close]').addEventListener('click', closeModal);
  modalRoot.querySelector('[data-modal="backdrop"]').addEventListener('click', (e) => {
    if (e.target.dataset.modal === 'backdrop') closeModal();
  });

  if (livePayPal) {
    const container = modalRoot.querySelector('.portone-ui-container');
    const productName = `Korean Saju · ${q.title}`;
    track('pay_start', { product: productId, amount_cents: PAYMENT_CONFIG.priceCents, provider: 'paypal' });
    mountPayPalButton({
      container,
      productIds: [productId],
      amountCents: PAYMENT_CONFIG.priceCents,
      orderId: makeOrderId(productId),
      productName,
      productNames: { [productId]: productName },
      sajuKey: sajuKeyOf(state.saju),
    })
      .then((res) => {
        if (!res.ok) {
          toast(res.error || 'Payment could not be completed.');
          return;
        }
        closeModal();
        track('pay_complete', { product: productId, amount_cents: res.amountCents || PAYMENT_CONFIG.priceCents, mode: res.mode || 'live' });
        toast('Payment complete — reading unlocked');
        render();
      })
      .catch((err) => toast((err && err.message) || 'Could not start PayPal checkout.'));
    return;
  }

  const payBtn = modalRoot.querySelector('[data-modal-pay]');
  payBtn.addEventListener('click', async () => {
    payBtn.disabled = true;
    payBtn.innerHTML = `<span class="spinner"></span>Processing…`;
    track('pay_start', { product: productId, amount_cents: PAYMENT_CONFIG.priceCents, mode: isTestMode() ? 'test' : 'live' });
    const res = await requestPayment({
      productId,
      productName: `Korean Saju · ${q.title}`,
      sajuKey: sajuKeyOf(state.saju),
    });
    if (!res.ok) {
      payBtn.disabled = false;
      payBtn.textContent = 'Try again';
      toast(res.error || 'Payment could not be completed.');
      return;
    }
    closeModal();
    track('pay_complete', { product: productId, amount_cents: res.amountCents || PAYMENT_CONFIG.priceCents, mode: res.mode || 'test' });
    toast(res.mode === 'test' ? 'Test payment complete — reading unlocked' : 'Payment complete — reading unlocked');
    render();
  });
}

function closeModal() {
  modalRoot.innerHTML = '';
}

function openBundleSheet() {
  if (!state.saju) return;
  const ids = [...state.picks];
  if (ids.length !== BUNDLE.size) return;
  const live = !isTestMode();
  const livePayPal = live && PAYMENT_CONFIG.provider === 'paypal';
  const names = ids
    .map((id) => {
      const q = QUESTION_BY_ID[id] || { emoji: '🔮', title: id };
      return `<li>${q.emoji} ${esc(q.title)}</li>`;
    })
    .join('');
  const productNames = Object.fromEntries(
    ids.map((id) => [id, `Korean Saju · ${QUESTION_BY_ID[id] ? QUESTION_BY_ID[id].title : id}`]),
  );
  track('pay_open', { product: 'bundle', amount_cents: PAYMENT_CONFIG.bundleCents, mode: live ? 'live' : 'test' });
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-modal="backdrop">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Bundle checkout">
        <h3>🎁 3-question bundle</h3>
        <p class="sub">All three chosen questions open at once.</p>
        <ul class="bundle-pick-list">${names}</ul>
        <div class="amount">
          <span>Total <em style="font-style:normal;color:var(--ink-faint);font-size:calc(12px * var(--fs))">(${singlePrice()} × 3 = $${(PRICE * 3).toFixed(2)} → save $${BUNDLE.save.toFixed(2)})</em></span>
          <b>${bundlePrice()}</b>
        </div>
        <p class="mode-note">${
          isTestMode()
            ? 'Test checkout — no real charge. Live PayPal checkout (USD) is coming soon.'
            : livePayPal
              ? 'Pay with PayPal — the PayPal button below finishes checkout in US dollars.'
              : 'You will be taken to our payment partner to finish checkout.'
        }</p>
        <p class="tiny" style="margin:8px 0 0">By paying you ask us to give you immediate access to these three digital readings, and you acknowledge that once any of them is opened you lose your right to withdraw from the purchase. EU/UK consumers: the 14-day right of withdrawal does not apply once access begins.</p>
        ${livePayPal ? '<div class="portone-ui-container" data-portone-ui-type="paypal-spb" style="margin-top:12px;min-height:48px"></div>' : ''}
        <div class="btn-row">
          <button class="btn btn-ghost" data-modal-close>Cancel</button>
          ${livePayPal ? '' : `<button class="btn btn-primary" data-modal-pay="bundle">${isTestMode() ? `Pay ${bundlePrice()} (test) & unlock all 3` : `Pay ${bundlePrice()}`}</button>`}
        </div>
      </div>
    </div>`;

  modalRoot.querySelector('[data-modal-close]').addEventListener('click', closeModal);
  modalRoot.querySelector('[data-modal="backdrop"]').addEventListener('click', (e) => {
    if (e.target.dataset.modal === 'backdrop') closeModal();
  });

  if (livePayPal) {
    const container = modalRoot.querySelector('.portone-ui-container');
    track('pay_start', { product: 'bundle', amount_cents: PAYMENT_CONFIG.bundleCents, provider: 'paypal' });
    mountPayPalButton({
      container,
      productIds: ids,
      amountCents: PAYMENT_CONFIG.bundleCents,
      orderId: makeOrderId('bundle'),
      productName: 'Korean Saju · 3-question bundle',
      productNames,
      sajuKey: sajuKeyOf(state.saju),
    })
      .then((res) => {
        if (!res.ok) {
          toast(res.error || 'Payment could not be completed.');
          return;
        }
        closeModal();
        state.picks = [];
        track('pay_complete', { product: 'bundle', amount_cents: res.amountCents || PAYMENT_CONFIG.bundleCents, mode: res.mode || 'live' });
        toast('3 readings unlocked');
        go(`q/${ids[0]}`);
        render();
      })
      .catch((err) => toast((err && err.message) || 'Could not start PayPal checkout.'));
    return;
  }

  const payBtn = modalRoot.querySelector('[data-modal-pay]');
  payBtn.addEventListener('click', async () => {
    payBtn.disabled = true;
    payBtn.innerHTML = `<span class="spinner"></span>Processing…`;
    track('pay_start', { product: 'bundle', amount_cents: PAYMENT_CONFIG.bundleCents, mode: isTestMode() ? 'test' : 'live' });
    const res = await requestBundlePayment({
      productIds: ids,
      sajuKey: sajuKeyOf(state.saju),
      productNames,
    });
    if (!res.ok) {
      payBtn.disabled = false;
      payBtn.textContent = 'Try again';
      toast(res.error || 'Payment could not be completed.');
      return;
    }
    closeModal();
    state.picks = [];
    track('pay_complete', { product: 'bundle', amount_cents: res.amountCents || PAYMENT_CONFIG.bundleCents, mode: res.mode || 'test' });
    toast(res.mode === 'test' ? 'Test payment complete — 3 readings unlocked' : '3 readings unlocked');
    go(`q/${ids[0]}`);
    render();
  });
}

/* ───────── 법적 푸터 ───────── */

function legalFooter() {
  return `
  <footer class="site-footer">
    <div class="biz">
      <div><span>Business</span>${esc(BUSINESS.businessName)}</div>
      <div><span>Representative</span>${esc(BUSINESS.owner)}</div>
      <div><span>Business Registration No.</span>${esc(BUSINESS.regNo)}</div>
      <div><span>Contact</span>${esc(BUSINESS.email)}</div>
    </div>
    <div class="legal-links">
      <a href="terms.html">Terms of Service</a>
      <a href="privacy.html">Privacy Policy</a>
      <a href="refund.html">Refund &amp; Cancellation</a>
    </div>
    <p class="tiny" style="margin-top:10px">Korean Saju readings are for entertainment and self-reflection only. They are not a basis for medical, legal or financial decisions.</p>
  </footer>`;
}

/* ───────── 공유 카드 캔버스 (1080×1350) ───────── */

function renderShareCard() {
  const s = state.saju;
  if (!s) return;
  let canvas = document.getElementById('share-canvas-hidden');
  if (canvas) canvas.remove();
  canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  canvas.id = 'share-canvas-hidden';
  canvas.style.display = 'none';
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 1080, 1350);
  g.addColorStop(0, '#fffdf8');
  g.addColorStop(0.55, '#faf7f2');
  g.addColorStop(1, '#f2ece1');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1080, 1350);

  const glow = ctx.createRadialGradient(880, 120, 40, 880, 120, 560);
  glow.addColorStop(0, 'rgba(79,70,184,0.10)');
  glow.addColorStop(1, 'rgba(79,70,184,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 1350);

  const glow2 = ctx.createRadialGradient(160, 1180, 30, 160, 1180, 480);
  glow2.addColorStop(0, 'rgba(184,134,47,0.16)');
  glow2.addColorStop(1, 'rgba(184,134,47,0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, 1080, 1350);

  const font = (size, weight = 600) =>
    `${weight} ${size}px -apple-system, "Segoe UI", Roboto, "Noto Sans", Arial, sans-serif`;

  ctx.fillStyle = 'rgba(43,41,39,0.6)';
  ctx.font = font(30, 700);
  ctx.fillText('🔮 Korean Saju', 80, 112);
  ctx.fillStyle = 'rgba(43,41,39,0.42)';
  ctx.font = font(22, 500);
  ctx.fillText('Four Pillars of Destiny · Instant Reading', 80, 148);

  ctx.fillStyle = '#2b2927';
  ctx.font = font(64, 800);
  ctx.fillText(`${s.input.name || 'My'} Four Pillars`, 80, 230);

  const dmInfo = DAY_MASTER_STYLES[s.dayMaster.ko] || { keyword: 'Day Master' };
  const curD = currentDaeun(s, todayString());
  const bal = elementBalance(s);
  ctx.fillStyle = '#b8862f';
  ctx.font = font(26, 600);
  ctx.fillText(
    `${dmInfo.keyword} · born in ${SEASON_EN[s.seasonal.season] || s.seasonal.season} · ${strengthEn(s.strength.level).label}${curD && !curD.beforeStart ? ` · ${ganjiRoman(curD.ganji)} flow` : ''}`,
    80,
    276,
  );

  const cols = [
    ['YEAR', s.pillars.year],
    ['MONTH', s.pillars.month],
    ['DAY', s.pillars.day],
    ['HOUR', s.pillars.hour],
  ];
  const cardW = 190;
  const cardH = 310;
  const gap = 30;
  const startX = 80;
  const y = 322;
  cols.forEach(([pos, p], i) => {
    const x = startX + i * (cardW + gap);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    roundRect(ctx, x, y, cardW, cardH, 30);
    ctx.fill();
    ctx.strokeStyle = 'rgba(43,41,39,0.10)';
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, cardW, cardH, 30);
    ctx.stroke();
    ctx.fillStyle = '#ecd9b0';
    roundRect(ctx, x, y, cardW, 9, 5);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(43,41,39,0.5)';
    ctx.font = font(22, 700);
    ctx.fillText(pos, x + cardW / 2, y + 44);

    if (p) {
      const st = stemEn(p.stem.ko);
      const br = branchEn(p.branch.ko);
      ctx.fillStyle = '#2b2927';
      ctx.font = font(70, 700);
      ctx.fillText(p.stem.han, x + cardW / 2, y + 132);
      ctx.fillStyle = 'rgba(43,41,39,0.5)';
      ctx.font = font(17, 600);
      ctx.fillText(`${st.roman} · ${st.polarity} ${ELEMENT_EN[p.stem.el].name}`, x + cardW / 2, y + 162);

      ctx.strokeStyle = 'rgba(43,41,39,0.12)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 44, y + 180);
      ctx.lineTo(x + cardW - 44, y + 180);
      ctx.stroke();

      ctx.fillStyle = '#2b2927';
      ctx.font = font(70, 700);
      ctx.fillText(p.branch.han, x + cardW / 2, y + 258);
      ctx.fillStyle = 'rgba(43,41,39,0.5)';
      ctx.font = font(17, 600);
      ctx.fillText(`${br.animal} · ${ELEMENT_EN[p.branch.el].name}`, x + cardW / 2, y + 288);
    } else {
      ctx.fillStyle = 'rgba(43,41,39,0.25)';
      ctx.font = font(64, 700);
      ctx.fillText('?', x + cardW / 2, y + 145);
      ctx.fillStyle = 'rgba(43,41,39,0.45)';
      ctx.font = font(19, 500);
      ctx.fillText('time', x + cardW / 2, y + 215);
      ctx.fillText('unknown', x + cardW / 2, y + 240);
    }
    ctx.textAlign = 'left';
  });

  const colors = { 목: '#2f9e68', 화: '#e0574c', 토: '#c08a2e', 금: '#7c8798', 수: '#3b7dd8' };
  ctx.fillStyle = 'rgba(43,41,39,0.55)';
  ctx.font = font(24, 700);
  ctx.fillText('FIVE ELEMENTS', 80, 700);
  ['목', '화', '토', '금', '수'].forEach((el, i) => {
    const rowY = 720 + i * 50;
    const info = ELEMENT_EN[el];
    const pct = s.percents[el] || 0;
    ctx.fillStyle = '#3a3632';
    ctx.font = font(23, 600);
    ctx.fillText(`${info.name}`, 80, rowY + 23);
    ctx.fillStyle = 'rgba(43,41,39,0.08)';
    roundRect(ctx, 230, rowY + 5, 590, 18, 9);
    ctx.fill();
    ctx.fillStyle = colors[el];
    roundRect(ctx, 230, rowY + 5, Math.max(18, (590 * Math.max(4, pct)) / 100), 18, 9);
    ctx.fill();
    ctx.fillStyle = 'rgba(43,41,39,0.55)';
    ctx.font = font(21, 500);
    ctx.fillText(`${pct}%`, 842, rowY + 23);
  });

  const teaser = freeTeaser(s);
  ctx.fillStyle = 'rgba(251,241,220,0.95)';
  roundRect(ctx, 80, 992, 920, 214, 32);
  ctx.fill();
  ctx.strokeStyle = '#ecd9b0';
  ctx.lineWidth = 2;
  roundRect(ctx, 80, 992, 920, 214, 32);
  ctx.stroke();
  ctx.fillStyle = '#8f6620';
  ctx.font = font(22, 700);
  ctx.fillText("TODAY'S ONE-LINE ENERGY", 116, 1036);
  ctx.fillStyle = '#2b2927';
  ctx.font = font(34, 700);
  wrapText(ctx, teaser.line, 116, 1090, 848, 46);

  ctx.fillStyle = 'rgba(43,41,39,0.42)';
  ctx.font = font(22, 500);
  ctx.fillText('Korean Saju · halfmoonface77-lab.github.io/korean-saju', 80, 1280);

  const img = document.getElementById('share-preview');
  if (img) img.src = canvas.toDataURL('image/png');
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = String(text || '').split(/\s+/);
  let line = '';
  let curY = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, curY);
      line = word;
      curY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, curY);
}

/* ───────── Today's Saju Pick card canvas (1080×1350) ───────── */

/** Draw today's Pick as one portrait PNG — made in the browser, no server round trip */
function buildPickCardCanvas(saju, p) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  const font = (size, weight = 600) => `${weight} ${size}px -apple-system, "Segoe UI", Roboto, "Noto Sans", Arial, sans-serif`;

  const g = ctx.createLinearGradient(0, 0, 1080, 1350);
  g.addColorStop(0, '#fffdf8');
  g.addColorStop(0.55, '#faf7f2');
  g.addColorStop(1, '#f2ece1');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1080, 1350);

  const glow = ctx.createRadialGradient(880, 120, 40, 880, 120, 560);
  glow.addColorStop(0, 'rgba(79,70,184,0.10)');
  glow.addColorStop(1, 'rgba(79,70,184,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 1350);

  const glow2 = ctx.createRadialGradient(160, 1180, 30, 160, 1180, 480);
  glow2.addColorStop(0, 'rgba(184,134,47,0.16)');
  glow2.addColorStop(1, 'rgba(184,134,47,0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, 1080, 1350);

  const panel = (x, y, w, h, r = 28) => {
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    roundRect(ctx, x, y, w, h, r);
    ctx.fill();
    ctx.strokeStyle = 'rgba(43,41,39,0.10)';
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, r);
    ctx.stroke();
  };

  const INK = '#2b2927';
  const MUTED = 'rgba(43,41,39,0.58)';
  const GOLD = '#8f6620';

  // header
  ctx.textAlign = 'left';
  ctx.fillStyle = MUTED;
  ctx.font = font(30, 700);
  ctx.fillText('🔮 Korean Saju', 80, 96);
  ctx.textAlign = 'right';
  ctx.fillStyle = GOLD;
  ctx.font = font(26, 800);
  ctx.fillText("TODAY'S SAJU PICK", 1000, 96);
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = font(62, 800);
  ctx.fillText("Today's Saju Pick", 80, 186);
  ctx.fillStyle = GOLD;
  ctx.font = font(28, 600);
  const who = saju && saju.input && saju.input.name ? ` · ${saju.input.name}` : '';
  ctx.fillText(`${p.dateLabel} · ${p.dayGanji} day${who}`, 80, 236);

  // three hero cards — lucky colour · lucky initial · lucky number
  const y1 = 276;
  const h1 = 262;
  const w3 = 296;
  const gap3 = 16;
  const xs = [80, 80 + w3 + gap3, 80 + (w3 + gap3) * 2];

  panel(xs[0], y1, w3, h1);
  ctx.textAlign = 'center';
  ctx.fillStyle = MUTED;
  ctx.font = font(22, 700);
  ctx.fillText('LUCKY COLOUR', xs[0] + w3 / 2, y1 + 44);
  ctx.beginPath();
  ctx.arc(xs[0] + w3 / 2, y1 + 122, 50, 0, Math.PI * 2);
  ctx.fillStyle = p.color.lucky.hex;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(43,41,39,0.14)';
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = font(33, 800);
  ctx.fillText(p.color.lucky.name, xs[0] + w3 / 2, y1 + 206);
  ctx.fillStyle = '#b4453d';
  ctx.font = font(21, 600);
  ctx.fillText(`Avoid: ${p.color.avoid.name}`, xs[0] + w3 / 2, y1 + 244);

  panel(xs[1], y1, w3, h1);
  ctx.fillStyle = MUTED;
  ctx.font = font(22, 700);
  ctx.fillText('LUCKY INITIAL', xs[1] + w3 / 2, y1 + 44);
  ctx.fillStyle = INK;
  ctx.font = font(36, 800);
  ctx.fillText(`Initial ${p.initial.good.map((x) => x.letter).join(' · ')}`, xs[1] + w3 / 2, y1 + 132);
  ctx.fillStyle = MUTED;
  ctx.font = font(21, 600);
  ctx.fillText('has your back today', xs[1] + w3 / 2, y1 + 178);
  ctx.fillStyle = '#b4453d';
  ctx.font = font(22, 600);
  ctx.fillText(`Caution: ${p.initial.caution.map((x) => x.letter).join(' · ')}`, xs[1] + w3 / 2, y1 + 232);

  panel(xs[2], y1, w3, h1);
  ctx.fillStyle = MUTED;
  ctx.font = font(22, 700);
  ctx.fillText('LUCKY NUMBER', xs[2] + w3 / 2, y1 + 44);
  ctx.fillStyle = '#b8862f';
  ctx.font = font(96, 800);
  ctx.fillText(String(p.number.main), xs[2] + w3 / 2, y1 + 164);
  ctx.fillStyle = MUTED;
  ctx.font = font(24, 600);
  ctx.fillText(`also ${p.number.sub.join(' · ')}`, xs[2] + w3 / 2, y1 + 226);
  ctx.textAlign = 'left';

  // food pick · best hours
  const y2 = 558;
  const h2 = 148;
  const wA = 448;
  const xB = 80 + wA + 24;
  const wB = 920 - wA - 24;
  panel(80, y2, wA, h2);
  ctx.fillStyle = MUTED;
  ctx.font = font(22, 700);
  ctx.fillText('FOOD PICK', 112, y2 + 44);
  ctx.fillStyle = INK;
  ctx.font = font(30, 800);
  wrapText(ctx, p.food.dish, 112, y2 + 92, wA - 64, 36);
  ctx.fillStyle = MUTED;
  ctx.font = font(21, 600);
  ctx.fillText(p.food.label, 112, y2 + 132);

  panel(xB, y2, wB, h2);
  ctx.fillStyle = MUTED;
  ctx.font = font(22, 700);
  ctx.fillText('BEST HOURS', xB + 30, y2 + 44);
  ctx.fillStyle = INK;
  ctx.font = font(21, 700);
  ctx.fillText(`Focus ${p.times.focus.label} · Talk ${p.times.talk.label}`, xB + 30, y2 + 88);
  ctx.fillText(`Out ${p.times.go.label} · Rest ${p.times.rest.label}`, xB + 30, y2 + 124);

  // avoid today
  const y3 = 726;
  const h3 = 160;
  panel(80, y3, 920, h3);
  ctx.fillStyle = MUTED;
  ctx.font = font(22, 700);
  ctx.fillText('AVOID TODAY', 112, y3 + 44);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#b4453d';
  ctx.font = font(21, 700);
  ctx.fillText(`Careful hour ${p.avoidAction.time}`, 968, y3 + 44);
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = font(29, 800);
  wrapText(ctx, p.avoidAction.text, 112, y3 + 98, 856, 42);

  // chemistry · daily mission
  const y4 = 906;
  const h4 = 190;
  panel(80, y4, wA, h4);
  ctx.fillStyle = MUTED;
  ctx.font = font(22, 700);
  ctx.fillText("TODAY'S CHEMISTRY", 112, y4 + 44);
  ctx.fillStyle = INK;
  ctx.font = font(27, 800);
  ctx.fillText(p.chemi.title, 112, y4 + 92);
  ctx.fillStyle = 'rgba(43,41,39,0.75)';
  ctx.font = font(20, 600);
  wrapText(ctx, p.chemi.text, 112, y4 + 130, wA - 64, 27);

  panel(xB, y4, wB, h4);
  ctx.fillStyle = MUTED;
  ctx.font = font(22, 700);
  ctx.fillText('DAILY MISSION', xB + 30, y4 + 44);
  ctx.fillStyle = INK;
  ctx.font = font(26, 800);
  wrapText(ctx, p.mission.text, xB + 30, y4 + 92, wB - 60, 34);
  ctx.fillStyle = MUTED;
  ctx.font = font(21, 600);
  ctx.fillText(p.mission.label, xB + 30, y4 + 166);

  // footer — note + watermark
  ctx.fillStyle = 'rgba(43,41,39,0.52)';
  ctx.font = font(20, 600);
  ctx.fillText(p.funNote, 80, 1146);
  ctx.fillStyle = GOLD;
  ctx.font = font(30, 800);
  ctx.fillText('Korean Saju · Four Pillars of Destiny', 80, 1284);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(43,41,39,0.45)';
  ctx.font = font(21, 600);
  ctx.fillText('halfmoonface77-lab.github.io/korean-saju', 1000, 1284);
  ctx.textAlign = 'left';
  return canvas;
}

function renderPickCard() {
  const s = state.saju;
  if (!s) return;
  const old = document.getElementById('pick-canvas');
  if (old) old.remove();
  const p = todayPicks(s);
  if (!p) return;
  const canvas = buildPickCardCanvas(s, p);
  canvas.id = 'pick-canvas';
  canvas.style.display = 'none';
  document.body.appendChild(canvas);
  const img = document.getElementById('pick-preview');
  if (img) img.src = canvas.toDataURL('image/png');
}

/* ───────── 공유 헬퍼 ───────── */

async function shareNative(title, text) {
  const url = siteUrl('share');
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch {
      /* cancelled */
    }
  }
  copyText(`${text}\n${url}`, 'Share text copied');
}

async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message || 'Copied');
    return;
  } catch {
    /* try legacy path */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  if (ok) {
    toast(message || 'Copied');
    return;
  }
  openCopySheet(text);
}

function openCopySheet(text) {
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-modal="backdrop">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Text to copy">
        <h3>Press and hold to copy</h3>
        <p class="sub">Copying is blocked on this screen. Press and hold the text below, select all, and copy.</p>
        <textarea readonly rows="6" style="width:100%;margin-top:14px;padding:14px;border-radius:14px;border:1.5px solid #ece7de;background:#fdfbf7;font:inherit;font-size:calc(15px * var(--fs));line-height:1.7;color:#2b2927">${esc(text)}</textarea>
        <div class="btn-row">
          <button class="btn btn-primary" data-modal-close>Close</button>
        </div>
      </div>
    </div>`;
  const area = modalRoot.querySelector('textarea');
  area.focus();
  area.select();
  modalRoot.querySelector('[data-modal-close]').addEventListener('click', closeModal);
  modalRoot.querySelector('[data-modal="backdrop"]').addEventListener('click', (e) => {
    if (e.target.dataset.modal === 'backdrop') closeModal();
  });
}

boot();
