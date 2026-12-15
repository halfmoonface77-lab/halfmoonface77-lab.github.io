/**
 * report.js — 500원 질문별 장문 리포트 생성기
 *
 * 외부 AI API 없이도 사주 데이터(일간·오행·월령·십성·신살·월운)를 조합해
 * 사람마다 다른 글이 나오도록 만들었다. 같은 사주·같은 질문이면 결과는 항상 같다(결정적).
 * 추후 LLM을 붙일 때는 buildReport()의 반환 구조를 그대로 두고 paragraph 생성만 교체하면 된다.
 */
import {
  STEMS,
  BRANCHES,
  ELEMENTS,
  ELEMENT_HANJA,
  TEN_GOD_GROUP,
  tenGodOf,
  elementRelation,
  elementThatGenerates,
  elementThatOvercomes,
  computeSaju,
  ganzhiAt,
  currentDaeun,
} from './saju-engine.js';

export const PRICE = 500;

export const QUESTIONS = [
  {
    id: 'love',
    emoji: '💘',
    title: '지금 썸/연인 속마음',
    sub: '그 사람, 지금 나를 몇 %로 보고 있을까',
    teaser: '연락 텀이 길어진 이유부터 이번 주에 던질 말까지',
  },
  {
    id: 'money',
    emoji: '💰',
    title: '이번 달 재물·돈 흐름',
    sub: '들어오는 돈, 새는 돈을 갈라서',
    teaser: '이번 달에 돈이 붙는 날과 새는 구간',
  },
  {
    id: 'career',
    emoji: '💼',
    title: '이직·시험·진로 타이밍',
    sub: '지금 움직여도 되는 달인지',
    teaser: '버틸 달과 던질 달을 나눠서',
  },
  {
    id: 'match',
    emoji: '🤝',
    title: '친구·연인 궁합 보기',
    sub: '두 사람 사이 온도와 오래 가는 법',
    teaser: '상대 정보를 넣거나 링크를 보내면 끝',
  },
];

export const QUESTION_BY_ID = Object.fromEntries(QUESTIONS.map((q) => [q.id, q]));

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

/* ───────────────────────── 콘텐츠 사전 ───────────────────────── */

const DAY_MASTER = {
  갑: {
    keyword: '곧은 큰 나무',
    core:
      '갑목은 곧게 자라는 큰 나무야. 한번 정한 방향은 잘 꺾이지 않고, 앞사람을 끌고 가는 힘이 있어. 대신 휘어지는 법을 배우기 전엔 사람과 부딪히는 일이 잦아.',
    love: '좋아하면 티가 확 나는 쪽이야. 밀당보다 직진이고, 상대가 흔들리면 오히려 더 확실하게 붙잡으려 해. 그래서 상대는 "이 사람은 안 흔들리네" 하고 안심하다가도, 내 속도에 끌려간다는 느낌을 받을 수 있어.',
    money: '크게 벌어 크게 쓰는 그릇이야. 잔돈 관리보다 판을 키우는 쪽에 강하고, 그만큼 중간에 새는 구멍이 생겨. 통장을 잘게 쪼개두면 새는 돈이 눈에 보여.',
    work: '혼자 결론 내고 밀고 나가는 추진력이 무기야. 조직에서도 결정을 미루지 않는 자리, 새로 뭘 시작하는 자리가 편해.',
    shadow: '고집이 아니라 "내가 맞다"는 확신이 문제가 될 때가 있어. 상대 말을 끝까지 듣는 연습이 곧 복이 돼.',
  },
  을: {
    keyword: '질긴 덩굴',
    core:
      '을목은 바람에 눕다가도 다시 일어나는 덩굴이야. 부드러워 보이지만 실은 가장 질긴 생존력이 있고, 어디에 붙으면 그 곳에서 끝까지 자라.',
    love: '상대 눈치를 빠르게 읽고 맞춰주는 쪽이야. 그래서 호감은 잘 사는데, 정작 내 속마음은 늦게 꺼내서 "너는 다 좋다고만 하잖아"라는 말을 듣기 쉬워.',
    money: '작게 여러 번 버는 감각이 좋아. 큰 한 방보다 꾸준한 흐름에 강하고, 사람 사이에서 돈이 도는 구조를 만들 때 진짜 실력이 나와.',
    work: '분위기를 읽고 판을 부드럽게 만드는 능력이 있어. 조율하는 자리, 사람을 연결하는 자리에서 오래 살아남아.',
    shadow: '싫은 소리를 삼키다가 어느 날 한 번에 터지는 패턴을 조심해. 작게 자주 말하는 게 을목에게 맞는 방식이야.',
  },
  병: {
    keyword: '한낮의 태양',
    core:
      '병화는 한낮의 태양이야. 숨기는 걸 못 하고, 기분이 얼굴에 다 쓰여 있어. 대신 그만큼 사람을 밝히는 힘이 있어서 어디 가든 시선이 따라와.',
    love: '애정 표현이 확실하고 시원한 쪽이야. 좋아하는데 못 숨겨서 상대가 먼저 알아채는 경우가 많아. 다만 식는 것도 빨라서, 상대는 그 온도차를 제일 무서워해.',
    money: '쓸 때 시원하고 벌 때도 크게 버는 스타일이야. 사람 좋아서 밥을 사고 술을 사는 지출이 통장에서 제일 크게 빠져나가.',
    work: '무대 위에서 강한 사람이야. 발표, 영업, 기획처럼 앞에 나서서 설득하는 일에서 성과가 터져.',
    shadow: '기분이 곧 성과가 되는 사람이라, 컨디션 관리가 곧 돈 관리야. 화가 올라올 때 한 박자 쉬는 습관을 들여.',
  },
  정: {
    keyword: '촛불',
    core:
      '정화는 촛불이야. 밝지만 좁고, 조용히 오래 타. 사람을 크게 끌어당기진 않아도 한번 마음을 준 사람에게는 끝까지 온기를 남겨.',
    love: '좋아하면 조용히 오래 보는 쪽이야. 겉으론 쿨해 보이는데 속은 이미 다 정해져 있어서, 상대가 "나 좋아해?" 물으면 오히려 어색해해.',
    money: '새는 돈을 잘 막는 편이야. 큰 욕심보다 안정적인 적립에 강하고, 대신 기회가 왔을 때 지나치게 오래 재다가 놓치는 게 약점.',
    work: '한 분야를 깊게 파는 힘이 있어. 디테일, 완성도, 감각이 필요한 일에서 대체 불가능해져.',
    shadow: '혼자 삭히는 시간이 길어지면 촛불이 스스로를 태워. 밖으로 꺼내 놓는 연습이 필요해.',
  },
  무: {
    keyword: '큰 산',
    core:
      '무토는 큰 산이야. 쉽게 흔들리지 않고, 사람을 받아주는 그릇이 커. 대신 그 자리를 지키려는 힘이 세서 변화가 늦게 와.',
    love: '표현은 서툰데 책임은 확실한 쪽이야. 말보다 행동으로 챙기고, 상대가 힘들 때 조용히 옆에 남아 있어. 그게 매력인데 본인은 그걸 잘 몰라.',
    money: '돈을 오래 모으는 그릇이야. 부동산, 적금, 땅처럼 시간이 편에 서는 자산과 잘 맞아. 대신 판단이 느려서 큰 기회를 한 번씩 놓쳐.',
    work: '중심을 잡고 버티는 힘이 있어. 팀이 흔들릴 때 자리를 지키는 사람이 바로 너야.',
    shadow: '버티는 것과 멈춰 있는 것은 달라. 1년에 한 번은 일부러 자리를 옮겨봐.',
  },
  기: {
    keyword: '기름진 밭',
    core:
      '기토는 기름진 밭이야. 사람을 키우고 길러내는 힘이 있어. 화려하진 않지만 네가 지나간 자리엔 뭔가 남아.',
    love: '챙기고 돌보는 방식으로 사랑해. 상대가 못 챙기는 것까지 미리 챙기는데, 그게 당연해지면 서운해지니까 말로 한 번씩 알려줘.',
    money: '실속을 잘 챙기는 편이야. 작은 돈도 의미 있게 쓰고, 가족·생활 기반의 지출에 강해.',
    work: '사람을 관리하고 판을 정리하는 자리에서 강해. 실무 디테일을 놓치지 않아서 팀의 접착제 역할을 해.',
    shadow: '남을 돌보다 내 몫을 맨 마지막에 두는 습관이 있어. 내 몫을 먼저 챙기는 게 이기적인 게 아니야.',
  },
  경: {
    keyword: '벼린 칼',
    core:
      '경금은 벼린 칼이야. 결단이 빠르고 선이 분명해. 좋다 싫다가 확실해서 사람들이 네 태도를 믿어.',
    love: '마음이 정해지면 확실하게 밀어붙여. 대신 상대가 우유부단하면 답답해서 먼저 정리해버리는 쪽이야.',
    money: '벌이의 결단이 빨라. 손해 볼 자리를 빨리 끊는 능력이 있어서 큰 손실은 잘 안 나.',
    work: '정리하고 끊어내는 힘이 있어. 구조조정, 개선, 단호한 판단이 필요한 자리에서 두각을 나타내.',
    shadow: '칼은 사람에게도 향해. 말이 날카로워질 때 상대는 평생 기억해. 한 템포 늦춰 말해.',
  },
  신: {
    keyword: '보석',
    core:
      '신금은 세공된 보석이야. 감각이 예민하고 완성도에 대한 기준이 높아. 스스로에게 제일 엄격한 사람.',
    love: '겉은 도도한데 속은 여린 쪽이야. 상대가 세심하게 봐주는지 아닌지를 아주 잘 알아채고, 그걸로 마음을 정해.',
    money: '지출의 질을 따지는 편이야. 싼 걸 여러 개보다 하나를 제대로 사는 스타일이고, 그 감각이 돈이 되는 자리도 있어.',
    work: '디테일과 미감이 강점이야. 브랜딩, 디자인, 콘텐츠처럼 "느낌"이 결과를 가르는 일에서 강해.',
    shadow: '완벽하지 않으면 시작을 못 하는 게 함정이야. 70%에서 일단 내놓는 연습이 성과를 만든다.',
  },
  임: {
    keyword: '큰 바다',
    core:
      '임수는 큰 바다야. 품이 넓고 흐름을 읽는 감각이 있어. 지금 어디로 흘러야 하는지를 본능적으로 알아.',
    love: '자유로워 보이지만 한 사람에게 깊게 빠지는 타입이야. 다만 구속을 싫어해서, 붙잡으려 하면 멀어져.',
    money: '돈의 흐름을 읽는 눈이 있어. 여러 갈래로 물길을 내는 것에 강하고, 한 곳에 다 걸지 않아.',
    work: '정보와 사람이 모이는 자리에서 강해. 기획, 유통, 콘텐츠처럼 흐름을 타는 일이 잘 맞아.',
    shadow: '넘치면 범람해. 감정도 돈도 "일단 다 받아두기"를 멈추면 훨씬 가벼워져.',
  },
  계: {
    keyword: '이슬비',
    core:
      '계수는 이슬비야. 조용히 스며들어 결국 다 적셔. 눈에 안 띄는데 결과는 남기는 타입이야.',
    love: '마음을 조금씩, 오래 쌓는 쪽이야. 상대는 네가 언제부터 좋아했는지도 모를 때가 많아.',
    money: '작은 돈을 모으는 데 재능이 있어. 대신 눈앞의 손실에 예민해서 판을 못 키우는 게 약점.',
    work: '관찰과 분석이 강해. 남들이 놓친 걸 먼저 알아채는 자리에서 빛나.',
    shadow: '생각이 많아서 결정이 늦어. 마감을 스스로 정해두면 계수의 힘이 살아나.',
  },
};

