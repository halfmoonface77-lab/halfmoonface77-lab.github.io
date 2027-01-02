/* AUTO-GENERATED from worker/src/engine.js by worker/scripts/sync-seed.mjs — do not edit by hand.
 * Exposes window.KPTEngine (same algorithm the Worker runs on /api/plan). */
(function (global) {
'use strict';
/**
 * SnapTrip Korea — shared trip engine.
 *
 * Pure JavaScript, zero dependencies. One source of truth for BOTH sides:
 *   - the Cloudflare Worker imports this as an ES module  (worker/src/engine.js)
 *   - the PWA loads a generated classic script          (public/engine.js)
 *
 * Do not edit public/engine.js by hand — run `node worker/scripts/sync-seed.mjs`
 * after changing this file.
 *
 * 2026 fare basis (Seoul, card fares):
 *   subway 1,550 KRW · bus 1,500 KRW · medium taxi 4,800 KRW for the first 1.6 km,
 *   then 100 KRW per 131 m (+ time charge in slow traffic), night surcharge +20~40% after 22:00.
 *   Busan metro / bus 1,600 KRW · Gyeongju city bus 1,500 KRW (2026).
 *   KTX fares follow the 1 Sep 2026 KTX/SRT integrated fare table (Seoul–Busan 54,400,
 *   Seoul–Gyeongju 44,500, Gyeongju–Busan 10,100); other corridors are distance estimates.
 *   A KTX leg includes the local transfer from the stop to the station, a 15 min boarding
 *   buffer, the rail ride, and the local transfer from the arrival station to the stop.
 * 1 USD ≈ 1,450 KRW (planning estimate only).
 */

const ENGINE_REV = 14;

const FX_USD_KRW = 1450;

const FARES = {
  seoul_subway_krw: 1550,
  seoul_bus_krw: 1500,
  busan_subway_krw: 1600,
  busan_bus_krw: 1600,
  taxi_base_krw: 4800,
  taxi_base_km: 1.6,
  taxi_per_131m_krw: 100,
  taxi_traffic_factor: 1.15,
  taxi_speed_kmh: 20,
  walk_speed_kmh: 4.5,
  subway_speed_kmh: 28,
  subway_overhead_min: 9,
  max_walk_km: 1.2,
  ktx_threshold_km: 60,
  ktx_per_km_krw: 184,
  rail_speed_kmh: 165,
  rail_overhead_min: 15,
  rail_per_km_krw: 176,
  rail_min_fare_krw: 10000,
  rail_wait_min: 15,
  station_transfer_min: 15,
  // Intercity bus link to the nearest real rail station for a city with no station of its own
  // (e.g. Hapcheon → Dongdaegu, Damyang → Gwangju Songjeong): 2026 Korean intercity bus basis.
  intercity_bus_speed_kmh: 55,
  intercity_bus_min_krw: 2500,
  intercity_bus_per_km_krw: 110,
};

/** Primary intercity rail station per city (KTX / KTX-Eum). Coordinates are station pins. */
const RAIL_STATIONS = {
  Seoul: { name: 'Seoul Station', lat: 37.5547, lng: 126.9707 },
  Busan: { name: 'Busan Station', lat: 35.1152, lng: 129.0422 },
  Gyeongju: { name: 'Gyeongju Station (KTX)', lat: 35.7985, lng: 129.1387 },
  Ulsan: { name: 'Ulsan Station (KTX)', lat: 35.5513, lng: 129.1385 },
  Daegu: { name: 'Dongdaegu Station', lat: 35.8797, lng: 128.6286 },
  Daejeon: { name: 'Daejeon Station', lat: 36.332, lng: 127.434 },
  Suwon: { name: 'Suwon Station', lat: 37.2658, lng: 127.0005 },
  Gangneung: { name: 'Gangneung Station', lat: 37.7694, lng: 128.8994 },
  Jeonju: { name: 'Jeonju Station', lat: 35.8372, lng: 127.0702 },
  Gwangju: { name: 'Gwangju Songjeong Station', lat: 35.1375, lng: 126.7925 },
  Yeosu: { name: 'Yeosu Expo Station', lat: 34.7543, lng: 127.7465 },
  Mokpo: { name: 'Mokpo Station', lat: 34.793, lng: 126.388 },
  Pohang: { name: 'Pohang Station', lat: 36.022, lng: 129.344 },
  Andong: { name: 'Andong Station', lat: 36.59, lng: 128.72 },
  Chuncheon: { name: 'Chuncheon Station', lat: 37.885, lng: 127.716 },
  Cheongju: { name: 'Osong Station', lat: 36.62, lng: 127.327 },
  Changwon: { name: 'Changwon Jungang Station', lat: 35.226, lng: 128.67 },
  Jinju: { name: 'Jinju Station', lat: 35.159, lng: 128.117 },
  Suncheon: { name: 'Suncheon Station', lat: 34.94, lng: 127.497 },
  Iksan: { name: 'Iksan Station', lat: 35.94, lng: 126.957 },
  Wonju: { name: 'Manjong Station', lat: 37.348, lng: 127.928 },
  Gapyeong: { name: 'Gapyeong Station', lat: 37.812, lng: 127.511 },
  Danyang: { name: 'Danyang Station', lat: 36.985, lng: 128.366 },
};

/**
 * Gyeongchun Line stations — ITX-Cheongchun / metro, NOT KTX or SRT. Gapyeong and Chuncheon
 * have no high-speed rail stop: a trip to the rest of the country changes at Seoul (KTX to
 * Seoul Station, then subway to Yongsan / Cheongnyangni for the ITX-Cheongchun).
 * (Kali Day 5: the app printed a fake "Gyeongju Station (KTX) → Gapyeong Station · KTX ~1 h 52 min".)
 */
const GYEONGCHUN_STATIONS = {
  Gapyeong: { line: 'Gyeongchun Line', service: 'ITX-Cheongchun', hub: 'Seoul', seoulStop: 'Yongsan / Cheongnyangni' },
  Chuncheon: { line: 'Gyeongchun Line', service: 'ITX-Cheongchun', hub: 'Seoul', seoulStop: 'Yongsan / Cheongnyangni' },
};
const GYEONGCHUN_TRANSFER_MIN = 20; // Seoul Station → Yongsan / Cheongnyangni subway
const GYEONGCHUN_TRANSFER_KRW = 1550;

/**
 * Published KTX / KTX-Eum durations & standard-class adult fares for the main corridors
 * (1 Sep 2026 integrated fare table, checked 2026-12-21). Key = two city names sorted and
 * joined with `|`. `krw: null` means the duration is listed but the fare uses the distance
 * estimate. Any pair not listed falls back to the distance-based rail estimate.
 */
const RAIL_ROUTES = {
  'Busan|Seoul': { minutes: 145, krw: 54400 },
  'Gyeongju|Seoul': { minutes: 130, krw: 44500 },
  'Busan|Gyeongju': { minutes: 34, krw: 10100 },
  'Daejeon|Gyeongju': { minutes: 60, krw: 22800 },
  'Daejeon|Seoul': { minutes: 62, krw: 21600 },
  'Daegu|Seoul': { minutes: 110, krw: 39000 },
  'Busan|Daegu': { minutes: 42, krw: 15600 },
  'Daegu|Gyeongju': { minutes: 20, krw: null },
  'Gangneung|Seoul': { minutes: 112, krw: 27600 },
  'Pohang|Seoul': { minutes: 140, krw: 48800 },
  'Jeonju|Seoul': { minutes: 95, krw: 31600 },
  'Gwangju|Seoul': { minutes: 100, krw: 42000 },
  'Seoul|Yeosu': { minutes: 170, krw: 45400 },
  'Mokpo|Seoul': { minutes: 150, krw: 48000 },
  // KTX-Eum Seoul ↔ Andong, 2 h 14 min – 2 h 26 min, ₩29,300 (TAGO/Korail timetable checked 2026-12-23).
  'Andong|Seoul': { minutes: 140, krw: 29300 },
  // No direct KTX on this corridor: Korail ITX-Maum / ITX-Saemaeul, 2 h 32 min, ₩22,500 (Dec 2026 timetable).
  'Jeonju|Suwon': { minutes: 152, krw: 22500, service: 'ITX-Maum' },
  // Gyeongchun Line: ITX-Cheongchun (no KTX). Yongsan ↔ Gapyeong 55–60 min ₩6,900, Gapyeong ↔ Chuncheon
  // 18 min ₩3,000, Yongsan ↔ Chuncheon 74–80 min ₩9,800 (Korail timetable checked 2026-12-25).
  'Gapyeong|Seoul': { minutes: 56, krw: 6900, service: 'ITX-Cheongchun' },
  'Chuncheon|Seoul': { minutes: 78, krw: 9800, service: 'ITX-Cheongchun' },
  'Chuncheon|Gapyeong': { minutes: 18, krw: 3000, service: 'ITX-Cheongchun' },
};

/**
 * Jeju is an island with no railway station: mainland ↔ Jeju legs fly from the nearest
 * mainland airport (or Jeju Airport) and never route as KTX / intercity rail.
 * `flight_min` = typical non-stop flight time to/from Jeju; fares use DOMESTIC_FLIGHT_KRW.
 */
const JEJU_AIRPORT = { name_en: 'Jeju Airport', name_ko: '제주공항', lat: 33.5104, lng: 126.4914 };
const MAINLAND_AIRPORTS = [
  { city: 'Seoul', name_en: 'Gimpo Airport (GMP)', name_ko: '김포공항', lat: 37.5587, lng: 126.7906, flight_min: 70 },
  { city: 'Busan', name_en: 'Gimhae Airport (PUS)', name_ko: '김해공항', lat: 35.1795, lng: 128.9382, flight_min: 60 },
  { city: 'Cheongju', name_en: 'Cheongju Airport (CJJ)', name_ko: '청주공항', lat: 36.7166, lng: 127.4991, flight_min: 60 },
  { city: 'Daegu', name_en: 'Daegu Airport (TAE)', name_ko: '대구공항', lat: 35.8941, lng: 128.6589, flight_min: 60 },
  { city: 'Gwangju', name_en: 'Gwangju Airport (KWJ)', name_ko: '광주공항', lat: 35.1264, lng: 126.8085, flight_min: 50 },
  { city: 'Muan', name_en: 'Muan Airport (MWX)', name_ko: '무안공항', lat: 34.9913, lng: 126.3828, flight_min: 45 },
  { city: 'Yeosu', name_en: 'Yeosu Airport (RSU)', name_ko: '여수공항', lat: 34.8423, lng: 127.6167, flight_min: 40 },
  { city: 'Sacheon', name_en: 'Sacheon Airport (HIN)', name_ko: '사천공항', lat: 35.0885, lng: 128.0716, flight_min: 55 },
  { city: 'Pohang', name_en: 'Pohang-Gyeongju Airport (KPO)', name_ko: '포항경주공항', lat: 35.9879, lng: 129.4203, flight_min: 70 },
  { city: 'Yangyang', name_en: 'Yangyang Airport (YNY)', name_ko: '양양공항', lat: 38.0613, lng: 128.6692, flight_min: 75 }
];
const AIRPORT_BUFFER_MIN = 90;
const DOMESTIC_FLIGHT_KRW = 65000;

const HALF_DAY_MINUTES = 270;
const FULL_DAY_MAX_STOPS = 7;
const HALF_DAY_MAX_STOPS = 4;

/** Outdoor sight categories where arriving after sunset means walking in the dark. */
const OUTDOOR_DARK_CATEGORIES = ['beach', 'nature', 'park', 'hanok_village', 'village', 'traditional_street'];

// v28 (Kali Day 8 P2): best_time_en values that point to after-dark — a night market, a night view
// or evening lights ("After 17:00 when street food carts open", "Evening — open until 21:00",
// "Sunset to night for the city lights", "Night …", "Dusk …"). When the plan puts the whole visit
// before 17:00 the stop carries a best-time note (Myeongdong night market at 10:00–11:30).
const EVENING_BEST_TIME_RE = /^(?:after\s*(?:1[7-9]|2[0-3]):\d{2}\b|evening\b|sunset\b|night\b|dusk\b|after\s+sunset\b)/i;
// v29 (Kali Day 9 P3): "Late afternoon …" / "Late afternoon to sunset" values (Haeundae Beach,
// Daereungwon, Suncheon Bay, Jukseoru, Daepo Jusangjeolli) mean golden light before sunset. A visit
// that ends by 16:00 is too early and carries the same Best-time note (Cheonggyecheon evening /
// Daereungwon sunset photo).
const LATE_AFTERNOON_BEST_TIME_RE = /^(?:late\s+afternoon\b|afternoon\s+to\s+sunset\b)/i;

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function round1(n) {
  return Math.round(n * 10) / 10;
}

function round100(n) {
  return Math.round(n / 100) * 100;
}

function formatNumber(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatWon(n) {
  return '\u20A9' + formatNumber(n);
}

function parseHHMM(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value == null ? '' : value).trim());
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (h > 23 || mm > 59) return null;
  return h * 60 + mm;
}

function formatHHMM(minutes) {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

/** Month (1–12) of a YYYY-MM-DD date string, or null. */
function monthOfDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return null;
  const m = parseInt(String(dateStr).slice(5, 7), 10);
  return m >= 1 && m <= 12 ? m : null;
}

/** Today's date (YYYY-MM-DD) in Asia/Seoul — used when a plan has no explicit date. */
function kstTodayIso() {
  const now = new Date(Date.now() + 9 * 3600 * 1000);
  return now.getUTCFullYear() + '-' + String(now.getUTCMonth() + 1).padStart(2, '0') + '-' + String(now.getUTCDate()).padStart(2, '0');
}

/**
 * Approximate sunset time (minutes after local midnight, KST) for a date and coordinates.
 * Standard solar-position formula with −0.833° refraction — within a few minutes of the
 * Korea Astronomy and Space Science Institute table (e.g. Seoul 17:19 · Jeju 17:33 on Dec 23).
 * Returns null when the date is missing/invalid.
 */
function sunsetMinutesFor(dateStr, lat, lng) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return null;
  const latN = Number(lat);
  const lngN = Number(lng);
  if (!isFinite(latN) || !isFinite(lngN)) return null;
  const dayUtc = Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
  const startUtc = Date.UTC(parseInt(m[1], 10), 0, 0);
  const N = Math.floor((dayUtc - startUtc) / 86400000);
  const B = (2 * Math.PI / 364) * (N - 81);
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const decl = (23.44 * Math.PI / 180) * Math.sin(2 * Math.PI * (284 + N) / 365);
  const latR = latN * Math.PI / 180;
  const h0 = -0.833 * Math.PI / 180;
  const cosH = (Math.sin(h0) - Math.sin(latR) * Math.sin(decl)) / (Math.cos(latR) * Math.cos(decl));
  if (cosH < -1 || cosH > 1) return null;
  const H = Math.acos(cosH) * 180 / Math.PI;
  const solarNoonMin = 12 * 60 - eot + (135 - lngN) * 4; // 135°E = KST standard meridian
  return Math.round(solarNoonMin + H * 4);
}

/**
 * Name text safe to embed inside a parenthesised detail clause: "Hahoe Village (Andong)"
 * → "Hahoe Village, Andong" so the outer "(… …)" never becomes a nested double paren.
 */
function inlineName(value) {
  return String(value == null ? '' : value)
    .replace(/\s*\(([^()]*)\)/g, ', $1')
    .replace(/\s+/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/\(\s*/g, '(')
    .replace(/\s*\)/g, ')')
    .trim();
}

const MONTH_INDEX = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const SEASON_MONTHS = {
  spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11], fall: [9, 10, 11], winter: [12, 1, 2],
};
const MONTH_TOKEN = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

/** Months (1..12) named in a season spec such as "(Nov–Feb)", "March–October", "Feb, Oct" or "winter". */
function monthsFromSpec(text) {
  const low = String(text || '').toLowerCase();
  const out = [];
  const rangeRe = new RegExp(MONTH_TOKEN + '\\s*(?:-|\u2013|\u2014|~|to|through)\\s*' + MONTH_TOKEN, 'g');
  const ranges = [];
  let m;
  while ((m = rangeRe.exec(low))) {
    const a = MONTH_INDEX[m[1]];
    const b = MONTH_INDEX[m[2]];
    if (!a || !b) continue;
    ranges.push(m[0]);
    let cur = a;
    for (let i = 0; i < 12; i++) {
      out.push(cur);
      if (cur === b) break;
      cur = cur === 12 ? 1 : cur + 1;
    }
  }
  let rest = low;
  ranges.forEach(function (r) { rest = rest.replace(r, ' '); });
  const singleRe = new RegExp('\\b' + MONTH_TOKEN + '\\b', 'g');
  while ((m = singleRe.exec(rest))) {
    const v = MONTH_INDEX[m[1]];
    if (v) out.push(v);
  }
  Object.keys(SEASON_MONTHS).forEach(function (w) {
    if (new RegExp('\\b' + w + '\\b').test(low)) {
      SEASON_MONTHS[w].forEach(function (mm) { out.push(mm); });
    }
  });
  return out.filter(function (v, i) { return out.indexOf(v) === i; });
}

