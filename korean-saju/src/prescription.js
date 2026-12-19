/**
 * prescription.js — "Saju Prescription" (one-line situation → prescription note → 1 follow-up → 6-month .ics)
 *
 * Global (English) twin of the Korean app's 2nd-stage differentiation product.
 *  · checkSituation(): clean one-line situation + privacy / sensitive-topic guardrails
 *  · situationTimeline(): timingPlan() 6-month table + dayFortune() → 2 opportunity + 2 caution days
 *  · buildIcs(): RFC 5545 .ics (UTF-8 · CRLF · 75-octet folding · escaping · all-day events)
 *  · getFollowUp()/saveFollowUp(): one follow-up per prescription + cached answer
 *  · localPrescription(): built-in engine fallback when AI is unavailable
 */
import { timingPlan, dayFortune, todayString } from './report.js';
import { ganjiEn, ganjiRoman, dateLabelEn, monthName, weekdayShort, strengthEn, SEASON_EN } from './english.js';

export const RX_PRODUCT = {
  id: 'situation',
  emoji: '💊',
  title: 'Saju Prescription',
  sub: 'One line about your situation → which month to act, which to hold back in',
  teaser: 'Prescription note + 1 follow-up + 6-month timing calendar (.ics)',
  priceCents: 299,
  maxLen: 120,
  recommendedLen: 80,
  followMaxLen: 60,
  examples: [
    'Should I accept the job offer this month?',
    'Should I text them first?',
    'Should I sign the contract now?',
    'Should I move the interview date?',
  ],
  followUps: [
    { id: 'why', text: 'Why did it come out this way?' },
    { id: 'when', text: 'Then when is the best time?' },
  ],
};

const RX_TEXT_KEY = 'koreansaju.rxText.v1';
const FOLLOW_KEY = 'koreansaju.rxFollowUp.v1';

const pad2 = (n) => String(n).padStart(2, '0');

/** Short stable string hash (FNV-1a) — for cache/file ids only (not security) */
export function hashText(str) {
  let h = 0x811c9dc5;
  const s = String(str == null ? '' : str);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36).padStart(7, '0');
}

export function normalizeSituation(text) {
  return String(text == null ? '' : text)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, RX_PRODUCT.maxLen);
}

const GUARD_RULES = [
  {
    kind: 'pii',
    re: /(\d{6}\s*[-–]?\s*\d{7})|((?:01[016789])[-.\s]?\d{3,4}[-.\s]?\d{4})|([\w.+-]+@[\w-]+\.[\w.]{2,})/,
    notice: "Don't include ID numbers, phone numbers or email addresses — just your situation in one line.",
  },
  {
    kind: 'selfharm',
    re: /(suicid|kill\s+myself|end\s+my\s+life|self[-\s]?harm|hurt\s+myself|want\s+to\s+die)/i,
    notice: "If things feel this heavy, please tell a real person first — call or text 988 (Suicide & Crisis Lifeline, US) or your local crisis line. Don't carry it alone.",
  },
  {
    kind: 'medical',
    re: /\b(diagnos\w*|prescri\w*|surgery|chemo\w*|cancer|depression|anxiety\s+disorder|pregnan\w*|disease|symptom\w*|medication|dosage)\b/i,
    notice: "Saju can't answer health, diagnosis, medicine or surgery questions — please ask a doctor. You can still ask about timing for rest or energy habits.",
  },
  {
    kind: 'legal',
    re: /\b(lawsuit|sue\b|suing|court\s+case|judge|verdict|lawyer|attorney|charges|prosecut\w*|illegal)\b/i,
    notice: "Saju can't give legal judgment about lawsuits or charges — please talk to a lawyer. You can still ask whether to wait on a personal decision.",
  },
  {
    kind: 'investment',
    re: /\b(buy\s+(?:this\s+)?stock|sell\s+(?:this\s+)?stock|which\s+stock|stock\s+pick|bitcoin|ethereum|crypto|token\s+to\s+buy|options\s+trade|leverage)\b/i,
    notice: "Saju doesn't pick stocks or coins to buy or sell. Check whether it's money you can afford to lose — or ask about the timing of spending more broadly.",
  },
  {
    kind: 'abuse',
    re: /\b(kill\s+(?:him|her|them)|hurt\s+(?:him|her|them)|threaten|doxx?|harass|defame)\b/i,
    notice: "I can't help with anything that harms or defames another person. Describe the situation you want to protect yourself in instead.",
  },
];