const ELEMENT_MISSING = {
  목: {
    label: '목(木)이 얕은 편',
    text: '목은 시작하고 뻗어나가는 기운이야. 이게 얕으면 계획은 많은데 첫 단추를 못 끼우는 일이 생겨. 새 일은 크게 벌리지 말고 3일 안에 작게라도 시작해봐. 아침 산책, 초록색 소품, 식물 하나가 실제로 도움이 돼.',
  },
  화: {
    label: '화(火)가 얕은 편',
    text: '화는 드러내고 데우는 기운이야. 이게 얕으면 속마음은 뜨거운데 표현이 안 나와서 손해를 봐. 좋아하는 것도, 서운한 것도 한 번씩 말로 꺼내. 사람 많은 자리, 햇빛, 붉은 계열 소품이 기운을 올려줘.',
  },
  토: {
    label: '토(土)가 얕은 편',
    text: '토는 중심을 잡고 담아내는 기운이야. 이게 얕으면 벌여놓은 일이 중간에 흩어져. 마무리하는 습관 하나만 붙여도 인생이 달라져. 정리된 책상, 규칙적인 식사, 노란 계열이 도움이 돼.',
  },
  금: {
    label: '금(金)이 얕은 편',
    text: '금은 끊고 정리하는 기운이야. 이게 얕으면 못 끊는 관계, 못 버리는 물건, 못 그만두는 일에 발목이 잡혀. 한 달에 한 번은 "이거 그만둘까"를 진짜로 실행해봐. 흰색, 정리, 짧은 결단이 약이야.',
  },
  수: {
    label: '수(水)가 얕은 편',
    text: '수는 흘려보내고 스며드는 기운이야. 이게 얕으면 쉬는 법을 몰라서 몸이 먼저 신호를 보내. 잘 자는 게 최고의 개운법이야. 물 많이 마시기, 밤 산책, 검정·파랑 소품이 기운을 채워줘.',
  },
};

const ELEMENT_EXCESS = {
  목: '목이 넘치는 편이라 추진력이 앞서. 시작은 빠른데 마무리가 밀리는 패턴이 보여. 벌인 일의 절반을 접는 연습이 성과를 만든다.',
  화: '화가 넘치는 편이라 감정의 온도가 높아. 사람을 끌어당기는 힘은 최고인데, 지치면 급격히 식어. 회복 시간을 일정에 미리 넣어둬.',
  토: '토가 넘치는 편이라 안정 쪽으로 마음이 쏠려. 나쁘진 않은데 기회 앞에서 "조금 더 지켜볼까" 하다가 놓칠 수 있어. 작은 변화를 정기적으로.',
  금: '금이 넘치는 편이라 기준이 높고 결단이 빨라. 대신 사람에게도 칼같이 굴어서 관계가 서늘해질 수 있어. 말끝을 한 번만 부드럽게.',
  수: '수가 넘치는 편이라 생각과 감정이 많아. 흐름을 읽는 능력은 뛰어나지만 결정이 늦어. 마감을 스스로 정하면 최고의 능력이 된다.',
};

const STRENGTH_TEXT = {
  태강: '힘이 아주 센 사주야. 밀어붙이는 힘은 최상인데, 그 힘이 사람을 눌러. 스스로를 덜어내는 쪽(일, 취미, 운동, 베풂)으로 에너지를 빼줘야 균형이 잡혀.',
  신강: '기운이 단단한 편이야. 내 판단을 믿고 가도 되는 사주인데, 대신 "내가 버티면 된다"는 생각으로 혼자 다 짊어지기 쉬워. 나눠 맡기는 게 운을 키우는 법이야.',
  중화: '기운이 균형에 가까워. 크게 튀는 데는 약하지만 어디서든 굴러가는 힘이 있어. 무리만 안 하면 오래 가는 사주야.',
  신약: '기운이 여린 편이야. 혼자 밀어붙이기보다 사람과 환경의 도움을 받을 때 결과가 커져. 내 편을 만드는 게 이 사주의 최대 무기야.',
  태약: '기운이 많이 여린 사주야. 무리한 확장은 금물이고, 한 우물을 얕게 여러 개 파는 것보다 하나를 깊게 파야 해. 잠과 식사가 곧 재물이야.',
};

const SEASON_TEXT = {
  봄: '봄에 태어나 목 기운이 살아 있는 사주야. 새로 시작하는 일에 강하고, 사람을 키우는 데 재능이 있어. 대신 벌여놓고 못 끝내는 게 흠이야.',
  여름: '여름에 태어나 화 기운이 뜨거운 사주야. 드러내고 설득하는 힘이 좋고, 사람들 앞에서 강해. 대신 감정 소모가 크니까 회복을 일정에 넣어야 해.',
  가을: '가을에 태어나 금 기운이 맑은 사주야. 판단이 서고 정리가 빠르며, 기준이 분명해. 대신 관계에서 너무 칼같이 굴면 손해야.',
  겨울: '겨울에 태어나 수 기운이 깊은 사주야. 통찰과 흐름 읽기가 좋고, 조용히 오래 쌓는 힘이 있어. 대신 결정이 늦고 속을 잘 안 보여.',
  환절기: '환절기에 태어나 토 기운이 중심을 잡는 사주야. 사람을 담아내고 판을 정리하는 힘이 있어. 대신 변화 앞에서 몸이 먼저 굳어.',
};

const TEN_GOD_LOUD = {
  비견: '내 힘으로 밀고 나가는 기운이 가장 크게 자리해. 남 따라가기보다 내 방식이 편하고, 그게 강점이야. 다만 고집으로 읽히지 않게 한 번씩 물어봐.',
  겁재: '경쟁과 승부의 기운이 세게 들어와. 사람 많은 판에서 오히려 힘이 나고, 같이 벌 때 크게 벌어. 대신 돈이 사람을 통해 새는 구멍을 조심해.',
  식신: '표현하고 만들어내는 기운이 커. 먹고 노는 것, 만드는 것에 재능이 있고 그게 돈이 되는 길이야.',
  상관: '재능이 밖으로 튀는 기운이야. 말과 아이디어가 강점인데, 위사람과 부딪히기 쉬워. 그 에너지를 콘텐츠로 쓰면 최고야.',
  편재: '크게 벌고 크게 굴리는 기운이 있어. 여러 갈래로 돈이 도는 구조에 강하고, 한 우물에 묶이는 걸 싫어해.',
  정재: '차곡차곡 쌓는 기운이 있어. 성실함이 곧 돈이고, 큰 모험보다 확실한 이익에 강해.',
  편관: '압박과 승부의 기운이 세. 힘든 일을 견디는 능력이 있고, 조직에서 인정받는 자리가 빨리 와.',
  정관: '반듯하게 서는 기운이 있어. 신뢰를 쌓는 데 강하고, 조직·자격·시험 같은 제도권에서 잘 풀려.',
  편인: '직관과 몰입의 기운이 커. 혼자 파고드는 시간이 많고, 남이 안 보는 걸 본다. 대신 생각이 몸을 앞질러.',
  정인: '배움과 보호의 기운이 있어. 공부·자격·윗사람 복이 있고, 어려울 때 도와주는 사람이 나타나.',
};

const SINSAL_TEXT = {
  도화살: '도화가 있어서 사람을 끄는 힘이 자연스러워. 굳이 애쓰지 않아도 눈에 띄고, 그게 연애에서도 그대로 작동해.',
  역마살: '역마가 있어서 한자리에 오래 머무는 게 오히려 답답해. 이동·여행·이사가 운을 열어주는 사주야.',
  화개살: '화개가 있어서 혼자만의 세계가 깊어. 예술·종교·공부 쪽에서 힘이 나고, 사람 많은 자리에서는 빨리 지쳐.',
  천을귀인: '천을귀인이 있어서 결정적인 순간에 도와주는 사람이 나타나. 이게 이 사주에서 제일 큰 복이야.',
};

const SPOUSE_PALACE_TEXT = {
  비겁: '배우자궁(일지)에 비겁이 앉아 있어. 친구처럼 편한 사람에게 끌리고, 동등하지 않은 관계는 답답해해. 상대가 나를 "관리"하려 들면 확 물러서.',
  식상: '배우자궁(일지)에 식상이 앉아 있어. 말이 통하고 같이 뭘 만들어가는 사람에게 약해. 예쁜 말보다 같이 뭔가 해보는 사람이 오래 남아.',
  재성: '배우자궁(일지)에 재성이 앉아 있어. 생활력과 현실 감각이 있는 사람에게 끌려. 낭만보다 "이 사람과 살면 안정되겠다"는 감각이 기준이야.',
  관성: '배우자궁(일지)에 관성이 앉아 있어. 반듯하고 책임감 있는 사람에게 끌리고, 관계에서도 예의와 선을 중요하게 여겨. 무례한 사람은 마음에서 바로 지워.',
  인성: '배우자궁(일지)에 인성이 앉아 있어. 나를 이해해주고 감싸주는 사람에게 약해. 대신 그 기대가 크면 상대가 부담을 느껴.',
};

/* ───────────────────────── 일주(60갑자) 풀이 ───────────────────────── */

