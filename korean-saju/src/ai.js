/**
 * ai.js — Korean Saju 영문 AI 풀이 연동
 *
 * 흐름
 *  1) 앱이 만세력을 계산한다(년·월·일·시주, 오행, 십성, 강약, 대운, 세운, 월운).
 *  2) Cloudflare Worker(saju500-ai)에 lang:'en' 과 함께 만세력 JSON 을 보내 영문 풀이를 받는다.
 *  3) 받은 글은 localStorage(`koreansaju.aiCache.v1`)에 `사주키|이름|질문|이번 달` 로 저장한다.
 *  4) 엔드포인트가 없거나 실패하면 화면은 로컬 영문 기본 풀이로 폴백한다.
 */
import { currentDaeun, STEMS, tenGodOf, TEN_GOD_GROUP } from './saju-engine.js';
import {
  branchRelation,
  innerRelations,
  iljuInfo,
  flowOf,
  todayString,
  QUESTION_BY_ID,
  auspiciousPlan,
  newyearPlan,
  timingPlan,
} from './report.js';
import { ganjiEn, ganjiRoman, tenGodEn, formatTime12 } from './english.js';
import { utcOffsetLabel } from './cities.js';
import { situationTimeline, normalizeSituation, hashText, getFollowUp, saveFollowUp } from './prescription.js';

/** Worker가 요구하는 앱 전용 헤더 — 없으면 403 client_required */
export const CLIENT_HEADER = { 'x-saju-client': 'saju500-web/2' };

export const AI_CONFIG = {
  endpoint: 'https://saju500-ai.halfmoonface77.workers.dev',
  mode: 'auto',
  timeoutMs: 25000,
  retryDelayMs: 900,
  cacheKey: 'koreansaju.aiCache.v1',
  cacheMonths: 1,
};

const ENDPOINT_OVERRIDE_KEY = 'koreansaju.aiEndpoint.v1';
const KEY_OVERRIDE_KEY = 'koreansaju.aiKey.v1';

function endpoint() {
  if (AI_CONFIG.mode === 'off') return '';
  try {
    const v = localStorage.getItem(ENDPOINT_OVERRIDE_KEY);
    if (v && v.trim()) return v.trim();
  } catch {
    /* 저장소 접근 불가 환경 무시 */
  }
  return String(AI_CONFIG.endpoint || '').trim();
}

function sharedKey() {
  try {
    return localStorage.getItem(KEY_OVERRIDE_KEY) || '';
  } catch {
    return '';
  }
}

export function isAiEnabled() {
  return !!endpoint();
}

export function aiEndpoint() {
  return endpoint();
}

export function monthKey(today = todayString()) {
  return String(today).slice(0, 7);
}

/** 사주 식별자 = 8글자 + 성별 (성별은 대운 순행·역행을 바꾼다) */
export function sajuKeyOf(saju) {
  const p = saju.pillars;
  return `${p.year.ko}${p.month.ko}${p.day.ko}${p.hour ? p.hour.ko : 'X'}·${saju.gender === '남' || saju.gender === 'male' ? 'M' : 'F'}`;
}

/* ───────────────────────── 페이로드 ───────────────────────── */

