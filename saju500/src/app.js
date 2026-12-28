/**
 * app.js — '궁금하면 500원' 화면과 흐름
 *
 *  #/            입력
 *  #/chart       무료 만세력 (8글자·오행·오늘의 한 줄)
 *  #/q/health|money|career|match   500원 질문 리포트
 *  #/share       공유 카드
 */
import { computeSaju, ELEMENT_HANJA, currentDaeun } from './saju-engine.js';
import {
  leapMonthOf,
  daysInLunarMonth,
  hasLeapMonth,
} from './lunar.js';
import {
  buildReport,
  QUESTIONS,
  QUESTION_BY_ID,
  QUESTION_CATS,
  BUNDLE,
  PRICE,
  freeTeaser,
  freeGuide,
  kstTodayString,
  compatibility,
  shareText,
  auspiciousPlan,
} from './report.js';
import {
  PAYMENT_CONFIG,
  requestPayment,
  requestBundlePayment,
  hasUnlock,
  getUnlock,
  saveUnlock,
  isTestMode,
  confirmRedirectPayment,
  completePortOneRedirect,
  activePortonePg,
} from './payment.js';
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
  rxIdOf,
  rxUnlockId,
  localPrescription,
  rxShareText,
} from './prescription.js';
import { BUSINESS, BUSINESS_ROWS, LEGAL_DOCS } from './legal.js';
import { captureRef, buildShareUrl, track, initTrack, screenOf, questionOf } from './track.js';
import {
  ELEMENT_INFO,
  elementLong,
  strengthPlain,
  dayMasterPlain,
  elementBalance,
  flowPlain,
  keywordsFor,
  birthPlain,
  splitParagraph,
  TEN_GOD_PLAIN,
  elementWord,
  ganjiEasy,
  ganjiPair,
  ganjiShort,
  yearGanjiEasy,
} from './plain.js';

const appEl = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const LAST_INPUT_KEY = 'saju500.lastInput.v1';
const PARTNER_KEY = 'saju500.partnerInput.v1';
const FONT_KEY = 'saju500_large_font';

const state = {
  route: parseHash(),
  saju: null,
  partner: null,
  invite: null,
  input: loadJSON(LAST_INPUT_KEY),
  draft: { gender: '여', unknownTime: false, zi23: false, solarTimeAdj: false },
  ai: { pending: {}, failed: {}, error: {}, autoRetry: {} },
  lastQuestion: null,
  /** 3개 묶음에서 고른 질문 id (최대 3개) */
  picks: [],
  /** 첫 화면의 '3문제 1,200원' 카드를 눌러 사주를 먼저 넣은 경우 — 계산 후 바로 묶음 고르기로 보낸다 */
  pendingBundle: false,
  /** 사주 처방전 — 마지막으로 적은 상황 한 줄 + 꼬리질문 진행 상태 */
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
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 저장 불가 환경 무시 */
  }
}

const esc = (s) =>
  String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const mdLite = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

function pad(n) {
  return String(n).padStart(2, '0');
}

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
    // 스크린리더가 사라진 안내를 계속 읽지 않도록 DOM에서도 치운다
    toast._removeTimer = setTimeout(() => {
      if (t.parentNode) t.parentNode.removeChild(t);
    }, 260);
  }, 2400);
}

function b64urlEncode(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

const elClass = { 목: 'mok', 화: 'hwa', 토: 'to', 금: 'geum', 수: 'su' };

/**
 * 열람 잠금 키 = 8글자 + 성별.
 * 성별은 만세력을 바꾸지 않지만 대운의 순행·역행을 바꾼다. 키에 넣지 않으면
 * 같은 생일·같은 시의 남녀가 서로의 유료 리포트를 그대로 보게 된다.
 */
function sajuKeyOf(saju) {
  const p = saju.pillars;
  return `${p.year.ko}${p.month.ko}${p.day.ko}${p.hour ? p.hour.ko : 'X'}·${saju.gender || '여'}`;
}

function inputToSaju(input) {
  if (!input) return null;
  const s = computeSaju(input);
  return s && s.ok ? s : null;
}

/** 초대 링크에 담긴 상대 정보 → computeSaju 입력 */
function inviteToInput(inv) {
  if (!inv) return null;
  return {
    name: inv.n || '',
    year: inv.y,
    month: inv.m,
    day: inv.d,
    hour: inv.u ? undefined : inv.h ?? 12,
    minute: 0,
    unknownTime: !!inv.u,
    gender: inv.g || '여',
    calendar: inv.c === 'lunar' ? 'lunar' : 'solar',
    isLeapMonth: !!inv.lp,
  };
}

/* ───────────────────────── 시작 ───────────────────────── */

function boot() {
  // 유입 경로(?ref= · ?utm_source=)를 먼저 남기고, 계측 훅과 (설정 시) GA4를 켠다
  captureRef(location.search);
  initTrack();
  if (state.input) state.saju = inputToSaju(state.input);
  const partnerInput = loadJSON(PARTNER_KEY);
  if (partnerInput) state.partner = inputToSaju(partnerInput);

  const inv = state.route.params.get('inv');
  if (inv) {
    try {
      state.invite = b64urlDecode(inv);
      if (state.saju && state.invite) {
        state.partner = inputToSaju(inviteToInput(state.invite));
      }
    } catch {
      state.invite = null;
   }
  }

  // 토스 결제 성공 리다이렉트 처리 훅 (live 모드에서만 동작)
  const payState = state.route.params.get('payment');
  if (payState === 'success') handlePaymentReturn();
  if (payState === 'fail') toast('결제가 취소됐어요. 다시 시도할 수 있어요.');

  // 포트원 V2 리다이렉트(모바일 결제창)로 돌아온 경우 — ?payment=portone&productId=…&paymentId=…
  const searchParams = new URLSearchParams(location.search);
  if (searchParams.get('payment') === 'portone' && (searchParams.get('paymentId') || searchParams.get('code'))) {
    handlePortOneReturn(searchParams);
  }

  window.addEventListener('hashchange', () => {
    state.route = parseHash();
    render();
    trackPageView();
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  });

  render();
  trackPageView();
}

/** 화면 이동(page_view) 한 건을 남긴다 */
function trackPageView() {
  const path = state.route.path;
  const screen = screenOf(path);
  const q = questionOf(path);
  track('page_view', q ? { screen, question: q } : { screen });
}

function go(path) {
  const next = `#/${path}`;
  if (location.hash === next) {
    // 같은 주소로 이동하면 hashchange가 오지 않는다 → 지금 화면을 다시 그린다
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

  if (path === '' ) html = homeView();
  else if (path === 'chart') html = state.saju ? chartView() : homeView();
  else if (path === 'bundle') html = state.saju ? bundleView() : homeView();
  else if (path.startsWith('q/')) html = questionView(path.slice(2));
  else if (path === 'match') html = matchView();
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
      <div class="brand-logo"><span class="mark">🔮</span> 궁금하면 500원</div>
      <div class="brand-tools">
        <button type="button" class="font-toggle" data-action="toggle-large-font" data-role="font-toggle"
          aria-pressed="${large}" aria-label="${large ? '글씨 크기를 보통으로 줄이기' : '글씨 크기를 크게 키우기'}"
          title="글씨를 크게/보통으로 바꿔요"><span class="ga">가+</span>${large ? '보통' : '크게'}</button>
        ${showBack ? `<button class="brand-link" data-action="${esc(action)}">${esc(label || '돌아가기')}</button>` : `<span class="brand-link brand-tag">사주 500원</span>`}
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
    b.setAttribute('aria-label', on ? '글씨 크기를 보통으로 줄이기' : '글씨 크기를 크게 키우기');
    b.innerHTML = `<span class="ga">가+</span>${on ? '보통' : '크게'}`;
  });
}

/* ───────── 입력 폼 ───────── */

/** 달력 종류에 맞는 그 달의 날짜 목록 */
function dayOptionsFor(calendar, year, month, isLeap) {
  if (calendar === 'lunar') {
    const len = daysInLunarMonth(year, month, isLeap) || 29;
    return Array.from({ length: len }, (_, i) => i + 1);
  }
  const max = new Date(year, month, 0).getDate();
  return Array.from({ length: max }, (_, i) => i + 1);
}

/** 음력 안내 문구 */
function calendarNote(calendar, year, month, leapMonth, isLeap) {
  if (calendar === 'solar') return '양력 생일이면 그대로 두세요. 음력으로 넣으면 양력으로 바꿔서 사주를 세워요.';
  if (!leapMonth) return `${year}년 음력에는 윤달이 없어요.`;
  if (month !== leapMonth) return `${year}년 윤달은 윤${leapMonth}월이에요. ${month}월에는 윤달이 없어요.`;
  return `${year}년 윤달은 윤${leapMonth}월이에요. ${isLeap ? '윤달에 태어났으면 지금 켜져 있어요.' : '윤달에 태어났다면 윤달을 켜세요.'}`;
}

