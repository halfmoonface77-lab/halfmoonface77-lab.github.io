/**
 * todayPicks.js — 「Today's Saju Pick」 deterministic fun engine (zero AI cost)
 *
 *  Today's real day pillar (KST date) + the user's Day Master / chart only, rendered by
 *  rules and templates into eight daily fun items that rotate every day:
 *
 *    ① Lucky colour / colour to avoid   ② Lucky initial / caution initial (A–Z)
 *    ③ Lucky number                     ④ Food pick
 *    ⑤ Best hours                       ⑥ Avoid today
 *    ⑦ Today's chemistry                ⑧ Daily mission
 *
 *  · seed = date + today's day pillar + my 4 pillars → same chart & same day = same result
 *  · after midnight the date & day pillar move on, so the Pick changes
 *  · no AI call. Light, playful tone only — no fear or doom lines.
 *  · initials are a sound-family party game, not real compatibility or fortune judgement.
 */
import { ELEMENTS, elementRelation, elementThatGenerates, elementThatOvercomes } from './saju-engine.js';
import { sajuOfDate, todayString, branchRelation } from './report.js';
import { ganjiRoman } from './english.js';

/* ───────────────────────── deterministic rng ───────────────────────── */

export function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rngOf(seedStr) {
  return mulberry32(hashSeed(seedStr));
}

function pickOf(arr, seedStr) {
  const rnd = rngOf(seedStr);
  return arr[Math.floor(rnd() * arr.length) % arr.length];
}

