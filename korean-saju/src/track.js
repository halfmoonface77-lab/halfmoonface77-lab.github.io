/**
 * track.js — Korean Saju 유입 경로(?ref= / ?utm_source=) 기록과 퍼널 계측
 *
 *  1) 유입 경로
 *     첫 주소의 ?ref=yt_shorts · ?utm_source=tiktok 같은 값을 읽어
 *       · 이번 방문의 유입(sessionStorage)        → koreansaju.ref.session.v1
 *       · 가장 먼저 알게 된 유입(localStorage)     → koreansaju.ref.v1   (첫 터치)
 *     에 남긴다. ?ref= 가 있으면 우선하고, 없을 때만 ?utm_source= 를 쓴다.
 *     공유 링크는 buildShareUrl(href, ref) 로 깔끔하게(?ref=share) 만든다 —
 *     기존 ref·utm_*·결제 복귀 파라미터는 지우고 ref 하나만 붙인다.
 *
 *  2) 퍼널 이벤트
 *     page_view · chart_view · question_view · question_click · bundle_click · bundle_pick ·
 *     pay_open · pay_start · pay_complete · share_click
 *     를 세 곳에 기록한다.
 *       · localStorage 카운터  koreansaju.stats.v1  (경량 로컬 집계 — 날짜별·유입별)
 *       · window.dataLayer (GTM) + gtag (GA4) — TRACK_CONFIG.ga4Id 만 채우면 켜진다
 *       · window.__koreanSajuTrack  — 콘솔·다른 스크립트에서 부를 수 있는 훅
 *
 *  3) (선택) TRACK_CONFIG.endpoint 를 채우면 Worker 카운터로 sendBeacon 전송.
 *     비워 두면 계측 때문에 생기는 네트워크 요청은 없다.
 *
 * ⚠️ 이름·생일·사주 같은 개인정보는 싣지 않는다. 남기는 건 경로·화면·질문 id·금액·결제 모드뿐이다.
 * ⚠️ 계측 실패(저장소 막힘·quota)가 앱 동작을 막아서는 안 된다 — 모든 기록은 try/catch로 무시한다.
 */

export const TRACK_CONFIG = {
  /** GA4 Measurement ID (예: 'G-XXXXXXXXXX'). 비워 두면 GA4는 꺼져 있다. */
  ga4Id: '',
  /** (선택) 자체 카운터 Worker URL (예: 'https://saju500-ai.<계정>.workers.dev/track'). 비워 두면 로컬 카운터만. */
  endpoint: '',
};

export const REF_KEY = 'koreansaju.ref.v1';
export const REF_SESSION_KEY = 'koreansaju.ref.session.v1';
export const STATS_KEY = 'koreansaju.stats.v1';
export const REF_FALLBACK = 'share';
export const REF_MAX_LEN = 24;
export const STATS_MAX_DAYS = 31;

/** 자주 쓰는 유입 이름 — 링크를 만들 때 이 이름들을 붙이면 된다. */
export const REF_CHANNELS = [
  'yt_shorts',
  'ig_reels',
  'tiktok',
  'reddit',
  'x',
  'threads',
  'pinterest',
  'blog',
  'kdp',
  'producthunt',
  'indiehackers',
  'share',
  'direct',
];

/** 다른 이름으로 들어와도 같은 값으로 모은다 */
const REF_ALIASES = {
  youtube: 'yt_shorts',
  yt: 'yt_shorts',
  youtubeshorts: 'yt_shorts',
  'youtube-shorts': 'yt_shorts',
  shorts: 'yt_shorts',
  instagram: 'ig_reels',
  insta: 'ig_reels',
  ig: 'ig_reels',
  reels: 'ig_reels',
  twitter: 'x',
  'product hunt': 'producthunt',
  producthunt: 'producthunt',
  'indie hackers': 'indiehackers',
  indiehackers: 'indiehackers',
  kindle: 'kdp',
  amazon: 'kdp',
  ebook: 'kdp',
  blog: 'blog',
  tistory: 'blog',
  kaliquest: 'blog',
  공유: 'share',
  직접: 'direct',
};

