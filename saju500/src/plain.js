/**
 * plain.js — 명리 용어를 화면에서 '쉬운 일상어'로 바꿔 주는 사전
 *
 * 화면(app.js)은 이 파일만 거쳐서 사주를 말한다.
 *  · 오행 → 🌳 나무(성장) 처럼 그림 + 뜻
 *  · 신강·신약 → '기운이 센 편' 처럼 쉬운 말
 *  · 십성 묶음 → '돈과 현실', '책임과 평가' 처럼 일상어
 *  · 만세력 8글자·십성·대운 같은 전문 용어는 '전문가용' 접기 안에서만 그대로 쓴다.
 */
import { ELEMENTS, ELEMENT_HANJA, currentDaeun, STEMS, BRANCHES } from './saju-engine.js';

/** 오행 다섯 가지 — 그림·이름·뜻 */
export const ELEMENT_INFO = {
  목: { emoji: '🌳', name: '나무', meaning: '성장', color: 'mok' },
  화: { emoji: '🔥', name: '불', meaning: '열정', color: 'hwa' },
  토: { emoji: '⛰️', name: '흙', meaning: '안정', color: 'to' },
  금: { emoji: '⚙️', name: '쇠', meaning: '결단', color: 'geum' },
  수: { emoji: '💧', name: '물', meaning: '지혜', color: 'su' },
};

/** elementLabel('목') → '🌳 나무' */
export function elementLabel(el) {
  const i = ELEMENT_INFO[el];
  return i ? `${i.emoji} ${i.name}` : el;
}

/** elementLong('목') → '🌳 나무(성장)' */
export function elementLong(el) {
  const i = ELEMENT_INFO[el];
  return i ? `${i.emoji} ${i.name}(${i.meaning})` : el;
}

/* ───────── 간지(갑인·정미년 같은 두 글자)를 한눈에 뜻이 잡히게 ───────── */

const EL_WORD = { 목: '나무', 화: '불', 토: '흙', 금: '쇠', 수: '물' };
const STEM_EL = Object.fromEntries(STEMS.map((s) => [s.ko, s.el]));
const BRANCH_EL = Object.fromEntries(BRANCHES.map((b) => [b.ko, b.el]));

/** elementWord('목') → '나무' (한 글자 오행 이름을 쉬운 말로) */
export function elementWord(el) {
  return EL_WORD[el] || el || '';
}

/** '임오' → '물·불' (같은 기운이면 '나무') */
export function ganjiShort(ganji) {
  const g = String(ganji || '');
  const s = EL_WORD[STEM_EL[g[0]]] || '';
  const b = EL_WORD[BRANCH_EL[g[1]]] || '';
  if (!s && !b) return '';
  return s === b ? s : [s, b].filter(Boolean).join('·');
}

/** '임오' → '물·불 기운' */
export function ganjiPair(ganji) {
  const short = ganjiShort(ganji);
  if (!short) return '';
  return short.includes('·') ? `${short} 기운` : `${short} 기운`;
}

/** '임오' → '임오(물·불 기운)' — 고유 간지 옆에 바로 붙이는 쉬운 뜻풀이 */
export function ganjiEasy(ganji) {
  const pair = ganjiPair(ganji);
  return pair ? `${ganji}(${pair})` : String(ganji || '');
}

/**
 * 한 해 간지 옆에 붙는 쉬운 뜻풀이 — 그 해 천간(윗글자) 기운이 들어오는 해.
 *   '정미' → '정미년 · 불 기운이 들어오는 해'
 */
export function yearGanjiEasy(ganji) {
  const g = String(ganji || '');
  const word = EL_WORD[STEM_EL[g[0]]] || '';
  return word ? `${g}년 · ${word} 기운이 들어오는 해` : `${g}년`;
}

/** 기운의 세기 — '힘 있는 편(신강)' 대신 '기운이 센 편' */
export const STRENGTH_PLAIN = {
  태강: { label: '기운이 아주 센 편', short: '아주 셈', text: '하는 힘이 아주 세서 밀어붙이면 잘 나가. 대신 쉬는 법을 꼭 배워야 오래 가.' },
  신강: { label: '기운이 센 편', short: '셈', text: '내 힘으로 밀고 나가는 힘이 좋아. 고집이 아니라 꾸준함으로 쓰면 제일 세.' },
  중화: { label: '균형 잡힌 편', short: '균형', text: '어디로도 치우치지 않아서 어떤 상황에서도 굴러가는 편이야.' },
  신약: { label: '기운이 여린 편', short: '여림', text: '혼자 다 짊어지기보다 도움을 받을 때 훨씬 잘 풀려.' },
  태약: { label: '기운이 많이 여린 편', short: '많이 여림', text: '무리하면 바로 티가 나. 잠과 끼니를 지키는 게 제일 큰 재주야.' },
};