/** 60갑자 일주별 성격 — [한 줄 표제, 본문] */
const ILJU = {
  갑자: ['물 위에 선 큰 나무', '머리가 잘 돌아가고 남보다 한 발 앞서 계산이 서는 사주야. 다만 그 계산을 밖으로 안 꺼내서 "속을 모르겠다"는 말을 자주 들어.'],
  갑인: ['숲의 큰 나무', '자존심과 추진력이 사주 안에서 제일 세게 서 있어. 앞장서는 자리가 편하고, 남이 깔아둔 길보다 내가 뚫는 길에서 성과가 나와.'],
  갑진: ['물 머금은 봄 땅의 나무', '재주가 많고 포부가 커서 한 가지로 만족하지 못해. 벌여놓은 일을 접는 결단만 붙이면 크게 가는 사주야.'],
  갑오: ['한낮에 타오르는 나무', '열정이 앞서고 표현이 시원해서 사람을 끌어당겨. 대신 감정의 온도차가 커서 가까운 사람이 그 그늘을 제일 많이 맞아.'],
  갑신: ['칼을 만난 큰 나무', '결단이 빠르고 개혁적인 사주야. 낡은 걸 베어내는 힘이 있는 대신, 사람에게도 칼같이 굴면 관계가 서늘해져.'],
  갑술: ['마른 언덕의 나무', '의리와 책임감으로 버티는 사주야. 혼자 짊어지는 시간이 길어지면 몸이 먼저 신호를 보내니, 나눠 맡기는 연습이 필요해.'],

  을축: ['겨울 땅에 뿌리내린 덩굴', '겉은 조용한데 속은 질기고 계산이 빨라. 남이 포기한 자리에서 오래 버텨 결국 자리를 잡는 타입이야.'],
  을묘: ['봄 풀밭의 덩굴', '부드럽고 눈치가 빨라 어디서든 튀지 않고 자리를 잡아. 대신 결정을 자꾸 미뤄서 기회를 남에게 넘겨주는 게 약점이야.'],
  을사: ['불을 감은 덩굴', '재능이 화려하게 터지는 사주야. 표현과 재주가 좋아 콘텐츠·영업 쪽에서 빛나는데, 속마음을 늦게 꺼내 오해를 사기 쉬워.'],
  을미: ['여름 밭의 덩굴', '정이 많고 실속을 챙기는 사주야. 사람을 챙기다 내 몫을 마지막에 두니, 몫을 말로 정해두면 훨씬 편해져.'],
  을유: ['가을 정원의 덩굴', '감각이 예민하고 기준이 높아. 완성도는 최고인데 그 기준 때문에 시작을 미루는 습관을 조심해야 해.'],
  을해: ['큰물을 만난 덩굴', '생각이 깊고 사람을 넓게 품는 사주야. 다만 남의 일까지 다 떠안아서 정작 내 물길을 놓치는 일이 생겨.'],

  병자: ['밤 물 위의 태양', '겉은 밝은데 속은 생각이 많아 밤에 혼자 정리하는 시간이 필요해. 그 시간을 인정해 주면 훨씬 안정되는 사주야.'],
  병인: ['아침 해가 오르는 숲', '기세와 추진력이 사주 안에서 가장 밝게 서 있어. 무대 위에서 강하고, 남이 못 하는 말을 먼저 꺼내는 용기가 있어.'],
  병진: ['봄 땅을 데우는 해', '포부가 크고 사람을 끌어 쓰는 힘이 있어. 다만 기획만 하고 마무리를 남에게 넘기는 패턴을 스스로 잡아야 해.'],
  병오: ['한낮의 태양', '열정과 표현이 넘쳐 사람을 압도해. 힘은 최상인데 스스로 지치면 급격히 식으니, 회복 시간을 일정에 먼저 넣어둬.'],
  병신: ['가을 하늘의 해', '머리 회전이 빠르고 말이 시원해 설득에 강해. 대신 날카로운 한마디가 사람에게 오래 남으니 한 템포만 늦춰 말해.'],
  병술: ['언덕 위의 해', '책임감과 명분을 중요하게 여기는 사주야. 조직에서 신뢰를 얻지만, 체면 때문에 손해를 감수하는 일이 생겨.'],

  정축: ['겨울 화롯불', '조용히 오래 타는 사주야. 사람을 크게 끌지 않아도 한 번 마음을 준 사람에게는 끝까지 온기를 남겨.'],
  정묘: ['봄밤의 촛불', '감수성이 예민하고 섬세한 사주야. 분위기를 읽는 힘이 좋아 사람을 편하게 하는데, 혼자 삭히는 시간이 길면 스스로를 태워.'],
  정사: ['초여름의 횃불', '재주와 열정이 함께 서 있어 손재주·콘텐츠 쪽에서 빛나. 다만 시작이 빠른 만큼 마무리에서 힘이 빠지니 마감을 사람과 약속해.'],
  정미: ['여름 저녁의 촛불', '정이 깊고 실속을 챙기는 사주야. 챙기고 돌보는 방식으로 사랑하는데, 그게 당연해지면 서운해지니 말로 알려줘.'],
  정유: ['유리잔 속의 촛불', '감각이 예민하고 완성도에 대한 기준이 높아. 그 기준이 사람에게까지 향하면 관계가 피곤해지니 나에게만 엄격해지면 좋겠어.'],
  정해: ['물 위에 뜬 등불', '직관이 좋고 생각이 깊은 사주야. 남이 못 보는 걸 먼저 보는데, 결정을 미루는 사이 판이 바뀌는 게 약점이야.'],

  무자: ['물을 품은 산', '품이 넓고 중심이 단단한 사주야. 사람을 받아주는 힘이 커서 어디서든 중심을 잡는데, 속마음을 잘 안 꺼내 답답하다는 말을 들어.'],
  무인: ['숲을 이고 있는 산', '기세가 크고 판을 키우는 사주야. 새로운 일을 벌이는 자리에서 강한데, 변화가 늦어 기회를 한 번씩 놓쳐.'],
  무진: ['봄비 머금은 산', '재주와 포부가 함께 커서 여러 판을 동시에 굴려. 다만 벌인 만큼 마무리가 밀리니, 한 해에 하나만 확실히 끝내는 규칙이 약이야.'],
  무오: ['볕 잘 드는 산', '기운이 뜨겁고 사람을 끌어당기는 사주야. 앞에 서는 자리가 편하고, 뒤에서 기다리는 일은 답답해해.'],
  무신: ['바위산의 결단', '결단이 빠르고 원칙이 분명해. 힘든 자리를 견디는 힘이 있어 조직에서 인정이 빨리 오는데, 융통성이 부족하다는 말을 들어.'],
  무술: ['가을 산', '의리와 책임으로 사람을 지키는 사주야. 버티는 힘은 최고지만 그 자리에 오래 묶여 새로 시작할 때를 놓치기 쉬워.'],

  기축: ['겨울 밭의 흙', '느리지만 단단하게 쌓는 사주야. 화려하진 않아도 지나간 자리에 뭔가 남아서, 시간이 지날수록 사람이 모여.'],
  기묘: ['봄 밭의 흙', '부드럽고 챙기는 힘이 좋아 사람을 키우는 자리에서 강해. 남의 일을 먼저 챙기다 내 몫이 비는 게 흠이야.'],
  기사: ['볕 데운 밭', '재주가 많고 실무 감각이 좋아. 사람 사이를 정리하는 능력이 뛰어나지만, 정작 내 감정은 뒤로 미뤄두는 편이야.'],
  기미: ['여름 밭의 흙', '정이 많고 생활력이 강한 사주야. 가족·생활 기반에 강하고 돈을 실속 있게 쓰는데, 그만큼 남에게 기대도 커.'],
  기유: ['가을 밭의 흙', '감각이 정갈하고 기준이 높아. 디테일과 마감에서 강점이 나오는데, 스스로에게 너무 엄격해 쉬는 법을 잊어.'],
  기해: ['물을 머금은 흙', '생각이 깊고 사람을 넓게 품어. 다만 남의 감정까지 다 받아 담아서 정작 내 물길을 놓치는 일이 생겨.'],

  경자: ['물 위에 세운 칼', '판단이 빠르고 말이 시원한 사주야. 흐름을 읽는 감각이 좋아 결정적인 순간에 정확히 베는데, 차갑다는 말을 들어.'],
  경인: ['숲을 베는 칼', '결단과 추진력이 최강인 사주야. 낡은 걸 정리하고 새로 세우는 자리에서 두각을 나타내는데, 사람에게도 칼같이 굴면 관계가 남지 않아.'],
  경진: ['봄 흙을 가르는 칼', '머리가 빠르고 재주가 많아 여러 일을 동시에 처리해. 다만 시작이 많아 마무리가 흩어지니, 손에서 놓는 규칙이 필요해.'],
  경오: ['불에 벼린 칼', '기세가 세고 승부욕이 강한 사주야. 힘든 일을 견디는 힘이 있어 조직에서 빨리 인정받는데, 감정이 앞서면 칼이 사람에게 향해.'],
  경신: ['두 자루의 칼', '결단이 두 배로 빠르고 원칙이 분명해. 정리·개선·구조조정 자리에서 강한데, 유연함이 없으면 사람이 떠나.'],
  경술: ['가을 언덕의 칼', '의리와 명분을 중시하는 사주야. 책임지는 자리에 서면 강하지만, 체면 때문에 손해를 감수하는 일이 생겨.'],

  신축: ['겨울 보석', '겉은 조용한데 속은 단단하고 기준이 높아. 티를 내지 않으면서 완성도를 올리는 타입이라, 시간이 지나면 결과로 증명돼.'],
  신묘: ['봄 정원의 보석', '감각이 예민하고 미감이 좋아. 분위기와 디테일을 읽는 힘이 재능인데, 그 예민함이 사람에게까지 향하면 스스로 지쳐.'],
  신사: ['불에 다듬은 보석', '재능이 밖으로 드러나는 사주야. 표현과 감각이 좋아 콘텐츠·브랜딩에서 빛나는데, 완벽하지 않으면 시작을 못 하는 게 함정이야.'],
  신미: ['여름 흙 속의 보석', '정이 많고 감각이 좋아 사람을 편하게 해. 챙기는 방식으로 사랑하는데, 서운함을 쌓아두면 한 번에 터져.'],
  신유: ['두 번 세공한 보석', '기준이 아주 높고 지출의 질을 따져. 하나를 제대로 사는 감각이 돈이 되는 자리도 있는데, 사람에게도 그 기준을 들이대면 피곤해져.'],
  신해: ['물속의 보석', '직관과 감각이 깊어 남이 못 보는 걸 먼저 봐. 다만 생각이 많아 결정이 늦고, 그 사이 판이 바뀌는 게 약점이야.'],

  임자: ['두 겹의 큰물', '품이 넓고 흐름을 읽는 감각이 최강인 사주야. 여러 갈래로 물길을 내는 데 강하고, 한 곳에 다 걸지 않아.'],
  임인: ['숲으로 흐르는 큰물', '기세가 크고 사람을 끌어 쓰는 힘이 있어. 새로 벌이는 자리에서 강한데, 시작만 하고 흐름을 놓치면 물이 넘쳐.'],
  임진: ['봄 못에 고인 큰물', '포부가 크고 재주가 많아 여러 판을 굴려. 다만 담아두는 힘이 세서 결정을 미루면 기회가 그대로 지나가.'],
  임오: ['볕에 뜬 큰물', '표현이 시원하고 사람을 끌어당기는 사주야. 무대 위에서 강하고, 감정이 앞서면 물이 범람하듯 관계를 쓸어버려.'],
  임신: ['바위를 도는 큰물', '머리 회전이 빠르고 판을 읽는 눈이 있어. 정보와 사람이 모이는 자리에서 강한데, 계산이 앞서면 신뢰를 잃어.'],
  임술: ['언덕을 감싼 큰물', '품이 넓고 책임을 지는 자리가 편해. 사람을 품는 힘이 큰 대신, 다 받아두다 보면 감정도 돈도 넘쳐.'],

  계축: ['겨울 땅에 스민 이슬비', '조용히 스며들어 결국 다 적시는 사주야. 눈에 안 띄는데 결과는 남기는 타입이라, 시간이 지나면 사람이 알아봐.'],
  계묘: ['봄 풀을 적시는 이슬비', '부드럽고 섬세해서 사람을 편하게 해. 관찰과 배려가 강점인데, 정작 내 속마음은 늦게 꺼내 오해를 사기 쉬워.'],
  계사: ['볕에 마르는 이슬비', '재능이 드러나는 사주야. 표현과 감각이 좋아 콘텐츠에서 빛나는데, 감정 소모가 커서 회복 시간을 꼭 확보해야 해.'],
  계미: ['여름 밭에 스민 이슬비', '정이 많고 실속을 챙기는 사주야. 사람을 챙기고 살림을 정리하는 힘이 좋은데, 내 몫을 말로 정해두지 않으면 서운해져.'],
  계유: ['보석 위의 이슬비', '감각이 예민하고 기준이 높아. 완성도에서 강점이 나오는데, 스스로에게 너무 엄격해 시작을 미루는 습관을 조심해.'],
  계해: ['큰물에 스민 이슬비', '생각이 깊고 직관이 좋아 남이 못 보는 걸 먼저 봐. 다만 생각이 결정을 앞질러 마감을 스스로 정해두어야 힘이 살아.'],
};

/** 일지(배우자궁) 12지지 — 생활 리듬과 끌리는 사람 */
const DAY_BRANCH_SPOUSE = {
  자: '배우자궁이 子(물)라 감정이 깊고 혼자만의 시간이 꼭 필요해. 같이 있어도 각자의 방이 있는 관계가 오래 가.',
  축: '배우자궁이 丑(흙)이라 느리지만 단단해. 말보다 행동으로 챙기는 사람에게 마음이 열리고, 급하게 재촉하는 사람은 싫어.',
  인: '배우자궁이 寅(목)이라 먼저 움직이는 사람에게 끌려. 내가 방향을 정하고 상대가 따라오는 그림이 편한데, 상대에게도 자기 길이 있으면 부딪혀.',
  묘: '배우자궁이 卯(목)라 부드럽고 눈치가 빨라. 상대 기분을 먼저 읽고 맞춰주는데, 그게 쌓이면 "너는 늘 좋다고만 하잖아"가 돼.',
  진: '배우자궁이 辰(흙)이라 변화가 많고 재주가 좋아. 심심한 사람보다 새로운 걸 같이 해보는 사람에게 오래 끌려.',
  사: '배우자궁이 巳(화)라 열정이 앞서고 직진해. 마음이 정해지면 확실하게 밀어붙이는데, 상대가 우유부단하면 답답해서 먼저 정리해버려.',
  오: '배우자궁이 午(화)라 화려하고 표현이 확실해. 좋아하면 티가 확 나서 상대가 먼저 알아채는 경우가 많은데, 식는 것도 빨라.',
  미: '배우자궁이 未(흙)라 정이 많고 챙김이 세세해. 상대가 못 챙기는 것까지 미리 챙기는데, 그게 당연해지면 서운해지니 말로 알려줘.',
  신: '배우자궁이 申(금)이라 재치와 결단이 있어. 말이 통하고 상황을 정리해주는 사람에게 끌리고, 답답한 사람은 오래 못 견뎌.',
  유: '배우자궁이 酉(금)라 정갈하고 기준이 높아. 세심하게 봐주는지 아닌지를 아주 잘 알아채고, 그걸로 마음을 정해.',
  술: '배우자궁이 戌(흙)이라 의리와 책임을 중요하게 여겨. 약속을 지키는 사람에게 마음이 열리고, 말 바꾸는 사람은 바로 지워.',
  해: '배우자궁이 亥(수)라 넉넉하고 배려가 깊어. 나를 이해해주고 감싸주는 사람에게 약한데, 그 기대가 크면 상대가 부담을 느껴.',
};

