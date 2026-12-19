/**
 * report.js — Korean Saju 글로벌판: 질문 정의 · 오늘/월운/택일/신년 재료 · 영문 기본 풀이(로컬 폴백)
 *
 * AI(Worker, lang:'en')가 실패하거나 꺼져 있을 때 화면에 보여줄 결정적 영문 풀이를 만든다.
 * 사주 계산값(8글자·오행·십성·강약·대운·세운·월운)을 조합하므로 같은 사주·질문이면 같은 글이 나온다.
 */
import {
  STEMS,
  BRANCHES,
  ELEMENTS,
  ELEMENT_HANJA,
  TEN_GOD_GROUP,
  tenGodOf,
  computeSaju,
  currentDaeun,
  ganzhiAt,
} from './saju-engine.js';
import {
  STEM_EN,
  BRANCH_EN,
  ELEMENT_EN,
  TEN_GOD_EN,
  GROUP_EN,
  STRENGTH_EN,
  SEASON_EN,
  SINSAL_EN,
  ganjiEn,
  ganjiRoman,
  elementEn,
  tenGodEn,
  groupEn,
  strengthEn,
  monthName,
  dateLabelEn,
} from './english.js';

/* ───────────────────────── 가격·질문 ───────────────────────── */

export const PRICE = 2.99;
export const BUNDLE = { size: 3, price: 6.99, save: 1.98 };

export const QUESTION_CATS = [
  { id: 'now', label: 'Chart & path', hint: '2027 · Career · Timing · Health · Path' },
  { id: 'bond', label: 'Heart & timing', hint: 'Love · Hidden feelings · Reunion' },
];

export const QUESTIONS = [
  {
    id: 'love',
    emoji: '❤️',
    cat: 'bond',
    title: 'Love & Compatibility',
    sub: 'How you love, who fits you, and when the door opens into 2027',
    teaser: 'Your love signature, the people who fit your chart, and the months ahead into 2027',
  },
  {
    id: 'newyear',
    emoji: '✨',
    cat: 'now',
    title: '2027: Year of the Fire Goat',
    sub: 'The year ahead — first half, second half, and months to handle with care',
    teaser: 'A month-by-month 2027 forecast built on your chart',
    noteTitle: 'Calendar note',
    note: 'By the solar calendar 2027 is the Jeong-Mi (丁未) Fire Goat year, and the year pillar turns at Ipchun on 3–4 February 2027 (4 February in Korea, 3 February in the Americas). Until then — including January 2027 — the Red Horse (Byeong-O 丙午) still carries the year energy, and this reading covers that handover.',
  },
  {
    id: 'career',
    emoji: '💼',
    cat: 'now',
    title: 'Career & Wealth Flow',
    sub: 'When to move, ask, invest — and when to hold steady',
    teaser: 'Your work nature, money windows, and timing entering 2027',
  },
  {
    id: 'auspicious',
    emoji: '📅',
    cat: 'now',
    title: 'Lucky Dates - Next 45 Days',
    sub: '3 best days — and 2 to avoid — for signing, moving, interviews, confessions',
    teaser: 'Real calendar days calculated from your chart for the next 45 days',
  },
  {
    id: 'health',
    emoji: '💪',
    cat: 'now',
    title: 'Health & Energy Balance',
    sub: 'Where your body tires first — and how entering 2027 will treat it',
    teaser: 'Your element body map, energy dips, and recovery rhythm for 2027',
  },
  {
    id: 'hidden',
    emoji: '💭',
    cat: 'bond',
    title: 'Their Hidden Feelings',
    sub: 'What stays unsaid between you — read through your own chart',
    teaser: 'How they experience you, what stays unspoken, and how to open the talk',
  },
  {
    id: 'reunion',
    emoji: '🔄',
    cat: 'bond',
    title: 'Reunion & Second Chances',
    sub: 'Whether the door reopens — and when it is worth knocking',
    teaser: 'Signals, timing, and what would be different this time',
  },
  {
    id: 'lifepath',
    emoji: '🌟',
    cat: 'now',
    title: 'Core Life Path & Talents',
    sub: 'Your Day Master, natural gifts, and the work you are built for',
    teaser: 'Your core pattern, hidden strengths, and the path that fits',
  },
];

export const QUESTION_BY_ID = Object.fromEntries(QUESTIONS.map((q) => [q.id, q]));

/* ───────────────────────── 날짜 유틸 ───────────────────────── */

const pad2 = (n) => String(n).padStart(2, '0');

/** 사용자 기기의 오늘 날짜 (YYYY-MM-DD) */
export function todayString(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 한국판 이름 호환 */
export const kstTodayString = todayString;

export function shiftDate(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

export function sajuOfDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return computeSaju({
    year: y,
    month: m,
    day: d,
    hour: 12,
    minute: 0,
    tz: 'Asia/Seoul',
    longitude: 127.5,
    solarTimeAdj: false,
    unknownTime: false,
  });
}

/* ───────────────────────── 지지 관계 ───────────────────────── */

const YUKHAP = [['자', '축'], ['인', '해'], ['묘', '술'], ['진', '유'], ['사', '신'], ['오', '미']];
const CHUNG = [['자', '오'], ['축', '미'], ['인', '신'], ['묘', '유'], ['진', '술'], ['사', '해']];
const WONJIN = [['자', '미'], ['축', '오'], ['인', '유'], ['묘', '신'], ['진', '해'], ['사', '술']];
const SAMHAP_SETS = [
  ['인', '오', '술'],
  ['해', '묘', '미'],
  ['신', '자', '진'],
  ['사', '유', '축'],
];

const inPairs = (pairs, a, b) => pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

export function halfHap(a, b) {
  if (!a || !b || a === b) return false;
  return SAMHAP_SETS.some((set) => set.includes(a) && set.includes(b));
}

/** 두 지지의 관계: 육합 | 충 | 원진 | 반합 | 같은 글자 | '' */
export function branchRelation(aKo, bKo) {
  if (!aKo || !bKo) return '';
  if (aKo === bKo) return '같은글자';
  if (inPairs(YUKHAP, aKo, bKo)) return '육합';
  if (inPairs(CHUNG, aKo, bKo)) return '충';
  if (inPairs(WONJIN, aKo, bKo)) return '원진';
  if (halfHap(aKo, bKo)) return '반합';
  return '';
}

/** 사주 안 지지(년·월·일·시) 사이의 관계 목록 */
export function innerRelations(saju) {
  const items = [
    ['년지', saju.pillars.year.branch.ko],
    ['월지', saju.pillars.month.branch.ko],
    ['일지', saju.pillars.day.branch.ko],
  ];
  if (saju.pillars.hour) items.push(['시지', saju.pillars.hour.branch.ko]);
  const out = [];
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const rel = branchRelation(items[i][1], items[j][1]);
      if (rel === '육합' || rel === '충' || rel === '원진' || rel === '반합') {
        out.push({
          a: items[i][0], b: items[j][0],
          aKo: items[i][1], bKo: items[j][1],
          rel,
          relEn: { 육합: 'Six-Harmony bond', 충: 'Clash', 원진: 'Resentment pair', 반합: 'Half-Combination' }[rel],
        });
      }
    }
  }
  return out;
}

/* ───────────────────────── 일주(60갑자) 이미지 ───────────────────────── */

const BRANCH_SEAT = {
  자: { image: 'winter water', line: 'cool, quick-minded, and best when given room to move.' },
  축: { image: 'frozen earth', line: 'patient and storing, with a stubborn core that thaws slowly.' },
  인: { image: 'a spring forest', line: 'restless, growth-hungry, always reaching for the next height.' },
  묘: { image: 'a spring meadow', line: 'soft-spoken yet persistent, and quietly magnetic to people.' },
  진: { image: 'a riverbank', line: 'fertile and adaptable, holding several talents at once.' },
  사: { image: 'a hearth fire', line: 'warm, strategic, and sharper than it looks.' },
  오: { image: 'the midday sun', line: 'bright, direct, and impossible to ignore in a room.' },
  미: { image: 'a late-summer orchard', line: 'gentle, caretaking, and quietly artistic.' },
  신: { image: 'an autumn wind', line: 'decisive, mobile, and quick to cut what no longer fits.' },
  유: { image: 'a polished mirror', line: 'precise, taste-driven, and exacting with detail.' },
  술: { image: 'a dry mountain ridge', line: 'loyal, principled, and fiercely protective of your people.' },
  해: { image: 'a winter sea', line: 'deep, imaginative, and generous with the right people.' },
};

/** 60갑자 일주 풀이 — 일간 이미지 × 일지 자리 이미지 */
export function iljuInfo(dayGanji) {
  const g = String(dayGanji || '');
  if (g.length !== 2) return null;
  const stem = STEM_EN[g[0]];
  const seat = BRANCH_SEAT[g[1]];
  const dm = DAY_MASTER[g[0]];
  if (!stem || !seat || !dm) return null;
  return {
    title: `${dm.keyword} in ${seat.image}`,
    text: `Your Day Pillar is ${ganjiEn(g)} — ${dm.keyword.toLowerCase()} resting on ${seat.image}. The seat under you is ${seat.line} ${dm.talent}`,
  };
}

/* ───────────────────────── 일간(10천간) 영문 프로필 ───────────────────────── */