function personPayload(saju, today) {
  if (!saju || !saju.ok) return null;
  const p = saju.pillars;
  const dm = saju.dayMaster;
  const ilju = iljuInfo(p.day.ko) || {};
  const cur = currentDaeun(saju, today);
  const next = cur ? saju.daeun.list[cur.index + 1] : null;
  const rels = innerRelations(saju).map((r) => `${r.aKo}${r.bKo} ${r.rel}`);
  const flow = flowOf(saju, today);
  const lunar = saju.lunarInfo && saju.lunarInfo.ok ? saju.lunarInfo : null;
  const solar = saju.solarInput || saju.input;
  const wall = saju.birthWall || {};
  const clock = saju.pillarClock || {};
  const birthInfo = {
    calendar: saju.calendar || 'solar',
    leapMonth: !!saju.isLeapMonth,
    lunarText: lunar ? `${lunar.year}-${lunar.isLeapMonth ? 'leap ' : ''}${lunar.month}-${lunar.day}` : '',
    solarText: `${solar.year}-${String(solar.month).padStart(2, '0')}-${String(solar.day).padStart(2, '0')}`,
    unknownTime: !!saju.input.unknownTime,
    timeText: saju.input.unknownTime ? 'unknown' : formatTime12(wall.hour ?? saju.input.hour, wall.minute ?? saju.input.minute ?? 0),
    timeText24: saju.input.unknownTime ? 'unknown' : `${String(wall.hour ?? saju.input.hour).padStart(2, '0')}:${String(wall.minute ?? saju.input.minute ?? 0).padStart(2, '0')}`,
    timezone: saju.birthTz || 'Asia/Seoul',
    utcOffset: utcOffsetLabel(saju.actualOffsetMinutes ?? 540),
    dstApplied: (saju.dstShiftMinutes || 0) !== 0,
    trueSolarTime: saju.input.unknownTime ? 'unknown' : `${String(clock.hour ?? 0).padStart(2, '0')}:${String(clock.minute ?? 0).padStart(2, '0')}`,
    solarCorrectionMinutes: saju.solarCorrectionMinutes || 0,
    location: saju.birthLocation || '',
  };
  return {
    name: saju.input.name || '',
    gender: saju.gender === '남' || saju.gender === 'male' ? 'male' : 'female',
    birthInfo,
    pillars: {
      year: p.year.ko,
      month: p.month.ko,
      day: p.day.ko,
      hour: p.hour ? p.hour.ko : '',
      hanja: {
        year: p.year.han,
        month: p.month.han,
        day: p.day.han,
        hour: p.hour ? p.hour.han : '',
      },
    },
    dayMaster: {
      stem: dm.ko,
      hanja: dm.han,
      element: dm.el,
      yinYang: dm.yang ? '양' : '음',
      iljuTitle: ilju.title || '',
      dayBranch: p.day.branch.ko,
      dayBranchElement: p.day.branch.el,
    },
    spousePalace: (() => {
      const main = p.day.branch.hidden[0];
      const stemIdx = STEMS.findIndex((x) => x.ko === main);
      const god = tenGodOf(dm.stemIdx, stemIdx);
      return `${god}(${TEN_GOD_GROUP[god]})`;
    })(),
    counts: saju.counts,
    percents: saju.percents,
    strength: {
      label: saju.strength.label,
      level: saju.strength.level,
      supportPct: saju.strength.supportPct,
      yongsin: saju.strength.yongsin,
    },
    tenGodCounts: saju.tenGodCounts,
    season: {
      season: saju.seasonal.season,
      monthBranch: saju.seasonal.monthBranch,
      monthBranchElement: saju.seasonal.monthBranchEl,
      johu: saju.seasonal.조후,
    },
    sinsal: [...new Set(saju.sinsal.map((s) => s.name))],
    relations: rels,
    sewoon: { ganji: flow.yearGanji, tenGod: flow.yearTenGod, group: flow.yearGroup },
    monthFlow: { ganji: flow.monthGanji, tenGod: flow.monthTenGod, group: flow.monthGroup, jeol: flow.monthJeol },
    daewoon: cur && !cur.beforeStart
      ? {
          ganji: cur.ganji,
          startAge: cur.startAge,
          endAge: cur.endAge,
          startYear: cur.startYear,
          endYear: cur.endYear,
          tenGod: cur.stemGod,
          group: cur.group,
          direction: saju.daeun.direction,
          age: cur.age,
          next: next ? `${ganjiEn(next.ganji)} (age ${next.startAge}–${next.endAge}, ${tenGodEn(next.stemGod).name})` : '',
          relationToSpouse: branchRelation(p.day.branch.ko, ['자', '축', '인', '묘', '진', '사', '오', '미', '신', '유', '술', '해'][cur.branchIdx]) || '',
        }
      : null,
    daewoonNote:
      cur && cur.beforeStart
        ? `The first 10-year cycle (${cur.ganji}) has not started yet — it begins at age ${cur.startAge} (${cur.startYear}). Do not write as if a 10-year flow is active now.`
        : '',
  };
}