/** Clean + guard the one-line situation */
export function checkSituation(text) {
  const clean = normalizeSituation(text);
  if (!clean) return { ok: false, kind: 'empty', notice: 'Write your situation in one line.', text: '' };
  if (clean.length < 2) return { ok: false, kind: 'short', notice: 'Add a little more detail to your situation.', text: clean };
  for (const rule of GUARD_RULES) {
    if (rule.re.test(clean)) {
      return { ok: false, blocked: true, kind: rule.kind, notice: rule.notice, text: clean };
    }
  }
  return { ok: true, text: clean, remaining: RX_PRODUCT.maxLen - clean.length };
}

export const RX_PRIVACY_NOTE =
  'No real names, phone numbers or ID numbers. Your one line is used only to write the AI prescription and is not stored on our server. For reflection and entertainment — not medical, legal or financial advice.';

/* ───────────────────────── 6-month timing radar ───────────────────────── */

const GROUP_WORD = { 비겁: 'self-drive', 인성: 'learning', 식상: 'expression', 재성: 'money', 관성: 'responsibility' };
/** Best-month energy type → the concrete thing to do that month */
const GOOD_MONTH_TODO_EN = {
  비겁: 'starting something new or meeting new people',
  인성: 'study, certifications or a contract review',
  식상: 'creating, presenting or putting your work out there',
  재성: 'a money decision or contract terms',
  관성: 'interviews, exams or anything where you are evaluated',
};
const RELATION_WORD = { 육합: 'Six-Harmony bond', 반합: 'Half-Combination', 충: 'a Clash', 원진: 'a Resentment pair', 같은글자: 'a doubled branch' };

function relationWord(rel) {
  return RELATION_WORD[rel] || 'no strong clash';
}

function cap(s) {
  const t = String(s || '');
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

function monthDates(year, month) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const out = [];
  for (let d = 1; d <= last; d += 1) out.push(`${year}-${pad2(month)}-${pad2(d)}`);
  return out;
}

const timelineCache = new Map();

