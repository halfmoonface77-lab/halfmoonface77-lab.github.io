/**
 * english.js — 한자·한글 간지/오행/십성을 영문으로 옮기는 사전 (Korean Saju)
 *
 * 엔진(astro.js·saju-engine.js)은 한국 만세력 용어(갑·자·목…)를 그대로 쓰고,
 * 화면과 AI 프롬프트에 나가는 말만 이 파일을 거쳐 영어로 바꾼다.
 */
import { SOLAR_TERM_EN } from './astro.js';

/** 절기 한글 이름 → 영문 (예: 소서 → Soseo (Minor Heat)) */
export function solarTermEn(ko) {
  return SOLAR_TERM_EN[ko] || ko || '—';
}

/**
 * 무료 차트 'Element to add' 문구.
 * 실제로 0%로 비어 있을 때만 missing 이라고 말하고,
 * 1%↑로 있으면 'low · needs balance' 문구로 쓴다.
 */
export function elementToAddNote(fillEl, counts) {
  const n = counts && typeof counts === 'object' ? Number(counts[fillEl] || 0) : 0;
  if (n === 0) return 'missing from your chart, so adding it on purpose settles your mind';
  return 'low in your chart and needs balance; add it on purpose';
}

export const STEM_EN = {
  갑: { roman: 'Gap', han: '甲', element: 'Wood', polarity: 'Yang' },
  을: { roman: 'Eul', han: '乙', element: 'Wood', polarity: 'Yin' },
  병: { roman: 'Byeong', han: '丙', element: 'Fire', polarity: 'Yang' },
  정: { roman: 'Jeong', han: '丁', element: 'Fire', polarity: 'Yin' },
  무: { roman: 'Mu', han: '戊', element: 'Earth', polarity: 'Yang' },
  기: { roman: 'Gi', han: '己', element: 'Earth', polarity: 'Yin' },
  경: { roman: 'Gyeong', han: '庚', element: 'Metal', polarity: 'Yang' },
  신: { roman: 'Sin', han: '辛', element: 'Metal', polarity: 'Yin' },
  임: { roman: 'Im', han: '壬', element: 'Water', polarity: 'Yang' },
  계: { roman: 'Gye', han: '癸', element: 'Water', polarity: 'Yin' },
};

export const BRANCH_EN = {
  자: { roman: 'Ja', han: '子', element: 'Water', polarity: 'Yang', animal: 'Rat' },
  축: { roman: 'Chuk', han: '丑', element: 'Earth', polarity: 'Yin', animal: 'Ox' },
  인: { roman: 'In', han: '寅', element: 'Wood', polarity: 'Yang', animal: 'Tiger' },
  묘: { roman: 'Myo', han: '卯', element: 'Wood', polarity: 'Yin', animal: 'Rabbit' },
  진: { roman: 'Jin', han: '辰', element: 'Earth', polarity: 'Yang', animal: 'Dragon' },
  사: { roman: 'Sa', han: '巳', element: 'Fire', polarity: 'Yin', animal: 'Snake' },
  오: { roman: 'O', han: '午', element: 'Fire', polarity: 'Yang', animal: 'Horse' },
  미: { roman: 'Mi', han: '未', element: 'Earth', polarity: 'Yin', animal: 'Goat' },
  신: { roman: 'Sin', han: '申', element: 'Metal', polarity: 'Yang', animal: 'Monkey' },
  유: { roman: 'Yu', han: '酉', element: 'Metal', polarity: 'Yin', animal: 'Rooster' },
  술: { roman: 'Sul', han: '戌', element: 'Earth', polarity: 'Yang', animal: 'Dog' },
  해: { roman: 'Hae', han: '亥', element: 'Water', polarity: 'Yin', animal: 'Pig' },
};