function formHtml(prefix, input = {}) {
  const now = new Date();
  const maxYear = now.getFullYear();
  const years = [];
  for (let y = maxYear; y >= 1900; y--) years.push(y);
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const calendar = input.calendar === 'lunar' ? 'lunar' : 'solar';
  const selYear = input.year || 1997;
  const selMonth = input.month || 1;
  const leapMonth = calendar === 'lunar' ? leapMonthOf(selYear) : 0;
  const isLeap = calendar === 'lunar' && !!input.isLeapMonth && leapMonth === selMonth;
  const days = dayOptionsFor(calendar, selYear, selMonth, isLeap);
  const selDay = Math.min(input.day || 1, days.length);
  const unknown = !!input.unknownTime || input.hour === null || input.hour === undefined;
  const hourVal = unknown ? 'unknown' : String(input.hour);
  const leapEnabled = calendar === 'lunar' && leapMonth > 0 && selMonth === leapMonth;

  return `
  <div class="card" data-form="${prefix}" data-unknown="${unknown ? '1' : '0'}"
       data-calendar="${calendar}" data-leap="${isLeap ? '1' : '0'}" data-leapmonth="${leapMonth}">
    <div class="card-head">
      <h2>${prefix === 'partner' ? '상대 사주' : '내 정보'}</h2>
      <span class="hint" data-role="calendar-hint">${calendar === 'lunar' ? '음력으로 입력' : '양력으로 입력'}</span>
    </div>

    <div class="form-block">
      <div class="field">
        <label for="${prefix}-name">이름 (선택)</label>
        <input id="${prefix}-name" data-field="name" type="text" inputmode="text" maxlength="12"
          placeholder="부르고 싶은 이름" value="${esc(input.name || '')}" style="text-align:left" />
      </div>
    </div>

    <div class="form-block">
      <div class="calendar-row">
        <div class="segmented" data-segment="calendar">
          <button type="button" data-calendar="solar" aria-pressed="${calendar === 'solar'}">양력</button>
          <button type="button" data-calendar="lunar" aria-pressed="${calendar === 'lunar'}">음력</button>
        </div>
        <button type="button" class="leap-toggle" data-action="toggle-leap"
          aria-pressed="${isLeap}" ${leapEnabled ? '' : 'disabled'}>
          <span class="switch" aria-checked="${isLeap}"></span> ${leapMonth ? `윤${leapMonth}월` : '윤달'}
        </button>
      </div>
      <p class="tiny" data-role="calendar-note">${calendarNote(calendar, selYear, selMonth, leapMonth, isLeap)}</p>
    </div>

    <div class="form-block">
      <div class="form-row">
        <div class="field">
          <label for="${prefix}-year">태어난 해</label>
          <select id="${prefix}-year" data-field="year">${years
            .map((y) => `<option value="${y}" ${y === selYear ? 'selected' : ''}>${y}</option>`)
            .join('')}</select>
        </div>
        <div class="field">
          <label for="${prefix}-month">월</label>
          <select id="${prefix}-month" data-field="month">${months
            .map((m) => `<option value="${m}" ${m === selMonth ? 'selected' : ''}>${m}</option>`)
            .join('')}</select>
        </div>
        <div class="field">
          <label for="${prefix}-day">일</label>
          <select id="${prefix}-day" data-field="day">${days
            .map((d) => `<option value="${d}" ${d === selDay ? 'selected' : ''}>${d}</option>`)
            .join('')}</select>
        </div>
      </div>
    </div>

    <div class="form-block">
      <div class="form-row">
        <div class="field">
          <label for="${prefix}-hour">태어난 시</label>
          <select id="${prefix}-hour" data-field="hour" ${unknown ? 'disabled' : ''}>
            <option value="unknown" ${unknown ? 'selected' : ''}>모름</option>
            ${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${String(h) === hourVal ? 'selected' : ''}>${pad(h)}시</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="${prefix}-minute">분</label>
          <select id="${prefix}-minute" data-field="minute" ${unknown ? 'disabled' : ''}>
            ${Array.from({ length: 60 }, (_, m) => m)
              .map((m) => `<option value="${m}" ${m === (input.minute || 0) ? 'selected' : ''}>${pad(m)}분</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label>성별</label>
          <div class="segmented" data-segment="gender">
            <button type="button" data-gender="여" aria-pressed="${(input.gender || '여') === '여'}">여</button>
            <button type="button" data-gender="남" aria-pressed="${input.gender === '남'}">남</button>
          </div>
        </div>
      </div>
    </div>

    <div class="switch-row">
      <button type="button" data-action="toggle-unknown" aria-pressed="${unknown}">
        <span class="switch" aria-checked="${unknown}"></span> 태어난 시간을 몰라요
      </button>
    </div>

    <details class="advanced">
      <summary>계산 기준 바꾸기 (기본값 그대로 두면 돼요)</summary>
      <div class="switch-row">
        <button type="button" data-action="toggle-zi23" aria-pressed="${state.draft.zi23}">
          <span class="switch" aria-checked="${state.draft.zi23}"></span> 밤 11시부터 다음 날로 계산(야자시 기준)
        </button>
      </div>
      <div class="switch-row">
        <button type="button" data-action="toggle-solar" aria-pressed="${state.draft.solarTimeAdj}">
          <span class="switch" aria-checked="${state.draft.solarTimeAdj}"></span> 해가 뜨는 실제 시간에 맞추기 (−30분)
        </button>
      </div>
      <p class="tiny" style="margin-top:10px">
        한국 표준시(UTC+9) 기준으로 입춘·절입 시각을 계산해요. 태어난 시각이 절입 경계와 아주 가까우면 두 결과가
        갈릴 수 있어요.
      </p>
    </details>
  </div>`;
}

/** 달력·연·월이 바뀔 때 날짜 선택지와 윤달 토글을 맞춘다 */
function syncCalendarUi(prefix) {
  const root = document.querySelector(`[data-form="${prefix}"]`);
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
    leapBtn.innerHTML = `<span class="switch" aria-checked="${isLeap}"></span> ${leapMonth ? `윤${leapMonth}월` : '윤달'}`;
  }
  const hint = root.querySelector('[data-role="calendar-hint"]');
  if (hint) hint.textContent = calendar === 'lunar' ? '음력으로 입력' : '양력으로 입력';
  const note = root.querySelector('[data-role="calendar-note"]');
  if (note) note.textContent = calendarNote(calendar, year, month, leapMonth, isLeap);

  const daySel = root.querySelector('[data-field="day"]');
  const days = dayOptionsFor(calendar, year, month, isLeap);
  const cur = Number(daySel.value);
  daySel.innerHTML = days
    .map((d) => `<option value="${d}" ${d === Math.min(cur, days.length) ? 'selected' : ''}>${d}</option>`)
    .join('');
}

function readForm(prefix) {
  const root = document.querySelector(`[data-form="${prefix}"]`);
  if (!root) return null;
  const get = (f) => root.querySelector(`[data-field="${f}"]`);
  const unknown = root.dataset.unknown === '1';
  const genderBtn = root.querySelector('[data-gender][aria-pressed="true"]');
  const calendar = root.dataset.calendar === 'lunar' ? 'lunar' : 'solar';
  const leapMonth = Number(root.dataset.leapmonth || 0);
  const month = Number(get('month').value);
  return {
    name: get('name').value.trim(),
    year: Number(get('year').value),
    month,
    day: Number(get('day').value),
    hour: unknown ? undefined : Number(get('hour').value),
    minute: unknown ? undefined : Number(get('minute').value),
    unknownTime: unknown,
    gender: genderBtn ? genderBtn.dataset.gender : '여',
    calendar,
    isLeapMonth: calendar === 'lunar' && root.dataset.leap === '1' && leapMonth === month,
    dayBoundary: state.draft.zi23 ? 'zi23' : 'midnight',
    solarTimeAdj: state.draft.solarTimeAdj,
  };
}

function refreshDayOptions(prefix) {
  syncCalendarUi(prefix);
}

/** 생년월일 표기 — 양력/음력을 같이 보여준다 */
function birthLabel(saju) {
  const s = saju.solarInput || saju.input;
  const lunarText = saju.lunarInfo && saju.lunarInfo.ok
    ? `음력 ${saju.lunarInfo.year}년 ${saju.lunarInfo.isLeapMonth ? '윤' : ''}${saju.lunarInfo.month}월 ${saju.lunarInfo.day}일`
    : '';
  const solarText = `양력 ${s.year}.${pad(s.month)}.${pad(s.day)}`;
  const main = saju.calendar === 'lunar' && lunarText ? lunarText : solarText;
  const sub = saju.calendar === 'lunar' ? solarText : lunarText;
  const time = saju.input.unknownTime ? ' · 시간 모름' : ` ${pad(saju.input.hour)}:${pad(saju.input.minute || 0)}`;
  return sub ? `${main} (${sub})${time}` : `${main}${time}`;
}

/* ───────── 홈 ───────── */

/** '3문제 1,200원' 묶음 카드 — 첫 화면(source=home)과 8종 질문 영역 상단(source=chart)에서 같이 쓴다 */
function bundlePromoCard(source) {
  const price = BUNDLE.price.toLocaleString('ko-KR');
  const single = (PRICE * BUNDLE.size).toLocaleString('ko-KR');
  const save = BUNDLE.save.toLocaleString('ko-KR');
  return `<button type="button" class="bundle-promo" data-action="open-bundle" data-source="${esc(source)}"
      aria-label="${BUNDLE.size}문제 묶음 ${price}원 — ${save}원 할인, 원하는 ${BUNDLE.size}문제 고르기">
    <span class="bp-top">
      <span class="bp-title"><span class="bp-ico" aria-hidden="true">🎁</span>${BUNDLE.size}문제 <em>${price}원</em></span>
      <span class="bp-save">${save}원 할인</span>
    </span>
    <span class="bp-sub">하나씩 열면 ${single}원 · 궁금한 ${BUNDLE.size}가지를 골라 한 번에 열어요</span>
    <span class="bp-go">${BUNDLE.size}문제 고르기 ›</span>
  </button>`;
}

function homeView() {
  const inv = state.invite;
  const invBanner = inv
    ? `<div class="card" style="border-color:#ddd8fa;background:#f7f5fe">
        <h2 style="font-size:calc(19px * var(--fs))">💌 궁합을 보자고 부탁이 왔어요</h2>
        <p class="tiny" style="margin-top:8px;font-size:calc(15.5px * var(--fs))">내 생일을 넣으면 두 사람 궁합을 바로 계산해 줄게요. 결제는 결과를 볼 때 500원.</p>
      </div>`
    : '';
  return `
    ${brandBar()}
    <section class="hero stagger">
      <span class="eyebrow">사주 8글자 무료 · 궁금한 한 가지 500원</span>
      <h1>궁금하면,<br /><em>500원.</em></h1>
      <p>내 사주 8글자는 무료로 보여줄게. 건강이든 돈이든 진짜 궁금한 그 한 가지만 500원.</p>
      <div class="hero-meta">
        <span class="pill gold">커피 반 잔 값</span>
        <span class="pill">어려운 말 없이</span>
        <span class="pill">시간 몰라도 OK</span>
      </div>
    </section>
    ${bundlePromoCard('home')}
    ${invBanner}
    ${formHtml('me', state.input || { hour: 12, minute: 0 })}
    <div class="sticky-cta">
      <button class="btn btn-primary" data-action="compute">내 사주 보기 · 무료</button>
    </div>
    <p class="footer">
      입춘·절입 시각을 천문 계산으로 직접 구해 사주를 세워요.<br />
      결과는 재미와 참고용이에요. 결정은 언제나 당신 몫.
    </p>
    ${legalFooter()}`;
}

/* ───────── 사주 풀이(무료) ───────── */

/**
 * 사주 8글자(네 기둥) 표.
 *  plain: true — 무료 화면용. '시주(태어난 시간)'처럼 바로 옆에 뜻을 붙이고,
 *                  오행도 '목' 대신 '나무'로, 기운 이름도 쉬운 말(TEN_GOD_PLAIN)로 쓴다.
 *  plain: false — 전문가용. 전통 표기 그대로.
 */
const POS_EASY = {
  시: { label: '시주', sub: '태어난 시간' },
  일: { label: '일주', sub: '나의 자리' },
  월: { label: '월주', sub: '태어난 달' },
  년: { label: '년주', sub: '태어난 해' },
};

function pillarsHtml(saju, { plain = false } = {}) {
  const order = [
    ['시', saju.pillars.hour],
    ['일', saju.pillars.day],
    ['월', saju.pillars.month],
    ['년', saju.pillars.year],
  ];
  const say = (god) => (plain ? TEN_GOD_PLAIN[god] || god : god);
  const cells = order
    .filter(([, p]) => p)
    .map(([pos, p]) => {
      const rawStem = pos === '일' ? '' : saju.tenGodDetail.find((t) => t.label === `${pos}간`)?.tenGod || '';
      const rawBranch = saju.tenGodDetail.find((t) => t.label === `${pos}지`)?.tenGod || '';
      const godStem = pos === '일' ? (plain ? '나' : '일간') : say(rawStem);
      const godBranch = rawBranch ? say(rawBranch) : '';
      const posHead = plain
        ? `${POS_EASY[pos].label}<span class="pos-sub">${POS_EASY[pos].sub}</span>`
        : `${pos}주 · ${p.ko}`;
      const elName = (el) => (plain ? elementWord(el) : el);
      return `<div class="pillar bar-${elClass[p.stem.el]}">
        <div class="pos">${posHead}</div>
        <div class="glyph">
          <span class="han el-${elClass[p.stem.el]}">${p.stem.han}</span>
          <span class="ko">${p.stem.ko} · ${elName(p.stem.el)}</span>
        </div>
        <div class="divider"></div>
        <div class="glyph">
          <span class="han el-${elClass[p.branch.el]}">${p.branch.han}</span>
          <span class="ko">${p.branch.ko} · ${elName(p.branch.el)}</span>
        </div>
        <div class="god">${godStem}${godBranch && godBranch !== godStem ? `<br />${godBranch}` : ''}</div>
      </div>`;
    })
    .join('');
  return cells;
}

/** 긴 해설 문단을 모바일용 짧은 문단으로 쪼개 <p>로 그린다 */
function guideParas(list) {
  return (list || [])
    .filter(Boolean)
    .flatMap((t) => splitParagraph(t))
    .map((t) => `<p>${mdLite(t)}</p>`)
    .join('');
}

function ohangHtml(saju) {
  const maxPct = Math.max(1, ...Object.values(saju.percents));
  return Object.entries(saju.counts)
    .map(([el, count]) => {
      const info = ELEMENT_INFO[el] || { emoji: '', name: el, meaning: '', color: 'to' };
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

/** 오행 아래에 붙는 한 줄 요약 — 가장 센 기운 / 채워 주면 좋은 기운 */
function elementSummaryHtml(saju) {
  const { most, missing, fill } = elementBalance(saju);
  return `<div class="el-summary">
    <div class="line accent"><span class="k">가장 센 기운</span><span><b>${elementLong(most)}</b>이 제일 세요. 이 기운을 밖으로 쓸 때 일이 잘 풀려요.</span></div>
    <div class="line"><span class="k">채워 주면 좋은 기운</span><span><b>${elementLong(fill)}</b>${
      missing.length ? ' — 아예 비어 있는 기운이라 일부러 채우면 마음이 편해져요' : ' — 모자란 쪽이라 일부러 채우면 마음이 편해져요'
    }</span></div>
  </div>`;
}

/** 10년 흐름 띠 — 전문가용 접기 안에서 쓴다 */
function daeunHtml(saju) {
  const d = saju.daeun;
  if (!d || !d.list || !d.list.length) return '';
  const cur = currentDaeun(saju, kstTodayString());
  const curActive = cur && !cur.beforeStart;
  const items = d.list
    .map((x) => {
      const isCur = curActive && cur.index === x.index;
      return `<div class="daeun-item${isCur ? ' current' : ''}">
        <span class="gz">${x.ganji}</span>
        <span class="age">${x.startAge}~${x.endAge}세</span>
        <span class="god">${x.stemGod}</span>
      </div>`;
    })
    .join('');
  return `<div class="block">
    <h4>10년 대운 (전문가용)</h4>
    <div class="daeun-scroll">${items}</div>
    <p style="margin-top:10px">${
      cur && cur.beforeStart
        ? `아직 대운 시작 전입니다. 첫 대운 <b>${cur.ganji}</b>는 ${cur.startAge}세(${cur.startYear}년)부터입니다.`
        : cur
          ? `지금은 <b>${cur.ganji} 대운</b>(${cur.startAge}~${cur.endAge}세 · ${cur.startYear}~${cur.endYear}년 · ${cur.stemGod})입니다.`
          : ''
    } 대운은 년간 음양과 성별로 순행·역행이 갈리고, 생일에서 절입까지 일수를 3일=1년으로 환산해 시작 나이를 정합니다.</p>
  </div>`;
}

/** 만세력 원국 전문가용 접기 — 계산 기준·절입 시각·십성 개수·신강약 수치·전문가용 대운표만 담는다 */
function expertDetailsHtml(saju) {
  const p = saju.pillars;
  const birth = saju.input;
  const godRows = Object.entries(saju.tenGodCounts)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k} ${v}`)
    .join(' · ');
  return `<details class="expert">
    <summary>
      <span>만세력 계산 자세히 보기<span class="sub">전문가용 · 십성 개수 · 10년 흐름표 · 계산 기준</span></span>
      <span class="chev">▼</span>
    </summary>
    <div class="expert-body">
      <div class="block">
        <h4>십성 개수 · 기운의 세기</h4>
        <p>${godRows || '없음'}</p>
        <div class="chip-row">
          <span class="chip strong">일간 ${saju.dayMaster.ko}${ELEMENT_HANJA[saju.dayMaster.el]}</span>
          <span class="chip">${saju.gender}</span>
          <span class="chip">${saju.strength.label}</span>
          <span class="chip">월령 ${saju.seasonal.monthBranch}(${saju.seasonal.monthBranchEl})</span>
          ${[...new Set(saju.sinsal.map((x) => x.name))].slice(0, 3).map((n) => `<span class="chip">${n}</span>`).join('')}
        </div>
        <p style="margin-top:10px">보완 오행 ${saju.strength.yongsin.map((e) => ELEMENT_HANJA[e]).join('·')} · 신강약 ${saju.strength.label} ${Math.round(saju.strength.supportPct)}%</p>
      </div>
      ${daeunHtml(saju)}
      <div class="block">
        <h4>계산 기준</h4>
        <div class="fact-list">
          <div class="fact"><span>년주 기준</span><b>입춘 ${formatKST(saju.solarInfo.ipchunKST)} ${saju.solarInfo.isBeforeIpchun ? '이전' : '이후'}</b></div>
          <div class="fact"><span>월주 기준절</span><b>${saju.solarInfo.monthJeol} ${formatKST(saju.solarInfo.monthJeolKST)}</b></div>
          <div class="fact"><span>일진</span><b>${p.day.han} ${p.day.ko} (60갑자)</b></div>
          <div class="fact"><span>시주</span><b>${p.hour ? `${p.hour.han} ${p.hour.ko} · 오서둔법` : '시간 모름 → 시주 제외'}</b></div>
          <div class="fact"><span>표준시</span><b>KST(UTC+9)${birth.solarTimeAdj ? ' · 진태양시 −30분' : ''}</b></div>
          <div class="fact"><span>생일</span><b>${birthPlain(saju)}</b></div>
          <div class="fact"><span>대운</span><b>${saju.daeun.direction} · ${saju.daeun.startAgeText} 시작 (${saju.daeun.basisJeol} 기준 ${saju.daeun.daysToJeol}일)</b></div>
        </div>
        <p style="margin-top:12px">태양 황경을 직접 계산해 절입 시각을 구하고, 입춘 이전 출생이면 전년도 간지를 씁니다(한국천문연구원 고시 시각과 분 단위 일치).</p>
      </div>
    </div>
  </details>`;
}

/* ───────── 오늘의 사주 PICK (무료 재미 카드) ───────── */

/** 무료 화면 상단 카드 — 오늘의 행운 컬러·성씨·숫자를 큰 3개로, 나머지 5개는 아래 타일로 */
function pickCardHtml(p) {
  if (!p) return '';
  const lucky = p.color.lucky;
  const avoid = p.color.avoid;
  const goodTxt = p.surname.good.map((x) => `${esc(x.name)}(${esc(x.hanja)})씨`).join(' · ');
  const cautionTxt = p.surname.caution.map((x) => `${esc(x.name)}(${esc(x.hanja)})씨`).join(' · ');
  const timeRow = (label, slot) => `<div class="pick-time"><span>${label}</span><b>${esc(slot.label)}</b></div>`;
  const firstGood = p.surname.good[0] ? p.surname.good[0].name : '';
  return `
    <section class="pick-card stagger" id="daily-pick" aria-labelledby="pick-title" style="margin-top:16px">
      <div class="pick-head">
        <div>
          <span class="pick-kicker">오늘의 사주 PICK · ${esc(p.dateLabel)} · ${esc(p.dayGanji)}일</span>
          <h2 id="pick-title">오늘은 무슨 색이 나에게 좋을까?</h2>
        </div>
        <span class="pick-free">무료</span>
      </div>

      <div class="pick-hero">
        <div class="pick-hero-item">
          <span class="pick-swatch" style="background:${esc(lucky.hex)}" aria-hidden="true"></span>
          <div class="pick-hero-txt">
            <span class="pick-label">오늘의 행운 컬러</span>
            <b class="pick-big">${esc(lucky.name)}</b>
            <span class="pick-sub">${esc(lucky.match)} · ${esc(lucky.tip)}</span>
            <span class="pick-avoid">피할 색은 <b>${esc(avoid.name)}</b> · 보조 색 ${esc(p.color.sub.name)}</span>
          </div>
        </div>
        <div class="pick-hero-item">
          <div class="pick-hero-txt">
            <span class="pick-label">오늘 찰떡인 성씨</span>
            <b class="pick-big">${goodTxt}</b>
            <span class="pick-sub">오늘 내 편! 먼저 연락해 봐</span>
            <span class="pick-avoid">조심: <b>${cautionTxt}</b></span>
          </div>
        </div>
        <div class="pick-hero-item">
          <div class="pick-hero-txt">
            <span class="pick-label">오늘의 행운 숫자</span>
            <b class="pick-big pick-num">${p.number.main}</b>
            <span class="pick-sub">보조 ${p.number.sub.join(', ')}</span>
          </div>
        </div>
      </div>

      <div class="pick-grid">
        <div class="pick-tile pick-wide">
          <span class="pick-label">오늘의 음식</span>
          <b class="pick-tile-big">${esc(p.food.dish)}</b>
          <span class="pick-sub">${esc(p.food.label)}</span>
        </div>
        <div class="pick-tile pick-wide">
          <span class="pick-label">좋은 시간대</span>
          <div class="pick-times">
            ${timeRow('집중', p.times.focus)}${timeRow('대화', p.times.talk)}${timeRow('외출', p.times.go)}${timeRow('휴식', p.times.rest)}
          </div>
        </div>
        <div class="pick-tile pick-wide">
          <span class="pick-label">오늘의 금기 행동</span>
          <b class="pick-tile-big">${esc(p.avoidAction.text)}</b>
          <span class="pick-sub">조심 시간 ${esc(p.avoidAction.time)}</span>
        </div>
        <div class="pick-tile">
          <span class="pick-label">오늘의 케미 상대</span>
          <b>${esc(p.chemi.title)}</b>
          <span class="pick-sub">${esc(p.chemi.text)}</span>
        </div>
        <div class="pick-tile">
          <span class="pick-label">오늘의 미션</span>
          <b>${esc(p.mission.text)}</b>
          <span class="pick-sub">${esc(p.mission.label)}</span>
        </div>
      </div>

      <div class="pick-actions">
        <button class="btn btn-primary btn-small" data-action="open-pick">오늘 PICK 카드 저장·공유</button>
        <button class="btn btn-ghost btn-small" data-action="open-question" data-q="match">${esc(firstGood)}씨와 진짜 궁합은?</button>
      </div>
      <div class="pick-cta">
        <span>이 색이 왜 좋은지 · 이번 달 흐름까지 궁금하면</span>
        <button class="btn btn-ghost btn-small" data-action="scroll-questions">500원 질문 보기 ↓</button>
      </div>
      <p class="pick-note">${esc(p.funNote)}<br />${esc(p.surname.note)}</p>
    </section>`;
}

