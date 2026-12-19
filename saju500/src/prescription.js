/**
 * prescription.js — 「사주 처방전」 (내 상황 한 줄 → 처방 쪽지 → 꼬리질문 1회 → 6개월 타이밍 .ics)
 *
 * 차별화 로드맵 2단계(TOP 1). 계산은 모두 자체 만세력 엔진이 하고, AI 는 글만 쓴다.
 *  · checkSituation(): 상황 한 줄 정리 + 개인정보/민감 주제 가드레일
 *  · situationTimeline(): timingPlan() 6개월 월운 + dayFortune() 일진으로 기회/주의 날 4건 선택
 *  · buildIcs(): RFC 5545 .ics (UTF-8 · CRLF · 75옥텟 폴딩 · 문자 이스케이프)
 *  · getFollowUp()/saveFollowUp(): 꼬리질문 1회 제한 + 답변 캐시
 *  · localPrescription(): AI 를 못 받았을 때 기존 엔진으로 만드는 기본 처방 쪽지
 */
import { timingPlan, dayFortune, kstTodayString, dateLabelKo } from './report.js';

export const RX_PRODUCT = {
  id: 'situation',
  emoji: '💊',
  title: '사주 처방전',
  sub: '내 상황 한 줄을 쓰면 6개월 월운으로 언제·뭘 할지 쪽지로',
  teaser: '처방 쪽지 + 꼬리질문 1회 + 6개월 타이밍 캘린더(.ics)',
  price: 500,
  maxLen: 120,
  recommendedLen: 80,
  followMaxLen: 60,
  examples: [
    '다음 주 이직 면접, 밀고 나갈까?',
    '이 사람한테 먼저 연락해도 될까?',
    '이번 달에 계약서에 도장 찍어도 될까?',
    '시험 날짜를 미룰까, 그대로 갈까?',
  ],
  followUps: [
    { id: 'why', text: '왜 이렇게 나왔어?' },
    { id: 'when', text: '그럼 언제가 제일 나아?' },
  ],
};

const RX_TEXT_KEY = 'saju500.rxText.v1';
const FOLLOW_KEY = 'saju500.rxFollowUp.v1';

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
const pad2 = (n) => String(n).padStart(2, '0');

/** 짧고 안정적인 문자열 해시(FNV-1a) — 캐시·파일 id 용 (보안용 아님) */
export function hashText(str) {
  let h = 0x811c9dc5;
  const s = String(str == null ? '' : str);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36).padStart(7, '0');
}

/** 화면·AI 로 보내는 상황 한 줄 정리 — 제어문자 제거, 공백 정리, 최대 길이 자르기 */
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
    notice: '주민번호·전화번호·이메일 같은 개인정보는 적지 마. 궁금한 상황만 한 줄로 적어 줘.',
  },
  {
    kind: 'selfharm',
    re: /(자살|자해|죽고\s*싶|죽어\s*버리|살기\s*싫|극단적\s*선택|자결)/,
    notice: '많이 힘든 마음이면 사주를 보기 전에 꼭 사람에게 말해 줘. 자살예방 상담전화 109(24시간)·정신건강 상담 1577-0199에서 도와줘. 혼자 견디지 마.',
  },
  {
    kind: 'medical',
    re: /(병원|진단|처방전|약\s*먹|복용|수술|암\s|우울증|공황|임신|치료|증상|병명)/,
    notice: '건강·병증·약·수술 이야기는 사주로 답하지 않아. 병원과 의료진에게 꼭 물어봐. “컨디션 관리 시기”처럼 마음가짐을 묻는 상황은 적어도 돼.',
  },
  {
    kind: 'legal',
    re: /(소송|고소|고발|변호사|판결|법원|처벌|합의금|양형|불법)/,
    notice: '소송·처벌·판결 같은 법률 판단은 사주로 답하지 않아. 변호사나 법률 상담(국번 없이 132) 같은 전문가와 꼭 상의해 줘. “지금 결정을 미룰까”처럼 고민을 묻는 건 괜찮아.',
  },
  {
    kind: 'investment',
    re: /(종목|주식|코인|비트코인|매수|매도|투자\s*종목|레버리지|선물\s*옵션)/,
    notice: '어떤 종목을 사거나 팔라는 건 사주로 답하지 않아. 잃어도 괜찮은 돈인지, 결정을 하루 묵혔는지만 점검해 봐. “돈을 쓸 타이밍”처럼 넓게 물어보면 좋아.',
  },
  {
    kind: 'abuse',
    re: /(죽여|패\s*버리|협박|욕\s*먹|비방|신상\s*터)/,
    notice: '다른 사람을 해치거나 비방하는 내용엔 답해 줄 수 없어. 나를 지키는 상황을 정리해서 적어 줘.',
  },
];