export function strengthPlain(saju) {
  const lv = (saju && saju.strength && saju.strength.level) || '중화';
  return STRENGTH_PLAIN[lv] || STRENGTH_PLAIN.중화;
}

/** 십성 묶음 → 일상어 */
export const GROUP_PLAIN = {
  비겁: '내 힘을 쓰는',
  인성: '배우고 채우는',
  식상: '만들어 내놓는',
  재성: '돈과 현실이 움직이는',
  관성: '책임과 평가가 오가는',
};

export function groupPlain(group) {
  return GROUP_PLAIN[group] || group;
}

/** 십성 낱개 → 일상어 (전문가용 접기 안이 아닌 곳에서 쓴다) */
export const TEN_GOD_PLAIN = {
  비견: '내 힘',
  겁재: '경쟁심',
  식신: '편안한 재주',
  상관: '톡톡 튀는 재주',
  편재: '크게 도는 돈',
  정재: '차곡차곡 모으는 돈',
  편관: '강한 책임',
  정관: '반듯한 책임',
  편인: '남다른 배움',
  정인: '든든한 배움',
};

export function tenGodPlain(god) {
  return TEN_GOD_PLAIN[god] || god;
}

/** 일간(태어난 날의 기운)을 그림 하나로 */
export const DAY_MASTER_PLAIN = {
  갑: { keyword: '곧은 큰 나무', text: '한번 정한 방향으로 곧게 자라는 사람이야. 앞에서 끌고 가는 힘이 세고, 쉽게 휘지 않아.' },
  을: { keyword: '질긴 덩굴', text: '바람에 눕다가도 다시 일어나. 부드러워 보이지만 어디에 붙으면 끝까지 자라는 사람이야.' },
  병: { keyword: '한낮의 태양', text: '숨기는 걸 못 하고 밝게 터뜨려. 어디 가든 사람들의 시선이 따라오는 사람이야.' },
  정: { keyword: '촛불', text: '밝지만 좁고, 조용히 오래 타. 한번 마음을 준 사람에게 끝까지 온기를 남겨.' },
  무: { keyword: '큰 산', text: '쉽게 흔들리지 않고 사람을 받아주는 그릇이 커. 대신 자리를 지키려는 힘이 세서 변화가 늦게 와.' },
  기: { keyword: '기름진 밭', text: '사람을 키우고 길러내는 힘이 있어. 화려하진 않아도 네가 지나간 자리엔 뭔가 남아.' },
  경: { keyword: '벼린 칼', text: '결단이 빠르고 선이 분명해. 좋다 싫다가 확실해서 사람들이 네 태도를 믿어.' },
  신: { keyword: '세공된 보석', text: '감각이 예민하고 완성도 기준이 높아. 스스로에게 제일 엄격한 사람이야.' },
  임: { keyword: '큰 바다', text: '품이 넓고 흐름을 읽는 감각이 있어. 지금 어디로 흘러야 하는지를 본능적으로 알아.' },
  계: { keyword: '이슬비', text: '조용히 스며들어 결국 다 적셔. 눈에 잘 안 띄는데 결과는 남기는 사람이야.' },
};

export function dayMasterPlain(saju) {
  const dm = saju && saju.dayMaster;
  const info = DAY_MASTER_PLAIN[dm && dm.ko];
  return info || { keyword: '나만의 기운', text: '타고난 기운이 사람마다 달라.' };
}

/** 가장 센 기운 / 비어 있는 기운 / 채워 주면 좋은 기운 */
export function elementBalance(saju) {
  const counts = saju.counts || {};
  const sorted = [...ELEMENTS].sort((a, b) => (counts[b] || 0) - (counts[a] || 0));
  const most = sorted[0];
  const least = sorted[sorted.length - 1];
  const missing = ELEMENTS.filter((e) => !counts[e]);
  const yongsin = (saju.strength && saju.strength.yongsin) || [];
  const fill = yongsin[0] || least;
  return { most, least, missing, fill };
}