function chartView() {
  const s = state.saju;
  const teaser = freeTeaser(s);
  const guide = freeGuide(s);
  const picks = todayPicks(s);
  const dm = dayMasterPlain(s);
  const st = strengthPlain(s);
  const key = sajuKeyOf(s);
  const lockedCount = QUESTIONS.filter((q) => !hasUnlock(key, q.id)).length;
  const p = s.pillars;
  const el = guide.elements;
  const flowAge = guide.flow && !guide.flow.before ? guide.flow.title.split(' 흐름 · ')[1] || '' : '';

  const tile = (q) => {
    const unlocked = hasUnlock(key, q.id);
    return `<button class="q-tile${unlocked ? ' open' : ''}" data-action="open-question" data-q="${q.id}">
      <span class="emoji">${q.emoji}</span>
      <span class="t">${q.title}</span>
      <span class="s">${q.sub}</span>
      <span class="price ${unlocked ? 'open' : ''}">${unlocked ? '열려 있어요' : `${PRICE.toLocaleString('ko-KR')}원`}</span>
    </button>`;
  };
  const catBlock = (cat) => {
    const list = QUESTIONS.filter((q) => q.cat === cat.id);
    if (!list.length) return '';
    return `<div class="q-cat"><b>${esc(cat.label)}</b><span>${esc(cat.hint)}</span></div>
      <div class="q-grid">${list.map(tile).join('')}</div>`;
  };

  return `
    ${brandBar(true, '다시 입력', 'to-input')}
    <div class="topbar" style="margin-bottom:14px">
      <span class="title-small">${esc(s.input.name || '나')}의 사주 · ${birthPlain(s)}</span>
    </div>

    <div class="card pillars-card stagger">
      <div class="card-head">
        <h2>내 사주 ${p.hour ? '8글자' : '6글자'}</h2>
        <span class="hint">${p.hour ? '네 기둥 표' : '세 기둥 · 시간 모름'}</span>
      </div>
      <div class="pillars ${p.hour ? '' : 'three'}">${pillarsHtml(s, { plain: true })}</div>
      <div class="pillar-legend">
        <span class="el-mok">🌳 나무</span>
        <span class="el-hwa">🔥 불</span>
        <span class="el-to">⛰️ 흙</span>
        <span class="el-geum">⚙️ 쇠</span>
        <span class="el-su">💧 물</span>
      </div>
      <div class="chip-row">
        <span class="chip strong">나 · ${esc(dm.keyword)}</span>
        <span class="chip">${esc(s.gender)}</span>
        <span class="chip">${esc(st.label)}</span>
        ${guide.badges.map((b) => `<span class="chip">${esc(b)}</span>`).join('')}
      </div>
      <p class="tiny" style="margin-top:12px">왼쪽부터 태어난 시간(시주)·날(일주)·달(월주)·해(년주) 순서야. '일주' 칸의 윗글자가 바로 '나'고, 칸 아래 작은 글씨는 그 자리에 들어온 기운의 이름이야(예: '든든한 배움' = 배움이 들어오는 자리). 글자 색은 그 글자의 기운을 뜻해.${p.hour ? '' : ' 태어난 시간을 몰라 시주는 빼고 6글자로 봤어.'}</p>
    </div>

    <div class="voice-card stagger" style="margin-top:16px">
      <span class="kicker">선생님 한마디</span>
      <p>${mdLite(guide.voiceLine)}</p>
    </div>

    ${pickCardHtml(picks)}

    <div class="sum-card stagger" style="margin-top:16px">
      <span class="kicker">타고난 성격</span>
      <h1 class="headline" style="margin-top:8px">${esc(dm.keyword)}</h1>
      <div class="trait-text guide">${guideParas(guide.trait)}</div>
      ${guide.traitCaution ? `<div class="guide-caution"><b>주의할 점</b> ${mdLite(guide.traitCaution)}</div>` : ''}
      <div class="kw-tags">${keywordsFor(s).map((t) => `<span class="kw-tag">${esc(t)}</span>`).join('')}</div>
    </div>

    <div class="card" style="margin-top:16px">
      <div class="card-head">
        <h2>내 안의 5가지 기운</h2>
        <span class="hint">막대가 길수록 셈</span>
      </div>
      <div class="ohang">${ohangHtml(s)}</div>
      ${elementSummaryHtml(s)}
      <div class="guide-tip-box">
        <div class="guide-tip-title">${esc(el.fillLabel)} 채우는 실천 팁${el.missing ? ' · 아예 비어 있는 기운' : ''}</div>
        <div class="guide-tip-grid">
          <div class="guide-tip"><b>색 · 소품</b><span>${esc(el.tip.color)}</span></div>
          <div class="guide-tip"><b>장소</b><span>${esc(el.tip.place)}</span></div>
          <div class="guide-tip"><b>습관</b><span>${esc(el.tip.habit)}</span></div>
          <div class="guide-tip"><b>사람</b><span>${esc(el.tip.people)}</span></div>
        </div>
        ${el.useTip ? `<p class="guide-tip-use"><b>가장 센 기운 쓰는 법</b> ${mdLite(el.useTip)}</p>` : ''}
        ${el.excess ? `<p class="guide-tip-excess"><b>넘치는 기운</b> ${mdLite(el.excess)}</p>` : ''}
      </div>
    </div>

    <div class="card free-card" style="margin-top:16px">
      <div class="card-head">
        <h2>성격 — 강점과 주의할 점</h2>
        <span class="hint">타고난 성향</span>
      </div>
      <div class="guide">${guideParas(guide.personality)}</div>
    </div>

    <div class="card free-card" style="margin-top:16px">
      <div class="card-head">
        <h2>일과 돈 스타일</h2>
        <span class="hint">일하는 방식 · 돈 쓰는 법</span>
      </div>
      <div class="guide">${guideParas(guide.workMoney)}</div>
      ${guide.workCaution ? `<div class="guide-caution"><b>주의할 점</b> ${mdLite(guide.workCaution)}</div>` : ''}
    </div>

    <div class="card free-card" style="margin-top:16px">
      <div class="card-head">
        <h2>사람과 관계 스타일</h2>
        <span class="hint">인간관계 · 연애 맛보기</span>
      </div>
      <div class="guide">${guideParas(guide.relationships)}</div>
    </div>

    <div class="flow-card" style="margin-top:16px">
      <div class="card-head" style="margin-bottom:10px">
        <h2>지금 흐르는 운</h2>
        <span class="hint">10년 단위</span>
      </div>
      ${
        guide.flow
          ? `<div class="flow-top">
              <span class="flow-big">${esc(guide.flow.ganji)}</span>
              <span class="flow-age">${guide.flow.before ? '아직 시작 전' : esc(flowAge)}</span>
            </div>
            ${guide.flow.gloss ? `<div class="flow-easy">${esc(guide.flow.ganji)} = ${esc(guide.flow.gloss)} · 10년 단위 흐름</div>` : ''}
            <div class="guide">${guideParas(guide.flow.paragraphs)}</div>
            ${
              guide.flow.band.length
                ? `<div class="flow-sub">
                    <h3>10년 흐름 한눈에 보기</h3>
                    <div class="daeun-scroll">${guide.flow.band
                      .map((x) => `<div class="daeun-item${x.current ? ' current' : ''}">
                        <span class="gz">${esc(x.ganji)}<small class="gz-gloss">${esc(x.gloss || '')}</small></span>
                        <span class="age">${esc(x.age)}</span>
                        <span class="god">${esc(x.god)}</span>
                      </div>`)
                      .join('')}</div>
                  </div>`
                : ''
            }
            <div class="flow-sub">
              <h3>${esc(guide.year2027.heading)} <small>${esc(guide.year2027.gloss || `${guide.year2027.ganji} ${guide.year2027.hanja}`)}</small></h3>
              <div class="guide">${guideParas(guide.year2027.paragraphs)}</div>
            </div>`
          : '<p>흐름을 계산하지 못했어요.</p>'
      }
    </div>

    <div class="today-line" style="margin-top:16px">
      <div class="ganji">오늘의 핵심 한 줄 · ${kstTodayString().replace(/-/g, '.')}</div>
      <p>\u201c${mdLite(teaser.line)}\u201d</p>
      <div class="note">${mdLite(teaser.elementNote)}</div>
      ${guide.today.caution ? `<div class="note caution"><b>오늘 조심할 기운</b> ${mdLite(guide.today.caution)}</div>` : ''}
    </div>

    <div class="card" id="questions" style="margin-top:16px">
      <div class="card-head">
        <h2>더 궁금한 것 하나</h2>
        <span class="hint">한 번 열면 계속</span>
      </div>
      ${rxEntryCard(key)}
      ${
        lockedCount >= BUNDLE.size
          ? bundlePromoCard('chart')
          : `<div class="bundle-done">${lockedCount === 0 ? `${QUESTIONS.length}개 리포트를 모두 열었어요` : `${QUESTIONS.length - lockedCount}개를 열었어요 · 남은 ${lockedCount}개는 단건 ${PRICE.toLocaleString('ko-KR')}원`}</div>`
      }
      ${QUESTION_CATS.map(catBlock).join('')}
    </div>

    ${expertDetailsHtml(s)}

    <div class="btn-row">
      <button class="btn btn-ghost btn-small" data-action="share">공유하기</button>
      <button class="btn btn-ghost btn-small" data-action="reset">처음부터</button>
    </div>

    <p class="footer">위까지가 무료 풀이야. 궁금한 그 한 가지는 500원이야.</p>
    ${legalFooter()}`;
}

/** 사주 처방전 진입 카드 — 8종 정형 질문 그리드 위에 나란히 둔다 */
function rxEntryCard(key) {
  void key;
  return `<button class="rx-entry" data-action="open-rx">
    <span class="rx-entry-emoji" aria-hidden="true">${RX_PRODUCT.emoji}</span>
    <span class="rx-entry-body">
      <b>${esc(RX_PRODUCT.title)} · 내 상황 직접 적기</b>
      <small>“다음 주 면접 어떨까?”처럼 궁금한 상황을 한 줄로 → 처방 쪽지 + 꼬리질문 1회 + 6개월 캘린더(.ics)</small>
    </span>
    <span class="rx-entry-price">${PRICE.toLocaleString('ko-KR')}원</span>
  </button>`;
}

/* ───────── 3개 묶음 (1,200원) ───────── */

/** 고른 질문이 아직 잠겨 있는지 등 묶음 선택 상태를 지금 사주 기준으로 맞춘다 */
function syncPicks() {
  if (!state.saju) return [];
  const key = sajuKeyOf(state.saju);
  const locked = new Set(QUESTIONS.filter((q) => !hasUnlock(key, q.id)).map((q) => q.id));
  state.picks = state.picks.filter((id) => locked.has(id)).slice(0, BUNDLE.size);
  return [...locked];
}

function bundleView() {
  const lockedIds = syncPicks();
  const pickedName = (id) => QUESTION_BY_ID[id] || { title: id, emoji: '🔮' };
  const rows = QUESTIONS.map((q) => {
    const unlocked = !lockedIds.includes(q.id);
    const picked = state.picks.includes(q.id);
    return `<button class="pick-row${picked ? ' picked' : ''}${unlocked ? ' done' : ''}" data-action="pick" data-q="${q.id}" ${unlocked ? 'disabled' : ''} aria-pressed="${picked}">
      <span class="box">${unlocked ? '✓' : picked ? '✓' : ''}</span>
      <span class="emoji">${q.emoji}</span>
      <span class="txt"><b>${q.title}</b><small>${unlocked ? '이미 열렸어요' : q.sub}</small></span>
      <span class="tag">${unlocked ? '열림' : `${PRICE.toLocaleString('ko-KR')}원`}</span>
    </button>`;
  }).join('');

  const n = state.picks.length;
  const full = n === BUNDLE.size;
  const need = BUNDLE.size - n;

  return `
    ${brandBar(true, '뒤로')}
    <div class="report-hero stagger">
      <span class="kicker">🎁 ${BUNDLE.size}개 묶음 · ${BUNDLE.price.toLocaleString('ko-KR')}원</span>
      <h1>원하는 ${BUNDLE.size}가지, 한 번에</h1>
      <p class="one">단건 ${(PRICE * BUNDLE.size).toLocaleString('ko-KR')}원 · 묶음 ${BUNDLE.price.toLocaleString('ko-KR')}원. ${BUNDLE.save.toLocaleString('ko-KR')}원 아껴요.</p>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="card-head">
        <h2>${BUNDLE.size}개를 골라 주세요</h2>
        <span class="hint">${n} / ${BUNDLE.size} 선택</span>
      </div>
      ${lockedIds.length === 0
        ? '<p class="tiny" style="margin-bottom:10px">이 사주는 8개 리포트를 모두 열었어요. 다른 사주를 보려면 차트의 <b>다시 입력</b>을 누르면 돼.</p>'
        : lockedIds.length < BUNDLE.size
          ? `<p class="tiny" style="margin-bottom:10px">아직 안 열린 질문이 ${lockedIds.length}개라 묶음을 쓸 수 없어. 남은 ${lockedIds.length}개는 단건 ${PRICE.toLocaleString('ko-KR')}원으로 열 수 있어.</p>`
          : ''}
      <div class="pick-list">${rows}</div>
    </div>

    <div class="sticky-cta">
      <button class="btn btn-primary" data-action="bundle-pay" ${full ? '' : 'disabled'}>
        ${full
          ? `고른 ${BUNDLE.size}개 · ${BUNDLE.price.toLocaleString('ko-KR')}원으로 열기`
          : need === BUNDLE.size
            ? `${BUNDLE.size}개를 고르면 결제할 수 있어요`
            : `${need}개 더 고르면 ${BUNDLE.price.toLocaleString('ko-KR')}원`}
      </button>
    </div>
    <p class="footer">한 번 열면 이 사주에서는 다시 결제하지 않아도 돼요. 결제는 한 번만 됩니다.</p>
    ${legalFooter()}`;
}

function formatKST(k) {
  return `${k.y}.${pad(k.m)}.${pad(k.d)} ${pad(k.hour)}:${pad(k.minute)}`;
}