const DAY_MASTER = {
  갑: {
    keyword: 'The Tall Tree',
    summary: 'You grow straight toward the light. Once you pick a direction you rarely bend, and people instinctively follow the person who does not waver.',
    talent: 'You are built to lead from the front and to start things that outlast you. Give yourself long horizons and a team to grow with.',
    love: 'When you like someone it shows. You would rather move forward honestly than play games, though your pace can feel unstoppable to a slower heart. Leave room for the other person to catch up instead of pulling them along.',
    work: 'Making the call and seeing it through is your weapon. You are most at home where something new is being built or where a decision has to be made.',
    money: 'You are built for big moves more than small change. That is a gift for earning and a risk for leaking — splitting savings into named buckets makes the leaks visible.',
    body: 'As a Wood type your liver, eyes and tendons speak first. You tend to brush off tiredness with "I\'m fine" — a long stretch once a day suits you better than any tonic.',
    shadow: 'Your certainty is a strength until it hardens. Listening all the way to the end of the other person\'s sentence is where your next piece of luck hides.',
  },
  을: {
    keyword: 'The Resilient Vine',
    summary: 'You bend in the wind and stand back up. Soft on the surface, you carry one of the toughest survival instincts in the chart.',
    talent: 'You read a room in seconds and connect people naturally. Your gift is making a stiff situation flexible again.',
    love: 'You notice what the other person needs almost before they do. The catch is that you keep your own wishes quiet too long, until someone says "you agree to everything". Say the small no early.',
    work: 'You thrive where negotiation, coordination and human connection matter. You grow best beside something solid to climb.',
    money: 'Small and steady is your rhythm — many modest incomes or a reliable craft beat one dramatic swing. Money that moves through people is your natural channel.',
    body: 'Your Wood energy is flexible, so stress lands in your neck and shoulders first. Unhurried meals matter more than you think — rushed eating shows up immediately.',
    shadow: 'Swallowing a complaint until it bursts is your one pattern to watch. Small, frequent honesty is the vine\'s way.',
  },
  병: {
    keyword: 'The Midday Sun',
    summary: 'You cannot hide how you feel — it is written on your face — and that openness is exactly why people are drawn to you.',
    talent: 'You light up whatever you stand on. Presenting, selling, teaching and rallying people are your native stages.',
    love: 'Affection is obvious and generous with you. You warm up fast and cool down fast, so the other person fears the temperature swing more than anything. A slow breath before you react keeps the warmth lasting.',
    work: 'You shine at the front of the room — pitches, launches, performance and persuasion.',
    money: 'You earn boldly and spend boldly. Treating friends and staying generous is where most of your money leaves; it is also part of your charm, so name a monthly cap instead of denying it.',
    body: 'Fire types say it through the heart, blood pressure and a hot face. Your energy rises with your mood, but sleep thins out when you stay heated. Bright screens late at night are your biggest opponent.',
    shadow: 'Your mood and your output rise and fall together — so managing your energy is managing your money. Build one beat of pause when anger rises.',
  },
  정: {
    keyword: 'The Candle Flame',
    summary: 'You burn quietly and for a long time. You do not pull a crowd the way the noon sun does, but once you give someone your warmth you never quite leave them.',
    talent: 'You go deep where others stay shallow. Detail, craft, taste and finishing are your edge.',
    love: 'You watch quietly for a long time before you show your heart. Outside you look cool; inside everything is already decided. When someone asks "do you like me?", your shyness is proof.',
    work: 'You become irreplaceable in a field you dig into deeply — quality, craft and the work that needs taste.',
    money: 'You are good at blocking leaks. Steady saving suits you, but your weak spot is waiting too long to decide when a real chance appears.',
    body: 'Your Fire is narrow and long-burning: eyes and heart tire first, and sleep gets shallow when nerves are tight. After a crowded day, quiet alone-time is not optional — it is how you refuel.',
    shadow: 'When you keep things inside too long, the candle burns itself. Letting one honest sentence out each day keeps the flame steady.',
  },
  무: {
    keyword: 'The Great Mountain',
    summary: 'You do not shake easily and you hold a lot of people without saying much. The flip side is that change has to knock several times before you open the door.',
    talent: 'You are the anchor in a storm — the person others rely on when the ground moves.',
    love: 'You are clumsy with words but dependable in action. You stay beside someone when it is hard, and that steady presence is your charm — though you often fail to see how rare it is.',
    work: 'You hold the center when a team shakes. Long-term, trust-heavy work is where you win.',
    money: 'You have the vessel for long saving — property, land, and assets that let time work for you. Your risk is slow judgment missing a big window.',
    body: 'Earth types report through the stomach and lower back. You borrow your resilience from your body, so long holding wears the stomach and back together. Breaking up sitting time every hour is your best medicine.',
    shadow: 'Holding steady and standing still are not the same thing. Move the furniture on purpose once a year.',
  },
  기: {
    keyword: 'The Fertile Field',
    summary: 'You help other people grow. It is not flashy, but something always stays behind in the places you have passed through.',
    talent: 'Nurturing and organizing are your gifts — you turn a messy crew into a working garden.',
    love: 'You love by taking care of people, often preparing things they did not even know they needed. Speak it out loud before your care starts feeling like a duty — a sentence of thanks and one of your own needs keeps it sweet.',
    work: 'You are strong in managing people and tidying the systems around them — the glue of a team.',
    money: 'You are sensible with money and strong on family and the home base. Small savings made on purpose compound for you.',
    body: 'Earth types speak through the digestion and bloating. Putting everyone else\'s meal before your own is the habit your body dislikes most — fix your eating times and the heaviness lightens.',
    shadow: 'You tend to put yourself last. Taking your share first is not selfish — it is what keeps the field fertile.',
  },
  경: {
    keyword: 'The Forged Blade',
    summary: 'Fast decisions, clear lines. People trust your stance because what you think and what you do are the same thing.',
    talent: 'You cut through noise — restructuring, deciding, ending what is dead. That takes courage others lack.',
    love: 'Once your heart is set you move decisively. If the other person is wishy-washy, you get impatient and start tidying the situation — which can feel cold even when you mean loyalty.',
    work: 'You rise where a hard call is required — restructuring, improvement, leadership under pressure.',
    money: 'You make quick earning decisions and you are good at spotting a losing spot early, so big losses rarely land on you.',
    body: 'Metal types show it through the lungs, sinuses and skin. Dry seasons hit your throat and nose first, and you tend to push your body through — water and sleep alone change a lot.',
    shadow: 'A blade points at people too. Words said sharply are remembered for years — slow your speech by one beat.',
  },
  신: {
    keyword: 'The Polished Gem',
    summary: 'Sharp senses and a high standard for finish. You are the person hardest on themselves.',
    talent: 'Aesthetics, precision and brand sense — you notice the small difference that makes something feel premium.',
    love: 'You look aloof but are soft inside. You notice very precisely whether the other person is attentive, and that is how you decide. Give your feelings a plain sentence now and then.',
    work: 'Detail and taste are your strengths — design, branding, content, anything where the "feel" decides the outcome.',
    money: 'You judge the quality of spending: one good thing over five cheap ones. That eye can turn into income too.',
    body: 'Your Metal is refined and sensitive: skin and breathing react to changes in the environment, and imperfect days cost you sleep. Room temperature, humidity, and turning off screens before bed change how you feel more than anything else.',
    shadow: 'Waiting until it is perfect is the trap. Letting something go at 70% is what turns your standards into results.',
  },
  임: {
    keyword: 'The Wide Ocean',
    summary: 'A broad outlook and a real instinct for direction — you sense where things are heading before others do.',
    talent: 'You see the big pattern and routes around obstacles — planning, trade, content, and anything that moves.',
    love: 'You seem free but fall deeply for one person. You hate being held down, so someone who grips too hard pushes you away — and someone who gives you space keeps you close.',
    work: 'You thrive where information and people gather — strategy, distribution, content that rides a current.',
    money: 'You have an eye for money flows and you are good at opening several channels instead of betting everything on one.',
    body: 'Water types report through the kidneys, lower back and coldness. Your mind runs nonstop while your body stays still, so deep sleep is rare. Thirty minutes of movement before bed suits you well.',
    shadow: 'Water that takes in everything floods. Stopping the "I will accept it all for now" habit makes life far lighter.',
  },
  계: {
    keyword: 'The Morning Dew',
    summary: 'You build quietly and steadily, and the results stay with people. Easy to overlook, hard to forget.',
    talent: 'Sensitivity and timing are yours — you notice the small change and plant the seed that grows.',
    love: 'You notice the other person\'s mood like weather. That gentleness is your charm, but you also read too much into small silences — ask directly instead of guessing.',
    work: 'You are strong in fine, creative or caring work — writing, research, craft, and behind-the-scenes strategy.',
    money: 'You are careful and you find quiet margins. Your risk is underestimating your own worth — ask for the price that fits your work.',
    body: 'Water types get cold and tired easily, and worry drains you. Fresh air, warm meals and a firm bedtime protect your energy more than any supplement.',
    shadow: 'You run yourself down when you spread across too many small things. Pick one thing a day and finish it.',
  },
};

/** 화면용 일간 요약 (Day Master 성향 요약) */
export const DAY_MASTER_STYLES = Object.fromEntries(
  Object.entries(DAY_MASTER).map(([k, v]) => [k, { keyword: v.keyword, summary: `${v.summary} ${v.talent}` }]),
);

/* ───────────────────────── 오행 부족·과다 문장 ───────────────────────── */

const ELEMENT_MISSING = {
  목: 'Wood is absent from your chart — starting things for yourself can feel strangely heavy. Add green, morning light, plants, and the habit of beginning before you feel ready.',
  화: 'Fire is absent — joy and visibility take effort. Add sunlight, movement, and people who make you laugh.',
  토: 'Earth is absent — routine is a learned skill for you. Fixed meals, a tidy desk and a dependable weekly rhythm will ground you.',
  금: 'Metal is absent — boundaries and finishing can slip. Practise clean edges: delete, declutter, finish one thing before starting the next.',
  수: 'Water is absent — rest and reflection get skipped. Protect sleep, drink water, and take quiet walks alone.',
};

const ELEMENT_EXCESS = {
  목: 'With Wood running high you push forward even when tired — tone down the "more" and let plans mature.',
  화: 'With Fire running high everything is visible and fast; you burnout from burning too bright. Cool, slow evenings are medicine.',
  토: 'With Earth running high you carry too much — simplify your responsibilities instead of absorbing more.',
  금: 'With Metal running high you tighten and criticise too quickly. Warmth first, correction second.',
  수: 'With Water running high you think in circles. Put ideas into action early to stop the loop.',
};

const GROUP_LOUD = {
  비겁: 'Self-power is loud in your chart — you want to do it your own way, and friends and rivals matter more than you admit.',
  인성: 'Resource energy runs strong — you learn well, think deeply, and can also over-prepare before daring to begin.',
  식상: 'Output energy is loud — you are made to express and produce, and you wither when you are only told to follow orders.',
  재성: 'Wealth energy is loud — money, results and real-world plans are always on your mind, sometimes at the cost of rest.',
  관성: 'Authority energy is loud — responsibility and evaluation shape your life, and you hold yourself to a standard others cannot see.',
};

const SINSAL_TEXT = {
  도화살: 'Your Charm Star gives you natural magnetism — people notice you before you do anything.',
  역마살: 'Your Travel Star means movement suits you: changing place, travel, or changing environments wakes your luck.',
  화개살: 'Your Artisan Star gives you a deep inner world — you need solitude to make the good things.',
  천을귀인: 'Your Guardian Star means help arrives at the right moment — asking for it is how it shows up.',
  홍염살: 'Your Magnetism Star draws attention and feeling — use it to charm, not to vanish into someone else\'s world.',
};

const SEASON_TEXT = {
  봄: 'You were born as Wood energy was rising',
  여름: 'You were born in the blaze of Fire energy',
  가을: 'You were born as Metal energy turned crisp',
  겨울: 'You were born as Water energy was deep and still',
  환절기: 'You were born at a seasonal turn, when Earth holds the ground',
};

const FLOW_ONELINE = {
  비겁: 'A decade of pushing with your own strength and sharing the stage.',
  인성: 'A decade of learning, credentials and preparation that turns into capital later.',
  식상: 'A decade where what you make and show the world brings name and income.',
  재성: 'A decade where money and reality move directly — earning and spending both grow.',
  관성: 'A decade where responsibility and evaluation grow, while your position rises.',
};

const YEAR_ONELINE = {
  비겁: 'a year of pushing with your own strength and gathering allies',
  인성: 'a year of learning, repair and quiet preparation that pays off later',
  식상: 'a year of expression — what you make and show gets noticed',
  재성: 'a year where money and real-world results move directly',
  관성: 'a year of responsibility and evaluation, where your position can rise',
};

const DAY_LINE = {
  비견: 'Today runs at your own pace. Do not match someone else\'s speed just to keep up.',
  겁재: 'A day you can take a bet on — just keep your wallet a little closed.',
  식신: 'Eat something good today. It genuinely raises your luck.',
  상관: 'Say what you mean today, but cut one sentence shorter before it leaves you.',
  편재: 'Money is visible today — pull out the invoice or payment you have been postponing.',
  정재: 'Saving a small amount today comes back bigger than you think.',
  편관: 'Pressure may come, but do not flinch. Standing still through it is the skill.',
  정관: 'Do it neat and in order today. That is the fastest way.',
  편인: 'Protect some time alone today — no matter how short.',
  정인: 'Ask someone today and the answer will come.',
};

/* ───────────────────────── 일주 풀이·월운·오늘 ───────────────────────── */

/**
 * 이 날짜를 '한 해 흐름'으로 읽을 때 가리킬 해.
 * 12월이면 남은 두어 주가 아니라 곧 다가오는 새해(다음 해)를 한 해 흐름으로 본다.
 *  예) 2026-12-18 → 2027(정미) · 2027-01-15 → 2027(정미) · 2026-11-15 → 2026(병오)
 */
export function readingYearOf(dateStr) {
  const [y, m] = String(dateStr).split('-').map(Number);
  return m === 12 ? y + 1 : y;
}

export function flowOf(saju, dateStr) {
  const today = sajuOfDate(dateStr);
  const [calendarYear, calendarMonth] = String(dateStr).split('-').map(Number);
  const readingYear = readingYearOf(dateStr);
  // 한 해 흐름은 그 해 입춘 이후(6월 1일은 항상 입춘 뒤)의 년주로 세운다.
  // 12월엔 아직 병오년 기운이 남아 있어도, 메뉴와 풀이가 가리킬 해는 다가오는 정미년이다.
  const yearAnchor = sajuOfDate(`${readingYear}-06-01`);
  const dayStem = saju.dayMaster.stemIdx;
  const monthStemIdx = today.pillars.month.stemIdx;
  const monthTenGod = tenGodOf(dayStem, monthStemIdx);
  const dayTenGod = tenGodOf(dayStem, today.pillars.day.stemIdx);
  const yearTenGod = tenGodOf(dayStem, yearAnchor.pillars.year.stemIdx);
  return {
    dateStr,
    calendarYear,
    calendarMonth,
    readingYear,
    isUpcomingYear: readingYear !== calendarYear,
    yearGanji: yearAnchor.pillars.year.ko,
    yearHanja: yearAnchor.pillars.year.han,
    yearTenGod,
    yearGroup: TEN_GOD_GROUP[yearTenGod],
    monthGanji: today.pillars.month.ko,
    dayGanji: today.pillars.day.ko,
    monthTenGod,
    monthGroup: TEN_GOD_GROUP[monthTenGod],
    dayTenGod,
    dayGroup: TEN_GOD_GROUP[dayTenGod],
    monthJeol: today.solarInfo.monthJeol,
    daeun: currentDaeun(saju, dateStr),
    flow: today,
  };
}