export const ELEMENT_EN = {
  목: { key: 'wood', name: 'Wood', han: '木', emoji: '🌳', meaning: 'Growth', color: 'mok', trait: 'growing, reaching, starting things' },
  화: { key: 'fire', name: 'Fire', han: '火', emoji: '🔥', meaning: 'Passion', color: 'hwa', trait: 'bright, expressive, warming' },
  토: { key: 'earth', name: 'Earth', han: '土', emoji: '⛰️', meaning: 'Stability', color: 'to', trait: 'steady, grounding, holding' },
  금: { key: 'metal', name: 'Metal', han: '金', emoji: '🪙', meaning: 'Discipline', color: 'geum', trait: 'clear, decisive, refining' },
  수: { key: 'water', name: 'Water', han: '水', emoji: '💧', meaning: 'Wisdom', color: 'su', trait: 'deep, flowing, perceptive' },
};

/** 오행 키(영문) → 한글 키 (화면에서 사주 데이터를 찾을 때) */
export const ELEMENT_KO_BY_KEY = { wood: '목', fire: '화', earth: '토', metal: '금', water: '수' };

export const ELEMENT_ORDER_EN = ['wood', 'fire', 'earth', 'metal', 'water'];

export const TEN_GOD_EN = {
  비견: { name: 'Companion', group: 'Self', glyph: '比肩' },
  겁재: { name: 'Rival', group: 'Self', glyph: '劫財' },
  식신: { name: 'Eating God', group: 'Output', glyph: '食神' },
  상관: { name: 'Hurting Officer', group: 'Output', glyph: '傷官' },
  편재: { name: 'Indirect Wealth', group: 'Wealth', glyph: '偏財' },
  정재: { name: 'Direct Wealth', group: 'Wealth', glyph: '正財' },
  편관: { name: 'Seven Killings', group: 'Authority', glyph: '偏官' },
  정관: { name: 'Direct Officer', group: 'Authority', glyph: '正官' },
  편인: { name: 'Indirect Resource', group: 'Resource', glyph: '偏印' },
  정인: { name: 'Direct Resource', group: 'Resource', glyph: '正印' },
};

export const GROUP_EN = {
  비겁: { name: 'Self', line: 'Self-power • independence • allies' },
  인성: { name: 'Resource', line: 'Learning • support • replenishment' },
  식상: { name: 'Output', line: 'Expression • craft • showing your work' },
  재성: { name: 'Wealth', line: 'Money • results • real-world movement' },
  관성: { name: 'Authority', line: 'Responsibility • recognition • structure' },
};

export const STRENGTH_EN = {
  태강: { label: 'Very Strong', short: 'Very strong', text: 'Your inner force is very strong — when you push, things move. Learn to rest on purpose, or you burn the engine out.' },
  신강: { label: 'Strong', short: 'Strong', text: 'You have good self-drive. Used as steady persistence rather than stubbornness, it is your strongest asset.' },
  중화: { label: 'Balanced', short: 'Balanced', text: 'Neither too full nor too empty — you adapt well and keep moving in almost any situation.' },
  신약: { label: 'Gentle', short: 'Gentle', text: 'You do much better with support than carrying everything alone. Asking for help is a strategy, not a weakness.' },
  태약: { label: 'Very Gentle', short: 'Very gentle', text: 'Overdoing it shows up fast. Protecting sleep and meals is your greatest talent.' },
};

export const SEASON_EN = {
  봄: 'Spring',
  여름: 'Summer',
  가을: 'Autumn',
  겨울: 'Winter',
  환절기: 'a seasonal turning point',
};

export const SINSAL_EN = {
  도화살: 'Charm Star',
  역마살: 'Travel Star',
  화개살: 'Artisan / Solitude Star',
  천을귀인: 'Guardian Star',
  홍염살: 'Magnetism Star',
};

export const BRANCH_RELATION_EN = {
  육합: 'Six-Harmony bond',
  충: 'Clash',
  원진: 'Resentment pair',
  반합: 'Half-Combination',
  같은글자: 'same branch (doubling)',
};