/** Worker로 보낼 만세력 JSON (lang:'en') */
export function buildAiPayload(saju, questionId, opts = {}) {
  const today = opts.today || todayString();
  const q = QUESTION_BY_ID[questionId] || {};
  const payload = {
    lang: 'en',
    questionId,
    questionTitle: q.title || '',
    questionSub: q.sub || '',
    today,
    ...personPayload(saju, today),
  };
  // 택일·신년운세는 앱이 계산한 실제 날짜·간지를 넘긴다 (AI가 날짜를 만들지 않게)
  if (questionId === 'auspicious') payload.auspicious = auspiciousPayload(auspiciousPlan(saju, today));
  if (questionId === 'newyear') payload.newyear = newyearPayload(newyearPlan(saju));
  // 시기(timing) — 앞으로 6개월 월운 표 + 질문별 신호. Worker 는 이 표에 있는 달만 시기로 쓴다.
  payload.timing = timingPlan(saju, today, questionId);
  // Saju Prescription — one-line situation + engine-picked 6-month dates (+ one follow-up)
  if (questionId === 'situation') {
    payload.situation = { text: normalizeSituation(opts.situation || '') };
    const tl = opts.timeline || situationTimeline(saju, today);
    payload.timeline = (tl.events || []).map((e) => ({
      date: e.date,
      kind: e.kind,
      month: e.month,
      day: e.day,
      weekday: e.weekday,
      ganji: e.ganji,
      monthGanji: e.monthGanji,
      tag: e.tag,
      relation: e.relation,
      score: e.monthScore,
    }));
    if (opts.followUp) payload.followUp = opts.followUp;
  }
  return payload;
}

export function auspiciousPayload(plan) {
  const brief = (d) => ({
    date: d.date,
    weekday: d.label.replace(/^.*\((\w+)\)$/, '$1'),
    ganji: d.ganji,
    hanja: d.hanja,
    tenGod: d.tenGod,
    group: d.group,
    goodFor: d.goodFor,
    notes: d.notes || [],
  });
  return {
    today: plan.today,
    from: plan.from,
    to: plan.to,
    spanDays: plan.spanDays,
    days: plan.days.map((d) => ({ rank: d.rank, label: d.label, ...brief(d) })),
    avoid: plan.avoid.map((d) => ({ label: d.label, ...brief(d) })),
    basis: plan.basis,
  };
}

export function newyearPayload(plan) {
  return {
    year: plan.year,
    ganji: plan.ganji,
    hanja: plan.hanja,
    ipchun: plan.ipchun ? { y: plan.ipchun.y, m: plan.ipchun.m, d: plan.ipchun.d } : null,
    seun: plan.seun,
    months: plan.months.map((m) => ({
      month: m.month,
      ganji: m.ganji,
      hanja: m.hanja,
      tenGod: m.tenGod,
      group: m.group,
      yearGanji: m.yearGanji,
      beforeIpchun: !!m.beforeIpchun,
    })),
    good: plan.good.map((m) => m.month),
    caution: plan.caution.map((m) => m.month),
  };
}

/* ───────────────────────── 캐시 ───────────────────────── */

