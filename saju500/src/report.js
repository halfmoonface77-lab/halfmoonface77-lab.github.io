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
  return {
    dateStr,
    yearGanji: today.pillars.year.ko,
    monthGanji: today.pillars.month.ko,
    dayGanji: today.pillars.day.ko,
    monthTenGod,
    monthGroup: TEN_GOD_GROUP[monthTenGod],
    dayTenGod,
    dayGroup: TEN_GOD_GROUP[dayTenGod],
    monthJeol: today.solarInfo.monthJeol,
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

function factorParagraphs(saju, seed) {
  const dm = saju.dayMaster;
  const master = DAY_MASTER[dm.ko];
  const { most, missing, weak } = ohangSummary(saju);
  const out = [];
  out.push(`${master.core}`);
  out.push(`${SEASON_TEXT[saju.seasonal.season]} ${saju.seasonal.relText}라, ${master.keyword}인 네 성질이 계절을 만나면 ${elementTone(dm.el)} 드러나.`);
  out.push(`${dm.ko}${ELEMENT_HANJA[dm.el]} 일간에 ${STRENGTH_TEXT[saju.strength.level]}`);
  const loud = Object.entries(saju.tenGodCounts).sort((a, b) => b[1] - a[1])[0];
  if (loud && loud[1] > 0) out.push(TEN_GOD_LOUD[loud[0]]);
  if (missing.length) {
    out.push(missing.map((e) => ELEMENT_MISSING[e].text).join(' '));
  } else if (weak.length) {
    out.push(ELEMENT_MISSING[weak[0]].text);
  }
  if (saju.counts[most] >= 4) out.push(ELEMENT_EXCESS[most]);
  const sinsal = [...new Set(saju.sinsal.map((s) => s.name))];
  if (sinsal.length) out.push(sinsal.slice(0, 2).map((s) => SINSAL_TEXT[s]).join(' '));
  void seed;
  return out;
}

/* ───────────────────────── 질문별 리포트 본문 ───────────────────────── */

const LOVE_OPEN = {
  火: [
    '지금 이 관계에서 네 쪽 온도가 상대보다 반 박자 높아. 그래서 네가 더 자주 먼저 움직이고, 더 자주 기다려. 그게 나쁜 건 아닌데 상대는 그 온기를 "당연한 것"으로 배우고 있어.',
    '네가 좋아하는 티를 내는 속도가 상대가 받아들이는 속도보다 빨라. 그래서 상대는 설레면서도 살짝 눌려 있어. 이건 마음이 없는 게 아니라 속도 차이야.',
  ],
  水: [
    '네 마음은 깊은데 겉으로 나오는 건 10분의 1이야. 상대는 그 10분의 1만 보고 "이 사람은 나를 얼마나 좋아하나"를 재고 있어.',
    '네가 혼자 정리하는 시간이 길어질수록 상대는 "혹시 마음이 식었나" 하고 읽어. 네 안에서는 정리인데, 상대에게는 이별의 신호로 보여.',
  ],
};

const LOVE_BODY = [
  '속마음을 한 줄로 줄이면 이거야. **상대는 네가 생각하는 것보다 너를 더 신경 쓰고 있어. 다만 그걸 표현할 언어가 없어서 엉뚱한 방식으로 나와.** 연락이 짧아지는 날, 갑자기 다른 얘기를 꺼내는 날이 다 그 사람 나름의 신호야.',
  '상대의 진심은 "지금 어디까지 왔는지"보다 "앞으로 같이 갈 생각이 있는지"에 있어. 그래서 지금 네가 확인해야 할 건 애정의 양이 아니라 방향이야. 방향이 맞으면 속도는 늦어도 돼.',
  '네가 서운함을 말할 때 "너는 왜 이래"로 시작하면 상대는 변명부터 준비해. "나는 이럴 때 이렇게 느껴"로 시작하면 상대는 방어를 풀어. 같은 말도 이 순서 하나로 결과가 갈려.',
];

const LOVE_TIMING = [
  '이번 주는 화요일과 목요일 저녁대에 대화가 잘 풀려. 상대가 그 시간대에 비교적 마음이 열려 있어. 무거운 얘기는 주말 낮으로 미루고, 이번 주에는 가벼운 것부터.',
  '이번 달은 상대의 생활 리듬이 바뀌는 구간이라 연락 패턴이 흔들려. 그걸 마음의 변화로 읽지 마. 한 번은 네가 텀을 길게 두고 기다려봐, 상대가 먼저 움직이는 게 보일 거야.',
  '이번 주는 감정이 앞서기 쉬운 구간이야. 하고 싶은 말이 세 문장을 넘으면 하루 미뤄. 미룬 말은 절반이 필요 없어져.',
];

const LOVE_ACTION = [
  '연락 텀이 길어졌을 때 "바빴어?"로 시작하지 말고, 상대가 관심 있어 하는 이야기 하나를 던져. 답이 오면 거기서부터 이어가.',
  '이번 주에 한 번, 다음에 뭘 같이 할지를 구체적으로 물어봐. "언제 볼까"가 아니라 "다음 주 토요일 저녁 어때".',
  '좋았던 순간을 하나 콕 집어서 말해줘. "그때 네가 ○○ 해줬을 때 좋았어"는 어떤 선물보다 오래 남아.',
  '지금 서운한 게 있다면 그걸 요구가 아니라 정보로 말해. "나 이럴 때 서운해"까지만.',
];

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

const MONEY_PATTERN = {
  many: '네 사주엔 재성이 여러 개야. 벌이가 한 갈래가 아니라 여러 갈래로 도는 구조라, 한 곳이 막혀도 다른 데서 들어와. 대신 관리가 안 되면 어디로 새는지 본인도 몰라.',
  none: '네 사주엔 재성이 거의 없어. 이건 "돈 복이 없다"가 아니라 "돈이 직접 오는 경로가 아니라 내 실력·명성·사람을 통해 온다"는 뜻이야. 그래서 네가 뭘 잘하는지가 곧 월급이 돼.',
  normal: '네 사주엔 재성이 한두 개로 균형 잡혀 있어. 크게 터지진 않아도 새는 구멍이 적어서, 1년 단위로 보면 오히려 남는 쪽이야.',
};

const MONEY_LEAK = [
  '이번 달 새는 곳은 사람이다. 모임·경조사·밥값에서 예상보다 크게 나가. 1인당 얼마로 정해두고 그 선을 넘지 마.',
  '이번 달 새는 곳은 충동이다. 밤 11시 이후의 결제는 하루 미뤄. 그 하루가 이번 달 지출의 3분의 1을 막아.',
  '이번 달 새는 곳은 구독·고정비다. 안 쓰는 결제 하나만 정리해도 이번 달이 달라져.',
  '이번 달 새는 곳은 "나중에 정산"이다. 같이 쓴 돈을 그날 정산하지 않으면 잊어버려. 그날 보내.',
];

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

/* ───────────────────────── 메인 빌더 ───────────────────────── */

/**
 * @param {object} saju computeSaju 결과
 * @param {'love'|'money'|'career'|'match'} questionId
 * @param {object} [opts] { today: 'YYYY-MM-DD', partner: computeSaju 결과, partnerName }
 */
export function buildReport(saju, questionId, opts = {}) {
  if (!saju || !saju.ok) throw new Error('사주 데이터가 필요해요.');
  const today = opts.today || kstTodayString();
  const key = sajuKeyOf(saju);
  const pick = makePicker(`${key}|${questionId}|${today.slice(0, 7)}`);
  const flow = flowOf(saju, today);
  const base = factorParagraphs(saju, `${key}|${questionId}`);
  const dm = saju.dayMaster;
  const master = DAY_MASTER[dm.ko];

  if (questionId === 'love') {
    const palace = spousePalace(saju);
    const hot = saju.strength.supportPct >= 55;
    const monthLine = `이번 달(${flow.monthGanji})은 네 일간 기준 ${flow.monthTenGod}의 달이야. ${FLOW_LINE[flow.monthGroup][pick([0, 1])]}`;
    const sections = [
      { heading: `네 사주부터 : ${dm.ko}${ELEMENT_HANJA[dm.el]}`, paragraphs: [base[0], base[2]] },
      { heading: '사주에서 눈에 띄는 것', paragraphs: base.slice(3).filter(Boolean) },
      { heading: '지금 이 관계의 온도', paragraphs: [LOVE_OPEN[hot ? '火' : '水'][pick([0, 1])], LOVE_BODY[0]] },
      { heading: '이 사람이 원하는 것', paragraphs: [SPOUSE_PALACE_TEXT[palace.group], master.love] },
      { heading: '겉으로 보이는 것과 속마음', paragraphs: [LOVE_BODY[1]] },
      { heading: '이렇게 하면 흔들림이 풀린다', paragraphs: [LOVE_BODY[2]] },
      { heading: '이번 주 타이밍', paragraphs: [LOVE_TIMING[pick([0, 1, 2])], monthLine] },
    ];
    const oneLiners = hot
      ? [
          '네 쪽 온도가 반 박자 높아. 재촉하는 대신 한 번 비워주면 상대가 먼저 움직여.',
          '상대는 네가 확실한 사람이라 안심하고 있어. 그 안심이 무관심처럼 보이는 것뿐이야.',
          '지금은 밀어붙일 때가 아니라, 한 번 물러서서 상대가 오게 만드는 구간이야.',
        ]
      : [
          '마음은 이미 네 쪽에 있는데, 말이 그걸 못 따라가고 있어. 확인하려 들지 말고 한 번 기다려봐.',
          '네가 아끼는 마음이 상대에겐 "관심 없음"으로 읽혀. 한 번만 먼저 말해봐, 판이 바뀌어.',
          '상대는 너를 놓치기 싫어서 일부러 속도를 늦추고 있어. 재촉하면 오히려 멀어져.',
        ];
    return {
      id: questionId,
      title: QUESTION_BY_ID[questionId].title,
      kicker: `일간 ${dm.ko}${ELEMENT_HANJA[dm.el]} · 배우자궁 ${palace.branch}(${palace.god}) · ${saju.strength.label}`,
      oneLiner: pick(oneLiners),
      sections,
      actions: [LOVE_ACTION[pick([0, 1, 2, 3])], LOVE_ACTION[(pick([0, 1, 2, 3]) + 1) % 4]],
      caution: `상대의 연락 텀만으로 마음을 재단하지 마. ${
        saju.strength.level === '신약' || saju.strength.level === '태약'
          ? '네 사주는 기다림에 약해서, 며칠만 비우면 먼저 결론을 내려버려.'
          : '네 사주는 밀어붙이는 힘이 세서, 확인하려고 몰아세우면 상대가 문을 닫아.'
      }`,
      closing: `${master.shadow}`,
      meta: { flow, today },
    };
  }

  if (questionId === 'money') {
    const group = flow.monthGroup;
    const jaeCount = saju.tenGodCounts['정재'] + saju.tenGodCounts['편재'];
    const pattern = jaeCount >= 3 ? MONEY_PATTERN.many : jaeCount === 0 ? MONEY_PATTERN.none : MONEY_PATTERN.normal;
    const moneyDays = flowingDays(saju, today, ['재성'], 4);
    const sections = [
      { heading: '네 사주의 돈 그릇', paragraphs: [pattern, jaePositionLine(saju), master.money] },
      { heading: '사주에서 눈에 띄는 것', paragraphs: base.slice(3).filter(Boolean) },
      {
        heading: '이번 달 돈의 흐름',
        paragraphs: [
          MONEY_BODY[group][pick([0, 1])],
          `이번 달 월운은 ${flow.monthGanji}, 네 일간 기준 ${flow.monthTenGod}의 자리야. ${FLOW_LINE[group][pick([0, 1])]}`,
        ],
      },
      { heading: '이번 달 새는 곳', paragraphs: [MONEY_LEAK[pick([0, 1, 2, 3])]] },
      {
        heading: '돈이 붙는 날',
        paragraphs: [
          `이번 달 남은 날 중 재성(돈) 기운이 오는 날은 ${daysPhrase(moneyDays)}이야. 큰 결정·청구·협상은 이 날들로 몰아.`,
          `들어오는 돈은 한 번에 크게 오는 쪽이 아니라 ${elementTone(dm.el)} 들어와 쌓여. 큰 한 방을 노리면 지고, 작은 수입을 여러 번 잡으면 이겨.`,
        ],
      },
    ];
    return {
      id: questionId,
      title: QUESTION_BY_ID[questionId].title,
      kicker: `이번 달 월운 ${flow.monthGanji} · ${flow.monthTenGod} · 재성 ${jaeCount}개`,
      oneLiner: pick([
        '이번 달은 버는 것보다 새는 걸 막는 쪽이 남는 달이야. 지출 한 줄만 정리해도 체감이 커.',
        '이번 달 돈은 네가 만든 걸 밖으로 꺼낼 때 들어와. 준비만 하면 그냥 지나가.',
        '이번 달은 작은 돈이 여러 번 들어오는 구조야. 큰 거 한 번 기다리다 놓치면 손해.',
      ]),
      sections,
      actions: [
        '이번 달 예상 지출을 세 줄로 적어봐. 적는 것만으로 새는 돈의 절반이 막혀.',
        `${flow.monthTenGod}의 달이니까 ${
          TEN_GOD_GROUP[flow.monthTenGod] === '재성' ? '미뤄둔 청구·정산을 이번 주에 끝내' : '수입 경로를 하나만 더 얇게 만들어봐'
        }.`,
      ],
      caution: '이번 달은 예정에 없던 지출이 한 번 생겨. 그때 다른 데서 아끼려고 하면 더 새. 그냥 인정하고 넘어가.',
      closing: `${STRENGTH_TEXT[saju.strength.level]} 이번 달만큼은 벌이보다 그릇부터 키워.`,
      meta: { flow, today },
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
    const sections = [
      { heading: '사주에서 눈에 띄는 것', paragraphs: base.slice(3).filter(Boolean) },
      { heading: '지금 움직여도 되는 달인가', paragraphs: [
        CAREER_BODY[group][pick([0, 1])],
        `이번 달 월운은 ${flow.monthGanji}, 네 일간 기준 ${flow.monthTenGod}의 자리야. ${FLOW_LINE[group][pick([0, 1])]}`,
      ] },
      { heading: '네가 이기는 자리', paragraphs: [master.work, CAREER_STRUCT[struct], gwanPositionLine(saju)] },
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
          `${saju.sinsal.some((s) => s.name === '역마살') ? '역마가 있는 사주라 움직이는 게 오히려 운을 열어.' : '역마가 없어서 큰 이동은 신중하게 판단해야 해. 대신 한 번 옮기면 오래 가.'} 관성 ${gwan}개, 식상 ${sik}개, 인성 ${in_}개 구조야.`,
          `이번 달 남은 날 중 움직이기 좋은 날(관성·식상)은 ${daysPhrase(moveDays)}이야. 지원·면접·발표는 이 날들로 잡아.`,
        ],
      },
    ];
    return {
      id: questionId,
      title: QUESTION_BY_ID[questionId].title,
      kicker: `${struct} · 관성 ${gwan} · 식상 ${sik} · 인성 ${in_}`,
      oneLiner: movNow
        ? '지금이 움직여도 되는 달이야. 미루면 다음 창은 석 달 뒤야.'
        : '지금은 버티는 달이야. 이번 달에 던지면 준비가 부족한 채로 나가게 돼.',
      sections,
      actions: [
        movNow ? '이번 주 안에 지원서·포트폴리오 초안을 끝내. 완벽하지 않아도 내는 게 이겨.' : '이번 달은 한 달치 준비를 쌓아. 다음 달 초에 던지면 판이 달라져.',
        '지금 다니는 자리에서 성과 하나를 숫자로 남겨둬. 그게 협상에서 제일 강한 카드야.',
      ],
      caution: '이번 달 감정적으로 사표를 던지면 다음 세 달이 힘들어져. 결정은 숫자(조건·시간·돈)로만 해.',
      closing: `${master.shadow}`,
      meta: { flow, today },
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
      kicker: `${aName} ${saju.pillars.day.ko} · ${bName} ${partner.pillars.day.ko}`,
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
  return [
    `🔮 궁금하면 500원`,
    `${q.emoji} ${q.title}`,
    `${chars} · 일간 ${saju.dayMaster.ko}${ELEMENT_HANJA[saju.dayMaster.el]}`,
    report && report.oneLiner ? `"${report.oneLiner}"` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** 무료 공개용 "오늘의 핵심 한 줄" */
export function freeTeaser(saju) {
  const dl = dailyLine(saju);
  const { most, missing } = ohangSummary(saju);
  return {
    ...dl,
    elementNote: missing.length
      ? `${missing.map((e) => ELEMENT_HANJA[e]).join('·')} 기운이 비어 있어. 오늘은 그 기운을 채우는 쪽(색·장소·사람)이 도움이 돼.`
      : `${ELEMENT_HANJA[most]} 기운이 강한 사주야. 오늘은 그 힘을 밖으로 쓰면 운이 붙어.`,
  };
}