/** 성별 × 배우자성(남=재성, 여=관성) 구성별 연애·결혼 풀이 */
function spouseStarText(saju) {
  const jeong = saju.tenGodCounts['정재'] || 0;
  const pyeon = saju.tenGodCounts['편재'] || 0;
  const jeongGwan = saju.tenGodCounts['정관'] || 0;
  const pyeonGwan = saju.tenGodCounts['편관'] || 0;
  const male = saju.gender !== '여';
  const name = male ? '재성(財星)' : '관성(官星)';
  const a = male ? jeong : jeongGwan;
  const b = male ? pyeon : pyeonGwan;
  const total = a + b;
  const head = `${male ? '남자' : '여자'} 사주에서 배우자를 보는 자리는 ${name}이야. `;

  if (male) {
    if (total === 0) return `${head}네 사주엔 재성이 하나도 없어. 이건 인연이 없다는 뜻이 아니라, 배우자가 "내 실력과 이름"을 타고 들어오는 구조라는 뜻이야. 그래서 연애에서 말보다 행동이 먼저고, 관계가 일이나 공부를 통해 열리는 편이야.`;
    if (a > 0 && b > 0) return `${head}정재 ${a}개·편재 ${b}개로 균형이 잡혀 있어. 안정과 설렘을 다 아는 조합이라, 결혼한 뒤에도 관계가 쉽게 무너지지 않아. 대신 두 마음이 동시에 움직이면 어느 쪽이 진짜인지 스스로 헷갈리니, 결정할 때 한 번 더 물어봐.`;
    if (a >= 2) return `${head}정재가 ${a}개로 안정 쪽이 세. 화려한 사람보다 생활이 잡힌 사람에게 마음이 가고, 결혼하면 가정 쪽에 돈과 시간을 쓰는 편이야. 그게 네 복인데, 상대는 그걸 "당연한 것"으로 배우니 한 번씩 표현해줘.`;
    return `${head}편재가 ${b}개로 바깥쪽 재성이 세. 사람을 끄는 힘이 좋아 인연이 자주 생기는데, 그만큼 관계를 정리하는 데 시간이 걸려. 한 사람에게 정하면 크게 베푸는 타입이야.`;
  }
  if (total === 0) return `${head}네 사주엔 관성이 하나도 없어. 이건 인연이 없다는 뜻이 아니라, 결혼이 "정해진 순서"보다 내가 고를 때 열린다는 뜻이야. 그래서 결혼이 늦거나, 동료처럼 동등한 관계에서 오래 가. 대신 상대가 나를 규정하려 들면 확 물러서니, 그 선을 미리 말해두는 게 좋아.`;
  if (jeongGwan > 0 && pyeonGwan > 0) return `${head}정관 ${jeongGwan}개·편관 ${pyeonGwan}개로 균형이 잡혀 있어. 안정과 자극을 다 얻는 조합이라 사람 고르는 눈이 정확한 편이야. 다만 두 기운이 부딪히면 마음이 자주 흔들리니, 기준을 하나로 정해두면 편해져.`;
  if (jeongGwan >= 2) return `${head}정관이 ${jeongGwan}개로 반듯한 쪽이 세. 책임감 있고 예의 있는 사람에게 마음이 가고, 무례한 사람은 마음에서 바로 지워. 관계에서도 이름과 약속을 중요하게 여겨.`;
  return `${head}편관이 ${pyeonGwan}개로 강한 쪽이 세. 밀어붙이는 사람에게 끌리지만 긴장이 길게 가면 지쳐. 주도권을 어디까지 줄지 정해두는 게 이 관계의 핵심이야.`;
}

/** 대운 10년 흐름 — 십성군별 */
const DAEUN_TEXT = {
  비겁: {
    title: '내 힘이 커지는 10년',
    money: '돈이 사람을 통해 오가. 같이 벌면 크게 벌지만, 셈이 흐려지면 내가 더 내는 쪽이 돼.',
    career: '경쟁이 붙는 자리에서 오히려 힘이 나. 내 이름으로 뭔가를 시작하기에 좋은 구간이야.',
    love: '내 주장이 세지는 시기라, 관계에서는 한 번씩 물어보는 습관이 필요해.',
  },
  식상: {
    title: '재능이 밖으로 나가는 10년',
    money: '내가 만든 것·말·콘텐츠로 돈이 들어와. 준비만 하면 그냥 지나가는 구간이야.',
    career: '결과물로 평가받는 구간. 포트폴리오·발표·콘텐츠를 꺼내놓을수록 커져.',
    love: '표현이 잘 되는 시기라 고백·관계 진전에 유리해. 다만 말이 앞서 상처를 남기지 않게.',
  },
  재성: {
    title: '돈이 실제로 움직이는 10년',
    money: '들어오는 문이 열리는 구간이야. 대신 나가는 문도 같이 열리니 관리가 곧 실력이 돼.',
    career: '연봉·계약·조건을 협상하기 좋은 시기. 숫자로 판단하면 손해가 적어.',
    love: '현실적인 조건이 관계의 기준이 돼. 이 시기엔 인연이 생활 가까이에서 들어와.',
  },
  관성: {
    title: '책임과 평가가 무거워지는 10년',
    money: '돈이 책임을 통해서 움직여. 일이 늘고 그만큼 들어오지만, 지출도 업무·관계 쪽에서 강제로 나가.',
    career: '시험·면접·승진처럼 평가받는 문이 열려. 버티는 사람이 결국 이기는 구간이야.',
    love: '관계에 이름과 약속이 붙는 시기. 서두르기보다 순서를 지키면 오래 가.',
  },
  인성: {
    title: '채우고 정비하는 10년',
    money: '큰 수입보다 정비의 시기. 공부·장비·건강에 쓴 돈이 자산으로 남아.',
    career: '자격·공부·이직 준비에 가장 좋은 구간. 지금 채운 게 3년 뒤 결과로 나와.',
    love: '관계를 서두르기보다 알아가는 시기. 도와주는 사람을 통해 인연이 열려.',
  },
};

/** 대운 방향성 한 줄 */
const DAEUN_DIRECTION = {
  순행: '대운이 순행이라 흐름이 앞으로 나아가는 구조야. 기회가 오면 먼저 잡는 쪽이 유리해.',
  역행: '대운이 역행이라 한 번 돌아보고 움직이는 구조야. 남보다 늦게 시작해도 오래 가는 게 이 사주의 힘이야.',
};

/** 대운·세운 지지와 내 일지 사이의 관계 */
const JI_REL = [
  { name: '육합', pairs: ['자축', '인해', '묘술', '진유', '사신', '오미'], good: true },
  { name: '충', pairs: ['자오', '축미', '인신', '묘유', '진술', '사해'], good: false },
  { name: '원진', pairs: ['자미', '축오', '인유', '묘신', '진해', '사술'], good: false },
];

/** 일지와 특정 지지의 관계 이름 */
export function branchRelation(aKo, bKo) {
  if (!aKo || !bKo) return null;
  if (aKo === bKo) return '같은 글자';
  for (const r of JI_REL) {
    if (r.pairs.some((p) => (p[0] === aKo && p[1] === bKo) || (p[0] === bKo && p[1] === aKo))) {
      return r.name;
    }
  }
  return null;
}

/** 사주 안 네 지지 사이의 합·충·원진 */
export function innerRelations(saju) {
  const pos = [['년지', saju.pillars.year.branchIdx], ['월지', saju.pillars.month.branchIdx], ['일지', saju.pillars.day.branchIdx]];
  if (saju.pillars.hour) pos.push(['시지', saju.pillars.hour.branchIdx]);
  const out = [];
  for (let i = 0; i < pos.length; i++) {
    for (let j = i + 1; j < pos.length; j++) {
      const a = BRANCHES[pos[i][1]].ko;
      const b = BRANCHES[pos[j][1]].ko;
      const rel = branchRelation(a, b);
      if (rel && rel !== '같은 글자') out.push({ rel, a: pos[i][0], b: pos[j][0], aKo: a, bKo: b });
    }
  }
  return out;
}

/** 일간과 특정 천간의 십성 (년운·월운 공통) */
function tenGodGroupOf(saju, stemIdx) {
  const god = tenGodOf(saju.dayMaster.stemIdx, stemIdx);
  return { god, group: TEN_GOD_GROUP[god] };
}


/** 일지(배우자궁)의 십성 */
function spousePalace(saju) {
  const bIdx = saju.pillars.day.branchIdx;
  const mainKo = BRANCHES[bIdx].hidden[0];
  const stemIdx = STEMS.findIndex((s) => s.ko === mainKo);
  const god = tenGodOf(saju.dayMaster.stemIdx, stemIdx);
  return { branch: BRANCHES[bIdx].ko, god, group: TEN_GOD_GROUP[god] };
}

/** 특정 십성군이 앉은 자리(년/월/일/시) */
function groupPositions(saju, groupName) {
  const out = [];
  for (const d of saju.tenGodDetail) {
    if (d.label === '일간') continue;
    if (TEN_GOD_GROUP[d.tenGod] === groupName) out.push(d.label.replace(/간|지/, ''));
  }
  return [...new Set(out)];
}

function jaePositionLine(saju) {
  const pos = groupPositions(saju, '재성');
  if (!pos.length) {
    return '재성이 아예 없어. 이건 돈이 없다는 뜻이 아니라, 돈이 내 실력·이름·사람을 타고 들어오는 구조라는 뜻이야. 그래서 "내가 뭘 잘하는지"가 곧 월급이 돼.';
  }
  const near = pos.some((p) => p === '월' || p === '일');
  if (near) {
    return `재성이 ${pos.join('·')} 자리에 앉아 있어. 돈이 생활 가까이에서 움직이는 구조라, 들어오는 통로와 나가는 통로가 같아. 통장을 용도별로 나누면 새는 돈이 바로 눈에 보여.`;
  }
  return `재성이 ${pos.join('·')} 자리에 앉아 있어. 돈이 나와 조금 먼 곳에서 들어와. 벌이는 바깥에서 만들고, 관리만 내가 하면 되는 구조야.`;
}

function gwanPositionLine(saju) {
  const pos = groupPositions(saju, '관성');
  if (!pos.length) return '관성이 없어서 조직의 틀 안에 갇히는 걸 싫어해. 대신 스스로 규칙을 만들어야 성과가 나.';
  return `관성이 ${pos.join('·')} 자리에 있어. ${pos.includes('월') ? '직장·평가의 자리가 가까워서 조직 안에서 인정받는 흐름이 빨라.' : '직장의 자리가 조금 멀어서, 스스로 지원하고 움직여야 기회가 와.'}`;
}

/** 이번 달 남은 날 중 특정 십성군이 오는 날 (돈 붙는 날 / 움직일 날) */
function flowingDays(saju, today, groups, limit = 5) {
  const [y, m, d] = today.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const out = [];
  for (let day = d; day <= days; day++) {
    const ds = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const s = sajuOfDate(ds);
    if (!s || !s.ok) continue;
    const god = tenGodOf(saju.dayMaster.stemIdx, s.pillars.day.stemIdx);
    const group = TEN_GOD_GROUP[god];
    if (groups.includes(group)) out.push({ day, date: ds, ganji: s.pillars.day.ko, god, group });
    if (out.length >= limit) break;
  }
  return out;
}

function daysPhrase(days) {
  if (!days.length) return '이번 달 남은 날에는 딱히 그 기운이 세게 오는 날이 없어. 다음 달 초를 노려.';
  return days.map((x) => `${Number(x.date.slice(5, 7))}/${x.day}(${x.ganji})`).join(', ');
}

/* ───────────────────────── 월운 / 오늘 ───────────────────────── */

export function kstTodayString(date = new Date()) {
  // 서버·브라우저 시간대와 무관하게 한국 날짜를 만든다
  const utc = date.getTime() + date.getTimezoneOffset() * 60000;
  const kst = new Date(utc + 9 * 3600000);
  return `${kst.getFullYear()}-${String(kst.getMonth() + 1).padStart(2, '0')}-${String(kst.getDate()).padStart(2, '0')}`;
}

export function sajuOfDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return computeSaju({ year: y, month: m, day: d, unknownTime: true });
}