function readCache() {
  try {
    const raw = localStorage.getItem(AI_CONFIG.cacheKey);
    const obj = raw ? JSON.parse(raw) : null;
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

function writeCache(obj) {
  try {
    const entries = Object.entries(obj);
    if (entries.length > 60) obj = Object.fromEntries(entries.slice(entries.length - 60));
    localStorage.setItem(AI_CONFIG.cacheKey, JSON.stringify(obj));
  } catch {
    /* 저장 실패 무시 */
  }
}

export function aiCacheId(saju, questionId, today = todayString()) {
  const name = String((saju && saju.input && saju.input.name) || '').trim();
  const period = questionId === 'auspicious' ? today : monthKey(today);
  return `${sajuKeyOf(saju)}|${name}|${questionId}|${period}`;
}

/** Prescription cache id — chart + name + situation hash + this month */
export function rxCacheId(saju, situation, today = todayString()) {
  const name = String((saju && saju.input && saju.input.name) || '').trim();
  return `${sajuKeyOf(saju)}|${name}|situation:${hashText(normalizeSituation(situation))}|${monthKey(today)}`;
}

export function getRxCache(saju, situation, today = todayString()) {
  const all = readCache();
  const entry = all[rxCacheId(saju, situation, today)];
  return entry && entry.report ? entry : null;
}

export function setRxCache(saju, situation, report, meta = {}, today = todayString()) {
  const all = readCache();
  all[rxCacheId(saju, situation, today)] = { report, createdAt: new Date().toISOString(), ...meta };
  writeCache(all);
}

export function clearRxEntry(saju, situation, today = todayString()) {
  const all = readCache();
  const id = rxCacheId(saju, situation, today);
  if (all[id]) {
    delete all[id];
    writeCache(all);
  }
}

export function getAiCache(saju, questionId, today = todayString()) {
  const all = readCache();
  const entry = all[aiCacheId(saju, questionId, today)];
  return entry && entry.report ? entry : null;
}

export function setAiCache(saju, questionId, report, meta = {}, today = todayString()) {
  const all = readCache();
  all[aiCacheId(saju, questionId, today)] = { report, createdAt: new Date().toISOString(), ...meta };
  writeCache(all);
}

export function clearAiEntry(saju, questionId, today = todayString()) {
  const all = readCache();
  const id = aiCacheId(saju, questionId, today);
  if (all[id]) {
    delete all[id];
    writeCache(all);
  }
}

export function clearAiCache() {
  try {
    localStorage.removeItem(AI_CONFIG.cacheKey);
  } catch {
    /* 무시 */
  }
}

/* ───────────────────────── 호출 ───────────────────────── */

export async function fetchAiReport(saju, questionId, opts = {}) {
  const today = opts.today || todayString();
  const cached = getAiCache(saju, questionId, today);
  if (cached && !opts.force) return { ok: true, report: cached.report, cached: true, model: cached.model };

  const url = endpoint();
  if (!url) return { ok: false, error: 'no_endpoint' };

  const first = await attemptAiReport(url, saju, questionId, opts, today);
  if (first.ok || !retryableAiError(first)) return first;

  await new Promise((r) => setTimeout(r, AI_CONFIG.retryDelayMs));
  const second = await attemptAiReport(url, saju, questionId, opts, today);
  return second.ok ? { ...second, retried: true } : { ...second, retried: true, firstError: first.error };
}

export function retryableAiError(res) {
  if (!res || res.ok) return false;
  if (res.status === 429 || res.status >= 500) return true;
  return ['timeout', 'network', 'aborted', 'ai_output_invalid', 'provider_error'].includes(res.error) || res.status === undefined;
}

export function aiErrorText(error) {
  if (error === 'daily_limit_reached') return 'The AI reader has reached today\'s limit — it wakes up again tomorrow.';
  if (error === 'rate_limited') return 'Too many requests in a moment — try again in a minute.';
  if (error === 'network') return 'Showing the built-in reading for now.';
  return 'The AI reader is busy right now — tap to try again.';
}

export function aiRetryHelpful(error) {
  return !!error && error !== 'network' && error !== 'no_endpoint';
}

const RX_FOLLOW_MAX = 60;

async function postAi(url, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_CONFIG.timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...CLIENT_HEADER,
        ...(sharedKey() ? { 'x-saju-key': sharedKey() } : {}),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok) {
      return { ok: false, error: (data && (data.error || data.message)) || `http_${res.status}`, status: res.status };
    }
    return { ok: true, data, status: res.status };
  } catch (err) {
    const aborted = err && err.name === 'AbortError';
    const network = err && (err.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(String(err.message || '')));
    return { ok: false, error: aborted ? 'timeout' : network ? 'network' : String((err && err.message) || err) };
  } finally {
    clearTimeout(timer);
  }
}

async function attemptAiReport(url, saju, questionId, opts, today) {
  const payload = buildAiPayload(saju, questionId, { ...opts, today });
  const posted = await postAi(url, payload);
  if (!posted.ok) return posted;
  const { data, status } = posted;
  if (!data.report) return { ok: false, error: (data && (data.error || data.message)) || `http_${status}`, status };
  const report = normalizeClientReport(data.report);
  if (!report) return { ok: false, error: 'ai_output_invalid', status };
  if (questionId === 'situation') {
    setRxCache(saju, opts.situation || '', report, { provider: data.provider, model: data.model }, today);
  } else {
    setAiCache(saju, questionId, report, { provider: data.provider, model: data.model }, today);
  }
  return { ok: true, report, provider: data.provider, model: data.model, elapsedMs: data.elapsedMs, tries: data.tries };
}