/** 간지에서 영문 해 이름을 만든다: 정미 → 'Fire Goat', 병오 → 'Fire Horse' */
function yearNameEn(ganji) {
  const g = String(ganji || '');
  if (g.length !== 2 || !STEM_EN[g[0]] || !BRANCH_EN[g[1]]) return '';
  return `${STEM_EN[g[0]].element} ${BRANCH_EN[g[1]].animal}`;
}

/** 연말이면 'entering 2027 (Fire Goat, Jeong-Mi)' 중심, 아니면 올해 흐름 한 줄 */
function yearAheadEn(flow) {
  const gz = ganjiEn(flow.yearGanji);
  const name = yearNameEn(flow.yearGanji);
  const god = tenGodEn(flow.yearTenGod).name;
  if (flow.isUpcomingYear) {
    return `Entering ${flow.readingYear} — the ${gz} year${name ? `, the ${name}` : ''} — brings ${god} energy to your chart: ${YEAR_ONELINE[flow.yearGroup]}. Frame the year ahead around that turn, with this month as the threshold.`;
  }
  return `This year — the ${gz} year${name ? `, the ${name}` : ''} — carries ${god} energy for your chart: ${YEAR_ONELINE[flow.yearGroup]}.`;
}

export function dailyLine(saju, dateStr = todayString()) {
  const flow = flowOf(saju, dateStr);
  return {
    ganji: flow.dayGanji,
    tenGod: flow.dayTenGod,
    line: DAY_LINE[flow.dayTenGod],
  };
}

function ohangSummary(saju) {
  const sorted = [...ELEMENTS].sort((a, b) => saju.counts[b] - saju.counts[a]);
  const most = sorted[0];
  const least = sorted[sorted.length - 1];
  const missing = ELEMENTS.filter((e) => saju.counts[e] === 0);
  const weak = ELEMENTS.filter((e) => saju.counts[e] === 1);
  return { most, least, missing, weak };
}

/** 무료 화면의 'Today's One-Line Energy' */
export function freeTeaser(saju, today = todayString()) {
  const flow = flowOf(saju, today);
  const line = dailyLine(saju, today);
  const g = tenGodEn(flow.dayTenGod);
  const grp = groupEn(flow.dayGroup);
  const month = tenGodEn(flow.monthTenGod);
  const monthGrp = groupEn(flow.monthGroup);
  return {
    ganji: flow.dayGanji,
    tenGod: flow.dayTenGod,
    line: line.line,
    elementNote: `Today's day pillar is ${ganjiEn(flow.dayGanji)} — a ${g.name} day (${grp.name} energy: ${grp.line.split('•')[0].trim().toLowerCase()}). This month rides ${ganjiEn(flow.monthGanji)} (${month.name} · ${monthGrp.name}), so let that mood colour how you spend the day.`,
  };
}

/** 지금 흐르는 10년 흐름 (영문) */
export function flowPlain(saju, today = todayString()) {
  const d = currentDaeun(saju, today);
  if (!d) return null;
  if (d.beforeStart) {
    return {
      before: true,
      ganji: d.ganji,
      group: d.group,
      title: 'Before the first ten-year flow',
      text: `Your first ten-year cycle, ${ganjiEn(d.ganji)}, begins at age ${d.startAge} (${d.startYear}). Until then your native Day Master energy is what shows most.`,
    };
  }
  const row = (saju.daeun && saju.daeun.list && saju.daeun.list[d.index]) || {};
  const group = row.group || d.group;
  return {
    before: false,
    ganji: d.ganji,
    group,
    title: `${ganjiRoman(d.ganji)} flow · age ${d.startAge}–${d.endAge}`,
    text: `${FLOW_ONELINE[group] || ''} This 10-year cycle runs roughly from ${d.startYear} to ${d.endYear}.`,
  };
}

/* ───────────────────────── 택일 (Lucky Dates) ───────────────────────── */

const DAY_USE_EN = {
  재성: 'Contracts, deals, moving, money talks',
  관성: 'Interviews, exams, applications, official approval',
  식상: 'Confessions, pitches, launches, going public',
  인성: 'Counselling, study, housewarming, hosting',
  비겁: 'Meetups, introductions, gathering your people',
};

const CHEONEUL_BRANCH = {
  갑: ['축', '미'], 을: ['자', '신'], 병: ['해', '유'], 정: ['해', '유'],
  무: ['축', '미'], 기: ['자', '신'], 경: ['축', '미'], 신: ['인', '오'],
  임: ['묘', '사'], 계: ['묘', '사'],
};

function branchFit(saju, branchKo) {
  const myDay = saju.pillars.day.branch.ko;
  const myYear = saju.pillars.year.branch.ko;
  let score = 0;
  const notes = [];
  const rel = branchRelation(myDay, branchKo);
  if (rel === '육합') {
    score += 14;
    notes.push(`it forms a Six-Harmony bond with your Day branch (${BRANCH_EN[myDay].animal}) — people and arrangements flow naturally`);
  } else if (rel === '충') {
    score -= 20;
    notes.push(`it clashes with your Day branch (${BRANCH_EN[myDay].animal}) — decisions may wobble`);
  } else if (rel === '원진') {
    score -= 14;
    notes.push(`it sits in a resentment pair with your Day branch — feelings can bruise for no clear reason`);
  } else if (rel === '같은글자') {
    score -= 4;
    notes.push(`it doubles your Day branch (${BRANCH_EN[myDay].animal}) — energy can stiffen`);
  } else if (halfHap(myDay, branchKo)) {
    score += 9;
    notes.push(`it half-combines with your Day branch — effort gathers into momentum`);
  }
  if (myYear !== myDay) {
    const yrel = branchRelation(myYear, branchKo);
    if (yrel === '충') {
      score -= 7;
      notes.push(`it also clashes with your Year branch — the surroundings get noisy`);
    } else if (yrel === '육합') {
      score += 3;
    }
  }
  return { score, notes };
}

function elementFit(saju, stemEl, branchEl) {
  const yong = saju.strength.yongsin || [];
  const most = ohangSummary(saju).most;
  let score = 0;
  const notes = [];
  const hits = [stemEl, branchEl].filter((e) => yong.includes(e));
  if (hits.length) {
    score += 12;
    const uniq = [...new Set(hits)];
    notes.push(`it brings the element you benefit from most (${uniq.map((e) => ELEMENT_EN[e].name).join(' & ')})`);
  }
  if (branchEl === most && (saju.counts[most] || 0) >= 4) {
    score -= 8;
    notes.push(`it adds more ${ELEMENT_EN[most].name}, which your chart already has in excess`);
  }
  return { score, notes };
}

/** 하루의 택일 점수 — 실제 만세력 일진과 내 사주를 대조 */
export function dayFortune(saju, dateStr) {
  const day = sajuOfDate(dateStr);
  if (!day || !day.ok) return null;
  const dStem = day.pillars.day.stem;
  const dBranch = day.pillars.day.branch;
  const tenGod = tenGodOf(saju.dayMaster.stemIdx, day.pillars.day.stemIdx);
  const group = TEN_GOD_GROUP[tenGod];
  const fit = branchFit(saju, dBranch.ko);
  const el = elementFit(saju, dStem.el, dBranch.el);
  const cheoneul = (CHEONEUL_BRANCH[saju.dayMaster.ko] || []).includes(dBranch.ko);
  const notes = [...fit.notes, ...el.notes];
  let score = 50 + fit.score + el.score + (cheoneul ? 16 : 0);
  if (cheoneul) notes.unshift('it lands on one of your Guardian Star branches, so helpful people show up');
  return {
    date: dateStr,
    label: dateLabelEn(dateStr),
    ganji: day.pillars.day.ko,
    ganjiEn: ganjiEn(day.pillars.day.ko),
    hanja: day.pillars.day.han,
    tenGod,
    tenGodName: tenGodEn(tenGod).name,
    group,
    score,
    goodFor: DAY_USE_EN[group],
    notes,
    cheoneul,
  };
}

export const AUSPICIOUS_SPAN_DAYS = 45;

/** 향후 45일을 3구간으로 나눠 구간마다 가장 좋은 날 하나 + 피할 날 2일 */
export function auspiciousPlan(saju, today = todayString()) {
  const all = [];
  for (let i = 0; i < AUSPICIOUS_SPAN_DAYS; i += 1) {
    const f = dayFortune(saju, shiftDate(today, i + 1));
    if (f) all.push(f);
  }
  const segLen = Math.ceil(all.length / 3);
  const picked = [];
  for (let s = 0; s < 3; s += 1) {
    const chunk = all.slice(s * segLen, (s + 1) * segLen);
    const best = chunk
      .filter((d) => !picked.includes(d))
      .sort((a, b) => b.score - a.score || (a.date < b.date ? -1 : 1))[0];
    if (best) picked.push(best);
  }
  if (picked.length < 3) {
    for (const d of [...all].sort((a, b) => b.score - a.score || (a.date < b.date ? -1 : 1))) {
      if (picked.length >= 3) break;
      if (!picked.includes(d)) picked.push(d);
    }
  }
  picked.sort((a, b) => (a.date < b.date ? -1 : 1));
  const avoid = all
    .filter((d) => !picked.includes(d))
    .sort((a, b) => a.score - b.score || (a.date < b.date ? -1 : 1))
    .slice(0, 2)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  return {
    today,
    from: shiftDate(today, 1),
    to: shiftDate(today, AUSPICIOUS_SPAN_DAYS),
    spanDays: AUSPICIOUS_SPAN_DAYS,
    days: picked.map((d, i) => ({ ...d, rank: i + 1 })),
    avoid,
    basis: {
      dayBranch: saju.pillars.day.branch.ko,
      yongsin: saju.strength.yongsin || [],
      most: ohangSummary(saju).most,
      dayMaster: ganjiEn(saju.dayMaster.ko + saju.pillars.day.branch.ko),
    },
  };
}

/* ───────────────────────── 2027 신년운세 재료 ───────────────────────── */

export const NEWYEAR_YEAR = 2027;

export function newyearPlan(saju) {
  const year = NEWYEAR_YEAR;
  const anchor = sajuOfDate(`${year}-06-01`);
  const ganji = anchor.pillars.year.ko;
  const hanja = anchor.pillars.year.han;
  const seunTenGod = tenGodOf(saju.dayMaster.stemIdx, anchor.pillars.year.stemIdx);
  const months = [];
  for (let m = 1; m <= 12; m += 1) {
    const s = sajuOfDate(`${year}-${pad2(m)}-15`);
    const tenGod = tenGodOf(saju.dayMaster.stemIdx, s.pillars.month.stemIdx);
    const branch = s.pillars.month.branch;
    const fit = branchFit(saju, branch.ko);
    const el = elementFit(saju, s.pillars.month.stem.el, branch.el);
    months.push({
      month: m,
      date: `${year}-${pad2(m)}-15`,
      ganji: s.pillars.month.ko,
      hanja: s.pillars.month.han,
      yearGanji: s.pillars.year.ko,
      tenGod,
      group: TEN_GOD_GROUP[tenGod],
      branch: branch.ko,
      score: 50 + fit.score + el.score + ((CHEONEUL_BRANCH[saju.dayMaster.ko] || []).includes(branch.ko) ? 10 : 0),
      notes: [...fit.notes, ...el.notes],
      beforeIpchun: s.pillars.year.ko !== ganji,
    });
  }
  const ranked = [...months].sort((a, b) => b.score - a.score || a.month - b.month);
  return {
    year,
    ganji,
    hanja,
    ipchun: anchor.solarInfo.ipchunLocal,
    seun: {
      ganji,
      hanja,
      stem: anchor.pillars.year.stem.ko,
      stemHan: anchor.pillars.year.stem.han,
      stemEl: anchor.pillars.year.stem.el,
      branch: anchor.pillars.year.branch.ko,
      branchHan: anchor.pillars.year.branch.han,
      branchEl: anchor.pillars.year.branch.el,
      tenGod: seunTenGod,
      group: TEN_GOD_GROUP[seunTenGod],
      relation: branchRelation(saju.pillars.day.branch.ko, anchor.pillars.year.branch.ko) || '',
    },
    months,
    good: ranked.slice(0, 3).sort((a, b) => a.month - b.month),
    caution: ranked.slice(-2).sort((a, b) => a.month - b.month),
    halves: { first: months.slice(0, 6), second: months.slice(6) },
  };
}

