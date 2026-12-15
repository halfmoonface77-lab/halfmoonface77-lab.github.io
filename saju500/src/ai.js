/**
 * ai.js — 500원 리포트의 AI 풀이 연동
 *
 * 흐름
 *  1) 앱이 만세력을 계산한다(년·월·일·시주, 오행, 십성, 강약, 대운, 세운, 월운).
 *  2) `AI_CONFIG.endpoint`(Cloudflare Worker)가 설정돼 있으면 그 JSON을 보내 맞춤 풀이를 받는다.
 *  3) 받은 글은 localStorage(`saju500.aiCache.v1`)에 `사주키|질문|이번 달` 로 저장해
 *     다시 열 때는 API를 부르지 않고 바로 보여준다.
 *  4) endpoint가 없거나 네트워크·서버 오류면 로컬 조합 엔진 결과로 폴백한다.
 *
 * Worker 주소 바꾸는 법
 *  · 배포판: 아래 AI_CONFIG.endpoint 를 채우고 다시 배포
 *  · 배포 없이: 브라우저 콘솔에서 localStorage.setItem('saju500.aiEndpoint.v1', 'https://…') 후 새로고침
 */
import { currentDaeun, STEMS, tenGodOf, TEN_GOD_GROUP } from './saju-engine.js';
import { branchRelation, innerRelations, iljuInfo, flowOf, kstTodayString, QUESTION_BY_ID } from './report.js';

/** Worker가 요구하는 앱 전용 헤더 — 없으면 403 client_required */
export const CLIENT_HEADER = { 'x-saju-client': 'saju500-web/1' };

export const AI_CONFIG = {
  /** Cloudflare Worker 프록시 — Gemini 3.5 Flash-Lite 로 풀이를 만든다 */
  endpoint: 'https://saju500-ai.halfmoonface77.workers.dev',
  /** 'auto' | 'off' */
  mode: 'auto',
  /** 응답을 기다리는 최대 시간(ms) — 실측 6~13초, 느린 날·재시도 대비 여유 */
  timeoutMs: 32000,
  cacheKey: 'saju500.aiCache.v1',
  /** 캐시는 이번 달 기준으로만 쓴다 (월운이 바뀌면 새로 쓴다) */
  cacheMonths: 1,
};

const ENDPOINT_OVERRIDE_KEY = 'saju500.aiEndpoint.v1';
const KEY_OVERRIDE_KEY = 'saju500.aiKey.v1';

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

/** AI 풀이를 시도할 수 있는 상태인지 */
export function isAiEnabled() {
  return !!endpoint();
}

export function aiEndpoint() {
  return endpoint();
}

/** 이번 달 키 — 같은 달 안에서는 캐시를 쓴다 */
export function monthKey(today = kstTodayString()) {
  return String(today).slice(0, 7);
}

/**
 * 사주 식별자 = 8글자 + 성별.
 * 성별은 대운의 순행·역행을 바꾸므로 키에 반드시 들어가야 한다.
 */
export function sajuKeyOf(saju) {
  const p = saju.pillars;
  return `${p.year.ko}${p.month.ko}${p.day.ko}${p.hour ? p.hour.ko : 'X'}·${saju.gender || '여'}`;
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
  const birthInfo = {
    calendar: saju.calendar || 'solar',
    leapMonth: !!saju.isLeapMonth,
    lunarText: lunar ? `${lunar.year}년 ${lunar.isLeapMonth ? '윤' : ''}${lunar.month}월 ${lunar.day}일` : '',
    solarText: `${solar.year}.${String(solar.month).padStart(2, '0')}.${String(solar.day).padStart(2, '0')}`,
    unknownTime: !!saju.input.unknownTime,
    timeText: saju.input.unknownTime ? '모름' : `${String(saju.input.hour).padStart(2, '0')}:${String(saju.input.minute || 0).padStart(2, '0')}`,
  };
  return {
    name: saju.input.name || '',
    gender: saju.gender || '',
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
          next: next ? `${next.ganji} (${next.startAge}~${next.endAge}세, ${next.stemGod})` : '',
          relationToSpouse: branchRelation(p.day.branch.ko, ['자','축','인','묘','진','사','오','미','신','유','술','해'][cur.branchIdx]) || '',
        }
      : null,
    daewoonNote:
      cur && cur.beforeStart
        ? `아직 대운 시작 전 — 첫 대운 ${cur.ganji}는 ${cur.startAge}세(${cur.startYear}년)부터. 지금 대운이 있는 것처럼 쓰지 말 것.`
        : '',
  };
}