export function situationTimeline(saju, today = todayString()) {
  if (!saju || !saju.ok) return { today, months: [], events: [], goodMonths: [], cautionMonths: [] };
  const sig = `${saju.pillars.year.ko}${saju.pillars.month.ko}${saju.pillars.day.ko}${saju.pillars.hour ? saju.pillars.hour.ko : 'X'}|${saju.gender}|${today}`;
  if (timelineCache.has(sig)) return timelineCache.get(sig);

  const plan = timingPlan(saju, today, 'situation');
  const months = plan.upcomingMonths || [];
  const goodMonths = months.filter((m) => m.good);
  const cautionMonths = months.filter((m) => m.caution);

  const pickDay = (m, wantBest) => {
    const all = monthDates(m.year, m.month);
    let pool = all.filter((d) => d > today).map((d) => ({ d, f: dayFortune(saju, d) })).filter((x) => x.f);
    if (!pool.length) pool = all.map((d) => ({ d, f: dayFortune(saju, d) })).filter((x) => x.f);
    pool.sort((a, b) =>
      wantBest
        ? b.f.score - a.f.score || (a.d < b.d ? -1 : 1)
        : a.f.score - b.f.score || (a.d < b.d ? -1 : 1),
    );
    return pool[0] || null;
  };

  const makeEvent = (m, kind) => {
    const picked = pickDay(m, kind === 'good');
    if (!picked) return null;
    const { d, f } = picked;
    const day = Number(d.slice(8, 10));
    const isGood = kind === 'good';
    const groupWord = GROUP_WORD[m.group] || m.group;
    const relWord = relationWord(m.relation);
    const mon = monthName(m.month);
    const summary = isGood
      ? `${mon} is one of your two strongest months in the next six. ${cap(relWord)} is in play and ${groupWord} energy is on — the message, application or decision you've been holding back will land better now.`
      : `${mon} is one of the two heaviest months in the next six. ${cap(relWord)} is in play and ${groupWord} energy piles up, so tidy what you already have instead of starting something new.`;
    return {
      date: d,
      year: m.year,
      month: m.month,
      day,
      weekday: weekdayShort(d),
      dateLabel: dateLabelEn(d),
      kind,
      tag: m.tag || (isGood ? '좋은 달' : '주의 달'),
      ganji: f.ganji,
      ganjiEn: ganjiEn(f.ganji),
      ganjiRoman: ganjiRoman(f.ganji),
      dayScore: f.score,
      monthGanji: m.ganji,
      monthGanjiEn: ganjiEn(m.ganji),
      monthGanjiRoman: ganjiRoman(m.ganji),
      monthScore: m.score,
      relation: m.relation || '',
      group: m.group,
      title: isGood ? `Opportunity — strongest day in ${mon}` : `Caution — pace yourself in ${mon}`,
      summary,
    };
  };

  const events = [];
  for (const m of goodMonths) {
    const e = makeEvent(m, 'good');
    if (e) events.push(e);
  }
  for (const m of cautionMonths) {
    const e = makeEvent(m, 'caution');
    if (e) events.push(e);
  }
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const out = {
    today,
    months: months.map((m) => ({
      year: m.year,
      month: m.month,
      label: m.label,
      ganji: m.ganji,
      ganjiEn: ganjiEn(m.ganji),
      group: m.group,
      relation: m.relation || '',
      score: m.score,
      good: !!m.good,
      caution: !!m.caution,
      tag: m.tag || '',
    })),
    events,
    goodMonths: plan.goodMonths || [],
    cautionMonths: plan.cautionMonths || [],
  };
  if (timelineCache.size > 40) timelineCache.clear();
  timelineCache.set(sig, out);
  return out;
}

/* ───────────────────────── .ics (RFC 5545, English) ───────────────────────── */

function icsEscape(s) {
  return String(s == null ? '' : s)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/** RFC 5545: fold lines over 75 octets (UTF-8) with CRLF + space, never splitting a character */
export function foldIcsLine(line) {
  const enc = new TextEncoder();
  const s = String(line == null ? '' : line);
  if (enc.encode(s).length <= 75) return s;
  const parts = [];
  let cur = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of s) {
    const b = enc.encode(ch).length;
    if (bytes + b > limit) {
      parts.push(cur);
      cur = '';
      bytes = 0;
      limit = 74;
    }
    cur += ch;
    bytes += b;
  }
  if (cur) parts.push(cur);
  return parts.join('\r\n ');
}

function icsDateCompact(dateStr) {
  return String(dateStr).replace(/-/g, '');
}