/** 지금 흐르는 10년·올해를 쉬운 말로 */
export function flowPlain(saju, today = null) {
  const d = currentDaeun(saju, today || new Date().toISOString().slice(0, 10));
  if (!d) return null;
  if (d.beforeStart) {
    return {
      before: true,
      ganji: d.ganji,
      gloss: ganjiPair(d.ganji),
      title: '아직 큰 흐름이 시작되기 전',
      text: `첫 10년 흐름 '${ganjiEasy(d.ganji)}'이 ${d.startAge}세(${d.startYear}년)부터 시작돼. 그 전까지는 타고난 성격이 그대로 나와.`,
    };
  }
  const row = (saju.daeun && saju.daeun.list && saju.daeun.list[d.index]) || {};
  const group = row.group || d.group;
  return {
    before: false,
    ganji: d.ganji,
    gloss: ganjiPair(d.ganji),
    group,
    title: `${ganjiEasy(d.ganji)} 흐름 · ${d.startAge}~${d.endAge}세`,
    text: `${FLOW_ONELINE[group] || ''} ${d.startYear}~${d.endYear}년 사이의 10년이야.`,
  };
}

const FLOW_ONELINE = {
  비겁: '내 힘으로 밀고 나가고, 사람과 판을 나누는 시기야.',
  인성: '배우고 채우는 시기라 공부·자격·준비가 나중에 돈이 돼.',
  식상: '만들어서 내놓는 만큼 이름과 돈이 붙는 시기야.',
  재성: '돈과 현실이 직접 움직이는 시기라 벌이와 지출이 함께 커져.',
  관성: '책임과 평가가 커지는 대신 자리가 올라가는 시기야.',
};

/** 리포트 위에 붙는 키워드 태그 3개 */
export function keywordsFor(saju) {
  const dm = dayMasterPlain(saju);
  const { most } = elementBalance(saju);
  const flow = flowPlain(saju);
  const tags = [dm.keyword, `${elementLabel(most)} 기운 강함`];
  if (flow) tags.push(flow.before ? `${flow.ganji} 시작 전` : `${flow.ganji}(${ganjiShort(flow.ganji)}) 흐름`);
  return tags.slice(0, 3);
}

/** 태어난 시각 표기 (전문 용어 없이) */
export function birthPlain(saju) {
  const s = saju.solarInput || saju.input;
  const pad = (n) => String(n).padStart(2, '0');
  const lunar = saju.lunarInfo && saju.lunarInfo.ok
    ? `음력 ${saju.lunarInfo.year}년 ${saju.lunarInfo.isLeapMonth ? '윤' : ''}${saju.lunarInfo.month}월 ${saju.lunarInfo.day}일`
    : '';
  const solar = `양력 ${s.year}.${pad(s.month)}.${pad(s.day)}`;
  const main = saju.calendar === 'lunar' && lunar ? lunar : solar;
  const sub = saju.calendar === 'lunar' ? solar : lunar;
  const time = saju.input.unknownTime ? ' · 태어난 시간 모름' : ` ${pad(saju.input.hour)}:${pad(saju.input.minute || 0)}`;
  return sub ? `${main} (${sub})${time}` : `${main}${time}`;
}

/** 계산 근거를 설명할 때 쓰는 한자 이름 (전문가용 접기 안에서만) */
export function hanjaOf(el) {
  return ELEMENT_HANJA[el] || el;
}

/**
 * 긴 해설 문단을 모바일에서 읽기 좋게 끊는다.
 * 390px 화면에서 17px 글씨면 한 줄에 17~18자가 들어가므로,
 * 한 문단은 2~3줄(≈68자)·2문장 안팎으로 잘라야 글자의 벽이 생기지 않는다.
 */
export function splitParagraph(text, { maxChars = 68, maxSentences = 2 } = {}) {
  const src = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!src) return [];
  if (src.length <= maxChars) return [src];

  // 문장 단위로 자른다 (마침표·물음표·느낌표 뒤에서)
  // 문장 단위로만 끊는다. 쉼표에서 끊으면 "…타고났지만," 처럼 문장이 잘려 읽기 나빠진다.
  // 한 문장이 길면 그대로 한 문단으로 둔다(문장을 쪼개면 뜻이 끊긴다).
  const units = (src.match(/[^.!?…]+[.!?…]+[”’"')\]]*\s*|[^.!?…]+$/g) || [src])
    .map((s) => s.trim())
    .filter(Boolean);

  const out = [];
  let cur = '';
  let count = 0;
  for (const u of units) {
    const joined = cur ? `${cur} ${u}` : u;
    if (cur && (count >= maxSentences || joined.length > maxChars)) {
      out.push(cur);
      cur = u;
      count = 1;
    } else {
      cur = joined;
      count += 1;
    }
  }
  if (cur) out.push(cur);
  return out;
}