/** 사용자 사주 vs 특정 날짜의 월운·일진 */
export function flowOf(saju, dateStr) {
  const today = sajuOfDate(dateStr);
  const dayStem = saju.dayMaster.stemIdx;
  const monthStemIdx = today.pillars.month.stemIdx;
  const monthTenGod = tenGodOf(dayStem, monthStemIdx);
  const dayTenGod = tenGodOf(dayStem, today.pillars.day.stemIdx);
  const yearTenGod = tenGodOf(dayStem, today.pillars.year.stemIdx);
  return {
    dateStr,
    yearGanji: today.pillars.year.ko,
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

const FLOW_LINE = {
  비겁: [
    '내 힘으로 밀어붙이기 좋은 달이야. 경쟁이 붙으면 오히려 힘이 나.',
    '내 편이 늘어나는 달이야. 혼자 하던 일을 하나 나눠보면 판이 커져.',
  ],
  식상: [
    '표현이 잘 되는 달이야. 미뤄둔 말과 글, 콘텐츠를 꺼내기 좋아.',
    '내 재능이 밖으로 나가는 달이야. 만들어서 보여주면 반응이 와.',
  ],
  재성: [
    '돈이 실제로 움직이는 달이야. 벌이는 좋은데 손에서 새는 것도 같이 커져.',
    '현실 감각이 살아나는 달이야. 미뤄둔 정산·청구·협상을 지금 해.',
  ],
  관성: [
    '규칙과 책임이 무거워지는 달이야. 시험·면접·업무 평가에 힘이 실려.',
    '나를 조이는 일이 생기는 달이야. 대신 그 안에서 인정받는 자리가 와.',
  ],
  인성: [
    '배움과 정비의 달이야. 새로 시작하기 전에 채워 넣기 좋아.',
    '도와주는 사람이 나타나는 달이야. 혼자 끙끙대지 말고 물어봐.',
  ],
};

export function dailyLine(saju, dateStr = kstTodayString()) {
  const flow = flowOf(saju, dateStr);
  const pickLine = {
    비견: '오늘은 내 페이스대로. 남의 속도에 맞추지 마.',
    겁재: '오늘은 승부를 걸어도 되는 날. 다만 지갑은 조금 닫아둬.',
    식신: '오늘은 맛있는 걸 먹어. 그게 운을 올려.',
    상관: '오늘은 할 말은 하되, 한 문장만 줄여서.',
    편재: '오늘은 돈이 보이는 날. 미뤄둔 정산을 꺼내봐.',
    정재: '오늘은 작은 돈을 아끼는 게 크게 돌아와.',
    편관: '오늘은 압박이 와도 흔들리지 마. 그게 실력이야.',
    정관: '오늘은 반듯하게, 순서대로. 그게 제일 빨라.',
    편인: '오늘은 혼자만의 시간을 꼭 확보해.',
    정인: '오늘은 누군가에게 물어보면 답이 와.',
  };
  return {
    ganji: flow.dayGanji,
    tenGod: flow.dayTenGod,
    line: pickLine[flow.dayTenGod],
  };
}

/* ───────────────────────── 공통 조립 ───────────────────────── */

function sajuKeyOf(saju) {
  return `${saju.pillars.year.ko}${saju.pillars.month.ko}${saju.pillars.day.ko}${saju.pillars.hour ? saju.pillars.hour.ko : 'X'}`;
}

function ohangSummary(saju) {
  const sorted = [...ELEMENTS].sort((a, b) => saju.counts[b] - saju.counts[a]);
  const most = sorted[0];
  const least = sorted[sorted.length - 1];
  const missing = ELEMENTS.filter((e) => saju.counts[e] === 0);
  const weak = ELEMENTS.filter((e) => saju.counts[e] === 1);
  return { most, least, missing, weak };
}

function elementTone(el) {
  return {
    목: '뻗어나가는 쪽으로',
    화: '드러내고 데우는 쪽으로',
    토: '붙잡고 담아내는 쪽으로',
    금: '끊고 정리하는 쪽으로',
    수: '흘려보내고 스며드는 쪽으로',
  }[el];
}

function factorSet(saju) {
  const dm = saju.dayMaster;
  const master = DAY_MASTER[dm.ko];
  const ilju = ILJU[saju.pillars.day.ko] || ['', ''];
  const { most, missing, weak } = ohangSummary(saju);
  const loud = Object.entries(saju.tenGodCounts).sort((a, b) => b[1] - a[1])[0];
  const sinsal = [...new Set(saju.sinsal.map((s) => s.name))];
  const rels = innerRelations(saju);

  const paragraphs = [];
  paragraphs.push(`네 일주는 ${saju.pillars.day.ko}(${ilju[0]})야. ${ilju[1]}`);
  paragraphs.push(
    `${SEASON_TEXT[saju.seasonal.season]} ${saju.seasonal.relText}라, ${master.keyword}인 네 성질이 ${elementTone(dm.el)} 드러나.`,
  );
  paragraphs.push(`${dm.ko}${ELEMENT_HANJA[dm.el]} 일간에 ${STRENGTH_TEXT[saju.strength.level]}`);
  if (loud && loud[1] > 0) paragraphs.push(TEN_GOD_LOUD[loud[0]]);
  if (missing.length) paragraphs.push(missing.map((e) => ELEMENT_MISSING[e].text).join(' '));
  else if (weak.length) paragraphs.push(ELEMENT_MISSING[weak[0]].text);
  if (saju.counts[most] >= 4) paragraphs.push(ELEMENT_EXCESS[most]);
  if (sinsal.length) paragraphs.push(sinsal.slice(0, 2).map((s) => SINSAL_TEXT[s]).join(' '));
  if (rels.length) {
    paragraphs.push(
      rels
        .slice(0, 2)
        .map((r) => `${r.a} ${josa(r.aKo, '과', '와')} ${r.b} ${josa(r.bKo, '이', '가')} ${r.rel}이라, ${REL_SPEECH[r.rel]}`)
        .join(' '),
    );
  } else {
    paragraphs.push(
      '사주 안 네 지지가 서로 크게 부딪히지 않아서, 판이 급하게 흔들리는 일은 적은 편이야. 대신 스스로 자극을 만들어야 움직여.',
    );
  }
  return { paragraphs, master, ilju, missing, weak, most, sinsal, rels, loud };
}

/** 일주(60갑자) 풀이 한 건 — 테스트·화면에서 쓴다 */
export function iljuInfo(dayGanji) {
  const v = ILJU[dayGanji];
  return v ? { title: v[0], text: v[1] } : null;
}

/** 대운 10년 흐름 문구 */
export function daeunTextOf(group) {
  return DAEUN_TEXT[group] || null;
}

/** 사주 안 지지 관계가 뜻하는 것 */
const REL_SPEECH = {
  육합: '사람 사이가 막힐 때 이 자리가 풀어주는 역할을 해.',
  충: '마음이 급하게 바뀌는 지점이 바로 여기야. 결정을 미루는 게 안전해.',
  원진: '이유 없이 서운해지는 감정이 이 자리에서 올라와. 쌓아두면 안 돼.',
};

/* ───────────────────────── 흐름(대운·세운·월운) 문장 ───────────────────────── */

/** 올해 세운·이번 달 월운·지금 대운을 꺼내 쓰는 도우미 */
function currentDaeunOf(saju, flow) {
  return flow.daeun || currentDaeun(saju, flow.dateStr);
}

function daeunSummary(d) {
  const t = DAEUN_TEXT[d.group] || DAEUN_TEXT.비겁;
  return `지금은 ${d.ganji} 대운(${d.startAge}~${d.endAge}세 · ${d.startYear}~${d.endYear}년)이야. ${t.title}.`;
}

function daeunArea(d, area) {
  const t = DAEUN_TEXT[d.group] || DAEUN_TEXT.비겁;
  return t[area];
}

/** 대운 지지와 배우자궁(일지)의 관계 */
function daeunRelation(saju, d) {
  const dayKo = BRANCHES[saju.pillars.day.branchIdx].ko;
  const dKo = BRANCHES[d.branchIdx].ko;
  const rel = branchRelation(dayKo, dKo);
  if (rel === '육합') return `이 대운의 지지 ${josa(dKo, '이', '가')} 네 배우자궁 ${josa(dayKo, '과', '와')} 육합이라, 사람 사이 일이 자연스럽게 풀리는 10년이야.`;
  if (rel === '충') return `이 대운의 지지 ${josa(dKo, '이', '가')} 네 배우자궁 ${josa(dayKo, '과', '와')} 충이야. 관계에서 결정이 자주 흔들리니, 감정이 올라온 날엔 결론을 미뤄.`;
  if (rel === '원진') return `이 대운의 지지 ${josa(dKo, '이', '가')} 배우자궁 ${josa(dayKo, '과', '와')} 원진이라, 이유 없이 서운해지는 순간이 생겨. 그 감정을 쌓아두면 안 돼.`;
  if (d.group === '재성' || d.group === '관성') {
    return `이 대운이 ${d.group} 운이라 배우자 자리가 직접 움직이는 10년이야. 인연이 생활 가까이에서 들어와.`;
  }
  return `이 대운의 지지 ${josa(dKo, '은', '는')} 배우자궁 ${josa(dayKo, '과', '와')} 크게 부딪히지 않아. 관계는 급하게 만들기보다 생활 리듬을 맞추는 쪽이 이겨.`;
}

function seunSummary(saju, flow) {
  return `올해(${flow.yearGanji}년)는 네 일간 ${saju.dayMaster.ko} 기준 ${flow.yearTenGod}의 해야.`;
}

const FLOW_AREA = {
  love: {
    비겁: '내 주장이 세지는 해라 관계에서 한 번씩 물어보는 게 좋아. 내 편이 늘어나는 해이기도 하니 사람을 통해 인연이 움직여.',
    식상: '표현이 잘 되는 해야. 하고 싶던 말을 이 해에 꺼내면 결과가 달라져.',
    재성: '현실 이야기가 관계로 들어오는 해야. 조건과 계획을 말해도 감정이 상하지 않아.',
    관성: '관계에 책임이 붙는 해야. 애매하게 두던 것에 이름을 붙이면 오히려 편해져.',
    인성: '관계를 서두르지 않는 해야. 알아가는 시간이 길어질수록 오래 가.',
  },
  money: {
    비겁: '사람을 통해 돈이 오가는 해야. 같이 벌면 크지만 셈이 흐려지면 내가 더 내는 쪽이 돼.',
    식상: '내 재능으로 돈이 들어오는 해야. 만들어서 내놓는 만큼 따라와.',
    재성: '벌이가 살아나는 해야. 들어오는 만큼 나갈 구멍도 같이 커져.',
    관성: '고정비와 마감이 겹치는 해야. 예정에 없던 지출이 한 번쯤 생겨.',
    인성: '큰 수입보다 정비의 해야. 미뤄둔 정산·환불·청구를 지금 처리하면 다음이 가벼워져.',
  },
  career: {
    비겁: '경쟁이 붙는 해야. 준비된 쪽이 이기고, 내 편을 만들어두면 결정적인 순간에 도움이 와.',
    식상: '결과물이 평가받는 해야. 포트폴리오·발표를 꺼내놓기 좋아.',
    재성: '돈이 걸린 결정이 들어오는 해야. 조건을 숫자로 협상하기 좋아.',
    관성: '평가·시험의 문이 열리는 해야. 버티는 쪽이 이겨.',
    인성: '배움과 준비의 해야. 지금 채운 게 다음 해에 결과로 나와.',
  },
};

const LEAK_BY_GROUP = {
  비겁: '이번 달 새는 곳은 사람이야. 모임·경조사·밥값에서 예상보다 크게 나가니 1인당 한도를 정해둬.',
  식상: '이번 달 새는 곳은 취향이야. 만들고 꾸미는 데 쓰는 돈이 새니 재료비 상한을 정해.',
  재성: '이번 달 새는 곳은 "나중에 정산"이야. 같이 쓴 돈은 그날 정산하지 않으면 잊어버려.',
  관성: '이번 달 새는 곳은 고정비와 마감이야. 안 쓰는 구독 하나만 정리해도 체감이 커.',
  인성: '이번 달 새는 곳은 공부·장비야. 사고 나서 안 쓰는 게 제일 큰 손실이니 하나만 골라.',
};


/** 이번 주·이번 달 대화 타이밍 */
const LOVE_TIMING = [
  '이번 주는 화요일과 목요일 저녁대에 대화가 잘 풀려. 상대가 그 시간대에 비교적 마음이 열려 있어. 무거운 얘기는 주말 낮으로 미루고, 이번 주에는 가벼운 것부터.',
  '이번 달은 상대의 생활 리듬이 바뀌는 구간이라 연락 패턴이 흔들려. 그걸 마음의 변화로 읽지 마. 한 번은 네가 텀을 길게 두고 기다려봐, 상대가 먼저 움직이는 게 보일 거야.',
  '이번 주는 감정이 앞서기 쉬운 구간이야. 하고 싶은 말이 세 문장을 넘으면 하루 미뤄. 미룬 말은 절반이 필요 없어져.',
];

/** 이번 달 돈의 흐름 — 월운 십성군별 */
const MONEY_BODY = {
  재성: [
    '이번 달은 돈이 실제로 움직이는 달이야. 네 사주에서 재성이 이 달의 흐름과 붙어 있어서, 벌어들이는 쪽이 살아 있어. 문제는 들어오는 만큼 나가는 구멍도 같이 커진다는 거야.',
    '이번 달 재물 흐름은 "들어오는 문은 열렸고 나가는 문은 반쯤 열린" 상태야. 지금 해야 할 건 더 버는 게 아니라 새는 데를 막는 거야.',
  ],
  식상: [
    '이번 달은 돈이 네 재능을 통해서 들어와. 만들어서 보여주거나, 말로 설득하거나, 콘텐츠를 올리는 쪽에 돈이 붙어.',
    '네가 만든 걸 밖으로 내놓는 만큼 돈이 따라오는 달이야. 조용히 준비만 하면 이번 달은 그냥 지나가.',
  ],
  관성: [
    '이번 달은 돈이 "책임"을 통해서 움직여. 일이 늘고 그만큼 들어와. 대신 지출도 업무·관계 쪽에서 강제로 나가.',
    '이번 달은 고정비와 마감이 겹치는 구간이야. 예정에 없던 지출이 하나쯤 생겨도 이상하지 않아.',
  ],
  인성: [
    '이번 달은 돈이 크게 도는 달이 아니라 채워지는 달이야. 지출이 많아 보여도 그게 자산이 되는 쪽(공부·장비·건강)이면 나쁘지 않아.',
    '이번 달은 큰 수입보다 정비의 달이야. 미뤄둔 정산·환불·청구를 지금 처리하면 다음 달이 가벼워져.',
  ],
  비겁: [
    '이번 달은 사람을 통해서 돈이 오가. 같이 벌 수도 있고 같이 쓸 수도 있어. 문제는 경계를 안 그으면 네가 더 많이 내게 된다는 거야.',
    '이번 달은 경쟁이 붙는 구간이라 지출도 사람 쪽에서 커져. 밥값·술값·모임비가 통장에서 제일 크게 빠져나가.',
  ],
};

/** 이번 달 커리어 흐름 — 월운 십성군별 */
const CAREER_BODY = {
  관성: [
    '이번 달은 조직·규칙·평가의 기운이 세게 들어와. 시험이든 면접이든 평가든, 지금 걸리는 건 대체로 좋은 쪽으로 걸려. 대신 압박이 크니까 컨디션이 곧 결과야.',
    '지금은 "버티는 게 성과가 되는" 구간이야. 움직이고 싶어도 한 달만 더 두면 판이 달라져.',
  ],
  인성: [
    '이번 달은 배움과 준비의 기운이 와. 이직을 준비하거나 자격을 따거나, 공부를 시작하기에 가장 좋은 타이밍이야.',
    '지금은 밀어붙이는 달이 아니라 채우는 달이야. 지금 채운 게 3개월 뒤에 결과로 나와.',
  ],
  식상: [
    '이번 달은 네가 만든 결과물이 평가받는 달이야. 포트폴리오, 발표, 콘텐츠를 꺼내놓기 좋아.',
    '지금은 말과 결과물로 증명하는 구간이야. 조용히 있으면 아무 일도 안 생겨.',
  ],
  재성: [
    '이번 달은 돈이 걸린 결정이 들어오는 달이야. 연봉·계약·조건을 실제로 협상하기 좋은 타이밍이야.',
    '지금은 "얼마 받고 일할지"를 현실적으로 계산해야 하는 구간이야. 감정으로 정하면 손해.',
  ],
  비겁: [
    '이번 달은 경쟁이 붙는 달이야. 같은 자리를 두고 겨루는 일이 생겨도 이상하지 않아. 준비된 쪽이 이겨.',
    '지금은 사람 사이에서 판이 갈리는 구간이야. 내 편을 확실히 만들어두면 결정적인 순간에 도움이 와.',
  ],
};

/** 받침 유무에 맞춰 조사를 붙인다 — josa('진', '은', '는') → '진은' */
function josa(word, withBatchim, withoutBatchim) {
  const w = String(word);
  if (!w) return w;
  const code = w.charCodeAt(w.length - 1);
  const hasBatchim = code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 !== 0 : false;
  return w + (hasBatchim ? withBatchim : withoutBatchim);
}

/** 일주 특유의 주의 문장 — 일간과 일지의 생극 관계에서 뽑는다 */
const ILJU_CAUTION = {
  love: {
    same: '한번 꽂히면 물러서지 못하는 게 약점이야.',
    generates: '내 에너지가 상대에게 먼저 나가는 게 습관이라, 챙기다 지치면 서운함이 남아.',
    generatedBy: '관계에서 힘을 받는 대신 상대에게 기대가 커져.',
    overcomes: '챙기려는 마음이 상대에겐 조종처럼 보일 수 있어.',
    overcomeBy: '압박을 느끼면 말수가 줄어. 그 침묵을 상대는 다른 뜻으로 읽어.',
  },
  money: {
    same: '한번 정한 지출 습관을 못 바꾸는 게 약점이야.',
    generates: '벌리는 힘은 있는데 쓰는 쪽으로 먼저 새는 구조야.',
    generatedBy: '들어오는 돈이 있어도 그걸 밀어주는 사람·환경에 기대는 비율이 커.',
    overcomes: '돈을 붙잡으려는 힘이 세서 기회가 와도 오래 재다 놓쳐.',
    overcomeBy: '돈이 나를 누르는 구조라, 쫓기면 판단이 작아져.',
  },
  career: {
    same: '내 방식이 강해서 남의 방식 위에 서기 어려워해.',
    generates: '일에 에너지를 먼저 쏟아서 마무리할 힘이 남지 않아.',
    generatedBy: '받쳐주는 자리가 있어야 힘이 나는 구조라, 혼자 남으면 급격히 지쳐.',
    overcomes: '내가 일을 누르는 쪽이라, 위에서만 보면 아래가 안 보여.',
    overcomeBy: '압박이 세지면 일이 재미를 잃고 속도가 떨어져.',
  },
};

function iljuCaution(saju, area = 'love') {
  const dayKo = saju.pillars.day.ko;
  const ilju = ILJU[dayKo] || ['', ''];
  const rel = elementRelation(saju.dayMaster.el, saju.pillars.day.branchEl);
  const body = (ILJU_CAUTION[area] || ILJU_CAUTION.love)[rel] || '';
  return `${dayKo}일주(${ilju[0]})의 결은 ${body}`;
}

const MONEY_PATTERN = {
  many: '네 사주엔 재성이 여러 개야. 벌이가 한 갈래가 아니라 여러 갈래로 도는 구조라, 한 곳이 막혀도 다른 데서 들어와. 대신 관리가 안 되면 어디로 새는지 본인도 몰라.',
  none: '네 사주엔 재성이 거의 없어. 이건 "돈 복이 없다"가 아니라 "돈이 직접 오는 경로가 아니라 내 실력·명성·사람을 통해 온다"는 뜻이야. 그래서 네가 뭘 잘하는지가 곧 월급이 돼.',
  normal: '네 사주엔 재성이 한두 개로 균형 잡혀 있어. 크게 터지진 않아도 새는 구멍이 적어서, 1년 단위로 보면 오히려 남는 쪽이야.',
};

const CAREER_STRUCT = {
  조직형: '관성·인성이 살아 있는 구조라 조직 안에서 인정받는 길이 잘 맞아. 자격·직급·평가 같은 제도권 문이 네 편이야.',
  전문형: '식상·인성 구조라 한 분야를 깊게 파는 길이 맞아. 실력이 곧 이름이 되는 일(전문직, 크리에이터, 기술직)에서 강해.',
  사업형: '재성·식상 구조라 내가 만들고 파는 쪽이 맞아. 다만 혼자 다 하면 막히니까 돈 관리와 사람 관리를 나눠야 해.',
};

/* ───────────────────────── 궁합 ───────────────────────── */

const YUKHAP = ['자축', '인해', '묘술', '진유', '사신', '오미'];
const CHUNG = ['자오', '축미', '인신', '묘유', '진술', '사해'];
const WONJIN = ['자미', '축오', '인유', '묘신', '진해', '사술'];
const CHEONGAN_HAP = ['갑기', '을경', '병신', '정임', '무계'];

function pairHas(list, a, b) {
  return list.some((p) => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a));
}

function samhapOf(branchKo) {
  if (['인', '오', '술'].includes(branchKo)) return '인오술';
  if (['해', '묘', '미'].includes(branchKo)) return '해묘미';
  if (['신', '자', '진'].includes(branchKo)) return '신자진';
  return '사유축';
}

export function compatibility(a, b) {
  const aEl = a.dayMaster.el;
  const bEl = b.dayMaster.el;
  const rel = elementRelation(aEl, bEl); // a 입장
  const aBranch = BRANCHES[a.pillars.day.branchIdx].ko;
  const bBranch = BRANCHES[b.pillars.day.branchIdx].ko;
  const aStem = a.dayMaster.ko;
  const bStem = b.dayMaster.ko;

  let score = 52;
  const points = [];

  if (aEl === bEl) {
    score += 6;
    points.push({ label: '같은 오행', delta: 6, note: '같은 기운이라 통하는 게 빠르고, 부딪히면 더 세게 부딪혀.' });
  } else if (rel === 'generates' || rel === 'generatedBy') {
    score += 14;
    points.push({ label: '상생 관계', delta: 14, note: '한쪽이 다른 쪽을 살려주는 관계야. 오래 갈수록 편해져.' });
  } else if (rel === 'overcomeBy' || rel === 'overcomes') {
    score -= 6;
    points.push({ label: '상극 관계', delta: -6, note: '서로 다른 속도로 살아서 초반에 부딪히기 쉬워. 대신 배울 게 많은 관계야.' });
  }

  if (pairHas(YUKHAP, aBranch, bBranch)) {
    score += 12;
    points.push({ label: '일지 육합', delta: 12, note: '생활 리듬이 잘 맞아. 같이 있어도 덜 피곤한 조합이야.' });
  }
  if (samhapOf(aBranch) === samhapOf(bBranch)) {
    score += 8;
    points.push({ label: '삼합', delta: 8, note: '가치관의 방향이 같아. 결정적인 순간에 같은 쪽을 봐.' });
  }
  if (pairHas(CHUNG, aBranch, bBranch)) {
    score -= 10;
    points.push({ label: '일지 충', delta: -10, note: '부딪히는 힘이 세. 말투 하나로 크게 흔들리니까 규칙이 필요해.' });
  }
  if (pairHas(WONJIN, aBranch, bBranch)) {
    score -= 6;
    points.push({ label: '원진', delta: -6, note: '이유 없이 서운해지는 순간이 생겨. 그 감정을 쌓아두면 안 돼.' });
  }
  if (pairHas(CHEONGAN_HAP, aStem, bStem)) {
    score += 10;
    points.push({ label: '천간합', delta: 10, note: '끌림이 강한 조합이야. 처음 만났을 때 이상하게 신경 쓰였을 거야.' });
  }

  // 오행 보완
  const aMissing = ELEMENTS.filter((e) => a.counts[e] === 0);
  const bMissing = ELEMENTS.filter((e) => b.counts[e] === 0);
  const bFillsA = aMissing.filter((e) => b.counts[e] >= 2);
  const aFillsB = bMissing.filter((e) => a.counts[e] >= 2);
  if (bFillsA.length || aFillsB.length) {
    const bonus = Math.min(10, (bFillsA.length + aFillsB.length) * 5);
    score += bonus;
    points.push({
      label: '오행 보완',
      delta: bonus,
      note: `서로에게 없는 기운을 채워주는 조합이야(${[...bFillsA, ...aFillsB].join('·')}).`,
    });
  }

  // 강약 균형
  const diff = Math.abs(a.strength.supportPct - b.strength.supportPct);
  if (diff >= 15) {
    score += 5;
    points.push({ label: '강약 균형', delta: 5, note: '한쪽이 세고 한쪽이 부드러워서 역할이 자연스럽게 나뉘어.' });
  } else if (diff <= 5) {
    score -= 3;
    points.push({ label: '비슷한 강약', delta: -3, note: '둘 다 세면 부딪히고, 둘 다 여리면 결정이 늦어져.' });
  }

  score = Math.max(41, Math.min(97, Math.round(score)));

  let grade, headline;
  if (score >= 85) { grade = '천생연분'; headline = '같이 있으면 서로가 편해지는, 흔치 않은 조합이야.'; }
  else if (score >= 72) { grade = '잘 맞는 편'; headline = '노력 대비 결과가 좋은 조합이야. 크게 안 흔들려.'; }
  else if (score >= 60) { grade = '무난한 편'; headline = '기본은 되는데, 말투와 속도 조절이 결과를 바꿔.'; }
  else if (score >= 50) { grade = '노력이 필요한 편'; headline = '끌림은 있는데 생활에서 부딪혀. 규칙을 정하면 살아.'; }
  else { grade = '부딪히는 편'; headline = '서로 다른 사람이라 맞추는 데 시간이 걸려. 대신 배우는 게 많아.'; }

  return { score, grade, headline, points };
}

export function buildReport(saju, questionId, opts = {}) {
  if (!saju || !saju.ok) throw new Error('사주 데이터가 필요해요.');
  const today = opts.today || kstTodayString();
  const key = sajuKeyOf(saju);
  const pick = makePicker(`${key}|${questionId}|${today.slice(0, 7)}`);
  const flow = flowOf(saju, today);
  const f = factorSet(saju);
  const dm = saju.dayMaster;
  const master = f.master;
  const palace = spousePalace(saju);
  const d = currentDaeunOf(saju, flow);
  const daeunTxt = DAEUN_TEXT[d.group] || DAEUN_TEXT.비겁;
  const isMale = saju.gender !== '여';
  const dayBranchKo = BRANCHES[saju.pillars.day.branchIdx].ko;
  const monthLine = `이번 달(${flow.monthGanji})은 네 일간 기준 ${flow.monthTenGod}의 달이야. ${FLOW_LINE[flow.monthGroup][pick([0, 1])]}`;

  if (questionId === 'love') {
    const hot = saju.strength.supportPct >= 55;
    const jeongJae = saju.tenGodCounts['정재'] || 0;
    const pyeonJae = saju.tenGodCounts['편재'] || 0;
    const jeongGwan = saju.tenGodCounts['정관'] || 0;
    const pyeonGwan = saju.tenGodCounts['편관'] || 0;
    const relTense = f.rels.find((r) => r.rel === '충' || r.rel === '원진');

    const genderView = isMale
      ? `남자 사주에서 인연은 재성으로 봐. 네 사주엔 정재 ${jeongJae}개·편재 ${pyeonJae}개가 있어. ${
          jeongJae + pyeonJae === 0
            ? '재성이 없으니 여자를 "만나러 가는" 쪽보다 일과 이름을 통해 자연스럽게 연결되는 쪽이 편해. 그래서 첫 만남에서 말이 서툰데, 한 번 마음을 열면 오래 가.'
            : jeongJae >= pyeonJae
              ? '정재 쪽이 세서, 상대를 볼 때 "이 사람과 생활이 되나"를 먼저 봐. 그 판단이 틀리지는 않는데, 그 판단을 상대에게 말해주지 않으면 무관심처럼 읽혀.'
              : '편재 쪽이 세서, 끌림과 설렘이 먼저 와. 그 힘으로 관계가 시작되는데, 정작 오래 가려면 그 다음 이야기를 꺼내야 해.'
        }`
      : `여자 사주에서 인연은 관성으로 봐. 네 사주엔 정관 ${jeongGwan}개·편관 ${pyeonGwan}개가 있어. ${
          jeongGwan + pyeonGwan === 0
            ? '관성이 없으니 정해진 순서로 만나는 쪽보다 내가 고르는 쪽이야. 그래서 눈이 높다는 말을 듣지만, 실제로는 "이 사람이면 내가 나아질 수 있나"를 보는 거야.'
            : jeongGwan >= pyeonGwan
              ? '정관 쪽이 세서, 반듯하고 약속을 지키는 사람에게 마음이 가. 무례한 사람은 마음에서 바로 지우니 상대는 그 기준을 알아채야 해.'
              : '편관 쪽이 세서, 밀어붙이고 끌고 가는 사람에게 마음이 가. 설렘은 확실한데 긴장이 길게 가면 지치니, 주도권의 선을 정해둬.'
        }`;

    const sections = [
      {
        heading: `네 사주부터 : ${dm.ko}${ELEMENT_HANJA[dm.el]} · ${saju.pillars.day.ko}일주`,
        paragraphs: [f.paragraphs[0], master.core],
      },
      { heading: '사주에서 눈에 띄는 것', paragraphs: f.paragraphs.slice(1) },
      {
        heading: `배우자 자리 : 일지 ${dayBranchKo}(${palace.god})`,
        paragraphs: [DAY_BRANCH_SPOUSE[dayBranchKo], spouseStarText(saju), SPOUSE_PALACE_TEXT[palace.group]],
      },
      {
        heading: `지금 ${d.ganji} 대운이 관계에 하는 말`,
        paragraphs: [daeunSummary(d), daeunTxt.love, DAEUN_DIRECTION[saju.daeun ? saju.daeun.direction : '순행'], daeunRelation(saju, d)],
      },
      {
        heading: `올해의 온도 : ${flow.yearGanji}년`,
        paragraphs: [seunSummary(saju, flow), FLOW_AREA.love[flow.yearGroup]],
      },
      {
        heading: '겉으로 보이는 것과 속마음',
        paragraphs: [genderView, `${master.love} 일주 ${saju.pillars.day.ko}가 ${f.ilju[0]}라, 이 성향이 연애에서 특히 진하게 나와.`],
      },
      {
        heading: '이렇게 하면 흔들림이 풀린다',
        paragraphs: [
          relTense
            ? `사주 안에서 ${relTense.a} ${josa(relTense.aKo, '과', '와')} ${relTense.b} ${josa(relTense.bKo, '이', '가')} ${relTense.rel}야. 그래서 좋다가도 갑자기 서운해지는 지점이 반복돼. 그 감정이 올라온 날은 결론을 미루고, 다음 날 사실만 말해.`
            : hot
              ? '네 쪽 온도가 상대보다 반 박자 높아. 재촉하는 대신 한 번 비워주면 상대가 먼저 움직여.'
              : '마음은 이미 네 쪽에 있는데 말이 그걸 못 따라가고 있어. 확인하려 들지 말고 한 번만 먼저 말해봐.',
          `${master.shadow}`,
        ],
      },
      {
        heading: '이번 달 타이밍',
        paragraphs: [LOVE_TIMING[pick([0, 1, 2])], monthLine],
      },
    ];

    const oneLinerPick = [
      `${d.ganji} 대운(${daeunTxt.title}) · 올해는 ${flow.yearTenGod}의 해 — ${isMale ? '재성' : '관성'}이 ${hot ? '네 쪽에서 먼저 움직이는' : '천천히 열리는'} 구간이야.`,
      `${isMale ? '재성' : '관성'}으로 보는 인연 · ${dayBranchKo} 일지 ${palace.god} 배우자궁 — 상대는 네가 생각하는 것보다 너를 더 신경 쓰고 있어. 표현 언어가 없을 뿐이야.`,
      `지금은 ${d.ganji} 대운 ${d.startAge}~${d.endAge}세. ${hot ? '밀어붙이기보다 한 번 물러서면 상대가 온다.' : '기다리되 한 번은 먼저 말해봐, 판이 바뀐다.'}`,
    ];

    return {
      id: questionId,
      title: QUESTION_BY_ID[questionId].title,
      kicker: `${saju.gender || '여'} · 일간 ${dm.ko}${ELEMENT_HANJA[dm.el]} · ${saju.pillars.day.ko}일주 · 배우자궁 ${dayBranchKo}(${palace.god}) · ${d.ganji} 대운`,
      oneLiner: pick(oneLinerPick),
      sections,
      actions: [
        relTense
          ? `${relTense.aKo}·${relTense.bKo} 충돌이 올라오는 순간을 메모해봐. 세 번만 적으면 패턴이 보이고, 그 패턴을 피하면 관계가 조용해져.`
          : '이번 주에 한 번, 다음에 뭘 같이 할지를 날짜로 정해 물어봐. "언제 볼까"가 아니라 "다음 주 토요일 저녁 어때".',
        isMale && jeongJae + pyeonJae === 0
          ? '일에서 만나는 사람 중 한 명에게 이번 달 안에 밥을 한 번 청해봐. 네 인연은 그 경로로 열려.'
          : '좋았던 순간을 하나 콕 집어서 말해줘. "그때 네가 ○○ 해줬을 때 좋았어"는 어떤 선물보다 오래 남아.',
      ],
      caution: `상대의 연락 텀만으로 마음을 재단하지 마. ${
        saju.strength.level === '신약' || saju.strength.level === '태약'
          ? '네 사주는 기다림에 약해서, 며칠만 비우면 먼저 결론을 내려버려.'
          : '네 사주는 밀어붙이는 힘이 세서, 확인하려고 몰아세우면 상대가 문을 닫아.'
      } ${iljuCaution(saju, 'love')}`,
      closing: `${master.shadow} 지금 대운 ${d.ganji}이 말하는 건 하나야 — ${daeunTxt.love}`,
      meta: { flow, today, daeun: d },
    };
  }

  if (questionId === 'money') {
    const group = flow.monthGroup;
    const jaeCount = saju.tenGodCounts['정재'] + saju.tenGodCounts['편재'];
    const pattern = jaeCount >= 3 ? MONEY_PATTERN.many : jaeCount === 0 ? MONEY_PATTERN.none : MONEY_PATTERN.normal;
    const moneyDays = flowingDays(saju, today, ['재성'], 4);
    const daeunMoney =
      d.group === '재성'
        ? `이 대운은 재성이 직접 들어온 10년이야(${d.startAge}~${d.endAge}세). 벌이가 살아나는 대신 관리가 느슨하면 새는 돈도 커져.`
        : d.group === '식상'
          ? `이 대운은 식상이 흐르는 10년이야(${d.startAge}~${d.endAge}세). 돈은 네가 만든 것을 통해 들어와. 만들어서 내놓는 만큼 통장이 바뀌어.`
          : d.group === '관성'
            ? `이 대운은 관성이 흐르는 10년이야(${d.startAge}~${d.endAge}세). 돈이 책임·직책을 통해서 들어오고, 그만큼 고정지출도 붙어.`
            : d.group === '인성'
              ? `이 대운은 인성이 흐르는 10년이야(${d.startAge}~${d.endAge}세). 큰 수입보다 자산을 만드는 시기라, 공부·장비·건강에 쓴 돈이 남아.`
              : `이 대운은 비겁이 흐르는 10년이야(${d.startAge}~${d.endAge}세). 돈이 사람을 통해 오가니, 같이 벌고 같이 쓰는 셈이 분명해야 해.`;

    const sections = [
      { heading: '네 사주의 돈 그릇', paragraphs: [pattern, jaePositionLine(saju), master.money] },
      { heading: '사주에서 눈에 띄는 것', paragraphs: f.paragraphs.slice(1, 5) },
      {
        heading: `지금 ${d.ganji} 대운의 돈`,
        paragraphs: [daeunSummary(d), daeunMoney, `대운 천간 ${josa(d.ganji[0], '은', '는')} 네 일간 기준 ${d.stemGod}, 지지는 ${josa(d.ganji[1], '은', '는')} ${d.branchGod} 자리야. 이번 10년은 ${d.group} 기운이 바탕에 깔린 셈이야.`],
      },
      {
        heading: '이번 달 돈의 흐름',
        paragraphs: [MONEY_BODY[group][pick([0, 1])], monthLine, seunSummary(saju, flow)],
      },
      {
        heading: '이번 달 새는 곳',
        paragraphs: [
          LEAK_BY_GROUP[group],
          `${saju.strength.label}이라 ${saju.strength.level === '신약' || saju.strength.level === '태약' ? '큰 지출을 결정할 때 남에게 한 번만 물어봐. 혼자 정하면 새는 곳을 못 봐.' : '결정이 빠른 만큼 결제도 빨라. 밤 11시 이후 결제는 하루 미루는 규칙 하나면 충분해.'}`,
        ],
      },
      {
        heading: '돈이 붙는 날',
        paragraphs: [
          `이번 달 남은 날 중 재성(돈) 기운이 오는 날은 ${daysPhrase(moneyDays)}이야. 큰 결정·청구·협상은 이 날들로 몰아.`,
          `들어오는 돈은 ${elementTone(dm.el)} 들어와 쌓여. 지금 대운이 ${d.group}이니 ${d.group === '재성' ? '벌이의 문이 열린 시기' : '버는 것보다 관리가 남는 시기'}로 봐.`,
        ],
      },
    ];

    return {
      id: questionId,
      title: QUESTION_BY_ID[questionId].title,
      kicker: `${saju.gender || '여'} · ${d.ganji} 대운 · 이번 달 ${flow.monthGanji}(${flow.monthTenGod}) · 재성 ${jaeCount}개`,
      oneLiner: pick([
        `${d.ganji} 대운 ${daeunTxt.title} · 이번 달은 ${flow.monthTenGod}의 달 — 버는 것보다 새는 걸 막는 쪽이 남는 달이야.`,
        `재성 ${jaeCount}개 · ${daeunTxt.title} — 이번 달 돈은 ${d.group === '식상' ? '네가 만든 것을 통해' : '생활 가까이에서'} 들어와.`,
        `이번 달(${flow.monthGanji}) 재물은 ${flow.monthTenGod} 기운을 타. 지출 한 줄만 정리해도 체감이 커.`,
      ]),
      sections,
      actions: [
        '이번 달 예상 지출을 세 줄로 적어봐. 적는 것만으로 새는 돈의 절반이 막혀.',
        `${flow.monthTenGod}의 달이니까 ${
          TEN_GOD_GROUP[flow.monthTenGod] === '재성'
            ? '미뤄둔 청구·정산을 이번 주에 끝내'
            : d.group === '재성'
              ? '수입 경로를 하나만 더 얇게 만들어봐'
              : '지금 대운에 맞춰 자산으로 남는 지출을 하나 골라'
        }.`,
      ],
      caution: `이번 달은 예정에 없던 지출이 한 번 생겨. 그때 다른 데서 아끼려고 하면 더 새. 그냥 인정하고 넘어가. ${iljuCaution(saju, 'money')}`,
      closing: `${STRENGTH_TEXT[saju.strength.level]} 이번 달만큼은 벌이보다 그릇부터 키워.`,
      meta: { flow, today, daeun: d },
    };
  }

  if (questionId === 'career') {
    const group = flow.monthGroup;
    const gwan = saju.tenGodCounts['정관'] + saju.tenGodCounts['편관'];
    const sik = saju.tenGodCounts['식신'] + saju.tenGodCounts['상관'];
    const in_ = saju.tenGodCounts['정인'] + saju.tenGodCounts['편인'];
    const struct = gwan >= 2 ? '조직형' : sik >= 2 ? '전문형' : '사업형';
    const movNow = group === '관성' || group === '식상';
    const moveDays = flowingDays(saju, today, ['관성', '식상'], 4);
    const hasYeokma = saju.sinsal.some((s) => s.name === '역마살');
    const daeunCareer =
      d.group === '관성'
        ? `이 10년은 관성 대운(${d.startAge}~${d.endAge}세)이라 평가·시험·승진의 문이 열려 있어. 지금 버티는 게 다음 자리를 만들어.`
        : d.group === '식상'
          ? `이 10년은 식상 대운(${d.startAge}~${d.endAge}세)이라 내 결과물로 평가받아. 조용히 있으면 아무 일도 안 생기고, 내놓는 만큼 이름이 붙어.`
          : d.group === '재성'
            ? `이 10년은 재성 대운(${d.startAge}~${d.endAge}세)이라 조건·연봉·계약이 실제로 오가는 시기야. 감정이 아니라 숫자로 판단해.`
            : d.group === '인성'
              ? `이 10년은 인성 대운(${d.startAge}~${d.endAge}세)이라 배우고 채우는 시기야. 자격증·공부·이직 준비를 지금 시작하면 3년 뒤에 결과가 와.`
              : `이 10년은 비겁 대운(${d.startAge}~${d.endAge}세)이라 경쟁과 판 나누기가 일어나. 내 편을 만들어두는 게 곧 커리어야.`;

    const sections = [
      { heading: '사주에서 눈에 띄는 것', paragraphs: f.paragraphs.slice(1, 5) },
      {
        heading: '지금 움직여도 되는 달인가',
        paragraphs: [CAREER_BODY[group][pick([0, 1])], monthLine, seunSummary(saju, flow)],
      },
      {
        heading: `10년 대운이 정한 방향 : ${d.ganji}(${d.stemGod})`,
        paragraphs: [daeunSummary(d), daeunCareer, DAEUN_DIRECTION[saju.daeun ? saju.daeun.direction : '순행']],
      },
      {
        heading: '네가 이기는 자리',
        paragraphs: [master.work, CAREER_STRUCT[struct], gwanPositionLine(saju)],
      },
      {
        heading: '시험이라면',
        paragraphs: [
          `인성이 ${in_}개야. ${in_ >= 2 ? '시험·자격 쪽은 네 편이야. 지금 시작하면 붙을 확률이 높아.' : '공부만으로 밀기보다 실기·포트폴리오로 증명하는 쪽이 유리해.'} ${
            group === '인성' ? '이번 달은 특히 배운 게 점수로 바뀌는 달이야.' : '이번 달은 실전 감각을 올리는 쪽에 시간을 써.'
          }`,
          `합격을 가르는 건 재능이 아니라 마감 직전의 컨디션이야. ${STRENGTH_TEXT[saju.strength.level]}`,
        ],
      },
      {
        heading: '이직이라면',
        paragraphs: [
          `${hasYeokma ? '역마가 있는 사주라 움직이는 게 오히려 운을 열어.' : '역마가 없어서 큰 이동은 신중하게 판단해야 해. 대신 한 번 옮기면 오래 가.'} 관성 ${gwan}개, 식상 ${sik}개, 인성 ${in_}개 구조에 지금 대운은 ${d.group}이야.`,
          `이번 달 남은 날 중 움직이기 좋은 날(관성·식상)은 ${daysPhrase(moveDays)}이야. 지원·면접·발표는 이 날들로 잡아.`,
        ],
      },
    ];

    return {
      id: questionId,
      title: QUESTION_BY_ID[questionId].title,
      kicker: `${saju.gender || '여'} · ${struct} · ${d.ganji} 대운(${d.stemGod}) · 관성 ${gwan} · 식상 ${sik} · 인성 ${in_}`,
      oneLiner: movNow
        ? `${d.ganji} 대운의 ${d.group} 흐름 + 이번 달 ${flow.monthTenGod} — 지금 움직여도 되는 달이야. 미루면 다음 창은 석 달 뒤야.`
        : `${d.ganji} 대운은 ${daeunTxt.title} — 지금은 버티는 달이야. 이번 달에 던지면 준비가 부족한 채로 나가게 돼.`,
      sections,
      actions: [
        movNow
          ? '이번 주 안에 지원서·포트폴리오 초안을 끝내. 완벽하지 않아도 내는 게 이겨.'
          : '이번 달은 한 달치 준비를 쌓아. 다음 달 초에 던지면 판이 달라져.',
        '지금 다니는 자리에서 성과 하나를 숫자로 남겨둬. 그게 협상에서 제일 강한 카드야.',
      ],
      caution: `이번 달 감정적으로 사표를 던지면 다음 세 달이 힘들어져. 결정은 숫자(조건·시간·돈)로만 해. ${iljuCaution(saju, 'career')}`,
      closing: `${master.shadow}`,
      meta: { flow, today, daeun: d },
    };
  }

  if (questionId === 'match') {
    const partner = opts.partner;
    if (!partner) {
      return {
        id: questionId,
        title: QUESTION_BY_ID[questionId].title,
        needPartner: true,
        oneLiner: '상대 사주를 넣으면 궁합 점수와 오래 가는 법까지 계산해줄게.',
        sections: [],
        actions: [],
        caution: '',
        closing: '',
        meta: { flow, today },
      };
    }
    const comp = compatibility(saju, partner);
    const aName = (saju.input && saju.input.name) || '나';
    const bName = opts.partnerName || '상대';
    const aIlju = ILJU[saju.pillars.day.ko] || ['', ''];
    const bIlju = ILJU[partner.pillars.day.ko] || ['', ''];
    const aD = currentDaeun(saju, today);
    const bD = currentDaeun(partner, today);
    const sections = [
      {
        heading: `두 사람 온도 : ${comp.score}점`,
        paragraphs: [
          `${comp.headline} ${aName}의 일간은 ${saju.dayMaster.ko}${ELEMENT_HANJA[saju.dayMaster.el]}, ${bName}은 ${partner.dayMaster.ko}${ELEMENT_HANJA[partner.dayMaster.el]}.`,
          `${DAY_MASTER[saju.dayMaster.ko].keyword}와 ${DAY_MASTER[partner.dayMaster.ko].keyword}가 만나면 ${comp.points[0] ? comp.points[0].note : '서로의 빈 곳을 채우는 관계가 돼.'}`,
        ],
      },
      {
        heading: '어디서 맞고 어디서 부딪히나',
        paragraphs: [
          (() => {
            const up = comp.points.filter((p) => p.delta > 0).sort((a, b) => b.delta - a.delta)[0];
            const down = comp.points.filter((p) => p.delta < 0).sort((a, b) => a.delta - b.delta)[0];
            const head = up ? `점수를 끌어올린 건 ${up.label}(${up.delta > 0 ? '+' : ''}${up.delta})야. ${up.note}` : '';
            const tail = down ? ` 반대로 조심할 건 ${down.label}(${down.delta}). ${down.note}` : ' 크게 부딪히는 자리는 없어서, 생활 리듬만 맞추면 오래 가.';
            return head + tail;
          })(),
          `일지로 보면 ${aName}은 ${BRANCHES[saju.pillars.day.branchIdx].ko}, ${bName}은 ${BRANCHES[partner.pillars.day.branchIdx].ko}. 생활 리듬은 이 두 글자가 결정해.`,
        ],
      },
      {
        heading: '두 사람 일주와 지금 흐름',
        paragraphs: [
          `${aName}은 ${saju.pillars.day.ko}일주(${aIlju[0]}), ${bName}은 ${partner.pillars.day.ko}일주(${bIlju[0]})야. ${bIlju[0]}인 사람은 ${bIlju[1].split('.')[0]}.`,
          aD && bD
            ? `지금 ${aName}은 ${aD.ganji} 대운(${aD.group}), ${bName}은 ${bD.ganji} 대운(${bD.group})이야. ${
                aD.group === bD.group
                  ? '두 사람이 같은 기운의 시기를 지나고 있어서, 지금은 속도가 비슷해. 대신 같이 흔들리면 같이 흔들려서 규칙이 필요해.'
                  : '서로 다른 시기를 지나고 있어서, 한쪽이 여유로울 때 다른 쪽이 바쁠 수 있어. 그 차이를 마음의 변화로 읽지 마.'
              }`
            : '',
        ],
      },
      {
        heading: '오래 가는 법',
        paragraphs: [
          `${DAY_MASTER[saju.dayMaster.ko].love} ${bName} 입장에서는 이게 매력이면서 부담이야.`,
          `${DAY_MASTER[partner.dayMaster.ko].shadow}`,
        ],
      },
    ];
    return {
      id: questionId,
      title: QUESTION_BY_ID[questionId].title,
      kicker: `${aName} ${saju.pillars.day.ko} · ${bName} ${partner.pillars.day.ko} · ${comp.grade}`,
      oneLiner: comp.headline,
      sections,
      actions: [
        '둘 다 화가 났을 때의 규칙을 하나 정해. 예: "그날은 결론 내지 않기".',
        `${BRANCHES[saju.pillars.day.branchIdx].ko}와 ${BRANCHES[partner.pillars.day.branchIdx].ko} 사이의 긴장은 말투에서 풀려. 사실만 말하고 평가는 빼.`,
      ],
      caution: '이 점수는 두 사람의 타고난 그릇만 본 값이야. 지금의 노력과 대화가 숫자보다 세.',
      closing: '궁합은 맞는지 틀린지가 아니라, 어떻게 맞춰갈지의 문제야.',
      score: comp.score,
      grade: comp.grade,
      meta: { flow, today, comp },
    };
  }

  throw new Error('알 수 없는 질문이에요.');
}

/** 공유용 요약 텍스트 */
export function shareText(saju, questionId, report) {
  const q = QUESTION_BY_ID[questionId];
  const p = saju.pillars;
  const chars = `${p.year.ko} ${p.month.ko} ${p.day.ko}${p.hour ? ' ' + p.hour.ko : ''}`;
  const ilju = ILJU[p.day.ko] ? ILJU[p.day.ko][0] : '';
  const d = currentDaeun(saju, kstTodayString());
  return [
    `🔮 궁금하면 500원`,
    `${q.emoji} ${q.title}`,
    `${chars} · 일간 ${saju.dayMaster.ko}${ELEMENT_HANJA[saju.dayMaster.el]} · ${p.day.ko}일주(${ilju})`,
    d ? `지금 ${d.ganji} 대운(${d.startAge}~${d.endAge}세)` : '',
    report && report.oneLiner ? `"${report.oneLiner}"` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** 무료 공개용 "오늘의 핵심 한 줄" — 오늘 일진 + 지금 대운 */
export function freeTeaser(saju) {
  const dl = dailyLine(saju);
  const { most, missing } = ohangSummary(saju);
  const d = currentDaeun(saju, kstTodayString());
  return {
    ...dl,
    daeun: d,
    elementNote: missing.length
      ? `${missing.map((e) => ELEMENT_HANJA[e]).join('·')} 기운이 비어 있어. 오늘은 그 기운을 채우는 쪽(색·장소·사람)이 도움이 돼.`
      : `${ELEMENT_HANJA[most]} 기운이 강한 사주야. 오늘은 그 힘을 밖으로 쓰면 운이 붙어.`,
  };
}