/** Worker로 보낼 만세력 JSON */
export function buildAiPayload(saju, questionId, opts = {}) {
  const today = opts.today || kstTodayString();
  const q = QUESTION_BY_ID[questionId] || {};
  const payload = {
    questionId,
    questionTitle: q.title || '',
    questionSub: q.sub || '',
    today,
    ...personPayload(saju, today),
  };
  if (questionId === 'match' && opts.partner) {
    payload.partner = personPayload(opts.partner, today);
    payload.partner.name = opts.partnerName || (opts.partner.input && opts.partner.input.name) || '';
  }
  return payload;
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
    // 오래된 항목 정리 (최대 60개)
    const entries = Object.entries(obj);
    if (entries.length > 60) {
      const keep = entries.slice(entries.length - 60);
      obj = Object.fromEntries(keep);
    }
    localStorage.setItem(AI_CONFIG.cacheKey, JSON.stringify(obj));
  } catch {
    /* 저장 실패 무시 */
  }
}

/**
 * AI 캐시 키 = 사주키(8글자+성별) | 이름 | 질문 | 이번 달.
 * 같은 사주라도 이름을 바꾸면 새 글이 나오고, 같은 사람·같은 질문은 재호출하지 않는다.
 */
export function aiCacheId(saju, questionId, today = kstTodayString()) {
  const name = String((saju && saju.input && saju.input.name) || '').trim();
  return `${sajuKeyOf(saju)}|${name}|${questionId}|${monthKey(today)}`;
}

export function getAiCache(saju, questionId, today = kstTodayString()) {
  const all = readCache();
  const entry = all[aiCacheId(saju, questionId, today)];
  return entry && entry.report ? entry : null;
}

export function setAiCache(saju, questionId, report, meta = {}, today = kstTodayString()) {
  const all = readCache();
  all[aiCacheId(saju, questionId, today)] = {
    report,
    createdAt: new Date().toISOString(),
    ...meta,
  };
  writeCache(all);
}

export function clearAiEntry(saju, questionId, today = kstTodayString()) {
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

/**
 * AI 풀이를 가져온다. 캐시가 있으면 네트워크를 쓰지 않는다.
 * @returns {{ok:true, report, cached?:boolean, provider?:string, model?:string} | {ok:false, error:string, status?:number}}
 */
export async function fetchAiReport(saju, questionId, opts = {}) {
  const today = opts.today || kstTodayString();
  const cached = getAiCache(saju, questionId, today);
  if (cached && !opts.force) return { ok: true, report: cached.report, cached: true, model: cached.model };

  const url = endpoint();
  if (!url) return { ok: false, error: 'no_endpoint' };

  const payload = buildAiPayload(saju, questionId, { ...opts, today });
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
    if (!res.ok || !data || !data.ok || !data.report) {
      return { ok: false, error: (data && (data.error || data.message)) || `http_${res.status}`, status: res.status };
    }
    const report = normalizeClientReport(data.report);
    if (!report) return { ok: false, error: 'ai_output_invalid' };
    setAiCache(saju, questionId, report, { provider: data.provider, model: data.model }, today);
    return { ok: true, report, provider: data.provider, model: data.model };
  } catch (err) {
    return { ok: false, error: err && err.name === 'AbortError' ? 'timeout' : String((err && err.message) || err) };
  } finally {
    clearTimeout(timer);
  }
}

/** 서버 응답을 화면이 쓰는 형태로 한 번 더 다듬는다 */
export function normalizeClientReport(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const text = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const sections = Array.isArray(obj.sections) ? obj.sections : [];
  const out = {
    kicker: text(obj.kicker, 120),
    oneLiner: text(obj.oneLiner, 200),
    sections: [],
    actions: Array.isArray(obj.actions) ? obj.actions.map((a) => text(a, 240)).filter(Boolean).slice(0, 5) : [],
    caution: text(obj.caution, 400),
    closing: text(obj.closing, 400),
  };
  for (const s of sections.slice(0, 8)) {
    if (!s) continue;
    const heading = text(s.heading, 40);
    const paras = Array.isArray(s.paragraphs) ? s.paragraphs : typeof s.paragraphs === 'string' ? [s.paragraphs] : [];
    const paragraphs = paras.map((p) => text(p, 900)).filter(Boolean).slice(0, 4);
    if (heading && paragraphs.length) out.sections.push({ heading, paragraphs });
  }
  if (out.sections.length < 3 || !out.oneLiner) return null;
  return out;
}