/* ───────── 질문 / 결제 ───────── */

function questionView(id) {
  const q = QUESTION_BY_ID[id];
  if (!q) return homeView();
  if (!state.saju) return homeView();
  const saju = state.saju;
  const key = sajuKeyOf(saju);
  const unlocked = hasUnlock(key, id);
  state.lastQuestion = id;

  if (id === 'match' && !state.partner) {
    return matchIntroView(unlocked);
  }

  const report = buildReport(saju, id, {
    today: kstTodayString(),
    partner: state.partner,
    partnerName: state.partner && state.partner.input ? state.partner.input.name : '',
  });

  if (!unlocked) return gateView(q, report, saju);

  const unlock = getUnlock(key, id);
  return paidReportView(q, id, report, saju, unlock);
}

/* ───────── AI 풀이 / 로컬 미리보기 ───────── */

function aiFailKey(saju, id) {
  return aiCacheId(saju, id);
}

/**
 * 결제가 끝난 리포트 화면.
 *  · AI 캐시가 있으면 → 그대로 렌더
 *  · AI 엔드포인트가 없으면 → 로컬 조합 엔진 결과 + "로컬 미리보기 모드" 표시
 *  · 있으면 → 로딩 화면을 먼저 보여주고, 응답이 오면 다시 그린다(실패하면 로컬로 폴백)
 */
function paidReportView(q, id, localReport, saju, unlock) {
  const failKey = aiFailKey(saju, id);
  const cached = getAiCache(saju, id);
  if (cached) {
    return reportView(q, mergeAi(localReport, cached.report), saju, unlock, { source: 'ai', aiModel: cached.model, aiAt: cached.createdAt });
  }
  if (!isAiEnabled()) {
    return reportView(q, localReport, saju, unlock, { source: 'local' });
  }
  if (state.ai.failed[failKey]) {
    return reportView(q, localReport, saju, unlock, { source: 'local', aiError: state.ai.error[failKey] });
  }
  if (!state.ai.pending[failKey]) startAiLoad(q, id, failKey, saju);
  return aiLoadingView(q, localReport, saju);
}

function startAiLoad(q, id, failKey, saju) {
  state.ai.pending[failKey] = true;
  const today = kstTodayString();
  const opts = {
    today,
    partner: state.partner,
    partnerName: state.partner && state.partner.input ? state.partner.input.name : '',
  };
  fetchAiReport(saju, id, opts)
    .then((res) => {
      delete state.ai.pending[failKey];
      if (!res.ok) {
        state.ai.failed[failKey] = true;
        state.ai.error[failKey] = res.error || 'unknown';
        // 일시적 실패면 30초 뒤 저절로 한 번 더 시도한다 (사용자가 버튼을 누를 필요 없이 복구)
        scheduleAiAutoRetry(saju, id, failKey);
        render();
        return;
      }
      delete state.ai.autoRetry[failKey];
      const path = state.route.path;
      if (path === 'chart' || path.startsWith('q/') || path === 'match' || path === 'share') render();
      else if (res.retried) render();
    })
    .catch(() => {
      delete state.ai.pending[failKey];
      state.ai.failed[failKey] = true;
      state.ai.error[failKey] = 'exception';
      scheduleAiAutoRetry(saju, id, failKey);
      render();
    });
}

/** 실패 후 한 번만 저절로 다시 시도한다 (무한 재시도로 크레딧을 태우지 않게) */
function scheduleAiAutoRetry(saju, id, failKey) {
  if (!aiRetryHelpful(state.ai.error[failKey])) return; // 연결이 막힌 곳(미니앱 등)에서는 다시 시도해도 같다
  const done = state.ai.autoRetry[failKey] || 0;
  if (done >= 1) return;
  state.ai.autoRetry[failKey] = done + 1;
  toast('지금 AI가 붐비네요 · 잠시 뒤 다시 시도할게요');
  clearTimeout(state._aiRetryTimer);
  state._aiRetryTimer = setTimeout(() => {
    delete state.ai.failed[failKey];
    delete state.ai.error[failKey];
    if (state.route.path.startsWith('q/') || state.route.path === 'match') render();
  }, 30000);
}

/** AI 글이 오면 그 글을 쓰고, 비어 있는 항목은 로컬 계산값으로 채운다 */
function mergeAi(localReport, aiReport) {
  if (!aiReport) return localReport;
  return {
    ...localReport,
    kicker: aiReport.kicker || localReport.kicker,
    oneLiner: aiReport.oneLiner || localReport.oneLiner,
    keywords: aiReport.keywords && aiReport.keywords.length ? aiReport.keywords : localReport.keywords,
    sections: aiReport.sections && aiReport.sections.length ? aiReport.sections : localReport.sections,
    actions: aiReport.actions && aiReport.actions.length ? aiReport.actions : localReport.actions,
    caution: aiReport.caution || localReport.caution,
    closing: aiReport.closing || localReport.closing,
    aiGenerated: true,
  };
}

function aiLoadingView(q, report, saju) {
  const dm = dayMasterPlain(saju);
  return `
    ${brandBar(true, '뒤로')}
    <div class="sum-card stagger">
      <span class="kicker">${q.emoji} ${esc(q.title)}</span>
      <h1 class="headline">${mdLite(report.oneLiner || q.teaser)}</h1>
      <div class="kw-tags">${reportTags(saju, report).map((t) => `<span class="kw-tag">${esc(t)}</span>`).join('')}</div>
    </div>
    <div class="card" style="margin-top:16px;text-align:center">
      <div class="spinner" style="margin:26px auto;width:26px;height:26px;border-width:3px;border-color:#eadcc0;border-top-color:#b8862f"></div>
      <p class="ai-loading-title">사주를 읽고 있어요…</p>
      <p class="tiny" style="margin-top:10px">
        '${esc(dm.keyword)}' 성격과 지금 흐르는 운, 이번 달 흐름까지 넣어서 읽는 중이에요.<br />
        보통 5~20초 걸려요. 잠시만 기다려 주세요.
      </p>
    </div>
    <p class="footer">계산은 앱이 직접 하고, 글은 AI가 씁니다.</p>`;
}

function gateView(q, report, saju) {
  const dm = dayMasterPlain(saju);
  return `
    ${brandBar(true, '뒤로')}
    <div class="sum-card stagger">
      <span class="kicker">${q.emoji} ${esc(q.title)}</span>
      <h1 class="headline">${mdLite(report.oneLiner || q.teaser)}</h1>
      <div class="kw-tags">${reportTags(saju, report).map((t) => `<span class="kw-tag">${esc(t)}</span>`).join('')}</div>
    </div>

    <div class="card" style="margin-top:16px">
      <div class="card-head">
        <h2>이 리포트에 담기는 것</h2>
        <span class="hint">${esc(dm.keyword)}</span>
      </div>
      <ul style="margin:0;padding-left:20px;font-size:calc(16px * var(--fs));line-height:1.9;color:#334155">
        <li>${esc(q.sub)}</li>
        <li>${esc(q.teaser)}</li>
        <li>바로 해볼 수 있는 행동 3가지</li>
        <li>이번 달과 한 해 흐름, 조심할 시기</li>
      </ul>
      <div class="mode-note" style="font-size:calc(14.5px * var(--fs));margin-top:16px;border-left:3px solid #ddd8fa;padding-left:12px;color:#64748b">${isTestMode() ? '지금은 <b>포트원 테스트 결제</b> 모드예요. 테스트 결제창에서 결제하면 열람돼요(실제 과금 없음).' : `${PAYMENT_CONFIG.provider === 'toss' ? '토스페이먼츠' : '포트원'} 결제창으로 이동합니다.`}</div>
    </div>

    <div class="sticky-cta">
      <button class="btn btn-primary" data-action="pay" data-q="${q.id}">500원으로 열기</button>
    </div>
    <p class="footer">한 번 열면 이 사주에서는 다시 결제하지 않아도 돼요.</p>
    ${legalFooter()}`;
}

/** 리포트 위 키워드 태그 — AI가 준 것이 있으면 그걸, 없으면 앱이 계산한 사주로 */
function reportTags(saju, report) {
  const ai = report && Array.isArray(report.keywords) ? report.keywords.filter(Boolean).slice(0, 3) : [];
  return ai.length >= 2 ? ai : keywordsFor(saju);
}

function reportView(q, report, saju, unlock, ai = {}) {
  const auspiciousBlock = report.meta && report.meta.auspicious ? auspiciousCard(report.meta.auspicious) : '';
  const sections = report.sections
    .map(
      (s) => `<section>
        <h3>${esc(s.heading)}</h3>
        ${s.paragraphs
          .flatMap((p) => splitParagraph(p))
          .map((p) => `<p>${mdLite(p)}</p>`)
          .join('')}
      </section>`,
    )
    .join('');

  const scoreBlock = report.score
    ? `<div class="card" style="margin-top:16px">
        <div class="score-wrap">
          ${scoreRing(report.score)}
          <div class="score-meta">
            <div class="grade">${esc(report.grade)}</div>
            <p>${esc(report.oneLiner)}</p>
          </div>
        </div>
        <div class="delta-list">
          ${(report.meta.comp ? report.meta.comp.points : [])
            .map(
              (p) => `<div class="delta ${p.delta > 0 ? 'up' : 'down'}">
                <span class="mark">${p.delta > 0 ? '+' : ''}${p.delta}</span>
                <span><b style="color:#1e293b">${esc(p.label)}</b> — ${esc(p.note)}</span>
              </div>`,
            )
            .join('')}
        </div>
      </div>`
    : '';

  return `
    ${brandBar(true, '뒤로')}
    <div class="sum-card stagger">
      <span class="kicker">${q.emoji} ${esc(q.title)}</span>
      <h1 class="headline">${mdLite(report.oneLiner)}</h1>
      <div class="kw-tags">${reportTags(saju, report).map((t) => `<span class="kw-tag">${esc(t)}</span>`).join('')}</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px">
        ${unlock ? `<div class="paid-badge" style="margin:0">${unlock.mode === 'test' ? '테스트 결제 · ' : '결제 완료 · '}${new Date(unlock.paidAt).toLocaleDateString('ko-KR')}</div>` : ''}
        ${
          ai.source === 'ai'
            ? `<div class="ai-badge" style="margin:0">✦ AI 풀이${ai.aiAt ? ` · ${new Date(ai.aiAt).toLocaleDateString('ko-KR')} 저장` : ''}</div>`
            : ai.aiError
              ? `<div class="ai-badge local" style="margin:0">${esc(aiErrorText(ai.aiError))}</div>`
              : `<div class="ai-badge local" style="margin:0">지금은 기본 풀이로 보여드려요</div>`
        }
      </div>
    </div>

    ${scoreBlock}

    ${auspiciousBlock}

    <div class="card" style="margin-top:16px">
      <div class="card-head">
        <h2>자세히 읽기</h2>
        <span class="hint">${report.sections.length}개 이야기</span>
      </div>
      <div class="report">
        ${sections}
      </div>
    </div>

    ${
      report.actions && report.actions.length
        ? `<div class="action-list">
            <h4>지금 바로 해볼 3가지</h4>
            <ul>${report.actions.map((a) => `<li>${mdLite(a)}</li>`).join('')}</ul>
          </div>`
        : ''
    }

    ${report.caution ? `<div class="caution-box"><h4>조심할 것</h4>${mdLite(report.caution)}</div>` : ''}
    ${report.closing ? `<div class="closing">${mdLite(report.closing)}</div>` : ''}

    <div class="btn-row">
      <button class="btn btn-violet btn-small" data-action="share-report" data-q="${q.id}">결과 공유</button>
      <button class="btn btn-ghost btn-small" data-action="open-chart">내 사주로</button>
    </div>
    ${
      ai.source === 'ai'
        ? `<div class="btn-row"><button class="btn btn-ghost btn-small" data-action="ai-refresh" data-q="${q.id}">AI 풀이 새로 받기</button></div>`
        : ai.aiError && aiRetryHelpful(ai.aiError) && isAiEnabled()
          ? `<div class="card" style="text-align:center;padding:18px;margin-top:16px">
              <p class="tiny" style="margin:0 0 12px">AI 풀이는 받지 못했지만, 위 글은 앱이 직접 계산한 사주로 쓴 기본 풀이예요.</p>
              <button class="btn btn-violet btn-small" data-action="ai-refresh" data-q="${q.id}">AI 풀이 다시 받기</button>
            </div>`
          : ''
    }
    ${
      q.id === 'match'
        ? `<div class="btn-row">
            <button class="btn btn-ghost btn-small" data-action="copy-invite">초대 링크 복사</button>
            <button class="btn btn-ghost btn-small" data-action="change-partner">상대 바꾸기</button>
          </div>`
        : ''
    }

    ${expertDetailsHtml(saju)}

    <p class="footer">결제 기록은 이 기기에 저장돼요. 다시 열면 바로 보여요.</p>
    ${legalFooter()}`;
}

/* ───────── 사주 처방전 (내 상황 한 줄) ───────── */

function rxFailKey(saju, situation) {
  return rxAiCacheId(saju, situation);
}

/** 입력 화면의 글자 수·가드 문구·버튼 상태를 갱신한다 */
function updateRxInputUi(input) {
  if (!input) return;
  const check = checkSituation(input.value);
  const len = normalizeSituation(input.value).length;
  const count = document.getElementById('rx-count');
  if (count) {
    count.textContent = `${len} / ${RX_PRODUCT.maxLen}자 · ${RX_PRODUCT.recommendedLen}자 안에 쓰면 더 또렷해`;
  }
  const guard = document.getElementById('rx-guard');
  if (guard) {
    guard.textContent = check.blocked ? check.notice : check.ok ? RX_PRIVACY_NOTE : check.kind === 'empty' ? RX_PRIVACY_NOTE : check.notice;
    guard.classList.toggle('warn', !!check.blocked);
  }
  const btn = document.getElementById('rx-submit');
  if (btn) {
    const key = state.saju ? sajuKeyOf(state.saju) : '';
    const unlocked = check.ok && hasUnlock(key, rxUnlockId(check.text));
    btn.disabled = !check.ok;
    btn.textContent = unlocked ? '열려 있는 처방 쪽지 보기' : '500원으로 처방 받기';
  }
}