/* ───────────────────────── 유입 경로 ───────────────────────── */

/** ?ref= 값을 저장하기 좋은 짧은 이름으로 다듬는다 (소문자·영숫자·-·_) */
export function normalizeRef(raw) {
  if (raw === null || raw === undefined) return '';
  const trimmed = String(raw).trim().toLowerCase();
  if (!trimmed) return '';
  if (Object.prototype.hasOwnProperty.call(REF_ALIASES, trimmed)) return REF_ALIASES[trimmed];
  const cleaned = trimmed
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+/, '')
    .slice(0, REF_MAX_LEN)
    .replace(/[-_]+$/, '');
  return cleaned;
}

/** 주소의 쿼리 문자열에서 유입 경로를 읽는다 — ?ref= 우선, 없으면 ?utm_source= */
export function parseRef(search) {
  let params;
  try {
    params = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  } catch {
    return '';
  }
  return normalizeRef(params.get('ref')) || normalizeRef(params.get('utm_source'));
}

function safeStore(getter) {
  try {
    return getter() || null;
  } catch {
    return null;
  }
}

function defaultStores(env) {
  const g = env || (typeof globalThis !== 'undefined' ? globalThis : {});
  return { local: safeStore(() => g.localStorage), session: safeStore(() => g.sessionStorage) };
}

function readStored(store, key) {
  if (!store || typeof store.getItem !== 'function') return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (typeof v === 'string') {
      const ref = normalizeRef(v);
      return ref ? { ref, at: '' } : null;
    }
    if (v && typeof v === 'object' && v.ref) {
      const ref = normalizeRef(v.ref);
      return ref ? { ref, at: v.at || '' } : null;
    }
    return null;
  } catch {
    return null;
  }
}

