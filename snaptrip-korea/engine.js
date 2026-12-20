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
 *   Busan metro 1,600 KRW (2026).
 * 1 USD ≈ 1,450 KRW (planning estimate only).
 */

const FX_USD_KRW = 1450;

const FARES = {
  seoul_subway_krw: 1550,
  seoul_bus_krw: 1500,
  busan_subway_krw: 1600,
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
};

const HALF_DAY_MINUTES = 270;
const FULL_DAY_MAX_STOPS = 7;
const HALF_DAY_MAX_STOPS = 4;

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

/** Earliest opening and latest closing time found in an `open_hours` string. NULL for 24h / unparseable. */
function openCloseMinutes(openHours) {
  const text = String(openHours || '');
  if (/24\s*h/i.test(text)) return null;
  const times = [];
  const re = /(\d{1,2}):(\d{2})/g;
  let m;
  while ((m = re.exec(text))) {
    const v = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    if (v <= 1440) times.push(v);
  }
  if (times.length < 2) return null;
  return { open: Math.min.apply(null, times), close: Math.max.apply(null, times) };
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
function findSpotByName(name, spots) {
  const q = normalizeName(name);
  if (!q || !Array.isArray(spots) || !spots.length) return null;
  const index = nameIndexFor(spots);
  const exactHit = index.exact.get(q);
  if (exactHit) return exactHit;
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

/** Taxi meter estimate: 4,800 KRW for the first 1.6 km, 100 KRW per 131 m after, +15% for slow traffic. */
function taxiFareKrw(roadKm) {
  const extra = Math.max(0, roadKm - FARES.taxi_base_km);
  const units = Math.ceil((extra * 1000) / 131);
  const meter = FARES.taxi_base_krw + units * FARES.taxi_per_131m_krw;
  return round100(meter * FARES.taxi_traffic_factor);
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
    };
  }
  const distance = round1(haversineKm(from, to));
  const sameCity = !from.city || !to.city || from.city === to.city;

  if (!sameCity || distance > FARES.ktx_threshold_km) {
    const minutes = Math.max(30, Math.round((distance / 250) * 60 + 25));
    const fare = Math.max(12000, round100(distance * FARES.ktx_per_km_krw));
    return {
      mode: 'ktx',
      label: 'KTX / intercity train',
      minutes: minutes,
      fare_krw: fare,
      taxi_krw: null,
      taxi_minutes: null,
      distance_km: distance,
      detail: (from.city || '?') + ' \u2192 ' + (to.city || '?') + ' (high-speed rail estimate)',
      from_id: from.id,
      to_id: to.id,
      from_name: from.name_en,
      to_name: to.name_en,
    };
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
    from_id: from.id,
    to_id: to.id,
    from_name: from.name_en,
    to_name: to.name_en,
  };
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

  const stops = [];
  const legs = [];
  let clock = startMin;
  let elapsed = 0;
  let prev = null;

  for (let i = 0; i < ordered.length && stops.length < maxStops; i++) {
    const spot = ordered[i];
    const leg = prev ? legBetween(prev, spot) : null;
    const travel = leg ? leg.minutes : 0;
    const dur = Math.max(15, Number(spot.duration_min) || 60);
    if (stops.length > 0 && mode === 'half_day' && elapsed + travel + dur > HALF_DAY_MINUTES) break;

    let arrive = clock + travel;
    let wait = 0;
    const oc = openCloseMinutes(spot.open_hours);
    if (oc && arrive < oc.open) {
      wait = oc.open - arrive;
      arrive += wait;
    }
    const leave = arrive + dur;
    const warnings = [];
    if (closedOnDate(spot, dateStr)) {
      warnings.push('May be closed today (' + (spot.closed_days || 'regular closing day') + '). Tap Change to swap this stop.');
    }
    if (oc && arrive >= oc.close) {
      warnings.push('Likely closed when you arrive (' + spot.open_hours + ').');
    } else if (oc && leave > oc.close) {
      warnings.push('Closes at ' + formatHHMM(oc.close) + ' — you may be cut short.');
    }

    if (leg) {
      leg.wait_min = wait;
      leg.arrive = formatHHMM(arrive);
      legs.push(leg);
    }

    stops.push({
      order: stops.length + 1,
      spot_id: spot.id,
      name_en: spot.name_en,
      name_ko: spot.name_ko,
      category: spot.category,
      city: spot.city,
      lat: hasCoords(spot) ? spot.lat : null,
      lng: hasCoords(spot) ? spot.lng : null,
      arrive: formatHHMM(arrive),
      leave: formatHHMM(leave),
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
      warning: warnings.length ? warnings.join(' ') : null,
      leg: leg,
    });

    clock = leave;
    elapsed += travel + wait + dur;
    prev = spot;
  }

  const endMin = stops.length ? stops[stops.length - 1].leave_min : null;
  return {
    mode: mode,
    date: dateStr,
    fx_rate: fxRate,
    start_time: formatHHMM(startMin),
    end_time: endMin === null ? null : formatHHMM(endMin),
    total_minutes: endMin === null ? 0 : endMin - startMin,
    stops: stops,
    legs: legs,
    ordered_spot_ids: ordered.map(function (s) { return s.id; }),
    skipped_spot_ids: ordered.slice(stops.length).map(function (s) { return s.id; }),
  };
}