/** Saju Prescription — one-line situation → prescription note (cached per chart·situation·month) */
export async function fetchSituationReport(saju, situation, opts = {}) {
  const today = opts.today || todayString();
  const cached = getRxCache(saju, situation, today);
  if (cached && !opts.force) return { ok: true, report: cached.report, cached: true, model: cached.model };
  const url = endpoint();
  if (!url) return { ok: false, error: 'no_endpoint' };
  const nextOpts = { ...opts, situation, today };
  const first = await attemptAiReport(url, saju, 'situation', nextOpts, today);
  if (first.ok || !retryableAiError(first)) return first;
  await new Promise((r) => setTimeout(r, AI_CONFIG.retryDelayMs));
  const second = await attemptAiReport(url, saju, 'situation', nextOpts, today);
  return second.ok ? { ...second, retried: true } : { ...second, retried: true, firstError: first.error };
}

function compactRxPrevious(report) {
  if (!report || typeof report !== 'object') return {};
  return {
    oneLiner: String(report.oneLiner || '').slice(0, 180),
    sections: (report.sections || []).slice(0, 3).map((s) => ({
      heading: String(s.heading || '').slice(0, 40),
      paragraphs: (s.paragraphs || []).slice(0, 2).map((p) => String(p).slice(0, 260)),
    })),
    actions: (report.actions || []).slice(0, 3).map((a) => String(a).slice(0, 120)),
  };
}

/** One follow-up — saves the answer and marks the prescription's single follow-up as used */
export async function fetchSituationFollowUp(saju, situation, followUp, opts = {}) {
  const today = opts.today || todayString();
  const cachedFollow = getFollowUp(saju, situation);
  if (cachedFollow.used && !opts.force) return { ok: true, cached: true, answer: cachedFollow.entry.answer, entry: cachedFollow.entry };
  const url = endpoint();
  if (!url) return { ok: false, error: 'no_endpoint' };
  const question = String((followUp && followUp.question) || '').trim().slice(0, RX_FOLLOW_MAX);
  if (!question) return { ok: false, error: 'followup_empty' };
  const payload = buildAiPayload(saju, 'situation', {
    today,
    situation,
    timeline: opts.timeline,
    followUp: {
      kind: (followUp && followUp.kind) || 'custom',
      question,
      previous: compactRxPrevious(opts.previous),
    },
  });
  const first = await postAi(url, payload);
  let res = first;
  if (!res.ok && retryableAiError(res)) {
    await new Promise((r) => setTimeout(r, AI_CONFIG.retryDelayMs));
    res = await postAi(url, payload);
  }
  if (!res.ok) return res;
  const data = res.data || {};
  const raw = (data.followUp && data.followUp.answer) || data.answer || '';
  const answer = String(raw).replace(/\s+/g, ' ').trim().slice(0, 700);
  if (answer.length < 15) return { ok: false, error: 'ai_output_invalid', status: res.status };
  const entry = { question, kind: payload.followUp.kind, answer, at: new Date().toISOString() };
  saveFollowUp(saju, situation, entry);
  return { ok: true, answer, entry, provider: data.provider, model: data.model, elapsedMs: data.elapsedMs };
}

/** 서버 응답을 화면이 쓰는 형태로 한 번 더 다듬는다 */
export function normalizeClientReport(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const text = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const sections = Array.isArray(obj.sections) ? obj.sections : [];
  const out = {
    kicker: text(obj.kicker, 140),
    oneLiner: text(obj.oneLiner, 260),
    tldr: Array.isArray(obj.tldr) ? obj.tldr.map((x) => text(x, 200)).filter(Boolean).slice(0, 4) : [],
    keywords: Array.isArray(obj.keywords) ? obj.keywords.map((k) => text(k, 32)).filter(Boolean).slice(0, 3) : [],
    sections: [],
    actions: Array.isArray(obj.actions) ? obj.actions.map((a) => text(a, 300)).filter(Boolean).slice(0, 5) : [],
    caution: text(obj.caution, 500),
    closing: text(obj.closing, 500),
  };
  for (const s of sections.slice(0, 8)) {
    if (!s) continue;
    const heading = text(s.heading, 80);
    const paras = Array.isArray(s.paragraphs) ? s.paragraphs : typeof s.paragraphs === 'string' ? [s.paragraphs] : [];
    const paragraphs = paras.map((p) => text(p, 1200)).filter(Boolean).slice(0, 5);
    if (heading && paragraphs.length) out.sections.push({ heading, paragraphs });
  }
  if (out.sections.length < 3 || !out.oneLiner) return null;
  return out;
}