/**
 * 상황 한 줄 검사.
 * @returns {{ok:boolean, text:string, kind?:string, notice?:string, blocked?:boolean, remaining?:number}}
 */
export function checkSituation(text) {
  const clean = normalizeSituation(text);
  if (!clean) return { ok: false, kind: 'empty', notice: '궁금한 상황을 한 줄로 적어 줘.', text: '' };
  if (clean.length < 2) return { ok: false, kind: 'short', notice: '상황을 조금만 더 구체적으로 적어 줘.', text: clean };
  for (const rule of GUARD_RULES) {
    if (rule.re.test(clean)) {
      return { ok: false, blocked: true, kind: rule.kind, notice: rule.notice, text: clean };
    }
  }
  return { ok: true, text: clean, remaining: RX_PRODUCT.maxLen - clean.length };
}

/** 민감 주제가 아닌 일반 안내 문구 (입력 화면에 늘 보여 준다) */
export const RX_PRIVACY_NOTE =
  '실명·전화번호·주민번호는 적지 마. 쓴 상황 한 줄은 AI 처방 쪽지를 만들 때만 쓰고 서버에 저장하지 않아. 재미·참고용이지 의료·법률·투자 판단 근거가 아니야.';

/* ───────────────────────── 6개월 타이밍 레이더 ───────────────────────── */

const GROUP_WORD = { 비겁: '내 힘', 인성: '배움', 식상: '표현', 재성: '돈', 관성: '책임' };

/** 기회 달의 기운 종류별 — 그 달에 먼저 해보면 좋은 일 (구체 행동) */
const GOOD_MONTH_TODO = {
  비겁: '새로 시작하는 일이나 사람 만나는 약속을',
  인성: '공부·자격 준비나 계약서 검토를',
  식상: '만들어서 내놓는 일이나 발표를',
  재성: '돈이 걸린 결정이나 계약 조건을',
  관성: '면접·시험처럼 평가받는 일을',
};
const RELATION_WORD = { 육합: '잘 맞는 짝', 반합: '느슨한 짝', 충: '부딪힘', 원진: '서운해지는 자리', 같은글자: '같은 글자 겹침' };

function relationWord(rel) {
  return RELATION_WORD[rel] || '특별한 부딪힘 없음';
}

function monthDates(year, month) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const out = [];
  for (let d = 1; d <= last; d += 1) out.push(`${year}-${pad2(month)}-${pad2(d)}`);
  return out;
}

const timelineCache = new Map();

/**
 * 향후 6개월 월운 표(timingPlan)에서 기회 달 2 + 주의 달 2를 골라
 * 각 달 안에서 dayFortune() 점수가 가장 높은 날(기회) / 가장 낮은 날(주의)을 박는다.
 * 같은 사주·같은 날이면 항상 같은 결과(결정적).
 */