function pickMany(arr, n, seedStr) {
  const rnd = rngOf(seedStr);
  const pool = [...arr];
  const out = [];
  while (pool.length && out.length < n) {
    const i = Math.floor(rnd() * pool.length) % pool.length;
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

/* ───────────────────────── rule tables ───────────────────────── */

/** Element → today's colour (strategy §5-2 palette) */
export const PICK_COLORS = {
  목: { hex: '#2E8B57', name: 'Forest Green', match: 'green · teal', tip: 'socks, tumbler, wallpaper' },
  화: { hex: '#D94B45', name: 'Crimson Red', match: 'red · orange', tip: 'lips, nails, phone case' },
  토: { hex: '#C9A45C', name: 'Honey Beige', match: 'yellow · beige', tip: 'bag, notebook, mug' },
  금: { hex: '#D9DDE2', name: 'Silver White', match: 'white · silver', tip: 'shirt, earbuds, watch strap' },
  수: { hex: '#263B63', name: 'Midnight Navy', match: 'black · navy', tip: 'coat, bag, socks' },
};

/**
 * A–Z → element by sound family (a playful party rule, not a classical one):
 *   K/G/Q/X 木 · N/D/L/T/R 火 · open/soft vowels + H/W/Y 土 · S/J/Z/C 金 · M/B/P/V/F 水
 */
export const LETTER_ELEMENT = {
  G: '목', K: '목', Q: '목', X: '목',
  D: '화', L: '화', N: '화', R: '화', T: '화',
  A: '토', E: '토', H: '토', I: '토', O: '토', U: '토', W: '토', Y: '토',
  C: '금', J: '금', S: '금', Z: '금',
  B: '수', F: '수', M: '수', P: '수', V: '수',
};

export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

/** 12 double-hours — Ja 23–01 … Hae 21–23 */
const SIJIN_SRC = [
  { branch: '자', start: 23, end: 1 },
  { branch: '축', start: 1, end: 3 },
  { branch: '인', start: 3, end: 5 },
  { branch: '묘', start: 5, end: 7 },
  { branch: '진', start: 7, end: 9 },
  { branch: '사', start: 9, end: 11 },
  { branch: '오', start: 11, end: 13 },
  { branch: '미', start: 13, end: 15 },
  { branch: '신', start: 15, end: 17 },
  { branch: '유', start: 17, end: 19 },
  { branch: '술', start: 19, end: 21 },
  { branch: '해', start: 21, end: 23 },
];

function h24(h) {
  return `${String(h).padStart(2, '0')}:00`;
}
function spanEn(start, end) {
  const fmt = (h) => {
    const ap = h < 12 ? 'AM' : 'PM';
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${hh} ${ap}`;
  };
  return `${fmt(start)}–${fmt(end)}`;
}

export const SIJIN = SIJIN_SRC.map((s) => ({
  ...s,
  label: `${h24(s.start)}–${h24(s.end)}`,
  text: spanEn(s.start, s.end),
}));

/** Element to add → food pick */
export const FOODS = {
  목: {
    label: 'sour & greens (Wood)',
    dishes: [
      'Bibimbap with greens',
      'Cold naengmyeon',
      'Lemon herb salad',
      'Sushi with ginger',
      'Green apple slices',
      'Herb chicken salad',
      'Veggie spring rolls',
    ],
  },
  화: {
    label: 'hot & spicy (Fire)',
    dishes: [
      'Kimchi stew',
      'Spicy tteokbokki',
      'Mala hot pot',
      'Soft-tofu stew',
      'Buldak spicy chicken',
      'Chili-oil noodles',
      'Buffalo wings',
    ],
  },
  토: {
    label: 'grains & roots (Earth)',
    dishes: [
      'Roasted sweet potato',
      'Pumpkin porridge',
      'Sweet corn',
      'Root-veg rice bowl',
      'Injeolmi rice cake',
      'Potato pancake',
      'Sweet potato latte',
    ],
  },
  금: {
    label: 'light & white (Metal)',
    dishes: [
      'Steamed egg',
      'Soft tofu dish',
      'Rice porridge',
      'Rice noodle soup',
      'Plain rice with egg',
      'Banana milk',
      'White fish soup',
    ],
  },
  수: {
    label: 'broth & black beans (Water)',
    dishes: [
      'Seaweed soup',
      'Miso soup',
      'Black bean noodles',
      'Udon in broth',
      'Grilled fish',
      'Black sesame porridge',
      'Clam chowder',
    ],
  },
};

/** Element to add → daily mission */
export const MISSIONS = {
  목: { label: 'Fill your Wood', list: ['Take a 10-minute walk and find one green tree', 'Start one small thing within 3 minutes', 'Put a plant on your windowsill', 'Count the green things you pass today'] },
  화: { label: 'Fill your Fire', list: ['Catch 5 minutes of sunlight', 'Play one favourite song out loud', 'Say one good thing out loud', 'Have a warm cup of tea'] },
  토: { label: 'Fill your Earth', list: ['Clear just 5 things off your desk', 'Eat one meal 10 minutes earlier', 'Write down only 3 things for today', 'Make your bed and start'] },
  금: { label: 'Fill your Metal', list: ['Take 3 slow breaths before you start', 'Throw away one thing you never use', 'Turn off one notification', 'Toss one old receipt from your wallet'] },
  수: { label: 'Fill your Water', list: ['Drink one glass of water slowly', 'Do nothing for 10 minutes before bed', 'Walk a quiet lane for 10 minutes', 'Set bedtime 30 minutes earlier'] },
};

/** Avoid today — by relation between today's branch and my Day branch */
const AVOID_REL = {
  충: [
    '{time}: do not text first — a slow reply does not mean anything today',
    'Let one "I am right" go today — win the point and you buy dinner anyway',
    'Push the big decision to tomorrow — one night on it makes the answer clear',
  ],
  원진: [
    'Do not fire off that sulky text — one beat of pause takes the sting out',
    'No "everyone but me" thoughts today — that mood is just weather',
    'Skip bringing up old grievances — asking a question is enough today',
  ],
  같은글자: [
    'Do not go round and round on the same point — say it once and move on',
    'Stick to your usual routine — switching it up today just tires you',
  ],
  육합: [
    '{time}: let people finish their sentence — listening pays better today',
    'Text back right away instead of "later" — today, now is better',
  ],
  반합: [
    '{time}: let people finish their sentence — listening pays better today',
    'Text back right away instead of "later" — today, now is better',
  ],
  '': [
    'Put the impulse buy on a 24-hour hold — cart only',
    'Do not check the fridge twice — once is plenty today',
    'Leave late-night decisions until morning — they get easier after sleep',
  ],
};

/** Avoid today — by the ten-god group of today's stem (by the Let-Do list) */
const AVOID_GROUP = {
  비겁: [
    '{time}: do not grab the bill first — Dutch pay is peace today',
    'Do not say "I will just handle it" and take everything on',
  ],
  식상: [
    'Cut one sentence off what you were about to say — loud words bounce back louder today',
    "Read it once more before posting — today's comment gets read by tomorrow's you",
  ],
  재성: [
    '{time}: do not tap "buy" on the sale banner — 24 hours on hold',
    'Do not put off splitting the bill — numbers look unusually clear today',
  ],
  관성: [
    'Do not argue with the boss-level sentence today — "yes, noted" is the winning card',
    'Cap the to-do list at three — reach for more and nothing stays in your hand',
  ],
  인성: [
    'No "just one more search" before bed — close the tab early',
    'Do not stew alone — ask one person; answers come if you ask today',
  ],
};

const AVOID_SHORT = {
  충: 'hold the first text · delay big calls',
  원진: 'pause before the sulky reply',
  같은글자: 'no same-point loops',
  육합: 'listen first · reply right away',
  반합: 'listen first · reply right away',
  '': 'impulse buys · late-night calls on hold',
};

/** Today's chemistry — by relation of my element to today's stem element */
export const CHEMI = {
  generatedBy: {
    title: 'Fills your tank',
    lines: [
      'A good day to reach out first — smile at a stranger, points +1',
      'Stand next to someone calmer than you and your battery tops up',
      'Your smile is the lucky card today — greet someone first',
    ],
  },
  same: {
    title: 'Same wavelength',
    lines: [
      'A good chat with a same-age friend doubles your charge',
      'People on your wavelength finish your sentences — go find one',
      'Text someone with the same taste as you today',
    ],
  },
  generates: {
    title: 'Someone to look after',
    lines: [
      'Buy a junior a coffee — it comes back to you',
      'You reaching out beats waiting for a favour today',
      'Today your words go out into the world — say thank you first',
    ],
  },
  overcomes: {
    title: 'Keeps you grounded',
    lines: [
      'Talk work or money with someone practical — it flows today',
      'A planner friend clears your head',
      'Listen to the realistic advice you would normally skip',
    ],
  },
  overcomeBy: {
    title: 'Keep your distance',
    lines: [
      'You bend easily to loud energy today — keep a polite distance from big talkers',
      'With people at a different temperature, just nod from one step back',
      'Quiet company feels better — leave the noisy room early',
    ],
  },
};

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function weekdayEn(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** '2026-12-19' → 'Sat, Dec 19, 2026' */
export function pickDateLabel(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${WEEKDAY_SHORT[weekdayEn(dateStr)]}, ${MONTH_SHORT[m - 1]} ${d}, ${y}`;
}

/* ───────────────────────── calculation ───────────────────────── */

function sajuSignature(saju) {
  const p = saju.pillars;
  return `${p.year.ko}${p.month.ko}${p.day.ko}${p.hour ? p.hour.ko : 'X'}`;
}

/**
 * Today's Saju Pick — deterministic daily fun engine.
 * @param {object} saju computeSaju() result
 * @param {string} today 'YYYY-MM-DD' (default: today)
 */
export function todayPicks(saju, today = todayString()) {
  if (!saju || !saju.ok || !saju.pillars || !saju.dayMaster) return null;
  const dateStr = String(today).slice(0, 10);
  const day = sajuOfDate(dateStr);
  if (!day || !day.ok) return null;

  const myEl = saju.dayMaster.el;
  const myStemIdx = saju.dayMaster.stemIdx;
  const myBranchIdx = saju.pillars.day.branchIdx;
  const myDayBranch = saju.pillars.day.branch.ko;
  const todayStemIdx = day.pillars.day.stemIdx;
  const todayBranchIdx = day.pillars.day.branchIdx;
  const dStemEl = day.pillars.day.stem.el;
  const dBranchEl = day.pillars.day.branch.el;
  const todayEls = [...new Set([dStemEl, dBranchEl])];
  const todayBranchKo = day.pillars.day.branch.ko;

  const yong = (saju.strength && Array.isArray(saju.strength.yongsin) ? saju.strength.yongsin : []).filter((e) => ELEMENTS.includes(e));
  const counts = saju.counts || {};
  const missing = ELEMENTS.filter((e) => (counts[e] || 0) === 0);
  const genMe = elementThatGenerates(myEl);
  const overcomeMe = elementThatOvercomes(myEl);
  const relToday = (e) => elementRelation(myEl, e);

  const seedBase = `${dateStr}|${day.pillars.day.ko}|${sajuSignature(saju)}`;
  const S = (k) => `${seedBase}|${k}`;

  /* ── ① lucky colour / colour to avoid ── */
  let luckyEl = null;
  const yongToday = todayEls.filter((e) => yong.includes(e));
  if (yongToday.length) luckyEl = pickOf(yongToday, S('color-lucky-yongtoday'));
  if (!luckyEl) {
    const goodToday = todayEls.filter((e) => relToday(e) === 'generatedBy' || relToday(e) === 'same');
    if (goodToday.length) luckyEl = pickOf(goodToday, S('color-lucky-today'));
  }
  if (!luckyEl) {
    if (yong.length) luckyEl = pickOf(yong, S('color-lucky-yong'));
    else if (missing.length) luckyEl = pickOf(missing, S('color-lucky-missing'));
    else luckyEl = genMe;
  }

  let avoidEl = todayEls.find((e) => relToday(e) === 'overcomeBy') || overcomeMe;
  if (avoidEl === luckyEl) {
    const alts = ELEMENTS.filter((e) => e !== luckyEl && relToday(e) === 'overcomes' && !yong.includes(e));
    const pool = alts.length ? alts : ELEMENTS.filter((e) => e !== luckyEl && !yong.includes(e));
    avoidEl = pickOf(pool.length ? pool : ELEMENTS.filter((e) => e !== luckyEl), S('color-avoid-alt'));
  }
  const subPool = [...new Set([...yong, genMe, ...missing])].filter((e) => e !== luckyEl && e !== avoidEl);
  const subEl = subPool.length ? pickOf(subPool, S('color-sub')) : ELEMENTS.find((e) => e !== luckyEl && e !== avoidEl);
  const color = {
    lucky: { el: luckyEl, ...PICK_COLORS[luckyEl] },
    avoid: { el: avoidEl, ...PICK_COLORS[avoidEl] },
    sub: { el: subEl, ...PICK_COLORS[subEl] },
  };

  /* ── ② lucky initial / caution initial ── */
  const goodEls = [
    ...new Set([genMe, ...todayEls.filter((e) => relToday(e) === 'generatedBy' || relToday(e) === 'same')]),
  ];
  const cautionEls = [...new Set([overcomeMe, ...todayEls.filter((e) => relToday(e) === 'overcomeBy')])];
  const goodPool = LETTERS.filter((l) => goodEls.includes(LETTER_ELEMENT[l]));
  const good = pickMany(goodPool.length ? goodPool : LETTERS, 2, S('initial-good')).map((letter) => ({ letter, el: LETTER_ELEMENT[letter] }));
  const cautionPool = LETTERS.filter((l) => cautionEls.includes(LETTER_ELEMENT[l]) && !good.some((g) => g.letter === l));
  const caution = pickMany(cautionPool.length ? cautionPool : LETTERS.filter((l) => !good.some((g) => g.letter === l)), 1, S('initial-caution')).map(
    (letter) => ({ letter, el: LETTER_ELEMENT[letter] }),
  );
  const initial = {
    good,
    caution,
    note: 'Initial chemistry is a sound-family party game — not real compatibility or fortune',
  };

  /* ── ③ lucky number ── */
  const main = ((todayStemIdx * 3 + todayBranchIdx * 7 + myStemIdx * 5 + myBranchIdx * 11) % 45) + 1;
  const number = {
    main,
    sub: [((main - 1 + 12) % 45) + 1, ((main - 1 + 24) % 45) + 1],
  };

  /* ── ④ food pick ── */
  const foodPool = missing.length ? missing : yong.length ? yong : [genMe];
  const foodEl = pickOf(foodPool, S('food-el'));
  const dish = pickOf(FOODS[foodEl].dishes, S('food-dish'));
  const food = { el: foodEl, label: FOODS[foodEl].label, dish, line: `Today's one meal: ${dish} — ${FOODS[foodEl].label}` };

  /* ── ⑤ best hours ── */
  const BRANCH_ELEMENT = { 자: '수', 축: '토', 인: '목', 묘: '목', 진: '토', 사: '화', 오: '화', 미: '토', 신: '금', 유: '금', 술: '토', 해: '수' };
  const scored = SIJIN.map((slot, idx) => {
    let score = 0;
    const rel = relToday(BRANCH_ELEMENT[slot.branch]);
    if (rel === 'generatedBy') score += 3;
    else if (rel === 'same') score += 2;
    else if (rel === 'generates') score += 1;
    else if (rel === 'overcomeBy') score -= 3;
    const brel = branchRelation(myDayBranch, slot.branch);
    if (brel === '육합') score += 2;
    else if (brel === '원진') score -= 2;
    else if (brel === '충') score -= 3;
    else if (brel === '반합') score += 1;
    const trel = branchRelation(todayBranchKo, slot.branch);
    if (trel === '육합') score += 2;
    else if (trel === '원진') score -= 1;
    else if (trel === '충') score -= 2;
    else if (trel === '반합') score += 1;
    const jitter = rngOf(S(`time-${idx}`))() * 0.9;
    return { slot, idx, score: score + jitter };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const asSlot = (x) => ({
    branch: x.slot.branch,
    label: x.slot.label,
    text: x.slot.text,
    start: x.slot.start,
    end: x.slot.end,
    score: Math.round(x.score * 100) / 100,
  });
  const times = {
    focus: asSlot(scored[0]),
    talk: asSlot(scored[1]),
    go: asSlot(scored[2]),
    rest: asSlot(scored[3]),
    avoid: asSlot(scored[scored.length - 1]),
  };

  /* ── ⑥ avoid today ── */
  const rel = branchRelation(myDayBranch, todayBranchKo) || '';
  const relKey = Object.prototype.hasOwnProperty.call(AVOID_REL, rel) ? rel : '';
  const group = tenGodGroupOf(saju.dayMaster.el, todayStemIdx);
  const relLines = AVOID_REL[relKey] || AVOID_REL[''];
  const groupLines = AVOID_GROUP[group] || [];
  const avoidTpl = pickOf([...relLines, ...groupLines], S('avoid'));
  const avoidTime = times.avoid;
  const timeBound = avoidTpl.includes('{time}');
  const avoidAction = {
    text: avoidTpl.replace('{time}', avoidTime.text),
    short: AVOID_SHORT[relKey] || AVOID_SHORT[''],
    relation: relKey,
    group,
    time: avoidTime.label,
    timeText: avoidTime.text,
    timeBound,
  };

  /* ── ⑦ today's chemistry ── */
  const chemiKey = relToday(dStemEl);
  const chemiDef = CHEMI[chemiKey] || CHEMI.same;
  const chemi = { key: chemiKey, title: chemiDef.title, text: pickOf(chemiDef.lines, S('chemi')) };

  /* ── ⑧ daily mission ── */
  const missionDef = MISSIONS[foodEl];
  const mission = { el: foodEl, label: missionDef.label, text: pickOf(missionDef.list, S('mission')) };

  return {
    date: dateStr,
    dateLabel: pickDateLabel(dateStr),
    weekday: WEEKDAY_SHORT[weekdayEn(dateStr)],
    dayGanji: ganjiRoman(day.pillars.day.ko),
    dayGanjiHan: day.pillars.day.han,
    dayMaster: saju.dayMaster.ko,
    myEl,
    todayEls,
    seed: seedBase,
    color,
    initial,
    number,
    food,
    times,
    avoidAction,
    chemi,
    mission,
    funNote: "Today's Saju Pick is for fun — not a real personality, compatibility or fortune verdict.",
    watermark: 'Korean Saju · Four Pillars of Destiny',
  };
}

/** Which ten-god group today's stem is for my Day Master (used only to choose the avoid template) */
function tenGodGroupOf(myEl, targetStemIdx) {
  const rel = elementRelation(myEl, STEM_ELEMENTS[targetStemIdx] || '');
  if (rel === 'same') return '비겁';
  if (rel === 'generates') return '식상';
  if (rel === 'overcomes') return '재성';
  if (rel === 'overcomeBy') return '관성';
  return '인성';
}
const STEM_ELEMENTS = ['목', '목', '화', '화', '토', '토', '금', '금', '수', '수'];

/* ───────────────────────── share text ───────────────────────── */

export function pickShareText(p) {
  if (!p) return '';
  const good = p.initial.good.map((x) => x.letter).join(' · ');
  const caution = p.initial.caution.map((x) => x.letter).join(' · ');
  return [
    `Today's Saju Pick · ${p.dateLabel} · ${p.dayGanji} day`,
    `🎨 Lucky colour: ${p.color.lucky.name} (${p.color.lucky.hex}) · Colour to avoid: ${p.color.avoid.name}`,
    `🍀 Lucky initial: ${good} · Caution: ${caution}`,
    `🔢 Lucky number: ${p.number.main} (also ${p.number.sub.join(', ')})`,
    `🍽️ Food pick: ${p.food.dish} (${p.food.label})`,
    `⏰ Focus ${p.times.focus.label} · Talk ${p.times.talk.label}`,
    `🚫 Avoid today: ${p.avoidAction.text}`,
    `🌟 Daily mission: ${p.mission.text}`,
    '',
    p.funNote,
    p.watermark,
  ].join('\n');
}

/** Signature for tests — if this changes, the day's Pick changed. */
export function pickSignature(p) {
  if (!p) return '';
  return [
    p.date,
    p.dayGanji,
    p.color.lucky.el,
    p.color.avoid.el,
    p.initial.good.map((x) => x.letter).join(''),
    p.initial.caution.map((x) => x.letter).join(''),
    p.number.main,
    p.food.dish,
    p.times.focus.branch,
    p.times.talk.branch,
    p.times.avoid.branch,
    p.avoidAction.text,
    p.chemi.text,
    p.mission.text,
  ].join('|');
}