function rxView() {
  const key = sajuKeyOf(state.saju);
  const text = normalizeSituation(state.rxText || '');
  const check = checkSituation(text);
  const unlocked = check.ok && hasUnlock(key, rxUnlockId(check.text));
  const guardText = check.blocked ? check.notice : check.kind === 'empty' || check.ok ? RX_PRIVACY_NOTE : check.notice;
  return `
    ${brandBar(true, '뒤로')}
    <div class="report-hero rx-hero stagger">
      <span class="kicker">${RX_PRODUCT.emoji} ${esc(RX_PRODUCT.title)} · ${PRICE.toLocaleString('ko-KR')}원</span>
      <h1>궁금한 상황, 한 줄로 적어 봐</h1>
      <p class="one">동네 철학관이 6개월 월운과 일진을 훑어서 <b>언제 무엇을 해보고 언제 미룰지</b> 처방 쪽지로 써 줘. 꼬리질문 1회, 6개월 캘린더(.ics)까지.</p>
    </div>

    <div class="card rx-input-card stagger">
      <div class="card-head">
        <h2>내 상황 한 줄</h2>
        <span class="hint">최대 ${RX_PRODUCT.maxLen}자</span>
      </div>
      <label class="sr-only" for="rx-input">내 상황 한 줄</label>
      <textarea id="rx-input" class="rx-textarea" rows="3" maxlength="${RX_PRODUCT.maxLen}" placeholder="예: 다음 주 이직 면접, 밀고 나갈까 미룰까?">${esc(text)}</textarea>
      <div class="rx-count-row"><span id="rx-count" class="tiny">${text.length} / ${RX_PRODUCT.maxLen}자 · ${RX_PRODUCT.recommendedLen}자 안에 쓰면 더 또렷해</span></div>
      <div class="rx-examples" role="group" aria-label="예시 상황">
        ${RX_PRODUCT.examples.map((ex) => `<button type="button" class="rx-chip" data-action="rx-example" data-text="${esc(ex)}">${esc(ex)}</button>`).join('')}
      </div>
      <p id="rx-guard" class="rx-guard${check.blocked ? ' warn' : ''}" aria-live="polite">${esc(guardText)}</p>
      ${unlocked ? '<p class="rx-unlocked-note">이 상황은 이미 결제해서 열려 있어. 다시 결제하지 않아도 돼.</p>' : ''}
    </div>

    <div class="card rx-include-card">
      <div class="card-head">
        <h2>${PRICE.toLocaleString('ko-KR')}원에 담기는 것</h2>
        <span class="hint">한 번 열면 계속</span>
      </div>
      <ul class="rx-include-list">
        <li><b>처방 쪽지</b> — 상황 핵심 진단 → 기회 달·조심할 달 → 오늘 바로 할 한 줄 행동</li>
        <li><b>꼬리질문 1회</b> — “왜 이렇게 나왔어?” / “그럼 언제가 제일 나아?” / 한 줄 직접 질문</li>
        <li><b>6개월 타이밍 레이더</b> — 기회 달·주의 달 핵심 날 4건</li>
        <li><b>내 캘린더에 심기 (.ics)</b> — 구글·애플 캘린더에 바로 추가</li>
      </ul>
      <div class="mode-note" style="font-size:calc(14.5px * var(--fs));margin-top:16px;border-left:3px solid #ddd8fa;padding-left:12px;color:#64748b">${isTestMode() ? '지금은 <b>포트원 테스트 결제</b> 모드예요. 테스트 결제창에서 결제하면 열람돼요(실제 과금 없음).' : `${PAYMENT_CONFIG.provider === 'toss' ? '토스페이먼츠' : '포트원'} 결제창으로 이동합니다.`}</div>
    </div>

    <div class="sticky-cta">
      <button id="rx-submit" class="btn btn-primary" data-action="rx-pay" ${check.ok ? '' : 'disabled'}>
        ${unlocked ? '열려 있는 처방 쪽지 보기' : '500원으로 처방 받기'}
      </button>
    </div>
    <p class="footer">같은 사주·같은 상황이면 다시 결제하지 않아도 돼요. 상황이 다르면 새로 500원이에요.</p>
    ${legalFooter()}`;
}

function rxLoadingView(saju, situation, local) {
  return `
    ${brandBar(true, '뒤로')}
    <div class="sum-card stagger">
      <span class="kicker">${RX_PRODUCT.emoji} ${esc(RX_PRODUCT.title)}</span>
      <p class="rx-situation">“${esc(situation)}”</p>
      <h1 class="headline">${mdLite(local.oneLiner)}</h1>
    </div>
    <div class="card" style="margin-top:16px;text-align:center">
      <div class="spinner" style="margin:26px auto;width:26px;height:26px;border-width:3px;border-color:#eadcc0;border-top-color:#b8862f"></div>
      <p class="ai-loading-title">상황 한 줄을 6개월 월운에 대고 처방 쪽지를 쓰고 있어요…</p>
      <p class="tiny" style="margin-top:10px">보통 5~20초 걸려요. 잠시만 기다려 주세요.</p>
    </div>
    <p class="footer">계산은 앱이 직접 하고, 글은 AI가 씁니다.</p>`;
  void saju;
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
      <h2>6개월 타이밍 레이더</h2>
      <span class="hint">기회 달 · 주의 달</span>
    </div>
    <div class="rx-months" role="list" aria-label="앞으로 6개월 월운 점수">
      ${months
        .map(
          (m) => `<div class="rx-month${m.good ? ' good' : m.caution ? ' caution' : ''}${m.label === '이번 달' ? ' now' : ''}" role="listitem" aria-label="${esc(`${m.year}년 ${m.month}월 ${m.ganji}월${m.good ? ' 기회 달' : m.caution ? ' 주의 달' : ''}`)}">
        <span class="rx-bar-wrap"><span class="rx-bar" style="height:${pctOf(m.score)}%"></span></span>
        <b>${m.month}월</b>
        <small>${esc(m.ganji)}</small>
        <em>${m.good ? '기회' : m.caution ? '주의' : ''}</em>
      </div>`,
        )
        .join('')}
    </div>
    <div class="rx-events">
      ${events
        .map(
          (e) => `<div class="rx-event ${e.kind}">
        <span class="rx-date"><b>${e.month}월 ${e.day}일(${esc(e.weekday)})</b><small>${esc(e.ganji)}일 · ${e.kind === 'good' ? '기회' : '주의'}</small></span>
        <span class="rx-desc">${esc(e.summary)}</span>
      </div>`,
        )
        .join('')}
    </div>
    <button class="btn btn-primary btn-small rx-ics-btn" data-action="download-ics">📅 내 캘린더에 심기 (.ics)</button>
    <p class="rx-ics-note">버튼을 누르면 <b>${events.length}개</b> 일정이 담긴 캘린더 파일(.ics)이 바로 받아져. 열어서 '추가'하면 구글·애플 캘린더에 박혀.</p>
  </div>`;
}

function rxFollowCard(saju, situation) {
  const fu = getFollowUp(saju, situation);
  if (fu.used) {
    const e = fu.entry;
    return `<div class="card rx-follow used" style="margin-top:16px">
      <div class="card-head">
        <h2>꼬리 질문</h2>
        <span class="hint">1회 사용 완료</span>
      </div>
      <div class="rx-fu-q"><b>Q.</b> ${esc(e.question)}</div>
      <div class="rx-fu-a"><b>A.</b> ${mdLite(e.answer)}</div>
      <p class="tiny" style="margin-top:8px">꼬리 질문은 처방전마다 1회까지야. 다른 상황이 궁금하면 새 상황으로 물어봐.</p>
    </div>`;
  }
  const pending = !!state.rx.followPending;
  const err = state.rx.followError;
  return `<div class="card rx-follow" style="margin-top:16px">
    <div class="card-head">
      <h2>꼬리 질문 1회</h2>
      <span class="hint">결제에 포함</span>
    </div>
    <p class="tiny" style="margin-bottom:10px">처방 쪽지가 짧아서 아쉬우면 한 가지만 더 물어봐. <b>1회</b>까지야.</p>
    ${
      pending
        ? `<div class="rx-fu-loading"><span class="spinner"></span> 답을 쓰고 있어요…</div>`
        : `<div class="rx-fu-btns">
        ${RX_PRODUCT.followUps.map((f) => `<button class="btn btn-ghost btn-small" data-action="rx-follow" data-kind="${f.id}" data-q="${esc(f.text)}" ${err ? 'disabled' : ''}>${esc(f.text)}</button>`).join('')}
      </div>
      <div class="rx-fu-custom">
        <label class="sr-only" for="rx-follow-input">꼬리 질문 직접 쓰기</label>
        <input id="rx-follow-input" type="text" maxlength="${RX_PRODUCT.followMaxLen}" placeholder="직접 한 줄로 더 묻기 (예: 면접을 미룰까?)" ${err ? 'disabled' : ''} />
        <button class="btn btn-violet btn-small" data-action="rx-follow-custom" ${err ? 'disabled' : ''}>묻기</button>
      </div>
      ${err ? `<p class="rx-guard warn">${esc(aiErrorText(err))} — 한 번 더 눌러 다시 시도해 봐.</p>` : ''}`
    }
  </div>`;
}

function renderRxResult(saju, situation, check, report, timeline, unlock, ai, today) {
  const sections = report.sections
    .map(
      (s) => `<section>
        <h3>${esc(s.heading)}</h3>
        ${s.paragraphs
          .flatMap((p) => splitParagraph(p))
          .map((p) => `<p>${mdLite(p)}</p>`)
          .join('')}
      </section>`,
    )
    .join('');
  const tags = reportTags(saju, report);
  const good = timeline.events.find((e) => e.kind === 'good');
  const caution = timeline.events.find((e) => e.kind === 'caution');
  void check;
  void today;
  return `
    ${brandBar(true, '뒤로')}
    <div class="sum-card stagger rx-sum">
      <span class="kicker">${RX_PRODUCT.emoji} ${esc(RX_PRODUCT.title)} · 처방 쪽지</span>
      <p class="rx-situation">“${esc(situation)}”</p>
      <h1 class="headline">${mdLite(report.oneLiner)}</h1>
      <div class="kw-tags">${tags.map((t) => `<span class="kw-tag">${esc(t)}</span>`).join('')}</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px">
        ${unlock ? `<div class="paid-badge" style="margin:0">${unlock.mode === 'test' ? '테스트 결제 · ' : '결제 완료 · '}${new Date(unlock.paidAt || Date.now()).toLocaleDateString('ko-KR')}</div>` : ''}
        ${
          ai.source === 'ai'
            ? `<div class="ai-badge" style="margin:0">✦ AI 처방${ai.aiAt ? ` · ${new Date(ai.aiAt).toLocaleDateString('ko-KR')} 저장` : ''}</div>`
            : ai.aiError
              ? `<div class="ai-badge local" style="margin:0">${esc(aiErrorText(ai.aiError))}</div>`
              : `<div class="ai-badge local" style="margin:0">지금은 기본 처방으로 보여드려요</div>`
        }
      </div>
    </div>

    <div class="card rx-note-card" style="margin-top:16px">
      <div class="card-head">
        <h2>처방 쪽지</h2>
        <span class="hint">${report.sections.length}개 이야기</span>
      </div>
      <div class="report">${sections}</div>
    </div>

    ${
      report.actions && report.actions.length
        ? `<div class="action-list">
            <h4>오늘 바로 할 ${report.actions.length}가지</h4>
            <ul>${report.actions.map((a, i) => `<li${i === 0 ? ' class="rx-first-action"' : ''}>${mdLite(a)}</li>`).join('')}</ul>
          </div>`
        : ''
    }
    ${report.caution ? `<div class="caution-box"><h4>조심할 것</h4>${mdLite(report.caution)}</div>` : ''}
    ${report.closing ? `<div class="closing">${mdLite(report.closing)}</div>` : ''}

    ${rxRadarHtml(timeline)}
    ${rxFollowCard(saju, situation)}

    <div class="btn-row">
      <button class="btn btn-violet btn-small" data-action="share-rx">처방 쪽지 공유</button>
      <button class="btn btn-ghost btn-small" data-action="rx-edit">상황 바꾸기</button>
      <button class="btn btn-ghost btn-small" data-action="open-chart">내 사주로</button>
    </div>
    ${
      ai.source === 'ai'
        ? `<div class="btn-row"><button class="btn btn-ghost btn-small" data-action="rx-refresh">AI 처방 새로 받기</button></div>`
        : ai.aiError && aiRetryHelpful(ai.aiError) && isAiEnabled()
          ? `<div class="card" style="text-align:center;padding:18px;margin-top:16px">
              <p class="tiny" style="margin:0 0 12px">AI 처방을 받지 못했지만, 위 글은 앱이 직접 계산한 사주로 쓴 기본 처방이에요.</p>
              <button class="btn btn-violet btn-small" data-action="rx-refresh">AI 처방 다시 받기</button>
            </div>`
          : ''
    }
    <p class="footer">${good ? `기회 달 ${good.month}월 · ` : ''}${caution ? `주의 달 ${caution.month}월 · ` : ''}재미·참고용이지 의료·법률·투자 판단 근거가 아니에요.</p>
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
  const today = kstTodayString();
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
    return rxLoadingView(saju, situation, local);
  }
  return renderRxResult(saju, situation, check, report, timeline, unlock, ai, today);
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
  const today = kstTodayString();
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

/** .ics 파일을 바로 내려받게 한다 (블롭 URL + a[download]) */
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
      /* 무시 */
    }
  }, 1500);
}

/** 처방전 결제 시트 — 상황 한 줄을 다시 보여 주고 500원을 확인한다 */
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
  track('pay_open', { product: 'situation', amount: PAYMENT_CONFIG.price });
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-modal="backdrop">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="사주 처방전 결제">
        <h3>${RX_PRODUCT.emoji} ${esc(RX_PRODUCT.title)}</h3>
        <p class="sub">한 번 열면 이 사주·이 상황에서는 계속 볼 수 있어요.</p>
        <p class="rx-sheet-quote">“${esc(check.text)}”</p>
        <div class="amount">
          <span>결제 금액 <em style="font-style:normal;color:#8f88a3;font-size:calc(12px * var(--fs))">처방 쪽지 + 꼬리질문 1회 + .ics 캘린더</em></span>
          <b>${PAYMENT_CONFIG.price.toLocaleString('ko-KR')}원</b>
        </div>
        ${buyerFieldsHTML()}
        <p class="mode-note">${isTestMode() ? '지금은 포트원 테스트 결제예요. 테스트 결제창이 열리고 실제 과금은 없어요.' : `${PAYMENT_CONFIG.provider === 'toss' ? '토스페이먼츠' : '포트원'} 결제창으로 이동합니다.`}</p>
        <div class="btn-row">
          <button class="btn btn-ghost" data-modal-close>취소</button>
          <button class="btn btn-primary" data-modal-pay="rx">${isTestMode() ? '500원 테스트 결제하고 열기' : '500원 결제하기'}</button>
        </div>
      </div>
    </div>`;
  modalRoot.querySelector('[data-modal-close]').addEventListener('click', closeModal);
  modalRoot.querySelector('[data-modal="backdrop"]').addEventListener('click', (e) => {
    if (e.target.dataset.modal === 'backdrop') closeModal();
  });
  const payBtn = modalRoot.querySelector('[data-modal-pay]');
  payBtn.addEventListener('click', async () => {
    const buyer = readBuyer();
    if (!buyer.ok) {
      toast(buyer.error);
      focusBuyerField(buyer.field);
      return;
    }
    payBtn.disabled = true;
    payBtn.innerHTML = `<span class="spinner"></span>결제 중…`;
    track('pay_start', { product: 'situation', amount: PAYMENT_CONFIG.price });
    const res = await requestPayment({
      productId: pid,
      productName: `궁금하면 500원 · ${RX_PRODUCT.title}`,
      sajuKey: key,
      customer: buyer.customer,
    });
    if (!res.ok) {
      payBtn.disabled = false;
      payBtn.textContent = '다시 시도';
      toast(res.error || '결제를 완료하지 못했어요');
      return;
    }
    const rec = getUnlock(key, pid) || {};
    saveUnlock(key, pid, { ...rec, situation: check.text });
    closeModal();
    track('pay_complete', { product: 'situation', amount: res.amount || PAYMENT_CONFIG.price, mode: res.mode || 'test' });
    state.rxText = check.text;
    saveJSON(RX_TEXT_STORAGE_KEY, check.text);
    toast(res.mode === 'test' ? '테스트 결제 완료 — 처방 쪽지를 열었어요' : '결제 완료 — 처방 쪽지를 열었어요');
    go('rx/result');
    render();
  });
}

/** 택일 리포트 위에 붙는 "실제 날짜" 카드 — 앱이 만세력으로 계산한 값만 보여준다 */
function auspiciousCard(plan) {
  if (!plan || !plan.days || !plan.days.length) return '';
  const rows = plan.days
    .map(
      (d) => `<div class="day-row">
        <span class="rank">${d.rank}</span>
        <span class="date"><b>${esc(d.label)}</b><small>${esc(d.ganji)}일${ganjiPair(d.ganji) ? ` · ${esc(ganjiPair(d.ganji))}` : ''}</small></span>
        <span class="use">${esc(d.goodFor)}</span>
      </div>`,
    )
    .join('');
  const avoid = (plan.avoid || []).map((d) => `${d.label}`).join(' · ');
  return `<div class="card day-card">
    <div class="card-head">
      <h2>좋은 날 ${plan.days.length}일</h2>
      <span class="hint">${esc(plan.from)} ~ ${esc(plan.to)} · 실제 달력으로 고름</span>
    </div>
    <div class="day-list">${rows}</div>
    ${avoid ? `<div class="day-avoid"><b>피할 날</b> ${esc(avoid)}</div>` : ''}
  </div>`;
}

function scoreRing(score) {  const r = 44;
  const c = 2 * Math.PI * r;
  const dash = (score / 100) * c;
  return `<div class="score-ring">
    <svg width="104" height="104" viewBox="0 0 104 104">
      <circle cx="52" cy="52" r="${r}" fill="none" stroke="rgba(255,255,255,.09)" stroke-width="9" />
      <circle cx="52" cy="52" r="${r}" fill="none" stroke="url(#g)" stroke-width="9" stroke-linecap="round"
        stroke-dasharray="${dash} ${c}" />
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f4c76a" /><stop offset="100%" stop-color="#9a8cf5" />
        </linearGradient>
      </defs>
    </svg>
    <div class="val">${score}<small>점</small></div>
  </div>`;
}

/* ───────── 궁합 ───────── */

function matchIntroView(unlocked) {
  const inviteLink = state.saju ? buildInviteLink() : '';
  return `
    ${brandBar(true, '뒤로')}
    <div class="report-hero stagger">
      <span class="kicker">🤝 친구·연인 궁합</span>
      <h1>두 사람 사이, 온도부터</h1>
      <p class="one">상대 생일을 넣거나, 아래 링크를 보내면 상대가 자기 정보를 넣고 결과를 볼 수 있어.</p>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="card-head">
        <h2>상대 정보 넣기</h2>
        <span class="hint">생일만 알아도 돼요</span>
      </div>
      ${formHtml('partner', state.partner ? state.partner.input : { hour: 12, minute: 0 })}
    </div>

    <div class="sticky-cta">
      <button class="btn btn-primary" data-action="match-compute">궁합 보기</button>
    </div>

    <div class="card" style="margin-top:18px">
      <div class="card-head">
        <h2>링크로 보내기</h2>
        <span class="hint">상대가 자기 정보를 넣어요</span>
      </div>
      <p class="tiny">아래 링크를 보내면 상대가 열어서 자기 생일을 넣고 두 사람 궁합을 볼 수 있어. 링크에는 네 생년월일·성별만 담기고 이름은 담기지 않아.</p>
      <div class="btn-row">
        <button class="btn btn-ghost btn-small" data-action="copy-invite">링크 복사</button>
        <button class="btn btn-ghost btn-small" data-action="share-invite">카톡으로 보내기</button>
      </div>
      <p class="tiny" style="margin-top:10px;word-break:break-all;color:#7d778d">${esc(inviteLink)}</p>
    </div>
    <p class="footer">궁합 결과는 500원. 상대가 보낸 링크로 들어와도 같아요.</p>
    ${legalFooter()}`;
}

function buildInviteLink() {
  const i = state.input || {};
  const payload = {
    // 이름은 담지 않는다 — 링크는 생년월일시·성별만으로 궁합을 계산한다
    y: i.year,
    m: i.month,
    d: i.day,
    h: i.unknownTime ? undefined : i.hour,
    u: !!i.unknownTime,
    g: i.gender,
    c: i.calendar === 'lunar' ? 'lunar' : 'solar',
    lp: !!i.isLeapMonth,
  };
  // 초대 링크: 지금 화면의 해시(#/q/match 같은)는 떼고, ?ref=share 만 붙인 주소 뒤에 #/match?inv=…
  const base = buildShareUrl(location.href.split('#')[0], 'share');
  return `${base}#/match?inv=${b64urlEncode(payload)}`;
}