export function situationTimeline(saju, today = kstTodayString()) {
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
    const summary = isGood
      ? `${m.month}월은 6개월 중 기운이 가장 밀어주는 달이야. ${relWord}이고 ${groupWord} 기운이 도는 달이라, 미뤄 둔 연락·지원서·결정을 이 무렵에 꺼내면 힘이 실려.`
      : `${m.month}월은 6개월 중 가장 힘이 빠지는 달이야. ${relWord}이고 ${groupWord} 기운이 몰려서, 새로 벌이기보다 이미 잡은 일을 정리하는 쪽이 나아.`;
    return {
      date: d,
      year: m.year,
      month: m.month,
      day,
      weekday: WEEKDAY_KO[new Date(Date.UTC(m.year, m.month - 1, day)).getUTCDay()],
      dateLabel: dateLabelKo(d),
      kind,
      tag: m.tag || (isGood ? '좋은 달' : '주의 달'),
      ganji: f.ganji,
      dayScore: f.score,
      monthGanji: m.ganji,
      monthScore: m.score,
      relation: m.relation || '',
      group: m.group,
      title: isGood
        ? `기회 — ${m.month}월에 힘이 실리는 날`
        : `주의 — ${m.month}월엔 한 박자 쉬어 갈 날`,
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

/* ───────────────────────── .ics (RFC 5545) ───────────────────────── */

const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const EN_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EN_STEM = { 갑: 'Gap', 을: 'Eul', 병: 'Byeong', 정: 'Jeong', 무: 'Mu', 기: 'Gi', 경: 'Gyeong', 신: 'Sin', 임: 'Im', 계: 'Gye' };
const EN_BRANCH = { 자: 'Ja', 축: 'Chuk', 인: 'In', 묘: 'Myo', 진: 'Jin', 사: 'Sa', 오: 'O', 미: 'Mi', 신: 'Sin', 유: 'Yu', 술: 'Sul', 해: 'Hae' };
function enGanjiKo(g) {
  const s = String(g || '');
  if (s.length === 2 && EN_STEM[s[0]] && EN_BRANCH[s[1]]) return `${EN_STEM[s[0]]}-${EN_BRANCH[s[1]]}`;
  return s;
}

function icsEscape(s) {
  return String(s == null ? '' : s)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/** RFC 5545 줄바꿈: 한 줄 75옥텟(UTF-8) 넘으면 CRLF + 공백으로 접는다 (글자 중간 안 자름) */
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
      limit = 74; // 이어지는 줄은 맨 앞 공백 1옥텟을 쓴다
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

function eventSummary(e, lang) {
  if (lang === 'en') {
    const mon = EN_MONTHS[Number(e.month) - 1];
    return e.kind === 'good'
      ? `[Korean Saju] Opportunity — ${mon} ${e.day}: a day to push`
      : `[Korean Saju] Caution — ${mon} ${e.day}: pace yourself`;
  }
  return e.kind === 'good'
    ? `[사주 500원] 기회 — ${e.month}월 ${e.day}일에 힘이 실리는 날`
    : `[사주 500원] 주의 — ${e.month}월 ${e.day}일엔 한 박자 쉬어 갈 날`;
}

function eventDescription(e, opts) {
  const lang = opts.lang === 'en' ? 'en' : 'ko';
  if (lang === 'en') {
    const mon = EN_MONTHS[Number(e.month) - 1];
    const relEn = { 육합: 'harmony', 반합: 'half-combination', 충: 'clash', 원진: 'resentment pair', 같은글자: 'same branch' }[e.relation] || 'no clash';
    const lines = [
      `${e.kind === 'good' ? 'Opportunity month' : 'Caution month'} · ${mon} ${e.year} (month pillar ${enGanjiKo(e.monthGanji)}, score ${e.monthScore}) · day pillar ${enGanjiKo(e.ganji)} (${e.dayScore}) · ${relEn}.`,
      opts.note ? `Prescription: ${opts.note}` : '',
      opts.url ? `More: ${opts.url}` : '',
      'For reflection and entertainment only — not medical, legal or financial advice.',
    ];
    return lines.filter(Boolean).join('\n');
  }
  const lines = [
    `${e.kind === 'good' ? '기회 달' : '주의 달'} · ${e.year}년 ${e.month}월 (월운 ${e.monthGanji} · 점수 ${e.monthScore}) · 그날 일진 ${e.ganji}일 (점수 ${e.dayScore}) · 일지 관계 ${relationWord(e.relation)}.`,
    e.summary || '',
    opts.note ? `처방: ${opts.note}` : '',
    opts.url ? `더 보기: ${opts.url}` : '',
    '재미·참고용 사주 풀이예요. 의료·법률·투자 판단의 근거가 아니에요.',
  ];
  return lines.filter(Boolean).join('\n');
}

/**
 * RFC 5545 .ics 문자열.
 *  · UTF-8 · CRLF · BEGIN:VCALENDAR ~ END:VCALENDAR
 *  · 종일 일정(VALUE=DATE, DTEND = 다음 날), UID·DTSTAMP·SUMMARY·DESCRIPTION 포함
 *  · 국내판 한국어 / 글로벌판(lang:'en') 영문
 * @param {{events:Array}|Array} timeline situationTimeline() 결과 또는 이벤트 배열
 * @param {{lang?:string, today?:string, url?:string, note?:string, name?:string}} opts
 */
export function buildIcs(timeline, opts = {}) {
  const lang = opts.lang === 'en' ? 'en' : 'ko';
  const events = Array.isArray(timeline) ? timeline : (timeline && timeline.events) || [];
  const today = opts.today || kstTodayString();
  const dtstamp = `${icsDateCompact(today)}T000000Z`;
  const calName = lang === 'en' ? 'Korean Saju · 6-Month Timing Calendar' : '사주 500원 · 6개월 타이밍 캘린더';
  const prodId = lang === 'en' ? '-//Korean Saju//Saju Prescription Calendar//EN' : '-//Saju500//Saju Prescription Calendar//KO';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${prodId}`,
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
      `UID:${uidBase}@saju500`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${icsDateCompact(e.date)}`,
      `DTEND;VALUE=DATE:${icsDateCompact(addOneDay(e.date))}`,
      `SUMMARY:${icsEscape(eventSummary(e, lang))}`,
      `DESCRIPTION:${icsEscape(eventDescription(e, { ...opts, lang }))}`,
      'CATEGORIES:사주 500원',
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

/* ───────────────────────── 꼬리질문 1회 ───────────────────────── */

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
    /* 저장 불가 환경 무시 */
  }
}

/** 사주 + 상황 한 줄 식별자 — 같은 사주·같은 상황이면 같은 처방전 */
export function rxIdOf(saju, situation) {
  const p = saju.pillars;
  const sig = `${p.year.ko}${p.month.ko}${p.day.ko}${p.hour ? p.hour.ko : 'X'}·${saju.gender || '여'}`;
  return `${sig}|${hashText(normalizeSituation(situation))}`;
}

/** 결제 열람 id — 상황마다 500원 (같은 상황은 재결제 없음) */
export function rxUnlockId(situation) {
  return `situation-${hashText(normalizeSituation(situation))}`;
}

/** 꼬리질문 상태 — { used, entry } (질문별 1회 제한 + 답변 캐시) */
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

/* ───────────────────────── 로컬 기본 처방 쪽지 (AI 폴백) ───────────────────────── */

const ELEMENT_WORD = { 목: '나무', 화: '불', 토: '흙', 금: '쇠', 수: '물' };

export function localPrescription(saju, situation, today = kstTodayString()) {
  const text = normalizeSituation(situation);
  const timeline = situationTimeline(saju, today);
  const good = timeline.events.filter((e) => e.kind === 'good');
  const caution = timeline.events.filter((e) => e.kind === 'caution');
  const g = good[0] || { month: timeline.months[0] ? timeline.months[0].month : 1, monthGanji: '', monthScore: 50, day: '', relation: '', group: '비겁' };
  const c = caution[0] || { month: g.month, monthGanji: '', monthScore: 50, day: '', relation: '', group: '관성' };
  const dm = saju.dayMaster.ko;
  const dmEl = ELEMENT_WORD[saju.dayMaster.el] || saju.dayMaster.el;
  const yong = (saju.strength.yongsin || []).map((e) => ELEMENT_WORD[e] || e).join('·') || '기본';
  const strength = saju.strength.label || '중화';
  const season = saju.seasonal.season || '';
  const dayGanji = saju.pillars.day.ko;
  const gGroup = GROUP_WORD[g.group] || g.group;
  const cGroup = GROUP_WORD[c.group] || c.group;
  const gTodo = GOOD_MONTH_TODO[g.group] || '새 일';

  return {
    kicker: `상황 한 줄, 6개월 월운으로 본 처방`,
    oneLiner: `결론부터 말할게. ${g.month}월엔 ${gTodo} 먼저 해보고, ${c.month}월엔 큰 결정·큰 지출을 한 템포 미뤄.`,
    keywords: [`${g.month}월에 기회`, `${c.month}월은 조심`, '오늘 한 줄'],
    sections: [
      {
        heading: '상황 핵심 진단',
        paragraphs: [
          `"${text}" — 이 고민을 너의 타고난 기운(${dm}, ${dmEl})과 태어난 계절(${season})에 대 보면, 결론은 ${g.month}월에 ${gTodo} 먼저 해보고 ${c.month}월엔 큰 결정을 미루는 거야.`,
          `기운의 세기는 ${strength}이고 채워 주면 좋은 기운은 ${yong}이야. 그래서 결정을 6개월에 걸쳐 나눠 하면 ${c.month}월에 크게 흔들려도 다시 일어설 수 있어. 타고난 성격 ${dayGanji}의 결이 이미 답을 갖고 있어.`,
        ],
      },
      {
        heading: '기회 달 · 조심할 달',
        paragraphs: [
          `기회 달은 ${g.month}월(${g.monthGanji}월)이야. ${relationWord(g.relation)}이고 ${gGroup} 기운이 도는 달이라, ${gTodo} 이 달에 꺼내면 힘이 실려.`,
          `조심할 달은 ${c.month}월이야. ${relationWord(c.relation)}이고 ${cGroup} 기운이 몰리는 달이라, 새로 벌이기보다 이미 잡은 일을 정리하고 결제 버튼은 하루 묵혔다 눌러.`,
        ],
      },
      {
        heading: '오늘 바로 할 한 줄 행동',
        paragraphs: [
          `오늘은 상대와 상황에 대해 확인할 사실 하나만 메모해 두고, 결정은 ${g.month}월 첫 주에 다시 꺼내. 그 전까지 한 줄 초안을 다듬어 뒀으면 충분해.`,
        ],
      },
    ],
    actions: [
      `오늘 메모장에 사실 하나만 확인해서 한 줄로 적어 두기`,
      `${g.month}월 첫 주에 결정을 다시 꺼내 보기`,
      `${c.month}월엔 지출·약속을 하나 줄이기`,
    ],
    caution: `${c.month}월엔 기분이 앞서서 결제하거나 말을 꺼내지 말고 하루 묵혔다 눌러.`,
    closing: `결정은 ${g.month}월에 꺼내고 ${c.month}월엔 보류해. 그 사이에 답이 있어.`,
    aiGenerated: false,
    timeline,
  };
}

/** 처방 쪽지 공유 문구 (이름·민감 내용 제외) */
export function rxShareText(saju, situation, report) {
  const timeline = situationTimeline(saju, kstTodayString());
  const g = timeline.events.find((e) => e.kind === 'good');
  const c = timeline.events.find((e) => e.kind === 'caution');
  const lines = ['💊 사주 처방전 — 궁금하면 500원'];
  if (situation) lines.push(`상황: ${normalizeSituation(situation)}`);
  if (report && report.oneLiner) lines.push(report.oneLiner);
  if (g) lines.push(`기회 달: ${g.month}월 ${g.day}일(${g.weekday})`);
  if (c) lines.push(`주의 달: ${c.month}월 ${c.day}일(${c.weekday})`);
  lines.push('내 상황 한 줄 → 처방 쪽지 + 꼬리질문 + 6개월 캘린더(.ics)');
  return lines.join('\n');
}

export { RX_TEXT_KEY as RX_TEXT_STORAGE_KEY };
