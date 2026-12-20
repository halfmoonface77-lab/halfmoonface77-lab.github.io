/* SnapTrip Korea — PWA front-end (vanilla JS, no build step)
 *
 * Flow: photos → (live Worker API or built-in demo) → recognized place cards
 *       → nearest-neighbour route timeline → KRW/USD budget → share link (#plan=…)
 *
 * Privacy: photos are read locally (EXIF GPS parsed in exif.js), resized to 768px on
 * a canvas, and only sent when a live API answers. Nothing is uploaded in demo mode.
 */
(function () {
  'use strict';

  var E = window.KPTEngine;
  var ExifReader = window.KPTExif;

  var MAX_PHOTOS = 5;
  var MAX_PLACES = 6;

  /* Free trial + paid Travel Passes (USD, one-time).
   * SnapTrip Korea is not a free tool: the first 3 photos are free, then a pass unlocks more. */
  var TRIAL_PHOTOS = 3;
  var TRIAL_KEY = 'kpt_trial_v1'; // localStorage → { used: n }
  var PASS_KEY = 'kpt_pass_v1'; // localStorage → { tier: 'beta' | pass id, activatedAt }
  var BETA_TIER = 'beta';
  var BETA_PASS_NAME = 'Beta Preview Pass';
  var PASSES = [
    { id: 'pass-3day', days: 3, name: '3-Day Pass', price: '$2.99', photos: 'Up to 15 photos', itinerary: 'Up to 3-day itinerary', usd: 2.99, usdCents: 299, krw: 4500, krwLabel: '₩4,500', photoLimit: 15 },
    { id: 'pass-5day', days: 5, name: '5-Day Pass', price: '$4.99', photos: 'Up to 30 photos', itinerary: 'Up to 5-day itinerary', usd: 4.99, usdCents: 499, krw: 7500, krwLabel: '₩7,500', photoLimit: 30 },
    { id: 'pass-7day', days: 7, name: '7-Day Pass', price: '$6.99', photos: 'Up to 50 photos', itinerary: 'Up to 7-day itinerary', popular: true, usd: 6.99, usdCents: 699, krw: 9900, krwLabel: '₩9,900', photoLimit: 50 },
    { id: 'pass-15day', days: 15, name: '15-Day Pass', price: '$9.99', photos: 'Up to 100 photos', itinerary: 'Up to 15-day itinerary', usd: 9.99, usdCents: 999, krw: 14900, krwLabel: '₩14,900', photoLimit: 100 },
    { id: 'pass-30day', days: 30, name: '30-Day Pass', price: '$14.99', photos: 'Unlimited photos', itinerary: 'Up to 30-day itinerary', usd: 14.99, usdCents: 1499, krw: 21900, krwLabel: '₩21,900', photoLimit: null }
  ];
  var MULTI_DAY_OPTIONS = [3, 5, 7, 15, 30];

  var FX = E ? E.FX_USD_KRW : 1450;
  var PORTONE_SDK_SRC = 'https://cdn.portone.io/v2/browser-sdk.js';
  var STORAGE_KEY = 'kpt_api_base_v1';
  // Built-in live AI endpoint (Cloudflare Worker deployed by the owner). Used whenever the
  // visitor has not saved a custom Worker address; '' (explicit Reset to demo) disables live AI.
  var DEFAULT_API_BASE = 'https://snaptrip-korea-api.halfmoonface77.workers.dev';
  var DEMO_STORAGE_VALUE = 'demo';
  var START_TIME = '09:30';

  var LINKS = {
    kdp: 'https://www.amazon.com/dp/B0HTZFLQZJ',
    kdpFood: 'https://www.amazon.com/dp/B0HV2SHSLX',
    blog: 'https://www.kculture-insider.com/?utm_source=photo_trip&utm_medium=app&utm_campaign=cta_banner'
  };

  var SAMPLES = {
    'seoul-classics': { label: 'Seoul Classics', ids: ['gyeongbokgung', 'bukchon-hanok-village', 'insadong', 'gwangjang-market'] },
    'royal-night': { label: 'Palace & Night View', ids: ['changdeokgung', 'namsan-seoul-tower', 'myeongdong'] },
    'gangnam-skyline': { label: 'Gangnam Skyline', ids: ['starfield-library', 'lotte-world-tower', 'banpo-hangang-park'] },
    'busan-day': { label: 'Busan in a Day', ids: ['gamcheon-culture-village', 'jagalchi-market', 'haeundae-beach', 'gwangalli-beach'] },
    'one-wonder': { label: 'One Photo Wonder', ids: ['gyeongbokgung'] }
  };

  var CATEGORY = {
    royal_palace: { icon: '🏯', label: 'Palace' },
    hanok_village: { icon: '🏘️', label: 'Hanok village' },
    traditional_street: { icon: '🏮', label: 'Traditional street' },
    market: { icon: '🥟', label: 'Market' },
    food_market: { icon: '🐟', label: 'Seafood market' },
    shopping_street: { icon: '🛍️', label: 'Shopping street' },
    observation_deck: { icon: '🌆', label: 'Observation deck' },
    neighborhood: { icon: '🎶', label: 'Neighborhood' },
    cafe_district: { icon: '☕', label: 'Café district' },
    park: { icon: '🌉', label: 'Riverside park' },
    museum: { icon: '🏛️', label: 'Museum' },
    library: { icon: '📚', label: 'Library' },
    beach: { icon: '🏖️', label: 'Beach' },
    village: { icon: '🎨', label: 'Art village' },
    landmark: { icon: '📸', label: 'Landmark' },
    food: { icon: '🍜', label: 'Food' },
    cafe: { icon: '☕', label: 'Café' },
    nature: { icon: '🌲', label: 'Nature' },
    shopping: { icon: '🛍️', label: 'Shopping' },
    temple: { icon: '⛩️', label: 'Temple' },
    theme_park: { icon: '🎢', label: 'Theme park' },
    aquarium: { icon: '🐠', label: 'Aquarium' }
  };
  var CATEGORY_DEFAULT = { icon: '📍', label: 'Place' };

  var CONFIDENCE = {
    high: { label: 'High confidence', cls: 'high' },
    medium: { label: 'Likely match', cls: 'medium' },
    low: { label: 'Low confidence — please check', cls: 'low' }
  };

  var state = {
    spots: [],
    byId: new Map(),
    cityGroups: [],
    searchText: new Map(),
    photos: [],
    places: [],
    mode: 'full_day',
    days: 3,
    trip: null,
    source: 'demo',
    notice: null,
    shared: false,
    apiBase: '',
    apiStatus: 'unknown',
    busy: false,
    photoSeq: 0,
    placeSeq: 0,
    planSeq: 0,
    toastTimer: null,
    installPrompt: null,
    trialUsed: 0,
    activePass: null,
    selectedPassId: 'pass-7day',
    modalCtx: null,
    modalOpen: false,
    pendingAnalysis: false,
    lastFocus: null
  };

  /* ------------------------------------------------------------------ */
  /* Tiny helpers                                                        */
  /* ------------------------------------------------------------------ */

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function wait(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function todayLocal() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function hashString(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h;
  }

  function krwRange(lo, hi) {
    if (lo === hi) return E.formatWon(lo);
    return E.formatWon(lo) + '–' + E.formatNumber(hi);
  }

  function usdRange(lo, hi) {
    if (lo === hi) return '$' + lo;
    return '$' + lo + '–' + hi;
  }

  function categoryInfo(cat) {
    return CATEGORY[cat] || CATEGORY_DEFAULT;
  }

  /** Group spots by city once at boot so 200+ option lists build fast on every render. */
  function groupSpotsByCity(list) {
    var byCity = {};
    var order = [];
    (list || []).forEach(function (s) {
      var city = s.city || 'Other';
      if (!byCity[city]) {
        byCity[city] = [];
        order.push(city);
      }
      byCity[city].push(s);
    });
    return order.map(function (city) {
      return { city: city, spots: byCity[city] };
    });
  }

  /** "Name · 한글명" when the DB has a Korean name, otherwise just the English name. */
  function spotLabel(spot) {
    return spot.name_en + (spot.name_ko ? ' · ' + spot.name_ko : '');
  }

  function isNumber(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function toast(message, kind) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      el.className = 'toast';
    }, 2800);
  }

  function fetchWithTimeout(url, options, ms) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        reject(new Error('timeout'));
      }, ms || 15000);
      fetch(url, options).then(
        function (res) {
          clearTimeout(timer);
          resolve(res);
        },
        function (err) {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  /* ------------------------------------------------------------------ */
  /* API endpoint helpers                                                */
  /* ------------------------------------------------------------------ */

  function normalizeBase(raw) {
    var s = String(raw || '').trim().replace(/\s+/g, '');
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    s = s.replace(/\/+$/, '');
    s = s.replace(/\/api(\/.*)?$/i, '');
    return s;
  }

  function apiUrl(base, path) {
    return (base ? base : '') + path;
  }

  function readApiBase() {
    try {
      var stored = localStorage.getItem(STORAGE_KEY);
      if (stored === null) return DEFAULT_API_BASE; // never configured → built-in live endpoint
      if (stored === DEMO_STORAGE_VALUE) return ''; // explicit Reset to demo → no live AI
      return normalizeBase(stored) || DEFAULT_API_BASE;
    } catch (err) {
      return DEFAULT_API_BASE;
    }
  }

  function writeApiBase(value) {
    try {
      if (value === null) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, value);
    } catch (err) {
      /* storage can be blocked in private mode */
    }
  }

  function setApiStatus(status, text) {
    state.apiStatus = status;
    var el = $('#api-status');
    if (el) el.className = 'api-status ' + status;
    var txt = $('#api-status-text');
    if (txt) txt.textContent = text;
  }

  function probeApi() {
    if (!state.apiBase) {
      // Explicit demo mode: no live API is configured, so nothing is called.
      setApiStatus('demo', 'Demo mode — built-in Korea spot database (no live AI connected).');
      return Promise.resolve();
    }
    setApiStatus('unknown', 'Checking connection…');
    return fetchWithTimeout(apiUrl(state.apiBase, '/api/health'), { method: 'GET' }, 3500)
      .then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (data && data.ok) {
          if (data.gemini_configured) {
            setApiStatus('live', 'Live AI connected — ' + (data.places || state.spots.length || 0) + ' curated places ready.');
          } else {
            setApiStatus('demo', 'API reachable, but no AI key is set — demo mode is active.');
          }
        } else {
          setApiStatus('demo', 'Demo mode — built-in Korea spot database (no live AI connected).');
        }
      })
      .catch(function () {
        setApiStatus('demo', 'Demo mode — built-in Korea spot database (no live AI connected).');
      });
  }

  /* ------------------------------------------------------------------ */
  /* Settings panel                                                      */
  /* ------------------------------------------------------------------ */

  function openSettings() {
    $('#settings-panel').classList.remove('hidden');
    $('#btn-settings').setAttribute('aria-expanded', 'true');
  }

  function closeSettings() {
    $('#settings-panel').classList.add('hidden');
    $('#btn-settings').setAttribute('aria-expanded', 'false');
  }

  function toggleSettings() {
    if ($('#settings-panel').classList.contains('hidden')) openSettings();
    else closeSettings();
  }

  /* ------------------------------------------------------------------ */
  /* Free trial & Travel Pass                                            */
  /* ------------------------------------------------------------------ */

  function findPass(id) {
    for (var i = 0; i < PASSES.length; i++) {
      if (PASSES[i].id === id) return PASSES[i];
    }
    return null;
  }

  function readTrialUsed() {
    try {
      var raw = localStorage.getItem(TRIAL_KEY);
      if (!raw) return 0;
      var data = JSON.parse(raw);
      var n = Number(data && data.used);
      if (!isFinite(n) || n <= 0) return 0;
      return Math.min(TRIAL_PHOTOS, Math.floor(n));
    } catch (err) {
      return 0;
    }
  }

  function writeTrialUsed(n) {
    try {
      localStorage.setItem(TRIAL_KEY, JSON.stringify({ used: n }));
    } catch (err) {
      /* storage can be blocked in private mode — the trial then lasts for this visit only */
    }
  }

  function readActivePass() {
    try {
      var raw = localStorage.getItem(PASS_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || !data.tier) return null;
      if (data.tier === BETA_TIER) {
        return { tier: BETA_TIER, name: BETA_PASS_NAME, activatedAt: data.activatedAt || null, passToken: data.passToken || null };
      }
      var def = findPass(data.tier);
      if (!def) return null;
      return {
        tier: def.id,
        name: def.name,
        days: def.days,
        photoLimit: def.photoLimit,
        itinerary: def.itinerary,
        photosLabel: def.photos,
        activatedAt: data.activatedAt || null,
        passToken: data.passToken || null,
        paymentId: data.paymentId || null,
        provider: data.provider || null,
        expiresAt: data.expiresAt || null
      };
    } catch (err) {
      return null;
    }
  }

  function writeActivePass(tier, extra) {
    try {
      var rec = { tier: tier, activatedAt: new Date().toISOString() };
      if (extra) {
        if (extra.passToken) rec.passToken = extra.passToken;
        if (extra.paymentId) rec.paymentId = extra.paymentId;
        if (extra.provider) rec.provider = extra.provider;
        if (extra.expiresAt) rec.expiresAt = extra.expiresAt;
      }
      localStorage.setItem(PASS_KEY, JSON.stringify(rec));
    } catch (err) {
      /* ignore */
    }
  }

  /** Highest itinerary day count unlocked on this device: 1 without a pass, 30 for beta, pass days for paid tiers. */
  function passDayLimit() {
    if (!state.activePass) return 1;
    if (state.activePass.tier === BETA_TIER) return 30;
    var def = findPass(state.activePass.tier);
    return def ? def.days : 1;
  }

  function passStatusText() {
    var p = state.activePass;
    if (!p) return '';
    if (p.tier === BETA_TIER) return p.name + ' active · Unlimited photos';
    var def = findPass(p.tier);
    if (!def) return p.name + ' active';
    return p.name + ' active · ' + def.photos + ' · ' + def.itinerary;
  }

  function maxPlaces() {
    if (!state.activePass) return MAX_PLACES;
    if (state.activePass.tier === BETA_TIER) return 60;
    var def = findPass(state.activePass.tier);
    return Math.max(MAX_PLACES, Math.min(60, (def ? def.days : 3) * 4));
  }

  function hasPass() {
    return !!state.activePass;
  }

  function trialRemaining() {
    return Math.max(0, TRIAL_PHOTOS - state.trialUsed);
  }

  /** Decide whether a batch of photos may be analyzed on the free trial. */
  function checkTrialGate(count) {
    if (hasPass()) return { ok: true, remaining: trialRemaining() };
    var remaining = trialRemaining();
    if (remaining <= 0) return { ok: false, reason: 'exhausted', remaining: 0, requested: count };
    if (count > remaining) return { ok: false, reason: 'exceeds', remaining: remaining, requested: count };
    return { ok: true, remaining: remaining };
  }

  function consumeTrial(count) {
    if (hasPass()) return;
    state.trialUsed = Math.min(TRIAL_PHOTOS, state.trialUsed + count);
    writeTrialUsed(state.trialUsed);
  }

  function trialDotsHtml(filled, total) {
    var out = [];
    for (var i = 0; i < total; i++) out.push('<span class="trial-dot' + (i < filled ? ' on' : '') + '"></span>');
    return out.join('');
  }

  function renderTrialStatus() {
    var pass = state.activePass;
    var left = trialRemaining();
    var bar = $('#trial-bar');
    var textEl = $('#trial-text');
    var dots = $('#trial-dots');
    var btn = $('#btn-view-passes');
    if (bar && textEl) {
      bar.classList.toggle('trial-unlocked', !!pass);
      bar.classList.toggle('trial-empty', !pass && left === 0);
      bar.setAttribute('data-state', pass ? 'active' : left === 0 ? 'used' : 'trial');
      if (pass) {
        textEl.textContent = passStatusText();
        if (dots) dots.innerHTML = trialDotsHtml(TRIAL_PHOTOS, TRIAL_PHOTOS);
      } else {
        textEl.textContent = 'Free trial: ' + left + ' of ' + TRIAL_PHOTOS + ' photos left';
        if (dots) dots.innerHTML = trialDotsHtml(left, TRIAL_PHOTOS);
      }
      if (btn) {
        btn.classList.toggle('btn-primary', !pass && left === 0);
        btn.classList.toggle('btn-secondary', !!pass || left !== 0);
      }
    }

    var rBar = $('#results-trial');
    var rText = $('#results-trial-text');
    var rDots = $('#results-trial-dots');
    if (rBar && rText) {
      rBar.classList.toggle('trial-unlocked', !!pass);
      rBar.classList.toggle('trial-empty', !pass && left === 0);
      rBar.setAttribute('data-state', pass ? 'active' : left === 0 ? 'used' : 'trial');
      if (pass) {
        rText.textContent = passStatusText();
        if (rDots) rDots.innerHTML = trialDotsHtml(TRIAL_PHOTOS, TRIAL_PHOTOS);
      } else if (left > 0) {
        rText.textContent = (state.shared ? 'Shared plan · ' : 'Free trial result · ') + left + ' of ' + TRIAL_PHOTOS + ' photos left';
        if (rDots) rDots.innerHTML = trialDotsHtml(left, TRIAL_PHOTOS);
      } else {
        rText.textContent = 'Free trial used · 0 of ' + TRIAL_PHOTOS + ' photos left — unlock more photos with a Travel Pass';
        if (rDots) rDots.innerHTML = trialDotsHtml(0, TRIAL_PHOTOS);
      }
    }

    renderSettingsPassStatus();
  }

  function renderSettingsPassStatus() {
    var el = $('#settings-pass-status');
    if (!el) return;
    if (state.activePass) {
      el.textContent = passStatusText() + ' on this device.';
    } else {
      el.textContent = 'Free trial: ' + trialRemaining() + ' of ' + TRIAL_PHOTOS + ' photos left · Travel Passes from $2.99.';
    }
  }

  function resetTrialAndPass() {
    state.trialUsed = 0;
    state.activePass = null;
    state.mode = 'full_day';
    state.days = 3;
    try {
      localStorage.removeItem(TRIAL_KEY);
      localStorage.removeItem(PASS_KEY);
    } catch (err) {
      /* ignore */
    }
    renderTrialStatus();
    var results = $('#screen-results');
    if (results && !results.classList.contains('hidden') && state.trip) {
      rebuildTrip();
      renderResults();
    }
    toast('Trial reset — ' + TRIAL_PHOTOS + ' free photos available again.', 'success');
  }

  function passContextText(ctx) {
    if (ctx && ctx.reason === 'exhausted') {
      return 'You’ve used all ' + TRIAL_PHOTOS + ' free photos. Choose a Travel Pass to keep analyzing photos and unlock full multi-day routes & budgets.';
    }
    if (ctx && ctx.reason === 'exceeds') {
      var left = ctx.remaining;
      return 'Your free trial has ' + left + (left === 1 ? ' photo' : ' photos') + ' left, and you picked ' + ctx.requested + ' photos. ' +
        'Choose a Travel Pass to analyze all ' + ctx.requested + ' photos and unlock full multi-day routes & budgets.';
    }
    if (ctx && ctx.reason === 'multi_day') {
      var pdef = ctx.suggestedPassId ? findPass(ctx.suggestedPassId) : null;
      var passName = pdef ? pdef.name : 'Travel Pass';
      return 'Multi-day itineraries like ' + ctx.requestedDays + ' days are included with the ' + passName + ' and longer Travel Passes. ' +
        'Choose a pass to unlock day-by-day routes and budgets — half-day and 1-day plans stay free.';
    }
    return 'Pick the pass that fits your trip — more photos, full multi-day routes & budgets, and every Travel Pass perk.';
  }

  function renderPassModal() {
    var cards = $('#pass-cards');
    if (!cards) return;
    cards.innerHTML = '';
    PASSES.forEach(function (p) {
      var btn = document.createElement('button');
      btn.type = 'button';
      var selected = p.id === state.selectedPassId;
      btn.className = 'pass-card' + (selected ? ' selected' : '') + (p.popular ? ' popular' : '');
      btn.setAttribute('data-pass', p.id);
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
      btn.innerHTML =
        (p.popular ? '<span class="pass-pop">Most Popular</span>' : '') +
        '<span class="pass-row">' +
          '<span class="pass-name"><span class="pass-check" aria-hidden="true"></span>' + esc(p.name) + '</span>' +
          '<span class="pass-price-wrap"><span class="pass-price">' + esc(p.price) + '</span><span class="pass-price-krw">' + esc(p.krwLabel) + '</span></span>' +
        '</span>' +
        '<span class="pass-meta">' + esc(p.photos + ' · ' + p.itinerary) + '</span>';
      cards.appendChild(btn);
    });
    var ctx = $('#pass-modal-context');
    if (ctx) ctx.textContent = passContextText(state.modalCtx);
    var sel = findPass(state.selectedPassId) || PASSES[0];
    var sum = $('#pass-selected-summary');
    if (sum) {
      sum.innerHTML = 'Selected: <strong>' + esc(sel.name) + '</strong> · ' + esc(sel.price) + ' · ' + esc(sel.krwLabel) + ' · ' + esc(sel.photos + ' · ' + sel.itinerary);
    }
  }

  function selectPass(id) {
    if (!findPass(id) || state.selectedPassId === id) return;
    state.selectedPassId = id;
    renderPassModal();
  }

  function openPassModal(ctx, triggerEl) {
    var modal = $('#pass-modal');
    if (!modal) return;
    state.modalCtx = ctx || null;
    if (ctx && ctx.suggestedPassId && findPass(ctx.suggestedPassId)) state.selectedPassId = ctx.suggestedPassId;
    if (!findPass(state.selectedPassId)) state.selectedPassId = 'pass-7day';
    resetCheckoutUi();
    var notice = $('#beta-notice');
    if (notice) notice.classList.add('hidden');
    var paypal = $('#btn-paypal');
    if (paypal) paypal.setAttribute('aria-expanded', 'false');
    renderPassModal();
    if (modal.classList.contains('hidden')) {
      var active = document.activeElement;
      state.lastFocus = triggerEl || (active && active !== document.body ? active : null);
    }
    modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
    state.modalOpen = true;
    var sheet = $('#pass-sheet');
    if (sheet) {
      sheet.scrollTop = 0;
      if (sheet.focus) {
        try { sheet.focus(); } catch (err) { /* ignore */ }
      }
    }
  }

  function closePassModal() {
    var modal = $('#pass-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    document.body.classList.remove('modal-open');
    state.modalOpen = false;
    state.modalCtx = null;
    state.pendingAnalysis = false;
    var focusEl = state.lastFocus;
    state.lastFocus = null;
    if (focusEl && typeof focusEl.focus === 'function') {
      try { focusEl.focus(); } catch (err) { /* ignore */ }
    }
  }

  function openPassesForUser(ev) {
    state.pendingAnalysis = false;
    openPassModal(null, ev && ev.currentTarget ? ev.currentTarget : null);
  }

  function showBetaCheckoutNotice() {
    setCheckoutBusy(false);
    setCheckoutStatus('');
    var notice = $('#beta-notice');
    if (!notice) return;
    notice.classList.remove('hidden');
    var paypal = $('#btn-paypal');
    if (paypal) paypal.setAttribute('aria-expanded', 'true');
    if (notice.scrollIntoView) {
      try { notice.scrollIntoView({ block: 'nearest' }); } catch (err) { /* ignore */ }
    }
    var betaBtn = $('#btn-beta-pass');
    if (betaBtn && betaBtn.focus) {
      try { betaBtn.focus(); } catch (err) { /* ignore */ }
    }
  }

  function setCheckoutStatus(text, kind) {
    var el = $('#pass-checkout-status');
    if (!el) return;
    if (!text) {
      el.className = 'pass-checkout-status hidden';
      el.textContent = '';
      return;
    }
    el.textContent = text;
    el.className = 'pass-checkout-status' + (kind ? ' ' + kind : '');
  }

  function setCheckoutBusy(busy) {
    var btn = $('#btn-paypal');
    if (!btn) return;
    btn.disabled = !!busy;
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function resetCheckoutUi() {
    setCheckoutBusy(false);
    setCheckoutStatus('');
    var container = $('#portone-paypal-container');
    if (container) {
      container.innerHTML = '';
      container.classList.add('hidden');
      container.setAttribute('aria-hidden', 'true');
    }
  }

  function postJson(url, body, ms) {
    return fetchWithTimeout(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, ms || 12000)
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) { return { res: res, data: data }; });
      });
  }

  var portoneSdkPromise = null;
  function loadPortOneSdk() {
    if (window.PortOne) return Promise.resolve(window.PortOne);
    if (portoneSdkPromise) return portoneSdkPromise;
    portoneSdkPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = PORTONE_SDK_SRC;
      script.async = true;
      script.onload = function () {
        if (window.PortOne) resolve(window.PortOne);
        else { portoneSdkPromise = null; reject(new Error('portone_sdk_unavailable')); }
      };
      script.onerror = function () {
        portoneSdkPromise = null;
        reject(new Error('portone_sdk_failed'));
      };
      document.head.appendChild(script);
    });
    return portoneSdkPromise;
  }

  function startCheckout() {
    var pass = findPass(state.selectedPassId) || PASSES[0];
    var notice = $('#beta-notice');
    if (notice) notice.classList.add('hidden');
    resetCheckoutUi();
    if (!state.apiBase) {
      showBetaCheckoutNotice();
      return;
    }
    setCheckoutBusy(true);
    setCheckoutStatus('Preparing secure checkout…', 'info');
    postJson(apiUrl(state.apiBase, '/api/payments/prepare'), { passId: pass.id }, 10000)
      .then(function (out) {
        var data = out.data;
        if (!out.res.ok || !data || data.ok === false) {
          setCheckoutStatus('');
          showBetaCheckoutNotice();
          return;
        }
        if (!data.configured || !data.storeId || !data.channelKey || !data.paymentId) {
          setCheckoutStatus('');
          showBetaCheckoutNotice();
          return;
        }
        setCheckoutStatus('Opening secure checkout…', 'info');
        return loadPortOneSdk().then(function (PortOne) {
          launchPortOnePayment(PortOne, data, pass);
        });
      })
      .catch(function () {
        setCheckoutStatus('');
        showBetaCheckoutNotice();
      });
  }

  function launchPortOnePayment(PortOne, prep, pass) {
    var request = {
      storeId: prep.storeId,
      channelKey: prep.channelKey,
      paymentId: prep.paymentId,
      orderName: prep.orderName,
      totalAmount: prep.totalAmount,
      currency: prep.currency,
      payMethod: prep.payMethod,
      customData: { passId: prep.passId }
    };
    if (prep.provider === 'paypal_spb') {
      request.uiType = prep.uiType || 'PAYPAL_SPB';
      request.windowType = 'UI';
    }
    var settled = false;
    function onSuccess(resp) {
      if (settled) return;
      settled = true;
      var pid = (resp && (resp.paymentId || resp.id)) || prep.paymentId;
      verifyCheckoutPayment(prep, pid);
    }
    function onFail(err) {
      if (settled) return;
      settled = true;
      setCheckoutBusy(false);
      var msg = err && (err.message || err.msg) ? String(err.message || err.msg).slice(0, 160) : '';
      setCheckoutStatus('Payment was not completed.' + (msg ? ' ' + msg : '') + ' You can close this and try again.', 'error');
    }

    if (prep.provider === 'paypal_spb' && typeof PortOne.loadPaymentUI === 'function') {
      var container = $('#portone-paypal-container');
      if (container) {
        container.classList.remove('hidden');
        container.setAttribute('aria-hidden', 'false');
        container.innerHTML = '';
      }
      try {
        var maybe = PortOne.loadPaymentUI(request, {
          onPaymentSuccess: onSuccess,
          onPaymentFail: onFail
        });
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(function (resp) {
            if (resp && (resp.paymentId || resp.id)) onSuccess(resp);
          }, onFail);
        }
      } catch (err) {
        onFail(err);
      }
      return;
    }

    if (typeof PortOne.requestPayment !== 'function') {
      setCheckoutBusy(false);
      setCheckoutStatus('PortOne checkout is unavailable right now. Please try again.', 'error');
      return;
    }
    Promise.resolve()
      .then(function () { return PortOne.requestPayment(request); })
      .then(function (resp) {
        if (resp && (resp.code || resp.message) && !resp.paymentId) onFail(resp);
        else onSuccess(resp);
      }, onFail);
  }

  function verifyCheckoutPayment(prep, paymentId) {
    setCheckoutStatus('Verifying your payment…', 'info');
    postJson(apiUrl(state.apiBase, '/api/payments/verify'), { paymentId: paymentId, passId: prep.passId }, 12000)
      .then(function (out) {
        var data = out.data;
        if (!out.res.ok || !data || data.ok === false || !data.verified || !data.passToken) {
          setCheckoutBusy(false);
          setCheckoutStatus('We could not verify this payment. If you were charged, please contact support before trying again.', 'error');
          toast('Payment verification failed.', 'error');
          return;
        }
        activatePaidPass(prep.passId, data);
      })
      .catch(function () {
        setCheckoutBusy(false);
        setCheckoutStatus('Could not reach the payment server. Please try again.', 'error');
      });
  }

  function activatePaidPass(tier, data) {
    var def = findPass(tier) || PASSES[0];
    var extra = {
      passToken: data.passToken || null,
      paymentId: data.paymentId || null,
      provider: data.provider || null,
      expiresAt: data.expires_at || null
    };
    writeActivePass(def.id, extra);
    state.activePass = {
      tier: def.id,
      name: def.name,
      days: def.days,
      photoLimit: def.photoLimit,
      itinerary: def.itinerary,
      photosLabel: def.photos,
      activatedAt: new Date().toISOString(),
      passToken: extra.passToken,
      paymentId: extra.paymentId,
      provider: extra.provider,
      expiresAt: extra.expiresAt
    };
    var continuePending = state.pendingAnalysis && state.photos.length > 0;
    closePassModal();
    renderTrialStatus();
    renderModeToggle();
    toast(def.name + ' activated — ' + def.itinerary + ' unlocked on this device.', 'success');
    if (continuePending) analyzePhotos();
  }

  function activateBetaPass(options) {
    var o = options || {};
    writeActivePass(BETA_TIER);
    state.activePass = { tier: BETA_TIER, name: BETA_PASS_NAME, activatedAt: new Date().toISOString() };
    var continuePending = state.pendingAnalysis && state.photos.length > 0;
    closePassModal();
    renderTrialStatus();
    renderModeToggle();
    if (!o.silent) toast('Beta Preview Pass activated — all photos & passes unlocked on this device.', 'success');
    if (continuePending) analyzePhotos();
  }

  function applyUrlParams() {
    try {
      var params = new URLSearchParams(location.search || '');
      var beta = params.get('beta');
      if (beta === '1' || beta === 'beta' || params.get('pass') === 'beta') {
        if (!state.activePass || state.activePass.tier !== BETA_TIER) {
          writeActivePass(BETA_TIER);
          state.activePass = { tier: BETA_TIER, name: BETA_PASS_NAME, activatedAt: new Date().toISOString() };
          toast('Beta Preview Pass activated — all photos & passes unlocked on this device.', 'success');
        }
        // Strip the testing parameter so it is never shared by accident.
        params.delete('beta');
        params.delete('pass');
        var qs = params.toString();
        try {
          history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
        } catch (err2) { /* ignore */ }
      }
    } catch (err) {
      /* URLSearchParams missing in very old browsers — ignore */
    }
  }

  function trapModalFocus(ev) {
    var sheet = $('#pass-sheet');
    if (!sheet) return;
    var items = $$('button', sheet).filter(function (el) {
      return !el.disabled && !(el.closest && el.closest('.hidden'));
    });
    if (!items.length) return;
    var first = items[0];
    var last = items[items.length - 1];
    var active = document.activeElement;
    if (ev.shiftKey && (active === first || active === sheet)) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && active === last) {
      ev.preventDefault();
      first.focus();
    } else if (!sheet.contains(active)) {
      ev.preventDefault();
      first.focus();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Screens                                                             */
  /* ------------------------------------------------------------------ */

  function showScreen(name) {
    var upload = $('#screen-upload');
    var processing = $('#processing');
    var results = $('#screen-results');
    upload.classList.toggle('hidden', name !== 'upload');
    processing.classList.toggle('hidden', name !== 'processing');
    results.classList.toggle('hidden', name !== 'results');
  }

  /* ------------------------------------------------------------------ */
  /* File reading: EXIF + 768px canvas resize                            */
  /* ------------------------------------------------------------------ */

  function resizeImageToDataUrl(file, maxSide, quality) {
    return new Promise(function (resolve) {
      if (!file || typeof URL === 'undefined' || !URL.createObjectURL) {
        resolve(null);
        return;
      }
      var url;
      try {
        url = URL.createObjectURL(file);
      } catch (err) {
        resolve(null);
        return;
      }
      var img = new Image();
      img.onload = function () {
        try {
          var w0 = img.naturalWidth || img.width;
          var h0 = img.naturalHeight || img.height;
          if (!w0 || !h0) {
            URL.revokeObjectURL(url);
            resolve(null);
            return;
          }
          var scale = Math.min(1, maxSide / Math.max(w0, h0));
          var w = Math.max(1, Math.round(w0 * scale));
          var h = Math.max(1, Math.round(h0 * scale));
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext && canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(url);
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          var dataUrl = canvas.toDataURL('image/jpeg', quality);
          URL.revokeObjectURL(url);
          resolve(dataUrl && dataUrl.indexOf('data:image') === 0 ? dataUrl : null);
        } catch (err) {
          try { URL.revokeObjectURL(url); } catch (e) {}
          resolve(null);
        }
      };
      img.onerror = function () {
        try { URL.revokeObjectURL(url); } catch (e) {}
        resolve(null);
      };
      img.src = url;
    });
  }

  function stripDataUrl(dataUrl) {
    var i = String(dataUrl || '').indexOf(',');
    return i === -1 ? String(dataUrl || '') : String(dataUrl).slice(i + 1);
  }

  /* ------------------------------------------------------------------ */
  /* Upload handling                                                     */
  /* ------------------------------------------------------------------ */

  function handleFiles(fileList) {
    if (state.busy) return;
    var files = Array.prototype.slice.call(fileList || []);
    var room = MAX_PHOTOS - state.photos.length;
    if (room <= 0) {
      toast('You can add up to ' + MAX_PHOTOS + ' photos. Remove one to add another.');
      return;
    }
    var images = files.filter(function (f) {
      return (f.type && f.type.indexOf('image/') === 0) || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name || '');
    });
    if (!images.length) {
      toast('Please choose image files (JPG, PNG, WebP…).');
      return;
    }
    if (images.length > room) toast('Up to ' + MAX_PHOTOS + ' photos at once — extra files were skipped.');

    var queue = images.slice(0, room);
    var chain = Promise.resolve();
    queue.forEach(function (file) {
      chain = chain.then(function () {
        var photo = {
          key: 'ph' + (++state.photoSeq),
          name: String(file.name || 'photo').slice(0, 60),
          size: file.size || 0,
          exif: null,
          dataUrl: null,
          error: null
        };
        var readExif = file.arrayBuffer && ExifReader
          ? file.arrayBuffer().then(
              function (buf) {
                try { photo.exif = ExifReader.parse(buf); } catch (e) { photo.exif = null; }
              },
              function () { photo.exif = null; }
            )
          : Promise.resolve();
        return readExif
          .then(function () { return resizeImageToDataUrl(file, 768, 0.8); })
          .then(function (dataUrl) {
            photo.dataUrl = dataUrl;
            if (!dataUrl && !(photo.exif && (photo.exif.gps || photo.exif.takenAt))) {
              photo.error = 'Preview unavailable';
            }
            state.photos.push(photo);
            renderPhotoList();
          });
      });
    });
    chain.then(function () {
      if (state.photos.length) toast(state.photos.length + (state.photos.length === 1 ? ' photo ready' : ' photos ready') + ' · 768px on-device resize');
    });
  }

  function renderPhotoList() {
    var list = $('#photo-list');
    if (!list || !E) return;
    list.innerHTML = '';
    state.photos.forEach(function (photo, idx) {
      var li = document.createElement('li');
      li.className = 'photo-item';
      var thumb = photo.dataUrl
        ? '<img alt="" src="' + esc(photo.dataUrl) + '">'
        : '<span aria-hidden="true">🖼️</span>';
      var gps = photo.exif && photo.exif.gps;
      var meta =
        gps
          ? '<span class="gps-badge ok">📍 GPS</span><span>' + gps.lat.toFixed(4) + ', ' + gps.lng.toFixed(4) + '</span>'
          : '<span class="gps-badge none">No GPS</span><span>identified visually</span>';
      if (photo.exif && photo.exif.takenAt) meta += '<span>· ' + esc(photo.exif.takenAt.slice(0, 16)) + '</span>';
      if (photo.error) meta += '<span>· ' + esc(photo.error) + '</span>';
      li.innerHTML =
        '<div class="photo-thumb">' + thumb + '</div>' +
        '<div class="photo-info">' +
          '<p class="photo-name">Photo ' + (idx + 1) + ' · ' + esc(photo.name) + '</p>' +
          '<p class="photo-meta">' + meta + '</p>' +
        '</div>' +
        '<button class="remove-btn" type="button" data-remove="' + esc(photo.key) + '" aria-label="Remove photo ' + (idx + 1) + '">✕</button>';
      list.appendChild(li);
    });

    var btn = $('#btn-analyze');
    var has = state.photos.length > 0;
    btn.classList.toggle('hidden', !has);
    btn.disabled = !has || state.busy;
  }

  function removePhoto(key) {
    state.photos = state.photos.filter(function (p) { return p.key !== key; });
    renderPhotoList();
  }

  /* ------------------------------------------------------------------ */
  /* Processing overlay                                                  */
  /* ------------------------------------------------------------------ */

  function renderProcessing(steps) {
    $('#processing-title').textContent = 'Analyzing your photo…';
    var list = $('#processing-steps');
    list.innerHTML = '';
    steps.forEach(function (step) {
      var li = document.createElement('li');
      li.innerHTML = '<span class="step-icon" aria-hidden="true"></span><span>' + esc(step) + '</span>';
      list.appendChild(li);
    });
  }

  function markSteps(list, activeIndex) {
    $$('li', list).forEach(function (li, i) {
      li.classList.toggle('done', i < activeIndex);
      li.classList.toggle('active', i === activeIndex);
    });
  }

  function runProcessing(steps, work) {
    state.busy = true;
    renderProcessing(steps);
    showScreen('processing');
    var list = $('#processing-steps');
    var idx = 0;
    markSteps(list, 0);
    var timer = setInterval(function () {
      idx = Math.min(steps.length - 1, idx + 1);
      markSteps(list, idx);
    }, 620);
    var minDuration = wait(Math.max(1100, steps.length * 560));
    var job = Promise.resolve().then(work).then(
      function (v) { return { ok: true, value: v }; },
      function (err) { return { ok: false, error: err }; }
    );
    return Promise.all([minDuration, job]).then(function (results) {
      clearInterval(timer);
      markSteps(list, steps.length);
      state.busy = false;
      return wait(280).then(function () {
        if (!results[1].ok) throw results[1].error;
        return results[1].value;
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Places from spots / analysis                                        */
  /* ------------------------------------------------------------------ */

  function placeFromSpot(spot, opts) {
    var o = opts || {};
    return {
      key: 'place-' + (++state.placeSeq),
      spotId: spot.id,
      name_en: spot.name_en,
      name_ko: spot.name_ko,
      category: spot.category,
      confidence: o.confidence || 'high',
      source: o.source || 'curated_db',
      note: o.note || '',
      alternatives: o.alternatives || [],
      suggestionId: o.suggestionId || null,
      thumbnail: o.thumbnail || null,
      gpsAssisted: !!o.gpsAssisted
    };
  }

  function namesToSpotIds(names, excludeId) {
    var out = [];
    (Array.isArray(names) ? names : []).forEach(function (name) {
      if (typeof name !== 'string') return;
      var s = E.findSpotByName(name, state.spots);
      if (s && s.id !== excludeId && out.indexOf(s.id) === -1) out.push(s.id);
    });
    return out.slice(0, 3);
  }

  function buildPlacesFromLive(data) {
    var photos = (data.photos || []).slice().sort(function (a, b) {
      return (Number(a.index) || 0) - (Number(b.index) || 0);
    });
    return photos.slice(0, MAX_PHOTOS).map(function (p, i) {
      var src = state.photos[i];
      var thumb = src && src.dataUrl ? src.dataUrl : null;
      var spot = p.spot_id ? state.byId.get(p.spot_id) : null;
      if (spot) {
        var place = placeFromSpot(spot, {
          confidence: p.confidence || 'medium',
          source: 'curated_db',
          note: p.notes || '',
          thumbnail: thumb,
          gpsAssisted: !!p.gps_assisted
        });
        place.alternatives = namesToSpotIds(p.alternatives, spot.id);
        return place;
      }
      var suggested = p.suggested_spot_id ? state.byId.get(p.suggested_spot_id) : null;
      var altIds = namesToSpotIds(p.alternatives, suggested ? suggested.id : null);
      if (suggested && altIds.indexOf(suggested.id) === -1) altIds.unshift(suggested.id);
      return {
        key: 'place-' + (++state.placeSeq),
        spotId: null,
        name_en: p.place_name_en || 'Unknown place',
        name_ko: p.place_name_ko || '',
        category: p.category || 'landmark',
        confidence: p.confidence || 'low',
        source: p.source === 'curated_db' && suggested ? 'curated_db' : 'ai_estimate',
        note: p.notes || '',
        alternatives: altIds.slice(0, 3),
        suggestionId: suggested ? suggested.id : null,
        thumbnail: thumb,
        gpsAssisted: !!p.gps_assisted,
        tourInfo: p.tour_info || null
      };
    });
  }

  function matchFilenameToSpot(filename) {
    var base = String(filename || '').replace(/\.[a-z0-9]+$/i, '');
    var n = E.normalizeName(base);
    if (!n || n.length < 2) return null;
    for (var i = 0; i < state.spots.length; i++) {
      var spot = state.spots[i];
      var idN = E.normalizeName(spot.id);
      if (idN.length >= 5 && n.indexOf(idN) !== -1) return spot;
      var en = E.normalizeName(String(spot.name_en).replace(/\(.*?\)/g, ''));
      if (en.length >= 5 && (n.indexOf(en) !== -1 || (en.indexOf(n) !== -1 && n.length >= 6))) return spot;
      var aliases = Array.isArray(spot.aliases) ? spot.aliases : [];
      for (var j = 0; j < aliases.length; j++) {
        var raw = String(aliases[j]);
        var an = E.normalizeName(raw);
        var minLen = /[\uac00-\ud7af]/.test(raw) ? 2 : 4;
        if (an.length >= minLen && n.indexOf(an) !== -1) return spot;
      }
    }
    return null;
  }

  function demoIdentify(photo) {
    var hint = matchFilenameToSpot(photo.name);
    if (hint) {
      return { spot: hint, confidence: 'medium', note: 'Matched from the file name against our demo database.', gpsAssisted: false };
    }
    if (photo.exif && photo.exif.gps) {
      var near = E.nearestSpotByGps(photo.exif.gps.lat, photo.exif.gps.lng, state.spots);
      if (near && near.km <= 0.8) {
        return { spot: near.spot, confidence: 'high', note: 'Matched from the photo’s GPS (' + near.km.toFixed(1) + ' km from the pin).', gpsAssisted: true };
      }
      if (near && near.km <= 5) {
        return { spot: near.spot, confidence: 'medium', note: 'Nearest place to the photo’s GPS (~' + near.km.toFixed(1) + ' km away).', gpsAssisted: true };
      }
      if (near && near.km <= 40) {
        return { spot: near.spot, confidence: 'low', note: 'Closest place to the photo’s GPS — please confirm.', gpsAssisted: true };
      }
    }
    var pool = ['gyeongbokgung', 'bukchon-hanok-village', 'gwangjang-market', 'namsan-seoul-tower', 'myeongdong', 'changdeokgung', 'hongdae', 'starfield-library', 'gamcheon-culture-village', 'haeundae-beach'];
    var h = hashString((photo.name || '') + '|' + (photo.size || 0));
    var pick = state.byId.get(pool[h % pool.length]) || state.spots[h % state.spots.length];
    return { spot: pick, confidence: 'low', note: 'Demo guess — no live AI is connected to look at the photo. Tap Change to pick the right place.', gpsAssisted: false };
  }

  function buildPlacesFromDemo() {
    return state.photos.map(function (photo) {
      var hit = demoIdentify(photo);
      if (!hit || !hit.spot) return null;
      return placeFromSpot(hit.spot, {
        confidence: hit.confidence,
        source: 'demo',
        note: hit.note,
        thumbnail: photo.dataUrl || null,
        gpsAssisted: hit.gpsAssisted
      });
    }).filter(Boolean);
  }

  /* ------------------------------------------------------------------ */
  /* Analysis (live API with local demo fallback)                        */
  /* ------------------------------------------------------------------ */

  function callAnalyzeApi() {
    var images = state.photos.filter(function (p) { return p.dataUrl; }).slice(0, MAX_PHOTOS).map(function (p) {
      var hasExif = p.exif && (p.exif.gps || p.exif.takenAt);
      return {
        data: stripDataUrl(p.dataUrl),
        mime_type: 'image/jpeg',
        exif: hasExif ? { gps: p.exif.gps || null, takenAt: p.exif.takenAt || null } : null
      };
    });
    if (!state.apiBase || !images.length) return Promise.resolve(null); // demo mode sends nothing
    return fetchWithTimeout(
      apiUrl(state.apiBase, '/api/analyze'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: images, locale: 'en', client: 'pwa-1.0' })
      },
      32000
    )
      .then(function (res) {
        if (!res.ok) return null;
        return res.json();
      })
      .then(function (data) {
        if (!data || data.ok === false || !Array.isArray(data.photos) || !data.photos.length) return null;
        return data;
      })
      .catch(function () {
        return null;
      });
  }

  function analyzePhotos() {
    if (state.busy || !state.photos.length) return Promise.resolve();
    var gate = checkTrialGate(state.photos.length);
    if (!gate.ok) {
      // Free trial used up or too many photos for it — show the 5 Travel Passes instead.
      state.pendingAnalysis = true;
      openPassModal({ reason: gate.reason, remaining: gate.remaining, requested: gate.requested }, $('#btn-analyze'));
      return Promise.resolve();
    }
    state.pendingAnalysis = false;
    consumeTrial(state.photos.length);
    renderTrialStatus();
    var steps = [
      'Reading photo info & EXIF GPS…',
      'Identifying spot…',
      'Estimating costs…',
      'Building route…'
    ];
    return runProcessing(steps, function () {
      return callAnalyzeApi().then(function (live) {
        if (live) {
          state.source = 'live';
          state.places = buildPlacesFromLive(live);
          state.notice = {
            type: 'info',
            text: 'Live AI analysis complete. Admission fees, meal averages and opening hours come from our curated Korea database — tap Change if any place looks wrong.'
          };
        } else {
          state.source = 'demo';
          state.places = buildPlacesFromDemo();
          state.notice = {
            type: 'demo',
            text: state.apiBase
              ? 'Demo mode: Live AI could not be reached — your uploaded photo was not analyzed visually. Pick the right spot below or check your Worker in ⚙️ Settings.'
              : 'Demo mode: Live AI is not connected yet — your uploaded photo was not analyzed visually. Pick the right spot below or connect your Worker in ⚙️ Settings.'
          };
        }
        state.shared = false;
        state.mode = 'full_day';
      });
    }).then(function () {
      finishAnalysis();
      if (!selectedSpots().length) toast('Pick a place for each photo to build your route.');
    });
  }

  function startSample(key) {
    if (state.busy) return Promise.resolve();
    var sample = SAMPLES[key] || SAMPLES['seoul-classics'];
    var ids = sample.ids.filter(function (id) { return state.byId.has(id); });
    if (!ids.length) {
      toast('Sample data is unavailable right now.');
      return Promise.resolve();
    }
    var steps = [
      'Reading photo metadata (sample set)…',
      'Identifying spot…',
      'Estimating costs…',
      'Building route…'
    ];
    return runProcessing(steps, function () {
      return wait(300).then(function () {
        state.places = ids.map(function (id, i) {
          var spot = state.byId.get(id);
          var place = placeFromSpot(spot, {
            confidence: 'high',
            source: 'sample',
            note: 'Sample photo — “' + sample.label + '” set.',
            thumbnail: null
          });
          place.sampleIndex = i;
          return place;
        });
        state.source = 'sample';
        state.shared = false;
        state.mode = 'full_day';
        state.notice = {
          type: 'info',
          text: 'Demo sample — the “' + sample.label + '” photos were identified from our Korea spot database. Swap any place, add a stop, or switch between half-day and full-day below.'
        };
      });
    }).then(function () {
      finishAnalysis();
    });
  }

  function finishAnalysis() {
    rebuildTrip();
    renderResults();
    renderTrialStatus();
    showScreen('results');
    try { window.scrollTo(0, 0); } catch (err) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /* Trip building + share hash                                          */
  /* ------------------------------------------------------------------ */

  function selectedSpots() {
    var seen = {};
    var list = [];
    state.places.forEach(function (p) {
      if (p.spotId && state.byId.has(p.spotId) && !seen[p.spotId]) {
        seen[p.spotId] = true;
        list.push(state.byId.get(p.spotId));
      }
    });
    return list;
  }

  function encodePlanToken(ids, mode, days) {
    var payload = { v: 1, m: mode === 'half_day' ? 'h' : mode === 'multi_day' ? 'm' : 'f', s: ids };
    if (mode === 'multi_day') payload.d = days || 3;
    var json = JSON.stringify(payload);
    var bytes = new TextEncoder().encode(json);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodePlanToken(token) {
    var b64 = String(token).replace(/-/g, '+').replace(/_/g, '/');
    var pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    var bin = atob(b64 + pad);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function clearHash() {
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch (err) { /* ignore */ }
  }

  function updateHash() {
    var ids = selectedSpots().map(function (s) { return s.id; });
    if (!ids.length) {
      clearHash();
      return;
    }
    try {
      history.replaceState(null, '', location.pathname + location.search + '#plan=' + encodePlanToken(ids, state.mode, state.days));
    } catch (err) { /* ignore */ }
  }

  function buildShareUrl() {
    var ids = selectedSpots().map(function (s) { return s.id; });
    return location.origin + location.pathname + location.search + '#plan=' + encodePlanToken(ids, state.mode, state.days);
  }

  function rebuildTrip() {
    var spots = selectedSpots();
    if (!spots.length || !E) {
      state.trip = null;
    } else {
      var opts = { mode: state.mode, startTime: START_TIME, date: todayLocal(), fxRate: FX };
      if (state.mode === 'multi_day') opts.days = state.days;
      state.trip = E.buildTrip(spots, opts);
    }
    updateHash();
    var seq = ++state.planSeq;
    // Live mode: let the Worker's /api/plan compute the authoritative route + budget,
    // keeping the local engine result on screen until (or unless) it answers.
    if (state.source === 'live' && spots.length) syncPlanWithApi(seq);
  }

  function syncPlanWithApi(seq) {
    var body = {
      spot_ids: selectedSpots().map(function (s) { return s.id; }),
      mode: state.mode,
      start_time: START_TIME,
      date: todayLocal(),
      fx_rate: FX
    };
    if (state.mode === 'multi_day') body.days = state.days;
    fetchWithTimeout(
      apiUrl(state.apiBase, '/api/plan'),
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
      15000
    )
      .then(function (res) {
        return res.ok ? res.json() : null;
      })
      .then(function (data) {
        if (!data || data.ok === false || !data.plan || !data.budget) return;
        if (seq !== state.planSeq) return; // a newer edit already replaced this plan
        // Older Worker builds ignore `days` and answer with a 1-day plan — keep the local multi-day itinerary.
        if (state.mode === 'multi_day' && data.plan.mode !== 'multi_day') return;
        state.trip = { plan: data.plan, budget: data.budget };
        renderTimeline();
        renderBudget();
      })
      .catch(function () {
        /* keep the locally computed plan when the Worker is unreachable */
      });
  }

  /* ------------------------------------------------------------------ */
  /* Rendering: banner, cards, timeline, budget                          */
  /* ------------------------------------------------------------------ */

  function renderBanner() {
    var el = $('#results-banner');
    if (!state.notice) {
      el.className = 'notice hidden';
      el.textContent = '';
      return;
    }
    el.className = 'notice ' + (state.notice.type || 'info');
    el.textContent = state.notice.text;
  }

  function renderModeToggle() {
    $$('#mode-toggle .mode-btn').forEach(function (btn) {
      var active = btn.getAttribute('data-mode') === state.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    var row = $('#multi-day-row');
    var limit = passDayLimit();
    if (row) {
      row.innerHTML = '';
      MULTI_DAY_OPTIONS.forEach(function (d) {
        var unlocked = limit >= d;
        var active = state.mode === 'multi_day' && state.days === d;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mode-btn mode-btn-day' + (active ? ' active' : '') + (unlocked ? '' : ' locked');
        btn.setAttribute('data-mode', 'multi_day');
        btn.setAttribute('data-days', String(d));
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.innerHTML = '<span aria-hidden="true">' + (unlocked ? '🗓️' : '🔒') + '</span> ' + d + '-Day';
        row.appendChild(btn);
      });
    }
    var hint = $('#multi-day-hint');
    if (hint) {
      if (!state.activePass) hint.textContent = '3 to 30-day itineraries are included with a Travel Pass — tap a day count to see passes.';
      else if (state.activePass.tier === BETA_TIER) hint.textContent = 'Beta Preview Pass · 3 to 30-day itineraries unlocked on this device.';
      else hint.textContent = state.activePass.name + ' · multi-day itineraries up to ' + limit + ' days.';
    }
  }

  function optionListHtml(selectedId, placeholder, query, excludeIds) {
    var parts = [];
    if (placeholder) parts.push('<option value="">' + esc(placeholder) + '</option>');
    var tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    var limit = tokens.length ? 200 : 0;
    var shown = 0;
    var truncated = false;
    (state.cityGroups || []).forEach(function (group) {
      var matches = group.spots.filter(function (s) {
        if (excludeIds && excludeIds[s.id]) return false;
        if (!tokens.length) return true;
        var hay = state.searchText.get(s.id) || ((s.name_en || '') + ' ' + (s.name_ko || '') + ' ' + (s.city || '') + ' ' + (s.category || '')).toLowerCase();
        for (var i = 0; i < tokens.length; i++) {
          if (hay.indexOf(tokens[i]) === -1) return false;
        }
        return true;
      });
      if (selectedId && tokens.length && state.byId.has(selectedId) && !matches.some(function (s) { return s.id === selectedId; })) {
        var selectedSpot = state.byId.get(selectedId);
        if (selectedSpot && (selectedSpot.city || 'Other') === group.city && !(excludeIds && excludeIds[selectedId])) {
          matches = [selectedSpot].concat(matches);
        }
      }
      if (!matches.length) return;
      if (limit && shown >= limit) { truncated = true; return; }
      var slice = limit ? matches.slice(0, limit - shown) : matches;
      if (slice.length < matches.length) truncated = true;
      shown += slice.length;
      parts.push('<optgroup label="' + esc(group.city) + '">');
      slice.forEach(function (s) {
        parts.push('<option value="' + esc(s.id) + '"' + (s.id === selectedId ? ' selected' : '') + '>' + esc(spotLabel(s)) + '</option>');
      });
      parts.push('</optgroup>');
    });
    if (tokens.length && truncated) parts.push('<option value="" disabled>… type more to narrow (' + state.spots.length + ' places in total)</option>');
    return parts.join('');
  }

  function sourceBadge(source) {
    if (source === 'sample') return '<span class="badge badge-src demo">Sample photo</span>';
    if (source === 'demo') return '<span class="badge badge-src demo">Demo match</span>';
    if (source === 'ai_estimate') return '<span class="badge badge-src">AI estimate</span>';
    if (source === 'shared') return '<span class="badge badge-src">Shared plan</span>';
    return '<span class="badge badge-src">Curated DB</span>';
  }

  function buildPlaceCard(place, index) {
    var spot = place.spotId ? state.byId.get(place.spotId) : null;
    var cat = categoryInfo(place.category);
    var conf = CONFIDENCE[place.confidence] || CONFIDENCE.medium;

    var thumb = place.thumbnail
      ? '<img alt="" src="' + esc(place.thumbnail) + '">'
      : '<span aria-hidden="true">' + cat.icon + '</span>';

    var badges =
      '<span class="badge badge-num">' + (index + 1) + '</span>' +
      '<span class="badge badge-cat">' + esc(cat.icon + ' ' + cat.label) + '</span>' +
      '<span class="badge badge-conf ' + conf.cls + '">' + esc(conf.label) + '</span>' +
      sourceBadge(place.source) +
      (place.gpsAssisted ? '<span class="badge badge-src">GPS-assisted</span>' : '');

    var meta = '';
    if (spot) {
      // null in the seed DB means "not listed in the source book" — show only what is known.
      var metaParts = [];
      if (isNumber(spot.admission_krw)) {
        metaParts.push('<span class="meta-item meta-admission">🎫 ' + (spot.admission_krw > 0 ? E.formatWon(spot.admission_krw) : 'Free') + '</span>');
      }
      if (isNumber(spot.avg_food_krw) && spot.avg_food_krw > 0) {
        metaParts.push('<span class="meta-item meta-meal">🍜 meal ~' + E.formatWon(spot.avg_food_krw) + '</span>');
      }
      if (isNumber(spot.duration_min)) {
        metaParts.push('<span class="meta-item meta-duration">⏱ ' + spot.duration_min + ' min</span>');
      } else {
        metaParts.push('<span class="meta-item meta-duration">⏱ ~60 min (est.)</span>');
      }
      meta = '<p class="place-meta">' + metaParts.join('') + '</p>';
    }

    var note = place.note ? '<p class="place-note">' + esc(place.note) + '</p>' : '';
    var notInDb = !spot
      ? '<p class="place-tip"><strong>Not in our route database yet.</strong> Choose the closest place below to add it to your route and budget.</p>'
      : '';
    var tour = place.tourInfo;
    var tourHtml = '';
    if (tour) {
      var tourHead = '<p class="tour-info-head">🗺️ Korea Tourism Organization TourAPI</p>';
      var tourMetaBits = [];
      if (tour.title) tourMetaBits.push('<strong>' + esc(tour.title) + '</strong>');
      if (tour.address) tourMetaBits.push('📍 ' + esc(tour.address));
      if (tour.lat != null && tour.lng != null && isNumber(Number(tour.lat)) && isNumber(Number(tour.lng))) {
        tourMetaBits.push('🧭 ' + Number(tour.lat).toFixed(4) + ', ' + Number(tour.lng).toFixed(4));
      }
      tourHtml = '<div class="tour-info">' + tourHead +
        (tourMetaBits.length ? '<p class="tour-info-meta">' + tourMetaBits.join(' · ') + '</p>' : '') +
        (tour.overview ? '<p class="tour-info-overview">' + esc(String(tour.overview).slice(0, 260)) + '</p>' : '') +
        '</div>';
    }
    var tip = spot && spot.tips_en ? '<p class="place-tip"><strong>Tip:</strong> ' + esc(spot.tips_en) + '</p>' : '';

    var altIds = (place.alternatives || []).filter(function (id) { return id !== place.spotId && state.byId.has(id); });
    if (!spot && place.suggestionId && state.byId.has(place.suggestionId) && altIds.indexOf(place.suggestionId) === -1) {
      altIds.unshift(place.suggestionId);
    }
    var altHtml = '';
    if (altIds.length) {
      altHtml =
        '<div class="alt-row"><span>' + (spot ? 'Not this one? Try:' : 'Did you mean:') + '</span>' +
        altIds.map(function (id) {
          var s = state.byId.get(id);
          return '<button type="button" class="chip alt-chip" data-key="' + esc(place.key) + '" data-spot="' + esc(id) + '">' + esc(s.name_en) + '</button>';
        }).join('') +
        '</div>';
    }

    var guide = spot && spot.blog_url
      ? '<a class="btn btn-small btn-outline" href="' + esc(spot.blog_url) + '" target="_blank" rel="noopener noreferrer">📖 Read the Guide</a>'
      : '';

    var article = document.createElement('article');
    article.className = 'place-card conf-' + conf.cls;
    article.setAttribute('data-key', place.key);
    article.innerHTML =
      '<div class="place-thumb">' + thumb + '</div>' +
      '<div class="place-body">' +
        '<div class="place-badges">' + badges + '</div>' +
        '<h4 class="place-name">' + esc(place.name_en) + (place.name_ko ? '<span class="ko">' + esc(place.name_ko) + '</span>' : '') + '</h4>' +
        note + meta + notInDb + tourHtml + tip +
        '<div class="place-actions">' +
          '<div class="swap-wrap">' +
            '<label for="swap-' + esc(place.key) + '">Change place</label>' +
            '<input id="filter-' + esc(place.key) + '" class="place-filter text-input" type="search" data-key="' + esc(place.key) + '" placeholder="🔍 Filter ' + state.spots.length + ' places…" aria-label="Filter places for this card" autocomplete="off">' +
            '<select id="swap-' + esc(place.key) + '" class="select swap-select" data-key="' + esc(place.key) + '">' +
              optionListHtml(place.spotId || '', place.spotId ? '' : '— Choose a place —') +
            '</select>' +
          '</div>' +
          guide +
        '</div>' +
        altHtml +
      '</div>';
    return article;
  }

  function renderPlaceCards() {
    var wrap = $('#place-cards');
    wrap.innerHTML = '';
    if (!state.places.length) {
      wrap.innerHTML = '<div class="empty-state">No places to show yet.</div>';
    } else {
      state.places.forEach(function (place, i) {
        wrap.appendChild(buildPlaceCard(place, i));
      });
    }
    var n = state.places.length;
    $('#places-count').textContent = n + (n === 1 ? ' place' : ' places');
  }

  function renderAddPlace() {
    var sel = $('#add-place');
    if (!sel) return;
    var used = {};
    selectedSpots().forEach(function (s) { used[s.id] = true; });
    var searchEl = $('#add-place-search');
    sel.innerHTML = optionListHtml('', 'Select a place to add…', searchEl ? searchEl.value : '', used);
    sel.disabled = state.places.length >= maxPlaces();
  }

  function applyCardFilter(input) {
    var key = input.getAttribute('data-key');
    var card = input.closest ? input.closest('.place-card') : null;
    if (!card) return;
    var sel = card.querySelector('select.swap-select');
    if (!sel) return;
    var place = null;
    for (var i = 0; i < state.places.length; i++) {
      if (state.places[i].key === key) { place = state.places[i]; break; }
    }
    var current = place ? (place.spotId || '') : sel.value;
    sel.innerHTML = optionListHtml(current, current ? '' : '— Choose a place —', input.value);
    if (current) sel.value = current;
  }

  function legHtml(leg) {
    var li = document.createElement('li');
    li.className = 'tl-leg';
    var icon = leg.mode === 'walk' ? '🚶' : leg.mode === 'ktx' ? '🚄' : leg.mode === 'bus' ? '🚌' : leg.mode === 'unknown' ? '❓' : '🚇';
    var fare = leg.mode === 'unknown' ? '' : leg.fare_krw > 0 ? E.formatWon(leg.fare_krw) : 'Free';
    var taxi = leg.taxi_krw
      ? '<span class="taxi-alt-line">🚕 Taxi instead: <strong>~' + E.formatWon(leg.taxi_krw) + '</strong> · ' + leg.taxi_minutes + ' min</span>'
      : '';
    var wait = leg.wait_min ? '<span>⏳ Opens later — wait about ' + leg.wait_min + ' min</span>' : '';
    var distance = '';
    if (isNumber(leg.distance_km)) {
      distance = '<span class="taxi-alt-line">📏 ' + leg.distance_km + ' km apart' + wait + '</span>';
    } else if (wait) {
      distance = '<span class="taxi-alt-line">' + wait + '</span>';
    }
    var timeLabel = leg.minutes > 0 ? leg.minutes + ' min' : '—';
    li.innerHTML =
      '<div class="tl-time">' + timeLabel + '</div>' +
      '<div class="tl-dot" aria-hidden="true"></div>' +
      '<div class="tl-card">' +
        '<div class="tl-head"><strong>' + icon + ' ' + esc(leg.label) + '</strong><span class="cost tl-fare">' + fare + '</span></div>' +
        '<p class="tl-meta">' +
          '<span>' + esc(leg.detail) + '</span>' +
          distance +
          taxi +
        '</p>' +
      '</div>';
    return li;
  }

  function stopHtml(stop) {
    var li = document.createElement('li');
    li.className = 'tl-stop';
    var admission = isNumber(stop.admission_krw)
      ? (stop.admission_krw > 0 ? E.formatWon(stop.admission_krw) : 'Free entry')
      : 'Admission not listed';
    var hours = stop.open_hours ? ' · 🕘 ' + esc(stop.open_hours) : '';
    var station = stop.nearest_station ? '<span>📍 ' + esc(stop.nearest_station) + '</span>' : '';
    li.innerHTML =
      '<div class="tl-time">' + stop.arrive + '<small>to ' + stop.leave + '</small></div>' +
      '<div class="tl-dot" aria-hidden="true"></div>' +
      '<div class="tl-card">' +
        '<div class="tl-head">' +
          '<strong>' + stop.order + '. ' + esc(stop.name_en) + (stop.name_ko ? '<span class="ko">' + esc(stop.name_ko) + '</span>' : '') + '</strong>' +
          '<span class="tl-pill">' + stop.duration_min + ' min</span>' +
        '</div>' +
        '<p class="tl-meta">' +
          '<span class="tl-cost-line">🎫 <strong class="tl-admission">' + admission + '</strong>' + hours + '</span>' +
          station +
          (stop.best_time_en ? '<span>⭐ Best: ' + esc(stop.best_time_en) + '</span>' : '') +
        '</p>' +
        (stop.warning ? '<p class="tl-warning">⚠️ ' + esc(stop.warning) + '</p>' : '') +
      '</div>';
    return li;
  }

  function dayDateLabel(dateStr) {
    if (!dateStr) return '';
    var d = new Date(dateStr + 'T12:00:00');
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }

  function renderMultiDayTimeline(tl, plan) {
    $('#route-summary').textContent =
      plan.day_count + '-day itinerary · ' + plan.total_stops + (plan.total_stops === 1 ? ' stop' : ' stops') +
      ' · ' + plan.active_days + (plan.active_days === 1 ? ' active day' : ' active days');
    var firstDate = plan.days.length && plan.days[0].date ? plan.days[0].date : null;
    var lastDate = plan.days.length && plan.days[plan.days.length - 1].date ? plan.days[plan.days.length - 1].date : null;
    $('#route-date-note').textContent = firstDate
      ? 'Planned for ' + dayDateLabel(firstDate) + (lastDate && lastDate !== firstDate ? ' – ' + dayDateLabel(lastDate) : '') + ' — opening-day warnings use each day’s date.'
      : '';

    plan.days.forEach(function (day) {
      var head = document.createElement('li');
      head.className = 'tl-day-head' + (day.empty ? ' empty' : '');
      var dayLabel = 'Day ' + day.day + (day.date ? ' · ' + dayDateLabel(day.date) : '');
      var cityText = day.cities && day.cities.length ? day.cities.join(' → ') : 'Free day';
      var costLine = day.empty ? '' : krwRange(day.budget.total.krw_low, day.budget.total.krw_high) + ' · ≈ ' + usdRange(day.budget.total.usd_low, day.budget.total.usd_high);
      head.innerHTML =
        '<div class="tl-day-badge">' + esc(dayLabel) + '</div>' +
        '<div class="tl-day-info"><strong>' + esc(cityText) + '</strong><span>' + esc(day.summary) + '</span></div>' +
        (costLine ? '<div class="tl-day-cost">' + esc(costLine) + '</div>' : '');
      tl.appendChild(head);
      if (day.empty) return;
      day.stops.forEach(function (stop) {
        if (stop.leg) tl.appendChild(legHtml(stop.leg));
        tl.appendChild(stopHtml(stop));
      });
      if (day.skipped_spot_ids && day.skipped_spot_ids.length) {
        var note = document.createElement('li');
        note.className = 'empty-state';
        note.textContent = 'Day ' + day.day + ' fits ' + day.stops.length + ' of ' + (day.stops.length + day.skipped_spot_ids.length) + ' places.';
        tl.appendChild(note);
      }
    });
  }

  function renderTimeline() {
    var tl = $('#timeline');
    tl.innerHTML = '';
    var trip = state.trip;
    if (!trip || !trip.plan.stops.length) {
      tl.innerHTML = '<li class="empty-state">Choose at least one place to see your route.</li>';
      $('#route-summary').textContent = '';
      $('#route-date-note').textContent = '';
      return;
    }
    var plan = trip.plan;
    if (plan.mode === 'multi_day') {
      renderMultiDayTimeline(tl, plan);
      return;
    }
    $('#route-summary').textContent =
      (plan.mode === 'half_day' ? 'Half-day' : 'Full day') + ' · ' + plan.start_time + '–' + plan.end_time +
      ' · ' + plan.stops.length + (plan.stops.length === 1 ? ' stop' : ' stops');
    var dateObj = new Date(todayLocal() + 'T12:00:00');
    $('#route-date-note').textContent =
      'Planned for ' + dateObj.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) +
      ' — opening-day warnings use this date.';

    plan.stops.forEach(function (stop) {
      if (stop.leg) tl.appendChild(legHtml(stop.leg));
      tl.appendChild(stopHtml(stop));
    });

    if (plan.skipped_spot_ids && plan.skipped_spot_ids.length) {
      var li = document.createElement('li');
      li.className = 'empty-state';
      li.textContent = 'Half-day plans fit ' + plan.stops.length + ' of your ' + (plan.stops.length + plan.skipped_spot_ids.length) +
        ' places — switch to Full day to include the rest.';
      tl.appendChild(li);
    }
  }

  function renderBudget() {
    var body = $('#budget-body');
    body.innerHTML = '';
    var trip = state.trip;
    if (!trip || !trip.budget.rows.length) {
      body.innerHTML = '<tr><td colspan="3" class="empty-state">Add a place to see the budget.</td></tr>';
      $('#taxi-alt').textContent = '';
      $('#budget-note').textContent = '';
      return;
    }
    var b = trip.budget;
    var plan = trip.plan;
    if (plan && plan.mode === 'multi_day') {
      plan.days.forEach(function (day) {
        if (day.empty) return;
        var trd = document.createElement('tr');
        trd.className = 'budget-day-row';
        trd.innerHTML =
          '<th scope="row">Day ' + day.day + (day.cities.length ? ' · ' + esc(day.cities.join(' → ')) : '') +
            '<small>' + day.stops.length + (day.stops.length === 1 ? ' stop' : ' stops') + ' · ' + esc(day.start_time + '–' + day.end_time) + '</small></th>' +
          '<td class="num">' + krwRange(day.budget.total.krw_low, day.budget.total.krw_high) + '</td>' +
          '<td class="num">' + usdRange(day.budget.total.usd_low, day.budget.total.usd_high) + '</td>';
        body.appendChild(trd);
      });
      var sep = document.createElement('tr');
      sep.className = 'budget-combined-row';
      sep.innerHTML = '<th colspan="3">All ' + plan.day_count + ' days combined (per person)</th>';
      body.appendChild(sep);
    }
    b.rows.forEach(function (row) {
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<th scope="row">' + esc(row.label) + '<small>' + esc(row.basis) + '</small></th>' +
        '<td class="num">' + krwRange(row.krw_low, row.krw_high) + '</td>' +
        '<td class="num">' + usdRange(row.usd_low, row.usd_high) + '</td>';
      body.appendChild(tr);
    });
    var totalTr = document.createElement('tr');
    totalTr.className = 'total';
    totalTr.innerHTML =
      '<th scope="row">Total per person<small>' + (plan && plan.mode === 'multi_day' ? plan.day_count + ' days · ' : 'Estimate range · ') + b.rows.length + ' items</small></th>' +
      '<td class="num">' + krwRange(b.total.krw_low, b.total.krw_high) + '</td>' +
      '<td class="num usd">' + usdRange(b.total.usd_low, b.total.usd_high) + '</td>';
    body.appendChild(totalTr);

    $('#taxi-alt').textContent = b.taxi_alternative_krw
      ? '🚕 Taxi for every leg instead: about ' + E.formatWon(b.taxi_alternative_krw) + ' (daytime meter, before the 22:00 night surcharge).'
      : '';
    $('#budget-note').textContent =
      '1 USD ≈ ₩' + E.formatNumber(b.fx_rate) + ' · Seoul subway ₩1,550 / bus ₩1,500 · Busan metro ₩1,600 · Taxi base ₩4,800 (first 1.6 km) · Estimates only — prices checked Dec 2026. Estimated from 2026 visitor data. Actual prices and hours may vary.';
  }

  function renderResults() {
    renderBanner();
    renderModeToggle();
    renderPlaceCards();
    renderAddPlace();
    renderTimeline();
    renderBudget();
  }

  /* ------------------------------------------------------------------ */
  /* Place editing                                                       */
  /* ------------------------------------------------------------------ */

  function setPlaceSpot(key, spotId) {
    var place = null;
    for (var i = 0; i < state.places.length; i++) {
      if (state.places[i].key === key) { place = state.places[i]; break; }
    }
    if (!place) return;
    if (!spotId) {
      place.spotId = null;
    } else {
      var spot = state.byId.get(spotId);
      if (!spot) return;
      place.spotId = spot.id;
      place.name_en = spot.name_en;
      place.name_ko = spot.name_ko;
      place.category = spot.category;
      place.source = 'curated_db';
      place.confidence = 'high';
      place.note = 'Chosen by you.';
      place.suggestionId = null;
      place.alternatives = [];
      place.tourInfo = null;
    }
    rebuildTrip();
    renderResults();
  }

  function addPlace(spotId) {
    var spot = state.byId.get(spotId);
    if (!spot) return;
    if (state.places.length >= maxPlaces()) {
      toast('You can plan up to ' + maxPlaces() + ' places at once' + (hasPass() ? ' with your Travel Pass.' : ' — a Travel Pass unlocks multi-day routes with more places.'));
      return;
    }
    var exists = state.places.some(function (p) { return p.spotId === spot.id; });
    if (exists) {
      toast('That place is already on your route.');
      return;
    }
    state.places.push(placeFromSpot(spot, { confidence: 'high', source: 'curated_db', note: 'Added by you.' }));
    rebuildTrip();
    renderResults();
    toast(spot.name_en + ' added to your route');
  }

  function suggestedPassForDays(days) {
    for (var i = 0; i < PASSES.length; i++) {
      if (PASSES[i].days >= days) return PASSES[i];
    }
    return PASSES[PASSES.length - 1];
  }

  function handleModeClick(ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('.mode-btn') : null;
    if (!btn) return;
    setMode(btn.getAttribute('data-mode'), btn.getAttribute('data-days'), btn);
  }

  function setMode(mode, days, triggerEl) {
    if (mode === 'multi_day') {
      var d = parseInt(days, 10) || 3;
      if (passDayLimit() < d) {
        var suggested = suggestedPassForDays(d);
        if (suggested) state.selectedPassId = suggested.id;
        openPassModal({ reason: 'multi_day', requestedDays: d, suggestedPassId: suggested ? suggested.id : null }, triggerEl || null);
        return;
      }
      if (state.mode === 'multi_day' && state.days === d) return;
      state.mode = 'multi_day';
      state.days = d;
    } else {
      if (mode !== 'half_day' && mode !== 'full_day') return;
      if (state.mode === mode) return;
      state.mode = mode;
    }
    rebuildTrip();
    renderResults();
  }

  /* ------------------------------------------------------------------ */
  /* Share / copy                                                        */
  /* ------------------------------------------------------------------ */

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return legacyCopy(text); }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand && document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (err) {
      return false;
    }
  }

  function copyShare() {
    if (!selectedSpots().length) {
      toast('Add at least one place to share a plan.');
      return;
    }
    codeCopy(buildShareUrl(), 'Link copied! Paste it to share your plan.');
  }

  function codeCopy(text, successMessage) {
    copyText(text).then(function (ok) {
      if (ok) toast(successMessage, 'success');
      else toast('Couldn’t copy automatically — please copy from your browser’s share menu.', 'error');
    });
  }

  function appendStopLines(lines, stop) {
    if (stop.leg) {
      var fare = stop.leg.fare_krw > 0 ? E.formatWon(stop.leg.fare_krw) : 'free';
      lines.push('   ↳ ' + (stop.leg.interday ? '[Next day transfer] ' : '') + stop.leg.label + ' · ' + stop.leg.minutes + ' min · ' + fare +
        (stop.leg.taxi_krw ? ' (taxi ~' + E.formatWon(stop.leg.taxi_krw) + ')' : '') + ' · ' + stop.leg.detail);
    }
    lines.push(stop.order + '. ' + stop.arrive + '–' + stop.leave + '  ' + stop.name_en + (stop.name_ko ? ' (' + stop.name_ko + ')' : '') +
      ' · ' + (isNumber(stop.admission_krw) ? (stop.admission_krw > 0 ? E.formatWon(stop.admission_krw) : 'Free') : 'Admission not listed') +
      (stop.warning ? ' · ⚠ ' + stop.warning : ''));
    if (stop.nearest_station) lines.push('   📍 ' + stop.nearest_station);
  }

  function buildNotesText() {
    var trip = state.trip;
    if (!trip || !trip.plan.stops.length) return '';
    var plan = trip.plan;
    var b = trip.budget;
    var lines = [];
    if (plan.mode === 'multi_day') {
      lines.push('SnapTrip Korea — ' + plan.day_count + '-day itinerary · ' + plan.total_stops + (plan.total_stops === 1 ? ' stop' : ' stops') +
        (plan.date ? ' · starts ' + plan.date : ''));
      plan.days.forEach(function (day) {
        lines.push('');
        lines.push('Day ' + day.day + (day.date ? ' (' + day.date + ')' : '') + ' · ' + (day.cities.length ? day.cities.join(' → ') : 'Free day'));
        if (day.empty) {
          lines.push('   Free day — add another place or explore freely.');
          return;
        }
        lines.push('   ' + day.summary + ' · Day estimate: ' + krwRange(day.budget.total.krw_low, day.budget.total.krw_high) + ' (≈ ' + usdRange(day.budget.total.usd_low, day.budget.total.usd_high) + ')');
        day.stops.forEach(function (stop) { appendStopLines(lines, stop); });
      });
    } else {
      var dateObj = new Date(todayLocal() + 'T12:00:00');
      lines.push('SnapTrip Korea — ' + (plan.mode === 'half_day' ? 'Half-day' : 'Full-day') + ' plan · ' +
        dateObj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) +
        ' · ' + plan.start_time + '–' + plan.end_time);
      plan.stops.forEach(function (stop) { appendStopLines(lines, stop); });
    }
    lines.push('');
    lines.push('Budget per person' + (plan.mode === 'multi_day' ? ' (' + plan.day_count + ' days)' : '') + ': ' + krwRange(b.total.krw_low, b.total.krw_high) + ' (≈ ' + usdRange(b.total.usd_low, b.total.usd_high) + ')');
    b.rows.forEach(function (r) {
      lines.push('  - ' + r.label + ': ' + krwRange(r.krw_low, r.krw_high) + ' (≈ ' + usdRange(r.usd_low, r.usd_high) + ')');
    });
    lines.push('Estimates only · 1 USD ≈ ₩' + E.formatNumber(b.fx_rate));
    return lines.join('\n');
  }

  function copyForNotes() {
    var text = buildNotesText();
    if (!text) {
      toast('Nothing to copy yet.');
      return;
    }
    codeCopy(text, 'Plan text copied for Notion or Notes!');
  }

  /* ------------------------------------------------------------------ */
  /* Shared link (#plan=…)                                               */
  /* ------------------------------------------------------------------ */

  function openSharedFromHash() {
    var hash = location.hash || '';
    var m = /[#&]plan=([A-Za-z0-9_-]+)/.exec(hash);
    if (!m) return false;
    try {
      var data = decodePlanToken(m[1]);
      var ids = (Array.isArray(data && data.s) ? data.s : []).filter(function (id) { return state.byId.has(id); });
      if (!ids.length) throw new Error('empty plan');
      state.places = ids.slice(0, 60).map(function (id) {
        return placeFromSpot(state.byId.get(id), { confidence: 'high', source: 'shared', note: '' });
      });
      state.mode = data.m === 'h' ? 'half_day' : data.m === 'm' ? 'multi_day' : 'full_day';
      state.days = data.m === 'm' ? Math.max(3, Math.min(30, parseInt(data.d, 10) || 3)) : 3;
      state.source = 'shared';
      state.shared = true;
      state.notice = {
        type: 'shared',
        text: 'You’re viewing a shared trip plan. Tap Change on any place, add a stop, or switch the plan length to make it your own.'
      };
      rebuildTrip();
      renderResults();
      showScreen('results');
      return true;
    } catch (err) {
      toast('That shared link looks incomplete — starting fresh.', 'error');
      clearHash();
      return false;
    }
  }

  function resetAll() {
    state.photos = [];
    state.places = [];
    state.trip = null;
    state.shared = false;
    state.source = 'demo';
    state.notice = null;
    state.mode = 'full_day';
    state.days = 3;
    renderPhotoList();
    clearHash();
    showScreen('upload');
    try { window.scrollTo(0, 0); } catch (err) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /* PWA                                                                 */
  /* ------------------------------------------------------------------ */

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    var secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!secure) return;
    var doRegister = function () {
      navigator.serviceWorker.register('./sw.js').catch(function () { /* offline support is optional */ });
    };
    if (document.readyState === 'complete') doRegister();
    else window.addEventListener('load', doRegister);
  }

  /* ------------------------------------------------------------------ */
  /* Events                                                              */
  /* ------------------------------------------------------------------ */

  function wireEvents() {
    $('#btn-settings').addEventListener('click', toggleSettings);
    $('#btn-settings-close').addEventListener('click', closeSettings);
    $('#btn-reset-trial').addEventListener('click', resetTrialAndPass);

    $('#btn-view-passes').addEventListener('click', openPassesForUser);
    $('#btn-results-passes').addEventListener('click', openPassesForUser);
    $('#btn-pass-close').addEventListener('click', closePassModal);
    $('#pass-modal').addEventListener('click', function (ev) {
      if (ev.target === ev.currentTarget) closePassModal();
    });
    $('#pass-cards').addEventListener('click', function (ev) {
      var card = ev.target.closest ? ev.target.closest('.pass-card') : null;
      if (card) selectPass(card.getAttribute('data-pass'));
    });
    $('#btn-paypal').addEventListener('click', startCheckout);
    $('#btn-beta-pass').addEventListener('click', function () { activateBetaPass(); });
    document.addEventListener('keydown', function (ev) {
      if (!state.modalOpen) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closePassModal();
        return;
      }
      if (ev.key === 'Tab') trapModalFocus(ev);
    });

    $('#btn-save-settings').addEventListener('click', function () {
      var v = normalizeBase($('#api-base-input').value);
      if (v) {
        state.apiBase = v;
        writeApiBase(v);
        $('#api-base-input').value = v;
        toast('Live AI endpoint saved.', 'success');
      } else {
        // Empty field = back to the built-in live endpoint.
        state.apiBase = DEFAULT_API_BASE;
        writeApiBase(null);
        $('#api-base-input').value = DEFAULT_API_BASE;
        toast('Using the built-in live AI endpoint.', 'success');
      }
      closeSettings();
      probeApi();
    });

    $('#btn-clear-settings').addEventListener('click', function () {
      state.apiBase = '';
      writeApiBase(DEMO_STORAGE_VALUE);
      $('#api-base-input').value = '';
      closeSettings();
      toast('Demo mode restored.', 'success');
      probeApi();
    });

    $('#btn-sample').addEventListener('click', function () { startSample('seoul-classics'); });
    $$('.sample-chip').forEach(function (chip) {
      chip.addEventListener('click', function () { startSample(chip.getAttribute('data-sample')); });
    });

    var dropzone = $('#dropzone');
    var fileInput = $('#file-input');
    dropzone.addEventListener('click', function () { fileInput.click(); });
    dropzone.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        fileInput.click();
      }
    });
    ['dragenter', 'dragover'].forEach(function (name) {
      dropzone.addEventListener(name, function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'dragend'].forEach(function (name) {
      dropzone.addEventListener(name, function (ev) {
        ev.preventDefault();
        dropzone.classList.remove('dragover');
      });
    });
    dropzone.addEventListener('drop', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      dropzone.classList.remove('dragover');
      var dt = ev.dataTransfer;
      if (dt && dt.files && dt.files.length) handleFiles(dt.files);
    });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files.length) handleFiles(fileInput.files);
      fileInput.value = '';
    });
    // Stop the browser from navigating away when files are dropped outside the zone.
    window.addEventListener('dragover', function (ev) { ev.preventDefault(); });
    window.addEventListener('drop', function (ev) { ev.preventDefault(); });

    $('#photo-list').addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-remove]') : null;
      if (btn) removePhoto(btn.getAttribute('data-remove'));
    });

    $('#btn-analyze').addEventListener('click', function () { analyzePhotos(); });

    $('#btn-restart').addEventListener('click', resetAll);

    var modeToggle = $('#mode-toggle');
    if (modeToggle) modeToggle.addEventListener('click', handleModeClick);
    var multiRow = $('#multi-day-row');
    if (multiRow) multiRow.addEventListener('click', handleModeClick);

    var cards = $('#place-cards');
    cards.addEventListener('change', function (ev) {
      var sel = ev.target;
      if (sel && sel.classList && sel.classList.contains('swap-select')) {
        setPlaceSpot(sel.getAttribute('data-key'), sel.value);
      }
    });
    cards.addEventListener('input', function (ev) {
      var input = ev.target;
      if (input && input.classList && input.classList.contains('place-filter')) {
        applyCardFilter(input);
      }
    });
    cards.addEventListener('click', function (ev) {
      var chip = ev.target.closest ? ev.target.closest('.alt-chip') : null;
      if (chip) setPlaceSpot(chip.getAttribute('data-key'), chip.getAttribute('data-spot'));
    });

    $('#add-place').addEventListener('change', function (ev) {
      var id = ev.target.value;
      if (id) {
        var searchEl = $('#add-place-search');
        if (searchEl) searchEl.value = '';
        addPlace(id);
      }
      ev.target.value = '';
    });

    var addSearch = $('#add-place-search');
    if (addSearch) {
      addSearch.addEventListener('input', function () { renderAddPlace(); });
    }

    $('#btn-share').addEventListener('click', copyShare);
    $('#btn-copy-text').addEventListener('click', copyForNotes);

    window.addEventListener('hashchange', function () {
      if (/[#&]plan=/.test(location.hash || '')) openSharedFromHash();
    });

    window.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      state.installPrompt = ev;
    });
  }

  function setupStaticLinks() {
    var kdp = $('#cta-kdp');
    if (kdp) kdp.href = LINKS.kdp;
    var kdpFood = $('#cta-kdp-food');
    if (kdpFood) kdpFood.href = LINKS.kdpFood;
    var blog = $('#cta-blog');
    if (blog) blog.href = LINKS.blog;
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */

  function boot() {
    if (!E || !ExifReader) {
      var main = $('#main');
      if (main) main.innerHTML = '<p class="empty-state">The app scripts could not be loaded. Please reload the page.</p>';
      return;
    }
    wireEvents();
    setupStaticLinks();
    state.apiBase = readApiBase();
    state.trialUsed = readTrialUsed();
    state.activePass = readActivePass();
    $('#api-base-input').value = state.apiBase;
    applyUrlParams();
    renderTrialStatus();
    registerServiceWorker();

    fetch('./data/spots-seed.json', { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (list) {
        if (!Array.isArray(list) || !list.length) throw new Error('empty seed');
        state.spots = list;
        state.byId = new Map(list.map(function (s) { return [s.id, s]; }));
        state.cityGroups = groupSpotsByCity(list);
        state.searchText = new Map(list.map(function (s) {
          var hay = (s.name_en || '') + ' ' + (s.name_ko || '') + ' ' + (s.city || '') + ' ' + (s.category || '') + ' ' + (Array.isArray(s.aliases) ? s.aliases.join(' ') : '') + ' ' + (s.id || '');
          return [s.id, hay.toLowerCase()];
        }));
        probeApi();
        var opened = openSharedFromHash();
        if (!opened) showScreen('upload');
        renderPhotoList();
      })
      .catch(function () {
        var main = $('#main');
        if (main) {
          main.innerHTML = '<div class="notice error" role="alert">We couldn’t load the Korea spot database. Check your connection and reload the page.</div>';
        }
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