function writeStored(store, key, value) {
  if (!store || typeof store.setItem !== 'function') return false;
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * 페이지에 들어올 때 한 번 부른다.
 *  · 이번 방문 유입(sessionStorage)은 주소에 ref/utm_source가 있을 때마다 그 값으로 맞춘다.
 *  · 첫 터치(localStorage)는 아직 비어 있을 때만 처음 값으로 남긴다.
 */
export function captureRef(search, stores = defaultStores(), now = new Date()) {
  const incoming = parseRef(search);
  const at = now instanceof Date ? now.toISOString() : String(now);
  let session = readStored(stores.session, REF_SESSION_KEY);
  let first = readStored(stores.local, REF_KEY);
  let isNew = false;

  if (incoming) {
    if (!session || session.ref !== incoming) {
      session = { ref: incoming, at, last: at };
      writeStored(stores.session, REF_SESSION_KEY, session);
    }
    if (!first) {
      first = { ref: incoming, at };
      writeStored(stores.local, REF_KEY, first);
      isNew = true;
    }
  }
  const sessionRef = (session && session.ref) || '';
  const firstRefVal = (first && first.ref) || '';
  return {
    ref: sessionRef || firstRefVal,
    sessionRef,
    firstRef: firstRefVal || sessionRef,
    incoming,
    isNew,
  };
}

/** 이번 방문의 유입(없으면 첫 터치) */
export function currentRef(stores = defaultStores()) {
  const session = readStored(stores.session, REF_SESSION_KEY);
  const first = readStored(stores.local, REF_KEY);
  return (session && session.ref) || (first && first.ref) || '';
}

/** 가장 먼저 알게 된 유입(첫 터치, 없으면 이번 방문) */
export function firstRef(stores = defaultStores()) {
  const first = readStored(stores.local, REF_KEY);
  const session = readStored(stores.session, REF_SESSION_KEY);
  return (first && first.ref) || (session && session.ref) || '';
}

/** 공유 링크에 남기면 안 되는 파라미터 — 추적값·결제 복귀값은 새 사람에게 넘기지 않는다 */
const DROP_PARAMS = /^(ref|utm_source|utm_medium|utm_campaign|utm_term|utm_content|payment|productId|bundle|imp_uid|merchant_uid|imp_success)$/i;

/**
 * 공유 링크를 깔끔하게 만든다.
 *   buildShareUrl('https://…/korean-saju/?ref=blog&utm_source=x#/q/love')
 *     → 'https://…/korean-saju/?ref=share#/q/love'
 */
export function buildShareUrl(href, ref = REF_FALLBACK) {
  const r = normalizeRef(ref) || REF_FALLBACK;
  const raw = String(href || '');
  const hashIdx = raw.indexOf('#');
  const beforeHash = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
  const hash = hashIdx >= 0 ? raw.slice(hashIdx) : '';
  let u;
  try {
    u = new URL(beforeHash);
  } catch {
    return raw;
  }
  const keep = new URLSearchParams();
  u.searchParams.forEach((value, key) => {
    if (!DROP_PARAMS.test(key)) keep.append(key, value);
  });
  keep.set('ref', r);
  u.search = `?${keep.toString()}`;
  return `${u.toString()}${hash}`;
}

/* ───────────────────────── 화면 이름 ───────────────────────── */

/** 해시 경로 → 화면 이름 (page_view의 screen 값) */
export function screenOf(path) {
  const p = String(path || '').replace(/^#\/?/, '').split('?')[0];
  if (!p) return 'home';
  if (p.startsWith('q/')) return 'question';
  if (p === 'chart' || p === 'bundle' || p === 'share' || p === 'pick' || p === 'rx' || p.startsWith('rx/')) return p === 'rx' || p.startsWith('rx/') ? 'rx' : p;
  return 'home';
}

/** 해시 경로 → 질문 id (#/q/health → health) */
export function questionOf(path) {
  const p = String(path || '').replace(/^#\/?/, '').split('?')[0];
  if (p === 'rx' || p.startsWith('rx/')) return 'situation';
  return p.startsWith('q/') ? p.slice(2) : '';
}

/* ───────────────────────── 퍼널 이벤트 ───────────────────────── */

function utcDay(date) {
  return new Date(date.getTime()).toISOString().slice(0, 10);
}

/** 이벤트 속성은 단순값(문자열·숫자·불리언)만 남긴다 — 객체·배열·함수는 버린다 */
function cleanProps(props) {
  const out = {};
  if (!props || typeof props !== 'object') return out;
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    const t = typeof v;
    if (t === 'string') out[String(k).slice(0, 40)] = v.slice(0, 80);
    else if (t === 'number' || t === 'boolean') out[String(k).slice(0, 40)] = v;
  }
  return out;
}

/** 로컬 카운터 읽기 — { since, totals:{event:n}, refs:{ref:{event:n}}, days:{YYYY-MM-DD:{event:n}} } */
export function readStats(store) {
  const s = store !== undefined ? store : defaultStores().local;
  if (!s || typeof s.getItem !== 'function') return null;
  try {
    const v = JSON.parse(s.getItem(STATS_KEY) || 'null');
    if (v && typeof v === 'object' && v.totals && typeof v.totals === 'object') return v;
  } catch {
    /* 깨진 값은 없는 것으로 본다 */
  }
  return null;
}

function bumpLocalStats(store, event, ref, now) {
  if (!store || typeof store.getItem !== 'function') return;
  let stats = readStats(store);
  if (!stats) stats = { since: utcDay(now), totals: {}, refs: {}, days: {} };
  stats.totals = stats.totals || {};
  stats.refs = stats.refs || {};
  stats.days = stats.days || {};
  stats.totals[event] = (stats.totals[event] || 0) + 1;
  if (!stats.refs[ref]) stats.refs[ref] = {};
  stats.refs[ref][event] = (stats.refs[ref][event] || 0) + 1;
  const day = utcDay(now);
  if (!stats.days[day]) stats.days[day] = {};
  stats.days[day][event] = (stats.days[day][event] || 0) + 1;
  const days = Object.keys(stats.days).sort();
  while (days.length > STATS_MAX_DAYS) delete stats.days[days.shift()];
  try {
    store.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    /* 저장소가 꽉 찼거나 막혀 있으면 조용히 넘어간다 */
  }
}

/** (선택) Worker 카운터로 한 건 보낸다 — TRACK_CONFIG.endpoint 가 있을 때만 */
function sendBeacon(endpoint, payload, g) {
  try {
    const body = JSON.stringify(payload);
    const nav = g.navigator;
    if (nav && typeof nav.sendBeacon === 'function') {
      const blob = typeof g.Blob === 'function' ? new g.Blob([body], { type: 'application/json' }) : body;
      nav.sendBeacon(endpoint, blob);
      return;
    }
    if (typeof g.fetch === 'function') {
      g.fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    /* 계측 실패는 앱에 영향을 주지 않는다 */
  }
}

/**
 * 퍼널 이벤트 한 건을 기록한다.
 * @param {string} event  page_view | chart_view | question_view | question_click | bundle_click | bundle_pick | pay_open | pay_start | pay_complete | share_click
 * @param {object} props  화면·질문 id·금액 등 단순값
 * @param {object} env    테스트용 주입 { window, stores, local, session, now }
 * @returns {object|null} 실제로 남긴 이벤트 객체
 */
export function track(event, props = {}, env = {}) {
  const name = String(event || '').trim().slice(0, 40);
  if (!name) return null;
  const g = env.window || env.global || (typeof globalThis !== 'undefined' ? globalThis : null);
  const stores =
    env.stores || (env.local || env.session ? { local: env.local || null, session: env.session || null } : defaultStores(g));
  const now = env.now instanceof Date ? env.now : new Date(env.now || Date.now());
  const ref = currentRef(stores) || 'direct';
  const first = firstRef(stores) || ref;
  const payload = { event: name, ts: now.toISOString(), ref, first_ref: first, ...cleanProps(props) };

  bumpLocalStats(stores.local, name, ref, now);

  if (g) {
    try {
      g.dataLayer = g.dataLayer || [];
      g.dataLayer.push({ ...payload });
    } catch {
      /* 무시 */
    }
    if (typeof g.gtag === 'function') {
      try {
        g.gtag('event', name, { ...cleanProps(props), ref, first_ref: first });
      } catch {
        /* 무시 */
      }
    }
  }
  if (TRACK_CONFIG.endpoint && g) sendBeacon(TRACK_CONFIG.endpoint, payload, g);
  return payload;
}

/** GA4 Measurement ID 형식인지 (비어 있거나 형식이 틀리면 GA4는 켜지 않는다) */
export function ga4MeasurementId(raw) {
  const s = String(raw || '').trim();
  return /^G-[A-Z0-9]{4,}$/i.test(s) ? s.toUpperCase() : '';
}

/**
 * 앱을 시작할 때 한 번 부른다.
 *  · window.__koreanSajuTrack · window.koreanSajuRef 훅을 연결하고 dataLayer를 준비한다.
 *  · TRACK_CONFIG.ga4Id 가 채워져 있으면 gtag 스크립트를 넣고 GA4를 켠다.
 */
export function initTrack(env = {}) {
  const g = env.window || (typeof globalThis !== 'undefined' ? globalThis : null);
  if (!g) return { ga4: false };
  g.dataLayer = g.dataLayer || [];
  if (typeof g.__koreanSajuTrack !== 'function') {
    g.__koreanSajuTrack = (event, props) => track(event, props, { window: g });
  }
  if (typeof g.koreanSajuRef !== 'function') {
    g.koreanSajuRef = () => {
      const stores = defaultStores(g);
      return { ref: currentRef(stores) || null, firstRef: firstRef(stores) || null };
    };
  }
  const id = ga4MeasurementId(TRACK_CONFIG.ga4Id);
  const doc = env.document || g.document;
  if (id && !g.__koreanSajuGa4Loaded && doc && typeof doc.createElement === 'function') {
    const s = doc.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    const host = doc.head || doc.documentElement;
    if (host && typeof host.appendChild === 'function') host.appendChild(s);
    g.gtag =
      g.gtag ||
      function gtag() {
        g.dataLayer.push(arguments);
      };
    g.gtag('js', new Date());
    g.gtag('config', id, { send_page_view: false });
    g.__koreanSajuGa4Loaded = true;
  }
  return { ga4: !!id };
}