/** 이번 달부터 n개월 월운 */
function upcomingMonths(saju, today, n = 3) {
  const [y, m] = today.split('-').map(Number);
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const t = new Date(Date.UTC(y, m - 1 + i, i === 0 ? Number(today.slice(8, 10)) : 15));
    const yy = t.getUTCFullYear();
    const mm = t.getUTCMonth() + 1;
    const ds = `${yy}-${pad2(mm)}-${pad2(t.getUTCDate())}`;
    const s = sajuOfDate(ds);
    if (!s || !s.ok) continue;
    const tenGod = tenGodOf(saju.dayMaster.stemIdx, s.pillars.month.stemIdx);
    out.push({
      year: yy,
      month: mm,
      label: i === 0 ? 'this month' : monthName(mm),
      ganji: s.pillars.month.ko,
      hanja: s.pillars.month.han,
      ganjiEn: ganjiEn(s.pillars.month.ko),
      branch: s.pillars.month.branch.ko,
      tenGod,
      tenGodName: tenGodEn(tenGod).name,
      group: TEN_GOD_GROUP[tenGod],
      relation:
        branchRelation(saju.pillars.day.branch.ko, s.pillars.month.branch.ko) ||
        (halfHap(saju.pillars.day.branch.ko, s.pillars.month.branch.ko) ? '반합' : ''),
      jeol: s.solarInfo.monthJeol,
    });
  }
  return out;
}