function matchView() {
  if (!state.saju) return homeView();
  const id = 'match';
  const key = sajuKeyOf(state.saju);
  const unlocked = hasUnlock(key, id);
  if (!state.partner) return matchIntroView(unlocked);

  const q = QUESTION_BY_ID[id];
  const report = buildReport(state.saju, id, {
    today: kstTodayString(),
    partner: state.partner,
    partnerName: state.partner.input && state.partner.input.name,
  });
  if (!unlocked) return gateView(q, report, state.saju);

  const unlock = getUnlock(key, id);
  return paidReportView(q, id, report, state.saju, unlock);
}

/* ───────── 공유 ───────── */

function shareView() {
  const s = state.saju;
  const qid = state.lastQuestion || 'health';
  const text = shareText(s, qid, null);
  return `
    ${brandBar(true, '뒤로')}
    <div class="report-hero">
      <span class="kicker">공유 카드</span>
      <h1>${esc(s.input.name || '나')}의 사주, 한 장으로</h1>
      <p class="one">카톡·인스타에 올리기 좋게 이미지로 저장할 수 있어.</p>
    </div>
    <div class="card" style="margin-top:14px;padding:14px">
      <img id="share-preview" alt="공유 카드 미리보기" style="width:100%;border-radius:14px;display:block" />
    </div>
    <div class="btn-row">
      <button class="btn btn-primary btn-small" data-action="download-card">이미지 저장</button>
      <button class="btn btn-ghost btn-small" data-action="share-native">공유하기</button>
    </div>
    <div class="card" style="margin-top:14px">
      <div class="card-head"><h2>텍스트로 복사</h2></div>
      <pre style="white-space:pre-wrap;font:inherit;font-size:calc(13px * var(--fs));color:#b9b3c6;margin:0">${esc(text)}</pre>
      <div class="btn-row"><button class="btn btn-ghost btn-small" data-action="copy-text">문구 복사</button></div>
    </div>
    ${legalFooter()}`;
}

/* ───────── 오늘의 PICK 공유 화면 ───────── */

function pickView() {
  const s = state.saju;
  const p = todayPicks(s);
  if (!p) return homeView();
  return `
    ${brandBar(true, '뒤로')}
    <div class="report-hero">
      <span class="kicker">오늘의 사주 PICK 카드</span>
      <h1>오늘의 PICK, 한 장으로</h1>
      <p class="one">카톡·인스타에 올리기 좋게 이미지로 저장하거나 바로 공유해.</p>
    </div>
    <div class="card" style="margin-top:14px;padding:14px">
      <img id="pick-preview" alt="오늘의 사주 PICK 카드 미리보기" style="width:100%;border-radius:14px;display:block" />
    </div>
    <div class="btn-row">
      <button class="btn btn-primary btn-small" data-action="download-pick">이미지 저장</button>
      <button class="btn btn-ghost btn-small" data-action="share-pick">공유하기</button>
    </div>
    <div class="card" style="margin-top:14px">
      <div class="card-head"><h2>텍스트로 복사</h2></div>
      <pre class="pick-share-pre">${esc(pickShareText(p))}</pre>
      <div class="btn-row"><button class="btn btn-ghost btn-small" data-action="copy-pick-text">문구 복사</button></div>
    </div>
    ${legalFooter()}`;
}

/* ───────── 이벤트 바인딩 ───────── */