/**
 * Earliest opening and latest closing time found in an `open_hours` string. NULL for 24h / unparseable.
 * When `dateStr` (YYYY-MM-DD) is given, seasonal hours are honoured: e.g.
 * "09:00–18:00 (Mar–Oct) · 09:00–17:00 (Nov–Feb)" closes at 17:00 in December, and
 * "09:00–22:00; winter closes 21:00" closes at 21:00 in Dec–Feb. Without a date the
 * widest opening..closing span is returned (previous behaviour).
 */
function openCloseMinutes(openHours, dateStr) {
  const text = String(openHours || '');
  if (!text) return null;
  const rangeRe = /(\d{1,2}):(\d{2})\s*[-\u2013\u2014~]\s*(\d{1,2}):(\d{2})/g;
  // "Open 24 hours ..." (e.g. Suwon's fortress walls, with a separate ticketed palace note)
  // means the place never closes, so no closing-time warning applies.
  if (/^\s*open\s*24\s*hours\b/i.test(text)) return null;
  if (/24\s*h/i.test(text) && !rangeRe.test(text)) return null;
  rangeRe.lastIndex = 0;
  const month = monthOfDate(dateStr);
  const clauses = text.split(/[;\u00B7\n]+|\s+and\s+/i);
  const segs = [];
  clauses.forEach(function (clause) {
    const matches = [];
    rangeRe.lastIndex = 0;
    let m;
    while ((m = rangeRe.exec(clause))) {
      const open = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
      const close = parseInt(m[3], 10) * 60 + parseInt(m[4], 10);
      if (open <= 1440 && close <= 1440 && close > open) {
        matches.push({ open: open, close: close, start: m.index, end: rangeRe.lastIndex });
      }
    }
    matches.forEach(function (seg, i) {
      const after = clause.slice(seg.end, i + 1 < matches.length ? matches[i + 1].start : clause.length);
      const before = clause.slice(i > 0 ? matches[i - 1].end : 0, seg.start);
      let months = monthsFromSpec(after);
      if (!months.length) months = monthsFromSpec(before);
      segs.push({ open: seg.open, close: seg.close, months: months });
    });
  });
  if (!segs.length) return null;
  let pool = segs;
  if (month !== null) {
    const matched = segs.filter(function (s) { return !s.months.length || s.months.indexOf(month) !== -1; });
    if (matched.length) pool = matched;
  }
  let open = Math.min.apply(null, pool.map(function (s) { return s.open; }));
  let close = Math.max.apply(null, pool.map(function (s) { return s.close; }));
  // "winter closes 21:00" / "summer closes 18:00" style override for that season
  const seasonClose = /\b(winter|summer|spring|autumn|fall)\b[^;\u00B7\n]*?\b(?:closes?|until)\s*(\d{1,2}):(\d{2})/i.exec(text);
  if (seasonClose && month !== null) {
    const seasons = SEASON_MONTHS[seasonClose[1].toLowerCase()];
    if (seasons && seasons.indexOf(month) !== -1) {
      const sc = parseInt(seasonClose[2], 10) * 60 + parseInt(seasonClose[3], 10);
      if (sc > open && sc < close) close = sc;
    }
  }
  return { open: open, close: close };
}

/** "1 h 52 min" / "35 min" for leg detail strings. */
function formatDurationText(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return m + ' min';
  return h + ' h' + (m ? ' ' + m + ' min' : '');
}

/* ------------------------------------------------------------------ */
/* Geo                                                                 */
/* ------------------------------------------------------------------ */

/** True only when a spot carries a usable numeric pair of coordinates. */
function hasCoords(spot) {
  return !!spot && typeof spot.lat === 'number' && typeof spot.lng === 'number' && isFinite(spot.lat) && isFinite(spot.lng);
}

/** Great-circle distance in km, or null when either endpoint has no coordinates (never NaN). */
function haversineKm(a, b) {
  if (!hasCoords(a) || !hasCoords(b)) return null;
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Nearest seed spot to a GPS coordinate. Returns { spot, km } or null. */
function nearestSpotByGps(lat, lng, spots) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !isFinite(lat) || !isFinite(lng)) return null;
  let best = null;
  let bestKm = Infinity;
  (spots || []).forEach(function (s) {
    if (!hasCoords(s)) return;
    const km = haversineKm({ lat: lat, lng: lng }, s);
    if (km < bestKm) {
      bestKm = km;
      best = s;
    }
  });
  return best ? { spot: best, km: round1(bestKm * 100) / 100 } : null;
}

/**
 * Spots within `maxKm` of a coordinate, nearest first. Returns [{ spot, km }].
 * Used by the Worker prompt builder to put only nearby candidates in front of Gemini
 * instead of the whole (1,000+ spot) database. Returns [] for invalid input.
 */
function spotsNearby(lat, lng, spots, maxKm, limit) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !isFinite(lat) || !isFinite(lng)) return [];
  const cap = typeof maxKm === 'number' && isFinite(maxKm) ? maxKm : Infinity;
  const out = [];
  (spots || []).forEach(function (s) {
    if (!hasCoords(s)) return;
    const km = haversineKm({ lat: lat, lng: lng }, s);
    if (km <= cap) out.push({ spot: s, km: round1(km * 100) / 100 });
  });
  out.sort(function (a, b) { return a.km - b.km; });
  return typeof limit === 'number' && limit >= 0 ? out.slice(0, limit) : out;
}

/* ------------------------------------------------------------------ */
/* Name matching (AI output → curated seed DB)                         */
/* ------------------------------------------------------------------ */

function normalizeName(value) {
  return String(value == null ? '' : value)
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\s\-_.,'"()\u00B7\u30FB]/g, '');
}

function spotKeys(spot) {
  const keys = [];
  const raw = [spot.name_en, spot.name_ko, spot.id].concat(Array.isArray(spot.aliases) ? spot.aliases : []);
  raw.forEach(function (k) {
    const n = normalizeName(k);
    if (n && keys.indexOf(n) === -1) keys.push(n);
  });
  return keys;
}

/** Per-array normalized-name index (WeakMap so the browser/Worker build it once for 1,000+ spots). */
const NAME_INDEX_CACHE = typeof WeakMap === 'function' ? new WeakMap() : null;

function buildNameIndex(spots) {
  const exact = new Map();
  const entries = [];
  for (let i = 0; i < spots.length; i++) {
    const keys = spotKeys(spots[i]);
    if (!keys.length) continue;
    entries.push({ spot: spots[i], keys: keys });
    for (let j = 0; j < keys.length; j++) {
      if (!exact.has(keys[j])) exact.set(keys[j], spots[i]);
    }
  }
  return { exact: exact, entries: entries };
}

function nameIndexFor(spots) {
  if (!NAME_INDEX_CACHE) return buildNameIndex(spots);
  let idx = NAME_INDEX_CACHE.get(spots);
  if (!idx) {
    idx = buildNameIndex(spots);
    NAME_INDEX_CACHE.set(spots, idx);
  }
  return idx;
}

/**
 * Find a curated spot whose name / Korean name / id / alias matches a free-text name.
 * Works against the FULL database (1,000+ spots): O(1) exact lookup on the cached
 * index first, then one cached-key fuzzy pass (substring + ratio rules) as fallback.
 */
// Type words an AI answer often appends to a Korean place name ("Tapsa Temple", "Baekyangsa
// Temple", "Sudeoksa Daeungjeon", "Buseoksa Muryangsujeon Hall"). Stripping one trailing type
// word and looking the remainder up in the EXACT index only (never a fuzzy guess) lets the
// curated DB match instead of falling through to a wrong-city TourAPI lookup
// (R11 Geumsansa · R16 Seonamsa · R20 Tapsa → Jeju Bultapsa · R22 Baekyangsa Temple).
const NAME_MODIFIERS_EN = ['temple', 'palace', 'fortress', 'hall', 'pavilion', 'shrine', 'gate', 'village', 'beach', 'market',
  'museum', 'garden', 'park', 'bridge', 'tower', 'waterfall', 'falls', 'island', 'mountain', 'nationalpark', 'cave', 'forest',
  'valley', 'hermitage', 'station', 'observatory', 'square', 'street', 'alley', 'resort', 'complex', 'stadium', 'memorial',
  'library', 'gallery', 'theater', 'theatre', 'aquarium', 'ruins', 'site', 'plaza', 'rock', 'peak', 'pond', 'lake', 'river',
  'port', 'harbor', 'harbour', 'house', 'daeungjeon', 'geungnakjeon', 'gakhwangjeon'];
const NAME_MODIFIERS_KO = ['사찰', '사원', '절', '대웅전', '극락전', '각황전', '궁궐', '성곽', '누각', '정자', '전각', '박물관', '시장',
  '공원', '해변', '해수욕장', '폭포', '다리', '마을', '호수', '섬', '유적지', '유적', '사적', '명소', '국립공원'];

/** Exact-index core names after removing one trailing type word ("tapsatemple" → "tapsa"). */
function coreNameVariants(q) {
  const out = [];
  for (let i = 0; i < NAME_MODIFIERS_EN.length; i++) {
    const m = NAME_MODIFIERS_EN[i];
    if (q.length - m.length >= 4 && q.slice(-m.length) === m) out.push({ core: q.slice(0, -m.length), modifier: m });
  }
  for (let i = 0; i < NAME_MODIFIERS_KO.length; i++) {
    const m = NAME_MODIFIERS_KO[i];
    if (q.length - m.length >= 2 && q.slice(-m.length) === m) out.push({ core: q.slice(0, -m.length), modifier: m });
  }
  return out;
}

// A natural-site record (island, mountain, valley …) only takes a strip when the type word is
// also a natural feature: "Jindo Island" → Jindo, but "Jindo Bridge" / "Ansan Temple" never
// collapse onto the island or mountain record.
const NATURE_MODIFIERS = ['island', 'mountain', 'nationalpark', 'cave', 'forest', 'valley', 'waterfall', 'falls', 'rock', 'peak',
  'pond', 'lake', 'river', 'beach', 'park', 'garden', 'hermitage', '섬', '호수', '국립공원', '폭포', '해변', '해수욕장', '공원', '유적', '유적지', '사적'];