/* ------------------------------------------------------------------ */
/* Budget                                                              */
/* ------------------------------------------------------------------ */

/** buildBudget(plan, { fxRate }) → rows[] (KRW + USD ranges) and totals for ONE person. */
function buildBudget(plan, options) {
  const opts = options || {};
  const fxRate = Number(opts.fxRate) > 0 ? Number(opts.fxRate) : (plan && Number(plan.fx_rate)) || FX_USD_KRW;
  const stops = (plan && plan.stops) || [];
  const mode = plan && plan.mode === 'half_day' ? 'half_day' : 'full_day';
  const toUsd = function (v) { return Math.round(v / fxRate); };
  const rows = [];

  if (!stops.length) {
    return {
      fx_rate: fxRate,
      rows: [],
      total: { krw_low: 0, krw_high: 0, usd_low: 0, usd_high: 0 },
      taxi_alternative_krw: 0,
      meal_count: 0,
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
  if (unknownAdmission > 0) admParts.push(unknownAdmission + ' no admission info');
  addRow('admission', 'Admission', admission, admission, admParts.join(' + '));

  // 2) Meals
  const foodSpots = stops.filter(function (s) { return s.avg_food_krw > 0; });
  const avgMeal = foodSpots.length
    ? Math.round(foodSpots.reduce(function (a, s) { return a + s.avg_food_krw; }, 0) / foodSpots.length)
    : 13000;
  addRow('lunch', 'Lunch (1 meal)', avgMeal * 0.85, avgMeal * 1.15, 'Average meal near your stops (' + formatWon(avgMeal) + ')');
  let mealCount = 1;
  if (mode === 'full_day') {
    addRow('dinner', 'Dinner (1 meal)', avgMeal * 0.95, avgMeal * 1.35, 'Average dinner near your stops');
    mealCount = 2;
  }
  addRow(
    'snack',
    'Caf\u00E9 & snacks',
    mode === 'full_day' ? 6000 : 4000,
    mode === 'full_day' ? 12000 : 8000,
    'Coffee, street snack or dessert'
  );
  addRow('experience', 'Optional experience', 0, 15000, 'Hanbok rental, cable car, etc. \u2014 skip it to save');

  // 3) Transport
  const legs = (plan && plan.legs) || [];
  const transitLegs = legs.filter(function (l) { return l.mode === 'subway' || l.mode === 'bus'; });
  const transitTotal = transitLegs.reduce(function (a, l) { return a + (l.fare_krw || 0); }, 0);
  const transitBasis = transitLegs.length
    ? transitLegs.length + ' ride' + (transitLegs.length > 1 ? 's' : '') + ' \u00B7 Seoul subway ' + formatWon(FARES.seoul_subway_krw) + ' / bus ' + formatWon(FARES.seoul_bus_krw) + ' \u00B7 Busan metro ' + formatWon(FARES.busan_subway_krw)
    : 'No transit needed for this route';
  addRow('transport', 'Subway / bus', transitTotal, transitTotal, transitBasis);

  const ktxLegs = legs.filter(function (l) { return l.mode === 'ktx'; });
  if (ktxLegs.length) {
    const ktxTotal = ktxLegs.reduce(function (a, l) { return a + (l.fare_krw || 0); }, 0);
    addRow('intercity', 'KTX / intercity', ktxTotal, ktxTotal, 'High-speed rail estimate');
  }

  const krwLow = rows.reduce(function (a, r) { return a + r.krw_low; }, 0);
  const krwHigh = rows.reduce(function (a, r) { return a + r.krw_high; }, 0);
  const taxiAlt = legs.reduce(function (a, l) { return a + (l.taxi_krw || 0); }, 0);

  return {
    fx_rate: fxRate,
    rows: rows,
    total: { krw_low: krwLow, krw_high: krwHigh, usd_low: toUsd(krwLow), usd_high: toUsd(krwHigh) },
    taxi_alternative_krw: taxiAlt,
    meal_count: mealCount,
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

/** Sum per-day budgets into one multi-day budget (KRW + USD ranges, combined rows). */
function combineDayBudgets(dayBudgets, fxRate) {
  const byKey = new Map();
  let taxiAlt = 0;
  let mealCount = 0;
  const toUsd = function (v) { return Math.round(v / fxRate); };
  (dayBudgets || []).forEach(function (b) {
    if (!b) return;
    taxiAlt += b.taxi_alternative_krw || 0;
    mealCount += b.meal_count || 0;
    (b.rows || []).forEach(function (r) {
      let row = byKey.get(r.key);
      if (!row) {
        row = { key: r.key, label: r.label, krw_low: 0, krw_high: 0, bases: [] };
        byKey.set(r.key, row);
      }
      row.krw_low += r.krw_low;
      row.krw_high += r.krw_high;
      if (r.basis && row.bases.indexOf(r.basis) === -1) row.bases.push(r.basis);
    });
  });
  const rows = Array.from(byKey.values()).map(function (r) {
    const lo = Math.max(0, Math.round(r.krw_low));
    const hi = Math.max(lo, Math.round(r.krw_high));
    return {
      key: r.key,
      label: r.label,
      krw_low: lo,
      krw_high: hi,
      usd_low: toUsd(lo),
      usd_high: toUsd(hi),
      basis: r.bases.length > 1 ? r.bases.slice(0, 2).join(' · ') + (r.bases.length > 2 ? ' …' : '') : r.bases[0] || '',
    };
  });
  const krwLow = rows.reduce(function (a, r) { return a + r.krw_low; }, 0);
  const krwHigh = rows.reduce(function (a, r) { return a + r.krw_high; }, 0);
  return {
    fx_rate: fxRate,
    rows: rows,
    total: { krw_low: krwLow, krw_high: krwHigh, usd_low: toUsd(krwLow), usd_high: toUsd(krwHigh) },
    taxi_alternative_krw: taxiAlt,
    meal_count: mealCount,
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

    const plan = buildPlan(bucket, {
      mode: 'full_day',
      startTime: formatHHMM(dayStartMin),
      date: dayDate,
      fxRate: fxRate,
    });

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

    const dayPlan = Object.assign({}, plan, {
      start_time: transferLeg ? formatHHMM(startMin) : plan.start_time,
      total_minutes: plan.stops.length ? plan.stops[plan.stops.length - 1].leave_min - startMin : 0,
    });
    const dayBudget = buildBudget(dayPlan, { fxRate: fxRate });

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
      end_time: dayPlan.end_time,
      total_minutes: dayPlan.total_minutes,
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

  const budget = combineDayBudgets(days.map(function (d) { return d.budget; }), fxRate);
  const activeDays = days.filter(function (d) { return !d.empty; });
  return {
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
    stops: allStops,
    legs: allLegs,
    ordered_spot_ids: orderedIds,
    skipped_spot_ids: skipped,
    budget: budget,
  };
}

/** Convenience: plan + budget in one call (multi-day when `mode: 'multi_day'` or `days > 1`). */
function buildTrip(spots, options) {
  const opts = options || {};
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
  FX_USD_KRW,
  FARES,
  HALF_DAY_MINUTES,
  MAX_ITINERARY_DAYS,
  round1,
  round100,
  formatNumber,
  formatWon,
  parseHHMM,
  formatHHMM,
  openCloseMinutes,
  hasCoords,
  haversineKm,
  nearestSpotByGps,
  spotsNearby,
  normalizeName,
  spotKeys,
  findSpotByName,
  weekdayOfDate,
  closedOnDate,
  orderSpots,
  transitFareForCity,
  taxiFareKrw,
  legBetween,
  addDaysIso,
  buildPlan,
  buildBudget,
  buildItinerary,
  buildTrip
});
})(typeof globalThis !== "undefined" ? globalThis : this);