/** 이번 달 남은 날 중 특정 십성군이 오는 날 (돈 붙는 날 / 회복일 / 무리일) */
function flowingDays(saju, today, groups, limit = 5) {
  const [y, m, d] = today.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const out = [];
  for (let day = d; day <= days; day += 1) {
    const ds = `${y}-${pad2(m)}-${pad2(day)}`;
    const s = sajuOfDate(ds);
    if (!s || !s.ok) continue;
    const god = tenGodOf(saju.dayMaster.stemIdx, s.pillars.day.stemIdx);
    const group = TEN_GOD_GROUP[god];
    if (groups.includes(group)) out.push({ day, date: ds, ganji: s.pillars.day.ko, god, group });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * AI 시기 근거(timing) — 엔진이 계산한 앞으로 6개월 월운 표와 질문별 신호.
 * Worker(lang:'en')는 이 표에 있는 달(영문 변환)만 시기로 쓸 수 있다.
 */
export function timingPlan(saju, today = todayString(), questionId = '') {
  const base = upcomingMonths(saju, today, 6);
  const enriched = base.map((m, i) => {
    const ds = i === 0 ? today : `${m.year}-${pad2(m.month)}-15`;
    const s = sajuOfDate(ds);
    const branchKo = (s && s.pillars.month.branch.ko) || m.branch || '';
    const stemEl = s && s.pillars.month.stem ? s.pillars.month.stem.el : '';
    const branchEl = s && s.pillars.month.branch ? s.pillars.month.branch.el : '';
    const fit = branchKo ? branchFit(saju, branchKo) : { score: 0 };
    const el = stemEl && branchEl ? elementFit(saju, stemEl, branchEl) : { score: 0 };
    const cheoneul = branchKo && (CHEONEUL_BRANCH[saju.dayMaster.ko] || []).includes(branchKo);
    return {
      year: m.year,
      month: m.month,
      label: m.label,
      ganji: m.ganji,
      hanja: m.hanja || '',
      tenGod: m.tenGod,
      group: m.group,
      relation: m.relation || '',
      jeol: m.jeol,
      score: 50 + fit.score + el.score + (cheoneul ? 10 : 0),
    };
  });
  const byScore = [...enriched].map((m, i) => ({ m, i })).sort((a, b) => b.m.score - a.m.score || a.i - b.i);
  const goodIdx = new Set(enriched.length >= 4 ? byScore.slice(0, 2).map((x) => x.i) : []);
  const cautionIdx = new Set(enriched.length >= 4 ? byScore.slice(-2).map((x) => x.i) : []);
  const upcomingMonthsOut = enriched.map((m, i) => ({
    ...m,
    tag: goodIdx.has(i) ? '좋은 달' : cautionIdx.has(i) ? '주의 달' : '',
    good: goodIdx.has(i),
    caution: cautionIdx.has(i),
  }));
  const pickMonth = (m) => ({ year: m.year, month: m.month, label: m.label, ganji: m.ganji, tenGod: m.tenGod, group: m.group, relation: m.relation, tag: m.tag || '' });
  const isMale = saju.gender === '남' || saju.gender === 'male';
  const spouseGroup = isMale ? '재성' : '관성';
  const signals = {};
  if (questionId === 'love' || questionId === 'reunion' || questionId === 'hidden') {
    signals.openMonths = upcomingMonthsOut
      .filter((m) => m.relation === '육합' || m.relation === '반합' || m.group === spouseGroup)
      .map((m) => ({ ...pickMonth(m), reason: m.relation === '육합' ? '육합' : m.relation === '반합' ? '반합' : '배우자성' }));
    signals.hardMonths = upcomingMonthsOut
      .filter((m) => m.relation === '충' || m.relation === '원진')
      .map((m) => ({ ...pickMonth(m), reason: m.relation }));
  }
  if (questionId === 'career' || questionId === 'lifepath') {
    signals.pushMonths = upcomingMonthsOut.filter((m) => m.group === '관성' || m.group === '인성').map(pickMonth);
    signals.earnMonths = upcomingMonthsOut.filter((m) => m.group === '재성' || m.group === '식상').map(pickMonth);
    signals.hardMonths = upcomingMonthsOut.filter((m) => m.relation === '충' || m.relation === '원진').map((m) => ({ ...pickMonth(m), reason: m.relation }));
  }
  if (questionId === 'health') {
    signals.recoverDays = flowingDays(saju, today, ['비겁', '인성'], 4).map((d) => ({ date: d.date, day: d.day, ganji: d.ganji, tenGod: d.god, group: d.group }));
    signals.drainDays = flowingDays(saju, today, ['관성', '재성'], 3).map((d) => ({ date: d.date, day: d.day, ganji: d.ganji, tenGod: d.god, group: d.group }));
    signals.recoverMonths = upcomingMonthsOut.filter((m) => m.group === '비겁' || m.group === '인성').map(pickMonth);
    signals.drainMonths = upcomingMonthsOut.filter((m) => m.group === '관성' || m.group === '재성').map(pickMonth);
  }
  return {
    today,
    upcomingMonths: upcomingMonthsOut,
    goodMonths: upcomingMonthsOut.filter((m) => m.good).map((m) => m.month),
    cautionMonths: upcomingMonthsOut.filter((m) => m.caution).map((m) => m.month),
    signals,
  };
}

/* ───────────────────────── 결정적 난수 ───────────────────────── */

function hashSeed(str) {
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
function makePicker(seedStr) {
  const rnd = mulberry32(hashSeed(seedStr));
  return (arr) => arr[Math.floor(rnd() * arr.length) % arr.length];
}

/* ───────────────────────── 기본 풀이 (AI 폴백) ───────────────────────── */

function sajuKeyOf(saju) {
  const p = saju.pillars;
  return `${p.year.ko}${p.month.ko}${p.day.ko}${p.hour ? p.hour.ko : 'X'}|${saju.gender}`;
}

function topTenGod(saju) {
  return Object.entries(saju.tenGodCounts).sort((a, b) => b[1] - a[1])[0];
}

function strengthFor(saju) {
  return strengthEn(saju.strength.level);
}

function keywordTags(saju) {
  const dm = DAY_MASTER[saju.dayMaster.ko];
  const { most } = ohangSummary(saju);
  const d = currentDaeun(saju, todayString());
  const tags = [dm.keyword, `${ELEMENT_EN[most].name} Strong`];
  if (d && !d.beforeStart) tags.push(`${ganjiRoman(d.ganji)} Flow`);
  return tags.slice(0, 3);
}

/** 모든 질문에 공통으로 깔리는 사주 요약 문단들 */
function coreParagraphs(saju) {
  const dm = DAY_MASTER[saju.dayMaster.ko];
  const seat = BRANCH_SEAT[saju.pillars.day.branch.ko];
  const { most, missing, weak } = ohangSummary(saju);
  const loud = TEN_GOD_GROUP[topTenGod(saju)[0]];
  const st = strengthFor(saju);
  const rels = innerRelations(saju);
  const out = [];
  out.push(`${dm.summary} ${SEASON_TEXT[saju.seasonal.season]}, and your chart says the ${dm.keyword.toLowerCase()} nature meets ${seat.image}.`);
  out.push(`${st.text} Your loudest energy group is ${groupEn(loud).name}: ${GROUP_LOUD[loud]}`);
  if (missing.length) out.push(missing.map((e) => ELEMENT_MISSING[e]).join(' '));
  else if (weak.length) out.push(ELEMENT_MISSING[weak[0]]);
  if (saju.counts[most] >= 4) out.push(ELEMENT_EXCESS[most]);
  if (saju.sinsal.length) {
    const names = [...new Set(saju.sinsal.map((s) => s.name))].filter((n) => SINSAL_TEXT[n]).slice(0, 2);
    if (names.length) out.push(names.map((n) => SINSAL_TEXT[n]).join(' '));
  }
  if (rels.length) {
    out.push(`Inside your chart, the ${BRANCH_EN[rels[0].aKo].animal} and ${BRANCH_EN[rels[0].bKo].animal} branches form a ${rels[0].relEn} — ${rels[0].rel === '충' ? 'part of you pulls in two directions at once, which makes decisions feel personal' : rels[0].rel === '원진' ? 'old sensitivity can flare up in close relationships, so say the small hurt early' : 'different parts of your life cooperate more easily than you give yourself credit for'}.`);
  } else {
    out.push('Your branches do not clash hard, so your life loudness comes from within rather than from sudden storms.');
  }
  return { paragraphs: out, dm, seat, loud };
}

function monthLines(months) {
  return months.map((m) => `${m.label === 'this month' ? 'This month' : m.label} (${ganjiRoman(m.ganji)} · ${m.tenGodName}): ${MONTH_FLAVOR[m.group]}`).join(' ');
}

const MONTH_FLAVOR = {
  비겁: 'allies gather and your own drive is high — share the load and keep an eye on spending.',
  인성: 'a learning and repairing month — study, paperwork and rest pay off later.',
  식상: 'a visible month — speak, write, post and put your work in front of people.',
  재성: 'money and reality move directly — good for invoices, deals and numbers, tight on leaky spending.',
  관성: 'responsibility and evaluation weigh in — interviews, exams and official matters favour you.',
};

function buildLocalReport(saju, questionId, opts = {}) {
  const today = opts.today || todayString();
  const pick = makePicker(`${sajuKeyOf(saju)}|${questionId}|${today.slice(0, 7)}`);
  const core = coreParagraphs(saju);
  const { dm, loud } = core;
  const flow = flowOf(saju, today);
  const months3 = upcomingMonths(saju, today, 3);
  const dFlow = flowPlain(saju, today);
  const name = (saju.input && saju.input.name) || '';
  const you = name || 'you';
  const st = strengthFor(saju);
  const { most, missing, least } = ohangSummary(saju);
  const mostEn = ELEMENT_EN[most];
  const fillEl = (saju.strength.yongsin && saju.strength.yongsin[0]) || least;
  const fillEn = ELEMENT_EN[fillEl];

  const sections = [];
  let kicker, oneLiner, tldr, actions, caution, closing;
  const meta = {};

  if (questionId === 'love') {
    const dayBranch = saju.pillars.day.branch.ko;
    const spouseStarGroup = saju.gender === '남' ? '재성' : '관성';
    const loveMonths = upcomingMonths(saju, today, 6);
    const hot = loveMonths.filter((m) => m.group === spouseStarGroup || m.relation === '육합' || m.relation === '반합');

    kicker = `${dm.keyword} · how your heart opens`;
    oneLiner = `You love the way a ${dm.keyword.replace(/^The /, '').toLowerCase()} loves — steady at the core, and all in once you decide.`;
    tldr = [
      `Your love style: ${dm.love.split('.')[0]}.`,
      `Who fits: someone who feeds your ${fillEn.name} and gives your ${dm.keyword.replace(/^The /, '').toLowerCase()} room to breathe.`,
      hot.length ? `Love windows ahead: ${hot.slice(0, 2).map((m) => monthName(m.month)).join(' and ')}.` : 'Love windows ahead: steady months — move by your own rhythm.',
    ];
    sections.push({
      heading: 'Your love signature',
      paragraphs: [dm.love, `Your Day Pillar is ${ganjiEn(saju.pillars.day.ko)} — the seat of your relationships is the ${BRANCH_EN[dayBranch].animal}: ${BRANCH_SEAT[dayBranch].line}`],
    });
    sections.push({
      heading: 'What you are drawn to',
      paragraphs: [
        `Your native ${dm.keyword} energy looks for ${fillEn.name.toLowerCase()} in a partner — ${fillEn.trait}. That is the element that settles you and makes a relationship feel like home rather than another job.`,
        `You are most magnetic when you are living on purpose. ${dm.talent}`,
      ],
    });
    sections.push({
      heading: 'Who fits you',
      paragraphs: [
        `A good match for your chart is someone warm enough to draw you out and patient enough not to race you. ${pick([
          'Someone with strong Fire or Water in their own chart often balances your element.',
          'Someone grounded and attentive to daily life keeps your energy from scattering.',
          'Someone direct and a little playful keeps your serious side from taking over.',
        ])}`,
        `Watch for the opposite pull: people who make you take care of everything. Your ${st.label.toLowerCase()} energy can over-give before it notices.`,
      ],
    });
    sections.push({
      heading: flow.isUpcomingYear ? `The months ahead — entering ${flow.readingYear}` : 'The months ahead',
      paragraphs: [
        `This month is a ${tenGodEn(flow.monthTenGod).name} month — ${MONTH_FLAVOR[flow.monthGroup]} ${monthLines(months3)}`,
        yearAheadEn(flow),
        hot.length
          ? `Your love window opens around ${hot.slice(0, 2).map((m) => `${monthName(m.month)} (${m.relation === '육합' ? 'Six-Harmony month' : m.relation === '반합' ? 'Half-Combination month' : 'partner star month'})`).join(' and ')}. Make plans there rather than waiting to be found.`
          : `No dramatic month is flagged in the next six months, so love grows through consistency — keep showing up in the places where your people gather.`,
      ],
    });
    sections.push({
      heading: 'How to make it last',
      paragraphs: [
        `${dm.shadow}`,
        `Say the small thing early, keep one shared ritual every week, and let ${you} be loved without earning it first.`,
      ],
    });
    actions = [
      `Put one honest sentence of feeling into words this week instead of hinting.`,
      `Say yes to one social plan in your ${fillEn.name} setting — ${fillEn.name === 'Fire' ? 'a sunny café or a lively dinner' : fillEn.name === 'Water' ? 'a quiet walk by water or a late-night talk' : fillEn.name === 'Wood' ? 'a park, a class, a group activity' : fillEn.name === 'Metal' ? 'a tidy, elegant dinner date' : 'a home-cooked meal or a familiar place'}.`,
      `Block one evening just for yourself — your best self is magnetic, and it needs rest.`,
    ];
    caution = 'Do not confuse intensity with compatibility. If you have to shrink to keep the peace, it is the wrong match.';
    closing = 'Your heart works best when it is honest and unhurried.';
  } else if (questionId === 'newyear') {
    const ny = newyearPlan(saju);
    const seun = ny.seun;
    const seunEn = ganjiEn(seun.ganji);
    const good = ny.good.map((m) => monthName(m.month));
    const bad = ny.caution.map((m) => monthName(m.month));
    const firstHalf = ny.halves.first;
    const secondHalf = ny.halves.second;
    const dominantFirst = dominantGroup(firstHalf);
    const dominantSecond = dominantGroup(secondHalf);
    meta.newyear = ny;

    kicker = `2027 · ${seunEn} — ${monthName(1)} still rides the Red Horse`;
    oneLiner = `2027 turns your chart into a ${tenGodEn(seun.tenGod).name} year — ${YEAR_ONELINE[seun.group]}.`;
    tldr = [
      `2027 is ${seunEn}, the Fire Goat year; ${monthName(1)} still carries Byeong-O (Red Horse) energy until Ipchun on 3–4 Feb.`,
      `Year theme: ${tenGodEn(seun.tenGod).name} — ${YEAR_ONELINE[seun.group]}.`,
      `Push gently in ${good.join(', ')}; stay steady in ${bad.join(', ')}.`,
    ];
    sections.push({
      heading: 'The year in one picture',
      paragraphs: [
        `${seunEn} stands as your 2027 year pillar — a ${tenGodEn(seun.tenGod).name} year for a ${dm.keyword} Day Master. It is ${YEAR_ONELINE[seun.group]}.`,
        `January 2027 is a special month: the year pillar has not turned yet, so the Red Horse (Byeong-O 丙午) still colours it until Ipchun on 3–4 February. Use January to wrap up, clear the desk and set your intent.`,
      ],
    });
    sections.push({
      heading: 'First half of 2027',
      paragraphs: [
        `The first half leans on ${groupEn(dominantFirst).name} energy — ${GROUP_LOUD[dominantFirst].split('—')[1]?.trim() || ''}.`,
        monthLines(firstHalf.map((m) => ({ ...m, label: monthName(m.month), tenGodName: tenGodEn(m.tenGod).name, group: m.group, ganji: m.ganji }))),
      ],
    });
    sections.push({
      heading: 'Second half of 2027',
      paragraphs: [
        `The second half shifts toward ${groupEn(dominantSecond).name} — ${GROUP_LOUD[dominantSecond].split('—')[1]?.trim() || ''}.`,
        monthLines(secondHalf.map((m) => ({ ...m, label: monthName(m.month), tenGodName: tenGodEn(m.tenGod).name, group: m.group, ganji: m.ganji }))),
      ],
    });
    sections.push({
      heading: 'Months to push and months to pause',
      paragraphs: [
        `Your strongest months are ${good.join(', ')} — start the thing you have been circling, line up the move or the meeting then.`,
        `Move carefully through ${bad.join(', ')} — do not sign big things in a hurry, and keep extra rest and cash aside in those weeks.`,
      ],
    });
    sections.push({
      heading: 'How to ride the Goat year',
      paragraphs: [
        `Your chart is ${st.label.toLowerCase()} and already heavy on ${mostEn.name}, so the best support in 2027 is ${fillEn.name}: ${fillEn.trait}.`,
        `${dm.shadow}`,
      ],
    });
    actions = [
      `In January, write down the one thing you want to have started by the end of 2027.`,
      `Put the two strong months (${good.join(', ')}) on your calendar now and plan a concrete move for each.`,
      `In ${bad.join(' and ')}, double-check contracts and keep a little extra cash as a buffer.`,
    ];
    caution = 'Do not treat the whole of 2027 as one colour — January is still the Red Horse\'s last stretch, so make your final decisions after Ipchun.';
    closing = 'A year of steady turns — small, well-timed moves will look like giant leaps by December.';
  } else if (questionId === 'career') {
    const changes = months3.map((m) => `${m.label} (${m.tenGodName})`).join(', ');
    kicker = `${dm.keyword} · work and money timing`;
    oneLiner = dFlow
      ? `Your current ${ganjiRoman(dFlow.ganji)} decade says: ${FLOW_ONELINE[dFlow.group]}`
      : 'Your work luck grows where your natural talent meets a clear structure.';
    tldr = [
      `Natural talent: ${dm.talent.split('.')[0]}.`,
      `Money rhythm: ${GROUP_LOUD[loud].split('—')[1]?.trim() || 'build around your strongest energy'}`,
      `Timing: ${changes} — pick the month that matches the move you want.`,
    ];
    sections.push({
      heading: 'What work fits you',
      paragraphs: [dm.work, `${dm.talent} You do best when the job has a clear output you can point to.`],
    });
    sections.push({
      heading: 'Your money pattern',
      paragraphs: [dm.money, `${ELEMENT_EXCESS[most] || 'Your chart is fairly balanced, so money mostly follows your habits rather than your element.'} The element to build with is ${fillEn.name} — ${fillEn.trait}.`],
    });
    sections.push({
      heading: 'The decade you are in',
      paragraphs: dFlow
        ? [dFlow.text, `Loudest energy in your chart is ${groupEn(loud).name}: ${GROUP_LOUD[loud]}`]
        : ['No decade flow could be calculated.', core.paragraphs[1]],
    });
    sections.push({
      heading: 'Timing: move or hold',
      paragraphs: [
        `This month is ${tenGodEn(flow.monthTenGod).name} (${ganjiRoman(flow.monthGanji)}) — ${MONTH_FLAVOR[flow.monthGroup]}`,
        yearAheadEn(flow),
        `Coming months: ${monthLines(months3)}`,
      ],
    });
    sections.push({
      heading: 'Where money leaks',
      paragraphs: [
        `${dm.shadow}`,
        missing.length ? `${ELEMENT_MISSING[missing[0]]}` : 'Keep your fixed costs small and review subscriptions every month — that is where your chart leaks when it does.',
      ],
    });
    actions = [
      `Name the single move you are considering (raise, switch, launch) and match it to one of the next three months.`,
      `Open one separate account or bucket for the ${fillEn.name} side of your life — ${fillEn.name === 'Fire' ? 'visibility, marketing, doing things that get seen' : fillEn.name === 'Water' ? 'rest, research and cash buffer' : fillEn.name === 'Wood' ? 'new skills and new starts' : fillEn.name === 'Metal' ? 'clearing debts and finishing projects' : 'routine and reliable income'}.`,
      `This week, finish one thing that has been 90% done.`,
    ];
    caution = 'Do not make a big move on a rushed or resentful day. Your chart moves best on a clear decision, not on frustration.';
    closing = `Your work luck is not luck — it is timing plus your ${dm.keyword.replace(/^The /, '').toLowerCase()} nature.`;
  } else if (questionId === 'auspicious') {
    const plan = auspiciousPlan(saju, today);
    meta.auspicious = plan;
    const d1 = plan.days[0];
    const d2 = plan.days[1];
    const d3 = plan.days[2];
    kicker = `3 good days in the next 45 — from ${dateLabelEn(plan.from)} to ${dateLabelEn(plan.to)}`;
    oneLiner = `Your best days are ${plan.days.map((d) => dateLabelEn(d.date)).join(', ')}.`;
    tldr = [
      `Top pick: ${d1.label} — ${d1.goodFor}${d1.notes[0] ? ` (${d1.notes[0]})` : ''}.`,
      `Next: ${d2 ? `${d2.label} — ${d2.goodFor}` : '—'} and ${d3 ? `${d3.label} — ${d3.goodFor}` : '—'}.`,
      plan.avoid.length ? `Go carefully on ${plan.avoid.map((d) => dateLabelEn(d.date)).join(' and ')}.` : 'No particularly heavy days flagged in this window.',
    ];
    sections.push({
      heading: 'How these dates were picked',
      paragraphs: [
        `Every date here is a real day pillar from the 60-day cycle, matched against your Day branch (${BRANCH_EN[saju.pillars.day.branch.ko].animal}), your Year branch and the element your chart benefits from (${fillEn.name}).`,
        `We split the next 45 days into three windows and chose the strongest day in each, then marked the two heaviest days to approach with care.`,
      ],
    });
    for (const d of plan.days) {
      sections.push({
        heading: `${d.rank}. ${d.label} — ${d.goodFor}`,
        paragraphs: [
          `${d.label} is a ${ganjiEn(d.ganji)} day, a ${d.tenGodName} day for you. ${d.notes.length ? d.notes.join('; ') + '.' : 'Its energy is neutral but workable.'}`,
          `Best used for: ${d.goodFor.toLowerCase()}. Start the important part in the morning or early afternoon; keep the evening simple.`,
        ],
      });
    }
    sections.push({
      heading: 'Days to approach gently',
      paragraphs: plan.avoid.length
        ? [plan.avoid.map((d) => `${d.label} (${ganjiEn(d.ganji)}): ${d.notes.slice(0, 2).join('; ') || 'energy is scattered'}`).join('. ') + '.', 'Avoid signing, launching, or having the decisive conversation on those days. Routine work is fine.']
        : ['No especially difficult days stand out in these six weeks — keep to your normal rhythm.'],
    });
    actions = [
      `Put ${d1.label} on your calendar now for the one thing that matters most.`,
      plan.days[1] ? `Schedule the follow-up or the second step for ${plan.days[1].label}.` : `Schedule the follow-up within a week.`,
      `Treat ${plan.avoid[0] ? plan.avoid[0].label : 'a heavy day'} as a day for admin and rest.`,
    ];
    caution = 'Good days help, but they do not replace preparation. Be ready before the date arrives.';
    closing = 'Pick the day, do the work, and let the timing carry the rest.';
  } else if (questionId === 'health') {
    kicker = `${dm.keyword} · where your energy lives`;
    oneLiner = `Your body speaks first through ${elementBody(dm.keyword)} — and your quickest recharge is ${fillEn.name}.`;
    tldr = [
      dm.body.split('.')[0] + '.',
      `Your chart is ${st.label.toLowerCase()} — ${st.text}`,
      `Recovery cue: add ${fillEn.name} (${fillEn.trait}) and protect sleep this month.`,
    ];
    sections.push({
      heading: 'Your body map',
      paragraphs: [dm.body, `Your Day Master is ${ganjiEn(saju.dayMaster.ko + saju.pillars.day.branch.ko)}. The element you carry most is ${mostEn.name} (${mostEn.trait})${missing.length ? `, and ${ELEMENT_EN[missing[0]].name} is completely missing — ${ELEMENT_MISSING[missing[0]]}` : '.'}`],
    });
    sections.push({
      heading: 'Energy: strong or gentle',
      paragraphs: [
        `${st.text} Knowing this matters more than any generic advice: ${saju.strength.level === '신강' || saju.strength.level === '태강' ? 'you feel best when you are draining energy out — exercise, create, sweat, finish things' : 'you feel best when you are topped up — sleep early, eat warm food, get support before you need it'}.`,
        `Your chart benefits most from ${fillEn.name}: ${fillEn.trait}.`,
      ],
    });
    sections.push({
      heading: 'This month\'s rhythm',
      paragraphs: [
        `This month is ${tenGodEn(flow.monthTenGod).name} (${ganjiRoman(flow.monthGanji)}) — ${flow.monthGroup === '관성' ? 'pressure is higher, so watch your shoulders, sleep and caffeine.' : flow.monthGroup === '재성' ? 'busy with practical matters — keep meals on time to keep energy steady.' : flow.monthGroup === '식상' ? 'high output month — you will feel like going hard, so plan recovery on purpose.' : flow.monthGroup === '인성' ? 'a repair month — this is the best time to build a healthier routine.' : 'social energy is high — enjoy it, and get your sleep back the next night.'}`,
        `Next three months: ${monthLines(months3)}`,
        yearAheadEn(flow),
      ],
    });
    sections.push({
      heading: 'Your energy leaks',
      paragraphs: [
        `${dm.shadow}`,
        'The chart\'s weak spot is rarely the body part itself — it is the habit that keeps the same tension switched on. Break the habit for a week and watch what changes.',
      ],
    });
    sections.push({
      heading: 'Small habits that fit you',
      paragraphs: [
        `${pick([
          'A ten-minute walk after your last meal suits your chart more than a hard workout you dread.',
          'Putting the phone out of arm\'s reach an hour before bed will do more for you than any supplement.',
          'Drinking a glass of water before your first coffee changes your morning more than you expect.',
          'One long stretch before bed is the single best ten minutes for your element body.',
        ])}`,
        `Keep the habit boring and daily — your ${st.label.toLowerCase()} chart rewards rhythm more than intensity.`,
      ],
    });
    actions = [
      `Fix your bedtime for the next seven nights — even the weekend.`,
      `Add five minutes of gentle movement once a day, tied to something you already do.`,
      `Get one thing off your shoulders this week — ask for the help you have been avoiding.`,
    ];
    caution = 'This reading is for reflection and self-care, not medical advice. If something worries you, see a doctor, not a chart.';
    closing = `Your body is not fighting you — it is asking for ${fillEn.name} rhythm.`;
  } else if (questionId === 'hidden') {
    const rel = flow.monthGroup;
    kicker = `What stays unsaid between you and them`;
    oneLiner = `They are more affected by your ${dm.keyword.replace(/^The /, '').toLowerCase()} presence than they let you see.`;
    tldr = [
      'Nobody can read another mind — this reads the space between you from your chart.',
      `How they feel your energy: ${dm.keyword} can feel steady to you and immovable to them.`,
      `Open window: this ${tenGodEn(flow.monthTenGod).name} month favours a short, honest conversation.`,
    ];
    sections.push({
      heading: 'How they experience you',
      paragraphs: [
        `From your chart, the energy they meet first is your ${dm.keyword}: ${dm.summary}`,
        `What they notice in you is the trait opposite to what you think you project: ${dm.shadow}`,
      ],
    });
    sections.push({
      heading: 'What may stay unsaid',
      paragraphs: [
        `People rarely hide what is complicated — they hide what feels risky to say. With your ${mostEn.name}-heavy chart, the unspoken line is often about ${mostEn.name === 'Water' ? 'feeling unseen or tired of carrying the emotional weight' : mostEn.name === 'Fire' ? 'wanting more warmth and fun but hesitating to ask' : mostEn.name === 'Wood' ? 'feeling rushed and wanting room to breathe' : mostEn.name === 'Metal' ? 'wanting clear words and feeling unsure where they stand' : 'feeling they have to be the steady one'}.`,
        `This is a reading of the space between you, not a reading of their mind — treat it as a question to ask, not a fact about them.`,
      ],
    });
    sections.push({
      heading: 'The other side of the story',
      paragraphs: [
        `Your Day Pillar sits on the ${BRANCH_EN[saju.pillars.day.branch.ko].animal}: ${BRANCH_SEAT[saju.pillars.day.branch.ko].line} When the two of you stop talking, the silence tends to be read by them through that same filter.`,
        `Your element balance — ${mostEn.name} strong${missing.length ? ` and ${ELEMENT_EN[missing[0]].name} missing` : ''} — tells you which feeling you tend not to send out: ${missing.length ? ELEMENT_EN[missing[0]].name.toLowerCase() : least ? ELEMENT_EN[least].name.toLowerCase() : 'gentleness'}.`,
      ],
    });
    sections.push({
      heading: 'When and how to open the talk',
      paragraphs: [
        `This month is ${tenGodEn(flow.monthTenGod).name} (${ganjiRoman(flow.monthGanji)}) — ${rel === '인성' ? 'they may be quieter and more inward, so go slow.' : rel === '관성' ? 'there is an edge in the air; a written message may land better than a confrontation.' : rel === '식상' ? 'words flow more easily now, so this is a good month to speak.' : rel === '재성' ? 'keep the talk practical — facts first, feelings after.' : 'social energy is warmer now; meet in person if you can.'}`,
        `Ask one open question, then stop talking for three breaths. What they fill the silence with will tell you more than any chart.`,
      ],
    });
    sections.push({
      heading: 'What you can change',
      paragraphs: [
        `You cannot control what they think. You can control the three things you send out: attention, honesty, and a little patience with the pace.`,
        `Send the message you would want to receive. Then let their reply be theirs.`,
      ],
    });
    actions = [
      `Send a short, pressure-free message that names one thing clearly.`,
      `Do not test them with silence or hints — ask the question you actually want answered.`,
      `Give it a week after you ask; do not fill the silence for them.`,
    ];
    caution = 'This is an interpretation of your own chart, not a claim about what the other person is thinking. Read it for reflection.';
    closing = 'An honest sentence said once outweighs a hundred read between the lines.';
  } else if (questionId === 'reunion') {
    const spouseGroup = saju.gender === '남' ? '재성' : '관성';
    const ms = upcomingMonths(saju, today, 6);
    const signals = ms.filter((m) => m.relation === '육합' || m.relation === '반합' || m.group === spouseGroup);
    kicker = `Reunion and second chances`;
    oneLiner = signals.length
      ? `The door is more open in ${monthName(signals[0].month)} — ${signals[0].relation === '충' ? 'but it comes with a shock' : 'a signal month for contact'}.`
      : 'The door is not shut, but it will not swing open on its own — someone has to knock.';
    tldr = [
      signals.length ? `Contact signal: ${signals.slice(0, 2).map((m) => monthName(m.month)).join(' and ')}.` : 'No strong signal month in the next six months — build your own reason to reach out.',
      `Your part in it: ${dm.shadow.split('.')[0]}.`,
      'A second chance works only if one thing is actually different.',
    ];
    sections.push({
      heading: 'Is this person your path?',
      paragraphs: [
        `Reunion energy shows in your chart as ${GROUP_LOUD[loud].split('—')[1]?.trim() || 'a pull back to an old story'}. Your Day branch seat is the ${BRANCH_EN[saju.pillars.day.branch.ko].animal}, and what it remembers does not fade quickly.`,
        `This reading looks at your chart only — no one can promise what another person will do. What it can show is your own timing and pattern.`,
      ],
    });
    sections.push({
      heading: 'Contact timing',
      paragraphs: [
        `Coming months: ${monthLines(ms)}`,
        signals.length
          ? `${signals.slice(0, 2).map((m) => monthName(m.month)).join(' and ')} carry a ${spouseGroup === '재성' ? 'partner-star' : 'partner-star'} or harmony signal — these are the months where a message is most likely to land.`
          : `No harmony signal stands out in the next six months. If you reach out, do it from calm rather than from a waiting mood.`,
      ],
    });
    sections.push({
      heading: 'What would be different this time',
      paragraphs: [
        `The reason a reunion works or fails is almost never love — it is the habit that broke it. ${dm.shadow}`,
        `So pick one concrete rule you would actually keep: how you argue, how often you talk, who moves first. A promise without a rule is just a mood.`,
      ],
    });
    sections.push({
      heading: 'If you are the one who reaches out',
      paragraphs: [
        `Keep the first message short and low-pressure: no history, no accusation, one light question.`,
        `If they answer, do not rush to fix the past. Ask what has changed for them, and listen for whether they ask the same of you.`,
      ],
    });
    sections.push({
      heading: 'When to let go',
      paragraphs: [
        `A door that only opens when you knock and push from the other side is not a door — it is a wall you are carrying.`,
        `Give yourself a date. If nothing real has moved by then, spend your ${fillEn.name} energy on a new beginning instead.`,
      ],
    });
    actions = [
      `Write the first message but wait 24 hours before sending it.`,
      `Name the one rule you would keep if you reconnected — say it in one sentence.`,
      `If you have heard nothing by the end of the window, close the tab and open a new one.`,
    ];
    caution = 'Do not build your life around a maybe. A second chance is a bonus, not a plan.';
    closing = 'The right second chance feels calm, not like a cliff edge.';
  } else if (questionId === 'lifepath') {
    const ilju = iljuInfo(saju.pillars.day.ko);
    kicker = `${dm.keyword} · your core path`;
    oneLiner = `Your life path runs through ${dm.keyword.replace(/^The /, '').toLowerCase()} work — ${dm.talent.split('.')[0]}.`;
    tldr = [
      `Day Pillar: ${ganjiEn(saju.pillars.day.ko)} — ${ilju ? ilju.title : dm.keyword}.`,
      `Strongest gift: ${groupEn(loud).name} — ${GROUP_LOUD[loud].split('—')[1]?.trim() || ''}.`,
      `Karmic lesson: ${dm.shadow.split('.')[0]}.`,
    ];
    sections.push({
      heading: 'Your core pattern',
      paragraphs: [
        `${ilju ? ilju.text : dm.summary}`,
        `${SEASON_TEXT[saju.seasonal.season]}, so your ${dm.keyword.toLowerCase()} nature carries that season's weather with it.`,
      ],
    });
    sections.push({
      heading: 'Your natural talents',
      paragraphs: [
        dm.talent,
        `${GROUP_LOUD[loud]} That is the door your path opens widest through.`,
      ],
    });
    sections.push({
      heading: 'The work you are built for',
      paragraphs: [
        dm.work,
        `${dm.money}`,
      ],
    });
    sections.push({
      heading: 'The 10-year journey',
      paragraphs: dFlow
        ? [`${dFlow.text}`, `${dFlow.before ? 'You are still in your native energy — trust your own pace.' : 'Use this decade to build what the next one will reward.'}`]
        : ['Your decade flow could not be calculated.'],
    });
    sections.push({
      heading: 'The lesson under the gift',
      paragraphs: [
        `${dm.shadow}`,
        `Your chart is ${st.label.toLowerCase()} and strongest in ${mostEn.name} — the balance you are learning is how to use ${fillEn.name} (${fillEn.trait}) without losing your own pace.`,
      ],
    });
    actions = [
      `Write one sentence about the work that makes you lose track of time.`,
      `Choose one skill inside your ${groupEn(loud).name.toLowerCase()} gift to deepen for the next 30 days.`,
      `Say no once this week to something that does not fit your path.`,
    ];
    caution = 'A path is walked, not predicted. This reading is a mirror for self-reflection, not a fixed script.';
    closing = 'Your chart is the instrument — the music is still yours to play.';
  } else {
    return buildLocalReport(saju, 'lifepath', opts);
  }

  return {
    kicker,
    oneLiner,
    tldr: tldr.map((s) => String(s).replace(/\$\{[^}]+\}|undefined|null/g, '').trim()).filter(Boolean).slice(0, 3),
    keywords: keywordTags(saju),
    sections,
    actions: (actions || []).slice(0, 3),
    caution,
    closing,
    meta,
    source: 'local',
  };
}

function elementBody(keyword) {
  return {
    'The Tall Tree': 'your liver, eyes and tendons',
    'The Resilient Vine': 'your neck, shoulders and digestion',
    'The Midday Sun': 'your heart, blood pressure and sleep',
    'The Candle Flame': 'your eyes and nerves',
    'The Great Mountain': 'your stomach and lower back',
    'The Fertile Field': 'your digestion and heaviness in the legs',
    'The Forged Blade': 'your lungs, throat and skin',
    'The Polished Gem': 'your skin, sinuses and sleep',
    'The Wide Ocean': 'your kidneys, lower back and cold hands',
    'The Morning Dew': 'your energy level, warmth and worry',
  }[keyword] || 'your energy rhythm';
}

function dominantGroup(list) {
  const c = {};
  for (const m of list) c[m.group] = (c[m.group] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0][0];
}

export function buildReport(saju, questionId, opts = {}) {
  try {
    return withVoice(buildLocalReport(saju, questionId, opts));
  } catch (e) {
    return {
      kicker: 'Korean Saju',
      oneLiner: 'Your chart is ready to read.',
      tldr: ['A local reading could not be generated.', 'Try again in a moment.', 'Your free chart is still above.'],
      keywords: keywordTags(saju),
      sections: [{ heading: 'About this reading', paragraphs: [String(e && e.message ? e.message : e)] }],
      actions: ['Go back to your chart and try again.'],
      caution: '',
      closing: '',
      meta: {},
      source: 'local',
    };
  }
}

/** 공유 문구 */
export function shareText(saju, questionId, report) {
  const q = QUESTION_BY_ID[questionId] || {};
  const name = (saju && saju.input && saju.input.name) || 'My';
  const line = report && report.oneLiner ? report.oneLiner : freeTeaser(saju).line;
  return `Korean Saju — ${name}${name === 'My' ? '' : "'s"} Four Pillars · ${q.title || 'Reading'}\n"${line}"\nRead your free chart → https://halfmoonface77-lab.github.io/korean-saju/?ref=share`;
}

/** 로컬 폴백 문체 1차 정렬 — straight-talking neighborhood reader 의 끊어치기 도입부 */
function withVoice(r) {
  if (!r || typeof r.oneLiner !== 'string' || !r.oneLiner) return r;
  if (!/^(Let me be straight|Here's the part|Straight up)/.test(r.oneLiner)) {
    r.oneLiner = `Let me be straight with you. ${r.oneLiner}`;
  }
  return r;
}

/* ───────────────────────── Free chart v5 — a richer free reading ───────────────────────── */

/** A안 화자 'first word at the door' — Day Master one-liner (English)
 *  'you' 는 앞의 호칭과 붙여 쓰므로 동사구만 둔다. (예: "Alex, you set a direction..." / "You set a direction...") */
const VOICE_TRAIT_EN = {
  갑: "set a direction and see it through to the end",
  을: "settle in anywhere and keep growing at your own pace",
  병: "light up the room when you step in front of people",
  정: "go deep into one field until it becomes unmistakably yours",
  무: "stay steady and hold your centre when things around you shake",
  기: "help people grow and keep everything around you in order",
  경: "make the clean, exact call when something has to be decided",
  신: "catch the small difference other people miss",
  임: "sense where things are heading before anyone else",
  계: "build steadily in the background and let the results speak for themselves",
};

/** 흐름이 잘 맞는 달(좋은 달)의 기운 종류별 — 그 달에 먼저 해보면 좋은 일 (구체 행동) */
const VOICE_GOOD_ACTION_EN = {
  재성: 'money decisions and contract terms',
  관성: 'interviews, exams and anything where you are evaluated',
  인성: 'study, certifications and contract reviews',
  식상: 'creating, presenting and putting your work out there',
  비겁: 'starting something new and meeting new people',
};

/** 무료 화면 상단의 문 앞 한마디 (영문) — 같은 화자가 유료 리포트로 이어진다 */
export function voiceTeaser(saju, today = todayString()) {
  const dm = saju.dayMaster;
  const name = String((saju.input && saju.input.name) || '').trim();
  const lead = name ? `${name}, you` : 'You';
  const trait = VOICE_TRAIT_EN[dm.ko] || 'move at your own pace and stick to what works for you';
  const t = timingPlan(saju, today, 'teaser');
  const good = t.upcomingMonths.find((m) => m.good);
  const caution = t.upcomingMonths.find((m) => m.caution);
  let timingLine;
  if (good && caution) {
    // 'push / hold back' 대신 — 좋은 달에 할 구체 행동과 주의 달에 미룰 일을 그대로 말한다.
    const goodAct = VOICE_GOOD_ACTION_EN[good.group] || 'starting something new';
    timingLine = good.year === caution.year
      ? `In ${good.year}, ${monthName(good.month)} is your best month — use it for ${goodAct} — and ${monthName(caution.month)} is the month to go slow: hold big decisions and big spending for a while.`
      : `${monthName(good.month)} ${good.year} is your best month — use it for ${goodAct} — and ${monthName(caution.month)} ${caution.year} is the month to go slow: hold big decisions and big spending for a while.`;
  } else {
    timingLine = 'The next six months work best if you start new things in your best month and hold big decisions in the slower one.';
  }
  return {
    line: `${lead} ${trait}. ${timingLine}`,
    goodMonth: good ? { year: good.year, month: good.month, ganji: good.ganji } : null,
    cautionMonth: caution ? { year: caution.year, month: caution.month, ganji: caution.ganji } : null,
  };
}

/** One-line strength per Day Master (free 'Personality' section) */
const DAY_STRONG = {
  갑: 'Your strength is follow-through — once you set a direction you see it through, and people follow the one who does not waver.',
  을: 'Your strength is resilience — you adapt, recover and keep growing wherever you are, and you make stiff situations flexible again.',
  병: 'Your strength is warmth and visibility — presenting, selling, teaching and rallying a room come naturally to you.',
  정: 'Your strength is depth and finish — you go quietly into one craft and end up irreplaceable.',
  무: 'Your strength is a steady centre — when things get shaky, you are the one people hold on to.',
  기: 'Your strength is helping people grow and keeping things in order — something always remains wherever you have passed.',
  경: 'Your strength is clean, fast decisions — you decide at the exact moment others hesitate.',
  신: 'Your strength is a fine eye and high craft — you notice the small difference that lifts the whole result.',
  임: 'Your strength is reading where things are heading — you sense the right direction long before anyone else.',
  계: 'Your strength is building quietly and steadily — easy to miss at first, hard to forget later.',
};

/** Practical tips for the element to add — colour, place, habit, people */
const ELEMENT_FILL_TIPS = {
  목: {
    color: 'green and light-green clothes or accents',
    place: 'parks, forests, a window with plants',
    habit: 'a 15-minute morning walk; start something small within three days instead of waiting',
    people: 'people you learn from — mentors who grow you',
  },
  화: {
    color: 'red, orange and pink',
    place: 'a sunny window, a bright café with people around',
    habit: 'catch morning sunlight; say one thing you like and one thing you mind out loud',
    people: 'bright, warm people who smile first',
  },
  토: {
    color: 'yellow, beige and earth tones',
    place: 'a tidy desk and home, hills or an earth path',
    habit: 'fixed meal times; five minutes of tidying each day',
    people: 'calm, steady people who hold space for you',
  },
  금: {
    color: 'white, grey and silver',
    place: 'a clear study, a clean café',
    habit: 'finish or let go of one thing a month; clear the desk before bed',
    people: 'clear-spoken people who respect the line',
  },
  수: {
    color: 'black, blue and navy',
    place: 'a quiet room, a night walk, a river or the sea',
    habit: 'drink water often; keep a fixed bedtime; ten quiet minutes before sleep',
    people: 'thoughtful, quiet listeners',
  },
};

/** How to use your strongest element well */
const ELEMENT_USE_TIPS = {
  목: 'Starting energy is your strongest suit. Lead when something new begins — but do not try to finish everything you start. Pick one and let it grow.',
  화: 'Expressing and warming is your strongest suit. You shine in front of people — just book your rest before the heat burns out.',
  토: 'Holding and steadying is your strongest suit. You win when you hold people and sort the board — make one small change on purpose so change does not freeze you.',
  금: 'Deciding and cutting is your strongest suit. You move things when you decide and finish — just keep the edge soft when you talk to people.',
  수: 'Reading the current is your strongest suit. You win where you think and adapt — set your own deadline before thinking delays the decision.',
};

/** Relationship style by your Day branch (inner seat) — plain English */
const DAY_SEAT_FREE = {
  자: 'Your inner seat carries winter water — deep feeling, and plenty of time alone is not optional. A relationship with room for each person’s own space lasts.',
  축: 'Your inner seat is frozen earth — slow but solid. You open to people who show care in actions, not words, and you dislike being rushed.',
  인: 'Your inner seat is a spring forest — you are drawn to people who move first. You like setting the direction and having the other person walk with you.',
  묘: 'Your inner seat is a spring meadow — soft and quick to read the room. You adjust to others’ moods first, so small hurts can pile up quietly.',
  진: 'Your inner seat is a riverbank — changeable and full of talent. You stay interested longer in someone who tries new things with you.',
  사: 'Your inner seat is a hearth fire — warm and direct. Once your heart is set you move forward; wishy-washy people frustrate you.',
  오: 'Your inner seat is the midday sun — bright and expressive. When you like someone it shows at once, though the temperature can drop fast too.',
  미: 'Your inner seat is a late-summer orchard — caring and attentive to detail. Say what you feel out loud before the caring feels taken for granted.',
  신: 'Your inner seat is an autumn wind — witty and decisive. You are drawn to people who talk things through and tidy the situation; stuck people wear you out.',
  유: 'Your inner seat is a polished mirror — precise and high-standard. You notice exactly how attentive someone is, and that decides your heart.',
  술: 'Your inner seat is a dry ridge — loyal and principled. You open to people who keep their word and drop anyone who changes it.',
  해: 'Your inner seat is a winter sea — generous and deep. You are soft on people who understand and shelter you, though big expectations can weigh on them.',
};

/** The loudest energy group — work, money, shadow and relationship lines (life-long tendencies; timing stays in the paid readings) */
const FREE_GROUP_WORK = {
  비겁: 'Work grows when you join forces rather than go alone. You are strongest launching something under your own name — staying low under someone else for too long feels tight.',
  인성: 'You are strong at learning and credentials. Study, exams and certificates open the road, and once you are placed it lasts.',
  식상: 'You are judged by what you put out. Words, writing, content or craft — what you show the world becomes your weapon.',
  재성: 'You come alive when you handle money and real-world results directly. You are good at judging by numbers and negotiating terms.',
  관성: 'Responsibility and holding a seat suit you. You earn trust inside systems, credentials and evaluations — hold on and your place rises.',
};

const FREE_GROUP_MONEY = {
  비겁: 'Money moves through people. Earning together grows bigger, but when the accounting blurs you end up paying more — write down amounts and roles up front.',
  인성: 'You are stronger at stopping leaks than chasing big income. Money spent on study, health and tools stays with you as an asset.',
  식상: 'Money arrives through what you make. Preparing without showing only lets it pass by — putting your work out is the earning.',
  재성: 'The door in is open — and the door out opens with it. Split spending and saving into separate buckets and the gain stays.',
  관성: 'Money moves through responsibility. Work grows and income follows, while spending follows work and people.',
};

const FREE_GROUP_SHADOW = {
  비겁: 'Money and friendship mixed together wounds you easily. Settle amounts and roles in words at the start.',
  인성: 'You can wait too long, preparing to begin. Let it out at 70% and see what happens.',
  식상: 'Words can run ahead and bump into elders or those close to you. Cut one sentence shorter.',
  재성: 'You can pour everything into work and money while your body and relationships slide back. Put rest on the calendar first.',
  관성: 'You tend to carry every duty and stand alone with “I can hold it”. Share the load and your seat grows larger.',
};

const FREE_GROUP_REL = {
  비겁: 'In relationships you are most at ease as equals, the way friends are. If someone tries to manage you from above, you pull back fast.',
  인성: 'Your heart opens to people who understand and shelter you — yet big expectations can start to weigh on them.',
  식상: 'You are soft on people who talk things through and build something with you. Someone who does things together lasts longer than pretty words.',
  재성: 'You are drawn to people with practical sense and real-life skills. Your measure is “would life feel steady with this person” more than romance.',
  관성: 'You are drawn to upright, responsible people and value courtesy and lines in relationships. Rudeness gets erased from your heart at once.',
};

/** Star names in plain English */
const SINSAL_PLAIN = {
  도화살: { label: 'Charm star', text: 'People are drawn to you without effort — making others comfortable is your natural magnet.' },
  역마살: { label: 'Travel star', text: 'Staying in one place too long feels tight. Travel, moving or a change of scene opens your luck.' },
  화개살: { label: 'Solitude star', text: 'You dig deep on your own — art, study or craft gives you power, and loud crowds drain you fast.' },
  천을귀인: { label: 'Guardian star', text: 'Someone shows up at the decisive moment to help. It is the quietest and biggest luck in your chart.' },
  홍염살: { label: 'Magnetism star', text: 'Your mood draws people in — use that pull for your own life, not someone else’s.' },
};

/** Where your decade-long cycles are heading — plain English */
const FREE_FLOW_DIR = {
  forward: 'Your cycles move forward — when an opening comes, the one who takes it first has the edge.',
  reverse: 'Your cycles turn back to look before they move — starting later than others still lasts longer. That is your strength.',
};

/** Ten-year cycle by energy group — plain English */
const FREE_DECADE = {
  비겁: {
    title: 'A decade of pushing with your own strength and sharing the stage',
    work: 'Competition gives you energy, and starting something in your own name suits this stretch.',
    money: 'Money moves through people — earning together grows bigger, so keep the split written down.',
  },
  인성: {
    title: 'A decade of learning, credentials and preparation',
    work: 'The best stretch for study, qualifications and getting ready to move — what you fill now pays out in a few years.',
    money: 'Less about big income, more about repair. Money spent on study, tools and health stays as an asset.',
  },
  식상: {
    title: 'A decade where what you make and show earns name and income',
    work: 'You are judged by output — the more you show your portfolio, voice and work, the bigger it grows.',
    money: 'Income arrives through what you create. Prepare and it passes you by; show your work and it follows.',
  },
  재성: {
    title: 'A decade where money and reality move directly',
    work: 'A good stretch for negotiating salary, contracts and terms — judge by numbers and you lose less.',
    money: 'The door in opens — and the door out opens with it. Managing the flow is the whole skill.',
  },
  관성: {
    title: 'A decade where responsibility and evaluation grow heavy',
    work: 'Doors of evaluation — exams, interviews, promotion — open. The one who holds on wins.',
    money: 'Money moves through responsibility. Work grows and so does income, while spending follows work and people.',
  },
};

/** Entering 2027 — the Fire Goat (Jeong-Mi) opening taste (month-by-month stays in the paid 2027 reading) */
const FREE_2027 = {
  비겁: 'a year of pushing with your own strength and gathering your people. Competition gives you energy.',
  인성: 'a year of learning and replenishing. What you study, qualify for and prepare now returns later as results.',
  식상: 'a year when what you make and say steps into the light. The more you show, the more your name attaches.',
  재성: 'a year when money and real-world matters move directly. Earning wakes up — and so do the leaks.',
  관성: 'a year when responsibility and evaluation grow heavier. Whoever holds steady rises.',
};

const FREE_2027_REL = {
  육합: 'And 2027 clicks into your own seat — relationships soften and it is a good year to grow closer to someone.',
  충: 'But 2027 clashes with your own seat, so your daily rhythm may shift sharply. Do not rush big decisions.',
  원진: 'But 2027 stirs an old sore spot in your seat — say what you feel as it happens instead of storing it.',
  반합: 'And 2027 half-meets your own seat — a new connection or opening slips in quietly.',
  '': '2027 does not clash with your own seat, so you can ride the current at your own pace.',
};

/** What to watch today — one line per day-ten-god */
const DAY_CAUTION = {
  비견: 'You may lose your own rhythm trying to match someone else’s pace. Keep your pace first.',
  겁재: 'The wallet opens easily today. Put big spending off for a day.',
  식신: 'Talk flows and food calls — just watch for overeating.',
  상관: 'Words sharpen easily today. Cut one sentence short before it leaves you.',
  편재: 'Money comes and goes today. Watch the impulse checkout.',
  정재: 'Small money leaks easily. Check one more receipt.',
  편관: 'Pressure and tension may rise. When anger flares, take one beat.',
  정관: 'Rules and duties feel heavy. Avoid over-committing today.',
  편인: 'Thoughts circle back on themselves. Give yourself quiet time to break the loop.',
  정인: 'Expectations may run high and disappoint. Count what you are grateful for first.',
};

/**
 * Free chart v5 — a richer free reading in plain English.
 *  · trait (2–3 paragraphs) + what to watch
 *  · personality / work & money / relationships
 *  · element to add practical tips (colour · place · habit · people)
 *  · current 10-year flow + cycle band + entering-2027 opening taste
 *  · today's one-liner + what to watch today
 * Deterministic for the same chart and date.
 */
export function freeGuide(saju, today = todayString()) {
  const dmKo = saju.dayMaster.ko;
  const dm = DAY_MASTER[dmKo];
  const seatKo = saju.pillars.day.branch.ko;
  const seat = BRANCH_SEAT[seatKo];
  const ilju = iljuInfo(saju.pillars.day.ko);
  const st = strengthEn(saju.strength.level);
  const seasonText = SEASON_TEXT[saju.seasonal.season] || '';
  const { most, least, missing } = ohangSummary(saju);
  const fill = (saju.strength && saju.strength.yongsin && saju.strength.yongsin[0]) || least;

  const counts = saju.tenGodCounts || {};
  const loudEntry = Object.entries(counts).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0];
  const loudGod = loudEntry && loudEntry[1] > 0 ? loudEntry[0] : null;
  const loudGroup = loudGod ? TEN_GOD_GROUP[loudGod] : null;
  const totals = {};
  for (const [god, n] of Object.entries(counts)) {
    const g = TEN_GOD_GROUP[god];
    if (!g) continue;
    totals[g] = (totals[g] || 0) + n;
  }
  const dominant =
    Object.entries(totals).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0]?.[0] || '비겁';

  const sinsalNames = [...new Set((saju.sinsal || []).map((x) => x.name))];
  const badges = sinsalNames.map((n) => SINSAL_PLAIN[n] && SINSAL_PLAIN[n].label).filter(Boolean);

  /* Trait — 3 paragraphs */
  const trait = [];
  trait.push(dm.summary);
  if (ilju) trait.push(`Your Day Pillar rests on ${seat.image}: ${seat.line} ${dm.talent}`);
  trait.push(`${seasonText} — and your inner force reads as ${st.label.toLowerCase()}. ${st.text}`);

  /* Personality — strength, loudest energy group, stars */
  const personality = [];
  personality.push(DAY_STRONG[dmKo] || dm.talent);
  if (loudGroup && GROUP_LOUD[loudGroup]) personality.push(GROUP_LOUD[loudGroup]);
  for (const n of sinsalNames.slice(0, 2)) {
    if (SINSAL_PLAIN[n]) personality.push(SINSAL_PLAIN[n].text);
  }

  /* Work & money */
  const workMoney = [
    dm.work,
    dm.money,
    `Looking at where your energy gathers — ${FREE_GROUP_WORK[dominant]}`,
    FREE_GROUP_MONEY[dominant],
  ];

  /* Relationships */
  const relationships = [dm.love, DAY_SEAT_FREE[seatKo], FREE_GROUP_REL[dominant]].filter(Boolean);

  /* Five elements practical tips */
  const fillEn = ELEMENT_EN[fill];
  const elements = {
    most,
    mostName: ELEMENT_EN[most].name,
    fill,
    fillName: fillEn.name,
    fillLabel: `${fillEn.emoji} ${fillEn.name} (${fillEn.meaning})`,
    missing: missing.includes(fill),
    useTip: ELEMENT_USE_TIPS[most] || '',
    excess: (saju.counts[most] || 0) >= 4 ? ELEMENT_EXCESS[most] : '',
    tip: ELEMENT_FILL_TIPS[fill] || ELEMENT_FILL_TIPS.토,
  };

  /* Current 10-year flow + band */
  const flow = flowPlain(saju, today);
  const d = currentDaeun(saju, today);
  const curActive = !!(d && !d.beforeStart);
  const list = (saju.daeun && saju.daeun.list) || [];
  const curRow = curActive ? list[d.index] || {} : {};
  const curGroup = curRow.group || (d && d.group);
  const flowParas = [];
  if (flow) {
    flowParas.push(flow.text);
    if (curActive && curGroup && FREE_DECADE[curGroup]) {
      flowParas.push(`${FREE_DECADE[curGroup].work} ${FREE_DECADE[curGroup].money}`);
    }
  }
  const dirKey = saju.daeun && saju.daeun.direction;
  if (dirKey && FREE_FLOW_DIR[dirKey]) flowParas.push(FREE_FLOW_DIR[dirKey]);
  const band = list.map((x) => ({
    ganji: ganjiRoman(x.ganji),
    age: `${x.startAge}–${x.endAge}`,
    god: tenGodEn(x.stemGod).name,
    current: curActive && d && x.index === d.index,
  }));

  /* Entering 2027 — Fire Goat (Jeong-Mi) */
  const anchor = sajuOfDate('2027-06-01');
  const yTenGod = tenGodOf(saju.dayMaster.stemIdx, anchor.pillars.year.stemIdx);
  const yGroup = TEN_GOD_GROUP[yTenGod];
  const yRel = branchRelation(seatKo, anchor.pillars.year.branch.ko) || '';
  const year2027 = {
    heading: 'Entering 2027 — the Fire Goat (Jeong-Mi)',
    paragraphs: [
      `2027 is the ${ganjiEn(anchor.pillars.year.ko)} year, the Fire Goat — ${FREE_2027[yGroup]}`,
      FREE_2027_REL[yRel] || FREE_2027_REL[''],
      'Which months to lean into and which to handle with care is mapped month by month in “2027: Year of the Fire Goat”.',
    ],
  };

  /* Today */
  const teaser = freeTeaser(saju, today);
  const todayInfo = {
    line: teaser.line,
    elementNote: teaser.elementNote,
    caution: DAY_CAUTION[teaser.tenGod] || '',
  };

  return {
    trait,
    traitCaution: dm.shadow,
    badges,
    voiceLine: voiceTeaser(saju, today).line,
    personality,
    workMoney,
    workCaution: FREE_GROUP_SHADOW[dominant],
    relationships,
    elements,
    flow: flow ? { ganji: ganjiRoman(flow.ganji), full: ganjiEn(flow.ganji), before: !!flow.before, title: flow.title, paragraphs: flowParas, band } : null,
    year2027,
    today: todayInfo,
  };
}