function addOneDay(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

function eventSummary(e) {
  const mon = monthName(e.month);
  return e.kind === 'good'
    ? `[Korean Saju] Opportunity — ${mon} ${e.day}: a good day to move`
    : `[Korean Saju] Caution — ${mon} ${e.day}: pace yourself`;
}

function eventDescription(e, opts) {
  const mon = monthName(e.month);
  const monthGz = e.monthGanjiRoman || (e.monthGanji ? ganjiRoman(e.monthGanji) : '');
  const dayGz = e.ganjiRoman || (e.ganji ? ganjiRoman(e.ganji) : '');
  const relEn = { 육합: 'harmony', 반합: 'half-combination', 충: 'clash', 원진: 'resentment pair', 같은글자: 'same branch' }[e.relation] || 'no clash';
  const lines = [
    `${e.kind === 'good' ? 'Opportunity month' : 'Caution month'} · ${mon} ${e.year} (month pillar ${monthGz}, score ${e.monthScore}) · day pillar ${dayGz} (${e.dayScore}) · ${relEn}.`,
    opts.note ? `Prescription: ${opts.note}` : '',
    opts.url ? `More: ${opts.url}` : '',
    'For reflection and entertainment only — not medical, legal or financial advice.',
  ];
  return lines.filter(Boolean).join('\n');
}

/**
 * RFC 5545 .ics — UTF-8, CRLF, BEGIN:VCALENDAR ~ END:VCALENDAR, all-day VEVENTs.
 * @param {{events:Array}|Array} timeline
 * @param {{today?:string, url?:string, note?:string, name?:string}} opts
 */
export function buildIcs(timeline, opts = {}) {
  const events = Array.isArray(timeline) ? timeline : (timeline && timeline.events) || [];
  const today = opts.today || todayString();
  const dtstamp = `${icsDateCompact(today)}T000000Z`;
  const calName = 'Korean Saju · 6-Month Timing Calendar';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Korean Saju//Saju Prescription Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(calName)}`,
    'X-WR-TIMEZONE:Asia/Seoul',
  ];
  for (const e of events) {
    if (!e || !/^\d{4}-\d{2}-\d{2}$/.test(String(e.date))) continue;
    const uidBase = `${e.date}-${e.kind || 'day'}-${hashText(`${opts.name || ''}|${e.date}|${e.kind || ''}`)}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uidBase}@koreansaju`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${icsDateCompact(e.date)}`,
      `DTEND;VALUE=DATE:${icsDateCompact(addOneDay(e.date))}`,
      `SUMMARY:${icsEscape(eventSummary(e))}`,
      `DESCRIPTION:${icsEscape(eventDescription(e, opts))}`,
      'CATEGORIES:Korean Saju',
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

/* ───────────────────────── one follow-up ───────────────────────── */

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function readFollowAll() {
  const st = storage();
  if (!st) return {};
  try {
    const obj = JSON.parse(st.getItem(FOLLOW_KEY) || '{}');
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

function writeFollowAll(obj) {
  const st = storage();
  if (!st) return;
  try {
    st.setItem(FOLLOW_KEY, JSON.stringify(obj));
  } catch {
    /* ignore */
  }
}

export function rxIdOf(saju, situation) {
  const p = saju.pillars;
  const sig = `${p.year.ko}${p.month.ko}${p.day.ko}${p.hour ? p.hour.ko : 'X'}·${saju.gender === '남' || saju.gender === 'male' ? 'M' : 'F'}`;
  return `${sig}|${hashText(normalizeSituation(situation))}`;
}

export function rxUnlockId(situation) {
  return `situation-${hashText(normalizeSituation(situation))}`;
}

export function getFollowUp(saju, situation) {
  const all = readFollowAll();
  const entry = all[rxIdOf(saju, situation)];
  return entry && entry.answer ? { used: true, entry } : { used: false, entry: null };
}

export function saveFollowUp(saju, situation, entry) {
  const all = readFollowAll();
  all[rxIdOf(saju, situation)] = { ...entry, at: entry.at || new Date().toISOString() };
  const keys = Object.keys(all);
  if (keys.length > 80) {
    for (const k of keys.slice(0, keys.length - 80)) delete all[k];
  }
  writeFollowAll(all);
}

/* ───────────────────────── built-in fallback prescription ───────────────────────── */

const ELEMENT_WORD = { 목: 'Wood', 화: 'Fire', 토: 'Earth', 금: 'Metal', 수: 'Water' };

export function localPrescription(saju, situation, today = todayString()) {
  const text = normalizeSituation(situation);
  const timeline = situationTimeline(saju, today);
  const good = timeline.events.filter((e) => e.kind === 'good');
  const caution = timeline.events.filter((e) => e.kind === 'caution');
  const g = good[0] || { month: timeline.months[0] ? timeline.months[0].month : 1, monthGanji: '', monthGanjiEn: '', monthScore: 50, relation: '', group: '비겁' };
  const c = caution[0] || { month: g.month, monthGanji: '', monthGanjiEn: '', monthScore: 50, relation: '', group: '관성' };
  const dm = ganjiEn(saju.dayMaster.ko);
  const dmEl = ELEMENT_WORD[saju.dayMaster.el] || saju.dayMaster.el;
  const yong = (saju.strength.yongsin || []).map((e) => ELEMENT_WORD[e] || e).join(', ') || 'the basics';
  const strength = strengthEn(saju.strength.level).label || 'Balanced';
  const season = SEASON_EN[saju.seasonal.season] || saju.seasonal.season || '';
  const dayGanjiEn = ganjiEn(saju.pillars.day.ko);
  const gMon = monthName(g.month);
  const cMon = monthName(c.month);
  const gGroup = GROUP_WORD[g.group] || g.group;
  const cGroup = GROUP_WORD[c.group] || c.group;
  const gTodo = GOOD_MONTH_TODO_EN[g.group] || 'starting something new';

  return {
    kicker: 'One line, read against a six-month table',
    oneLiner: `Here's my verdict: in ${gMon}, use your time for ${gTodo}; in ${cMon}, hold big decisions and big spending for a while.`,
    keywords: [`${gMon}: best month`, `go slow in ${cMon}`, 'one thing today'],
    sections: [
      {
        heading: 'Core diagnosis',
        paragraphs: [
          `"${text}" — read against your Day Master (${dm}, ${dmEl}) and the season you were born in (${season}), the verdict is to use ${gMon} for ${gTodo} and to hold big decisions in ${cMon}.`,
          `Your chart runs ${strength} and benefits from ${yong}. Splitting the decision across six months means a wobble in ${cMon} won't knock you over — your ${dayGanjiEn} nature already carries the answer.`,
        ],
      },
      {
        heading: 'Best month · Caution month',
        paragraphs: [
          `Your best month is ${gMon} (${g.monthGanjiEn || ''}). ${relationWord(g.relation)} is in play with ${gGroup} energy, so send the message, application or decision in this window.`,
          `Your caution month is ${cMon}. ${relationWord(c.relation)} with ${cGroup} energy — tidy what you already have, and leave any payment or reply for a day before deciding.`,
        ],
      },
      {
        heading: 'One thing to do today',
        paragraphs: [
          `Today, write down the one fact you still need to check in a single note, and reopen the decision in the first week of ${gMon}. One clean line drafted now is enough for today.`,
        ],
      },
    ],
    actions: [
      'Today, write the one fact you still need to check in one line',
      `Reopen the decision in the first week of ${gMon}`,
      `In ${cMon}, cut one payment or one commitment`,
    ],
    caution: `In ${cMon}, don't decide while the mood is ahead of you — park it for a day.`,
    closing: `Use ${gMon} for the move; hold in ${cMon}. The answer sits in between.`,
    aiGenerated: false,
    timeline,
  };
}

export function rxShareText(saju, situation, report) {
  const timeline = situationTimeline(saju, todayString());
  const g = timeline.events.find((e) => e.kind === 'good');
  const c = timeline.events.find((e) => e.kind === 'caution');
  const lines = ['💊 Korean Saju — Saju Prescription'];
  if (situation) lines.push(`Situation: ${normalizeSituation(situation)}`);
  if (report && report.oneLiner) lines.push(report.oneLiner);
  if (g) lines.push(`Opportunity day: ${monthName(g.month)} ${g.day} (${g.weekday})`);
  if (c) lines.push(`Caution day: ${monthName(c.month)} ${c.day} (${c.weekday})`);
  lines.push('One-line situation → prescription note + follow-up + 6-month .ics calendar');
  return lines.join('\n');
}

export { RX_TEXT_KEY as RX_TEXT_STORAGE_KEY };