function bind() {
  // 폼 변경
  document.querySelectorAll('[data-form] [data-field]').forEach((f) => {
    f.addEventListener('change', () => {
      const root = f.closest('[data-form]');
      const prefix = root.dataset.form;
      if (f.dataset.field === 'year' || f.dataset.field === 'month') refreshDayOptions(prefix);
    });
  });

  document.querySelectorAll('[data-gender]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const group = btn.closest('[data-segment="gender"]');
      group.querySelectorAll('[data-gender]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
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

  // 대운 띠에서 지금 대운이 가운데 오게 맞춘다
  const strip = document.querySelector('.daeun-scroll');
  const curItem = strip && strip.querySelector('.daeun-item.current');
  if (strip && curItem) {
    const r = curItem.getBoundingClientRect();
    const sr = strip.getBoundingClientRect();
    strip.scrollLeft += r.left - sr.left - (sr.width - r.width) / 2;
  }
}

function handleAction(action, btn, event) {
  switch (action) {
    case 'compute': {
      const input = readForm('me');
      const s = computeSaju(input);
      if (!s.ok) return toast(s.error);
      state.input = input;
      state.saju = s;
      saveJSON(LAST_INPUT_KEY, input);
      track('chart_view', {
        gender: input.gender,
        calendar: input.calendar,
        unknown_time: !!input.unknownTime,
      });
      if (state.invite && !state.partner) {
        state.pendingBundle = false;
        const partnerInput = inviteToInput(state.invite);
        state.partner = inputToSaju(partnerInput);
        saveJSON(PARTNER_KEY, partnerInput);
        go('q/match');
      } else if (state.pendingBundle) {
        // 첫 화면의 '3문제 1,200원' 카드를 누르고 들어온 경우 — 바로 묶음 고르기로
        state.pendingBundle = false;
        state.picks = [];
        go('bundle');
      } else {
        go('chart');
      }
      break;
    }
    case 'toggle-large-font': {
      applyLargeFont(!isLargeFont());
      break;
    }
    case 'match-compute': {
      const input = readForm('partner');
      const s = computeSaju(input);
      if (!s.ok) return toast(s.error);
      state.partner = s;
      saveJSON(PARTNER_KEY, input);
      go('q/match');
      break;
    }
    case 'toggle-unknown': {
      const root = btn.closest('[data-form]');
      const next = root.dataset.unknown !== '1';
      root.dataset.unknown = next ? '1' : '0';
      btn.setAttribute('aria-pressed', String(next));
      btn.querySelector('.switch').setAttribute('aria-checked', String(next));
      const hourSel = root.querySelector('[data-field="hour"]');
      const minSel = root.querySelector('[data-field="minute"]');
      hourSel.disabled = next;
      minSel.disabled = next;
      // 화면도 '모름' 상태로 맞춘다 — 12시로 보이는데 모름으로 계산되면 오해를 준다
      if (next) {
        hourSel.value = 'unknown';
        minSel.value = '0';
      } else if (hourSel.value === 'unknown') {
        hourSel.value = '12';
        minSel.value = '0';
      }
      break;
    }
    case 'toggle-leap': {
      const root = btn.closest('[data-form]');
      if (!root || btn.disabled) break;
      const next = root.dataset.leap !== '1';
      root.dataset.leap = next ? '1' : '0';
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
    case 'open-question': {
      const qid = btn.dataset.q;
      const unlocked = state.saju ? hasUnlock(sajuKeyOf(state.saju), qid) : false;
      track('question_click', { question: qid, unlocked });
      go(`q/${qid}`);
      break;
    }
    case 'open-bundle': {
      const hasSaju = !!state.saju;
      track('bundle_click', { source: btn.dataset.source || 'chart', has_saju: hasSaju });
      state.picks = [];
      if (hasSaju) {
        state.pendingBundle = false;
        go('bundle');
      } else {
        // 아직 사주가 없으면 내 정보를 넣은 뒤 바로 묶음 고르기로 이어지게 한다
        state.pendingBundle = true;
        toast(`내 정보를 넣고 아래 버튼을 누르면 ${BUNDLE.size}문제를 바로 고를 수 있어요`);
        const form = appEl.querySelector('[data-form="me"]');
        if (form && form.scrollIntoView) form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      break;
    }
    case 'pick': {
      const id = btn.dataset.q;
      if (!id) break;
      if (state.picks.includes(id)) state.picks = state.picks.filter((x) => x !== id);
      else if (state.picks.length < BUNDLE.size) state.picks = [...state.picks, id];
      else {
        toast(`${BUNDLE.size}개까지 고를 수 있어요 · 하나를 빼고 고르세요`);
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
      // 차트의 '다시 입력' — 리포트에서 들어왔더라도 리포트로 되돌아가지 않고 입력 화면으로 간다
      state.pendingBundle = false;
      go('');
      break;
    case 'open-chart':
      go('chart');
      break;
    case 'reset': {
      // 미니앱 화면에서는 브라우저 확인창이 뜨지 않으므로 두 번 눌러 확인하는 방식으로 처리한다
      if (!state.resetArmed) {
        state.resetArmed = true;
        btn.textContent = '한 번 더 누르면 지워요';
        btn.dataset.armed = '1';
        clearTimeout(state._resetTimer);
        state._resetTimer = setTimeout(() => {
          state.resetArmed = false;
          if (state.route.path === 'chart') render();
        }, 4000);
        return;
      }
      state.resetArmed = false;
      state.saju = null;
      state.partner = null;
      state.input = null;
      state.pendingBundle = false;
      state.rxText = '';
      state.rx.followPending = false;
      state.rx.followError = null;
      saveJSON(RX_TEXT_STORAGE_KEY, '');
      saveJSON(LAST_INPUT_KEY, null);
      saveJSON(PARTNER_KEY, null);
      go('');
      break;
    }
    case 'share':
      track('share_click', { type: 'open' });
      go('share');
      break;
    case 'share-report': {
      state.lastQuestion = btn.dataset.q;
      track('share_click', { type: 'report', question: btn.dataset.q });
      const q = QUESTION_BY_ID[btn.dataset.q];
      const report = buildReport(state.saju, btn.dataset.q, {
        today: kstTodayString(),
        partner: state.partner,
        partnerName: state.partner && state.partner.input && state.partner.input.name,
      });
      shareNative(`${q.title} · ${report.oneLiner}`, shareText(state.saju, btn.dataset.q, report));
      break;
    }
    case 'ai-refresh': {
      const id = btn.dataset.q || 'health';
      clearAiEntry(state.saju, id);
      const fk = aiFailKey(state.saju, id);
      delete state.ai.failed[fk];
      delete state.ai.error[fk];
      render();
      break;
    }
    case 'change-partner':
      state.partner = null;
      saveJSON(PARTNER_KEY, null);
      go('match');
      break;
    case 'legal':
      openLegal(btn.dataset.doc);
      break;
    case 'copy-invite':
      track('share_click', { type: 'invite_copy' });
      copyText(buildInviteLink(), '궁합 링크를 복사했어요');
      break;
    case 'share-invite':
      track('share_click', { type: 'invite_native' });
      shareNative('내 사주 궁합 보러 오기', `궁금하면 500원 — ${buildInviteLink()}`);
      break;
    case 'copy-text':
      track('share_click', { type: 'text', question: state.lastQuestion || 'health' });
      copyText(shareText(state.saju, state.lastQuestion || 'health', null), '문구를 복사했어요');
      break;
    case 'download-card': {
      track('share_click', { type: 'download', question: state.lastQuestion || 'health' });
      const canvas = document.getElementById('share-canvas-hidden');
      if (!canvas) return;
      const a = document.createElement('a');
      a.download = 'saju500-card.png';
      a.href = canvas.toDataURL('image/png');
      a.click();
      toast('이미지를 저장했어요');
      break;
    }
    case 'share-native': {
      track('share_click', { type: 'card', question: state.lastQuestion || 'health' });
      const canvas = document.getElementById('share-canvas-hidden');
      if (canvas && canvas.toBlob && navigator.canShare) {
        canvas.toBlob(async (blob) => {
          const file = new File([blob], 'saju500-card.png', { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            try {
              await navigator.share({ files: [file], text: shareText(state.saju, state.lastQuestion || 'health', null) });
              return;
            } catch {
              /* 사용자가 취소 */
            }
          }
          shareNative('궁금하면 500원', shareText(state.saju, state.lastQuestion || 'health', null));
        });
      } else {
        shareNative('궁금하면 500원', shareText(state.saju, state.lastQuestion || 'health', null));
      }
      break;
    }
    case 'open-pick':
      track('share_click', { type: 'pick_open' });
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
      const today = kstTodayString();
      const timeline = situationTimeline(saju, today);
      const cached = getRxCache(saju, situation, today);
      const report = cached ? mergeAi(localPrescription(saju, situation, today), cached.report) : localPrescription(saju, situation, today);
      const ics = buildIcs(timeline, {
        lang: 'ko',
        today,
        url: buildShareUrl(location.href, 'share'),
        note: report.oneLiner || '',
        name: (saju.input && saju.input.name) || '',
      });
      downloadTextFile(`saju500-timing-${today}.ics`, ics, 'text/calendar;charset=utf-8');
      track('share_click', { type: 'ics' });
      toast('캘린더 파일(.ics)을 만들었어요 — 열면 캘린더에 추가돼요');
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
      if (!check.ok) return toast(check.kind === 'empty' || check.kind === 'short' ? '궁금한 걸 한 줄로 적어 줘.' : check.notice);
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
      const today = kstTodayString();
      const cached = getRxCache(state.saju, situation, today);
      const report = cached ? mergeAi(localPrescription(state.saju, situation, today), cached.report) : localPrescription(state.saju, situation, today);
      track('share_click', { type: 'rx', question: 'situation' });
      shareNative('사주 처방전', rxShareText(state.saju, situation, report));
      break;
    }
    case 'scroll-questions': {
      const target = document.getElementById('questions');
      if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      track('pick_click', { target: 'questions' });
      break;
    }
    case 'download-pick': {
      track('share_click', { type: 'pick_download' });
      const canvas = document.getElementById('pick-canvas');
      if (!canvas) return;
      const p = todayPicks(state.saju);
      const a = document.createElement('a');
      a.download = `saju500-today-pick-${p ? p.date : 'today'}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
      toast('오늘의 PICK 이미지를 저장했어요');
      break;
    }
    case 'share-pick': {
      track('share_click', { type: 'pick_card' });
      const canvas = document.getElementById('pick-canvas');
      const p = todayPicks(state.saju);
      const text = pickShareText(p);
      if (canvas && canvas.toBlob && navigator.canShare) {
        canvas.toBlob(async (blob) => {
          const file = new File([blob], `saju500-today-pick-${p ? p.date : 'today'}.png`, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            try {
              await navigator.share({ files: [file], text, url: buildShareUrl(location.href, 'share') });
              return;
            } catch {
              /* 사용자가 취소 */
            }
          }
          shareNative('오늘의 사주 PICK', text);
        });
      } else {
        shareNative('오늘의 사주 PICK', text);
      }
      break;
    }
    case 'copy-pick-text':
      track('share_click', { type: 'pick_text' });
      copyText(pickShareText(todayPicks(state.saju)), '문구를 복사했어요');
      break;
    default:
      break;
  }
  void event;
}

/* ───────── 결제 시트 ───────── */

const BUYER_KEY = 'saju500.buyer.v1';

function loadBuyer() {
  return loadJSON(BUYER_KEY) || {};
}

/** KG이니시스 V2 PC 결제는 이름·휴대폰·이메일이 모두 필수, 이지페이(KICC)는 선택이라 입력칸을 비워도 결제창이 열린다 */
function buyerFieldsRequired() {
  return activePortonePg() === 'inicis_v2';
}

function buyerFieldsHTML() {
  const saved = loadBuyer();
  const name = saved.fullName || (state.input && state.input.name) || '';
  const opt = buyerFieldsRequired() ? '' : ' (선택)';
  return `
    <div class="buyer-fields">
      <p class="buyer-title">결제하시는 분 정보 <span>${buyerFieldsRequired() ? '' : '선택 · '}영수증·결제 안내에 쓰여요</span></p>
      <div class="field">
        <label for="buyer-name">이름${opt}</label>
        <input id="buyer-name" data-buyer="fullName" type="text" autocomplete="name" maxlength="30" placeholder="예: 홍길동" value="${esc(name)}" />
      </div>
      <div class="field">
        <label for="buyer-phone">휴대폰 번호${opt}</label>
        <input id="buyer-phone" data-buyer="phoneNumber" type="tel" inputmode="numeric" autocomplete="tel" maxlength="13" placeholder="010-1234-5678" value="${esc(saved.phoneNumber || '')}" />
      </div>
      <div class="field">
        <label for="buyer-email">이메일${opt}</label>
        <input id="buyer-email" data-buyer="email" type="email" inputmode="email" autocomplete="email" maxlength="50" placeholder="name@example.com" value="${esc(saved.email || '')}" />
      </div>
    </div>`;
}

/** 시트에 입력한 구매자 정보를 검증한다 (KG이니시스 V2 PC 결제는 이름·휴대폰·이메일이 모두 필수, KICC는 입력한 값만 검증) */
function readBuyer() {
  const grab = (key) => {
    const el = modalRoot.querySelector(`[data-buyer="${key}"]`);
    return el ? el.value.trim() : '';
  };
  const required = buyerFieldsRequired();
  const fullName = grab('fullName');
  const phoneNumber = grab('phoneNumber').replace(/[^0-9]/g, '');
  const email = grab('email');
  if (required && !fullName) return { ok: false, field: 'fullName', error: '결제하시는 분 이름을 입력해 주세요.' };
  const nameLimit = required ? 30 : 20; // KG이니시스 30바이트 / KICC 20바이트
  if (fullName && new TextEncoder().encode(fullName).length > nameLimit) {
    return { ok: false, field: 'fullName', error: `이름은 ${nameLimit}바이트(한글 약 ${Math.floor(nameLimit / 3)}자)까지 입력할 수 있어요.` };
  }
  if ((required || phoneNumber) && !/^01[016789]\d{7,8}$/.test(phoneNumber)) {
    return { ok: false, field: 'phoneNumber', error: '휴대폰 번호를 정확히 입력해 주세요 (예: 010-1234-5678).' };
  }
  if ((required || email) && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 50)) {
    return { ok: false, field: 'email', error: '이메일 주소를 정확히 입력해 주세요 (예: name@example.com).' };
  }
  const customer = {};
  if (fullName) customer.fullName = fullName;
  if (phoneNumber) customer.phoneNumber = phoneNumber;
  if (email) customer.email = email;
  const hasAny = Object.keys(customer).length > 0;
  if (hasAny) {
    try {
      localStorage.setItem(BUYER_KEY, JSON.stringify(customer));
    } catch {
      /* 저장 불가 환경 무시 */
    }
  }
  return { ok: true, customer: hasAny ? customer : undefined };
}

function focusBuyerField(field) {
  const el = modalRoot.querySelector(`[data-buyer="${field}"]`);
  if (el) {
    el.focus();
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function openPaymentSheet(productId) {
  const q = QUESTION_BY_ID[productId];
  const isMatch = productId === 'match';
  const name = isMatch ? '궁합 보기' : q.title;
  track('pay_open', { product: productId, amount: PAYMENT_CONFIG.price });
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-modal="backdrop">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="결제">
        <h3>${q.emoji} ${esc(name)}</h3>
        <p class="sub">한 번 열면 이 사주에서는 계속 볼 수 있어요.</p>
        <div class="amount">
          <span>결제 금액</span>
          <b>${PAYMENT_CONFIG.price.toLocaleString('ko-KR')}원</b>
        </div>
        ${buyerFieldsHTML()}
        <p class="mode-note">${
          isTestMode()
            ? '지금은 포트원 테스트 결제예요. 테스트 결제창이 열리고 실제 과금은 없어요.'
            : `${PAYMENT_CONFIG.provider === 'toss' ? '토스페이먼츠' : '포트원'} 결제창으로 이동합니다.`
        }</p>
        <div class="btn-row">
          <button class="btn btn-ghost" data-modal-close>취소</button>
          <button class="btn btn-primary" data-modal-pay="${productId}">
            ${isTestMode() ? '500원 테스트 결제하고 열기' : '500원 결제하기'}
          </button>
        </div>
      </div>
    </div>`;

  modalRoot.querySelector('[data-modal-close]').addEventListener('click', closeModal);
  modalRoot.querySelector('[data-modal="backdrop"]').addEventListener('click', (e) => {
    if (e.target.dataset.modal === 'backdrop') closeModal();
  });
  const payBtn = modalRoot.querySelector('[data-modal-pay]');
  payBtn.addEventListener('click', async () => {
    const buyer = readBuyer();
    if (!buyer.ok) {
      toast(buyer.error);
      focusBuyerField(buyer.field);
      return;
    }
    payBtn.disabled = true;
    payBtn.innerHTML = `<span class="spinner"></span>결제 중…`;
    track('pay_start', { product: productId, amount: PAYMENT_CONFIG.price });
    const res = await requestPayment({
      productId,
      productName: `궁금하면 500원 · ${name}`,
      sajuKey: sajuKeyOf(state.saju),
      customer: buyer.customer,
    });
    if (!res.ok) {
      payBtn.disabled = false;
      payBtn.textContent = '다시 시도';
      toast(res.error || '결제를 완료하지 못했어요');
      return;
    }
    closeModal();
    track('pay_complete', { product: productId, amount: res.amount || PAYMENT_CONFIG.price, mode: res.mode || 'test' });
    toast(res.mode === 'test' ? '테스트 결제 완료 — 리포트를 열었어요' : '결제 완료 — 리포트를 열었어요');
    render();
  });
}

function closeModal() {
  modalRoot.innerHTML = '';
}

/** 3개 묶음 결제 시트 — 고른 3개와 1,200원을 한 번에 확인한다 */
function openBundleSheet() {
  if (!state.saju) return;
  const ids = [...state.picks];
  if (ids.length !== BUNDLE.size) return;
  track('pay_open', { product: 'bundle', amount: BUNDLE.price, count: ids.length });
  const names = ids.map((id) => {
    const q = QUESTION_BY_ID[id] || { emoji: '🔮', title: id };
    return `<li>${q.emoji} ${esc(q.title)}</li>`;
  }).join('');
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-modal="backdrop">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="3개 묶음 결제">
        <h3>🎁 ${BUNDLE.size}개 묶음</h3>
        <p class="sub">고른 ${BUNDLE.size}개를 한 번에 열어요.</p>
        <ul class="bundle-pick-list">${names}</ul>
        <div class="amount">
          <span>결제 금액 <em style="font-style:normal;color:#8f88a3;font-size:calc(12px * var(--fs))">(단건 ${(PRICE * BUNDLE.size).toLocaleString('ko-KR')}원 → ${BUNDLE.save.toLocaleString('ko-KR')}원 할인)</em></span>
          <b>${BUNDLE.price.toLocaleString('ko-KR')}원</b>
        </div>
        ${buyerFieldsHTML()}
        <p class="mode-note">${
          isTestMode()
            ? '지금은 포트원 테스트 결제예요. 테스트 결제창이 열리고 실제 과금은 없어요.'
            : `${PAYMENT_CONFIG.provider === 'toss' ? '토스페이먼츠' : '포트원'} 결제창으로 이동합니다.`
        }</p>
        <div class="btn-row">
          <button class="btn btn-ghost" data-modal-close>취소</button>
          <button class="btn btn-primary" data-modal-pay="bundle">
            ${isTestMode() ? '1,200원 테스트 결제하고 열기' : '1,200원 결제하기'}
          </button>
        </div>
      </div>
    </div>`;

  modalRoot.querySelector('[data-modal-close]').addEventListener('click', closeModal);
  modalRoot.querySelector('[data-modal="backdrop"]').addEventListener('click', (e) => {
    if (e.target.dataset.modal === 'backdrop') closeModal();
  });
  const payBtn = modalRoot.querySelector('[data-modal-pay]');
  payBtn.addEventListener('click', async () => {
    const buyer = readBuyer();
    if (!buyer.ok) {
      toast(buyer.error);
      focusBuyerField(buyer.field);
      return;
    }
    payBtn.disabled = true;
    payBtn.innerHTML = `<span class="spinner"></span>결제 중…`;
    track('pay_start', { product: 'bundle', amount: BUNDLE.price, questions: ids.join(',') });
    const res = await requestBundlePayment({
      productIds: ids,
      sajuKey: sajuKeyOf(state.saju),
      productNames: Object.fromEntries(ids.map((id) => [id, `궁금하면 500원 · ${QUESTION_BY_ID[id] ? QUESTION_BY_ID[id].title : id}`])),
      customer: buyer.customer,
    });
    if (!res.ok) {
      payBtn.disabled = false;
      payBtn.textContent = '다시 시도';
      toast(res.error || '결제를 완료하지 못했어요');
      return;
    }
    closeModal();
    track('pay_complete', {
      product: 'bundle',
      amount: res.amount || BUNDLE.price,
      mode: res.mode || 'test',
      questions: ids.join(','),
    });
    state.picks = [];
    toast(res.mode === 'test' ? `테스트 결제 완료 — ${BUNDLE.size}개를 열었어요` : `${BUNDLE.size}개를 열었어요`);
    go(`q/${ids[0]}`);
    render();
  });
}

/* ───────── 사업자 정보 · 약관 ───────── */

function legalFooter() {
  const rows = BUSINESS_ROWS()
    .map(([k, v]) => `<div><span>${esc(k)}</span>${esc(v)}</div>`)
    .join('');
  return `
  <footer class="site-footer">
    <div class="biz">${rows}</div>
    <div class="legal-links">
      <button type="button" data-action="legal" data-doc="terms">이용약관</button>
      <button type="button" data-action="legal" data-doc="privacy">개인정보처리방침</button>
      <button type="button" data-action="legal" data-doc="refund">환불·청약철회 규정</button>
    </div>
    <p class="tiny" style="margin-top:10px">사주 풀이는 재미와 참고용이에요. 의료·법률·투자 판단의 근거가 아니에요.</p>
  </footer>`;
}

function openLegal(kind) {
  const doc = LEGAL_DOCS[kind];
  if (!doc) return;
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-modal="backdrop">
      <div class="sheet sheet-doc" role="dialog" aria-modal="true" aria-label="${esc(doc.title)}">
        <div class="doc-head">
          <div>
            <h3>${esc(doc.title)}</h3>
            <p class="tiny" style="margin-top:4px">시행일 ${esc(doc.updated)} · 상호 ${esc(BUSINESS.businessName)} · ${esc(BUSINESS.name)}</p>
          </div>
          <button type="button" class="btn btn-ghost btn-small" data-modal-close>닫기</button>
        </div>
        <div class="doc-body">
          ${doc.blocks
            .map((b) => `<section><h4>${esc(b.h)}</h4>${b.p.map((t) => `<p>${esc(t)}</p>`).join('')}</section>`)
            .join('')}
        </div>
      </div>
    </div>`;
  const close = () => closeModal();
  modalRoot.querySelector('[data-modal-close]').addEventListener('click', close);
  modalRoot.querySelector('[data-modal="backdrop"]').addEventListener('click', (e) => {
    if (e.target.dataset.modal === 'backdrop') close();
  });
}

/** 토스 successUrl 로 돌아왔을 때: 서버 검증 후 열람 잠금 해제 (live 모드) */
async function handlePaymentReturn() {
  const params = state.route.params;
  const rawId = params.get('productId') || 'health';
  const isBundle = rawId.includes(',') || params.get('bundle') === '1';
  const firstId = rawId.split(',')[0] || 'health';
  if (!state.saju) {
    toast('결제는 확인했어요. 사주를 다시 입력하면 열람돼요.');
    return;
  }
  toast('결제를 확인하고 있어요…');
  const saved = await confirmRedirectPayment({
    sajuKey: sajuKeyOf(state.saju),
    productId: rawId,
    query: params,
  });
  if (!saved.ok) {
    toast(saved.error || '결제 확인에 실패했어요. 고객문의로 알려주세요.');
    return;
  }
  track('pay_complete', {
    product: isBundle ? 'bundle' : firstId,
    amount: saved.amount || (isBundle ? BUNDLE.price : PAYMENT_CONFIG.price),
    mode: 'live',
    via: 'redirect',
  });
  toast(isBundle ? `${BUNDLE.size}개를 열었어요. 리포트로 갈게요.` : '결제가 확인됐어요. 리포트를 열게요.');
  state.picks = [];
  go(`q/${firstId}`);
}

/** 포트원 V2 리다이렉트(모바일)로 돌아왔을 때: 결제 결과를 확인하고 열람 잠금을 해제한다 */
async function handlePortOneReturn(params) {
  const rawId = params.get('productId') || '';
  const firstId = rawId.split(',')[0] || '';
  // 주소창의 결제 결과 쿼리를 지워 새로고침해도 다시 처리되지 않게 한다
  try {
    history.replaceState(null, '', location.pathname + location.hash);
  } catch {
    /* 무시 */
  }
  if (!state.saju) {
    toast('결제 결과를 받았어요. 사주를 다시 입력하면 열람돼요.');
    return;
  }
  const saved = await completePortOneRedirect({ sajuKey: sajuKeyOf(state.saju), query: params });
  if (!saved.ok) {
    toast(saved.error || '결제를 확인하지 못했어요. 다시 시도해 주세요.');
    return;
  }
  track('pay_complete', {
    product: saved.bundle ? 'bundle' : firstId || 'health',
    amount: saved.amount || (saved.bundle ? BUNDLE.price : PAYMENT_CONFIG.price),
    mode: saved.mode || 'test',
    via: 'redirect',
  });
  toast(saved.mode === 'test' ? '테스트 결제 완료 — 열었어요' : '결제가 확인됐어요 — 열었어요');
  state.picks = [];
  if (firstId) go(`q/${firstId}`);
}

/* ───────── 공유 카드 캔버스 ───────── */

function renderShareCard() {
  const s = state.saju;
  if (!s) return;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  canvas.id = 'share-canvas-hidden';
  canvas.style.display = 'none';
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 1080, 1350);
  g.addColorStop(0, '#fffdf7');
  g.addColorStop(0.55, '#faf8f5');
  g.addColorStop(1, '#f3eee5');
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

  const font = (size, weight = 600) => `${weight} ${size}px -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;

  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(30, 600);
  ctx.fillText('🔮 궁금하면 500원', 80, 120);

  ctx.fillStyle = '#1e293b';
  ctx.font = font(64, 800);
  ctx.fillText(`${s.input.name || '나'}의 사주`, 80, 220);

  ctx.fillStyle = '#b8862f';
  ctx.font = font(30, 500);
  const curD = currentDaeun(s, kstTodayString());
  const dmShare = dayMasterPlain(s);
  ctx.fillText(
    `'${dmShare.keyword}' 성격 · ${s.seasonal.season}생 · ${strengthPlain(s).label}${curD && !curD.beforeStart ? ` · 지금 '${ganjiEasy(curD.ganji)}' 흐름` : ''}`,
    80,
    272,
  );

  // 사주 네 기둥 카드 (해/달/나/시간)
  const cols = [
    ['태어난 해', s.pillars.year],
    ['태어난 달', s.pillars.month],
    ['나의 자리', s.pillars.day],
    ['태어난 시간', s.pillars.hour],
  ];
  const cardW = 190;
  const cardH = 300;
  const gap = 30;
  const startX = 80;
  const y = 318;
  cols.forEach(([pos, p], i) => {
    const x = startX + i * (cardW + gap);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    roundRect(ctx, x, y, cardW, cardH, 30);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,41,59,0.10)';
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, cardW, cardH, 30);
    ctx.stroke();
    ctx.fillStyle = '#ecd9b0';
    roundRect(ctx, x, y, cardW, 9, 5);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(30,41,59,0.5)';
    ctx.font = font(22, 600);
    ctx.fillText(pos, x + cardW / 2, y + 44);

    if (p) {
      ctx.fillStyle = '#1e293b';
      ctx.font = font(70, 700);
      ctx.fillText(p.stem.han, x + cardW / 2, y + 132);
      ctx.fillStyle = 'rgba(30,41,59,0.45)';
      ctx.font = font(18, 500);
      ctx.fillText(`${p.stem.ko}·${elementWord(p.stem.el)}`, x + cardW / 2, y + 160);

      ctx.strokeStyle = 'rgba(30,41,59,0.12)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 60, y + 176);
      ctx.lineTo(x + cardW - 60, y + 176);
      ctx.stroke();

      ctx.fillStyle = '#1e293b';
      ctx.font = font(70, 700);
      ctx.fillText(p.branch.han, x + cardW / 2, y + 256);
      ctx.fillStyle = 'rgba(30,41,59,0.45)';
      ctx.font = font(18, 500);
      ctx.fillText(`${p.branch.ko}·${elementWord(p.branch.el)}`, x + cardW / 2, y + 284);
    } else {
      ctx.fillStyle = 'rgba(30,41,59,0.25)';
      ctx.font = font(64, 700);
      ctx.fillText('?', x + cardW / 2, y + 140);
      ctx.fillStyle = 'rgba(30,41,59,0.4)';
      ctx.font = font(20, 500);
      ctx.fillText('시간 모름', x + cardW / 2, y + 230);
    }
    ctx.textAlign = 'left';
  });

  // 오행 막대
  const colors = { 목: '#2f9e68', 화: '#e0574c', 토: '#c08a2e', 금: '#7c8798', 수: '#3b7dd8' };
  const bars = Object.entries(s.percents);
  ctx.fillStyle = 'rgba(30,41,59,0.5)';
  ctx.font = font(24, 600);
  ctx.fillText('내 안의 다섯 기운', 80, 672);
  bars.forEach(([el, pct], i) => {
    const rowY = 694 + i * 52;
    const info = ELEMENT_INFO[el];
    ctx.fillStyle = '#334155';
    ctx.font = font(24, 600);
    ctx.fillText(info ? `${info.emoji} ${info.name}` : el, 80, rowY + 24);
    ctx.fillStyle = 'rgba(30,41,59,0.08)';
    roundRect(ctx, 240, rowY + 6, 590, 18, 9);
    ctx.fill();
    ctx.fillStyle = colors[el];
    roundRect(ctx, 240, rowY + 6, Math.max(18, (590 * Math.max(4, pct)) / 100), 18, 9);
    ctx.fill();
    ctx.fillStyle = 'rgba(30,41,59,0.5)';
    ctx.font = font(22, 500);
    ctx.fillText(`${pct}%`, 852, rowY + 24);
  });

  // 오늘의 핵심 한 줄
  const teaser = freeTeaser(s);
  ctx.fillStyle = 'rgba(251,241,220,0.95)';
  roundRect(ctx, 80, 972, 920, 226, 32);
  ctx.fill();
  ctx.strokeStyle = '#ecd9b0';
  ctx.lineWidth = 2;
  roundRect(ctx, 80, 972, 920, 226, 32);
  ctx.stroke();
  ctx.fillStyle = '#8f6620';
  ctx.font = font(22, 600);
  ctx.fillText('오늘의 핵심 한 줄', 116, 1018);
  ctx.fillStyle = '#1e293b';
  ctx.font = font(36, 700);
  wrapText(ctx, teaser.line, 116, 1074, 848, 50);

  ctx.fillStyle = 'rgba(30,41,59,0.4)';
  ctx.font = font(24, 500);
  ctx.fillText('궁금하면 500원 · 사주 500원', 80, 1290);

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
  const chars = [...text];
  let line = '';
  let curY = y;
  for (const ch of chars) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, curY);
      line = ch;
      curY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, curY);
}

/* ───────── 오늘의 사주 PICK 카드 캔버스 (1080×1350) ───────── */

/** 오늘의 PICK을 세로 1장 PNG로 그린다 — 브라우저에서 바로 생성, 서버 왕복 없음 */
function buildPickCardCanvas(saju, p) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  const font = (size, weight = 600) => `${weight} ${size}px -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;

  const g = ctx.createLinearGradient(0, 0, 1080, 1350);
  g.addColorStop(0, '#fffdf7');
  g.addColorStop(0.55, '#faf8f5');
  g.addColorStop(1, '#f3eee5');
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
    ctx.strokeStyle = 'rgba(30,41,59,0.10)';
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, r);
    ctx.stroke();
  };

  // 머리
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(30, 700);
  ctx.fillText('🔮 궁금하면 500원', 80, 96);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#8f6620';
  ctx.font = font(26, 800);
  ctx.fillText('오늘의 사주 PICK', 1000, 96);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1e293b';
  ctx.font = font(62, 800);
  ctx.fillText('오늘의 사주 PICK', 80, 186);
  ctx.fillStyle = '#8f6620';
  ctx.font = font(28, 600);
  const who = saju && saju.input && saju.input.name ? ` · ${saju.input.name}님` : '';
  ctx.fillText(`${p.dateLabel} · ${p.dayGanji}일${who}`, 80, 236);

  // 3개 히어로 카드 — 행운 컬러 · 찰떡 성씨 · 행운 숫자
  const y1 = 276;
  const h1 = 262;
  const w3 = 296;
  const gap3 = 16;
  const xs = [80, 80 + w3 + gap3, 80 + (w3 + gap3) * 2];

  panel(xs[0], y1, w3, h1);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(22, 700);
  ctx.fillText('오늘의 행운 컬러', xs[0] + w3 / 2, y1 + 44);
  ctx.beginPath();
  ctx.arc(xs[0] + w3 / 2, y1 + 122, 50, 0, Math.PI * 2);
  ctx.fillStyle = p.color.lucky.hex;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(30,41,59,0.14)';
  ctx.stroke();
  ctx.fillStyle = '#1e293b';
  ctx.font = font(34, 800);
  ctx.fillText(p.color.lucky.name, xs[0] + w3 / 2, y1 + 208);
  ctx.fillStyle = '#b4453d';
  ctx.font = font(21, 600);
  ctx.fillText(`피할 색: ${p.color.avoid.name}`, xs[0] + w3 / 2, y1 + 244);

  panel(xs[1], y1, w3, h1);
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(22, 700);
  ctx.fillText('오늘 찰떡인 성씨', xs[1] + w3 / 2, y1 + 44);
  ctx.fillStyle = '#1e293b';
  ctx.font = font(38, 800);
  const good = p.surname.good;
  ctx.fillText(good[0] ? `${good[0].name}(${good[0].hanja})씨` : '', xs[1] + w3 / 2, y1 + 108);
  if (good[1]) ctx.fillText(`${good[1].name}(${good[1].hanja})씨`, xs[1] + w3 / 2, y1 + 160);
  ctx.fillStyle = '#b4453d';
  ctx.font = font(22, 600);
  ctx.fillText(`조심: ${p.surname.caution.map((x) => `${x.name}(${x.hanja})씨`).join(' · ')}`, xs[1] + w3 / 2, y1 + 226);

  panel(xs[2], y1, w3, h1);
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(22, 700);
  ctx.fillText('오늘의 행운 숫자', xs[2] + w3 / 2, y1 + 44);
  ctx.fillStyle = '#b8862f';
  ctx.font = font(96, 800);
  ctx.fillText(String(p.number.main), xs[2] + w3 / 2, y1 + 164);
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(24, 600);
  ctx.fillText(`보조 ${p.number.sub.join(' · ')}`, xs[2] + w3 / 2, y1 + 226);
  ctx.textAlign = 'left';

  // 음식 · 좋은 시간대
  const y2 = 558;
  const h2 = 148;
  const wA = 448;
  const xB = 80 + wA + 24;
  const wB = 920 - wA - 24;
  panel(80, y2, wA, h2);
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(22, 700);
  ctx.fillText('오늘의 음식', 112, y2 + 44);
  ctx.fillStyle = '#1e293b';
  ctx.font = font(34, 800);
  ctx.fillText(p.food.dish, 112, y2 + 96);
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(21, 600);
  ctx.fillText(p.food.label, 112, y2 + 132);

  panel(xB, y2, wB, h2);
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(22, 700);
  ctx.fillText('좋은 시간대', xB + 30, y2 + 44);
  ctx.fillStyle = '#1e293b';
  ctx.font = font(23, 700);
  ctx.fillText(`집중 ${p.times.focus.label} · 대화 ${p.times.talk.label}`, xB + 30, y2 + 88);
  ctx.fillText(`외출 ${p.times.go.label} · 휴식 ${p.times.rest.label}`, xB + 30, y2 + 124);

  // 오늘의 금기 행동
  const y3 = 726;
  const h3 = 160;
  panel(80, y3, 920, h3);
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(22, 700);
  ctx.fillText('오늘의 금기 행동', 112, y3 + 44);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#b4453d';
  ctx.font = font(21, 700);
  ctx.fillText(`조심 시간 ${p.avoidAction.time}`, 968, y3 + 44);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1e293b';
  ctx.font = font(31, 800);
  wrapText(ctx, p.avoidAction.text, 112, y3 + 100, 856, 44);

  // 오늘의 케미 상대 · 오늘의 미션
  const y4 = 906;
  const h4 = 190;
  panel(80, y4, wA, h4);
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(22, 700);
  ctx.fillText('오늘의 케미 상대', 112, y4 + 44);
  ctx.fillStyle = '#1e293b';
  ctx.font = font(25, 800);
  wrapText(ctx, p.chemi.title, 112, y4 + 88, wA - 64, 32);
  ctx.fillStyle = 'rgba(30,41,59,0.72)';
  ctx.font = font(20, 600);
  wrapText(ctx, p.chemi.text, 112, y4 + 148, wA - 64, 26);

  panel(xB, y4, wB, h4);
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(22, 700);
  ctx.fillText('오늘의 미션', xB + 30, y4 + 44);
  ctx.fillStyle = '#1e293b';
  ctx.font = font(27, 800);
  wrapText(ctx, p.mission.text, xB + 30, y4 + 92, wB - 60, 36);
  ctx.fillStyle = 'rgba(30,41,59,0.55)';
  ctx.font = font(21, 600);
  ctx.fillText(p.mission.label, xB + 30, y4 + 166);

  // 아래 — 안내 문구 + 브랜드 워터마크
  ctx.fillStyle = 'rgba(30,41,59,0.5)';
  ctx.font = font(21, 600);
  ctx.fillText(p.funNote, 80, 1146);
  ctx.fillStyle = '#8f6620';
  ctx.font = font(30, 800);
  ctx.fillText('궁금하면 500원 · 사주 500원', 80, 1284);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(30,41,59,0.45)';
  ctx.font = font(21, 600);
  ctx.fillText('halfmoonface77-lab.github.io/saju500', 1000, 1284);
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
  // 공유 링크에는 ?ref=share 만 깔끔하게 붙인다 (기존 ref·utm·결제 복귀값은 지운다)
  const url = buildShareUrl(location.href, 'share');
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch {
      /* 취소 */
    }
  }
  copyText(`${text}\n${url}`, '공유 문구를 복사했어요');
}

async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message || '복사했어요');
    return;
  } catch {
    /* 아래에서 옛 방식으로 한 번 더 시도한다 */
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
    toast(message || '복사했어요');
    return;
  }
  // 클립보드를 아예 못 쓰는 화면(미니앱)에서는 긴 글자를 직접 고를 수 있게 보여준다
  openCopySheet(text);
}

/** 복사가 막힌 화면용 — 글자를 길게 눌러 직접 복사할 수 있는 시트 */
function openCopySheet(text) {
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-modal="backdrop">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="복사할 글">
        <h3>이 글을 길게 눌러 복사해 주세요</h3>
        <p class="sub">이 화면에서는 복사 버튼이 막혀 있어요. 아래 글을 길게 눌러 전체 선택한 뒤 복사하면 돼요.</p>
        <textarea readonly rows="6" style="width:100%;margin-top:14px;padding:14px;border-radius:14px;border:1.5px solid #ece7de;background:#fdfbf7;font:inherit;font-size:calc(15px * var(--fs));line-height:1.7;color:#1e293b">${esc(text)}</textarea>
        <div class="btn-row">
          <button class="btn btn-primary" data-modal-close>닫기</button>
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