function findSpotByName(name, spots) {
  const q = normalizeName(name);
  if (!q || !Array.isArray(spots) || !spots.length) return null;
  const index = nameIndexFor(spots);
  const exactHit = index.exact.get(q);
  if (exactHit) return exactHit;
  // Core-key modifier strip (v26 / R21–R22): "Tapsa Temple" → "tapsa", "Baekyangsa Temple" →
  // "baekyangsa", "수덕사 대웅전" → "수덕사". Exact hit only — a fuzzy guess would re-open the
  // homonym mistakes (e.g. Buseoksa) this index already guards.
  const cores = coreNameVariants(q);
  for (let i = 0; i < cores.length; i++) {
    const coreHit = index.exact.get(cores[i].core);
    if (!coreHit) continue;
    if ((coreHit.category === 'nature' || coreHit.category === 'beach' || coreHit.category === 'park') && NATURE_MODIFIERS.indexOf(cores[i].modifier) === -1) continue;
    return coreHit;
  }
  let best = null;
  let bestLen = 0;
  const entries = index.entries;
  for (let i = 0; i < entries.length; i++) {
    const keys = entries[i].keys;
    for (let j = 0; j < keys.length; j++) {
      const k = keys[j];
      let hit = false;
      if (q.length <= k.length) {
        // query inside the stored key: stricter, so "Seoul" never matches "Seoul Sky"
        hit = q.length >= 6 && q.length / k.length >= 0.75 && k.indexOf(q) !== -1;
      } else {
        hit = k.length >= 4 && k.length / q.length >= 0.6 && q.indexOf(k) !== -1;
      }
      if (hit && k.length > bestLen) {
        best = entries[i].spot;
        bestLen = k.length;
      }
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Region guard: homonym names (e.g. 모도 / Modo) across cities         */
/* ------------------------------------------------------------------ */

// Same-area pairs: the official city label and the island/province name tourists use.
// Jeju Island is split into Jeju city and Seogwipo city in the DB, but an answer of "Jeju" / "Jeju-do"
// / "제주도" for a Seogwipo waterfall (Cheonjiyeon, Jeongbang) is the same trip region, not a
// conflicting city. normalizeCityName() reduces every spelling to the same base (jeju / seogwipo / 제주 / 서귀포).
const CITY_SAME_AREA_GROUPS = [['jeju', 'seogwipo', '제주', '서귀포'], ['changwon', 'jinhae', 'jinhaegu', '창원', '진해']];

// Province-level labels narrow the region but never prove a city conflict.
const BROAD_REGION_BASES = [
  'gyeonggi', 'gangwon', 'chungcheongbuk', 'chungcheongnam', 'jeollabuk', 'jeollanam',
  'gyeongsangbuk', 'gyeongsangnam', 'chungbuk', 'chungnam', 'jeonbuk', 'jeonnam',
  'gyeongbuk', 'gyeongnam', 'southgyeongsang', 'northgyeongsang', 'southjeolla', 'northjeolla',
  'southchungcheong', 'northchungcheong', 'nationwide', 'korea', 'southkorea',
];
const BROAD_REGION_KO = ['경기', '강원', '충청북', '충청남', '전라북', '전라남', '경상북', '경상남', '충북', '충남', '전북', '전남', '경북', '경남', '전국'];

/** Lower-case, punctuation-free city label with an administrative suffix removed ("Suwon-si" → "suwon"). */
function normalizeCityName(value) {
  let s = String(value == null ? '' : value).toLowerCase().normalize('NFKC').replace(/[\s\-_.,'"()]/g, '');
  if (!s) return '';
  s = s.replace(/(gwangyeoksi|teukbyeoljachido|teukbyeoljachi|specialselfgoverningprovince|specialselfgoverningcity|metropolitancity|specialcity)$/, '');
  // Korean province suffixes ("제주특별자치도", "제주도", "서울특별시") → base name.
  s = s.replace(/(특별자치도|특별자치시|광역시|특별시)$/, '');
  // English province suffix ("Jeju-do", "Gangwon-do" → jeju / gangwon) — only for known region bases so
  // ordinary names ending in "do" are untouched.
  if (s.length >= 6 && s.slice(-2) === 'do') {
    const base = s.slice(0, -2);
    if (base === 'jeju' || BROAD_REGION_BASES.indexOf(base) !== -1) s = base;
  }
  if (s.length >= 2 && /[\uac00-\ud7af]/.test(s) && s.slice(-1) === '도') {
    const base = s.slice(0, -1);
    if (base === '제주' || BROAD_REGION_KO.some(function (k) { return base.indexOf(k) === 0; })) s = base;
  }
  if (s.length >= 6 && s.slice(-2) === 'si') s = s.slice(0, -2);
  else if (s.length >= 7 && s.slice(-3) === 'gun') s = s.slice(0, -3);
  else if (s.length >= 2 && /[\uac00-\ud7af]/.test(s) && (s.slice(-1) === '시' || s.slice(-1) === '군')) s = s.slice(0, -1);
  return s;
}

/** True when the label names a whole province/metro area ("Gyeongsangnam-do", "전라남도") rather than a city. */
function isBroadRegionName(value) {
  const x = normalizeCityName(value);
  if (!x) return true;
  if (BROAD_REGION_BASES.indexOf(x) !== -1) return true;
  const base = x.replace(/(do|province)$/, '');
  if (base !== x && BROAD_REGION_BASES.indexOf(base) !== -1) return true;
  return BROAD_REGION_KO.some(function (k) { return x.indexOf(k) === 0; });
}

/**
 * True when the AI-reported city/region and the DB spot's city can be the same place.
 * Missing labels, province-level answers and same-island pairs (Jeju ↔ Seogwipo) pass;
 * two clearly different specific cities (Incheon vs Jindo) do not.
 */
function cityNamesCompatible(aiCity, spotCity) {
  const x = normalizeCityName(aiCity);
  const y = normalizeCityName(spotCity);
  if (!x || !y) return true;
  if (x === y) return true;
  if (x.indexOf(y) !== -1 || y.indexOf(x) !== -1) return true;
  if (isBroadRegionName(x) || isBroadRegionName(y)) return true;
  for (let i = 0; i < CITY_SAME_AREA_GROUPS.length; i++) {
    const g = CITY_SAME_AREA_GROUPS[i];
    if (g.indexOf(x) !== -1 && g.indexOf(y) !== -1) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Opening-day checks                                                  */
/* ------------------------------------------------------------------ */

function weekdayOfDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return null;
  const d = new Date(dateStr + 'T12:00:00Z');
  const w = d.getUTCDay();
  return isNaN(w) ? null : w;
}

/**
 * True when the spot's regular closing rule hits this calendar date.
 * Uses `closed_weekdays` (0 = Sunday) plus two optional special rules:
 *   closed_tuesday_ordinals: [1,3,5]  → 1st/3rd/5th Tuesday of the month (Jagalchi Market)
 *   closed_first_monday_months: [3,6,9,12] → first Monday of those months (National Museum)
 */
function closedOnDate(spot, dateStr) {
  const wd = weekdayOfDate(dateStr);
  if (wd === null || !spot) return false;
  const day = parseInt(String(dateStr).slice(8, 10), 10);
  const list = Array.isArray(spot.closed_weekdays) ? spot.closed_weekdays : [];
  if (list.indexOf(wd) !== -1) return true;
  if (wd === 2 && Array.isArray(spot.closed_tuesday_ordinals)) {
    const ord = Math.ceil(day / 7);
    if (spot.closed_tuesday_ordinals.indexOf(ord) !== -1) return true;
  }
  if (wd === 1 && Array.isArray(spot.closed_first_monday_months)) {
    const month = parseInt(String(dateStr).slice(5, 7), 10);
    if (day <= 7 && spot.closed_first_monday_months.indexOf(month) !== -1) return true;
  }
  return false;
}

/** Closed-day phrase for warnings — flattens nested parentheses, e.g.
 *  "Tuesdays (if Tuesday is a public holiday, closed the next day instead)"
 *  → "Tuesdays, or the next day if Tuesday is a public holiday". */
function closedDaysPhrase(days) {
  const raw = String(days || '').trim() || 'regular closing day';
  const holidayRule = /^([A-Za-z]+(?:day)?s?)\s*\(if ([A-Za-z]+day) is a public holiday,\s*closed the next day instead\)$/i.exec(raw);
  if (holidayRule) return holidayRule[1] + ', or the next day if ' + holidayRule[2] + ' is a public holiday';
  return raw;
}

/* ------------------------------------------------------------------ */
/* Route ordering                                                      */
/* ------------------------------------------------------------------ */

/** Nearest-neighbour ordering: keep the first spot as the start, then always go to the closest remaining one.
 *  Spots without coordinates cannot be measured, so they are appended at the end in their original order. */
function orderSpots(spots) {
  const list = (Array.isArray(spots) ? spots : []).filter(Boolean);
  const located = list.filter(hasCoords);
  const unlocated = list.filter(function (s) { return !hasCoords(s); });
  if (located.length <= 2) return located.slice().concat(unlocated);
  const remaining = located.slice();
  const ordered = [remaining.shift()];
  while (remaining.length) {
    const last = ordered[ordered.length - 1];
    let bestIdx = 0;
    let bestKm = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const km = haversineKm(last, remaining[i]);
      if (km < bestKm) {
        bestKm = km;
        bestIdx = i;
      }
    }
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  return ordered.concat(unlocated);
}

/* ------------------------------------------------------------------ */
/* Leg (between two stops)                                             */
/* ------------------------------------------------------------------ */

function transitFareForCity(city) {
  return city === 'Busan' ? FARES.busan_subway_krw : FARES.seoul_subway_krw;
}

/** City-bus / village-bus fare for a city (Seoul 1,500 · Busan 1,600 · elsewhere 1,500). */
function busFareForCity(city) {
  return city === 'Busan' ? FARES.busan_bus_krw : FARES.seoul_bus_krw;
}

/** Local transit fare to reach a station in a city (Seoul subway 1,550 · Busan metro 1,600 · other cities city bus 1,500). */
function localAccessFare(city) {
  if (city === 'Seoul') return FARES.seoul_subway_krw;
  if (city === 'Busan') return FARES.busan_subway_krw;
  return FARES.seoul_bus_krw;
}

/** Taxi meter estimate: 4,800 KRW for the first 1.6 km, 100 KRW per 131 m after, +15% for slow traffic. */
function taxiFareKrw(roadKm) {
  const extra = Math.max(0, roadKm - FARES.taxi_base_km);
  const units = Math.ceil((extra * 1000) / 131);
  const meter = FARES.taxi_base_krw + units * FARES.taxi_per_131m_krw;
  return round100(meter * FARES.taxi_traffic_factor);
}

/** Estimated local transfer between a stop and its city's rail station. */
function stationAccessInfo(spot, station) {
  if (!station || !hasCoords(spot)) {
    return {
      minutes: FARES.station_transfer_min,
      fare_krw: localAccessFare((spot && spot.city) || ''),
      mode: 'transit',
      km: null,
      detail: 'local transfer (estimate)',
    };
  }
  const km = round1(haversineKm(spot, station));
  if (km <= FARES.max_walk_km) {
    return {
      minutes: Math.max(4, Math.round((km / FARES.walk_speed_kmh) * 60)),
      fare_krw: 0,
      mode: 'walk',
      km: km,
      detail: 'walk ' + km + ' km',
    };
  }
  const roadKm = km * 1.25;
  return {
    minutes: Math.round(FARES.subway_overhead_min + (roadKm / FARES.subway_speed_kmh) * 60),
    fare_krw: localAccessFare(spot.city || ''),
    mode: 'transit',
    km: km,
    detail: 'subway/bus ' + km + ' km',
  };
}

/**
 * Closest real intercity rail station to a stop, by straight-line distance.
 * Used for cities that have no KTX / passenger station of their own (Hapcheon, Damyang, Sokcho, …)
 * so the leg never invents a "<City> station (est.)" (Kali Day 4: Hapcheon station (est.),
 * Damyang station (est.)). Returns { city, name, lat, lng, km } or null without coordinates.
 */
function closestRailStationFor(spot) {
  if (!hasCoords(spot)) return null;
  let best = null;
  let bestKm = Infinity;
  Object.keys(RAIL_STATIONS).forEach(function (city) {
    const st = RAIL_STATIONS[city];
    const km = haversineKm({ lat: spot.lat, lng: spot.lng }, { lat: st.lat, lng: st.lng });
    if (km < bestKm) {
      bestKm = km;
      best = { city: city, name: st.name, lat: st.lat, lng: st.lng, km: round1(km) };
    }
  });
  return best;
}

/**
 * Cities with urban rail (metro / subway) but no KTX station of their own in RAIL_STATIONS:
 * the nearest hub is reached by subway / city bus, not by an intercity bus.
 */
const METRO_RAIL_CITIES = {
  Incheon: 1, Goyang: 1, Gwacheon: 1, Hanam: 1, Seongnam: 1, Anyang: 1, Gunpo: 1, Uiwang: 1, Ansan: 1,
  Siheung: 1, Gwangmyeong: 1, Gimpo: 1, Osan: 1, Yongin: 1, Namyangju: 1, Uijeongbu: 1, Dongducheon: 1,
  Yangju: 1, Paju: 1, Hwaseong: 1, Icheon: 1, Yeoju: 1, Yangpyeong: 1, Pyeongtaek: 1, Yeoncheon: 1,
};

/**
 * Bus link between a stop in a city with no rail station and the closest real station
 * (e.g. Hapcheon → Dongdaegu Station, Damyang → Gwangju Songjeong Station).
 * Time and fare follow a 2026 Korean intercity bus basis; longer hops (islands, e.g. Ulleungdo)
 * are described as bus/ferry.
 */
function intercityBusAccess(spot, station) {
  if (!station || !hasCoords(spot)) {
    return { minutes: 40, fare_krw: 3000, mode: 'bus', km: null, detail: 'intercity bus (estimate)' };
  }
  const km = round1(haversineKm({ lat: spot.lat, lng: spot.lng }, station));
  if (km <= FARES.max_walk_km) {
    return { minutes: Math.max(4, Math.round((km / FARES.walk_speed_kmh) * 60)), fare_krw: 0, mode: 'walk', km: km, detail: 'walk ' + km + ' km' };
  }
  const roadKm = km * 1.25;
  return {
    minutes: Math.round(FARES.subway_overhead_min + (roadKm / FARES.intercity_bus_speed_kmh) * 60),
    fare_krw: Math.max(FARES.intercity_bus_min_krw, round100(km * FARES.intercity_bus_per_km_krw)),
    mode: 'bus',
    km: km,
    detail: 'intercity bus ' + km + ' km',
  };
}

/**
 * Cross-city leg: local transfer to the origin station + 15 min boarding buffer + KTX ride
 * + local transfer from the arrival station to the stop. Minutes and fares are realistic
 * (e.g. Seongsu-dong → Seoul Station ≈ 29 min, Seoul → Gyeongju KTX 2 h 10 min,
 * Gyeongju → Busan 34 min, Busan Station → Gamcheon ≈ 19 min).
 *
 * A city with no rail station of its own (Hapcheon, Damyang, …) uses the closest real station
 * with an explicit intercity bus link — never a made-up "<City> station (est.)". When both
 * ends share one hub (e.g. Incheon ↔ Seoul) there is no train ride: it is a direct city
 * subway/bus connection instead.
 */
function ktxLegBetween(from, to, spotDistanceKm) {
  const fromOwn = RAIL_STATIONS[from.city] || null;
  const toOwn = RAIL_STATIONS[to.city] || null;
  const fromNear = fromOwn ? null : closestRailStationFor(from);
  const toNear = toOwn ? null : closestRailStationFor(to);
  const fromStation = fromOwn || (fromNear ? { name: fromNear.name, lat: fromNear.lat, lng: fromNear.lng, city: fromNear.city } : null);
  const toStation = toOwn || (toNear ? { name: toNear.name, lat: toNear.lat, lng: toNear.lng, city: toNear.city } : null);

  // Same hub on both ends (Incheon ↔ Seoul, two towns nearest one station): no rail ride exists —
  // a direct intercity subway / bus is the honest option.
  if (fromStation && toStation && fromStation.name === toStation.name) {
    const roadKm = round1(spotDistanceKm * 1.25);
    const minutes = Math.round(FARES.subway_overhead_min + (roadKm / FARES.subway_speed_kmh) * 60);
    const metroCity = from.city === 'Seoul' || to.city === 'Seoul' ? 'Seoul' : (from.city || to.city || '');
    return {
      mode: 'subway',
      label: 'Subway / bus',
      minutes: minutes,
      fare_krw: localAccessFare(metroCity),
      taxi_krw: null,
      taxi_minutes: null,
      distance_km: round1(spotDistanceKm),
      rail_krw: 0,
      rail_minutes: 0,
      rail_wait_min: 0,
      access_min: 0,
      access_krw: 0,
      egress_min: 0,
      egress_krw: 0,
      detail: inlineName(from.name_en || 'start') + ' → ' + inlineName(to.name_en || 'stop') + ' · subway/bus ~' + formatDurationText(minutes) + ' (same rail hub: ' + fromStation.name + ')',
      from_station: fromStation.name,
      to_station: toStation.name,
      from_id: from.id,
      to_id: to.id,
      from_name: from.name_en,
      to_name: to.name_en,
      from_city: from.city || '',
      to_city: to.city || '',
    };
  }

  const access = fromOwn || METRO_RAIL_CITIES[from.city] ? stationAccessInfo(from, fromStation) : intercityBusAccess(from, fromStation);
  const egress = toOwn || METRO_RAIL_CITIES[to.city] ? stationAccessInfo(to, toStation) : intercityBusAccess(to, toStation);
  const railKm = fromStation && toStation ? round1(haversineKm(fromStation, toStation)) : round1(spotDistanceKm);
  const railFromCity = fromOwn ? from.city : (fromNear ? fromNear.city : from.city);
  const railToCity = toOwn ? to.city : (toNear ? toNear.city : to.city);
  const routeKey = [railFromCity || '?', railToCity || '?'].sort().join('|');
  const route = RAIL_ROUTES[routeKey] || null;
  const waitMin = FARES.rail_wait_min;
  const accessMin = access.minutes;
  const egressMin = egress.minutes;
  const fromStationName = fromStation ? fromStation.name : ((from.city || 'City') + ' Intercity Bus Terminal');
  const toStationName = toStation ? toStation.name : ((to.city || 'City') + ' Intercity Bus Terminal');
  const fromMetro = !fromOwn && !!METRO_RAIL_CITIES[from.city];
  const toMetro = !toOwn && !!METRO_RAIL_CITIES[to.city];
  const accessPhrase = fromOwn
    ? accessMin + ' min from ' + inlineName(from.name_en || 'start') + ' to station'
    : fromMetro
      ? accessMin + ' min subway/bus from ' + inlineName(from.name_en || 'start') + ' to ' + fromStationName + ' (nearest KTX station to ' + from.city + ')'
      : accessMin + ' min ' + (fromNear && fromNear.km >= 80 ? 'bus/ferry' : 'intercity bus') + ' from ' + inlineName(from.name_en || 'start') + ' to ' + fromStationName + ' (' + (from.city || 'this city') + ' has no rail station)';
  const egressPhrase = toOwn
    ? egressMin + ' min from station to ' + inlineName(to.name_en || 'stop')
    : toMetro
      ? egressMin + ' min subway/bus from ' + toStationName + ' to ' + inlineName(to.name_en || 'stop') + ' (nearest KTX station to ' + to.city + ')'
      : egressMin + ' min ' + (toNear && toNear.km >= 80 ? 'bus/ferry' : 'intercity bus') + ' from ' + toStationName + ' to ' + inlineName(to.name_en || 'stop') + ' (' + (to.city || 'this city') + ' has no rail station)';

  // Gyeongchun Line (ITX-Cheongchun / metro) is not KTX: Gapyeong and Chuncheon have no KTX stop.
  // A trip between the Gyeongchun Line and the rest of the country changes at Seoul — KTX to
  // Seoul Station, subway to Yongsan / Cheongnyangni, then ITX-Cheongchun. Never print a fake
  // "Gyeongju Station (KTX) → Gapyeong Station · KTX ~1 h 52 min" (Kali Day 5 P2).
  const fromGC = GYEONGCHUN_STATIONS[railFromCity] || null;
  const toGC = GYEONGCHUN_STATIONS[railToCity] || null;
  let service = route && route.service ? route.service : 'KTX';
  let railMinutes;
  let railKrw;
  let railPhrase;
  let serviceNote = '';
  const viaGC = !route && ((fromGC && !toGC && railToCity !== fromGC.hub) || (toGC && !fromGC && railFromCity !== toGC.hub));
  if (viaGC) {
    const fromIsGC = !!fromGC;
    const gcCity = fromIsGC ? railFromCity : railToCity;
    const mainCity = fromIsGC ? railToCity : railFromCity;
    const mainStation = fromIsGC ? toStation : fromStation;
    const mainRoute = RAIL_ROUTES[[mainCity, 'Seoul'].sort().join('|')] || null;
    const mainKm = mainStation ? round1(haversineKm(mainStation, RAIL_STATIONS.Seoul)) : round1(spotDistanceKm);
    const mainMinutes = mainRoute && mainRoute.minutes ? mainRoute.minutes : Math.max(25, Math.round((mainKm / FARES.rail_speed_kmh) * 60 + FARES.rail_overhead_min));
    const mainKrw = mainRoute && mainRoute.krw ? mainRoute.krw : Math.max(FARES.rail_min_fare_krw, round100(mainKm * FARES.rail_per_km_krw));
    const feedRoute = RAIL_ROUTES[[gcCity, 'Seoul'].sort().join('|')];
    service = 'KTX + ' + feedRoute.service;
    railMinutes = mainMinutes + GYEONGCHUN_TRANSFER_MIN + feedRoute.minutes;
    railKrw = mainKrw + GYEONGCHUN_TRANSFER_KRW + feedRoute.krw;
    serviceNote = ' (no KTX to ' + gcCity + ')';
    const transferTxt = GYEONGCHUN_TRANSFER_MIN + ' min, ' + formatWon(GYEONGCHUN_TRANSFER_KRW);
    railPhrase = fromIsGC
      ? feedRoute.service + ' (Gyeongchun Line) ~' + formatDurationText(feedRoute.minutes) + ' + transfer Yongsan / Cheongnyangni → Seoul Station (' + transferTxt + ') + KTX ~' + formatDurationText(mainMinutes)
      : 'KTX ~' + formatDurationText(mainMinutes) + ' + transfer Seoul Station → Yongsan / Cheongnyangni (' + transferTxt + ') + ' + feedRoute.service + ' (Gyeongchun Line) ~' + formatDurationText(feedRoute.minutes);
  } else {
    const published = !!(route && route.minutes && route.krw);
    railMinutes = route && route.minutes
      ? route.minutes
      : Math.max(25, Math.round((railKm / FARES.rail_speed_kmh) * 60 + FARES.rail_overhead_min));
    railKrw = route && route.krw
      ? route.krw
      : Math.max(FARES.rail_min_fare_krw, round100(railKm * FARES.rail_per_km_krw));
    const gcInfo = fromGC || toGC;
    if (service !== 'KTX') {
      serviceNote = gcInfo
        ? ' (' + gcInfo.service + ' from ' + gcInfo.seoulStop + ' — no KTX)'
        : (published ? ' (no direct KTX)' : ' (est., no direct KTX)');
    }
    railPhrase = service + ' ~' + formatDurationText(railMinutes);
  }
  const minutes = accessMin + waitMin + railMinutes + egressMin;
  const fare = railKrw + access.fare_krw + egress.fare_krw;
  const detail = fromStationName + ' → ' + toStationName + ' · ' + railPhrase + serviceNote +
    ' (+ ' + accessPhrase + ', ' + waitMin + ' min wait, ' + egressPhrase + ')';
  return {
    mode: 'ktx',
    label: service === 'KTX' ? 'KTX / intercity train' : service + ' / intercity train',
    minutes: minutes,
    fare_krw: round100(fare),
    taxi_krw: null,
    taxi_minutes: null,
    distance_km: round1(spotDistanceKm),
    rail_distance_km: railKm,
    rail_minutes: railMinutes,
    rail_krw: railKrw,
    rail_service: service,
    access_min: accessMin,
    access_krw: access.fare_krw,
    egress_min: egressMin,
    egress_krw: egress.fare_krw,
    access_mode: fromOwn ? access.mode : 'bus',
    egress_mode: toOwn ? egress.mode : 'bus',
    rail_wait_min: waitMin,
    from_station: fromStationName,
    to_station: toStationName,
    detail: detail,
    from_id: from.id,
    to_id: to.id,
    from_name: from.name_en,
    to_name: to.name_en,
    from_city: from.city || '',
    to_city: to.city || '',
  };
}

/** True when a spot is on Jeju Island (city "Jeju" or coordinates inside the island). */
function isJejuSpot(spot) {
  if (!spot) return false;
  if (spot.city === 'Jeju') return true;
  return hasCoords(spot) && spot.lat >= 33.0 && spot.lat <= 33.7 && spot.lng >= 126.1 && spot.lng <= 127.0;
}

/** Nearest mainland airport with flights to Jeju (by straight-line distance). */
function nearestMainlandAirport(spot) {
  if (!hasCoords(spot)) return MAINLAND_AIRPORTS[0];
  let best = MAINLAND_AIRPORTS[0];
  let bestKm = Infinity;
  MAINLAND_AIRPORTS.forEach(function (a) {
    const km = haversineKm(spot, a);
    if (km < bestKm) {
      bestKm = km;
      best = a;
    }
  });
  return best;
}

/** Trip from a stop to its airport: walk (≤1.2 km), subway/bus (≤15 km) or an airport limousine/bus (longer). */
function airportTransferInfo(spot, airport) {
  if (!hasCoords(spot) || !airport) {
    return { minutes: 60, fare_krw: 10000, mode: 'transit', km: null, detail: 'airport transfer (estimate)' };
  }
  const km = round1(haversineKm(spot, airport));
  if (km <= FARES.max_walk_km) {
    return { minutes: Math.max(4, Math.round((km / FARES.walk_speed_kmh) * 60)), fare_krw: 0, mode: 'walk', km: km, detail: 'walk ' + km + ' km' };
  }
  const roadKm = km * 1.25;
  if (km <= 15) {
    return {
      minutes: Math.round(FARES.subway_overhead_min + (roadKm / FARES.subway_speed_kmh) * 60),
      fare_krw: localAccessFare(spot.city || ''),
      mode: 'transit', km: km, detail: 'subway/bus ' + km + ' km'
    };
  }
  return {
    minutes: Math.round(15 + (roadKm / 45) * 60),
    fare_krw: 10000,
    mode: 'bus', km: km, detail: 'airport bus/limousine ' + km + ' km'
  };
}

/**
 * Mainland ↔ Jeju leg: domestic flight from the nearest mainland airport (e.g. Gimpo →
 * Jeju ~70 min) + local transfers + check-in buffer. Jeju has no railway station, so this
 * leg is never priced or labelled as KTX (one-way standard fare estimate ₩65,000).
 */
function flightLegBetween(from, to, spotDistanceKm) {
  const fromIsland = isJejuSpot(from);
  const depAirport = fromIsland ? JEJU_AIRPORT : nearestMainlandAirport(from);
  const arrAirport = fromIsland ? nearestMainlandAirport(to) : JEJU_AIRPORT;
  const access = airportTransferInfo(from, depAirport);
  const egress = airportTransferInfo(to, arrAirport);
  const flightMin = fromIsland ? arrAirport.flight_min : depAirport.flight_min;
  const flightKrw = DOMESTIC_FLIGHT_KRW;
  const waitMin = AIRPORT_BUFFER_MIN;
  const minutes = access.minutes + waitMin + flightMin + egress.minutes;
  const fare = flightKrw + access.fare_krw + egress.fare_krw;
  const depName = depAirport.name_en;
  const arrName = arrAirport.name_en;
  // Inside the parenthesised clause use the plain airport name ("Gimpo Airport", not "Gimpo Airport (GMP)").
  const depShort = depName.replace(/\s*\([^()]*\)\s*$/, '');
  const arrShort = arrName.replace(/\s*\([^()]*\)\s*$/, '');
  const detail = depName + ' → ' + arrName + ' · flight ~' + formatDurationText(flightMin) + ' (' + formatWon(flightKrw) + ' est.)' +
    ' · Jeju has no rail link — fly, not KTX' +
    ' (+ ' + access.minutes + ' min from ' + inlineName(from.name_en || 'start') + ' to ' + depShort + ', ' + waitMin + ' min check-in, ' +
    egress.minutes + ' min from ' + arrShort + ' to ' + inlineName(to.name_en || 'stop') + ')';
  // `to` is the origin on a same-day return leg — keep its label separate from the stop name.
  return {
    mode: 'flight',
    label: 'Domestic flight (est.)',
    minutes: minutes,
    fare_krw: round100(fare),
    taxi_krw: null,
    taxi_minutes: null,
    distance_km: round1(spotDistanceKm),
    flight_krw: flightKrw,
    flight_minutes: flightMin,
    access_min: access.minutes,
    access_krw: access.fare_krw,
    egress_min: egress.minutes,
    egress_krw: egress.fare_krw,
    transfer_krw: egress.fare_krw,
    transfer_min: egress.minutes,
    rail_wait_min: waitMin,
    from_airport: depName,
    to_airport: arrName,
    from_station: depName,
    to_station: arrName,
    detail: detail,
    from_id: from.id,
    to_id: to.id,
    from_name: from.name_en,
    to_name: to.name_en,
    from_city: from.city || '',
    to_city: to.city || '',
  };
}

/** Estimate one leg between two spots: walk (≤1.2 km), subway (same city), KTX (cross-city).
 *  When either end has no coordinates the leg is returned as mode 'unknown' with no distance or fare (never NaN). */
function legBetween(from, to) {
  if (!hasCoords(from) || !hasCoords(to)) {
    const missing = !hasCoords(to) ? to : from;
    return {
      mode: 'unknown',
      label: 'Location not mapped',
      minutes: 0,
      fare_krw: 0,
      taxi_krw: null,
      taxi_minutes: null,
      distance_km: null,
      detail: 'No map coordinates for ' + ((missing && missing.name_en) || 'this stop') + ' — check the address before you go.',
      from_id: from.id,
      to_id: to.id,
      from_name: from.name_en,
      to_name: to.name_en,
      from_city: from.city || '',
      to_city: to.city || '',
    };
  }
  const distance = round1(haversineKm(from, to));
  const sameCity = !from.city || !to.city || from.city === to.city;
  const fromJeju = isJejuSpot(from);
  const toJeju = isJejuSpot(to);

  // One end on Jeju Island, the other on the mainland: fly (Jeju has no rail station).
  if (fromJeju !== toJeju) return flightLegBetween(from, to, distance);
  // Both ends on Jeju: island buses/taxis only — never a train, even between far-apart spots.
  if (!(fromJeju && toJeju) && (!sameCity || distance > FARES.ktx_threshold_km)) {
    return ktxLegBetween(from, to, distance);
  }

  const roadKm = distance * 1.25;
  const taxiKrw = taxiFareKrw(roadKm);
  const taxiMinutes = Math.max(4, Math.round((roadKm / FARES.taxi_speed_kmh) * 60 + 3));

  if (distance <= FARES.max_walk_km) {
    return {
      mode: 'walk',
      label: 'Walk',
      minutes: Math.max(4, Math.round((distance / FARES.walk_speed_kmh) * 60)),
      fare_krw: 0,
      taxi_krw: taxiKrw,
      taxi_minutes: taxiMinutes,
      distance_km: distance,
      detail: distance + ' km on foot',
      from_id: from.id,
      to_id: to.id,
      from_name: from.name_en,
      to_name: to.name_en,
      from_city: from.city || '',
      to_city: to.city || '',
    };
  }

  if (fromJeju && toJeju) {
    // Jeju Island has no railway: long hops across the island run by island bus / taxi.
    return {
      mode: 'bus',
      label: 'Bus',
      minutes: Math.round(FARES.subway_overhead_min + (roadKm / 35) * 60),
      fare_krw: localAccessFare('Jeju'),
      taxi_krw: taxiKrw,
      taxi_minutes: taxiMinutes,
      distance_km: distance,
      detail: 'Jeju island bus ~' + distance + ' km (no rail on the island)',
      from_id: from.id,
      to_id: to.id,
      from_name: from.name_en,
      to_name: to.name_en,
      from_city: from.city || '',
      to_city: to.city || '',
    };
  }

  const minutes = Math.round(FARES.subway_overhead_min + (roadKm / FARES.subway_speed_kmh) * 60);
  return {
    mode: 'subway',
    label: 'Subway / bus',
    minutes: minutes,
    fare_krw: transitFareForCity(from.city || to.city),
    taxi_krw: taxiKrw,
    taxi_minutes: taxiMinutes,
    distance_km: distance,
    detail: (from.nearest_station || 'Nearest station') + ' \u2192 ' + (to.nearest_station || 'Nearest station'),
    from_station: from.nearest_station || 'Nearest station',
    to_station: to.nearest_station || 'Nearest station',
    from_id: from.id,
    to_id: to.id,
    from_name: from.name_en,
    to_name: to.name_en,
    from_city: from.city || '',
    to_city: to.city || '',
  };
}

/* ------------------------------------------------------------------ */
/* Trip extras: origin, budget style, lodging, flights, experiences    */
/* ------------------------------------------------------------------ */

/** Departure presets. `my_location` uses the visitor's GPS coords supplied via options.originCoords. */
const ORIGINS = {
  my_location: { type: 'geo', name_en: 'My location', name_ko: '내 위치' },
  icn: { type: 'airport', city: 'Incheon', lat: 37.4602, lng: 126.4407, name_en: 'Incheon Airport (ICN)', name_ko: '인천공항', nearest_station: 'Incheon Intl Airport Terminal 1' },
  seoul: { type: 'station', city: 'Seoul', lat: 37.5547, lng: 126.9707, name_en: 'Seoul Station / Myeongdong', name_ko: '서울역/명동', nearest_station: 'Seoul Station' },
  busan: { type: 'station', city: 'Busan', lat: 35.1152, lng: 129.0422, name_en: 'Busan Station', name_ko: '부산역', nearest_station: 'Busan Station' },
  jeju: { type: 'airport', city: 'Jeju', lat: 33.5104, lng: 126.4914, name_en: 'Jeju Airport', name_ko: '제주공항', nearest_station: 'Jeju Intl Airport' },
  us: { type: 'overseas', name_en: 'USA (LA/NY)', name_ko: '미국 (LA/NY)' },
  jp: { type: 'overseas', name_en: 'Japan (Tokyo)', name_ko: '일본 (도쿄)' },
  sg: { type: 'overseas', name_en: 'Singapore', name_ko: '싱가포르' },
  eu: { type: 'overseas', name_en: 'Europe (London/Paris)', name_ko: '유럽 (런던/파리)' }
};

/** Round-trip economy flight ranges in USD (low fare / regular economy / premium) by overseas origin. */
const FLIGHT_ESTIMATES_USD = {
  us: { low: [950, 1400], standard: [1150, 1900], luxury: [2800, 4500] },
  jp: { low: [180, 280], standard: [260, 420], luxury: [620, 980] },
  sg: { low: [350, 520], standard: [480, 750], luxury: [1150, 1850] },
  eu: { low: [700, 1050], standard: [950, 1500], luxury: [2400, 3900] }
};

/** 1-click budget styles: meals, snacks, transport mode, KTX class, default lodging and flight tier. */
const BUDGET_STYLES = {
  budget: {
    key: 'budget',
    lunch: [0.65, 0.9],
    dinner: [0.7, 1.0],
    snack_full: [3000, 6000],
    snack_half: [2500, 5000],
    experience_max: 8000,
    transport: 'transit',
    ktx_multiplier: 1,
    lodging: 'hostel',
    flight_tier: 'low'
  },
  standard: {
    key: 'standard',
    lunch: [0.85, 1.15],
    dinner: [0.95, 1.35],
    snack_full: [6000, 12000],
    snack_half: [4000, 8000],
    experience_max: 15000,
    transport: 'transit',
    ktx_multiplier: 1,
    lodging: 'hotel3',
    flight_tier: 'standard'
  },
  luxury: {
    key: 'luxury',
    lunch: [1.8, 2.6],
    dinner: [2.4, 3.6],
    snack_full: [12000, 22000],
    snack_half: [9000, 15000],
    experience_max: 30000,
    transport: 'taxi',
    ktx_multiplier: 1.4,
    lodging: 'hotel4',
    flight_tier: 'luxury'
  }
};

const LODGING_TIERS = {
  hostel: { krw_per_night: 45000, label_en: 'Guesthouse / hostel', label_ko: '게스트하우스/호스텔' },
  hotel3: { krw_per_night: 110000, label_en: '3-star hotel', label_ko: '3성급 호텔' },
  hotel4: { krw_per_night: 220000, label_en: '4-star+ hotel', label_ko: '4성급+ 호텔' }
};

/** 2026 AREX airport railroad + ICN transfer assumptions. */
const AREX = {
  all_stop_krw: 4750,
  all_stop_minutes: 59,
  express_krw: 11000,
  express_minutes: 43,
  wait_min: 8,
  domestic_jeju_krw: 75000,
  domestic_jeju_min: 70,
  airport_buffer_min: 120
};

/** Curated experience / food add-ons per spot (KRW per person). */
const EXPERIENCE_PRESETS = {
  gyeongbokgung: [{ id: 'hanbok', label_en: 'Hanbok rental', label_ko: '한복 대여', krw: 20000 }],
  changdeokgung: [
    { id: 'hanbok', label_en: 'Hanbok rental', label_ko: '한복 대여', krw: 20000 },
    { id: 'secret-garden', label_en: 'Secret Garden (Huwon) tour', label_ko: '후원 비밀의 정원 투어', krw: 5000 }
  ],
  'gwangjang-market': [{ id: 'bindaetteok', label_en: 'Bindaetteok + yukhoe + makgeolli', label_ko: '빈대떡+육회+막걸리', krw: 25000 }],
  'namsan-seoul-tower': [{ id: 'cablecar', label_en: 'Namsan cable car (round trip)', label_ko: '남산 케이블카 왕복', krw: 15000 }],
  'lotte-world-tower': [{ id: 'seoul-sky', label_en: 'Seoul Sky observatory ticket', label_ko: '서울스카이 전망대 입장', krw: 33000 }],
  'haeundae-beach': [{ id: 'beach-train', label_en: 'Haeundae beach train / yacht', label_ko: '해변열차/요트', krw: 20000 }],
  'jagalchi-market': [{ id: 'seafood', label_en: 'Fresh sashimi platter', label_ko: '활어회 한 상', krw: 30000 }],
  'bukchon-hanok-village': [{ id: 'hanbok', label_en: 'Hanbok rental', label_ko: '한복 대여', krw: 20000 }],
  insadong: [{ id: 'tea', label_en: 'Traditional tea set', label_ko: '전통차 한 상', krw: 12000 }],
  myeongdong: [{ id: 'street-food', label_en: 'Street food tasting', label_ko: '길거리 음식 체험', krw: 15000 }]
};

/** Fallback experience add-ons by category when a spot has no curated preset. */
const CATEGORY_EXPERIENCES = {
  royal_palace: [{ id: 'hanbok', label_en: 'Hanbok rental', label_ko: '한복 대여', krw: 20000 }],
  hanok_village: [{ id: 'hanbok', label_en: 'Hanbok rental', label_ko: '한복 대여', krw: 20000 }],
  traditional_street: [{ id: 'tea', label_en: 'Traditional tea set', label_ko: '전통차 한 상', krw: 12000 }],
  market: [{ id: 'market-food', label_en: 'Market food tasting', label_ko: '시장 먹거리 체험', krw: 15000 }],
  food_market: [{ id: 'market-food', label_en: 'Fresh seafood tasting', label_ko: '수산시장 먹거리', krw: 25000 }],
  observation_deck: [{ id: 'observatory', label_en: 'Observatory ticket', label_ko: '전망대 입장권', krw: 18000 }],
  beach: [{ id: 'beach-activity', label_en: 'Beach train / water activity', label_ko: '해변열차/수상 액티비티', krw: 20000 }],
  temple: [{ id: 'temple-tea', label_en: 'Temple tea experience', label_ko: '사찰 차 체험', krw: 10000 }],
  cafe_district: [{ id: 'cafe-set', label_en: 'Specialty cafe set', label_ko: '카페 세트', krw: 12000 }],
  theme_park: [{ id: 'rides', label_en: 'Theme park rides pass', label_ko: '테마파크 자유이용권', krw: 45000 }],
  default: [{ id: 'local-experience', label_en: 'Local guided experience', label_ko: '현지 체험 프로그램', krw: 15000 }]
};

function experiencesForSpot(spot) {
  if (!spot) return [];
  if (EXPERIENCE_PRESETS[spot.id]) return EXPERIENCE_PRESETS[spot.id].slice();
  const cat = CATEGORY_EXPERIENCES[spot.category] || CATEGORY_EXPERIENCES.default;
  return cat.map(function (e) { return Object.assign({}, e); });
}

function experiencesTotalKrw(experiences) {
  return (Array.isArray(experiences) ? experiences : []).reduce(function (a, e) {
    return a + (Number(e && e.krw) || 0);
  }, 0);
}

const KOREA_CITY_CENTERS = {
  Seoul: { lat: 37.5665, lng: 126.978 },
  Busan: { lat: 35.1796, lng: 129.0756 },
  Incheon: { lat: 37.4563, lng: 126.7052 },
  Daegu: { lat: 35.8714, lng: 128.6014 },
  Daejeon: { lat: 36.3504, lng: 127.3845 },
  Gwangju: { lat: 35.1595, lng: 126.8526 },
  Ulsan: { lat: 35.5384, lng: 129.3114 },
  Suwon: { lat: 37.2636, lng: 127.0286 },
  Jeju: { lat: 33.4996, lng: 126.5312 },
  Gyeongju: { lat: 35.8562, lng: 129.2247 },
  Jeonju: { lat: 35.8242, lng: 127.148 },
  Chuncheon: { lat: 37.8813, lng: 127.7298 },
  Gangneung: { lat: 37.7519, lng: 128.8761 },
  Changwon: { lat: 35.2281, lng: 128.6811 }
};

function inferKoreaCity(lat, lng) {
  let best = null;
  let bestKm = Infinity;
  Object.keys(KOREA_CITY_CENTERS).forEach(function (city) {
    const c = KOREA_CITY_CENTERS[city];
    const km = haversineKm({ lat: lat, lng: lng }, c);
    if (km < bestKm) { bestKm = km; best = city; }
  });
  return bestKm <= 70 ? best : null;
}

function isInKoreaCoords(lat, lng) {
  return typeof lat === 'number' && typeof lng === 'number' && isFinite(lat) && isFinite(lng) &&
    lat >= 33 && lat <= 39.5 && lng >= 124 && lng <= 132;
}

/** Round-trip flight estimate for an overseas origin id and budget style. */
function flightsForOrigin(originId, style, fxRate) {
  const est = FLIGHT_ESTIMATES_USD[originId];
  if (!est) return null;
  const profile = BUDGET_STYLES[style] || BUDGET_STYLES.standard;
  const range = est[profile.flight_tier] || est.standard;
  const fx = Number(fxRate) > 0 ? Number(fxRate) : FX_USD_KRW;
  return {
    origin_id: originId,
    label: (ORIGINS[originId] && ORIGINS[originId].name_en) || originId,
    tier: profile.flight_tier,
    low_usd: range[0],
    high_usd: range[1],
    low_krw: Math.round(range[0] * fx),
    high_krw: Math.round(range[1] * fx)
  };
}

/** Apply the luxury taxi / KTX first-class conversion to a leg between the origin and the first stop. */
function applyStyleToOriginLeg(leg, profile) {
  const out = Object.assign({}, leg);
  if (profile.transport === 'taxi' && out.mode !== 'ktx' && out.mode !== 'arex' && out.mode !== 'flight' && out.taxi_krw > 0) {
    out.mode = 'taxi';
    out.label = 'Taxi';
    out.minutes = out.taxi_minutes;
    out.fare_krw = out.taxi_krw;
    out.detail = 'Taxi ~' + out.taxi_minutes + ' min (' + out.distance_km + ' km)';
    return out;
  }
  if (out.mode === 'ktx' && profile.ktx_multiplier > 1 && out.rail_krw) {
    const extra = round100(out.rail_krw * (profile.ktx_multiplier - 1));
    out.rail_krw = round100(out.rail_krw + extra);
    out.fare_krw = round100((out.fare_krw || 0) + extra);
    out.ktx_class_multiplier = profile.ktx_multiplier;
  }
  return out;
}

/** ICN arrival leg (used for both `icn` and overseas origins): AREX/taxi + local transfer or KTX. */
function icnArrivalLeg(originId, originMeta, firstSpot, profile, opts) {
  const icn = ORIGINS.icn;
  const fromName = originMeta.name_en;
  const fromKo = originMeta.name_ko;
  const overseas = originMeta.type === 'overseas';
  const arrPrefix = overseas ? fromName + ' → ICN (arrival) → ' : fromName + ' → ';
  const base = {
    mode: 'arex',
    origin: true,
    origin_id: originId,
    origin_group: originMeta.type,
    overseas: overseas,
    from_id: 'origin-' + originId,
    to_id: firstSpot.id,
    from_name: fromName,
    from_name_ko: fromKo,
    to_name: firstSpot.name_en,
    to_name_ko: firstSpot.name_ko || '',
    distance_km: round1(haversineKm(icn, firstSpot)),
    taxi_krw: null,
    taxi_minutes: null
  };

  // Luxury: direct airport taxi to the first stop (Seoul/Incheon area) — otherwise AREX + KTX first class.
  if (profile.transport === 'taxi' && (firstSpot.city === 'Seoul' || firstSpot.city === 'Incheon')) {
    const roadKm = base.distance_km * 1.25;
    const fare = Math.max(45000, round100(taxiFareKrw(roadKm) * 1.15));
    const minutes = Math.max(35, Math.round((roadKm / 55) * 60 + 12));
    return Object.assign(base, {
      mode: 'taxi',
      label: 'Airport taxi',
      minutes: minutes,
      fare_krw: fare,
      detail: fromName + ' → ' + firstSpot.name_en + ' · taxi ~' + minutes + ' min (toll extra)',
      taxi_krw: fare,
      taxi_minutes: minutes,
      arex_krw: 0,
      arex_minutes: 0,
      transfer_krw: 0,
      transfer_min: 0
    });
  }

  const arexKrw = profile.key === 'budget' ? AREX.all_stop_krw : AREX.express_krw;
  const arexMin = profile.key === 'budget' ? AREX.all_stop_minutes : AREX.express_minutes;
  const arexLabel = profile.key === 'budget' ? 'AREX all-stop' : 'AREX express';

  if (firstSpot.city === 'Seoul') {
    const access = stationAccessInfo(firstSpot, RAIL_STATIONS.Seoul);
    const minutes = arexMin + AREX.wait_min + access.minutes;
    const fare = arexKrw + access.fare_krw;
    return Object.assign(base, {
      mode: 'arex',
      label: arexLabel + ' + transfer',
      minutes: minutes,
      fare_krw: round100(fare),
      detail: arrPrefix + 'Seoul Station · ' + arexLabel + ' ' + arexMin + ' min (' + formatWon(arexKrw) + ') + ' +
        access.minutes + ' min local transfer to ' + inlineName(firstSpot.name_en) + (access.fare_krw ? ' (' + formatWon(access.fare_krw) + ')' : ''),
      arex_krw: arexKrw,
      arex_minutes: arexMin,
      transfer_krw: access.fare_krw,
      transfer_min: access.minutes,
      transfer_detail: access.detail,
      rail_wait_min: AREX.wait_min
    });
  }

  if (isJejuSpot(firstSpot)) {
    const jejuAirport = ORIGINS.jeju;
    const access = stationAccessInfo(firstSpot, jejuAirport);
    const flightKrw = profile.key === 'budget' ? 55000 : profile.key === 'luxury' ? 120000 : AREX.domestic_jeju_krw;
    const minutes = AREX.airport_buffer_min + AREX.domestic_jeju_min + access.minutes;
    const fare = flightKrw + access.fare_krw;
    return Object.assign(base, {
      mode: 'flight',
      label: 'Domestic flight (ICN → Jeju) + transfer',
      minutes: minutes,
      fare_krw: round100(fare),
      detail: arrPrefix + 'ICN transfer (~' + AREX.airport_buffer_min + ' min) · ICN → Jeju flight ~' + AREX.domestic_jeju_min +
        ' min (' + formatWon(flightKrw) + ') + ' + access.minutes + ' min local transfer to ' + inlineName(firstSpot.name_en),
      arex_krw: 0,
      arex_minutes: 0,
      flight_krw: flightKrw,
      flight_minutes: AREX.domestic_jeju_min,
      transfer_krw: access.fare_krw,
      transfer_min: access.minutes
    });
  }

  // Other cities: AREX to Seoul Station + KTX from Seoul Station to the city + local transfer.
  const seoulStation = { id: 'seoul-station', name_en: 'Seoul Station', name_ko: '서울역', city: 'Seoul', lat: RAIL_STATIONS.Seoul.lat, lng: RAIL_STATIONS.Seoul.lng, nearest_station: 'Seoul Station' };
  const ktx = ktxLegBetween(seoulStation, firstSpot, round1(haversineKm(seoulStation, firstSpot)));
  const minutes = arexMin + AREX.wait_min + ktx.minutes;
  const fare = arexKrw + ktx.fare_krw;
  if (ktx.mode === 'subway' || ktx.mode === 'walk') {
    // Incheon / Seoul-metro city (no KTX of its own, same station hub as Seoul): AREX + local subway/bus.
    return Object.assign(base, {
      mode: 'arex',
      label: arexLabel + ' + subway',
      minutes: minutes,
      fare_krw: round100(fare),
      detail: arrPrefix + 'Seoul Station · ' + arexLabel + ' ' + arexMin + ' min (' + formatWon(arexKrw) + ') + ' + ktx.detail,
      arex_krw: arexKrw,
      arex_minutes: arexMin,
      transfer_krw: ktx.fare_krw,
      transfer_min: ktx.minutes,
      transfer_detail: ktx.detail,
      rail_wait_min: AREX.wait_min
    });
  }
  const styled = applyStyleToOriginLeg(ktx, profile);
  const railLabel = styled.rail_service && styled.rail_service !== 'KTX' ? styled.rail_service : 'KTX';
  return Object.assign(base, {
    mode: 'ktx',
    label: arexLabel + ' + ' + railLabel,
    minutes: minutes,
    fare_krw: round100(fare + (styled.fare_krw - ktx.fare_krw)),
    detail: arrPrefix + 'Seoul Station · ' + arexLabel + ' ' + arexMin + ' min (' + formatWon(arexKrw) + ') + ' + ktx.detail,
    arex_krw: arexKrw,
    arex_minutes: arexMin,
    rail_krw: styled.rail_krw,
    rail_minutes: ktx.rail_minutes,
    access_min: ktx.access_min,
    access_krw: ktx.access_krw,
    egress_min: ktx.egress_min,
    egress_krw: ktx.egress_krw,
    rail_wait_min: AREX.wait_min + ktx.rail_wait_min,
    from_station: 'ICN → ' + ktx.from_station,
    to_station: ktx.to_station
  });
}

/**
 * Build the timeline leg from the chosen origin to the first stop.
 * originId: one of ORIGINS; options: { coords: {lat,lng} for my_location, style: 'budget'|'standard'|'luxury' }
 * Returns a leg with `origin: true`, or null when the origin cannot be resolved (e.g. no GPS yet).
 */
function originLegTo(originId, firstSpot, options) {
  const opts = options || {};
  const origin = ORIGINS[originId];
  if (!origin || !firstSpot || !hasCoords(firstSpot)) return null;
  const profile = BUDGET_STYLES[opts.style] || BUDGET_STYLES.standard;

  if (originId === 'my_location') {
    const c = opts.coords;
    if (!c || !isInKoreaCoords(c.lat, c.lng)) return null;
    const city = inferKoreaCity(c.lat, c.lng) || firstSpot.city || 'Other';
    const synth = { id: 'origin-my-location', name_en: 'Your location', name_ko: '현재 위치', city: city, lat: c.lat, lng: c.lng, nearest_station: 'Your location' };
    const leg = applyStyleToOriginLeg(legBetween(synth, firstSpot), profile);
    return Object.assign(leg, {
      origin: true,
      origin_id: originId,
      origin_group: 'geo',
      overseas: false,
      from_name: origin.name_en,
      from_name_ko: origin.name_ko,
      to_name: firstSpot.name_en,
      to_name_ko: firstSpot.name_ko || '',
      detail: 'From your location · ' + leg.detail
    });
  }
  if (origin.type === 'overseas') {
    return icnArrivalLeg(originId, origin, firstSpot, profile, opts);
  }
  if (originId === 'icn') {
    return icnArrivalLeg('icn', origin, firstSpot, profile, opts);
  }
  if (originId === 'jeju' && !isJejuSpot(firstSpot)) {
    // Jeju has no rail link: fly to the mainland airport closest to the stop, then local transfer.
    const jejuSynth = { id: 'origin-jeju', name_en: origin.name_en, name_ko: origin.name_ko, city: 'Jeju', lat: origin.lat, lng: origin.lng, nearest_station: origin.nearest_station };
    const leg = applyStyleToOriginLeg(flightLegBetween(jejuSynth, firstSpot, round1(haversineKm(origin, firstSpot))), profile);
    return Object.assign(leg, {
      origin: true,
      origin_id: originId,
      origin_group: origin.type,
      overseas: false,
      label: 'Domestic flight + transfer',
      // Already at Jeju Airport: no transfer to the departure airport needed.
      minutes: leg.minutes - leg.access_min,
      fare_krw: round100(leg.flight_krw + leg.egress_krw),
      access_min: 0,
      access_krw: 0,
      from_id: 'origin-jeju',
      from_name: origin.name_en,
      from_name_ko: origin.name_ko,
      to_name: firstSpot.name_en,
      to_name_ko: firstSpot.name_ko || '',
      detail: origin.name_en + ' → ' + leg.to_airport + ' · flight ~' + formatDurationText(leg.flight_minutes) +
        ' (' + formatWon(leg.flight_krw) + ' est.) · Jeju has no rail link' +
        ' (+ ' + leg.rail_wait_min + ' min check-in, ' + leg.egress_min + ' min from ' + leg.to_airport + ' to ' + inlineName(firstSpot.name_en) + ')'
    });
  }
  const synth = { id: 'origin-' + originId, name_en: origin.name_en, name_ko: origin.name_ko, city: origin.city, lat: origin.lat, lng: origin.lng, nearest_station: origin.nearest_station || origin.name_en };
  const leg = applyStyleToOriginLeg(legBetween(synth, firstSpot), profile);
  return Object.assign(leg, {
    origin: true,
    origin_id: originId,
    origin_group: origin.type,
    overseas: false,
    from_name: origin.name_en,
    from_name_ko: origin.name_ko,
    to_name: firstSpot.name_en,
    to_name_ko: firstSpot.name_ko || '',
    detail: 'From ' + origin.name_en + ' · ' + leg.detail
  });
}

/* ------------------------------------------------------------------ */
/* Plan                                                                */
/* ------------------------------------------------------------------ */

/**
 * buildPlan(spots, { mode: 'half_day' | 'full_day', startTime: '09:30', date: 'YYYY-MM-DD', fxRate })
 * Returns a timeline: stops[] (with each stop carrying the `leg` from the previous stop), legs[], totals.
 */
function buildPlan(spots, options) {
  const opts = options || {};
  const mode = opts.mode === 'half_day' ? 'half_day' : 'full_day';
  const fxRate = Number(opts.fxRate) > 0 ? Number(opts.fxRate) : FX_USD_KRW;
  const startParsed = parseHHMM(opts.startTime || '09:30');
  const startMin = startParsed === null ? 570 : startParsed;
  const dateStr = opts.date || null;
  const maxStops = mode === 'half_day' ? HALF_DAY_MAX_STOPS : FULL_DAY_MAX_STOPS;

  const input = (Array.isArray(spots) ? spots : []).filter(function (s) {
    return !!s;
  });
  const ordered = orderSpots(input);
  const originId = opts.originId || null;
  const originLeg = originId && ordered.length
    ? originLegTo(originId, ordered[0], { coords: opts.originCoords || null, style: opts.style || 'standard' })
    : null;

  const stops = [];
  const legs = [];
  const closingWarnings = [];
  const darkWarnings = [];
  const cities = [];
  const sunsetDate = dateStr || kstTodayIso();
  let planSunsetMin = null;
  let clock = startMin;
  let elapsed = 0;
  let prev = null;
  let originUsed = false;

  for (let i = 0; i < ordered.length && stops.length < maxStops; i++) {
    const spot = ordered[i];
    let leg = null;
    if (prev) leg = legBetween(prev, spot);
    else if (originLeg && !originUsed) { leg = originLeg; originUsed = true; }
    const travel = leg ? leg.minutes : 0;
    const dur = Math.max(15, Number(spot.duration_min) || 60);
    if (stops.length > 0 && mode === 'half_day' && elapsed + travel + dur > HALF_DAY_MINUTES) break;

    let arrive = clock + travel;
    let wait = 0;
    const oc = openCloseMinutes(spot.open_hours, dateStr);
    if (oc && arrive < oc.open) {
      wait = oc.open - arrive;
      arrive += wait;
    }
    const leave = arrive + dur;
    const warnings = [];
    if (closedOnDate(spot, dateStr)) {
      warnings.push('May be closed today — closed ' + closedDaysPhrase(spot.closed_days) + '. You can swap this stop under Recognized places above.');
    }
    let overtime = 0;
    let closedOnArrival = false;
    if (oc && arrive >= oc.close) {
      closedOnArrival = true;
      overtime = Math.max(0, leave - oc.close);
      warnings.push('Likely closed when you arrive (' + spot.open_hours + ').');
    } else if (oc && leave > oc.close) {
      overtime = leave - oc.close;
      warnings.push('Closes at ' + formatHHMM(oc.close) + ' — this stop ends ' + overtime + ' min after closing.');
    }

    // Sunset / dark-hours warning for outdoor sights (beaches, nature, parks, outdoor villages).
    // e.g. Hyeopjae Beach 19:27–20:27 in December is after the ~17:33 Jeju sunset.
    let stopSunset = null;
    let darkKind = null;
    if (OUTDOOR_DARK_CATEGORIES.indexOf(spot.category) !== -1) {
      stopSunset = hasCoords(spot) ? sunsetMinutesFor(sunsetDate, spot.lat, spot.lng) : null;
      if (stopSunset !== null) {
        if (planSunsetMin === null) planSunsetMin = stopSunset;
        const sunsetStr = formatHHMM(stopSunset);
        if (arrive >= stopSunset) {
          darkKind = 'after_sunset';
          warnings.push('After sunset (~' + sunsetStr + ') — this outdoor stop will be dark. Visit earlier or swap this stop under Recognized places above.');
        } else if (leave > stopSunset) {
          darkKind = 'ends_after_sunset';
          warnings.push('Ends after sunset (~' + sunsetStr + ') — the last part of this outdoor stop is after dark.');
        }
      }
    }

    // v28 best-time note: an after-dark place (night market, night view) scheduled to end by 17:00.
    // The stop stays in the plan; the note tells the visitor to come later or swap it.
    // v29: a late-afternoon/sunset place scheduled to end by 16:00 gets the same note.
    const bestTimeText = String(spot.best_time_en || '').trim();
    if (bestTimeText && ((EVENING_BEST_TIME_RE.test(bestTimeText) && leave <= 17 * 60) ||
        (LATE_AFTERNOON_BEST_TIME_RE.test(bestTimeText) && leave <= 16 * 60))) {
      warnings.push('Best time: ' + bestTimeText + ' — this stop is planned ' + formatHHMM(arrive) + '–' + formatHHMM(leave) + ', before then. Visit later or swap this stop under Recognized places above.');
    }

    if (leg) {
      leg.wait_min = wait;
      leg.arrive = formatHHMM(arrive);
      legs.push(leg);
    }

    const arriveStr = formatHHMM(arrive);
    const leaveStr = formatHHMM(leave);
    stops.push({
      order: stops.length + 1,
      spot_id: spot.id,
      name_en: spot.name_en,
      name_ko: spot.name_ko,
      category: spot.category,
      city: spot.city,
      lat: hasCoords(spot) ? spot.lat : null,
      lng: hasCoords(spot) ? spot.lng : null,
      arrive: arriveStr,
      leave: leaveStr,
      arrive_min: arrive,
      leave_min: leave,
      duration_min: dur,
      admission_krw: spot.admission_krw == null ? null : Number(spot.admission_krw) || 0,
      avg_food_krw: spot.avg_food_krw == null ? null : Number(spot.avg_food_krw) || 0,
      open_hours: spot.open_hours || '',
      closed_days: spot.closed_days || '',
      nearest_station: spot.nearest_station || '',
      best_time_en: spot.best_time_en || '',
      tips_en: spot.tips_en || '',
      open_time: oc ? formatHHMM(oc.open) : null,
      close_time: oc ? formatHHMM(oc.close) : null,
      closing_overtime_min: overtime,
      closed_on_arrival: closedOnArrival,
      warning: warnings.length ? warnings.join(' ') : null,
      leg: leg,
    });

    if (overtime > 0 || closedOnArrival) {
      closingWarnings.push({
        spot_id: spot.id,
        name_en: spot.name_en,
        name_ko: spot.name_ko || '',
        arrive: arriveStr,
        leave: leaveStr,
        close_time: oc ? formatHHMM(oc.close) : '',
        overtime_min: overtime,
        closed_on_arrival: closedOnArrival,
      });
    }
    if (darkKind) {
      darkWarnings.push({
        spot_id: spot.id,
        name_en: spot.name_en,
        name_ko: spot.name_ko || '',
        arrive: arriveStr,
        leave: leaveStr,
        sunset: formatHHMM(stopSunset),
        kind: darkKind,
      });
    }
    if (spot.city && cities.indexOf(spot.city) === -1) cities.push(spot.city);

    clock = leave;
    elapsed += travel + wait + dur;
    prev = spot;
  }

  // Same-day return flight: a one-day plan that flies across the mainland↔Jeju gap must also
  // include a way back the same day (cost + time). Multi-day days pass noReturn:true because the
  // return happens on the last day instead.
  let returnLeg = null;
  if (opts.noReturn !== true && stops.length && ordered.length) {
    const usesFlight = legs.some(function (l) { return l.mode === 'flight'; });
    if (usesFlight && originId) {
      const lastSpot = ordered.filter(function (s) { return s.id === stops[stops.length - 1].spot_id; })[0] || null;
      const originMeta = ORIGINS[originId] || null;
      let originSynth = null;
      if (originId === 'my_location' && opts.originCoords) {
        originSynth = {
          id: 'origin-my_location', name_en: 'Your location', name_ko: '현재 위치',
          city: inferKoreaCity(opts.originCoords.lat, opts.originCoords.lng) || '',
          lat: opts.originCoords.lat, lng: opts.originCoords.lng,
        };
      } else if (originMeta && hasCoords(originMeta)) {
        originSynth = {
          id: 'origin-' + originId, name_en: originMeta.name_en, name_ko: originMeta.name_ko || '',
          city: originMeta.city || '', lat: originMeta.lat, lng: originMeta.lng,
        };
      } else if (originMeta && originMeta.type === 'overseas') {
        originSynth = {
          id: 'origin-' + originId, name_en: originMeta.name_en, name_ko: originMeta.name_ko || '',
          city: 'Incheon', lat: ORIGINS.icn.lat, lng: ORIGINS.icn.lng,
        };
      }
      if (lastSpot && originSynth) {
        const back = legBetween(lastSpot, originSynth);
        if (back.mode === 'flight') {
          returnLeg = Object.assign({}, back, {
            return: true,
            origin_id: originId,
            label: 'Return flight (est.)',
            from_id: lastSpot.id,
            from_name: lastSpot.name_en,
            to_id: 'origin-' + originId,
            to_name: originMeta ? originMeta.name_en : 'start',
            to_name_ko: originMeta ? (originMeta.name_ko || '') : '',
            detail: 'Return · ' + back.detail,
          });
          legs.push(returnLeg);
        }
      }
    }
  }

  const lastLeaveMin = stops.length ? stops[stops.length - 1].leave_min : null;
  const returnArriveMin = lastLeaveMin !== null && returnLeg ? lastLeaveMin + (returnLeg.minutes || 0) : null;
  if (returnLeg) {
    returnLeg.depart = formatHHMM(lastLeaveMin);
    returnLeg.arrive = formatHHMM(returnArriveMin);
    returnLeg.arrive_min = returnArriveMin;
    returnLeg.next_day = returnArriveMin >= 1440;
  }
  const endMin = returnLeg ? returnArriveMin : lastLeaveMin;
  const totalMinutes = endMin === null ? 0 : endMin - startMin;
  const transitMinutes = legs.reduce(function (a, l) { return a + (l.minutes || 0); }, 0);
  const displayStart = stops.length ? stops[0].arrive : formatHHMM(startMin);
  const effectiveMode = stops.length && mode !== 'half_day' && totalMinutes <= HALF_DAY_MINUTES ? 'half_day' : mode;
  return {
    engine_rev: ENGINE_REV,
    mode: mode,
    effective_mode: effectiveMode,
    date: dateStr,
    fx_rate: fxRate,
    start_time: formatHHMM(startMin),
    display_start_time: displayStart,
    end_time: endMin === null ? null : formatHHMM(endMin),
    end_next_day: !!(returnLeg && returnLeg.next_day),
    total_minutes: totalMinutes,
    transit_minutes: transitMinutes,
    cities: cities,
    multi_city: cities.length > 1,
    closing_warnings: closingWarnings,
    has_closing_warning: closingWarnings.length > 0,
    dark_warnings: darkWarnings,
    has_dark_warning: darkWarnings.length > 0,
    sunset_time: planSunsetMin === null ? null : formatHHMM(planSunsetMin),
    return_leg: returnLeg,
    origin_leg: stops.length && stops[0].leg && stops[0].leg.origin ? stops[0].leg : null,
    style: BUDGET_STYLES[opts.style] ? opts.style : 'standard',
    stops: stops,
    legs: legs,
    ordered_spot_ids: ordered.map(function (s) { return s.id; }),
    skipped_spot_ids: ordered.slice(stops.length).map(function (s) { return s.id; }),
  };
}

/* ------------------------------------------------------------------ */
/* Budget                                                              */
/* ------------------------------------------------------------------ */

/**
 * When a spot's `nearest_station` describes a bus / village-bus link (e.g. Gamcheon Culture
 * Village: "Toseong Stn Exit 6 → village bus Saha 1-1 / Seo-gu 2 to Gamjeong Elementary"),
 * that last-mile bus fare must appear in the budget. Express-bus terminals are not a ride.
 */
function stationBusRideInfo(stop) {
  const text = String((stop && stop.nearest_station) || '');
  if (!text) return null;
  const low = text.toLowerCase();
  const isBus = /\bvillage\s+bus\b|\btown\s+bus\b|\uB9C8\uC744\s*\uBC84\uC2A4|\uBC84\uC2A4/.test(low) ||
    /\bbus\s*(?:no\.?\s*)?\d+/.test(low) ||
    /\bbus\s+(?:to|toward|towards|from)\b/.test(low);
  if (!isBus) return null;
  if (/bus\s+terminal|express\s+bus|intercity\s+bus|\uC2DC\uC678\uBC84\uC2A4|\uACE0\uC18D\uBC84\uC2A4/.test(low)) {
    const routeNamed = /\bvillage\s+bus\b|\bbus\s*(?:no\.?\s*)?\d+/.test(low) || /\u2192[^;]*\bbus\b/.test(text);
    if (!routeNamed) return null;
  }
  const amounts = [];
  const re = /\u20A9\s?([\d,]{3,})/g;
  let m;
  while ((m = re.exec(text))) {
    const v = parseInt(m[1].replace(/,/g, ''), 10);
    if (v >= 500 && v <= 5000) amounts.push(v);
  }
  const fare = amounts.length ? Math.min.apply(null, amounts) : busFareForCity(stop.city || '');
  return { fare_krw: fare };
}

/** Recalculate a budget's totals/group totals from its rows (used after appending extra rows). */
function recalcBudget(b) {
  const people = Math.max(1, parseInt(b.people, 10) || 1);
  const krwLow = (b.rows || []).reduce(function (a, r) { return a + r.krw_low; }, 0);
  const krwHigh = (b.rows || []).reduce(function (a, r) { return a + r.krw_high; }, 0);
  const fx = Number(b.fx_rate) > 0 ? Number(b.fx_rate) : FX_USD_KRW;
  const toUsd = function (v) { return Math.round(v / fx); };
  b.total = { krw_low: krwLow, krw_high: krwHigh, usd_low: toUsd(krwLow), usd_high: toUsd(krwHigh) };
  b.group_total = {
    krw_low: krwLow * people,
    krw_high: krwHigh * people,
    usd_low: toUsd(krwLow * people),
    usd_high: toUsd(krwHigh * people)
  };
  return b;
}

/** Append a global row to a budget and recalc totals. */
function appendBudgetRow(b, key, label, low, high, basis) {
  const fx = Number(b.fx_rate) > 0 ? Number(b.fx_rate) : FX_USD_KRW;
  const toUsd = function (v) { return Math.round(v / fx); };
  const lo = Math.max(0, Math.round(low));
  const hi = Math.max(lo, Math.round(high));
  b.rows.push({ key: key, label: label, krw_low: lo, krw_high: hi, usd_low: toUsd(lo), usd_high: toUsd(hi), basis: basis || '' });
  return b;
}

/** Append flights + lodging rows that apply to the whole trip (multi-day combined budgets). */
function addTripGlobalRows(budget, opts, ctx) {
  const people = Math.max(1, parseInt(opts.people, 10) || 1);
  const o = opts || {};
  if (o.flights && !(budget.rows || []).some(function (r) { return r.key === 'flights'; })) {
    appendBudgetRow(budget, 'flights', 'Round-trip flights (est.)', o.flights.low_krw, o.flights.high_krw,
      'Economy round trip from ' + (o.flights.label || o.flights.origin_id || 'abroad') + ' · fare estimate per person');
  }
  const lodging = o.lodging && LODGING_TIERS[o.lodging] ? o.lodging : null;
  if (lodging && !(budget.rows || []).some(function (r) { return r.key === 'lodging'; })) {
    const nights = Math.max(1, parseInt(ctx && ctx.nights, 10) || 1);
    const rate = LODGING_TIERS[lodging].krw_per_night;
    const perPerson = Math.round((rate * nights) / people);
    appendBudgetRow(budget, 'lodging', 'Lodging', perPerson, perPerson,
      nights + ' night' + (nights > 1 ? 's' : '') + ' × ' + formatWon(rate) + ' room' + (people > 1 ? ' ÷ ' + people : ''));
  }
  recalcBudget(budget);
  return budget;
}

/**
 * Name the city / mode actually ridden for a subway or bus leg.
 * Seoul and Incheon are one metropolitan transit network (Seoul Metro · AREX · city buses), so a
 * Seoul ↔ Incheon ride is a Seoul subway/bus ride — never an "Incheon city bus" (Kali Day 6).
 */
function transitRideKind(leg) {
  const a = leg && leg.from_city ? leg.from_city : '';
  const b = leg && leg.to_city ? leg.to_city : '';
  if (a === 'Seoul' || b === 'Seoul') return 'Seoul subway/bus';
  if (a === 'Busan' || b === 'Busan') return 'Busan metro/bus';
  const city = b || a;
  return city ? city + ' city bus' : 'subway/bus';
}

/** buildBudget(plan, { fxRate, style, people, experiences, lodging, nights, flights }) → rows[] (KRW + USD ranges) and totals for ONE person. */
/** v30: natural wording for admission rows whose fee is not in the DB ("1 stop with admission not listed"). */
function admissionNotListedPhrase(count) {
  return count + (count === 1 ? ' stop with admission not listed' : ' stops with admission not listed');
}

function buildBudget(plan, options) {
  const opts = options || {};
  const fxRate = Number(opts.fxRate) > 0 ? Number(opts.fxRate) : (plan && Number(plan.fx_rate)) || FX_USD_KRW;
  const styleKey = BUDGET_STYLES[opts.style] ? opts.style : 'standard';
  const profile = BUDGET_STYLES[styleKey];
  const people = Math.max(1, Math.min(20, parseInt(opts.people, 10) || 1));
  const stops = (plan && plan.stops) || [];
  const mode = plan && (plan.effective_mode === 'half_day' || plan.effective_mode === 'full_day')
    ? plan.effective_mode
    : plan && plan.mode === 'half_day' ? 'half_day' : 'full_day';
  const toUsd = function (v) { return Math.round(v / fxRate); };
  const rows = [];

  if (!stops.length) {
    return {
      fx_rate: fxRate,
      rows: [],
      total: { krw_low: 0, krw_high: 0, usd_low: 0, usd_high: 0 },
      group_total: { krw_low: 0, krw_high: 0, usd_low: 0, usd_high: 0 },
      taxi_alternative_krw: 0,
      taxi_leg_count: 0,
      taxi_excludes_intercity: false,
      ktx_leg_count: 0,
      flight_leg_count: 0,
      last_mile_krw: 0,
      meal_count: 0,
      style: styleKey,
      people: people,
      lodging: 'none',
      nights: 0
    };
  }

  function addRow(key, label, low, high, basis) {
    const lo = Math.max(0, Math.round(low));
    const hi = Math.max(lo, Math.round(high));
    rows.push({
      key: key,
      label: label,
      krw_low: lo,
      krw_high: hi,
      usd_low: toUsd(lo),
      usd_high: toUsd(hi),
      basis: basis || '',
    });
  }

  // 1) Admission (curated DB figures; null = not listed in the source book)
  const paid = stops.filter(function (s) { return s.admission_krw > 0; });
  const freeStops = stops.filter(function (s) { return s.admission_krw === 0; });
  const admission = stops.reduce(function (a, s) { return a + (s.admission_krw || 0); }, 0);
  const unknownAdmission = stops.length - paid.length - freeStops.length;
  const admParts = paid.map(function (s) { return s.name_en + ' ' + formatWon(s.admission_krw); });
  if (freeStops.length > 0) admParts.push(freeStops.length + ' free');
  if (unknownAdmission > 0) admParts.push(admissionNotListedPhrase(unknownAdmission));
  addRow('admission', 'Admission', admission, admission, admParts.join(' + '));

  // 2) Meals (meal factors depend on the budget style; standard keeps the original numbers)
  const foodSpots = stops.filter(function (s) { return s.avg_food_krw > 0; });
  const avgMeal = foodSpots.length
    ? Math.round(foodSpots.reduce(function (a, s) { return a + s.avg_food_krw; }, 0) / foodSpots.length)
    : 13000;
  addRow('lunch', 'Lunch (1 meal)', avgMeal * profile.lunch[0], avgMeal * profile.lunch[1], 'Average meal near your stops (' + formatWon(avgMeal) + ')');
  let mealCount = 1;
  if (mode === 'full_day') {
    addRow('dinner', 'Dinner (1 meal)', avgMeal * profile.dinner[0], avgMeal * profile.dinner[1], 'Average dinner near your stops');
    mealCount = 2;
  }
  const snackRange = mode === 'full_day' ? profile.snack_full : profile.snack_half;
  addRow('snack', 'Caf\u00E9 & snacks', snackRange[0], snackRange[1], 'Coffee, street snack or dessert');

  // 2b) Experiences: concrete checked add-ons replace the generic optional-experience estimate.
  const stopIds = {};
  stops.forEach(function (s) { stopIds[s.spot_id] = true; });
  const pickedExps = (Array.isArray(opts.experiences) ? opts.experiences : []).filter(function (e) {
    return e && (!e.spot_id || stopIds[e.spot_id]);
  });
  if (pickedExps.length) {
    const expTotal = experiencesTotalKrw(pickedExps);
    addRow('experiences', 'Experiences & food', expTotal, expTotal,
      pickedExps.map(function (e) { return (e.label_en || 'Experience') + ' ' + formatWon(e.krw || 0); }).join(' + '));
  } else {
    addRow('experience', 'Optional experience', 0, profile.experience_max, 'Hanbok rental, cable car, etc. \u2014 skip it to save');
  }

  // 3) Transport (origin leg is budgeted separately in the 'Getting there' row)
  const allLegs = (plan && plan.legs) || [];
  const legs = allLegs.filter(function (l) { return !l.origin; });
  const transitLegs = legs.filter(function (l) { return l.mode === 'subway' || l.mode === 'bus'; });
  const transitTotal = transitLegs.reduce(function (a, l) { return a + (l.fare_krw || 0); }, 0);
  const lastMile = [];
  stops.forEach(function (s) {
    const info = stationBusRideInfo(s);
    if (info) lastMile.push({ name: s.name_en, krw: info.fare_krw });
  });
  const lastMileTotal = lastMile.reduce(function (a, b) { return a + b.krw; }, 0);

  // The origin leg is also read here (v27) so a station→first-stop transit ride already priced in
  // "Getting there" is not described as "all stops are within walking distance".
  const originLeg = opts.originLeg || (plan && plan.origin_leg) || null;
  let transportTotal;
  if (profile.transport === 'taxi') {
    // Luxury: city legs by taxi (meter estimate), split between travellers. Last-mile bus stays per person.
    const taxiLegs = legs.filter(function (l) { return l.taxi_krw > 0; });
    const cityTaxi = Math.round(taxiLegs.reduce(function (a, l) { return a + (l.taxi_krw || 0); }, 0) / people);
    transportTotal = cityTaxi + lastMileTotal;
    const parts = [];
    if (taxiLegs.length) parts.push(taxiLegs.length + ' taxi ride' + (taxiLegs.length > 1 ? 's' : '') + ' \u00B7 meter estimate' + (people > 1 ? ' \u00F7 ' + people : '') + ' \u00B7 ' + formatWon(cityTaxi));
    if (lastMile.length) parts.push('last-mile bus: ' + lastMile.map(function (b) { return b.name + ' ' + formatWon(b.krw); }).join(' + '));
    addRow('transport', 'Taxi (city legs)', transportTotal, transportTotal, parts.length ? parts.join(' \u00B7 ') : 'No taxi legs needed for this route');
  } else {
    transportTotal = transitTotal + lastMileTotal;
    const rideParts = [];
    if (transitLegs.length) {
      // v25 (Kali Day 5 P3): name the city/mode that was actually ridden. Before, a Busan-only
      // transfer printed the whole rate table — "1 ride · Seoul subway ₩1,550 / bus ₩1,500 ·
      // Busan metro ₩1,600" — which told the visitor neither what the ride was nor its fare.
      const groups = [];
      transitLegs.forEach(function (l) {
        const kind = transitRideKind(l);
        let g = null;
        for (let i = 0; i < groups.length; i++) if (groups[i].kind === kind) g = groups[i];
        if (!g) { g = { kind: kind, fare: l.fare_krw || 0, count: 0 }; groups.push(g); }
        g.count += 1;
      });
      if (groups.length === 1) {
        const g = groups[0];
        rideParts.push(g.count + ' ' + g.kind + ' ride' + (g.count > 1 ? 's' : '') + ' \u00B7 ' + formatWon(g.fare));
      } else {
        rideParts.push(transitLegs.length + ' ride' + (transitLegs.length > 1 ? 's' : '') + ' (mixed): ' +
          groups.map(function (g) { return g.count + ' ' + g.kind + ' ' + formatWon(g.fare); }).join(' + '));
      }
    }
    if (lastMile.length) {
      rideParts.push('last-mile bus: ' + lastMile.map(function (b) { return b.name + ' ' + formatWon(b.krw); }).join(' + '));
    }
    if (rideParts.length) {
      addRow('transport', 'Subway / bus', transportTotal, transportTotal, rideParts.join(' \u00B7 '));
    } else {
      // No subway/bus ride on this route — a ₩0 "Subway / bus" row with "No transit needed" reads as a contradiction.
      // v27 (Kali Day 7 P3): when Getting there already rode local transit to the first stop (e.g. Busan
      // Station → Haeundae Beach), do not claim that all stops are within walking distance.
      // v32 (Kali Day 12 P3): a same-city origin leg (Seoul Station → Samseong Stn, 1,550 KRW) is a
      // subway/bus leg itself (mode subway/bus, no access/egress fields) — "Getting there" already
      // carries that ride, so the ₩0 Local transit row must not say "all stops are within walking distance".
      const originLocal = originLeg && (Number(originLeg.egress_krw) > 0 || Number(originLeg.access_krw) > 0 || originLeg.egress_mode === 'transit' || originLeg.access_mode === 'transit' || originLeg.mode === 'subway' || originLeg.mode === 'bus');
      addRow('transport', 'Local transit', 0, 0, originLocal
        ? 'No rides between stops — the station → first stop ride is included in Getting there'
        : 'Not needed — all stops are within walking distance');
    }
  }

  const ktxLegs = legs.filter(function (l) { return l.mode === 'ktx' || l.mode === 'flight'; });
  const railLegs = ktxLegs.filter(function (l) { return l.mode === 'ktx'; });
  const airLegs = ktxLegs.filter(function (l) { return l.mode === 'flight'; });
  const flightLegCount = airLegs.length;
  if (ktxLegs.length) {
    const mult = profile.ktx_multiplier || 1;
    const railMultOf = function (l) { return l.rail_service && l.rail_service !== 'KTX' ? 1 : mult; };
    const railTotal = railLegs.reduce(function (a, l) { return a + (l.rail_krw ? round100(l.rail_krw * railMultOf(l)) : 0); }, 0);
    const railLocalRaw = railLegs.reduce(function (a, l) { return a + (l.access_krw || 0) + (l.egress_krw || 0); }, 0);
    const airTotal = airLegs.reduce(function (a, l) { return a + (l.flight_krw || 0); }, 0);
    const airLocal = airLegs.reduce(function (a, l) { return a + (l.access_krw || 0) + (l.egress_krw || 0); }, 0);
    const ktxTotal = round100(railTotal + railLocalRaw + airTotal + airLocal);
    // Pure-KTX rows keep the earlier basis wording (station transfers = total − rail).
    const railLocal = airLegs.length ? railLocalRaw : Math.max(0, ktxTotal - railTotal - airTotal);
    const allKtxRail = railLegs.every(function (l) { return !l.rail_service || l.rail_service === 'KTX'; });
    const firstClass = mult > 1 && railLegs.length > 0 && allKtxRail;
    let label;
    if (flightLegCount && !railLegs.length) label = 'Domestic flight';
    else if (flightLegCount) label = firstClass ? 'KTX first class + flight' : 'KTX / flight';
    else label = firstClass ? 'KTX first class' : 'KTX / intercity';
    const basisParts = [];
    if (railLegs.length) {
      let lead;
      if (firstClass) lead = railLegs.length + ' KTX first-class ride' + (railLegs.length > 1 ? 's' : '');
      else if (allKtxRail) lead = railLegs.length + ' KTX ride' + (railLegs.length > 1 ? 's' : '');
      else {
        const counts = {};
        railLegs.forEach(function (l) { const sv = l.rail_service || 'KTX'; counts[sv] = (counts[sv] || 0) + 1; });
        lead = Object.keys(counts).map(function (sv) {
          const n = counts[sv];
          if (sv.indexOf(' + ') !== -1) return n + ' rail ride' + (n > 1 ? 's' : '') + ' (' + sv + ')';
          return n + ' ' + sv + ' ride' + (n > 1 ? 's' : '');
        }).join(' + ');
      }
      basisParts.push(lead + ' \u00B7 rail ' + formatWon(railTotal) +
        (railLocal > 0 ? ' + station transfers ' + formatWon(railLocal) + ' (subway/bus to and from the stations)' : ''));
    }
    if (flightLegCount) {
      basisParts.push(flightLegCount + ' domestic flight' + (flightLegCount > 1 ? 's' : '') + ' (est., no rail link to Jeju) \u00B7 airfare ' + formatWon(airTotal) +
        (airLocal > 0 ? ' + airport transfers ' + formatWon(airLocal) : ''));
    }
    addRow('intercity', label, ktxTotal, ktxTotal, basisParts.join(' \u00B7 '));
  }

  // 4) Origin leg → first stop (AREX / taxi / KTX / walk / subway)
  if (originLeg && originLeg.fare_krw > 0) {
    const shared = originLeg.mode === 'taxi';
    const fare = shared ? Math.round(originLeg.fare_krw / people) : originLeg.fare_krw;
    const basis = (originLeg.detail || '') + (shared && people > 1 ? ' \u00F7 ' + people : '');
    addRow('origin', 'Getting there', fare, fare, basis.trim());
  }

  // 5) Flights (overseas origins) + lodging (multi-day or lodging toggle)
  if (opts.flights) {
    addRow('flights', 'Round-trip flights (est.)', opts.flights.low_krw, opts.flights.high_krw,
      'Economy round trip from ' + (opts.flights.label || opts.flights.origin_id || 'abroad') + ' \u00B7 fare estimate per person');
  }
  const lodging = opts.lodging && LODGING_TIERS[opts.lodging] ? opts.lodging : null;
  let nights = 0;
  if (lodging) {
    nights = Math.max(1, parseInt(opts.nights, 10) || 1);
    const rate = LODGING_TIERS[lodging].krw_per_night;
    const perPerson = Math.round((rate * nights) / people);
    addRow('lodging', 'Lodging', perPerson, perPerson,
      nights + ' night' + (nights > 1 ? 's' : '') + ' \u00D7 ' + formatWon(rate) + ' room' + (people > 1 ? ' \u00F7 ' + people : ''));
  }

  const krwLow = rows.reduce(function (a, r) { return a + r.krw_low; }, 0);
  const krwHigh = rows.reduce(function (a, r) { return a + r.krw_high; }, 0);
  const taxiLegs = legs.filter(function (l) { return l.taxi_krw > 0; });
  const taxiAlt = taxiLegs.reduce(function (a, l) { return a + l.taxi_krw; }, 0);

  return {
    fx_rate: fxRate,
    rows: rows,
    total: { krw_low: krwLow, krw_high: krwHigh, usd_low: toUsd(krwLow), usd_high: toUsd(krwHigh) },
    group_total: {
      krw_low: krwLow * people,
      krw_high: krwHigh * people,
      usd_low: toUsd(krwLow * people),
      usd_high: toUsd(krwHigh * people)
    },
    taxi_alternative_krw: taxiAlt,
    taxi_leg_count: taxiLegs.length,
    taxi_excludes_intercity: ktxLegs.length > 0,
    ktx_leg_count: railLegs.length,
    flight_leg_count: flightLegCount,
    last_mile_krw: lastMileTotal,
    last_mile_buses: lastMile,
    meal_count: mealCount,
    style: styleKey,
    people: people,
    lodging: lodging || 'none',
    nights: nights
  };
}

/* ------------------------------------------------------------------ */
/* Multi-day itinerary (3–30 days)                                     */
/* ------------------------------------------------------------------ */

const MAX_ITINERARY_DAYS = 30;

/** Add `offset` calendar days to a YYYY-MM-DD string (UTC math, no timezone drift). */
function addDaysIso(dateStr, offset) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return null;
  const parts = String(dateStr).split('-').map(Number);
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + (offset || 0)));
  if (isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/** Group spots by city (largest cluster first, ties in first-seen order) and order each cluster by nearest neighbour. */
function groupSpotsByCityForItinerary(spots) {
  const list = (Array.isArray(spots) ? spots : []).filter(Boolean);
  const byCity = new Map();
  list.forEach(function (s, i) {
    const city = s.city || 'Other';
    let g = byCity.get(city);
    if (!g) {
      g = { city: city, firstIndex: i, spots: [] };
      byCity.set(city, g);
    }
    g.spots.push(s);
  });
  return Array.from(byCity.values())
    .sort(function (a, b) { return b.spots.length - a.spots.length || a.firstIndex - b.firstIndex; })
    .map(function (g) { return { city: g.city, spots: orderSpots(g.spots) }; });
}

/** Flight fragment inside an intercity basis string, e.g. "1 domestic flight (est., no rail link to Jeju) · airfare ₩65,000 + airport transfers ₩20,000". */
const FLIGHT_BASIS_RE = /(\d+) domestic flights? \(est\., no rail link to Jeju\) · airfare (₩[\d,]+)(?: \+ airport transfers (₩[\d,]+))?/;
/** Rail fragment inside an intercity basis string, e.g. "1 KTX ride · rail ₩29,300 + station transfers ₩3,000 (subway/bus to and from the stations)" (mixed services join with " + "). */
// A composite service leg reads "1 rail ride (KTX + ITX-Cheongchun)" — the bracketed service list
// is part of the label (v26 / Kali Day 6: the old pattern stopped before the bracket, left the
// fragment un-parsed and printed "1 rail ride (KTX + ITX-Cheongchun) + · 1 ITX-Cheongchun ride").
const RAIL_BASIS_RE = /((?:\d+ [A-Za-z][A-Za-z0-9 -]*? rides?(?: \([A-Za-z][A-Za-z0-9 +-]*\))?)(?: \+ \d+ [A-Za-z][A-Za-z0-9 -]*? rides?(?: \([A-Za-z][A-Za-z0-9 +-]*\))?)*) · rail (₩[\d,]+)(?: \+ station transfers (₩[\d,]+) \(subway\/bus to and from the stations\))?/;
const RAIL_LEAD_TOKEN_RE = /(\d+) ([A-Za-z][A-Za-z0-9 -]*?) rides?(?: \(([A-Za-z][A-Za-z0-9 +-]*)\))?/g;

/** Strip one parsed fragment from a basis string and tidy the leftover separators. */
function stripBasisFragment(basis, fragment) {
  return basis.replace(fragment, '').replace(/^\s*·\s*/, '').replace(/\s*·\s*$/, '').replace(/\s*·\s*·\s*/g, ' · ').trim();
}

/** Sum per-day budgets into one multi-day budget (KRW + USD ranges, combined rows). */
function combineDayBudgets(dayBudgets, fxRate, opts) {
  const o = opts || {};
  const styleKey = BUDGET_STYLES[o.style] ? o.style : 'standard';
  const people = Math.max(1, Math.min(20, parseInt(o.people, 10) || 1));
  const byKey = new Map();
  let taxiAlt = 0;
  let taxiLegCount = 0;
  let ktxLegCount = 0;
  let flightLegCount = 0;
  let lastMileKrw = 0;
  let mealCount = 0;
  const toUsd = function (v) { return Math.round(v / fxRate); };
  (dayBudgets || []).forEach(function (b) {
    if (!b) return;
    taxiAlt += b.taxi_alternative_krw || 0;
    taxiLegCount += b.taxi_leg_count || 0;
    ktxLegCount += b.ktx_leg_count || 0;
    flightLegCount += b.flight_leg_count || 0;
    lastMileKrw += b.last_mile_krw || 0;
    mealCount += b.meal_count || 0;
    (b.rows || []).forEach(function (r) {
      let row = byKey.get(r.key);
      if (!row) {
        row = { key: r.key, label: r.label, krw_low: 0, krw_high: 0, bases: [], flight: null, rail: null, admission: null, count: 0 };
        byKey.set(r.key, row);
      }
      row.krw_low += r.krw_low;
      row.krw_high += r.krw_high;
      row.count += 1;
      if (r.basis) {
        let rest = r.basis;
        // Admission: sum the per-day counts instead of printing "1 no admission info · 2 no admission info"
        // (Kali Day 4: the 2-Day Admission row repeated its wording).
        if (r.key === 'admission') {
          if (!row.admission) row.admission = { paid: [], free: 0, unknown: 0 };
          String(r.basis).split(' + ').forEach(function (part) {
            const piece = part.trim();
            if (!piece) return;
            let am = /^(\d+) free$/.exec(piece);
            if (am) { row.admission.free += parseInt(am[1], 10) || 0; return; }
            // v30 wording "1 stop with admission not listed"; the old "1 no admission info" is still parsed.
            am = /^(\d+) stops? with admission not listed$/.exec(piece) || /^(\d+) no admission info$/.exec(piece);
            if (am) { row.admission.unknown += parseInt(am[1], 10) || 0; return; }
            if (row.admission.paid.indexOf(piece) === -1) row.admission.paid.push(piece);
          });
          rest = '';
        }
        if (r.key === 'intercity') {
          const rm = RAIL_BASIS_RE.exec(rest);
          if (rm) {
            if (!row.rail) row.rail = { services: [], rail: 0, local: 0 };
            RAIL_LEAD_TOKEN_RE.lastIndex = 0;
            let tm;
            while ((tm = RAIL_LEAD_TOKEN_RE.exec(rm[1]))) {
              const count = parseInt(tm[1], 10) || 0;
              const label = tm[2].trim();
              const tag = tm[3] ? tm[3].trim() : '';
              const hit = row.rail.services.filter(function (s) { return s.label.toLowerCase() === label.toLowerCase() && (s.tag || '').toLowerCase() === tag.toLowerCase(); })[0];
              if (hit) hit.count += count;
              else row.rail.services.push({ label: label, tag: tag, count: count });
            }
            row.rail.rail += parseInt(rm[2].replace(/[^\d]/g, ''), 10) || 0;
            row.rail.local += rm[3] ? (parseInt(rm[3].replace(/[^\d]/g, ''), 10) || 0) : 0;
            rest = stripBasisFragment(rest, rm[0]);
          }
          const fm = FLIGHT_BASIS_RE.exec(rest);
          if (fm) {
            if (!row.flight) row.flight = { count: 0, air: 0, local: 0 };
            row.flight.count += parseInt(fm[1], 10) || 0;
            row.flight.air += parseInt(fm[2].replace(/[^\d]/g, ''), 10) || 0;
            row.flight.local += fm[3] ? (parseInt(fm[3].replace(/[^\d]/g, ''), 10) || 0) : 0;
            rest = stripBasisFragment(rest, fm[0]);
          }
        }
        if (rest && row.bases.indexOf(rest) === -1) row.bases.push(rest);
      }
    });
  });
  const rows = Array.from(byKey.values()).map(function (r) {
    const lo = Math.max(0, Math.round(r.krw_low));
    const hi = Math.max(lo, Math.round(r.krw_high));
    // Drop the walk-only placeholder when another day actually rode transit (e.g. "last-mile bus …")
    let bases = r.bases;
    if (r.key === 'transport' && bases.length > 1) {
      const kept = bases.filter(function (b) { return b !== 'Not needed — all stops are within walking distance' && b !== 'No rides between stops — the station → first stop ride is included in Getting there'; });
      if (kept.length) bases = kept;
    }
    const otherBases = bases.length > 2 ? bases.slice(0, 2).join(' · ') + ' …' : bases.join(' · ');
    const parts = [];
    if (otherBases) parts.push(otherBases);
    if (r.rail && r.rail.services.length) {
      const services = r.rail.services.slice().sort(function (a, b) { return b.count - a.count; });
      const lead = services.map(function (s) { return s.count + ' ' + s.label + ' ride' + (s.count > 1 ? 's' : '') + (s.tag ? ' (' + s.tag + ')' : ''); }).join(' + ');
      parts.push(lead + ' · rail ' + formatWon(r.rail.rail) +
        (r.rail.local > 0 ? ' + station transfers ' + formatWon(r.rail.local) + ' (subway/bus to and from the stations)' : ''));
    }
    if (r.flight) {
      parts.push(r.flight.count + ' domestic flight' + (r.flight.count > 1 ? 's' : '') + ' (est., no rail link to Jeju) · airfare ' + formatWon(r.flight.air) +
        (r.flight.local > 0 ? ' + airport transfers ' + formatWon(r.flight.local) : ''));
    }
    const basis = parts.join(' · ');
    // Admission wording: one summed line ("1 free + 3 stops with admission not listed"), never repeated.
    let basisOut = basis;
    if (r.key === 'admission' && r.admission) {
      const bits = r.admission.paid.slice();
      if (r.admission.free > 0) bits.push(r.admission.free + ' free');
      if (r.admission.unknown > 0) bits.push(admissionNotListedPhrase(r.admission.unknown));
      basisOut = bits.join(' + ');
    }
    // Combined multi-day meal rows sum every day — say so in the label (2 meals, not "1 meal").
    let label = r.label;
    if ((r.key === 'lunch' || r.key === 'dinner') && r.count > 1) {
      label = r.label.replace(/\(1 meal\)/, '(' + r.count + ' meals)');
    }
    return {
      key: r.key,
      label: label,
      krw_low: lo,
      krw_high: hi,
      usd_low: toUsd(lo),
      usd_high: toUsd(hi),
      basis: basisOut,
    };
  });
  const krwLow = rows.reduce(function (a, r) { return a + r.krw_low; }, 0);
  const krwHigh = rows.reduce(function (a, r) { return a + r.krw_high; }, 0);
  return {
    fx_rate: fxRate,
    rows: rows,
    total: { krw_low: krwLow, krw_high: krwHigh, usd_low: toUsd(krwLow), usd_high: toUsd(krwHigh) },
    group_total: {
      krw_low: krwLow * people,
      krw_high: krwHigh * people,
      usd_low: toUsd(krwLow * people),
      usd_high: toUsd(krwHigh * people)
    },
    taxi_alternative_krw: taxiAlt,
    taxi_leg_count: taxiLegCount,
    taxi_excludes_intercity: ktxLegCount + flightLegCount > 0,
    ktx_leg_count: ktxLegCount,
    flight_leg_count: flightLegCount,
    last_mile_krw: lastMileKrw,
    meal_count: mealCount,
    style: styleKey,
    people: people
  };
}

/**
 * buildItinerary(spots, { days: 1..30, startTime: '09:30', date: 'YYYY-MM-DD', fxRate })
 *
 * Groups spots by city cluster, orders each cluster by nearest neighbour, spreads them
 * across Day 1..N (evenly, city clusters kept contiguous), and returns for every day a
 * full_day plan + KRW/USD budget. When the next day starts in another city the transfer
 * (KTX / intercity rail) is added as an interday leg with its own fare. Fewer spots than
 * days leaves honest free days instead of inventing stops.
 */
function buildItinerary(spots, options) {
  const opts = options || {};
  const rawDays = parseInt(opts.days, 10);
  const dayCount = Math.max(1, Math.min(MAX_ITINERARY_DAYS, isFinite(rawDays) ? rawDays : 1));
  const fxRate = Number(opts.fxRate) > 0 ? Number(opts.fxRate) : FX_USD_KRW;
  const startParsed = parseHHMM(opts.startTime || '09:30');
  const startMin = startParsed === null ? 570 : startParsed;
  const dateStr = opts.date || null;
  const list = (Array.isArray(spots) ? spots : []).filter(Boolean);

  const groups = groupSpotsByCityForItinerary(list);
  const ordered = [];
  groups.forEach(function (g) {
    g.spots.forEach(function (s) { ordered.push(s); });
  });
  const total = ordered.length;

  const buckets = [];
  for (let d = 0; d < dayCount; d++) buckets.push([]);
  for (let i = 0; i < total; i++) {
    const dayIdx = Math.min(dayCount - 1, Math.floor((i * dayCount) / total));
    buckets[dayIdx].push(ordered[i]);
  }

  const days = [];
  const allStops = [];
  const allLegs = [];
  const skipped = [];
  const orderedIds = [];
  let prevLastSpot = null;
  let endMin = null;

  for (let d = 0; d < dayCount; d++) {
    const dayDate = dateStr ? addDaysIso(dateStr, d) : null;
    const bucket = buckets[d];
    if (!bucket.length) {
      const emptyPlan = buildPlan([], { mode: 'full_day', startTime: formatHHMM(startMin), date: dayDate, fxRate: fxRate });
      const emptyBudget = buildBudget(emptyPlan, { fxRate: fxRate });
      days.push({
        day: d + 1,
        date: dayDate,
        empty: true,
        cities: [],
        city: '',
        summary: dayCount > 1 ? 'Free day — no stops planned yet. Add another place or explore at your own pace.' : 'No stops planned yet.',
        start_time: null,
        end_time: null,
        total_minutes: 0,
        total_stops: 0,
        stops: [],
        legs: [],
        ordered_spot_ids: [],
        skipped_spot_ids: [],
        budget: emptyBudget,
      });
      continue;
    }

    // Intercity transfer from the previous day's last stop (KTX / intercity rail).
    let transferLeg = null;
    let dayStartMin = startMin;
    if (prevLastSpot) {
      const leg = legBetween(prevLastSpot, bucket[0]);
      if (leg.mode === 'ktx' || (prevLastSpot.city && bucket[0].city && prevLastSpot.city !== bucket[0].city)) {
        transferLeg = leg;
        dayStartMin = Math.min(23 * 60 + 59, startMin + (leg.minutes || 0));
      }
    }

    const planOpts = {
      mode: 'full_day',
      startTime: formatHHMM(dayStartMin),
      date: dayDate,
      fxRate: fxRate,
      noReturn: true, // multi-day trips return on the last day, not every day
    };
    // The departure origin only attaches to Day 1's first stop.
    if (d === 0 && opts.originId) {
      planOpts.originId = opts.originId;
      planOpts.originCoords = opts.originCoords || null;
      planOpts.style = opts.style || 'standard';
    }
    const plan = buildPlan(bucket, planOpts);

    if (transferLeg && plan.stops.length) {
      transferLeg.depart = formatHHMM(startMin);
      transferLeg.arrive = plan.start_time;
      transferLeg.wait_min = 0;
      transferLeg.interday = true;
      transferLeg.from_day = d;
      transferLeg.to_day = d + 1;
      plan.legs = [transferLeg].concat(plan.legs);
      plan.stops[0].leg = transferLeg;
    }

    // Day 1 starts when the traveller leaves the origin (09:30), not when they arrive at the first stop
    // (display_start_time = 12:41 for Seoul → Andong). Days with an interday transfer also start at startMin.
    const dayStartShown = transferLeg ? formatHHMM(startMin) : plan.start_time;
    const dayTotalMinutes = plan.stops.length ? plan.stops[plan.stops.length - 1].leave_min - (parseHHMM(dayStartShown) || startMin) : 0;
    const dayPlan = Object.assign({}, plan, {
      start_time: dayStartShown,
      display_start_time: dayStartShown,
      total_minutes: dayTotalMinutes,
      // Every day of a multi-day trip is a full day (lunch + dinner), even a short Day 1 after arriving by KTX.
      effective_mode: 'full_day',
      transit_minutes: (plan.legs || []).reduce(function (a, l) { return a + (l.minutes || 0); }, 0),
    });
    const dayBudget = buildBudget(dayPlan, {
      fxRate: fxRate,
      style: opts.style,
      people: opts.people,
      experiences: opts.experiences
    });

    const cities = [];
    dayPlan.stops.forEach(function (stop) {
      stop.day = d + 1;
      if (stop.city && cities.indexOf(stop.city) === -1) cities.push(stop.city);
      allStops.push(stop);
    });
    (dayPlan.legs || []).forEach(function (l) { allLegs.push(l); });
    (dayPlan.skipped_spot_ids || []).forEach(function (id) { skipped.push(id); });
    (dayPlan.ordered_spot_ids || []).forEach(function (id) { orderedIds.push(id); });

    const daySummary = dayPlan.stops.length + (dayPlan.stops.length === 1 ? ' stop' : ' stops') +
      (cities.length ? ' in ' + cities.join(' → ') : '') + ' · ' + dayPlan.start_time + '–' + dayPlan.end_time;

    days.push({
      day: d + 1,
      date: dayDate,
      empty: false,
      cities: cities,
      city: cities.join(' → '),
      summary: daySummary,
      start_time: dayPlan.start_time,
      display_start_time: dayPlan.display_start_time,
      end_time: dayPlan.end_time,
      total_minutes: dayPlan.total_minutes,
      effective_mode: dayPlan.effective_mode,
      transit_minutes: dayPlan.transit_minutes,
      multi_city: cities.length > 1,
      closing_warnings: dayPlan.closing_warnings || [],
      has_closing_warning: (dayPlan.closing_warnings || []).length > 0,
      dark_warnings: dayPlan.dark_warnings || [],
      has_dark_warning: (dayPlan.dark_warnings || []).length > 0,
      sunset_time: dayPlan.sunset_time || null,
      total_stops: dayPlan.stops.length,
      stops: dayPlan.stops,
      legs: dayPlan.legs,
      ordered_spot_ids: dayPlan.ordered_spot_ids,
      skipped_spot_ids: dayPlan.skipped_spot_ids,
      transfer_leg: transferLeg,
      budget: dayBudget,
    });

    if (dayPlan.stops.length) {
      const lastStop = dayPlan.stops[dayPlan.stops.length - 1];
      prevLastSpot = bucket.filter(function (s) { return s.id === lastStop.spot_id; })[0] || null;
      endMin = lastStop.leave_min;
    }
  }

  const budget = combineDayBudgets(days.map(function (d) { return d.budget; }), fxRate, { style: opts.style, people: opts.people });
  // Flights + multi-night lodging apply to the whole trip: (days - 1) nights (or 1 night when lodging is on for 1 day).
  const tripNights = Math.max(1, dayCount - 1);
  addTripGlobalRows(budget, {
    flights: opts.flights,
    lodging: opts.lodging,
    people: opts.people
  }, { nights: tripNights });
  const activeDays = days.filter(function (d) { return !d.empty; });
  const allCities = [];
  const allClosing = [];
  const allDark = [];
  days.forEach(function (day) {
    (day.cities || []).forEach(function (c) { if (allCities.indexOf(c) === -1) allCities.push(c); });
    (day.closing_warnings || []).forEach(function (w) { allClosing.push(Object.assign({ day: day.day }, w)); });
    (day.dark_warnings || []).forEach(function (w) { allDark.push(Object.assign({ day: day.day }, w)); });
  });
  return {
    engine_rev: ENGINE_REV,
    mode: 'multi_day',
    day_count: dayCount,
    days: days,
    active_days: activeDays.length,
    date: dateStr,
    fx_rate: fxRate,
    start_time: formatHHMM(startMin),
    end_time: endMin === null ? null : formatHHMM(endMin),
    total_minutes: days.reduce(function (a, d) { return a + (d.total_minutes || 0); }, 0),
    total_stops: allStops.length,
    cities: allCities,
    multi_city: allCities.length > 1,
    closing_warnings: allClosing,
    has_closing_warning: allClosing.length > 0,
    dark_warnings: allDark,
    has_dark_warning: allDark.length > 0,
    stops: allStops,
    legs: allLegs,
    ordered_spot_ids: orderedIds,
    skipped_spot_ids: skipped,
    origin_leg: days.length && days[0].legs && days[0].legs.length && days[0].legs[0].origin ? days[0].legs[0] : null,
    budget: budget,
  };
}

/** Convenience: plan + budget in one call (multi-day when `mode: 'multi_day'` or `days > 1`). */
function buildTrip(spots, options) {
  const opts = Object.assign({}, options || {});
  // Overseas departures always include the round-trip flight estimate row.
  if (opts.originId && ORIGINS[opts.originId] && ORIGINS[opts.originId].type === 'overseas' && !opts.flights) {
    const fx = Number(opts.fxRate) > 0 ? Number(opts.fxRate) : FX_USD_KRW;
    opts.flights = flightsForOrigin(opts.originId, opts.style, fx);
  }
  const wantsMulti = opts.mode === 'multi_day' || opts.mode === 'itinerary' || ((!opts.mode || opts.mode === 'multi_day') && opts.days !== undefined && Number(opts.days) > 1);
  if (wantsMulti) {
    const itinerary = buildItinerary(spots, opts);
    return { plan: itinerary, budget: itinerary.budget, itinerary: itinerary };
  }
  const plan = buildPlan(spots, opts);
  const budget = buildBudget(plan, opts);
  return { plan: plan, budget: budget };
}

global.KPTEngine = Object.freeze({
  ENGINE_REV,
  FX_USD_KRW,
  FARES,
  RAIL_STATIONS,
  RAIL_ROUTES,
  JEJU_AIRPORT,
  MAINLAND_AIRPORTS,
  ORIGINS,
  FLIGHT_ESTIMATES_USD,
  BUDGET_STYLES,
  LODGING_TIERS,
  AREX,
  EXPERIENCE_PRESETS,
  CATEGORY_EXPERIENCES,
  experiencesForSpot,
  experiencesTotalKrw,
  inferKoreaCity,
  isInKoreaCoords,
  flightsForOrigin,
  originLegTo,
  recalcBudget,
  addTripGlobalRows,
  HALF_DAY_MINUTES,
  MAX_ITINERARY_DAYS,
  round1,
  round100,
  formatNumber,
  formatWon,
  formatDurationText,
  parseHHMM,
  formatHHMM,
  monthOfDate,
  kstTodayIso,
  sunsetMinutesFor,
  inlineName,
  OUTDOOR_DARK_CATEGORIES,
  monthsFromSpec,
  openCloseMinutes,
  hasCoords,
  haversineKm,
  nearestSpotByGps,
  spotsNearby,
  normalizeName,
  spotKeys,
  findSpotByName,
  normalizeCityName,
  isBroadRegionName,
  cityNamesCompatible,
  weekdayOfDate,
  closedOnDate,
  orderSpots,
  transitFareForCity,
  busFareForCity,
  localAccessFare,
  taxiFareKrw,
  stationAccessInfo,
  closestRailStationFor,
  intercityBusAccess,
  isJejuSpot,
  nearestMainlandAirport,
  airportTransferInfo,
  ktxLegBetween,
  flightLegBetween,
  legBetween,
  stationBusRideInfo,
  addDaysIso,
  buildPlan,
  buildBudget,
  buildItinerary,
  buildTrip
});
})(typeof globalThis !== "undefined" ? globalThis : this);