const isStem = (ko) => Object.prototype.hasOwnProperty.call(STEM_EN, ko);
const isBranch = (ko) => Object.prototype.hasOwnProperty.call(BRANCH_EN, ko);

/** '계' → 'Gye (癸, Yin Water)' / '사' → ... — 간지 두 글자면 'Gye-Sa (癸巳)' */
export function ganjiEn(ganji) {
  const g = String(ganji || '');
  if (g.length === 2 && isStem(g[0]) && isBranch(g[1])) {
    const s = STEM_EN[g[0]];
    const b = BRANCH_EN[g[1]];
    return `${s.roman}-${b.roman} (${s.han}${b.han})`;
  }
  if (g.length === 1 && isStem(g)) return `${STEM_EN[g].roman} (${STEM_EN[g].han})`;
  if (g.length === 1 && isBranch(g)) return `${BRANCH_EN[g].roman} (${BRANCH_EN[g].han})`;
  return g;
}

/** 간지 → 짧은 로마자 ('계사' → 'Gye-Sa') */
export function ganjiRoman(ganji) {
  const g = String(ganji || '');
  if (g.length === 2 && isStem(g[0]) && isBranch(g[1])) {
    return `${STEM_EN[g[0]].roman}-${BRANCH_EN[g[1]].roman}`;
  }
  return g;
}

export function stemEn(ko) {
  return STEM_EN[ko] || { roman: ko, han: ko, element: '', polarity: '' };
}
export function branchEn(ko) {
  return BRANCH_EN[ko] || { roman: ko, han: ko, element: '', polarity: '', animal: '' };
}

export function elementEn(elKo) {
  return ELEMENT_EN[elKo] || { key: elKo, name: elKo, han: '', emoji: '', meaning: '', color: 'to', trait: '' };
}

export function tenGodEn(ko) {
  return TEN_GOD_EN[ko] || { name: ko, group: '', glyph: '' };
}

export function groupEn(groupKo) {
  return GROUP_EN[groupKo] || { name: groupKo, line: '' };
}

export function strengthEn(level) {
  return STRENGTH_EN[level] || STRENGTH_EN.중화;
}

/** 'Gap-Ja' 같은 로마자 간지 60쌍 → 한글 간지 */
export const GANJI_60 = (() => {
  const stems = Object.keys(STEM_EN);
  const branches = Object.keys(BRANCH_EN);
  const out = {};
  for (let i = 0; i < 60; i += 1) {
    const s = stems[i % 10];
    const b = branches[i % 12];
    out[`${STEM_EN[s].roman}-${BRANCH_EN[b].roman}`] = s + b;
  }
  return out;
})();

export const STEM_ROMAN_LIST = Object.values(STEM_EN).map((x) => x.roman);
export const BRANCH_ROMAN_LIST = Object.values(BRANCH_EN).map((x) => x.roman);

/** 계절·시간대 표기: 오전/오후 12시간제 */
export function formatTime12(hour24, minute = 0) {
  const h = ((Number(hour24) % 24) + 24) % 24;
  const ampm = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(minute).padStart(2, '0')} ${ampm}`;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function monthName(m) {
  return MONTHS[Number(m) - 1] || '';
}
export function monthShort(m) {
  return monthName(m).slice(0, 3);
}
export function weekdayLong(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return WEEKDAYS_LONG[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
export function weekdayShort(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return WEEKDAYS_SHORT[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** '2026-12-24' → 'December 24 (Thu)' */
export function dateLabelEn(dateStr, { year = false } = {}) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const base = `${monthName(m)} ${d}`;
  return `${year ? `${y} ` : ''}${base} (${weekdayShort(dateStr)})`;
}

/** '2026-12-24' → 'Dec 24, 2026' */
export function dateMediumEn(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return `${monthShort(m)} ${d}, ${y}`;
}
