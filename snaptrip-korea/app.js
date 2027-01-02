/* SnapTrip Korea — PWA front-end (vanilla JS, no build step)
 *
 * Flow: photos → (live Worker API or built-in demo) → recognized place cards
 *       → nearest-neighbour route timeline → KRW/USD budget → share link (#plan=…)
 *
 * Privacy: photos are read locally (EXIF GPS parsed in exif.js), resized to 768px on
 * a canvas, and only sent when a live API answers. Nothing is uploaded in demo mode.
 */
(function () {
  'use strict';

  var E = window.KPTEngine;
  var ExifReader = window.KPTExif;

  var MAX_PHOTOS = 5;
  var MAX_PLACES = 6;
  var DEFAULT_ORIGIN = 'seoul'; // v18: start from Seoul Station unless the visitor changes it

  /* v18 local Korea photo assets (public/assets/, Wikimedia Commons CC0 / CC BY / CC BY-SA). */
  var SPOT_IMG = {
    'gyeongbokgung': './assets/spot-gyeongbokgung.jpg',
    'bukchon-hanok-village': './assets/spot-bukchon-hanok-village.jpg',
    'insadong': './assets/spot-insadong.jpg',
    'gwangjang-market': './assets/spot-gwangjang-market.jpg',
    'changdeokgung': './assets/spot-changdeokgung.jpg',
    'namsan-seoul-tower': './assets/spot-namsan-seoul-tower.jpg',
    'myeongdong': './assets/spot-myeongdong.jpg',
    'starfield-library': './assets/spot-starfield-library.jpg',
    'lotte-world-tower': './assets/spot-lotte-world-tower.jpg',
    'banpo-hangang-park': './assets/spot-banpo-hangang-park.jpg',
    'gamcheon-culture-village': './assets/spot-gamcheon-culture-village.jpg',
    'haeundae-beach': './assets/spot-haeundae-beach.jpg',
    'gwangalli-beach': './assets/spot-gwangalli-beach.jpg'
  };

  /* Free trial + paid Travel Passes (USD, one-time).
   * SnapTrip Korea is not a free tool: the first 3 photos are free, then a pass unlocks more. */
  var TRIAL_PHOTOS = 3;
  var TRIAL_KEY = 'kpt_trial_v1'; // localStorage → { used: n }
  var PASS_KEY = 'kpt_pass_v1'; // localStorage → { tier: 'beta' | pass id, activatedAt }
  var BETA_TIER = 'beta';
  var BETA_PASS_NAME = 'Beta Preview Pass';
  var BETA_PASS_NAME_KO = '베타 미리보기 패스';
  var PASSES = [
    { id: 'pass-3day', days: 3, name: '3-Day Pass', price: '$2.99', photos: 'Up to 15 photos', itinerary: 'Up to 3-day itinerary', usd: 2.99, usdCents: 299, krw: 4500, krwLabel: '₩4,500', photoLimit: 15, name_ko: '3일 패스', photos_ko: '사진 15장까지', itinerary_ko: '최대 3일 일정' },
    { id: 'pass-5day', days: 5, name: '5-Day Pass', price: '$4.99', photos: 'Up to 30 photos', itinerary: 'Up to 5-day itinerary', usd: 4.99, usdCents: 499, krw: 7500, krwLabel: '₩7,500', photoLimit: 30, name_ko: '5일 패스', photos_ko: '사진 30장까지', itinerary_ko: '최대 5일 일정' },
    { id: 'pass-7day', days: 7, name: '7-Day Pass', price: '$6.99', photos: 'Up to 50 photos', itinerary: 'Up to 7-day itinerary', popular: true, usd: 6.99, usdCents: 699, krw: 9900, krwLabel: '₩9,900', photoLimit: 50, name_ko: '7일 패스', photos_ko: '사진 50장까지', itinerary_ko: '최대 7일 일정' },
    { id: 'pass-15day', days: 15, name: '15-Day Pass', price: '$9.99', photos: 'Up to 100 photos', itinerary: 'Up to 15-day itinerary', usd: 9.99, usdCents: 999, krw: 14900, krwLabel: '₩14,900', photoLimit: 100, name_ko: '15일 패스', photos_ko: '사진 100장까지', itinerary_ko: '최대 15일 일정' },
    { id: 'pass-30day', days: 30, name: '30-Day Pass', price: '$14.99', photos: 'Unlimited photos', itinerary: 'Up to 30-day itinerary', usd: 14.99, usdCents: 1499, krw: 21900, krwLabel: '₩21,900', photoLimit: null, name_ko: '30일 패스', photos_ko: '사진 무제한', itinerary_ko: '최대 30일 일정' }
  ];
  var MULTI_DAY_OPTIONS = [2, 3, 5, 7, 15, 30];

  /* Open Beta Free mode: every feature (multi-day 2–30 d, more than 3 photos) is free until the end of
   * BETA_FREE_UNTIL (Asia/Seoul). Flip this one date to a past date to switch back to the paid
   * Travel Pass flow — the 5 passes, PayPal SPB checkout and trial logic below stay intact behind it. */
  var BETA_FREE_UNTIL = '2027-01-15';
  var APP_VERSION = '1.17.0';
  var SW_CACHE_NAME = 'snaptrip-korea-shell-v32';
  var FEEDBACK_MAILTO = 'halfmoonface7777@gmail.com';
  var REPORT_ISSUE_TYPES = ['wrong_place', 'transport_cost', 'hours_fee', 'other'];

  /* v17 affiliate slots: OFF until public/affiliate-offers.json has "enabled": true and deep links.
   * Every link opens in a new tab with rel="sponsored noopener noreferrer" and never shows a raw URL. */
  var AFF_OFFERS_URL = './affiliate-offers.json';
  var AFF_DISCLOSURE_DEFAULT = 'Some booking links are affiliate links — we may earn a small commission at no extra cost to you.';
  var AFF_TICKET_CATEGORIES = { royal_palace: 1, landmark: 1, museum: 1, nature: 1, theme_park: 1, observation_deck: 1, aquarium: 1 };
  var AFF_TOUR_CITIES = { Seoul: 1, Busan: 1, Gyeongju: 1, Jeju: 1, Incheon: 1, Gangneung: 1, Jeonju: 1, Suwon: 1, Sokcho: 1 };
  var AFF_AIRPORT_ORIGINS = { icn: 1, us: 1, jp: 1, sg: 1, eu: 1 };
  var AFF_OVERSEAS_ORIGINS = { us: 1, jp: 1, sg: 1, eu: 1 };

  /* v18.2 editorial guides: plain kculture-insider.com reading links (NOT affiliate — no sponsored rel,
   * no commission). Config: public/editorial-guides.json → hub line, leg/budget/place matches and
   * date-windowed seasonal links (Asia/Seoul). Every link opens a new tab with
   * utm_source=snaptrip&utm_medium=result_guide. */
  var EDITORIAL_GUIDES_URL = './editorial-guides.json';
  var EDITORIAL_REL = 'noopener noreferrer';

  var FX = E ? E.FX_USD_KRW : 1450;
  var PORTONE_SDK_SRC = 'https://cdn.portone.io/v2/browser-sdk.js';
  var STORAGE_KEY = 'kpt_api_base_v1';
  // Built-in live AI endpoint (Cloudflare Worker deployed by the owner). Used whenever the
  // visitor has not saved a custom Worker address; '' (explicit Reset to demo) disables live AI.
  var DEFAULT_API_BASE = 'https://snaptrip-korea-api.halfmoonface77.workers.dev';
  var DEMO_STORAGE_VALUE = 'demo';
  var START_TIME = '09:30';

  var LINKS = {
    kdp: 'https://www.amazon.com/dp/B0HTZFLQZJ',
    kdpFood: 'https://www.amazon.com/dp/B0HV2SHSLX',
    blog: 'https://www.kculture-insider.com/?utm_source=photo_trip&utm_medium=app&utm_campaign=cta_banner'
  };

  var SAMPLES = {
    'seoul-classics': { label: 'Seoul Classics', label_ko: '서울 클래식 명소', ids: ['gyeongbokgung', 'bukchon-hanok-village', 'insadong', 'gwangjang-market'] },
    'royal-night': { label: 'Palace & Night View', label_ko: '궁궐 & 야경', ids: ['changdeokgung', 'namsan-seoul-tower', 'myeongdong'] },
    'gangnam-skyline': { label: 'Gangnam Skyline', label_ko: '강남 스카이라인', ids: ['starfield-library', 'lotte-world-tower', 'banpo-hangang-park'] },
    'busan-day': { label: 'Busan in a Day', label_ko: '부산 하루 코스', ids: ['gamcheon-culture-village', 'jagalchi-market', 'haeundae-beach', 'gwangalli-beach'] },
    'one-wonder': { label: 'One Photo Wonder', label_ko: '사진 한 장', ids: ['gyeongbokgung'] }
  };

  var CATEGORY = {
    royal_palace: { icon: 'landmark', label: 'Palace', label_ko: '궁궐' },
    hanok_village: { icon: 'home', label: 'Hanok village', label_ko: '한옥마을' },
    traditional_street: { icon: 'sparkles', label: 'Traditional street', label_ko: '전통 거리' },
    market: { icon: 'store', label: 'Market', label_ko: '시장' },
    food_market: { icon: 'store', label: 'Seafood market', label_ko: '수산시장' },
    shopping_street: { icon: 'shopping-bag', label: 'Shopping street', label_ko: '쇼핑 거리' },
    observation_deck: { icon: 'building', label: 'Observation deck', label_ko: '전망대' },
    neighborhood: { icon: 'music', label: 'Neighborhood', label_ko: '번화가' },
    cafe_district: { icon: 'coffee', label: 'Café district', label_ko: '카페 거리' },
    park: { icon: 'trees', label: 'Riverside park', label_ko: '강변 공원' },
    museum: { icon: 'landmark', label: 'Museum', label_ko: '박물관' },
    library: { icon: 'book-open', label: 'Library', label_ko: '도서관' },
    beach: { icon: 'waves', label: 'Beach', label_ko: '해변' },
    village: { icon: 'palette', label: 'Art village', label_ko: '예술 마을' },
    landmark: { icon: 'camera', label: 'Landmark', label_ko: '랜드마크' },
    food: { icon: 'utensils', label: 'Food', label_ko: '음식' },
    cafe: { icon: 'coffee', label: 'Café', label_ko: '카페' },
    nature: { icon: 'trees', label: 'Nature', label_ko: '자연' },
    shopping: { icon: 'shopping-bag', label: 'Shopping', label_ko: '쇼핑' },
    temple: { icon: 'landmark', label: 'Temple', label_ko: '사찰' },
    theme_park: { icon: 'ticket', label: 'Theme park', label_ko: '테마파크' },
    aquarium: { icon: 'waves', label: 'Aquarium', label_ko: '아쿠아리움' }
  };
  var CATEGORY_DEFAULT = { icon: 'map-pin', label: 'Place', label_ko: '장소' };

  var CONFIDENCE = {
    high: { label: 'High confidence', label_ko: '신뢰도 높음', cls: 'high' },
    medium: { label: 'Likely match', label_ko: '유력한 후보', cls: 'medium' },
    low: { label: 'Low confidence — please check', label_ko: '신뢰도 낮음 — 확인 필요', cls: 'low' }
  };

  /* Korean names for the 154 seed cities (used in day headers, KTX legs and the city optgroups). */
  var CITY_KO = {
    Andong: '안동', Ansan: '안산', Anseong: '안성', Anyang: '안양', Asan: '아산', Boeun: '보은', Bonghwa: '봉화', Boryeong: '보령', Boseong: '보성', Buan: '부안',
    Busan: '부산', Buyeo: '부여', Changnyeong: '창녕', Changwon: '창원', Cheonan: '천안', Cheongdo: '청도', Cheongju: '청주', Cheongsong: '청송', Cheongyang: '청양', Cheorwon: '철원',
    Chilgok: '칠곡', Chuncheon: '춘천', Chungju: '충주', Daegu: '대구', Daejeon: '대전', Damyang: '담양', Dangjin: '당진', Danyang: '단양', Dongducheon: '동두천', Donghae: '동해',
    Eumseong: '음성', Gangjin: '강진', Gangneung: '강릉', Gapyeong: '가평', Geochang: '거창', Geoje: '거제', Geumsan: '금산', Gijang: '기장', Gimcheon: '김천', Gimhae: '김해',
    Gimje: '김제', Gimpo: '김포', Gochang: '고창', Goesan: '괴산', Goheung: '고흥', Gongju: '공주', Goryeong: '고령', Goseong: '고성', Goyang: '고양', Gumi: '구미',
    Gunpo: '군포', Gunsan: '군산', Gurye: '구례', Gwacheon: '과천', Gwangju: '광주', Gwangmyeong: '광명', Gwangyang: '광양', Gyeongju: '경주', Gyeryong: '계룡', Haenam: '해남',
    Haman: '함안', Hampyeong: '함평', Hamyang: '함양', Hanam: '하남', Hapcheon: '합천', Hoengseong: '횡성', Hongcheon: '홍천', Hongseong: '홍성', Hwacheon: '화천', Hwaseong: '화성',
    Hwasun: '화순', Icheon: '이천', Iksan: '익산', Imsil: '임실', Incheon: '인천', Inje: '인제', Jangheung: '장흥', Jangseong: '장성', Jangsu: '장수', Jecheon: '제천',
    Jeju: '제주', Jeongeup: '정읍', Jeongseon: '정선', Jeonju: '전주', Jinan: '진안', Jincheon: '진천', Jindo: '진도', Jinju: '진주', Miryang: '밀양', Mokpo: '목포',
    Muan: '무안', Muju: '무주', Mungyeong: '문경', Naju: '나주', Namhae: '남해', Namwon: '남원', Namyangju: '남양주', Nationwide: '전국', Nonsan: '논산', Osan: '오산',
    Paju: '파주', Pocheon: '포천', Pohang: '포항', Pyeongchang: '평창', Pyeongtaek: '평택', Samcheok: '삼척', Sancheong: '산청', Sangju: '상주', Sejong: '세종', Seocheon: '서천',
    Seogwipo: '서귀포', Seongju: '성주', Seongnam: '성남', Seosan: '서산', Seoul: '서울', Siheung: '시흥', Sinan: '신안', Sokcho: '속초', Sunchang: '순창', Suncheon: '순천',
    Suwon: '수원', Taean: '태안', Taebaek: '태백', Tongyeong: '통영', Uijeongbu: '의정부', Uiryeong: '의령', Uiseong: '의성', Uiwang: '의왕', Uljin: '울진', Ulleung: '울릉',
    Ulleungdo: '울릉도', Ulsan: '울산', Wando: '완도', Wanju: '완주', Wonju: '원주', Yanggu: '양구', Yangju: '양주', Yangpyeong: '양평', Yangsan: '양산', Yangyang: '양양',
    Yecheon: '예천', Yeoju: '여주', Yeoncheon: '연천', Yeongam: '영암', Yeongcheon: '영천', Yeongdeok: '영덕', Yeongdong: '영동', Yeonggwang: '영광', Yeongju: '영주', Yeongwol: '영월',
    Yeongyang: '영양', Yeosu: '여수', Yesan: '예산', Yongin: '용인'
  };

  var state = {
    spots: [],
    byId: new Map(),
    cityGroups: [],
    searchText: new Map(),
    photos: [],
    places: [],
    mode: 'full_day',
    days: 3,
    trip: null,
    source: 'demo',
    notice: null,
    shared: false,
    apiBase: '',
    apiStatus: 'unknown',
    busy: false,
    photoSeq: 0,
    placeSeq: 0,
    planSeq: 0,
    toastTimer: null,
    installPrompt: null,
    trialUsed: 0,
    activePass: null,
    selectedPassId: 'pass-7day',
    modalCtx: null,
    modalOpen: false,
    pendingAnalysis: false,
    lastFocus: null,
    lang: 'en',
    apiStatusInfo: null,
    processingKeys: null,
    processingIdx: 0,
    /* trip cost extras */
    style: 'standard',
    people: 1,
    origin: DEFAULT_ORIGIN,
    originCoords: null,
    geoBusy: false,
    geoError: null,
    geoAutoTried: false,
    lodging: 'auto',
    experiences: {},
    expTouched: {},
    standardTotal: null,
    /* collapsible UI */
    multiOpen: false,
    openSwapKey: null,
    mapOpen: false,
    leaflet: 'idle',
    leafletWaiters: [],
    mapInstance: null,
    mapLayer: null,
    /* issue report sheet */
    reportOpen: false,
    reportLastFocus: null,
    reportIssue: 'wrong_place',
    reportBusy: false,
    /* true once the owner opened the app with ?lang=ko (keeps the EN/한 toggle available) */
    ownerPreview: false,
    /* v17 affiliate slots (affiliate-offers.json; enabled:false → nothing is rendered) */
    aff: null,
    /* v18.2 editorial guides (editorial-guides.json; null → nothing is rendered) */
    guides: null
  };

  /* ------------------------------------------------------------------ */
  /* Tiny helpers                                                        */
  /* ------------------------------------------------------------------ */

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ------------------------------------------------------------------ */
  /* v18 inline SVG icons (Lucide-style, 1.75 stroke, monochrome)         */
  /* ------------------------------------------------------------------ */

  var ICONS = {
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
    'map-pin': '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M11 11v2"/>',
    utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
    train: '<rect width="16" height="16" x="4" y="3" rx="2"/><path d="M4 11h16"/><path d="M12 3v8"/><path d="m8 19-2 3"/><path d="m18 22-2-3"/><path d="M8 15h.01"/><path d="M16 15h.01"/>',
    walk: '<path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z"/><path d="M16 17h4"/><path d="M4 13h4"/>',
    bus: '<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>',
    plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    taxi: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    'book-open': '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
    map: '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15"/><path d="M9 3.236v15"/>',
    navigation: '<polygon points="3 11 22 2 13 21 11 13 3 11"/>',
    calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
    locate: '<line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    landmark: '<path d="M3 22h18"/><path d="M6 18v-7"/><path d="M10 18v-7"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="m12 2 8 5H4z"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-6h6v6"/>',
    sparkles: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
    store: '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/><path d="M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7"/>',
    'shopping-bag': '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
    building: '<rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    coffee: '<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>',
    trees: '<path d="M10 10v.2A3 3 0 0 1 8.9 16H5a3 3 0 0 1-1-5.8V10a3 3 0 0 1 6 0Z"/><path d="M7 16v6"/><path d="M13 19v3"/><path d="M12 19h8.3a1 1 0 0 0 .7-1.7L18 14h.3a1 1 0 0 0 .7-1.7L16 9.7V9a3 3 0 0 0-6 0v.7l-2.3 2.6a1 1 0 0 0 .7 1.7H9l-3 3.3a1 1 0 0 0 .7 1.7H12Z"/>',
    waves: '<path d="M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>',
    palette: '<circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    'shield-check': '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>'
  };

  /** Inline Lucide-style SVG icon markup (aria-hidden, currentColor). */
  function icon(name, cls) {
    var body = ICONS[name];
    if (!body) return '';
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }

  function spotImg(spotId) {
    return spotId && SPOT_IMG[spotId] ? SPOT_IMG[spotId] : '';
  }

  function wait(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function todayLocal() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  /** Date used for the plan (opening-day warnings, seasonal hours, sunset). Test hook: window.__KPT_PLAN_DATE__. */
  function planDate() {
    var hook = typeof window !== 'undefined' ? window.__KPT_PLAN_DATE__ : null;
    return (typeof hook === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(hook)) ? hook : todayLocal();
  }

  function hashString(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h;
  }

  function krwRange(lo, hi) {
    if (lo === hi) return E.formatWon(lo);
    return E.formatWon(lo) + '–' + E.formatNumber(hi);
  }

  function usdRange(lo, hi) {
    if (lo === hi) return '$' + lo;
    return '$' + lo + '–' + hi;
  }

  function categoryInfo(cat) {
    return CATEGORY[cat] || CATEGORY_DEFAULT;
  }

  /** Group spots by city once at boot so 200+ option lists build fast on every render. */
  function groupSpotsByCity(list) {
    var byCity = {};
    var order = [];
    (list || []).forEach(function (s) {
      var city = s.city || 'Other';
      if (!byCity[city]) {
        byCity[city] = [];
        order.push(city);
      }
      byCity[city].push(s);
    });
    return order.map(function (city) {
      return { city: city, spots: byCity[city] };
    });
  }

  /** "Name · 한글명" when the DB has a Korean name — Korean name first in KO mode. */
  function spotLabel(spot) {
    if (isKo() && spot.name_ko) return spot.name_ko + (spot.name_en ? ' · ' + spot.name_en : '');
    return spot.name_en + (spot.name_ko ? ' · ' + spot.name_ko : '');
  }

  function isNumber(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function toast(message, kind, durationMs) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      el.className = 'toast';
    }, durationMs || 2800);
  }

  function fetchWithTimeout(url, options, ms) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        reject(new Error('timeout'));
      }, ms || 15000);
      fetch(url, options).then(
        function (res) {
          clearTimeout(timer);
          resolve(res);
        },
        function (err) {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  /* ------------------------------------------------------------------ */
  /* English / 한국어 copy + language switch                             */
  /* ------------------------------------------------------------------ */

  /* Every user-facing string lives here. `en` MUST keep the exact wording the
   * app shipped with (EN is the default for foreign travelers); `ko` is the
   * natural Korean version shown when the header toggle or ?lang=ko is used. */
  var DICT = {
    /* document + static shell */
    docTitle: { en: 'SnapTrip Korea — Snap a photo. Get the spot, the cost, and the plan.', ko: 'SnapTrip Korea — 사진 한 장으로 장소·비용·일정까지.' },
    metaDesc: { en: 'Upload any photo from your Korea trip — or one you want to recreate — and we’ll identify the place, estimate admission and meal costs, and build a smart route around it. Try 3 photos free, then unlock full multi-day Travel Passes. No app download.', ko: '한국 여행 사진을 올리면 AI가 장소를 인식하고 입장료·식비를 계산해 스마트한 동선을 만들어 줍니다. 사진 3장 무료 체험, 이후 여러 날 여행 패스를 잠금 해제하세요. 앱 설치 없음.' },
    skipToContent: { en: 'Skip to content', ko: '본문으로 건너뛰기' },
    brandTag: { en: 'Your photo is the itinerary.', ko: '사진이 곧 여행 일정.' },
    langToggleAria: { en: 'Language', ko: '언어' },
    settingsAria: { en: 'Settings', ko: '설정' },
    settingsTitle: { en: 'Settings', ko: '설정' },
    closeSettingsAria: { en: 'Close settings', ko: '설정 닫기' },
    apiStatusChecking: { en: 'Checking connection…', ko: '연결 확인 중…' },
    apiStatusDemo: { en: 'Demo mode — built-in Korea spot database (no live AI connected).', ko: '데모 모드 — 내장 한국 관광지 DB (실시간 AI 미연결).' },
    apiStatusLive: { en: 'Live AI connected — {n} curated places ready.', ko: '실시간 AI 연결됨 — 검증된 {n}곳 준비 완료.' },
    apiStatusNoKey: { en: 'API reachable, but no AI key is set — demo mode is active.', ko: 'API는 응답하지만 AI 키가 없어요 — 데모 모드로 작동 중.' },
    liveAiEndpointLabel: { en: 'Live AI endpoint <span class="optional">(optional)</span>', ko: '실시간 AI 엔드포인트 <span class="optional">(선택)</span>' },
    liveAiHint: { en: 'Live AI is on by default. Leave empty and Save to use the built-in live endpoint, or paste your own Cloudflare Worker address to override it. Reset to demo turns live AI off completely — nothing is uploaded. You can also paste the full Worker address including /api.', ko: '실시간 AI는 기본으로 켜져 있어요. 비워 두고 저장하면 기본 제공 엔드포인트를 쓰고, 직접 만든 Cloudflare Worker 주소를 붙여넣으면 그 주소로 바뀝니다. 데모로 초기화하면 실시간 AI가 완전히 꺼져 아무것도 전송되지 않아요. /api가 포함된 전체 Worker 주소를 붙여넣어도 됩니다.' },
    save: { en: 'Save', ko: '저장' },
    resetToDemo: { en: 'Reset to demo', ko: '데모로 초기화' },
    settingsPrivacy: { en: 'Photos are resized on your device to 768px before anything is sent. In live mode they are analyzed in memory and never stored. Demo mode sends nothing at all.', ko: '사진은 전송 전에 기기에서 768px로 줄여요. 실시간 모드에서는 메모리에서 분석만 하고 저장하지 않아요. 데모 모드에서는 아무것도 전송하지 않아요.' },
    trialPassLabel: { en: 'Trial & Travel Pass', ko: '무료 체험 & 여행 패스' },
    resetTrialBtn: { en: 'Reset trial & beta pass (beta testers)', ko: '체험 횟수 & 베타 패스 초기화 (베타 테스터용)' },

    /* upload screen */
    heroEyebrow: { en: 'Korea travel journal', ko: '한국 여행 저널' },
    heroTitle: { en: 'Snap a photo. Get the route & cost.', ko: '사진 한 장으로 장소·비용·일정까지.' },
    heroSub: { en: 'Turn Korea travel photos into a timed itinerary, map, and budget.', ko: '한국 여행 사진을 올리면 시간별 일정, 지도, 예산으로 정리해 드려요.' },
    viewPasses: { en: 'View Passes', ko: '패스 보기' },
    dropzoneAria: { en: 'Upload your Korea photos: drag and drop, or press Enter to choose files', ko: '한국 여행 사진 올리기: 끌어다 놓거나 Enter를 눌러 파일 선택' },
    dropzoneTitle: { en: 'Add your Korea photos', ko: '한국 여행 사진 추가' },
    dropzoneCta: { en: 'Choose travel photos', ko: '여행 사진 선택' },
    dropzoneSub: { en: 'Up to 5 photos · JPG, PNG, WebP', ko: '최대 5장 · JPG, PNG, WebP' },
    dropzoneTrySample: { en: 'Try a sample trip', ko: '샘플 여행 체험해 보기' },
    analyzeBtn: { en: 'Analyze my photos', ko: '내 사진 분석하기' },
    uploadPrivacy: { en: 'Photos are analyzed privately to identify spots and are never stored.', ko: '사진은 장소를 확인하기 위해서만 비공개로 분석되고 저장되지 않아요.' },
    sampleBtn: { en: 'Sample', ko: '샘플 체험' },
    sampleCaption: { en: 'No photo? Start from a sample trip.', ko: '사진이 없나요? 샘플 여행으로 시작해 보세요.' },
    sampleRowAria: { en: 'Sample photo sets', ko: '샘플 사진 세트' },
    sampleSeoulClassics: { en: 'Seoul Classics', ko: '서울 클래식 명소' },
    sampleRoyalNight: { en: 'Palace & Night View', ko: '궁궐 & 야경' },
    sampleGangnamSkyline: { en: 'Gangnam Skyline', ko: '강남 스카이라인' },
    sampleBusanDay: { en: 'Busan in a Day', ko: '부산 하루 코스' },
    sampleOneWonder: { en: 'One Photo Wonder', ko: '사진 한 장' },
    featuresAria: { en: 'What you get', ko: '제공 기능' },
    featurePlaceTitle: { en: 'Place recognition', ko: '장소 인식' },
    featurePlaceDesc: { en: 'Confidence score per photo, with a one-tap swap if we guess wrong.', ko: '사진마다 신뢰도 점수, 틀리면 한 번에 장소 변경.' },
    featureRouteTitle: { en: 'Route & transport', ko: '동선 & 교통' },
    featureRouteDesc: { en: 'Subway station + exit, ride time, and the taxi fare for every leg.', ko: '지하철역·출구, 이동 시간, 구간별 택시 요금까지.' },
    featureBudgetTitle: { en: 'Budget in KRW & USD', ko: '원화·달러 예산' },
    featureBudgetDesc: { en: 'Admission, meals, snacks and transit — a per-person estimate range.', ko: '입장료, 식비, 간식, 교통비 — 1인 예상 범위.' },

    /* processing */
    processingTitle: { en: 'Analyzing your photo…', ko: '사진을 분석하는 중…' },
    processingSub: { en: 'This usually takes 5–10 seconds. Keep this tab open — we’ll show your result here.', ko: '보통 5~10초 걸려요. 이 탭을 열어 두세요 — 결과가 여기에 나와요.' },
    stepReading: { en: 'Reading photo info & EXIF GPS…', ko: '사진 정보 & EXIF GPS 읽는 중…' },
    stepReadingSample: { en: 'Reading photo metadata (sample set)…', ko: '사진 메타데이터 읽는 중 (샘플 세트)…' },
    stepIdentifying: { en: 'Identifying spot…', ko: '장소 파악 중…' },
    stepEstimating: { en: 'Estimating costs…', ko: '비용 추정 중…' },
    stepBuilding: { en: 'Building route…', ko: '동선 짜는 중…' },

    /* results screen */
    resultsEyebrow: { en: 'Your photo trip plan', ko: '사진 여행 일정' },
    resultsTitle: { en: 'Your trip at a glance', ko: '한눈에 보는 여행' },
    startOver: { en: 'Start over', ko: '처음으로' },
    planLengthAria: { en: 'Plan length', ko: '일정 길이' },
    modeHalfDay: { en: 'Half-day', ko: '반나절' },
    modeFullDay: { en: '1-Day', ko: '1일' },
    modeMultiDay: { en: 'Multi-day', ko: '여러 날' },
    multiDayAria: { en: 'Multi-day itinerary length (Travel Pass)', ko: '여러 날 일정 길이 (여행 패스)' },

    /* origin bar */
    originLabel: { en: 'From', ko: '출발' },
    originAria: { en: 'Departure point', ko: '출발지 선택' },
    originMyLocation: { en: 'My location', ko: '내 위치' },
    originIcn: { en: 'Incheon Airport (ICN)', ko: '인천공항 (ICN)' },
    originSeoul: { en: 'Seoul Station', ko: '서울역' },
    originBusan: { en: 'Busan Station', ko: '부산역' },
    originJeju: { en: 'Jeju Airport', ko: '제주공항' },
    originOverseasGroup: { en: 'From abroad', ko: '해외 출발' },
    originUs: { en: 'USA (LA/NY)', ko: '미국 (LA/NY)' },
    originJp: { en: 'Japan (Tokyo)', ko: '일본 (도쿄)' },
    originSg: { en: 'Singapore', ko: '싱가포르' },
    originEu: { en: 'Europe (London/Paris)', ko: '유럽 (런던/파리)' },
    originGeoHint: { en: 'Tap “Use my location” to start from where you are.', ko: '‘내 위치 사용’을 누르면 지금 있는 곳에서 출발해요.' },
    originGeoBusy: { en: 'Finding your location…', ko: '현재 위치를 찾는 중…' },
    originGeoReady: { en: 'Your location · {min} min to stop 1', ko: '현재 위치 · 첫 장소까지 {min}분' },
    originResolved: { en: '{name} · {min} min to stop 1', ko: '{name} · 첫 장소까지 {min}분' },
    originFlightNote: { en: 'Includes ICN arrival (AREX) + round-trip flight estimate.', ko: '인천공항 입국(공항철도) + 왕복 항공권 추정치가 포함돼요.' },
    originGeoFound: { en: 'Location set — routes now start from where you are.', ko: '현재 위치로 설정됐어요 — 지금 있는 곳에서 출발해요.' },
    originGeoDenied: { en: 'Location permission was denied. Allow location in your browser, or pick a start point above.', ko: '위치 권한이 거부됐어요. 브라우저에서 위치를 허용하거나 위에서 출발지를 골라 주세요.' },
    originGeoFailed: { en: 'Could not get your location. Check that location services are on, then try again.', ko: '현재 위치를 가져오지 못했어요. 기기 위치 서비스가 켜져 있는지 확인한 뒤 다시 시도해 주세요.' },
    originGeoUnsupported: { en: 'Location is not available on this device. Pick a departure point from the list instead.', ko: '이 기기에서는 위치를 쓸 수 없어요. 목록에서 출발지를 골라 주세요.' },
    originGeoOutside: { en: 'You seem to be outside Korea — choose an overseas departure to include flights.', ko: '한국 밖에 계신 것 같아요 — 해외 출발을 선택하면 항공권까지 계산해 드려요.' },
    originGeoUse: { en: 'Use my location', ko: '내 위치 사용' },
    originGeoRefresh: { en: 'Refresh GPS', ko: '내 위치 새로고침' },
    originGeoRetry: { en: 'Retry location', ko: '위치 권한 다시 시도' },
    originGeoHelp: {
      en: 'Location is blocked — in an in-app browser, Open in Chrome / Safari, then tap the address-bar icon → Permissions → Allow Location. Or pick a start point above.',
      ko: '위치 권한이 막혀 있어요 — 앱 안 브라우저라면 Chrome(기본 브라우저)으로 열기 후, 주소창 아이콘 → 권한 → 위치 허용을 누르거나 위에서 출발지를 골라 주세요.'
    },

    /* map + directions */
    mapToggle: { en: 'Show route map', ko: '동선 지도 보기' },
    mapHide: { en: 'Hide map', ko: '지도 접기' },
    mapAria: { en: 'Route map', ko: '동선 지도' },
    mapLoading: { en: 'Loading map…', ko: '지도를 준비하는 중…' },
    mapFallbackNote: { en: 'Simple map preview', ko: '간이 지도 미리보기' },
    mapEmpty: { en: 'Add a place to draw the route map.', ko: '장소를 추가하면 동선 지도를 그려 드려요.' },
    googleRoute: { en: 'Open full route in Google Maps', ko: '구글 지도로 전체 경로 열기' },
    naverRoute: { en: 'Open in Naver Map', ko: '네이버 지도로 열기' },
    stopMapLink: { en: 'Map', ko: '지도' },
    originPin: { en: 'Start', ko: '출발' },

    /* budget style / people / lodging / experiences */
    styleAria: { en: 'Budget style', ko: '예산 스타일' },
    styleBudget: { en: 'Budget', ko: '알뜰' },
    styleStandard: { en: 'Standard', ko: '표준' },
    styleLuxury: { en: 'Luxury', ko: '여유' },
    peopleAria: { en: 'Number of travelers', ko: '여행 인원' },
    peopleLabel: { en: 'Travelers', ko: '인원' },
    peoplePlus: { en: '4+', ko: '4명+' },
    lodgingLabel: { en: 'Lodging', ko: '숙박' },
    lodgingNone: { en: 'Day trip — no stay', ko: '당일치기 (숙박 없음)' },
    lodgingHostel: { en: 'Guesthouse / hostel (~₩45,000)', ko: '게스트하우스/호스텔 (약 ₩45,000)' },
    lodgingHotel3: { en: '3-star hotel (~₩110,000)', ko: '3성급 호텔 (약 ₩110,000)' },
    lodgingHotel4: { en: '4-star+ hotel (~₩220,000)', ko: '4성급+ 호텔 (약 ₩220,000)' },
    lodgingNights: { en: '{n} night(s)', ko: '{n}박' },
    lodgingAutoNote: { en: 'Follows your budget style', ko: '예산 스타일에 맞춰 자동 선택' },
    expSummary: { en: 'Experiences & food (optional)', ko: '체험·음식 선택 (선택)' },
    expEmpty: { en: 'Add a place to pick experiences.', ko: '장소를 추가하면 체험을 고를 수 있어요.' },
    expAddOn: { en: '+{v}', ko: '+{v}' },
    budgetHeroPerPerson: { en: 'Total trip estimate · per person', ko: '총 여행 경비 · 1인 기준' },
    budgetHeroPerDay: { en: '≈ {v} per day', ko: '1일 평균 약 {v}' },
    budgetHeroGroup: { en: 'Group of {n} total: {v}', ko: '{n}명 일행 합계: {v}' },
    budgetHeroSaving: { en: 'Saves {v} vs Standard', ko: '표준 대비 {v} 절약' },
    budgetHeroMore: { en: '+{v} vs Standard', ko: '표준 대비 +{v}' },
    budgetHeroSame: { en: 'Standard style', ko: '표준 기준' },
    budgetHeroRange: { en: 'range {v}', ko: '범위 {v}' },
    budgetStyleNote: { en: 'Style: {style} · {people} traveler(s)', ko: '스타일: {style} · {people}명' },
    passValueText: { en: 'Day-by-day multi-day estimates (2–30 days), multi-night lodging & flight totals and full budget export are included with a Travel Pass.', ko: '2~30일 일자별 견적, 여러 박 숙박·항공 전체 견적, 전체 경비표 저장은 여행 패스에 포함돼요.' },
    passValueCta: { en: 'See Travel Passes', ko: '여행 패스 보기' },
    tipOriginalPrefix: { en: '', ko: '원문 팁(영문): ' },
    legArex: { en: 'AREX airport railroad', ko: '공항철도 (AREX)' },
    legArexKtx: { en: 'AREX + KTX', ko: '공항철도 + KTX' },
    legFlight: { en: 'Flight', ko: '항공' },
    legTaxi: { en: 'Taxi', ko: '택시' },
    legTransfer: { en: 'transfer', ko: '환승' },
    recognizedPlaces: { en: 'Recognized places', ko: '인식된 장소' },
    addPlaceLabel: { en: 'Add another place to the route', ko: '다른 장소 추가하기' },
    addPlaceSearchPlaceholder: { en: 'Search places by name, city or category…', ko: '장소 이름·도시·카테고리로 검색…' },
    addPlaceSearchAria: { en: 'Search places to add', ko: '추가할 장소 검색' },
    addPlaceAria: { en: 'Add a place to the route', ko: '일정에 장소 추가' },
    recommendedRoute: { en: 'Recommended route', ko: '추천 동선' },
    estimatedBudget: { en: 'Estimated budget', ko: '예상 예산' },
    perPersonHint: { en: 'per person · estimate range', ko: '1인 기준 · 예상 범위' },
    thItem: { en: 'Item', ko: '항목' },
    shareBtn: { en: 'Copy Share Link', ko: '공유 링크 복사' },
    copyNotesBtn: { en: 'Copy plan & costs', ko: '일정·경비표 복사' },
    shareHint: { en: 'Your link opens this exact route — no sign-in needed. Press <em>Copy Share Link</em> and paste it anywhere.', ko: '링크를 열면 이 동선 그대로 열려요 — 로그인 필요 없음. <em>공유 링크 복사</em>를 누르고 아무 곳에나 붙여넣으세요.' },

    /* CTA + footer */
    ctaAria: { en: 'Korea cheat sheets', ko: '한국 여행 치트시트' },
    ctaKicker: { en: 'Plan like a local', ko: '현지인처럼 계획하기' },
    ctaTitle: { en: 'Keep planning with our Korea cheat sheets', ko: '한국 여행 치트시트로 계획을 이어가세요' },
    ctaBody: { en: 'Two field-tested Kindle guides from K-Culture Insider — built for phones, taxis and market stalls. <strong>Korea Travel Cheat Sheet 2026–2027</strong>: 36 chapters of real transit math, local markets, regional food and hidden day trips. <strong>Korea Food &amp; Nightlife Cheat Sheet 2026–2027</strong>: 30 chapters, 40 point-and-order cards, solo dining rules, allergy decoders and won prices.', ko: 'K-Culture Insider가 현장에서 검증한 Kindle 가이드 두 권 — 휴대폰, 택시, 시장 노점에서 바로 쓰도록 만들었어요. <strong>Korea Travel Cheat Sheet 2026–2027</strong>: 실제 교통 요금 계산, 로컬 시장, 지역 음식, 숨은 당일치기 36개 챕터. <strong>Korea Food &amp; Nightlife Cheat Sheet 2026–2027</strong>: 30개 챕터, 40장 주문 카드, 혼밥 규칙, 알레르기 해독, 원화 가격.' },
    ctaKdp: { en: 'Korea Travel Cheat Sheet 2026–2027 · See it on Amazon Kindle · $4.99', ko: 'Korea Travel Cheat Sheet 2026–2027 · Amazon Kindle에서 보기 · $4.99' },
    ctaKdpFood: { en: 'Korea Food & Nightlife Cheat Sheet 2026–2027 · See it on Amazon Kindle · $4.99', ko: 'Korea Food & Nightlife Cheat Sheet 2026–2027 · Amazon Kindle에서 보기 · $4.99' },
    ctaBlog: { en: 'Read Korea guides on kculture-insider.com', ko: 'kculture-insider.com에서 한국 여행 가이드 읽기' },
    ctaMicro: { en: 'Opens Amazon in a new tab · Kindle price and Kindle Unlimited availability are set by Amazon and may change.', ko: '새 탭에서 Amazon이 열려요 · Kindle 가격과 Kindle Unlimited 이용 가능 여부는 Amazon이 정하며 바뀔 수 있어요.' },
    footerNote: { en: 'Estimates only — admission fees, meal costs, opening hours, closed days and travel times are planning estimates based on 2026 data and can change without notice. Check official sites before you go. 1 USD ≈ ₩1,450.', ko: '추정치입니다 — 입장료, 식비, 운영시간, 휴무일, 이동 시간은 2026년 데이터를 바탕으로 한 계획용 추정치이며 예고 없이 바뀔 수 있어요. 가기 전에 공식 안내를 확인하세요. 1 USD ≈ ₩1,450.' },
    footerBrand: { en: 'Korea travel guides, food maps and cheat sheets by K-Culture Insider · SnapTrip Korea', ko: '한국 여행 가이드·맛집 지도·치트시트 by K-Culture Insider · SnapTrip Korea' },
    footerPrice: { en: 'SnapTrip Korea · Try 3 photos free — then Travel Passes from $2.99 (₩4,500) to $14.99 (₩21,900), one-time.', ko: 'SnapTrip Korea · 사진 3장 무료 체험 — 이후 여행 패스 $2.99 (₩4,500)부터 $14.99 (₩21,900)까지, 1회 결제.' },

    /* Travel Pass sheet */
    passEyebrow: { en: 'SnapTrip Korea Travel Pass', ko: 'SnapTrip Korea 여행 패스' },
    passTitle: { en: 'Choose your Travel Pass', ko: '여행 패스 선택' },
    closePassAria: { en: 'Close Travel Pass options', ko: '여행 패스 닫기' },
    passCardsAria: { en: 'Travel Pass options', ko: '여행 패스 종류' },
    passPerksTitle: { en: 'Every Travel Pass includes', ko: '모든 여행 패스에 포함' },
    perk1: { en: '<span><strong>Full multi-day route &amp; budget table</strong> — 2 to 30 days, with transit, admission and food</span>', ko: '<span><strong>여러 날 전체 동선 &amp; 예산표</strong> — 2일~30일, 교통·입장료·식비까지</span>' },
    perk2: { en: '<span><strong>Save &amp; export itinerary</strong> — share link and copy-for-notes</span>', ko: '<span><strong>일정 저장 &amp; 내보내기</strong> — 공유 링크, 메모용 복사</span>' },
    perk3: { en: '<span><strong>Korea Travel Guide (KDP) integration</strong> — country guides &amp; cheat sheets</span>', ko: '<span><strong>한국 여행 가이드(KDP) 연동</strong> — 국가별 가이드 &amp; 치트시트</span>' },
    paypalBtn: { en: 'Continue with PayPal (PortOne SPB)', ko: 'PayPal로 계속 (PortOne SPB)' },
    passBetaNote: { en: 'Beta build · one-time USD payment · no subscription · live checkout opens at public launch', ko: '베타 빌드 · 1회 USD 결제 · 구독 없음 · 정식 출시 때 실결제가 열려요' },
    betaTitle: { en: 'PortOne PayPal checkout is ready — activates automatically once PG review & keys are applied', ko: 'PortOne PayPal 결제 준비 완료 — PG 심사와 키 등록만 되면 자동으로 켜져요' },
    betaText: { en: 'Live PayPal payments aren’t switched on in this beta build yet. While PortOne review wraps up, you can test the whole app right now with a free <strong>Beta Preview Pass</strong> — unlimited photos and every pass feature on this device.', ko: '이 베타 빌드에서는 아직 실제 PayPal 결제가 켜지지 않았어요. PortOne 심사를 기다리는 동안 무료 <strong>베타 미리보기 패스</strong>로 지금 바로 앱 전체를 체험할 수 있어요 — 이 기기에서 사진 무제한, 모든 패스 기능 이용.' },
    betaBtn: { en: 'Activate Beta Preview Pass', ko: '베타 미리보기 패스 활성화' },
    betaMicro: { en: 'Beta Preview Pass is for testing only and stays on this device. You can switch it off in Settings.', ko: '베타 미리보기 패스는 테스트용이며 이 기기에만 유지돼요. 설정에서 끌 수 있어요.' },

    /* trial + pass status */
    trialLeft: { en: 'Free trial: {left} of {total} photos left', ko: '무료 체험: {total}장 중 {left}장 남음' },
    resultsTrialLeft: { en: 'Free trial result · {left} of {total} photos left', ko: '무료 체험 결과 · {total}장 중 {left}장 남음' },
    resultsSharedLeft: { en: 'Shared plan · {left} of {total} photos left', ko: '공유 일정 · {total}장 중 {left}장 남음' },
    resultsTrialUsed: { en: 'Free trial used · 0 of {total} photos left — unlock more photos with a Travel Pass', ko: '무료 체험 소진 · {total}장 중 0장 남음 — 여행 패스로 사진을 더 잠금 해제하세요' },
    passStatusBeta: { en: 'Beta Preview Pass active · Unlimited photos', ko: '베타 미리보기 패스 이용 중 · 사진 무제한' },
    passStatusPaid: { en: '{name} active · {photos} · {itinerary}', ko: '{name} 이용 중 · {photos} · {itinerary}' },
    passStatusActive: { en: '{name} active', ko: '{name} 이용 중' },
    settingsPassActive: { en: '{status} on this device.', ko: '{status} · 이 기기에서 활성화됨' },
    settingsTrial: { en: 'Free trial: {left} of {total} photos left · Travel Passes from $2.99.', ko: '무료 체험: {total}장 중 {left}장 남음 · 여행 패스 $2.99부터.' },
    passPopular: { en: 'Most Popular', ko: '가장 인기' },
    passSelected: { en: 'Selected: <strong>{name}</strong> · {price} · {krw} · {meta}', ko: '선택: <strong>{name}</strong> · {price} · {krw} · {meta}' },
    passCtxExhausted: { en: 'You’ve used all {n} free photos. Choose a Travel Pass to keep analyzing photos and unlock full multi-day routes & budgets.', ko: '무료 사진 {n}장을 모두 사용했어요. 여행 패스를 선택하면 사진 분석을 계속하고 여러 날 동선·예산을 이용할 수 있어요.' },
    passCtxExceedsOne: { en: 'Your free trial has {left} photo left, and you picked {requested} photos. Choose a Travel Pass to analyze all {requested} photos and unlock full multi-day routes & budgets.', ko: '무료 체험이 {left}장 남았는데 {requested}장을 고르셨어요. 여행 패스를 선택하면 {requested}장 모두 분석하고 여러 날 동선·예산도 이용할 수 있어요.' },
    passCtxExceedsMany: { en: 'Your free trial has {left} photos left, and you picked {requested} photos. Choose a Travel Pass to analyze all {requested} photos and unlock full multi-day routes & budgets.', ko: '무료 체험이 {left}장 남았는데 {requested}장을 고르셨어요. 여행 패스를 선택하면 {requested}장 모두 분석하고 여러 날 동선·예산도 이용할 수 있어요.' },
    passCtxMultiDay: { en: 'Multi-day itineraries like {days} days are included with the {pass} and longer Travel Passes. Choose a pass to unlock day-by-day routes and budgets — half-day and 1-day plans stay free.', ko: '{days}일 같은 여러 날 일정은 {pass} 이상 여행 패스에 포함돼요. 패스를 선택하면 날짜별 동선과 예산이 열려요 — 반나절·1일 일정은 무료예요.' },
    passCtxDefault: { en: 'Pick the pass that fits your trip — more photos, full multi-day routes & budgets, and every Travel Pass perk.', ko: '여행에 맞는 패스를 고르세요 — 더 많은 사진, 여러 날 동선·예산, 모든 여행 패스 혜택이 포함돼요.' },
    multiDayHintLocked: { en: '2 to 30-day itineraries are included with a Travel Pass (2-day plans with the 3-Day Pass) — tap a day count to see passes.', ko: '2일~30일 일정은 여행 패스에 포함돼요(2일 일정은 3일 패스부터) — 날짜를 누르면 패스를 볼 수 있어요.' },
    multiDayHintBeta: { en: 'Beta Preview Pass · 2 to 30-day itineraries unlocked on this device.', ko: '베타 미리보기 패스 · 이 기기에서 2일~30일 일정 잠금 해제됨.' },
    multiDayHintPass: { en: '{name} · multi-day itineraries up to {limit} days.', ko: '{name} · 최대 {limit}일 일정 이용 가능.' },
    multiDayBtn: { en: '{d}-Day', ko: '{d}일' },

    /* toasts + checkout */
    toastMaxPhotos: { en: 'You can add up to {n} photos. Remove one to add another.', ko: '사진은 최대 {n}장까지 추가할 수 있어요. 하나를 지우고 다시 추가하세요.' },
    toastChooseImages: { en: 'Please choose image files (JPG, PNG, WebP…).', ko: '이미지 파일을 선택해 주세요 (JPG, PNG, WebP…).' },
    toastSkippedExtra: { en: 'Up to {n} photos at once — extra files were skipped.', ko: '한 번에 최대 {n}장 — 넘는 파일은 건너뛰었어요.' },
    toastPhotoReadyOne: { en: '1 photo ready · 768px on-device resize', ko: '사진 1장 준비 완료 · 기기에서 768px로 축소' },
    toastHalfDayFits: { en: 'This plan fits in a Half-day — add another place to fill a full day.', ko: '이 일정은 반나절이면 다 둘러봐요 — 장소를 더 추가하면 1일 일정을 채울 수 있어요.' },
    toastPhotoReadyMany: { en: '{n} photos ready · 768px on-device resize', ko: '사진 {n}장 준비 완료 · 기기에서 768px로 축소' },
    toastTrialReset: { en: 'Trial reset — {n} free photos available again.', ko: '체험 초기화 — 무료 사진 {n}장이 다시 생겼어요.' },
    toastPickPlace: { en: 'Pick a place for each photo to build your route.', ko: '사진마다 장소를 골라야 동선을 만들 수 있어요.' },
    toastLiveRateLimit: { en: 'Live AI is busy right now (rate limit). Your photos are still here and your free trial count was NOT used — please try again in a moment.', ko: '지금 실시간 AI가 몰려서 처리할 수 없어요(요청 한도). 올린 사진은 그대로 있고 무료 체험 횟수는 차감되지 않았어요 — 잠시 후 다시 시도해 주세요.' },
    toastLiveTimeout: { en: 'Live AI took too long to answer. Your photos are still here and your free trial count was NOT used — please try again.', ko: '실시간 AI 응답이 너무 늦었어요. 올린 사진은 그대로 있고 무료 체험 횟수는 차감되지 않았어요 — 다시 시도해 주세요.' },
    toastLiveServer: { en: 'Live AI could not analyze the photo right now. Your photos are still here and your free trial count was NOT used — please try again.', ko: '지금 실시간 AI가 사진을 분석하지 못했어요. 올린 사진은 그대로 있고 무료 체험 횟수는 차감되지 않았어요 — 다시 시도해 주세요.' },
    toastLiveNetwork: { en: 'Live AI could not be reached. Your photos are still here and your free trial count was NOT used — please try again.', ko: '실시간 AI에 연결하지 못했어요. 올린 사진은 그대로 있고 무료 체험 횟수는 차감되지 않았어요 — 다시 시도해 주세요.' },
    toastSampleUnavailable: { en: 'Sample data is unavailable right now.', ko: '지금은 샘플 데이터를 불러올 수 없어요.' },
    toastAddPlaceToShare: { en: 'Add at least one place to share a plan.', ko: '일정을 공유하려면 장소를 하나 이상 추가하세요.' },
    toastLinkCopied: { en: 'Link copied! Paste it to share your plan.', ko: '링크 복사 완료! 붙여넣어 일정을 공유하세요.' },
    toastCopyFailed: { en: 'Couldn’t copy automatically — please copy from your browser’s share menu.', ko: '자동 복사가 안 됐어요 — 브라우저의 공유 메뉴에서 복사해 주세요.' },
    toastNothingToCopy: { en: 'Nothing to copy yet.', ko: '아직 복사할 내용이 없어요.' },
    toastPlanCopied: { en: 'Plan text copied for Notion or Notes!', ko: 'Notion·메모용 일정 텍스트를 복사했어요!' },
    toastMaxPlacesPass: { en: 'You can plan up to {n} places at once with your Travel Pass.', ko: '여행 패스로 한 번에 최대 {n}곳까지 계획할 수 있어요.' },
    toastMaxPlaces: { en: 'You can plan up to {n} places at once — a Travel Pass unlocks multi-day routes with more places.', ko: '한 번에 최대 {n}곳까지 계획할 수 있어요 — 여행 패스로 여러 날 동선과 더 많은 장소를 잠금 해제하세요.' },
    toastAlreadyOnRoute: { en: 'That place is already on your route.', ko: '이미 일정에 있는 장소예요.' },
    toastPlaceAdded: { en: '{name} added to your route', ko: '{name} 일정에 추가됨' },
    toastSharedBroken: { en: 'That shared link looks incomplete — starting fresh.', ko: '공유 링크가 불완전해요 — 새로 시작합니다.' },
    toastEndpointSaved: { en: 'Live AI endpoint saved.', ko: '실시간 AI 엔드포인트를 저장했어요.' },
    toastBuiltinEndpoint: { en: 'Using the built-in live AI endpoint.', ko: '기본 제공 실시간 AI 엔드포인트를 사용해요.' },
    toastDemoRestored: { en: 'Demo mode restored.', ko: '데모 모드로 되돌렸어요.' },
    toastBetaActivated: { en: 'Beta Preview Pass activated — all photos & passes unlocked on this device.', ko: '베타 미리보기 패스 활성화 — 이 기기에서 모든 사진과 패스가 잠금 해제됐어요.' },
    toastPassActivated: { en: '{name} activated — {itinerary} unlocked on this device.', ko: '{name} 활성화 — 이 기기에서 {itinerary} 잠금 해제됨.' },
    toastPaymentVerifyFailed: { en: 'Payment verification failed.', ko: '결제 확인에 실패했어요.' },
    checkoutPreparing: { en: 'Preparing secure checkout…', ko: '안전한 결제를 준비하는 중…' },
    checkoutOpening: { en: 'Opening secure checkout…', ko: '안전한 결제를 여는 중…' },
    checkoutVerifying: { en: 'Verifying your payment…', ko: '결제를 확인하는 중…' },
    checkoutNotCompleted: { en: 'Payment was not completed.{detail} You can close this and try again.', ko: '결제가 완료되지 않았어요.{detail} 이 창을 닫고 다시 시도할 수 있어요.' },
    checkoutUnavailable: { en: 'PortOne checkout is unavailable right now. Please try again.', ko: '지금은 PortOne 결제를 사용할 수 없어요. 다시 시도해 주세요.' },
    checkoutVerifyFailed: { en: 'We could not verify this payment. If you were charged, please contact support before trying again.', ko: '이 결제를 확인할 수 없어요. 결제가 되었다면 다시 시도하기 전에 고객지원에 문의해 주세요.' },
    checkoutServerFailed: { en: 'Could not reach the payment server. Please try again.', ko: '결제 서버에 연결하지 못했어요. 다시 시도해 주세요.' },

    /* banners / notices */
    noticeLive: { en: 'Live AI analysis complete · fees and hours come from our curated Korea database', ko: '실시간 AI 분석 완료 · 입장료·운영시간은 검증된 한국 관광지 DB 기준이에요' },
    noticeDemoReachable: { en: 'Demo mode: Live AI could not be reached — your uploaded photo was not analyzed visually. Pick the right spot below or open Settings.', ko: '데모 모드: 실시간 AI에 연결하지 못해 올린 사진을 시각적으로 분석하지 못했어요. 아래에서 맞는 장소를 고르거나 설정을 확인하세요.' },
    noticeDemoNoAI: { en: 'Demo mode: Live AI is not connected yet — your uploaded photo was not analyzed visually. Pick the right spot below or connect in Settings.', ko: '데모 모드: 아직 실시간 AI가 연결되지 않아 올린 사진을 시각적으로 분석하지 못했어요. 아래에서 맞는 장소를 고르거나 설정에서 Worker를 연결하세요.' },
    noticeSample: { en: 'Demo sample · {label}', ko: '데모 샘플 · {label}' },
    noticeShared: { en: 'Shared trip plan · tap Change on any stop to make it yours', ko: '공유된 여행 일정 · 장소 변경을 눌러 내 일정으로 만들어 보세요' },

    /* place cards */
    sourceSample: { en: 'Sample photo', ko: '샘플 사진' },
    sourceDemo: { en: 'Demo match', ko: '데모 매칭' },
    sourceAi: { en: 'AI estimate', ko: 'AI 추정' },
    sourceShared: { en: 'Shared plan', ko: '공유 일정' },
    sourceCurated: { en: 'Curated DB', ko: '검증 DB' },
    badgeGpsAssisted: { en: 'GPS-assisted', ko: 'GPS 보조' },
    metaFree: { en: 'Free', ko: '무료' },
    metaMeal: { en: 'meal ~{v}', ko: '식사 약 {v}' },
    metaDuration: { en: '{n} min', ko: '{n}분' },
    metaDurationEst: { en: '~60 min (est.)', ko: '약 60분 (추정)' },
    notInDb: { en: '<strong>Not in our route database yet.</strong> Tap <em>Change place</em> and pick the closest place to add it to your route and budget.', ko: '<strong>아직 경로 DB에 없는 장소예요.</strong> <em>장소 변경</em>을 눌러 가장 가까운 장소를 고르면 일정과 예산에 추가됩니다.' },
    confirmSuggestion: { en: '<strong>Please confirm this place.</strong> Tap the right option below to add it to your route and budget.', ko: '<strong>이 장소가 맞는지 확인해 주세요.</strong> 아래에서 맞는 곳을 탭하면 일정과 예산에 추가됩니다.' },
    tourHead: { en: 'Korea Tourism Organization TourAPI', ko: '한국관광공사 TourAPI' },
    tipLabel: { en: 'Tip:', ko: '팁:' },
    notThisOne: { en: 'Not this one? Try:', ko: '이 장소가 아니면:' },
    didYouMean: { en: 'Did you mean:', ko: '혹시 이곳인가요:' },
    readGuide: { en: 'Read the Guide', ko: '여행 가이드 보기' },
    changePlace: { en: 'Change place', ko: '장소 변경' },
    filterPlaces: { en: 'Filter {n} places…', ko: '{n}곳 필터…' },
    filterPlacesAria: { en: 'Filter places for this card', ko: '이 카드의 장소 필터' },
    choosePlace: { en: '— Choose a place —', ko: '— 장소 선택 —' },
    addPlacePlaceholder: { en: 'Select a place to add…', ko: '추가할 장소 선택…' },
    narrowHint: { en: '… type more to narrow ({n} places in total)', ko: '… 더 입력해 좁히기 (전체 {n}곳)' },
    noPlacesYet: { en: 'No places to show yet.', ko: '표시할 장소가 아직 없어요.' },
    placesCountOne: { en: '{n} place', ko: '{n}곳' },
    placesCountMany: { en: '{n} places', ko: '{n}곳' },
    choosePlaceForRoute: { en: 'Choose at least one place to see your route.', ko: '장소를 하나 이상 골라야 동선이 보여요.' },
    budgetEmpty: { en: 'Add a place to see the budget.', ko: '장소를 추가하면 예산이 보여요.' },

    /* photo list */
    photoN: { en: 'Photo {n} · {name}', ko: '사진 {n} · {name}' },
    noGps: { en: 'No GPS', ko: 'GPS 없음' },
    identifiedVisually: { en: 'identified visually', ko: '시각으로 판별' },
    previewUnavailable: { en: 'Preview unavailable', ko: '미리보기 없음' },
    removePhotoAria: { en: 'Remove photo {n}', ko: '사진 {n} 삭제' },

    /* timeline + legs */
    legWalk: { en: 'Walk', ko: '도보' },
    legSubway: { en: 'Subway / bus', ko: '지하철 / 버스' },
    legKtx: { en: 'KTX / intercity train', ko: 'KTX / 시외 열차' },
    legRailDetailFull: { en: '{from} → {to} · {service} ~{rail} (+ {access} min to station, {wait} min wait, {egress} min to {dest})', ko: '{from} → {to} · {service} 약 {rail} (+ 역까지 {access}분, 대기 {wait}분, 역에서 {egress}분)' },
    legUnknown: { en: 'Location not mapped', ko: '위치 좌표 없음' },
    legWalkDetail: { en: '{km} km on foot', ko: '도보 {km} km' },
    legKtxDetail: { en: '{from} → {to} (high-speed rail estimate)', ko: '{from} → {to} (고속철도 예상)' },
    legKtxDetailFull: { en: '{from} → {to} · KTX ~{rail} (+ {access} min to station, {wait} min wait, {egress} min to {dest})', ko: '{from} → {to} · KTX 약 {rail} (+ 역까지 {access}분, 대기 {wait}분, 역에서 {egress}분)' },
    legUnknownDetail: { en: 'No map coordinates for {name} — check the address before you go.', ko: '{name}의 지도 좌표가 없어요 — 가기 전에 주소를 확인하세요.' },
    nearestStation: { en: 'Nearest station', ko: '가까운 역' },
    taxiInstead: { en: 'Taxi instead: <strong>~{fare}</strong> · {min} min', ko: '대신 택시: <strong>약 {fare}</strong> · {min}분' },
    waitOpens: { en: 'Opens later — wait about {min} min', ko: '늦게 여는 곳 — 약 {min}분 대기' },
    kmApart: { en: '{km} km apart', ko: '{km} km 거리' },
    minutesShort: { en: '{n} min', ko: '{n}분' },
    durationHourOnly: { en: '{h} h', ko: '{h}시간' },
    durationHoursMin: { en: '{h} h {m} min', ko: '{h}시간 {m}분' },
    toTime: { en: 'to {time}', ko: '~ {time}' },
    bestTime: { en: 'Best: {v}', ko: '추천 시간: {v}' },
    freeEntry: { en: 'Free entry', ko: '무료 입장' },
    admissionNotListed: { en: 'Admission not listed', ko: '입장료 정보 없음' },
    warnClosedToday: { en: 'May be closed today — closed {days}. You can swap this stop under Recognized places above.', ko: '오늘 휴무일 수 있음 — {days} 휴무. 위의 인식된 장소에서 장소 변경을 눌러 바꿔보세요.' },
    warnRegularClosing: { en: 'regular closing day', ko: '정기 휴무일' },
    warnClosesOnArrival: { en: 'Likely closed when you arrive ({hours}).', ko: '도착 시점에 문을 닫을 수 있음 ({hours}).' },
    warnClosesAt: { en: 'Closes at {time} — this stop ends {min} min after closing.', ko: '{time} 마감 — 마감 시간을 {min}분 초과해요.' },
    warnAfterSunset: { en: 'After sunset (~{sunset}) — this outdoor stop will be dark. Visit earlier or swap this stop under Recognized places above.', ko: '일몰({sunset}) 이후 — 야외 명소라 어두워요. 더 일찍 방문하거나 위의 인식된 장소에서 장소를 바꿔보세요.' },
    warnEndsAfterSunset: { en: 'Ends after sunset (~{sunset}) — the last part of this outdoor stop is after dark.', ko: '일몰({sunset}) 이후에 끝나요 — 야외 명소의 마지막 일정은 어두워요.' },
    warnBestEvening: { en: 'Best time: {best} — this stop is planned {time}, before then. Visit later or swap this stop under Recognized places above.', ko: '추천 시간: {best} — 이 장소는 {time} 일정이라 그보다 이른 시간이에요. 더 늦게 방문하거나 위의 인식된 장소에서 장소를 바꿔보세요.' },
    alertClosingHead: { en: 'Closing time exceeded', ko: '마감 시간 초과' },
    alertClosingOvertime: { en: '{name}: planned {arrive}–{leave}, which ends {min} min after the {close} closing time.', ko: '{name}: {arrive}–{leave} 일정 — 마감 {close}보다 {min}분 초과해요.' },
    alertClosingArrival: { en: '{name}: planned arrival {arrive} is after the {close} closing time — likely already closed.', ko: '{name}: 도착 예정 {arrive}은 마감 {close} 이후 — 이미 문을 닫았을 수 있어요.' },
    alertClosingDay: { en: 'Day {day} · ', ko: '{day}일차 · ' },
    alertDarkHead: { en: 'After sunset — dark hours', ko: '일몰 이후 — 어두운 시간' },
    alertDarkLine: { en: '{name}: planned {arrive}–{leave}, after the ~{sunset} sunset.', ko: '{name}: {arrive}–{leave} 일정 — 일몰({sunset}) 이후예요.' },
    alertDarkLineEnds: { en: '{name}: planned {arrive}–{leave}, ends after the ~{sunset} sunset.', ko: '{name}: {arrive}–{leave} 일정 — 일몰({sunset}) 이후에 끝나요.' },
    alertDarkDay: { en: 'Day {day} · ', ko: '{day}일차 · ' },
    alertMultiCityHead: { en: 'Too much travel for one day — we recommend 2+ days', ko: '하루에 보기엔 이동이 많아요 — 2일 이상 일정을 권장합니다' },
    alertMultiCityBody: { en: 'This one-day plan crosses {n} cities ({cities}) and spends about {time} moving, including station transfers and KTX. Splitting it over 2 or more days is much easier — pick 2-Day or more under Multi-day above (2-day plans are included with the 3-Day Pass).', ko: '{cities} {n}개 도시를 하루에 도는 일정이에요. 역 이동·대기와 KTX를 포함해 이동에만 약 {time}이 걸려요. 2일 이상으로 나눠 보는 걸 권장합니다 — 위의 여러 날 일정에서 2일을 고를 수 있어요(2일 일정은 3일 패스에 포함).' },
    alertMultiCityBodyOpenBeta: { en: 'This one-day plan crosses {n} cities ({cities}) and spends about {time} moving, including station transfers and KTX. Splitting it over 2 or more days is much easier — pick 2-Day or more under Multi-day above (free during Open Beta).', ko: '{cities} {n}개 도시를 하루에 도는 일정이에요. 역 이동·대기와 KTX를 포함해 이동에만 약 {time}이 걸려요. 2일 이상으로 나눠 보는 걸 권장합니다 — 위의 여러 날 일정에서 2일을 고를 수 있어요(오픈 베타 동안 무료).' },
    alertMultiCityDay: { en: 'Day {day} mixes {n} cities ({cities}) with about {time} of travel.', ko: '{day}일차는 {cities} {n}개 도시를 도는 날이에요 — 이동에만 약 {time}이 걸려요.' },
    halfDay: { en: 'Half-day', ko: '반나절' },
    fullDay: { en: 'Full day', ko: '1일' },
    stopsOne: { en: '{n} stop', ko: '{n}곳' },
    stopsMany: { en: '{n} stops', ko: '{n}곳' },
    routeSummarySingle: { en: '{mode} · {start}–{end} · {stops}', ko: '{mode} · {start}–{end} · {stops}' },
    dateNoteSingle: { en: 'Planned for {date} — opening-day warnings use this date.', ko: '{date} 일정 — 개장·휴무 경고는 오늘 날짜 기준이에요.' },
    dateNoteRange: { en: 'Planned for {range} — opening-day warnings use each day’s date.', ko: '{range} 일정 — 개장·휴무 경고는 그날 날짜 기준이에요.' },
    dayLabel: { en: 'Day {n}', ko: '{n}일차' },
    freeDay: { en: 'Free day', ko: '여유 일정 (자유 시간)' },
    dayFreeSummary: { en: 'Free day — no stops planned yet. Add another place or explore at your own pace.', ko: '여유 일정 — 아직 계획된 장소가 없어요. 다른 장소를 추가하거나 자유롭게 둘러보세요.' },
    dayEmptySummary: { en: 'No stops planned yet.', ko: '아직 계획된 장소가 없어요.' },
    daySummaryNoCity: { en: '{stops} · {time}', ko: '{stops} · {time}' },
    daySummary: { en: '{stops} in {cities} · {time}', ko: '{stops} · {cities} · {time}' },
    dayFits: { en: 'Day {day} fits {n} of {total} places.', ko: '{day}일차에는 {total}곳 중 {n}곳이 들어가요.' },
    halfDayFits: { en: 'Half-day plans fit {n} of your {total} places — switch to Full day to include the rest.', ko: '반나절 일정에는 {total}곳 중 {n}곳만 들어가요 — 1일로 바꾸면 나머지도 포함돼요.' },

    /* budget */
    allDaysCombined: { en: 'All {n} days combined (per person)', ko: '{n}일 전체 합계 (1인 기준)' },
    totalPerPerson: { en: 'Total per person', ko: '1인 합계' },
    totalSubRange: { en: 'Estimate range · {n} items', ko: '예상 범위 · {n}개 항목' },
    totalSubMulti: { en: '{days} days · {n} items', ko: '{days}일 · {n}개 항목' },
    taxiAltNote: { en: 'Taxi for every leg instead: about {v} (daytime meter, before the 22:00 night surcharge).', ko: '전 구간을 택시로 이동하면 약 {v} (주간 미터 기준, 22시 야간 할증 전).' },
    taxiAltNoteCity: { en: 'City legs by taxi instead: about {v} — excludes {n} long-distance KTX leg(s), which are NOT included in this taxi estimate (daytime meter, before the 22:00 night surcharge).', ko: '시내 구간만 택시로 이동하면 약 {v} — 장거리 KTX {n}구간은 이 택시비 계산에 포함되지 않아요 (주간 미터 기준, 22시 야간 할증 전).' },
    taxiAltNoteCityFlight: { en: 'City legs by taxi instead: about {v} — excludes {n} long-distance KTX/flight leg(s), which are NOT included in this taxi estimate (daytime meter, before the 22:00 night surcharge).', ko: '시내 구간만 택시로 이동하면 약 {v} — 장거리 KTX·항공 {n}구간은 이 택시비 계산에 포함되지 않아요 (주간 미터 기준, 22시 야간 할증 전).' },
    budgetNote: { en: '1 USD ≈ ₩{fx} · Seoul subway ₩1,550 / bus ₩1,500 · Busan metro ₩1,600 · Taxi base ₩4,800 (first 1.6 km) · Estimates only — prices checked Dec 2026. Estimated from 2026 visitor data. Actual prices and hours may vary.', ko: '1 USD ≈ ₩{fx} · 서울 지하철 ₩1,550 / 버스 ₩1,500 · 부산 도시철도 ₩1,600 · 택시 기본요금 ₩4,800 (1.6 km까지) · 추정치 — 2026년 12월 요금 확인. 2026년 방문객 데이터 기준 추정. 실제 요금과 운영시간은 달라질 수 있어요.' },
    basisFree: { en: '{n} free', ko: '무료 {n}곳' },
    basisNoAdmission: { en: '{n} with admission not listed', ko: '입장료 정보 없음 {n}곳' },
    bootScriptsFailed: { en: 'The app scripts could not be loaded. Please reload the page.', ko: '앱 스크립트를 불러오지 못했어요. 페이지를 새로고침해 주세요.' },
    bootDbFailed: { en: 'We couldn’t load the Korea spot database. Check your connection and reload the page.', ko: '한국 관광지 DB를 불러오지 못했어요. 연결을 확인하고 페이지를 새로고침해 주세요.' },

    /* notes export */
    notesDayFree: { en: '   Free day — add another place or explore freely.', ko: '   여유 일정 — 장소를 더 추가하거나 자유롭게 둘러보세요.' },
    notesReturnFlight: { en: 'Return flight (same day)', ko: '복귀 항공 (당일)' },
    notesAlertLine: { en: '{head}\n   {body}', ko: '{head}\n   {body}' },
    notesDayEstimate: { en: ' · Day estimate: ', ko: ' · 하루 예상: ' },
    notesHalfDayPlan: { en: 'Half-day plan · {date} · {start}–{end}', ko: '반나절 일정 · {date} · {start}–{end}' },
    notesFullDayPlan: { en: 'Full-day plan · {date} · {start}–{end}', ko: '1일 일정 · {date} · {start}–{end}' },
    notesBudgetPerPerson: { en: 'Budget per person{days}: ', ko: '1인 예산{days}: ' },
    notesDaysSuffix: { en: ' ({n} days)', ko: ' ({n}일)' },
    notesEstimatesOnly: { en: 'Estimates only · 1 USD ≈ ₩{fx}', ko: '추정치 · 1 USD ≈ ₩{fx}' },
    notesNextDayTransfer: { en: '[Next day transfer] ', ko: '[다음 날 이동] ' },
    notesTaxi: { en: ' (taxi ~{v})', ko: ' (택시 약 {v})' },
    notesFree: { en: 'free', ko: '무료' },
    notesStyle: { en: 'Budget style: {style}', ko: '예산 스타일: {style}' },
    notesGroup: { en: 'Group total ({n} people): {v}', ko: '{n}명 합계: {v}' },

    /* Open Beta Free + owner preview + issue report (v16) */
    betaFreeBadge: { en: 'Open Beta · Free until Jan 15, 2027', ko: '오픈 베타 · 2027년 1월 15일까지 무료' },
    betaFreeNote: { en: 'Please report any wrong spots — it helps us improve accuracy.', ko: '틀린 장소가 보이면 알려주세요 — 정확도를 높이는 데 큰 도움이 돼요.' },
    heroSubBeta: { en: 'Turn Korea travel photos into a timed itinerary, map, and budget.', ko: '한국 여행 사진을 올리면 시간별 일정, 지도, 예산으로 정리해 드려요.' },
    sampleCaptionBeta: { en: 'No photo? Start from a sample trip.', ko: '사진이 없나요? 샘플 여행으로 시작해 보세요.' },
    footerPriceBeta: { en: 'SnapTrip Korea · Open Beta — every feature free until Jan 15, 2027. Planned launch passes from $2.99 (₩4,500) to $14.99 (₩21,900), one-time.', ko: 'SnapTrip Korea · 오픈 베타 — 2027년 1월 15일까지 모든 기능 무료. 정식 출시 패스는 $2.99(₩4,500)~$14.99(₩21,900) 1회 결제 예정.' },
    plannedPricingTitle: { en: 'Planned launch pricing (after Jan 15, 2027)', ko: '정식 출시 예정 가격 (2027년 1월 15일 이후)' },
    plannedPricingBody: { en: 'Everything is free during Open Beta — no payment needed. After the beta, Travel Passes will be one-time purchases: 3-Day $2.99 · 5-Day $4.99 · 7-Day $6.99 · 15-Day $9.99 · 30-Day $14.99.', ko: '오픈 베타 동안에는 결제 없이 모든 기능이 무료예요. 베타가 끝나면 3일 $2.99 · 5일 $4.99 · 7일 $6.99 · 15일 $9.99 · 30일 $14.99 1회 결제 패스로 운영될 예정이에요.' },
    multiDayHintOpenBeta: { en: 'Open Beta · 2 to 30-day itineraries are free until Jan 15, 2027.', ko: '오픈 베타 · 2027년 1월 15일까지 2일~30일 일정 모두 무료예요.' },
    settingsOpenBeta: { en: 'Open Beta · all features free until Jan 15, 2027.', ko: '오픈 베타 · 2027년 1월 15일까지 모든 기능 무료.' },
    ownerPreviewBar: { en: 'Owner preview · 한국어 (public visitors only see English)', ko: '사장님 확인용 · 한국어 (외국인 방문자에게는 영어만 보여요)' },

    reportBtn: { en: 'Report an issue', ko: '오류 제보' },
    reportLink: { en: 'Spotted a wrong place? Report an issue', ko: '틀린 장소가 있나요? 오류 제보하기' },
    reportEyebrow: { en: 'Help us fix mistakes', ko: '빠르게 고칠 수 있게 알려주세요' },
    reportTitle: { en: 'Report an issue', ko: '오류 제보' },
    reportCloseAria: { en: 'Close issue report', ko: '오류 제보 닫기' },
    reportTypeLabel: { en: 'What’s wrong?', ko: '어떤 문제인가요?' },
    reportTypeWrongPlace: { en: 'Wrong place', ko: '장소가 틀려요' },
    reportTypeTransportCost: { en: 'Transport or cost issue', ko: '이동·경비가 이상해요' },
    reportTypeHoursFee: { en: 'Hours or fee error', ko: '운영시간·입장료 오류' },
    reportTypeOther: { en: 'Other', ko: '기타' },
    reportNoteLabel: { en: 'Correct place or short note (optional)', ko: '실제 장소명 또는 짧은 메모 (선택)' },
    reportNotePlaceholder: { en: 'e.g. “Actually Jeonju Hanok Village”', ko: '예: “전주한옥마을이에요”' },
    reportEmailLabel: { en: 'Contact email (optional)', ko: '연락받을 이메일 (선택)' },
    reportEmailPlaceholder: { en: 'you@example.com — for beta updates / launch thank-you', ko: 'you@example.com — 업데이트·출시 감사 인사용' },
    reportPrivacy: { en: 'No photo is uploaded with this report. Only the place names and app diagnostics below are sent.', ko: '제보에 사진은 전송되지 않아요. 아래 장소명과 앱 진단 정보만 전송됩니다.' },
    reportDiagnosticsLabel: { en: 'Attached automatically:', ko: '자동 첨부:' },
    reportDiagnostics: { en: 'Attached: {stops} · engine v{rev} · {days} · from {origin} · app {app} · {time} · no photo uploaded', ko: '자동 첨부: {stops} · 엔진 v{rev} · {days} · 출발 {origin} · 앱 {app} · {time} · 사진 미전송' },
    reportDiagNoStops: { en: 'no recognized stops on screen yet', ko: '아직 화면에 인식된 장소 없음' },
    reportDaysPlan: { en: '{n}-day plan', ko: '{n}일 일정' },
    reportDiagAgent: { en: 'Device: {ua}', ko: '기기: {ua}' },
    reportSubmit: { en: 'Send report', ko: '제보 보내기' },
    reportSending: { en: 'Sending…', ko: '보내는 중…' },
    reportSuccess: { en: 'Thanks! Your report was logged so we can fix it.', ko: '감사합니다! 제보가 접수됐어요. 빠르게 고칠게요.' },
    reportError: { en: 'Couldn’t send your report right now. Check your connection and tap Send report again.', ko: '지금은 제보를 보낼 수 없어요. 연결을 확인하고 다시 보내주세요.' },
    reportErrorEmail: { en: 'Please check the email address, or leave it empty.', ko: '이메일 주소를 확인하거나 비워 두세요.' },
    reportEmailFallback: { en: 'Email us instead', ko: '이메일로 보내기' },

    /* v17 affiliate slots (rendered only when affiliate-offers.json sets enabled:true) */
    affiliateDisclosure: { en: 'Some booking links are affiliate links — we may earn a small commission at no extra cost to you.', ko: '일부 예약 링크는 제휴 링크예요 — 추가 비용 없이 작은 수수료를 받을 수 있어요.' },
    affCardTitle: { en: 'Book what this plan needs', ko: '이 일정에 필요한 예약' },
    affCardSub: { en: 'Optional — opens the partner site in a new tab.', ko: '선택 사항 — 새 탭에서 제휴 사이트가 열려요.' },
    affCardMicro: { en: 'Affiliate links · Price unchanged', ko: '제휴 링크 · 가격은 그대로' },
    affArexBtn: { en: 'AREX Airport Train — book on Klook', ko: '공항철도 AREX — Klook에서 예약' },
    affEsimBtn: { en: 'Korea eSIM', ko: '한국 eSIM' },
    affHotelsBtn: { en: 'Hotels in {city}', ko: '{city} 호텔' },
    affKtxBtn: { en: 'KTX tickets', ko: 'KTX 승차권' },
    affTicketsBtn: { en: 'Attraction tickets', ko: '입장권·어트랙션' },
    affToursBtn: { en: 'Tours & day trips', ko: '투어·당일 여행' },
    affRowHotels: { en: 'Find hotels →', ko: '호텔 찾기 →' },
    affRowFlights: { en: 'Compare flights →', ko: '항공권 비교 →' },
    affRowOrigin: { en: 'Book airport train →', ko: '공항철도 예약 →' },
    affRowIntercity: { en: 'Book KTX →', ko: 'KTX 예약 →' },
    affRowAdmission: { en: 'Book tickets →', ko: '입장권 예약 →' },
    affPlaceTickets: { en: 'Tickets', ko: '입장권' },
    affOriginArex: { en: 'Pre-book AREX (US$8.50)', ko: '공항철도 미리 예약 (US$8.50)' },
    affOriginEsim: { en: 'eSIM for Korea', ko: '한국 eSIM' },
    affOpensNewTab: { en: '{label} (opens the partner site in a new tab)', ko: '{label} (새 탭에서 제휴 사이트가 열려요)' },

    /* v18.2 editorial guides (editorial-guides.json — plain reading links, not affiliate) */
    editorialAria: { en: 'More Korea travel guides', ko: '한국 여행 가이드 더 보기' },
    editorialSeasonPrefix: { en: 'This season:', ko: '이번 시즌:' },
    editorialBudgetPrefix: { en: 'Budget & etiquette:', ko: '경비·예절:' },
    editorialOpensNewTab: { en: '{label} (opens in a new tab)', ko: '{label} (새 탭에서 열려요)' },
    sampleHeading: { en: 'Sample trips', ko: '샘플 여행' },
    sampleSeoulClassicsMeta: { en: '4 spots · Palace, hanok, market', ko: '4곳 · 궁궐·한옥·시장' },
    sampleRoyalNightMeta: { en: '3 spots · Palace, tower, night street', ko: '3곳 · 궁궐·전망대·야시장' },
    sampleGangnamSkylineMeta: { en: '3 spots · Library, tower, river park', ko: '3곳 · 도서관·타워·한강' },
    sampleBusanDayMeta: { en: '4 spots · Village, market, beach', ko: '4곳 · 마을·시장·해변' },
    sampleOneWonderMeta: { en: '1 spot · Palace', ko: '1곳 · 궁궐' },
    footerCredits: { en: 'Photos: Wikimedia Commons contributors (CC0 · CC BY · CC BY-SA). Estimates are planning guides only.', ko: '사진: Wikimedia Commons 기여자(CC0 · CC BY · CC BY-SA). 예상 경비는 계획용 참고치예요.' },
    budgetSource: { en: 'Fees & hours: Korea Tourism Organization TourAPI + curated Korea spot database · prices checked Dec 2026.', ko: '요금·운영시간: 한국관광공사 TourAPI + 검증된 한국 관광지 DB · 2026년 12월 요금 기준.' },
    sealVerified: { en: 'Verified', ko: '검증' },
    sealMatch: { en: 'Match', ko: '매칭' },
    sealGuess: { en: 'Best guess', ko: '추정' },
    notThisBtn: { en: 'Not this?', ko: '다른 곳인가요?' }
  };

  function isKo() {
    return state.lang === 'ko';
  }

  /** Translate `key` into the active language, filling {name} placeholders from `vars`. */
  function t(key, vars) {
    var entry = DICT[key];
    if (!entry) return key;
    var str = entry[state.lang] != null ? entry[state.lang] : entry.en;
    if (vars) {
      str = str.replace(/\{(\w+)\}/g, function (m, k) {
        return vars[k] != null ? vars[k] : m;
      });
    }
    return str;
  }

  /** Current time in ms. Tests may pin it with window.__KPT_NOW__ to exercise paid mode. */
  function nowMs() {
    try {
      var hook = window.__KPT_NOW__;
      if (hook != null) {
        var parsed = typeof hook === 'number' ? hook : Date.parse(String(hook));
        if (isFinite(parsed)) return parsed;
      }
    } catch (err) {
      /* ignore */
    }
    return Date.now();
  }

  /** True while the public Open Beta Free period is active (through 2027-01-15 in Asia/Seoul). */
  function isOpenBetaFree() {
    var end = Date.parse(BETA_FREE_UNTIL + 'T23:59:59+09:00');
    return nowMs() <= end;
  }

  function urlLangParam() {
    try {
      var params = new URLSearchParams(location.search || '');
      var v = (params.get('lang') || '').trim().toLowerCase();
      if (v === 'ko' || v === 'ko-kr' || v === 'kr' || v === 'korean') return 'ko';
      if (v === 'en' || v === 'en-us' || v === 'english') return 'en';
    } catch (err) {
      /* ignore */
    }
    return '';
  }

  /**
   * English-only public UI: the app is always English unless ?lang=ko is in the URL
   * (owner-only Korean preview). localStorage is never consulted, so a visitor can
   * never get stuck on Korean from an earlier visit.
   */
  function readLang() {
    return urlLangParam() === 'ko' ? 'ko' : 'en';
  }

  /** Keep ?lang=ko in the address bar while the owner previews Korean; remove it on English. */
  function setUrlLangParam(lang) {
    try {
      var params = new URLSearchParams(location.search || '');
      if (lang === 'ko') params.set('lang', 'ko');
      else params.delete('lang');
      var qs = params.toString();
      history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
    } catch (err) {
      /* ignore */
    }
  }

  function categoryLabel(info) {
    return isKo() && info.label_ko ? info.label_ko : info.label;
  }

  function confidenceLabel(info) {
    return isKo() && info.label_ko ? info.label_ko : info.label;
  }

  function cityLabel(city) {
    if (!isKo()) return city;
    return CITY_KO[city] || city;
  }

  function cityLabels(cities) {
    return (cities || []).map(cityLabel);
  }

  var STATION_KO = {
    'Seoul Station': '서울역', 'Busan Station': '부산역', 'Gyeongju Station (KTX)': '경주역(KTX)',
    'Ulsan Station (KTX)': '울산역(KTX)', 'Dongdaegu Station': '동대구역', 'Daejeon Station': '대전역',
    'Suwon Station': '수원역', 'Gangneung Station': '강릉역', 'Jeonju Station': '전주역',
    'Jeju Airport': '제주공항', 'Gimpo Airport (GMP)': '김포공항', 'Gimhae Airport (PUS)': '김해공항',
    'Cheongju Airport (CJJ)': '청주공항', 'Daegu Airport (TAE)': '대구공항', 'Gwangju Airport (KWJ)': '광주공항',
    'Muan Airport (MWX)': '무안공항', 'Yeosu Airport (RSU)': '여수공항', 'Sacheon Airport (HIN)': '사천공항',
    'Pohang-Gyeongju Airport (KPO)': '포항경주공항', 'Yangyang Airport (YNY)': '양양공항',
    'Gwangju Songjeong Station': '광주송정역', 'Yeosu Expo Station': '여수엑스포역', 'Mokpo Station': '목포역',
    'Pohang Station': '포항역', 'Andong Station': '안동역', 'Chuncheon Station': '춘천역',
    'Osong Station': '오송역', 'Changwon Jungang Station': '창원중앙역', 'Jinju Station': '진주역',
    'Suncheon Station': '순천역', 'Iksan Station': '익산역', 'Manjong Station': '만종역',
    'Gapyeong Station': '가평역', 'Danyang Station': '단양역'
  };

  function stationLabel(name) {
    return isKo() && STATION_KO[name] ? STATION_KO[name] : name;
  }

  function durationLong(min) {
    var n = Math.max(0, Math.round(Number(min) || 0));
    var h = Math.floor(n / 60);
    var m = n % 60;
    if (!h) return t('minutesShort', { n: m });
    if (!m) return t('durationHourOnly', { h: h });
    return t('durationHoursMin', { h: h, m: m });
  }

  function sampleLabel(key) {
    var s = SAMPLES[key];
    if (!s) return key;
    return isKo() && s.label_ko ? s.label_ko : s.label;
  }

  /** Primary name for a place: Korean name first in KO mode, English first in EN mode. */
  function displayName(en, ko) {
    if (isKo() && ko) return ko;
    return en || ko || '';
  }

  /** Secondary (smaller) name shown beside the primary one. */
  function secondaryName(en, ko) {
    if (isKo()) return ko ? en : '';
    return ko || '';
  }

  function spotShortName(spot) {
    return displayName(spot.name_en, spot.name_ko);
  }

  function displayPassName(def) {
    return isKo() && def.name_ko ? def.name_ko : def.name;
  }

  function displayPassPhotos(def) {
    return isKo() && def.photos_ko ? def.photos_ko : def.photos;
  }

  function displayPassItinerary(def) {
    return isKo() && def.itinerary_ko ? def.itinerary_ko : def.itinerary;
  }

  /* Korean short tips for the most common spots (EN stays the curated DB tips_en). */
  var TIP_KO = {
    gyeongbokgung: '한복을 입으면 무료 입장. 광화문 수문장 교대식(10:00·14:00)을 놓치지 마세요. ₩10,000 궁궐 통합권으로 5곳을 6개월간 볼 수 있어요.',
    'bukchon-hanok-village': '주민이 사는 동네예요. 조용히, 집 가까이 사진은 삼가세요. 오전 9~10시에 단체 관광객 전에 가면 좋아요. 안국역 2번 출구에서 도보 10분.',
    insadong: '전통찻집과 공예품 가게가 이어진 거리 — 쌈지길 중정이 포토 스팟. 안국역 6번 출구에서 5분.',
    'gwangjang-market': '먹자골목에서 빈대떡과 마약김밥을 드세요 — 현금 준비. 먹자골목은 매일 09:00–23:00, 상점은 일요일 휴무.',
    'namsan-seoul-tower': '남산 오르미 엘리베이터 + 케이블카 왕복(약 ₩15,000) 또는 01A 셔틀버스. 전망대 성인 ₩29,000(2026). 2027년 1~3월 리모델링 휴관 예정.',
    'haeundae-beach': '부산 대표 해변 — 무료. 해변열차·스카이캡슐은 미포에서 출발. 해운대역 3·5번 출구에서 도보 약 10분.',
    changdeokgung: '유네스코 궁궐 + 후원(비밀의 정원) 시간제 투어 +₩5,000. 월요일 휴무. ₩10,000 궁궐 통합권 사용 가능.',
    myeongdong: '길거리 음식 카트는 15~17시경 열려(주말은 더 이름) 17시 이후가 가장 활기차요. 화장품 가게는 10시경부터 — 무료 샘플·세금 환급엔 여권 챙기기.',
    'starfield-library': '무료. 코엑스 몰 B1의 거대한 책장 홀 — 오전이 한결 조용해요. 봉은사·코엑스 아쿠아리움과 묶기 좋아요.',
    'lotte-world-tower': '서울스카이 전망대(117~123층) — 온라인 예약 추천, 성인 ₩33,000. 118층 유리 바닥 스카이 데크.',
    'gamcheon-culture-village': '무료 언덕 예술 마을. 토성역 6번 출구에서 마을버스 사하1-1·서구2·서구2-2 타고 감정초등학교 하차 후 도보 5분. 오전 9:30 전에 가세요.',
    'jagalchi-market': '1층에서 활어를 골라 2층에서 먹는 방식 — kg당 가격을 먼저 확인하세요. 매달 1·3·5번째 화요일 휴무, 05:00–22:00.'
  };

  function applyStaticI18n() {
    document.documentElement.lang = isKo() ? 'ko' : 'en';
    document.title = t('docTitle');
    var meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', t('metaDesc'));
    $$('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    $$('[data-i18n-html]').forEach(function (el) {
      el.innerHTML = t(el.getAttribute('data-i18n-html'));
    });
    $$('[data-i18n-placeholder]').forEach(function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    $$('[data-i18n-aria-label]').forEach(function (el) {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria-label')));
    });
    $$('[data-i18n-label]').forEach(function (el) {
      el.setAttribute('label', t(el.getAttribute('data-i18n-label')));
    });
    updateLangToggleUi();
    updateBetaFreeUi();
    renderAffiliateDisclosure();
  }

  function updateLangToggleUi() {
    $$('#lang-toggle .lang-btn').forEach(function (btn) {
      var on = btn.getAttribute('data-lang') === state.lang;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    // English-only public UI: the EN | 한 toggle appears only inside the owner's ?lang=ko preview.
    var ownerMode = isKo() || !!state.ownerPreview;
    var toggle = $('#lang-toggle');
    if (toggle) toggle.classList.toggle('hidden', !ownerMode);
    var ownerBar = $('#owner-preview-bar');
    if (ownerBar) ownerBar.classList.toggle('hidden', !ownerMode);
  }

  /** Apply Open Beta Free copy/visibility (one date flip in BETA_FREE_UNTIL turns this off). */
  function updateBetaFreeUi() {
    var betaFree = isOpenBetaFree();
    var banner = $('#beta-free-banner');
    if (banner) banner.classList.toggle('hidden', !betaFree);
    var pricing = $('#planned-pricing');
    if (pricing) {
      pricing.classList.toggle('hidden', !betaFree);
      if (!betaFree) pricing.open = false;
    }
    var heroSub = $('.hero-sub');
    if (heroSub) heroSub.textContent = t(betaFree ? 'heroSubBeta' : 'heroSub');
    var sampleCaption = $('.sample-caption');
    if (sampleCaption) sampleCaption.textContent = t(betaFree ? 'sampleCaptionBeta' : 'sampleCaption');
    var footerPrice = $('#footer-price');
    if (footerPrice) footerPrice.textContent = t(betaFree ? 'footerPriceBeta' : 'footerPrice');
    if (state.reportOpen) renderReportDiagnostics();
  }

  /**
   * Owner preview only: switch the whole UI between EN and 한국어 immediately, without losing
   * state and without calling the AI API again — ?lang=ko stays in the URL so a refresh keeps Korean.
   */
  function setLang(lang) {
    if (lang !== 'ko' && lang !== 'en') return;
    if (state.lang === lang) {
      updateLangToggleUi();
      return;
    }
    state.lang = lang;
    if (lang === 'ko') state.ownerPreview = true;
    setUrlLangParam(lang);
    applyStaticI18n();
    renderApiStatus();
    renderTrialStatus();
    renderPhotoList();
    var results = $('#screen-results');
    if (results && !results.classList.contains('hidden') && state.places.length) {
      renderResults();
    }
    if (state.modalOpen) renderPassModal();
    if (state.reportOpen) renderReportDiagnostics();
    var processing = $('#processing');
    if (processing && !processing.classList.contains('hidden') && state.processingKeys) {
      renderProcessing(state.processingKeys);
      var list = $('#processing-steps');
      if (list) markSteps(list, state.processingIdx);
    }
  }

  /* ---- Display-time localization of engine/DB strings (shared with the Worker) ---- */

  function localizeLegLabel(leg) {
    if (!isKo()) return leg.label;
    if (leg.origin && leg.mode === 'arex') return t(leg.label && leg.label.indexOf('KTX') !== -1 ? 'legArexKtx' : 'legArex');
    if (leg.origin && leg.mode === 'ktx') {
      // ICN arrival (AREX + KTX) vs. a plain KTX departure from a city station
      if (leg.arex_minutes != null) return t('legArexKtx');
      return leg.rail_service && leg.rail_service !== 'KTX' ? leg.rail_service + ' / 시외 열차' : t('legKtx');
    }
    if (leg.mode === 'arex') return t('legArex');
    if (leg.return && leg.mode === 'flight') return '복귀 항공 (추정)';
    if (leg.mode === 'ktx') return leg.rail_service && leg.rail_service !== 'KTX' ? leg.rail_service + ' / 시외 열차' : t('legKtx');
    if (leg.mode === 'walk') return t('legWalk');
    if (leg.mode === 'bus' && leg.label === 'Bus') return '버스';
    if (leg.mode === 'subway' || leg.mode === 'bus') return t('legSubway');
    if (leg.mode === 'flight') return t('legFlight');
    if (leg.mode === 'taxi') return t('legTaxi');
    if (leg.mode === 'unknown') return t('legUnknown');
    return leg.label;
  }

  function localizeLegDetail(leg) {
    var detail = flattenNestedParens(String(leg.detail || ''));
    if (!isKo()) return detail;
    if (leg.origin) {
      var originKo = (E.ORIGINS[leg.origin_id] && E.ORIGINS[leg.origin_id].name_ko) || leg.from_name_ko || leg.from_name || '';
      var destKo = leg.to_name_ko || ((state.byId.get(leg.to_id) || {}).name_ko) || leg.to_name || '';
      if (leg.mode === 'arex') {
        var out = originKo + ' → 서울역 · 공항철도 ' + (leg.arex_minutes === E.AREX.all_stop_minutes ? '일반' : '직통') + ' ' + leg.arex_minutes + '분 (' + E.formatWon(leg.arex_krw) + ')';
        if (leg.transfer_min != null) out += ' + ' + leg.transfer_min + '분 ' + destKo + ' 이동' + (leg.transfer_krw ? ' (' + E.formatWon(leg.transfer_krw) + ')' : '');
        return out;
      }
      if (leg.mode === 'flight') {
        return originKo + ' → ' + destKo + ' · 항공 약 ' + (leg.flight_minutes || 70) + '분 (' + E.formatWon(leg.flight_krw || 0) + ') + ' + (leg.transfer_min || 0) + '분 현지 이동';
      }
      if (leg.mode === 'taxi') {
        return originKo + ' → ' + destKo + ' · 택시 약 ' + leg.minutes + '분 (' + E.formatWon(leg.fare_krw) + ')';
      }
      if (leg.mode === 'ktx') {
        if (leg.arex_minutes != null) {
          return originKo + ' → 서울역 · 공항철도 ' + leg.arex_minutes + '분 (' + E.formatWon(leg.arex_krw) + ') + ' + stationLabel(leg.from_station || '') + ' → ' + stationLabel(leg.to_station || '') + ' · KTX 약 ' + durationLong(leg.rail_minutes || 0) + ' + 역 이동';
        }
        return originKo + ' → ' + stationLabel(leg.from_station || '') + ' → ' + stationLabel(leg.to_station || '') + ' → ' + destKo + ' · KTX 약 ' + durationLong(leg.rail_minutes || 0) + ' (' + E.formatWon(leg.rail_krw || leg.fare_krw || 0) + ') + 역 이동 ' + (leg.access_min || 0) + '분 + 대기 ' + (leg.rail_wait_min || 0) + '분 + ' + (leg.egress_min || 0) + '분';
      }
      if (leg.mode === 'walk' || leg.mode === 'subway' || leg.mode === 'bus') {
        return originKo + '에서 ' + destKo + ' · ' + detail.replace(/^From your location · /, '').replace(/^From [^·]+ · /, '');
      }
    }
    if (leg.mode === 'walk') {
      var m = /^([\d.]+) km on foot$/.exec(detail);
      if (m) return t('legWalkDetail', { km: m[1] });
    }
    if (leg.mode === 'flight' && !leg.origin) {
      var depAirport = stationLabel(leg.from_airport || leg.from_station || '');
      var arrAirport = stationLabel(leg.to_airport || leg.to_station || '');
      return depAirport + ' → ' + arrAirport + ' · 항공 약 ' + durationLong(leg.flight_minutes || 0) + ' (' + E.formatWon(leg.flight_krw || 0) + ' 추정) · 제주는 철도 없음 · 공항 이동 ' + leg.access_min + '분 + 수속 ' + leg.rail_wait_min + '분 + ' + leg.egress_min + '분';
    }
    if (leg.mode === 'ktx') {
      if (leg.from_station && leg.to_station && leg.rail_minutes != null) {
        var railParams = {
          from: stationLabel(leg.from_station),
          to: stationLabel(leg.to_station),
          rail: durationLong(leg.rail_minutes),
          access: leg.access_min,
          wait: leg.rail_wait_min,
          egress: leg.egress_min,
          dest: displayName(leg.to_name || '', ((state.byId.get(leg.to_id) || {}).name_ko) || '')
        };
        if (leg.rail_service && leg.rail_service !== 'KTX') {
          railParams.service = leg.rail_service;
          return t('legRailDetailFull', railParams);
        }
        return t('legKtxDetailFull', railParams);
      }
      var k = /^(.+?) → (.+?) \(high-speed rail estimate\)$/.exec(detail);
      if (k) return t('legKtxDetail', { from: cityLabel(k[1]), to: cityLabel(k[2]) });
      return detail.replace('(high-speed rail estimate)', '(고속철도 예상)');
    }
    if (leg.mode === 'unknown') {
      var u = /^No map coordinates for (.+?) — check the address before you go\.$/.exec(detail);
      if (u) return t('legUnknownDetail', { name: displayName(u[1], (state.byId.get(leg.to_id) || state.byId.get(leg.from_id) || {}).name_ko) });
    }
    if (leg.mode === 'subway' || leg.mode === 'bus') {
      return detail
        .replace(/^Jeju island bus ~([\d.]+) km \(no rail on the island\)$/, '제주 버스 약 $1 km (제주는 철도 없음)')
        .replace(/Nearest station/g, t('nearestStation'));
    }
    return detail;
  }

  /** Flatten "Tuesdays (if Tuesday is a public holiday, closed the next day instead)" into one-level prose. */
  function flattenClosedDays(days) {
    var raw = String(days || '').trim();
    var m = /^([A-Za-z]+(?:day)?s?)\s*\(if ([A-Za-z]+day) is a public holiday,\s*closed the next day instead\)$/i.exec(raw);
    return m ? (m[1] + ', or the next day if ' + m[2] + ' is a public holiday') : raw;
  }

  /**
   * Safety net for nested parentheses in engine/Worker copy: "(a (b) c)" → "(a, b c)",
   * "((x))" → "(x)". The engine already avoids nesting (inlineName), so this only catches
   * older Worker responses still in flight (e.g. "… to Hahoe Village (Andong))" → "… Hahoe Village, Andong)").
   */
  function flattenNestedParens(value) {
    var s = String(value == null ? '' : value);
    for (var i = 0; i < 4; i++) {
      var next = s.replace(/\(([^()]*)\(([^()]*)\)([^()]*)\)/g, function (m, a, b, c) {
        var at = a.replace(/\s+$/, '');
        var tail = at + (/[,\s]$/.test(at) || !at ? ' ' : ', ') + b + c;
        return '(' + tail + ')';
      });
      if (next === s) break;
      s = next;
    }
    return s;
  }

  /** Show a TourAPI overview up to maxLen chars, ending at a full sentence/word (never mid-word). */
  function shortOverview(value, maxLen) {
    var text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    var limit = maxLen || 280;
    if (text.length <= limit) return text;
    var slice = text.slice(0, limit);
    var end = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
    if (end >= 80) return slice.slice(0, end + 1).trim();
    var cut = slice.replace(/\s+\S*$/, '').replace(/[,;:\-–—]\s*$/, '');
    return (cut || slice).trim() + '…';
  }

  function localizeWarning(warning) {
    var text = flattenNestedParens(String(warning || ''));
    if (!text) return text;
    // v18.1: normalize the older "(days (note))" copy from previously deployed Worker engines.
    text = text.replace(/May be closed today \(([^()]*(?:\([^()]*\)[^()]*)*)\)\. Tap Change to swap this stop\./g, function (m, days) {
      return 'May be closed today — closed ' + flattenClosedDays(days) + '. You can swap this stop under Recognized places above.';
    });
    if (!isKo()) return text;
    return text
      .replace(/May be closed today — closed (.+?)\. You can swap this stop under Recognized places above\./g, function (m, days) {
        return t('warnClosedToday', { days: days === 'regular closing day' ? t('warnRegularClosing') : days });
      })
      .replace(/Likely closed when you arrive \((.*?)\)\.(?= |$)/g, function (m, hours) {
        return t('warnClosesOnArrival', { hours: hours });
      })
      .replace(/Closes at (\d{2}:\d{2}) — this stop ends (\d+) min after closing\./g, function (m, time, min) {
        return t('warnClosesAt', { time: time, min: min });
      })
      .replace(/After sunset \(~(\d{2}:\d{2})\) — this outdoor stop will be dark\. Visit earlier or swap this stop under Recognized places above\./g, function (m, sunset) {
        return t('warnAfterSunset', { sunset: sunset });
      })
      .replace(/Ends after sunset \(~(\d{2}:\d{2})\) — the last part of this outdoor stop is after dark\./g, function (m, sunset) {
        return t('warnEndsAfterSunset', { sunset: sunset });
      })
      .replace(/Best time: (.+?) — this stop is planned (\d{2}:\d{2}–\d{2}:\d{2}), before then\. Visit later or swap this stop under Recognized places above\./g, function (m, best, time) {
        return t('warnBestEvening', { best: best, time: time });
      });
  }

  function localizeNote(note) {
    var text = flattenNestedParens(String(note || ''));
    if (!isKo() || !text) return text;
    if (text === 'Matched from the file name against our demo database.') return '파일 이름으로 데모 DB와 매칭했어요.';
    if (text === 'Closest place to the photo’s GPS — please confirm.') return '사진 GPS에서 가장 가까운 장소 — 직접 확인해 주세요.';
    if (text === 'Demo guess — no live AI is connected to look at the photo. Tap Change to pick the right place.') return '데모 추측 — 연결된 실시간 AI가 없어 사진을 보지 못했어요. 장소 변경을 눌러 직접 고르세요.';
    if (text === 'Chosen by you.') return '직접 선택했어요.';
    if (text === 'Added by you.') return '직접 추가했어요.';
    var gps = /^Matched from the photo’s GPS \((.+?) km from the pin\)\.$/.exec(text);
    if (gps) return '사진 GPS로 매칭 (핀에서 ' + gps[1] + ' km).';
    var near = /^Nearest place to the photo’s GPS \(~(.+?) km away\)\.$/.exec(text);
    if (near) return '사진 GPS에서 가장 가까운 장소 (약 ' + near[1] + ' km).';
    var sample = /^Sample photo — “(.+)” set\.$/.exec(text);
    if (sample) {
      var key = null;
      Object.keys(SAMPLES).forEach(function (k) { if (SAMPLES[k].label === sample[1]) key = k; });
      return '샘플 사진 — “' + (key ? sampleLabel(key) : sample[1]) + '” 세트.';
    }
    return text;
  }

  var ROW_LABEL_KO = {
    'Admission': '입장료',
    'Lunch (1 meal)': '점심 (1식)',
    'Dinner (1 meal)': '저녁 (1식)',
    'Café & snacks': '카페 & 간식',
    'Optional experience': '선택 체험',
    'Experiences & food': '체험·음식',
    'Subway / bus': '지하철 / 버스',
    'Local transit': '시내 교통',
    'Taxi (city legs)': '택시 (시내 이동)',
    'KTX / intercity': 'KTX / 시외',
    'KTX first class': 'KTX 특실',
    'Domestic flight': '국내선 항공',
    'KTX / flight': 'KTX / 항공',
    'KTX first class + flight': 'KTX 특실 + 항공',
    'Getting there': '출발지 이동',
    'Round-trip flights (est.)': '왕복 항공권 (추정)',
    'Lodging': '숙박'
  };

  function expLabelKo(labelEn) {
    var groups = [E.EXPERIENCE_PRESETS, E.CATEGORY_EXPERIENCES];
    for (var g = 0; g < groups.length; g++) {
      var map = groups[g] || {};
      var keys = Object.keys(map);
      for (var i = 0; i < keys.length; i++) {
        var arr = map[keys[i]];
        if (!Array.isArray(arr)) continue;
        for (var j = 0; j < arr.length; j++) {
          if (arr[j].label_en === labelEn) return arr[j].label_ko || labelEn;
        }
      }
    }
    return labelEn;
  }

  function originNameKo(id) {
    return (E.ORIGINS[id] && E.ORIGINS[id].name_ko) || id;
  }

  function localizeBasis(row, trip) {
    var basis = String(row.basis || '');
    if (!isKo() || !basis) return basis;
    if (row.key === 'admission') {
      var stops = (trip && trip.plan && trip.plan.stops) || [];
      if (stops.length) {
        var paid = stops.filter(function (s) { return Number(s.admission_krw) > 0; });
        var free = stops.filter(function (s) { return s.admission_krw === 0; });
        var unknown = stops.length - paid.length - free.length;
        var parts = paid.map(function (s) { return displayName(s.name_en, s.name_ko) + ' ' + E.formatWon(s.admission_krw); });
        if (free.length) parts.push(t('basisFree', { n: free.length }));
        if (unknown) parts.push(t('basisNoAdmission', { n: unknown }));
        if (parts.length) return parts.join(' + ');
      }
    }
    if (row.key === 'experiences') {
      return basis.split(' + ').map(function (part) {
        return part.replace(/^(.*?)(\s₩[\d,]+)$/, function (m, label, price) { return expLabelKo(label) + price; });
      }).join(' + ');
    }
    if (row.key === 'origin' && trip && trip.plan && trip.plan.origin_leg) {
      return localizeLegDetail(trip.plan.origin_leg);
    }
    if (row.key === 'flights') {
      return '왕복 이코노미 항공권 (' + originNameKo(state.origin) + ') · 1인 항공권 추정';
    }
    if (row.key === 'lodging') {
      return basis
        .replace(/(\d+) nights? × /, '$1박 × ')
        .replace(/ room/, ' 객실')
        .replace(/ ÷ (\d+)/g, ' ÷ $1명');
    }
    if (row.key === 'transport' && row.label === 'Taxi (city legs)') {
      return basis
        .replace(/(\d+) taxi rides? · meter estimate( ÷ (\d+))? · (₩[\d,]+)/, '택시 $1회 · 미터 추정$2 · $3')
        .replace(/ ÷ (\d+)/g, ' ÷ $1명')
        .replace(/last-mile bus:/g, '마지막 구간 버스:')
        .replace(/No taxi legs needed for this route/g, '이 동선에는 택시가 필요 없어요');
    }
    if (row.key === 'intercity') {
      return basis
        .replace(/(\d+) KTX first-class rides?/g, 'KTX 특실 $1회')
        .replace(/(\d+) KTX rides?/g, 'KTX $1회')
        .replace(/(\d+) rail rides? \(([^)]+)\)/g, '철도 $1회 ($2)')
        .replace(/(\d+) (ITX-[A-Za-z]+) rides?/g, '$2 $1회')
        .replace(/(\d+) domestic flights?/g, '국내선 항공 $1회')
        .replace(/ \(est\., no rail link to Jeju\)/g, ' (추정 · 제주는 철도 없음)')
        .replace(/airfare /g, '항공운임 ')
        .replace(/airport transfers /g, '공항 이동 ')
        .replace(/ \+ station transfers /g, ' + 역 이동 ')
        .replace(/\(subway\/bus to and from the stations\)/g, '(역까지·역에서 지하철/버스)')
        .replace(/rail /g, '철도 ');
    }
    return basis
      .replace(/Average meal near your stops/g, '주변 식당 평균')
      .replace(/Average dinner near your stops/g, '주변 저녁 식사 평균')
      .replace(/Coffee, street snack or dessert/g, '커피, 길거리 간식 또는 디저트')
      .replace(/Hanbok rental, cable car, etc\. — skip it to save/g, '한복 대여, 케이블카 등 — 아끼려면 건너뛰세요')
      .replace(/No transit needed for this route/g, '이 동선에는 대중교통이 필요 없어요')
      .replace(/Not needed — all stops are within walking distance/g, '필요 없음 — 모든 장소가 도보 거리')
      .replace(/No rides between stops — the station → first stop ride is included in Getting there/g, '장소 간 이동 없음 — 역에서 첫 장소까지의 이동은 "가는 방법"에 포함')
      .replace(/High-speed rail estimate/g, '고속철도 예상 요금')
      .replace(/last-mile bus:/g, '마지막 구간 버스:')
      .replace(/(\d+) KTX rides?/g, 'KTX $1회')
      .replace(/ \+ station transfers /g, ' + 역 이동 ')
      .replace(/\(subway\/bus to and from the stations\)/g, '(역까지·역에서 지하철/버스)')
      .replace(/rail /g, '철도 ')
      .replace(/(\d+) Seoul subway\/bus rides?/g, '서울 지하철/버스 $1회')
      .replace(/(\d+) Busan metro\/bus rides?/g, '부산 도시철도/버스 $1회')
      .replace(/(\d+) ([A-Za-z-]+) city bus rides?/g, '$2 시내버스 $1회')
      .replace(/(\d+) subway\/bus rides?/g, '대중교통 $1회')
      .replace(/\(mixed\)/g, '(혼합)')
      .replace(/(\d+) rides/g, '탑승 $1회')
      .replace(/(\d+) ride\b/g, '탑승 $1회')
      .replace(/Seoul subway/g, '서울 지하철')
      .replace(/ \/ bus /g, ' / 버스 ')
      .replace(/Busan metro/g, '부산 도시철도');
  }

  function localizeBudgetRow(row, trip) {
    if (!isKo()) return { label: row.label, basis: row.basis };
    var label = ROW_LABEL_KO[row.label] || row.label;
    if (!ROW_LABEL_KO[row.label]) {
      var mm = /^(Lunch|Dinner) \((\d+) meals\)$/.exec(row.label);
      if (mm) label = (mm[1] === 'Lunch' ? '점심' : '저녁') + ' (' + mm[2] + '식)';
    }
    return {
      label: label,
      basis: localizeBasis(row, trip)
    };
  }

  function stopsText(n) {
    return t(n === 1 ? 'stopsOne' : 'stopsMany', { n: n });
  }

  function durationText(min) {
    var n = Math.round(Number(min) || 0);
    return t('minutesShort', { n: n });
  }

  function formatDate(dateStr, style) {
    if (!dateStr) return '';
    var d = new Date(dateStr + 'T12:00:00');
    if (isNaN(d.getTime())) return dateStr;
    if (isKo()) {
      if (style === 'long') return d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
      return d.toLocaleDateString('ko-KR', { month: 'short', day: 'numeric', weekday: 'short' });
    }
    if (style === 'long') return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }

  /* ------------------------------------------------------------------ */
  /* API endpoint helpers                                                */
  /* ------------------------------------------------------------------ */

  function normalizeBase(raw) {
    var s = String(raw || '').trim().replace(/\s+/g, '');
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    s = s.replace(/\/+$/, '');
    s = s.replace(/\/api(\/.*)?$/i, '');
    return s;
  }

  function apiUrl(base, path) {
    return (base ? base : '') + path;
  }

  function readApiBase() {
    try {
      var stored = localStorage.getItem(STORAGE_KEY);
      if (stored === null) return DEFAULT_API_BASE; // never configured → built-in live endpoint
      if (stored === DEMO_STORAGE_VALUE) return ''; // explicit Reset to demo → no live AI
      return normalizeBase(stored) || DEFAULT_API_BASE;
    } catch (err) {
      return DEFAULT_API_BASE;
    }
  }

  function writeApiBase(value) {
    try {
      if (value === null) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, value);
    } catch (err) {
      /* storage can be blocked in private mode */
    }
  }

  function setApiStatus(status, key, vars) {
    state.apiStatus = status;
    state.apiStatusInfo = { key: key, vars: vars || null };
    var el = $('#api-status');
    if (el) el.className = 'api-status ' + status;
    renderApiStatus();
  }

  function renderApiStatus() {
    var txt = $('#api-status-text');
    if (!txt || !state.apiStatusInfo) return;
    txt.textContent = t(state.apiStatusInfo.key, state.apiStatusInfo.vars);
  }

  function probeApi() {
    if (!state.apiBase) {
      // Explicit demo mode: no live API is configured, so nothing is called.
      setApiStatus('demo', 'apiStatusDemo');
      return Promise.resolve();
    }
    setApiStatus('unknown', 'apiStatusChecking');
    return fetchWithTimeout(apiUrl(state.apiBase, '/api/health'), { method: 'GET' }, 5000)
      .then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (data && data.ok) {
          if (data.gemini_configured) {
            setApiStatus('live', 'apiStatusLive', { n: data.places || state.spots.length || 0 });
          } else {
            setApiStatus('demo', 'apiStatusNoKey');
          }
        } else {
          setApiStatus('demo', 'apiStatusDemo');
        }
      })
      .catch(function () {
        setApiStatus('demo', 'apiStatusDemo');
      });
  }

  /* ------------------------------------------------------------------ */
  /* Settings panel                                                      */
  /* ------------------------------------------------------------------ */

  function openSettings() {
    $('#settings-panel').classList.remove('hidden');
    $('#btn-settings').setAttribute('aria-expanded', 'true');
  }

  function closeSettings() {
    $('#settings-panel').classList.add('hidden');
    $('#btn-settings').setAttribute('aria-expanded', 'false');
  }

  function toggleSettings() {
    if ($('#settings-panel').classList.contains('hidden')) openSettings();
    else closeSettings();
  }

  /* ------------------------------------------------------------------ */
  /* Free trial & Travel Pass                                            */
  /* ------------------------------------------------------------------ */

  function findPass(id) {
    for (var i = 0; i < PASSES.length; i++) {
      if (PASSES[i].id === id) return PASSES[i];
    }
    return null;
  }

  function readTrialUsed() {
    try {
      var raw = localStorage.getItem(TRIAL_KEY);
      if (!raw) return 0;
      var data = JSON.parse(raw);
      var n = Number(data && data.used);
      if (!isFinite(n) || n <= 0) return 0;
      return Math.min(TRIAL_PHOTOS, Math.floor(n));
    } catch (err) {
      return 0;
    }
  }

  function writeTrialUsed(n) {
    try {
      localStorage.setItem(TRIAL_KEY, JSON.stringify({ used: n }));
    } catch (err) {
      /* storage can be blocked in private mode — the trial then lasts for this visit only */
    }
  }

  function readActivePass() {
    try {
      var raw = localStorage.getItem(PASS_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || !data.tier) return null;
      if (data.tier === BETA_TIER) {
        return { tier: BETA_TIER, name: BETA_PASS_NAME, activatedAt: data.activatedAt || null, passToken: data.passToken || null };
      }
      var def = findPass(data.tier);
      if (!def) return null;
      return {
        tier: def.id,
        name: def.name,
        days: def.days,
        photoLimit: def.photoLimit,
        itinerary: def.itinerary,
        photosLabel: def.photos,
        activatedAt: data.activatedAt || null,
        passToken: data.passToken || null,
        paymentId: data.paymentId || null,
        provider: data.provider || null,
        expiresAt: data.expiresAt || null
      };
    } catch (err) {
      return null;
    }
  }

  function writeActivePass(tier, extra) {
    try {
      var rec = { tier: tier, activatedAt: new Date().toISOString() };
      if (extra) {
        if (extra.passToken) rec.passToken = extra.passToken;
        if (extra.paymentId) rec.paymentId = extra.paymentId;
        if (extra.provider) rec.provider = extra.provider;
        if (extra.expiresAt) rec.expiresAt = extra.expiresAt;
      }
      localStorage.setItem(PASS_KEY, JSON.stringify(rec));
    } catch (err) {
      /* ignore */
    }
  }

  /** Highest itinerary day count unlocked on this device: 1 without a pass, 30 for beta, pass days for paid tiers.
   *  During Open Beta Free every itinerary length (2–30 d) is free. */
  function passDayLimit() {
    if (isOpenBetaFree()) return 30;
    if (!state.activePass) return 1;
    if (state.activePass.tier === BETA_TIER) return 30;
    var def = findPass(state.activePass.tier);
    return def ? def.days : 1;
  }

  function passStatusText() {
    var p = state.activePass;
    if (!p) return '';
    if (p.tier === BETA_TIER) return t('passStatusBeta');
    var def = findPass(p.tier);
    if (!def) return t('passStatusActive', { name: p.name });
    return t('passStatusPaid', {
      name: displayPassName(def),
      photos: displayPassPhotos(def),
      itinerary: displayPassItinerary(def)
    });
  }

  function maxPlaces() {
    if (isOpenBetaFree()) return 60;
    if (!state.activePass) return MAX_PLACES;
    if (state.activePass.tier === BETA_TIER) return 60;
    var def = findPass(state.activePass.tier);
    return Math.max(MAX_PLACES, Math.min(60, (def ? def.days : 3) * 4));
  }

  function hasPass() {
    return !!state.activePass;
  }

  function trialRemaining() {
    return Math.max(0, TRIAL_PHOTOS - state.trialUsed);
  }

  /** Decide whether a batch of photos may be analyzed on the free trial. */
  function checkTrialGate(count) {
    if (isOpenBetaFree()) return { ok: true, remaining: trialRemaining() };
    if (hasPass()) return { ok: true, remaining: trialRemaining() };
    var remaining = trialRemaining();
    if (remaining <= 0) return { ok: false, reason: 'exhausted', remaining: 0, requested: count };
    if (count > remaining) return { ok: false, reason: 'exceeds', remaining: remaining, requested: count };
    return { ok: true, remaining: remaining };
  }

  function consumeTrial(count) {
    if (isOpenBetaFree()) return;
    if (hasPass()) return;
    state.trialUsed = Math.min(TRIAL_PHOTOS, state.trialUsed + count);
    writeTrialUsed(state.trialUsed);
  }

  function trialDotsHtml(filled, total) {
    var out = [];
    for (var i = 0; i < total; i++) out.push('<span class="trial-dot' + (i < filled ? ' on' : '') + '"></span>');
    return out.join('');
  }

  function renderTrialStatus() {
    var pass = state.activePass;
    var left = trialRemaining();
    var betaFree = isOpenBetaFree();
    var bar = $('#trial-bar');
    var textEl = $('#trial-text');
    var dots = $('#trial-dots');
    var btn = $('#btn-view-passes');
    if (bar && textEl) {
      bar.classList.toggle('hidden', betaFree);
      bar.classList.toggle('trial-unlocked', !!pass);
      bar.classList.toggle('trial-empty', !pass && left === 0);
      bar.setAttribute('data-state', pass ? 'active' : left === 0 ? 'used' : 'trial');
      if (pass) {
        textEl.textContent = passStatusText();
        if (dots) dots.innerHTML = trialDotsHtml(TRIAL_PHOTOS, TRIAL_PHOTOS);
      } else {
        textEl.textContent = t('trialLeft', { left: left, total: TRIAL_PHOTOS });
        if (dots) dots.innerHTML = trialDotsHtml(left, TRIAL_PHOTOS);
      }
      if (btn) {
        btn.classList.toggle('btn-primary', !pass && left === 0);
        btn.classList.toggle('btn-secondary', !!pass || left !== 0);
      }
    }

    var rBar = $('#results-trial');
    var rText = $('#results-trial-text');
    var rDots = $('#results-trial-dots');
    if (rBar && rText) {
      rBar.classList.toggle('hidden', betaFree);
      rBar.classList.toggle('trial-unlocked', !!pass);
      rBar.classList.toggle('trial-empty', !pass && left === 0);
      rBar.setAttribute('data-state', pass ? 'active' : left === 0 ? 'used' : 'trial');
      if (pass) {
        rText.textContent = passStatusText();
        if (rDots) rDots.innerHTML = trialDotsHtml(TRIAL_PHOTOS, TRIAL_PHOTOS);
      } else if (left > 0) {
        rText.textContent = t(state.shared ? 'resultsSharedLeft' : 'resultsTrialLeft', { left: left, total: TRIAL_PHOTOS });
        if (rDots) rDots.innerHTML = trialDotsHtml(left, TRIAL_PHOTOS);
      } else {
        rText.textContent = t('resultsTrialUsed', { total: TRIAL_PHOTOS });
        if (rDots) rDots.innerHTML = trialDotsHtml(0, TRIAL_PHOTOS);
      }
    }

    renderSettingsPassStatus();
  }

  function renderSettingsPassStatus() {
    var el = $('#settings-pass-status');
    if (!el) return;
    if (isOpenBetaFree()) {
      el.textContent = t('settingsOpenBeta');
      return;
    }
    if (state.activePass) {
      el.textContent = t('settingsPassActive', { status: passStatusText() });
    } else {
      el.textContent = t('settingsTrial', { left: trialRemaining(), total: TRIAL_PHOTOS });
    }
  }

  function resetTrialAndPass() {
    state.trialUsed = 0;
    state.activePass = null;
    state.mode = 'full_day';
    state.days = 3;
    try {
      localStorage.removeItem(TRIAL_KEY);
      localStorage.removeItem(PASS_KEY);
    } catch (err) {
      /* ignore */
    }
    renderTrialStatus();
    var results = $('#screen-results');
    if (results && !results.classList.contains('hidden') && state.trip) {
      rebuildTrip();
      renderResults();
    }
    toast(t('toastTrialReset', { n: TRIAL_PHOTOS }), 'success');
  }

  function passContextText(ctx) {
    if (ctx && ctx.reason === 'exhausted') {
      return t('passCtxExhausted', { n: TRIAL_PHOTOS });
    }
    if (ctx && ctx.reason === 'exceeds') {
      var left = ctx.remaining;
      return t(left === 1 ? 'passCtxExceedsOne' : 'passCtxExceedsMany', { left: left, requested: ctx.requested });
    }
    if (ctx && ctx.reason === 'multi_day') {
      var pdef = ctx.suggestedPassId ? findPass(ctx.suggestedPassId) : null;
      var passName = pdef ? displayPassName(pdef) : (isKo() ? '여행 패스' : 'Travel Pass');
      return t('passCtxMultiDay', { days: ctx.requestedDays, pass: passName });
    }
    return t('passCtxDefault');
  }

  function renderPassModal() {
    var cards = $('#pass-cards');
    if (!cards) return;
    cards.innerHTML = '';
    PASSES.forEach(function (p) {
      var btn = document.createElement('button');
      btn.type = 'button';
      var selected = p.id === state.selectedPassId;
      btn.className = 'pass-card' + (selected ? ' selected' : '') + (p.popular ? ' popular' : '');
      btn.setAttribute('data-pass', p.id);
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
      btn.innerHTML =
        (p.popular ? '<span class="pass-pop">' + esc(t('passPopular')) + '</span>' : '') +
        '<span class="pass-row">' +
          '<span class="pass-name"><span class="pass-check" aria-hidden="true"></span>' + esc(displayPassName(p)) + '</span>' +
          '<span class="pass-price-wrap"><span class="pass-price">' + esc(p.price) + '</span><span class="pass-price-krw">' + esc(p.krwLabel) + '</span></span>' +
        '</span>' +
        '<span class="pass-meta">' + esc(displayPassPhotos(p) + ' · ' + displayPassItinerary(p)) + '</span>';
      cards.appendChild(btn);
    });
    var ctx = $('#pass-modal-context');
    if (ctx) ctx.textContent = passContextText(state.modalCtx);
    var sel = findPass(state.selectedPassId) || PASSES[0];
    var sum = $('#pass-selected-summary');
    if (sum) {
      var selMeta = displayPassPhotos(sel) + ' · ' + displayPassItinerary(sel);
      sum.innerHTML = t('passSelected', {
        name: esc(displayPassName(sel)),
        price: esc(sel.price),
        krw: esc(sel.krwLabel),
        meta: esc(selMeta)
      });
    }
  }

  function selectPass(id) {
    if (!findPass(id) || state.selectedPassId === id) return;
    state.selectedPassId = id;
    renderPassModal();
  }

  function openPassModal(ctx, triggerEl) {
    var modal = $('#pass-modal');
    if (!modal) return;
    state.modalCtx = ctx || null;
    if (ctx && ctx.suggestedPassId && findPass(ctx.suggestedPassId)) state.selectedPassId = ctx.suggestedPassId;
    if (!findPass(state.selectedPassId)) state.selectedPassId = 'pass-7day';
    resetCheckoutUi();
    var notice = $('#beta-notice');
    if (notice) notice.classList.add('hidden');
    var paypal = $('#btn-paypal');
    if (paypal) paypal.setAttribute('aria-expanded', 'false');
    renderPassModal();
    if (modal.classList.contains('hidden')) {
      var active = document.activeElement;
      state.lastFocus = triggerEl || (active && active !== document.body ? active : null);
    }
    modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
    state.modalOpen = true;
    var sheet = $('#pass-sheet');
    if (sheet) {
      sheet.scrollTop = 0;
      if (sheet.focus) {
        try { sheet.focus(); } catch (err) { /* ignore */ }
      }
    }
  }

  function closePassModal() {
    var modal = $('#pass-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    document.body.classList.remove('modal-open');
    state.modalOpen = false;
    state.modalCtx = null;
    state.pendingAnalysis = false;
    var focusEl = state.lastFocus;
    state.lastFocus = null;
    if (focusEl && typeof focusEl.focus === 'function') {
      try { focusEl.focus(); } catch (err) { /* ignore */ }
    }
  }

  function openPassesForUser(ev) {
    state.pendingAnalysis = false;
    openPassModal(null, ev && ev.currentTarget ? ev.currentTarget : null);
  }

  function showBetaCheckoutNotice() {
    setCheckoutBusy(false);
    setCheckoutStatus('');
    var notice = $('#beta-notice');
    if (!notice) return;
    notice.classList.remove('hidden');
    var paypal = $('#btn-paypal');
    if (paypal) paypal.setAttribute('aria-expanded', 'true');
    if (notice.scrollIntoView) {
      try { notice.scrollIntoView({ block: 'nearest' }); } catch (err) { /* ignore */ }
    }
    var betaBtn = $('#btn-beta-pass');
    if (betaBtn && betaBtn.focus) {
      try { betaBtn.focus(); } catch (err) { /* ignore */ }
    }
  }

  function setCheckoutStatus(text, kind) {
    var el = $('#pass-checkout-status');
    if (!el) return;
    if (!text) {
      el.className = 'pass-checkout-status hidden';
      el.textContent = '';
      return;
    }
    el.textContent = text;
    el.className = 'pass-checkout-status' + (kind ? ' ' + kind : '');
  }

  function setCheckoutBusy(busy) {
    var btn = $('#btn-paypal');
    if (!btn) return;
    btn.disabled = !!busy;
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function resetCheckoutUi() {
    setCheckoutBusy(false);
    setCheckoutStatus('');
    var container = $('#portone-paypal-container');
    if (container) {
      container.innerHTML = '';
      container.classList.add('hidden');
      container.setAttribute('aria-hidden', 'true');
    }
  }

  function postJson(url, body, ms) {
    return fetchWithTimeout(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, ms || 12000)
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) { return { res: res, data: data }; });
      });
  }

  var portoneSdkPromise = null;
  function loadPortOneSdk() {
    if (window.PortOne) return Promise.resolve(window.PortOne);
    if (portoneSdkPromise) return portoneSdkPromise;
    portoneSdkPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = PORTONE_SDK_SRC;
      script.async = true;
      script.onload = function () {
        if (window.PortOne) resolve(window.PortOne);
        else { portoneSdkPromise = null; reject(new Error('portone_sdk_unavailable')); }
      };
      script.onerror = function () {
        portoneSdkPromise = null;
        reject(new Error('portone_sdk_failed'));
      };
      document.head.appendChild(script);
    });
    return portoneSdkPromise;
  }

  function startCheckout() {
    var pass = findPass(state.selectedPassId) || PASSES[0];
    var notice = $('#beta-notice');
    if (notice) notice.classList.add('hidden');
    resetCheckoutUi();
    if (!state.apiBase) {
      showBetaCheckoutNotice();
      return;
    }
    setCheckoutBusy(true);
    setCheckoutStatus(t('checkoutPreparing'), 'info');
    postJson(apiUrl(state.apiBase, '/api/payments/prepare'), { passId: pass.id }, 10000)
      .then(function (out) {
        var data = out.data;
        if (!out.res.ok || !data || data.ok === false) {
          setCheckoutStatus('');
          showBetaCheckoutNotice();
          return;
        }
        if (!data.configured || !data.storeId || !data.channelKey || !data.paymentId) {
          setCheckoutStatus('');
          showBetaCheckoutNotice();
          return;
        }
        setCheckoutStatus(t('checkoutOpening'), 'info');
        return loadPortOneSdk().then(function (PortOne) {
          launchPortOnePayment(PortOne, data, pass);
        });
      })
      .catch(function () {
        setCheckoutStatus('');
        showBetaCheckoutNotice();
      });
  }

  function launchPortOnePayment(PortOne, prep, pass) {
    var request = {
      storeId: prep.storeId,
      channelKey: prep.channelKey,
      paymentId: prep.paymentId,
      orderName: prep.orderName,
      totalAmount: prep.totalAmount,
      currency: prep.currency,
      payMethod: prep.payMethod,
      customData: { passId: prep.passId }
    };
    if (prep.provider === 'paypal_spb') {
      request.uiType = prep.uiType || 'PAYPAL_SPB';
      request.windowType = 'UI';
    }
    var settled = false;
    function onSuccess(resp) {
      if (settled) return;
      settled = true;
      var pid = (resp && (resp.paymentId || resp.id)) || prep.paymentId;
      verifyCheckoutPayment(prep, pid);
    }
    function onFail(err) {
      if (settled) return;
      settled = true;
      setCheckoutBusy(false);
      var msg = err && (err.message || err.msg) ? String(err.message || err.msg).slice(0, 160) : '';
      setCheckoutStatus(t('checkoutNotCompleted', { detail: msg ? ' ' + msg : '' }), 'error');
    }

    if (prep.provider === 'paypal_spb' && typeof PortOne.loadPaymentUI === 'function') {
      var container = $('#portone-paypal-container');
      if (container) {
        container.classList.remove('hidden');
        container.setAttribute('aria-hidden', 'false');
        container.innerHTML = '';
      }
      try {
        var maybe = PortOne.loadPaymentUI(request, {
          onPaymentSuccess: onSuccess,
          onPaymentFail: onFail
        });
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(function (resp) {
            if (resp && (resp.paymentId || resp.id)) onSuccess(resp);
          }, onFail);
        }
      } catch (err) {
        onFail(err);
      }
      return;
    }

    if (typeof PortOne.requestPayment !== 'function') {
      setCheckoutBusy(false);
      setCheckoutStatus(t('checkoutUnavailable'), 'error');
      return;
    }
    Promise.resolve()
      .then(function () { return PortOne.requestPayment(request); })
      .then(function (resp) {
        if (resp && (resp.code || resp.message) && !resp.paymentId) onFail(resp);
        else onSuccess(resp);
      }, onFail);
  }

  function verifyCheckoutPayment(prep, paymentId) {
    setCheckoutStatus(t('checkoutVerifying'), 'info');
    postJson(apiUrl(state.apiBase, '/api/payments/verify'), { paymentId: paymentId, passId: prep.passId }, 12000)
      .then(function (out) {
        var data = out.data;
        if (!out.res.ok || !data || data.ok === false || !data.verified || !data.passToken) {
          setCheckoutBusy(false);
          setCheckoutStatus(t('checkoutVerifyFailed'), 'error');
          toast(t('toastPaymentVerifyFailed'), 'error');
          return;
        }
        activatePaidPass(prep.passId, data);
      })
      .catch(function () {
        setCheckoutBusy(false);
        setCheckoutStatus(t('checkoutServerFailed'), 'error');
      });
  }

  function activatePaidPass(tier, data) {
    var def = findPass(tier) || PASSES[0];
    var extra = {
      passToken: data.passToken || null,
      paymentId: data.paymentId || null,
      provider: data.provider || null,
      expiresAt: data.expires_at || null
    };
    writeActivePass(def.id, extra);
    state.activePass = {
      tier: def.id,
      name: def.name,
      days: def.days,
      photoLimit: def.photoLimit,
      itinerary: def.itinerary,
      photosLabel: def.photos,
      activatedAt: new Date().toISOString(),
      passToken: extra.passToken,
      paymentId: extra.paymentId,
      provider: extra.provider,
      expiresAt: extra.expiresAt
    };
    var continuePending = state.pendingAnalysis && state.photos.length > 0;
    closePassModal();
    renderTrialStatus();
    renderModeToggle();
    var results = $('#screen-results');
    if (results && !results.classList.contains('hidden') && state.trip) {
      rebuildTrip();
      renderResults();
    }
    toast(t('toastPassActivated', { name: displayPassName(def), itinerary: displayPassItinerary(def) }), 'success');
    if (continuePending) analyzePhotos();
  }

  function activateBetaPass(options) {
    var o = options || {};
    writeActivePass(BETA_TIER);
    state.activePass = { tier: BETA_TIER, name: BETA_PASS_NAME, activatedAt: new Date().toISOString() };
    var continuePending = state.pendingAnalysis && state.photos.length > 0;
    closePassModal();
    renderTrialStatus();
    renderModeToggle();
    var results = $('#screen-results');
    if (results && !results.classList.contains('hidden') && state.trip) {
      rebuildTrip();
      renderResults();
    }
    if (!o.silent) toast(t('toastBetaActivated'), 'success');
    if (continuePending) analyzePhotos();
  }

  function applyUrlParams() {
    try {
      var params = new URLSearchParams(location.search || '');
      var changed = false;
      // English-only public UI. ?lang=ko is an owner-only preview: it stays in the address bar
      // so a refresh keeps Korean and is never written to localStorage. ?lang=en is just the
      // public default, so the parameter is stripped from the address bar.
      var langParam = (params.get('lang') || '').trim().toLowerCase();
      if (langParam) {
        if (langParam === 'ko' || langParam === 'ko-kr' || langParam === 'kr' || langParam === 'korean') {
          state.lang = 'ko';
          state.ownerPreview = true;
        } else if (langParam === 'en' || langParam === 'en-us' || langParam === 'english') {
          state.lang = 'en';
          params.delete('lang');
          changed = true;
        }
      }
      var beta = params.get('beta');
      if (beta === '1' || beta === 'beta' || params.get('pass') === 'beta') {
        if (!state.activePass || state.activePass.tier !== BETA_TIER) {
          writeActivePass(BETA_TIER);
          state.activePass = { tier: BETA_TIER, name: BETA_PASS_NAME, activatedAt: new Date().toISOString() };
          toast(t('toastBetaActivated'), 'success');
        }
        // Strip the testing parameter so it is never shared by accident.
        params.delete('beta');
        params.delete('pass');
        changed = true;
      }
      if (changed) {
        var qs = params.toString();
        try {
          history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
        } catch (err2) { /* ignore */ }
      }
    } catch (err) {
      /* URLSearchParams missing in very old browsers — ignore */
    }
  }

  function trapModalFocus(ev, sheetSelector) {
    var sheet = $(sheetSelector || '#pass-sheet');
    if (!sheet) return;
    var items = $$('button, input, textarea, select, a[href]', sheet).filter(function (el) {
      return !el.disabled && !(el.closest && el.closest('.hidden'));
    });
    if (!items.length) return;
    var first = items[0];
    var last = items[items.length - 1];
    var active = document.activeElement;
    if (ev.shiftKey && (active === first || active === sheet)) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && active === last) {
      ev.preventDefault();
      first.focus();
    } else if (!sheet.contains(active)) {
      ev.preventDefault();
      first.focus();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Screens                                                             */
  /* ------------------------------------------------------------------ */

  function showScreen(name) {
    var upload = $('#screen-upload');
    var processing = $('#processing');
    var results = $('#screen-results');
    upload.classList.toggle('hidden', name !== 'upload');
    processing.classList.toggle('hidden', name !== 'processing');
    results.classList.toggle('hidden', name !== 'results');
    // v18: never auto-request location here — geolocation runs only when the user taps “Use my location”.
  }

  /* ------------------------------------------------------------------ */
  /* File reading: EXIF + 768px canvas resize                            */
  /* ------------------------------------------------------------------ */

  function resizeImageToDataUrl(file, maxSide, quality) {
    return new Promise(function (resolve) {
      if (!file || typeof URL === 'undefined' || !URL.createObjectURL) {
        resolve(null);
        return;
      }
      var url;
      try {
        url = URL.createObjectURL(file);
      } catch (err) {
        resolve(null);
        return;
      }
      var img = new Image();
      img.onload = function () {
        try {
          var w0 = img.naturalWidth || img.width;
          var h0 = img.naturalHeight || img.height;
          if (!w0 || !h0) {
            URL.revokeObjectURL(url);
            resolve(null);
            return;
          }
          var scale = Math.min(1, maxSide / Math.max(w0, h0));
          var w = Math.max(1, Math.round(w0 * scale));
          var h = Math.max(1, Math.round(h0 * scale));
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext && canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(url);
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          var dataUrl = canvas.toDataURL('image/jpeg', quality);
          URL.revokeObjectURL(url);
          resolve(dataUrl && dataUrl.indexOf('data:image') === 0 ? dataUrl : null);
        } catch (err) {
          try { URL.revokeObjectURL(url); } catch (e) {}
          resolve(null);
        }
      };
      img.onerror = function () {
        try { URL.revokeObjectURL(url); } catch (e) {}
        resolve(null);
      };
      img.src = url;
    });
  }

  function stripDataUrl(dataUrl) {
    var i = String(dataUrl || '').indexOf(',');
    return i === -1 ? String(dataUrl || '') : String(dataUrl).slice(i + 1);
  }

  /* ------------------------------------------------------------------ */
  /* Upload handling                                                     */
  /* ------------------------------------------------------------------ */

  function handleFiles(fileList) {
    if (state.busy) return;
    var files = Array.prototype.slice.call(fileList || []);
    var room = MAX_PHOTOS - state.photos.length;
    if (room <= 0) {
      toast(t('toastMaxPhotos', { n: MAX_PHOTOS }));
      return;
    }
    var images = files.filter(function (f) {
      return (f.type && f.type.indexOf('image/') === 0) || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name || '');
    });
    if (!images.length) {
      toast(t('toastChooseImages'));
      return;
    }
    if (images.length > room) toast(t('toastSkippedExtra', { n: MAX_PHOTOS }));

    var queue = images.slice(0, room);
    var chain = Promise.resolve();
    queue.forEach(function (file) {
      chain = chain.then(function () {
        var photo = {
          key: 'ph' + (++state.photoSeq),
          name: String(file.name || 'photo').slice(0, 60),
          size: file.size || 0,
          exif: null,
          dataUrl: null,
          error: null
        };
        var readExif = file.arrayBuffer && ExifReader
          ? file.arrayBuffer().then(
              function (buf) {
                try { photo.exif = ExifReader.parse(buf); } catch (e) { photo.exif = null; }
              },
              function () { photo.exif = null; }
            )
          : Promise.resolve();
        return readExif
          .then(function () { return resizeImageToDataUrl(file, 768, 0.8); })
          .then(function (dataUrl) {
            photo.dataUrl = dataUrl;
            if (!dataUrl && !(photo.exif && (photo.exif.gps || photo.exif.takenAt))) {
              photo.error = 'Preview unavailable';
            }
            state.photos.push(photo);
            renderPhotoList();
          });
      });
    });
    chain.then(function () {
      if (state.photos.length) {
        toast(state.photos.length === 1
          ? t('toastPhotoReadyOne')
          : t('toastPhotoReadyMany', { n: state.photos.length }));
      }
    });
  }

  function renderPhotoList() {
    var list = $('#photo-list');
    if (!list || !E) return;
    list.innerHTML = '';
    state.photos.forEach(function (photo, idx) {
      var li = document.createElement('li');
      li.className = 'photo-item';
      var thumb = photo.dataUrl
        ? '<img alt="" src="' + esc(photo.dataUrl) + '">'
        : icon('image', 'ico-lg');
      var gps = photo.exif && photo.exif.gps;
      var meta =
        gps
          ? '<span class="gps-badge ok">' + icon('map-pin', 'ico-xs') + ' GPS</span><span>' + gps.lat.toFixed(4) + ', ' + gps.lng.toFixed(4) + '</span>'
          : '<span class="gps-badge none">' + esc(t('noGps')) + '</span><span>' + esc(t('identifiedVisually')) + '</span>';
      if (photo.exif && photo.exif.takenAt) meta += '<span>· ' + esc(photo.exif.takenAt.slice(0, 16)) + '</span>';
      if (photo.error) meta += '<span>· ' + esc(t('previewUnavailable')) + '</span>';
      li.innerHTML =
        '<div class="photo-thumb">' + thumb + '</div>' +
        '<div class="photo-info">' +
          '<p class="photo-name">' + esc(t('photoN', { n: idx + 1, name: photo.name })) + '</p>' +
          '<p class="photo-meta">' + meta + '</p>' +
        '</div>' +
        '<button class="remove-btn" type="button" data-remove="' + esc(photo.key) + '" aria-label="' + esc(t('removePhotoAria', { n: idx + 1 })) + '">' + icon('x', 'ico-sm') + '</button>';
      list.appendChild(li);
    });

    var btn = $('#btn-analyze');
    var has = state.photos.length > 0;
    btn.classList.toggle('hidden', !has);
    btn.disabled = !has || state.busy;
  }

  function removePhoto(key) {
    state.photos = state.photos.filter(function (p) { return p.key !== key; });
    renderPhotoList();
  }

  /* ------------------------------------------------------------------ */
  /* Processing overlay                                                  */
  /* ------------------------------------------------------------------ */

  function renderProcessing(steps) {
    var title = $('#processing-title');
    if (title) title.textContent = t('processingTitle');
    var list = $('#processing-steps');
    list.innerHTML = '';
    steps.forEach(function (stepKey) {
      var li = document.createElement('li');
      li.innerHTML = '<span class="step-icon" aria-hidden="true"></span><span>' + esc(t(stepKey)) + '</span>';
      list.appendChild(li);
    });
  }

  function markSteps(list, activeIndex) {
    $$('li', list).forEach(function (li, i) {
      li.classList.toggle('done', i < activeIndex);
      li.classList.toggle('active', i === activeIndex);
    });
  }

  function runProcessing(steps, work) {
    state.busy = true;
    state.processingKeys = steps;
    state.processingIdx = 0;
    renderProcessing(steps);
    showScreen('processing');
    var list = $('#processing-steps');
    var idx = 0;
    markSteps(list, 0);
    var timer = setInterval(function () {
      idx = Math.min(steps.length - 1, idx + 1);
      state.processingIdx = idx;
      markSteps(list, idx);
    }, 620);
    var minDuration = wait(Math.max(1100, steps.length * 560));
    var job = Promise.resolve().then(work).then(
      function (v) { return { ok: true, value: v }; },
      function (err) { return { ok: false, error: err }; }
    );
    return Promise.all([minDuration, job]).then(function (results) {
      clearInterval(timer);
      markSteps(list, steps.length);
      state.busy = false;
      return wait(280).then(function () {
        if (!results[1].ok) throw results[1].error;
        return results[1].value;
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Places from spots / analysis                                        */
  /* ------------------------------------------------------------------ */

  function placeFromSpot(spot, opts) {
    var o = opts || {};
    return {
      key: 'place-' + (++state.placeSeq),
      spotId: spot.id,
      name_en: spot.name_en,
      name_ko: spot.name_ko,
      city: spot.city || '',
      category: spot.category,
      confidence: o.confidence || 'high',
      source: o.source || 'curated_db',
      note: o.note || '',
      alternatives: o.alternatives || [],
      suggestionId: o.suggestionId || null,
      thumbnail: o.thumbnail || null,
      gpsAssisted: !!o.gpsAssisted
    };
  }

  function namesToSpotIds(names, excludeId) {
    var out = [];
    (Array.isArray(names) ? names : []).forEach(function (name) {
      if (typeof name !== 'string') return;
      var s = E.findSpotByName(name, state.spots);
      if (s && s.id !== excludeId && out.indexOf(s.id) === -1) out.push(s.id);
    });
    return out.slice(0, 3);
  }

  // v24 (Kali Day 4): a confirm chip must be able to be the same photo as the AI's answer — same region,
  // same kind of place, and for a confident (high) AI answer a name that really overlaps. Without this,
  // a correct "Juknokwon" or "Jeongbang Waterfall" card offered unrelated spots (Ulsan Taehwagang
  // National Garden, Cheonjiyeon/Cheonjeyeon Waterfall) as "Please confirm" chips.
  var GENERIC_PLACE_TOKENS = {
    waterfall: 1, falls: 1, beach: 1, temple: 1, palace: 1, market: 1, village: 1, park: 1, garden: 1,
    mountain: 1, gate: 1, bridge: 1, street: 1, cafe: 1, hall: 1, pond: 1, lake: 1, island: 1, museum: 1,
    tower: 1, fortress: 1, castle: 1, shrine: 1, forest: 1, valley: 1, cave: 1, cliff: 1, bay: 1, harbor: 1,
    harbour: 1, station: 1, city: 1, national: 1, the: 1, of: 1, and: 1, in: 1, grand: 1, old: 1, new: 1,
    south: 1, korea: 1, korean: 1, jeju: 1, seoul: 1, busan: 1, daegu: 1, gyeongju: 1, incheon: 1,
    '폭포': 1, '해변': 1, '사찰': 1, '시장': 1, '마을': 1, '공원': 1, '산': 1, '성': 1, '문': 1, '다리': 1,
    '거리': 1, '호수': 1, '섬': 1, '박물관': 1, '탑': 1, '궁': 1, '정원': 1
  };
  var CATEGORY_FAMILIES = {
    nature: ['nature', 'park', 'beach'], park: ['park', 'nature'], beach: ['beach', 'nature'],
    temple: ['temple'], landmark: ['landmark', 'royal_palace', 'traditional_street', 'hanok_village'],
    royal_palace: ['royal_palace', 'landmark'],
    hanok_village: ['hanok_village', 'neighborhood', 'traditional_street', 'village'],
    neighborhood: ['neighborhood', 'hanok_village', 'shopping_street', 'traditional_street', 'village'],
    traditional_street: ['traditional_street', 'neighborhood', 'shopping_street', 'hanok_village'],
    shopping_street: ['shopping_street', 'shopping', 'market', 'traditional_street', 'neighborhood'],
    market: ['market', 'food_market', 'shopping_street', 'shopping'], food_market: ['market', 'food_market', 'food'],
    museum: ['museum'], village: ['village', 'hanok_village', 'neighborhood'],
    cafe_district: ['cafe_district', 'cafe', 'shopping_street']
  };
  function categoriesCompatible(aiCat, dbCat) {
    if (!aiCat || !dbCat || aiCat === dbCat) return true;
    var fa = CATEGORY_FAMILIES[aiCat];
    var fb = CATEGORY_FAMILIES[dbCat];
    if (!fa || !fb) return true; // an unfamiliar AI label never blocks a chip
    for (var i = 0; i < fa.length; i++) if (fa[i] === dbCat || fb.indexOf(fa[i]) !== -1) return true;
    for (var j = 0; j < fb.length; j++) if (fb[j] === aiCat) return true;
    return false;
  }
  function distinctiveTokens(text) {
    var words = String(text || '').toLowerCase().normalize('NFKC').match(/[a-z0-9가-힣]+/g) || [];
    return words.filter(function (w) { return w.length >= 2 && !GENERIC_PLACE_TOKENS[w]; });
  }
  function namesLookAlike(primary, spot) {
    var a = distinctiveTokens(primary);
    var b = [];
    [spot.name_en, spot.name_ko, spot.id].concat(Array.isArray(spot.aliases) ? spot.aliases : []).forEach(function (n) {
      b = b.concat(distinctiveTokens(n));
    });
    for (var i = 0; i < a.length; i++) {
      for (var j = 0; j < b.length; j++) {
        if (a[i] === b[j]) return true;
        // shared 4-letter prefix catches spelling variants such as Juknokwon / Juknokwan
        if (a[i].length >= 4 && b[j].length >= 4 && a[i].slice(0, 4) === b[j].slice(0, 4)) return true;
      }
    }
    return false;
  }
  function confirmAltPlausible(spot, photo, confidence) {
    if (!spot) return false;
    // A low/medium guess already uses alternatives as "did you mean" candidates from any city
    // (R10: Busan Haeundae guess → Daecheon Beach in Boryeong was the right tap).
    if (confidence !== 'high') return true;
    // A confident answer that is not in the DB must not offer other places as confirm chips:
    // same region, same kind of place, and a name that really overlaps.
    if (photo.city && E.cityNamesCompatible && !E.cityNamesCompatible(photo.city, spot.city)) return false;
    if (!categoriesCompatible(photo.category || '', spot.category || '')) return false;
    return namesLookAlike(photo.place_name_en || photo.place_name_ko || '', spot);
  }
  // v25 (Kali Day 5 P2): "Not this one? Try:" chips on a verified (high-confidence curated-DB) card.
  // A verified card stays in its own region and kind of place: Namiseom (Gapyeong) must not offer
  // Seoul Forest, and Haedong Yonggungsa (Busan) must not offer Naksansa (Yangyang). Before, the
  // DB-card filter passed a hardcoded 'medium', so every alternative slipped through.
  function notThisAltPlausible(spot, photo, confidence, anchorSpot) {
    if (!spot) return false;
    if (confidence !== 'high') return true;
    var region = (anchorSpot && anchorSpot.city) || (photo && photo.city) || '';
    if (region && E.cityNamesCompatible && !E.cityNamesCompatible(region, spot.city)) return false;
    var kind = (photo && photo.category) || (anchorSpot && anchorSpot.category) || '';
    if (!categoriesCompatible(kind, spot.category || '')) return false;
    return true;
  }

  function buildPlacesFromLive(data) {
    var photos = (data.photos || []).slice().sort(function (a, b) {
      return (Number(a.index) || 0) - (Number(b.index) || 0);
    });
    return photos.slice(0, MAX_PHOTOS).map(function (p, i) {
      var src = state.photos[i];
      var thumb = src && src.dataUrl ? src.dataUrl : null;
      var spot = p.spot_id ? state.byId.get(p.spot_id) : null;
      var photoConfidence = p.confidence || 'medium';
      if (spot) {
        var place = placeFromSpot(spot, {
          confidence: p.confidence || 'medium',
          source: 'curated_db',
          note: p.notes || '',
          thumbnail: thumb,
          gpsAssisted: !!p.gps_assisted
        });
        place.alternatives = namesToSpotIds(p.alternatives, spot.id).filter(function (id) {
          return notThisAltPlausible(state.byId.get(id), p, photoConfidence, spot);
        });
        return place;
      }
      var suggested = p.suggested_spot_id ? state.byId.get(p.suggested_spot_id) : null;
      var altIds = namesToSpotIds(p.alternatives, suggested ? suggested.id : null);
      if (suggested && altIds.indexOf(suggested.id) === -1) altIds.unshift(suggested.id);
      altIds = altIds.filter(function (id) { return confirmAltPlausible(state.byId.get(id), p, photoConfidence); });
      return {
        key: 'place-' + (++state.placeSeq),
        spotId: null,
        name_en: p.place_name_en || 'Unknown place',
        name_ko: p.place_name_ko || '',
        city: p.city || '',
        category: p.category || 'landmark',
        confidence: p.confidence || 'low',
        source: p.source === 'curated_db' && suggested ? 'curated_db' : 'ai_estimate',
        note: p.notes || '',
        alternatives: altIds.slice(0, 3),
        suggestionId: suggested && altIds.indexOf(suggested.id) !== -1 ? suggested.id : null,
        thumbnail: thumb,
        gpsAssisted: !!p.gps_assisted,
        tourInfo: p.tour_info || null
      };
    });
  }

  function matchFilenameToSpot(filename) {
    var base = String(filename || '').replace(/\.[a-z0-9]+$/i, '');
    var n = E.normalizeName(base);
    if (!n || n.length < 2) return null;
    for (var i = 0; i < state.spots.length; i++) {
      var spot = state.spots[i];
      var idN = E.normalizeName(spot.id);
      if (idN.length >= 5 && n.indexOf(idN) !== -1) return spot;
      var en = E.normalizeName(String(spot.name_en).replace(/\(.*?\)/g, ''));
      if (en.length >= 5 && (n.indexOf(en) !== -1 || (en.indexOf(n) !== -1 && n.length >= 6))) return spot;
      var aliases = Array.isArray(spot.aliases) ? spot.aliases : [];
      for (var j = 0; j < aliases.length; j++) {
        var raw = String(aliases[j]);
        var an = E.normalizeName(raw);
        var minLen = /[\uac00-\ud7af]/.test(raw) ? 2 : 4;
        if (an.length >= minLen && n.indexOf(an) !== -1) return spot;
      }
    }
    return null;
  }

  function demoIdentify(photo) {
    var hint = matchFilenameToSpot(photo.name);
    if (hint) {
      return { spot: hint, confidence: 'medium', note: 'Matched from the file name against our demo database.', gpsAssisted: false };
    }
    if (photo.exif && photo.exif.gps) {
      var near = E.nearestSpotByGps(photo.exif.gps.lat, photo.exif.gps.lng, state.spots);
      if (near && near.km <= 0.8) {
        return { spot: near.spot, confidence: 'high', note: 'Matched from the photo’s GPS (' + near.km.toFixed(1) + ' km from the pin).', gpsAssisted: true };
      }
      if (near && near.km <= 5) {
        return { spot: near.spot, confidence: 'medium', note: 'Nearest place to the photo’s GPS (~' + near.km.toFixed(1) + ' km away).', gpsAssisted: true };
      }
      if (near && near.km <= 40) {
        return { spot: near.spot, confidence: 'low', note: 'Closest place to the photo’s GPS — please confirm.', gpsAssisted: true };
      }
    }
    var pool = ['gyeongbokgung', 'bukchon-hanok-village', 'gwangjang-market', 'namsan-seoul-tower', 'myeongdong', 'changdeokgung', 'hongdae', 'starfield-library', 'gamcheon-culture-village', 'haeundae-beach'];
    var h = hashString((photo.name || '') + '|' + (photo.size || 0));
    var pick = state.byId.get(pool[h % pool.length]) || state.spots[h % state.spots.length];
    return { spot: pick, confidence: 'low', note: 'Demo guess — no live AI is connected to look at the photo. Tap Change to pick the right place.', gpsAssisted: false };
  }

  function buildPlacesFromDemo() {
    return state.photos.map(function (photo) {
      var hit = demoIdentify(photo);
      if (!hit || !hit.spot) return null;
      return placeFromSpot(hit.spot, {
        confidence: hit.confidence,
        source: 'demo',
        note: hit.note,
        thumbnail: photo.dataUrl || null,
        gpsAssisted: hit.gpsAssisted
      });
    }).filter(Boolean);
  }

  /* ------------------------------------------------------------------ */
  /* Analysis (live API; explicit demo mode only falls back to demo)      */
  /* ------------------------------------------------------------------ */

  /**
   * Call the live /api/analyze endpoint.
   * Always resolves to a structured result so callers never have to guess:
   *   { ok: true, data }                                          live analysis succeeded
   *   { ok: false, reason: 'demo_mode' }                          explicit demo mode (no endpoint)
   *   { ok: false, reason: 'rate_limit'|'network'|'server'|'timeout', status }
   */
  function callAnalyzeApi() {
    var images = state.photos.filter(function (p) { return p.dataUrl; }).slice(0, MAX_PHOTOS).map(function (p) {
      var hasExif = p.exif && (p.exif.gps || p.exif.takenAt);
      return {
        data: stripDataUrl(p.dataUrl),
        mime_type: 'image/jpeg',
        exif: hasExif ? { gps: p.exif.gps || null, takenAt: p.exif.takenAt || null } : null
      };
    });
    if (!state.apiBase) return Promise.resolve({ ok: false, reason: 'demo_mode' }); // explicit demo mode sends nothing
    if (!images.length) return Promise.resolve({ ok: false, reason: 'server', status: 0 });
    return fetchWithTimeout(
      apiUrl(state.apiBase, '/api/analyze'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: images, locale: 'en', client: 'pwa-1.0' })
      },
      32000
    )
      .then(function (res) {
        if (!res.ok) {
          var reason = res.status === 429 ? 'rate_limit' : 'server';
          return { ok: false, reason: reason, status: res.status };
        }
        return Promise.resolve()
          .then(function () { return res.json(); })
          .then(function (data) {
            if (!data || data.ok === false || !Array.isArray(data.photos) || !data.photos.length) {
              return { ok: false, reason: 'server', status: res.status };
            }
            return { ok: true, data: data };
          }, function () {
            return { ok: false, reason: 'server', status: res.status };
          });
      })
      .catch(function (err) {
        var isTimeout = err && String(err.message || err) === 'timeout';
        return { ok: false, reason: isTimeout ? 'timeout' : 'network', status: 0 };
      });
  }

  function liveFailureToastKey(reason) {
    if (reason === 'rate_limit') return 'toastLiveRateLimit';
    if (reason === 'timeout') return 'toastLiveTimeout';
    if (reason === 'network') return 'toastLiveNetwork';
    return 'toastLiveServer';
  }

  function analyzePhotos() {
    if (state.busy || !state.photos.length) return Promise.resolve();
    var gate = checkTrialGate(state.photos.length);
    if (!gate.ok) {
      // Free trial used up or too many photos for it — show the 5 Travel Passes instead.
      state.pendingAnalysis = true;
      openPassModal({ reason: gate.reason, remaining: gate.remaining, requested: gate.requested }, $('#btn-analyze'));
      return Promise.resolve();
    }
    state.pendingAnalysis = false;
    var steps = ['stepReading', 'stepIdentifying', 'stepEstimating', 'stepBuilding'];
    var liveFailure = null;
    return runProcessing(steps, function () {
      return callAnalyzeApi().then(function (res) {
        if (res && res.ok) {
          state.source = 'live';
          state.places = buildPlacesFromLive(res.data);
          state.notice = { type: 'info', key: 'noticeLive' };
          consumeTrial(state.photos.length);
        } else if (res && res.reason === 'demo_mode') {
          // Explicit demo mode only: no live endpoint is configured, so match locally.
          state.source = 'demo';
          state.places = buildPlacesFromDemo();
          state.notice = { type: 'demo', key: 'noticeDemoNoAI' };
          consumeTrial(state.photos.length);
        } else {
          // Live AI mode failed. Never show random demo guesses and never consume the trial.
          liveFailure = res || { ok: false, reason: 'network', status: 0 };
          return;
        }
        state.shared = false;
        state.mode = 'full_day';
      });
    }).then(function () {
      if (liveFailure) {
        // Keep the selected photos and stay on the upload screen so the visitor can retry.
        showScreen('upload');
        renderTrialStatus();
        toast(t(liveFailureToastKey(liveFailure.reason)), 'error');
        return;
      }
      finishAnalysis();
      if (!selectedSpots().length) toast(t('toastPickPlace'));
    });
  }

  function startSample(key) {
    if (state.busy) return Promise.resolve();
    var sample = SAMPLES[key] || SAMPLES['seoul-classics'];
    var ids = sample.ids.filter(function (id) { return state.byId.has(id); });
    if (!ids.length) {
      toast(t('toastSampleUnavailable'));
      return Promise.resolve();
    }
    var steps = ['stepReadingSample', 'stepIdentifying', 'stepEstimating', 'stepBuilding'];
    return runProcessing(steps, function () {
      return wait(300).then(function () {
        state.places = ids.map(function (id, i) {
          var spot = state.byId.get(id);
          var place = placeFromSpot(spot, {
            confidence: 'high',
            source: 'sample',
            note: 'Sample photo — “' + sample.label + '” set.',
            thumbnail: null
          });
          place.sampleIndex = i;
          return place;
        });
        state.source = 'sample';
        state.shared = false;
        state.mode = 'full_day';
        state.notice = { type: 'info', key: 'noticeSample', params: { sample: key } };
      });
    }).then(function () {
      finishAnalysis();
    });
  }

  function finishAnalysis() {
    rebuildTrip();
    renderResults();
    renderTrialStatus();
    showScreen('results');
    try { window.scrollTo(0, 0); } catch (err) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /* Trip building + share hash                                          */
  /* ------------------------------------------------------------------ */

  function selectedSpots() {
    var seen = {};
    var list = [];
    state.places.forEach(function (p) {
      if (p.spotId && state.byId.has(p.spotId) && !seen[p.spotId]) {
        seen[p.spotId] = true;
        list.push(state.byId.get(p.spotId));
      }
    });
    return list;
  }

  function encodePlanToken(ids, mode, days) {
    var payload = { v: 1, m: mode === 'half_day' ? 'h' : mode === 'multi_day' ? 'm' : 'f', s: ids };
    if (mode === 'multi_day') payload.d = days || 3;
    var json = JSON.stringify(payload);
    var bytes = new TextEncoder().encode(json);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodePlanToken(token) {
    var b64 = String(token).replace(/-/g, '+').replace(/_/g, '/');
    var pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    var bin = atob(b64 + pad);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function clearHash() {
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch (err) { /* ignore */ }
  }

  function updateHash() {
    var ids = selectedSpots().map(function (s) { return s.id; });
    if (!ids.length) {
      clearHash();
      return;
    }
    try {
      history.replaceState(null, '', location.pathname + location.search + '#plan=' + encodePlanToken(ids, state.mode, state.days));
    } catch (err) { /* ignore */ }
  }

  function buildShareUrl() {
    var ids = selectedSpots().map(function (s) { return s.id; });
    return location.origin + location.pathname + location.search + '#plan=' + encodePlanToken(ids, state.mode, state.days);
  }

  function effectiveLodging() {
    if (state.lodging !== 'auto') return state.lodging;
    if (state.mode === 'multi_day') {
      var profile = E.BUDGET_STYLES[state.style] || E.BUDGET_STYLES.standard;
      return profile.lodging;
    }
    return 'none';
  }

  function selectedExperiencesList() {
    var list = [];
    state.places.forEach(function (p) {
      if (!p.spotId) return;
      var spot = state.byId.get(p.spotId);
      if (!spot) return;
      var picked = state.experiences[p.key] || [];
      if (!picked.length) return;
      E.experiencesForSpot(spot).forEach(function (ex) {
        if (picked.indexOf(ex.id) !== -1) {
          list.push({ spot_id: spot.id, exp_id: ex.id, label_en: ex.label_en, label_ko: ex.label_ko, krw: ex.krw });
        }
      });
    });
    return list;
  }

  function buildTripOptions(styleOverride) {
    var style = styleOverride || state.style;
    var opts = {
      mode: state.mode,
      startTime: START_TIME,
      date: planDate(),
      fxRate: FX,
      style: style,
      people: state.people,
      originId: state.origin,
      originCoords: state.originCoords
    };
    if (state.mode === 'multi_day') opts.days = state.days;
    var originDef = E.ORIGINS[state.origin];
    if (originDef && originDef.type === 'overseas') {
      opts.flights = E.flightsForOrigin(state.origin, style, FX);
    }
    var lodging;
    if (state.lodging === 'auto') {
      var profile = E.BUDGET_STYLES[style] || E.BUDGET_STYLES.standard;
      lodging = state.mode === 'multi_day' ? profile.lodging : 'none';
    } else {
      lodging = state.lodging;
    }
    if (lodging && lodging !== 'none' && E.LODGING_TIERS[lodging]) {
      opts.lodging = lodging;
      opts.nights = state.mode === 'multi_day' ? Math.max(1, state.days - 1) : 1;
    }
    var exps = selectedExperiencesList();
    if (exps.length) opts.experiences = exps;
    return opts;
  }

  function hasTripExtras() {
    return (state.origin !== 'my_location' || !!state.originCoords) ||
      state.style !== 'standard' || state.people > 1 ||
      effectiveLodging() !== 'none' || selectedExperiencesList().length > 0;
  }

  function rebuildTrip() {
    var spots = selectedSpots();
    if (!spots.length || !E) {
      state.trip = null;
      state.standardTotal = null;
    } else {
      var opts = buildTripOptions();
      state.trip = E.buildTrip(spots, opts);
      state.standardTotal = null;
      if (state.style !== 'standard') {
        var stdOpts = buildTripOptions('standard');
        // keep the same experience picks so the comparison is purely the budget style
        if (opts.experiences) stdOpts.experiences = opts.experiences;
        var stdTrip = E.buildTrip(spots, stdOpts);
        if (stdTrip && stdTrip.budget) state.standardTotal = stdTrip.budget.total;
      }
    }
    updateHash();
    var seq = ++state.planSeq;
    // Live mode: let the Worker's /api/plan compute the authoritative route + budget,
    // keeping the local engine result on screen until (or unless) it answers.
    // When the visitor added trip extras (origin, style, people, lodging, experiences)
    // the old Worker build does not know about them, so we keep the local engine result.
    if (state.source === 'live' && spots.length && !hasTripExtras()) syncPlanWithApi(seq);
  }

  function syncPlanWithApi(seq) {
    var body = {
      spot_ids: selectedSpots().map(function (s) { return s.id; }),
      mode: state.mode,
      start_time: START_TIME,
      date: planDate(),
      fx_rate: FX
    };
    if (state.mode === 'multi_day') body.days = state.days;
    fetchWithTimeout(
      apiUrl(state.apiBase, '/api/plan'),
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
      15000
    )
      .then(function (res) {
        return res.ok ? res.json() : null;
      })
      .then(function (data) {
        if (!data || data.ok === false || !data.plan || !data.budget) return;
        if (seq !== state.planSeq) return; // a newer edit already replaced this plan
        // Older Worker builds ignore `days` and answer with a 1-day plan — keep the local multi-day itinerary.
        if (state.mode === 'multi_day' && data.plan.mode !== 'multi_day') return;
        // Older Worker builds run an earlier engine (no engine_rev): keep the newer local engine
        // result (closing-time alerts, realistic KTX legs, village-bus fares) on screen.
        if (data.plan.engine_rev !== E.ENGINE_REV) return;
        state.trip = { plan: data.plan, budget: data.budget };
        renderTimeline();
        renderBudget();
        renderMap();
        renderAffiliateCard();
      })
      .catch(function () {
        /* keep the locally computed plan when the Worker is unreachable */
      });
  }

  /* ------------------------------------------------------------------ */
  /* Rendering: banner, cards, timeline, budget                          */
  /* ------------------------------------------------------------------ */

  function noticeText(n) {
    if (!n) return '';
    if (n.key === 'noticeSample') return t('noticeSample', { label: sampleLabel(n.params && n.params.sample) });
    if (n.key) return t(n.key, n.params);
    return n.text || '';
  }

  function summaryHeadline() {
    var n = state.places.length;
    var onRoute = selectedSpots().length;
    var plan = state.trip && state.trip.plan;
    var modeLabel;
    if (state.mode === 'half_day') modeLabel = t('modeHalfDay');
    else if (state.mode === 'multi_day') modeLabel = isKo() ? (state.days + '일') : (state.days + '-Day');
    // v26 (Kali Day 6 P3): a short 1-spot plan is shown as Half-day in the route summary — make
    // the headline use the same effective mode instead of a fixed "1-Day".
    else if (plan && plan.effective_mode === 'half_day') modeLabel = t('modeHalfDay');
    else modeLabel = t('modeFullDay');
    // Recognized photos and stops actually on the route are counted separately when they differ
    // (e.g. 4 recognized photos, 2 confirmed places in the route — QA Day 3). v30 (Kali Day 10):
    // when some photos are not on route, drop the day-length suffix — the period toggle and the
    // route summary already show the plan length, and "4 recognized · 2 on route · 1-Day" read as
    // if all four photos were on the one-day plan.
    if (isKo()) {
      if (onRoute < n) return n + '곳 인식 · ' + onRoute + '곳 경로 반영';
      return n + '곳 · ' + modeLabel;
    }
    if (onRoute < n) return n + ' recognized · ' + onRoute + ' on route';
    return n + (n === 1 ? ' Spot · ' : ' Spots · ') + modeLabel;
  }

  /** v18 Midnight Navy summary hero: thumbnails, headline, KPI strip and stop chain. */
  function renderSummaryHero() {
    var titleEl = $('#results-title');
    var kpiEl = $('#hero-kpi');
    var subEl = $('#hero-subline');
    var thumbsEl = $('#hero-thumbs');
    if (titleEl) titleEl.textContent = summaryHeadline();
    var trip = state.trip;
    var plan = trip && trip.plan;
    var b = trip && trip.budget;
    if (kpiEl) {
      var bits = [];
      if (plan && plan.total_minutes > 0) bits.push('~' + durationLong(plan.total_minutes));
      // v27 (Kali Day 7 P3): the hero estimate is the exact receipt total — the old ₩1,000 rounding made
      // the headline differ from the budget table's total row.
      if (b && b.total) bits.push((isKo() ? '예상 ' : 'Est. ') + krwRange(b.total.krw_low, b.total.krw_high) + ' (' + usdRange(b.total.usd_low, b.total.usd_high) + ')');
      if (plan && plan.mode === 'multi_day' && plan.active_days) {
        bits.push(isKo() ? ('일정 있는 날 ' + plan.active_days + '일') : (plan.active_days + (plan.active_days === 1 ? ' active day' : ' active days')));
      }
      kpiEl.textContent = bits.join(' · ');
      kpiEl.classList.toggle('hidden', !bits.length);
    }
    if (subEl) {
      var stops = (plan && plan.stops) ? plan.stops : [];
      var chain = stops.map(function (st) { return displayName(st.name_en, st.name_ko); }).filter(Boolean).join(' → ');
      subEl.textContent = chain;
      subEl.classList.toggle('hidden', !chain);
    }
    if (thumbsEl) {
      var imgs = [];
      state.photos.forEach(function (p) { if (p.dataUrl && imgs.length < 5) imgs.push({ src: p.dataUrl, label: p.name || '' }); });
      if (!imgs.length) {
        var seenImg = {};
        state.places.forEach(function (p) {
          if (imgs.length >= 6) return;
          var src = spotImg(p.spotId);
          if (src && !seenImg[src]) {
            seenImg[src] = true;
            imgs.push({ src: src, label: displayName(p.name_en, p.name_ko) });
          }
        });
      }
      thumbsEl.innerHTML = imgs.map(function (im) {
        return '<span class="hero-thumb"><img alt="" src="' + esc(im.src) + '"></span>';
      }).join('');
      thumbsEl.classList.toggle('hidden', !imgs.length);
    }
  }

  function renderBanner() {
    var el = $('#results-banner');
    if (!state.notice) {
      el.className = 'notice hidden';
      el.textContent = '';
      return;
    }
    el.className = 'notice ' + (state.notice.type || 'info');
    el.textContent = noticeText(state.notice);
  }

  // v30 (Kali Day 10): a short full-day plan is shown as Half-day in the headline and route summary
  // (v26). The period toggle now agrees: when the plan's effective mode is half_day the Half-day
  // tab is the pressed one, never "1 Spot · Half-day" above a pressed 1-Day tab.
  function effectivePeriodMode() {
    var plan = state.trip && state.trip.plan;
    // v31 (Kali Day 11 P3): when recognized photos exist but none is on the route (0 on route —
    // the place is not in the DB yet), there is no plan length to show: press neither day tab
    // instead of a misleading "1-Day [pressed]" above "1 recognized · 0 on route".
    if (state.mode !== 'multi_day' && state.places.length && !selectedSpots().length) return null;
    if (state.mode !== 'multi_day' && plan && plan.effective_mode === 'half_day') return 'half_day';
    return state.mode;
  }
  function shortPlanIsHalfDay() {
    var plan = state.trip && state.trip.plan;
    return !!(state.mode !== 'multi_day' && plan && plan.effective_mode === 'half_day');
  }

  function renderModeToggle() {
    var periodMode = effectivePeriodMode();
    $$('#mode-toggle .mode-btn').forEach(function (btn) {
      if (btn.getAttribute('data-multi-toggle')) {
        var multiActive = state.mode === 'multi_day' || state.multiOpen;
        btn.classList.toggle('active', state.mode === 'multi_day');
        btn.setAttribute('aria-pressed', multiActive ? 'true' : 'false');
        btn.setAttribute('aria-expanded', (state.mode === 'multi_day' || state.multiOpen) ? 'true' : 'false');
        return;
      }
      var active = !!periodMode && btn.getAttribute('data-mode') === periodMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    var row = $('#multi-day-row');
    var limit = passDayLimit();
    if (row) {
      row.innerHTML = '';
      MULTI_DAY_OPTIONS.forEach(function (d) {
        var unlocked = limit >= d;
        var active = state.mode === 'multi_day' && state.days === d;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mode-btn mode-btn-day' + (active ? ' active' : '') + (unlocked ? '' : ' locked');
        btn.setAttribute('data-mode', 'multi_day');
        btn.setAttribute('data-days', String(d));
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.innerHTML = icon(unlocked ? 'calendar' : 'lock', 'ico-sm') + '<span>' + esc(t('multiDayBtn', { d: d })) + '</span>';
        row.appendChild(btn);
      });
    }
    var hint = $('#multi-day-hint');
    if (hint) {
      if (isOpenBetaFree()) {
        hint.textContent = t('multiDayHintOpenBeta');
      } else if (!state.activePass) {
        hint.textContent = t('multiDayHintLocked');
      } else if (state.activePass.tier === BETA_TIER) {
        hint.textContent = t('multiDayHintBeta');
      } else {
        var pdef = findPass(state.activePass.tier);
        hint.textContent = t('multiDayHintPass', {
          name: pdef ? displayPassName(pdef) : state.activePass.name,
          limit: limit
        });
      }
    }
    var panel = $('#multi-day-panel');
    if (panel) {
      var open = state.mode === 'multi_day' || state.multiOpen;
      panel.classList.toggle('hidden', !open);
      var passBtn = $('#btn-multi-passes');
      if (passBtn) passBtn.classList.toggle('hidden', isOpenBetaFree() || !!state.activePass);
    }
  }

  function renderOriginGeoControls() {
    var btn = $('#btn-origin-geo');
    var help = $('#origin-geo-help');
    var isMy = state.origin === 'my_location';
    var blocked = state.geoError === 'denied' || state.geoError === 'unsupported' || state.geoError === 'failed';
    var showHelp = isMy && blocked;
    if (btn) {
      var labelKey = 'originGeoUse';
      var secondary = false;
      if (isMy && blocked) {
        labelKey = 'originGeoRetry';
      } else if (isMy && state.originCoords) {
        labelKey = 'originGeoRefresh';
        secondary = true;
      }
      var geoIcon = (isMy && state.originCoords) ? 'refresh' : ((isMy && blocked) ? 'alert' : 'locate');
      btn.innerHTML = icon(geoIcon, 'ico-sm') + '<span>' + esc(t(labelKey)) + '</span>';
      btn.className = 'btn origin-geo-btn ' + (secondary ? 'btn-secondary' : 'btn-primary');
      btn.disabled = !!state.geoBusy;
      btn.setAttribute('aria-busy', state.geoBusy ? 'true' : 'false');
    }
    if (help) help.classList.toggle('hidden', !showHelp);
  }

  function renderOriginBar() {
    var sel = $('#origin-select');
    if (sel && sel.value !== state.origin) sel.value = state.origin;
    renderOriginGeoControls();
    var note = $('#origin-note');
    if (!note) return;
    var plan = state.trip && state.trip.plan;
    var leg = plan && plan.origin_leg;
    var originDef = E.ORIGINS[state.origin];
    if (state.origin === 'my_location') {
      if (state.geoBusy) {
        note.textContent = t('originGeoBusy');
        note.className = 'origin-note';
      } else if (leg) {
        note.textContent = t('originGeoReady', { min: leg.minutes });
        note.className = 'origin-note ok';
      } else if (state.geoError === 'failed') {
        note.textContent = t('originGeoFailed');
        note.className = 'origin-note';
      } else {
        note.textContent = t('originGeoHint');
        note.className = 'origin-note';
      }
    } else if (originDef && originDef.type === 'overseas') {
      note.textContent = t('originFlightNote');
      note.className = 'origin-note ok';
    } else if (leg) {
      var name = isKo() && originDef ? originDef.name_ko : (originDef ? originDef.name_en : state.origin);
      note.textContent = t('originResolved', { name: name, min: leg.minutes });
      note.className = 'origin-note ok';
    } else {
      note.textContent = '';
      note.className = 'origin-note';
    }
    renderOriginAffChip();
  }

  function requestOriginGeolocation(opts) {
    var auto = !!(opts && opts.auto);
    if (!navigator.geolocation || !navigator.geolocation.getCurrentPosition) {
      state.originCoords = null;
      state.geoBusy = false;
      state.geoError = 'unsupported';
      if (!auto) toast(t('originGeoUnsupported'), 'error');
      if (auto) { renderOriginBar(); return; }
      rebuildTrip();
      renderResults();
      return;
    }
    state.geoBusy = true;
    renderOriginBar();
    try {
      navigator.geolocation.getCurrentPosition(
        function (pos) {
          state.geoBusy = false;
          var lat = pos && pos.coords ? pos.coords.latitude : null;
          var lng = pos && pos.coords ? pos.coords.longitude : null;
          if (!E.isInKoreaCoords(lat, lng)) {
            state.originCoords = null;
            state.geoError = null;
            if (!auto) toast(t('originGeoOutside'), 'error');
            rebuildTrip();
            renderResults();
            return;
          }
          state.originCoords = { lat: lat, lng: lng };
          state.geoError = null;
          rebuildTrip();
          renderResults();
          toast(t('originGeoFound'), 'success');
        },
        function (err) {
          state.geoBusy = false;
          state.originCoords = null;
          state.geoError = (err && err.code === 1) ? 'denied' : 'failed';
          if (!auto) toast(t(state.geoError === 'denied' ? 'originGeoDenied' : 'originGeoFailed'), 'error');
          rebuildTrip();
          renderResults();
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
      );
    } catch (err) {
      state.geoBusy = false;
      state.geoError = 'unsupported';
      if (!auto) toast(t('originGeoUnsupported'), 'error');
      if (auto) { renderOriginBar(); return; }
      rebuildTrip();
      renderResults();
    }
  }

  /** On results entry, ask for GPS once without a click so the browser prompt appears right away.
   *  Geo is only auto-tried once per results session (state.geoAutoTried); the dedicated
   *  button stays available for a manual retry after denial or in an in-app browser. */
  function maybeAutoRequestOriginGeolocation() {
    // v18: geolocation is opt-in — only the “Use my location” button triggers it.
    return;
  }

  function setOrigin(originId) {
    if (!E.ORIGINS[originId]) return;
    state.origin = originId;
    if (originId === 'my_location') {
      requestOriginGeolocation();
      return;
    }
    rebuildTrip();
    renderResults();
  }

  function setOriginSelectValue(originId) {
    var sel = $('#origin-select');
    if (sel) sel.value = originId;
  }

  function setStyle(style) {
    if (!E.BUDGET_STYLES[style] || state.style === style) return;
    state.style = style;
    // Budget style is linked to experience picks: luxury selects every add-on, budget clears them,
    // and returning to standard drops only the auto-selected add-ons (manual picks stay).
    if (style === 'luxury') {
      state.places.forEach(function (p) {
        if (!p.spotId) return;
        var spot = state.byId.get(p.spotId);
        if (!spot) return;
        state.experiences[p.key] = E.experiencesForSpot(spot).map(function (e) { return e.id; });
      });
    } else if (style === 'budget') {
      state.experiences = {};
      state.expTouched = {};
    } else if (style === 'standard') {
      state.places.forEach(function (p) {
        if (!state.expTouched[p.key]) delete state.experiences[p.key];
      });
    }
    rebuildTrip();
    renderResults();
  }

  function setPeople(n) {
    var v = Math.max(1, Math.min(9, parseInt(n, 10) || 1));
    if (state.people === v) return;
    state.people = v;
    rebuildTrip();
    renderResults();
  }

  function setLodging(value) {
    if (value !== 'auto' && value !== 'none' && !E.LODGING_TIERS[value]) return;
    state.lodging = value;
    rebuildTrip();
    renderResults();
  }

  function optionListHtml(selectedId, placeholder, query, excludeIds) {
    var parts = [];
    if (placeholder) parts.push('<option value="">' + esc(placeholder) + '</option>');
    var tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    var limit = tokens.length ? 200 : 0;
    var shown = 0;
    var truncated = false;
    (state.cityGroups || []).forEach(function (group) {
      var matches = group.spots.filter(function (s) {
        if (excludeIds && excludeIds[s.id]) return false;
        if (!tokens.length) return true;
        var hay = state.searchText.get(s.id) || ((s.name_en || '') + ' ' + (s.name_ko || '') + ' ' + (s.city || '') + ' ' + (s.category || '')).toLowerCase();
        for (var i = 0; i < tokens.length; i++) {
          if (hay.indexOf(tokens[i]) === -1) return false;
        }
        return true;
      });
      if (selectedId && tokens.length && state.byId.has(selectedId) && !matches.some(function (s) { return s.id === selectedId; })) {
        var selectedSpot = state.byId.get(selectedId);
        if (selectedSpot && (selectedSpot.city || 'Other') === group.city && !(excludeIds && excludeIds[selectedId])) {
          matches = [selectedSpot].concat(matches);
        }
      }
      if (!matches.length) return;
      if (limit && shown >= limit) { truncated = true; return; }
      var slice = limit ? matches.slice(0, limit - shown) : matches;
      if (slice.length < matches.length) truncated = true;
      shown += slice.length;
      parts.push('<optgroup label="' + esc(cityLabel(group.city)) + '">');
      slice.forEach(function (s) {
        parts.push('<option value="' + esc(s.id) + '"' + (s.id === selectedId ? ' selected' : '') + '>' + esc(spotLabel(s)) + '</option>');
      });
      parts.push('</optgroup>');
    });
    if (tokens.length && truncated) parts.push('<option value="" disabled>' + esc(t('narrowHint', { n: state.spots.length })) + '</option>');
    return parts.join('');
  }

  function sourceText(source) {
    if (source === 'sample') return t('sourceSample');
    if (source === 'demo') return t('sourceDemo');
    if (source === 'ai_estimate') return t('sourceAi');
    if (source === 'shared') return t('sourceShared');
    return t('sourceCurated');
  }

  function mapSearchUrl(item) {
    var lat = item && isNumber(Number(item.lat)) && item.lat !== null && item.lat !== '' ? Number(item.lat) : null;
    var lng = item && isNumber(Number(item.lng)) && item.lng !== null && item.lng !== '' ? Number(item.lng) : null;
    if (isNumber(item && item.lat) && isNumber(item && item.lng)) {
      lat = item.lat; lng = item.lng;
    }
    if (lat !== null && lng !== null && isFinite(lat) && isFinite(lng)) {
      return 'https://www.google.com/maps/search/?api=1&query=' + lat + ',' + lng;
    }
    var q = [item && (item.name_ko || item.name_en), item && item.name_en, item && (item.city || '')].filter(Boolean).join(' ');
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q || 'Korea');
  }

  // Sentence abbreviations that must not end a tip sentence ("National Treasure No. 18", "St. John").
  var TIP_ABBREV_RE = /\b(?:No|Nos|St|Mr|Mrs|Ms|Dr|Prof|Rev|Mt|Ft|Jr|Sr|vs|etc|est|approx|e\.g|i\.e|ca)\.$/i;

  /** First sentence of a tip (20–150 chars), never cutting after No. / St. / Dr. / etc. */
  function firstTipSentence(raw) {
    for (var i = 20; i <= 150 && i < raw.length; i++) {
      var ch = raw.charAt(i);
      if (ch !== '.' && ch !== '!' && ch !== '?') continue;
      var next = raw.charAt(i + 1);
      if (next && next !== ' ') continue;
      var head = raw.slice(0, i + 1);
      if (ch === '.' && TIP_ABBREV_RE.test(head)) continue;
      return head;
    }
    if (raw.length <= 150) return raw;
    // v25: never cut a tip mid-word/mid-sentence-number — break at the last word boundary.
    var cut = raw.slice(0, 150).replace(/[\s,;:—–-]+\S*$/, '');
    return (cut || raw.slice(0, 150)) + '…';
  }

  function tipText(spot) {
    if (!spot || !spot.tips_en) return '';
    // Strip a trailing provenance note like "(Source: Wikidata/Wikipedia)" — never shown in a tip.
    var raw = String(spot.tips_en).replace(/\s*\(Source:[^()]*(?:\([^()]*\)[^()]*)*\)\s*$/, '').replace(/\s+/g, ' ').trim();
    if (!raw) return '';
    if (isKo() && TIP_KO[spot.id]) return TIP_KO[spot.id];
    var short = firstTipSentence(raw);
    return isKo() ? t('tipOriginalPrefix') + short : short;
  }

  function buildPlaceCard(place, index, placeGuide) {
    var spot = place.spotId ? state.byId.get(place.spotId) : null;
    var cat = categoryInfo(place.category);
    var conf = CONFIDENCE[place.confidence] || CONFIDENCE.medium;

    var imgSrc = place.thumbnail || spotImg(place.spotId);
    var thumb = imgSrc
      ? '<img alt="" src="' + esc(imgSrc) + '" loading="lazy">'
      : icon(cat.icon, 'ico-xl');

    // v18 seal card: 2-digit pin number + a quiet Korean-style seal pill (high → Verified, low → Best guess).
    // v24 (Kali Day 4): "Verified" only for a curated-DB (or sample) record — a high-confidence AI
    // estimate that is not in our curated DB is a match, never "Verified".
    var num = (index + 1 < 10 ? '0' : '') + (index + 1);
    var dbBacked = place.source !== 'ai_estimate';
    var sealKey = conf.cls === 'high' && dbBacked ? 'sealVerified' : (conf.cls === 'high' ? 'sealMatch' : (conf.cls === 'medium' ? 'sealMatch' : 'sealGuess'));
    var sealIcon = conf.cls === 'high' && dbBacked ? 'shield-check' : (conf.cls === 'high' || conf.cls === 'medium' ? 'check' : 'alert');
    var badges = '<span class="badge badge-num">' + num + '</span>' +
      '<span class="seal seal-' + conf.cls + '">' + icon(sealIcon, 'ico-xs') + esc(t(sealKey)) + '</span>';
    // v32 (Kali Day 12 P2): the category label is shown on every card (high, medium and low) — the
    // Day-12 AI-estimate cards (Likely match) had no category next to the city, while high cards did.
    var facts =
      '<p class="place-facts">' +
        '<span class="place-fact">' + icon(cat.icon, 'ico-xs') + ' ' + esc(categoryLabel(cat)) + '</span>' +
        (place.city ? '<span class="place-fact place-city">' + icon('map-pin', 'ico-xs') + ' ' + esc(cityLabel(place.city)) + '</span>' : '') +
        '<span class="place-fact conf-fact ' + conf.cls + '">' + esc(confidenceLabel(conf)) + '</span>' +
        (place.source === 'sample' ? '' : '<span class="place-fact">' + esc(sourceText(place.source)) + '</span>') +
        (place.gpsAssisted ? '<span class="place-fact">' + esc(t('badgeGpsAssisted')) + '</span>' : '') +
      '</p>';
    // v18.1: a sample card's note already reads "Sample photo — …" — never print the label twice.

    var meta = '';
    if (spot) {
      // null in the seed DB means "not listed in the source book" — show only what is known.
      var metaParts = [];
      if (isNumber(spot.admission_krw)) {
        metaParts.push('<span class="meta-item meta-admission">' + icon('ticket', 'ico-xs') + (spot.admission_krw > 0 ? E.formatWon(spot.admission_krw) : esc(t('metaFree'))) + '</span>');
      }
      if (isNumber(spot.avg_food_krw) && spot.avg_food_krw > 0) {
        metaParts.push('<span class="meta-item meta-meal">' + icon('utensils', 'ico-xs') + esc(t('metaMeal', { v: E.formatWon(spot.avg_food_krw) })) + '</span>');
      }
      if (isNumber(spot.duration_min)) {
        metaParts.push('<span class="meta-item meta-duration">' + icon('clock', 'ico-xs') + esc(t('metaDuration', { n: spot.duration_min })) + '</span>');
      } else {
        metaParts.push('<span class="meta-item meta-duration">' + icon('clock', 'ico-xs') + esc(t('metaDurationEst')) + '</span>');
      }
      meta = '<p class="place-meta">' + metaParts.join('') + '</p>';
    }

    var note = place.note ? '<p class="place-note">' + esc(localizeNote(place.note)) + '</p>' : '';
    var hasAlt = (place.suggestionId && state.byId.has(place.suggestionId)) || (place.alternatives || []).some(function (id) { return id !== place.spotId && state.byId.has(id); });
    var notInDb = !spot ? '<p class="place-tip">' + (hasAlt ? t('confirmSuggestion') : t('notInDb')) + '</p>' : '';
    // v21 honesty guard: only a high-confidence match may show a TourAPI block. Older Workers
    // (v7 and earlier) could attach TourAPI to a low-confidence guess (R10: Daecheon → Haeundae).
    var tour = place.confidence === 'high' && place.tourInfo ? place.tourInfo : null;
    var tourHtml = '';
    if (tour) {
      var tourHead = '<p class="tour-info-head">' + esc(t('tourHead')) + '</p>';
      var tourMetaBits = [];
      if (tour.title) tourMetaBits.push('<strong>' + esc(tour.title) + '</strong>');
      if (tour.address) tourMetaBits.push(icon('map-pin', 'ico-xs') + ' ' + esc(tour.address));
      if (tour.lat != null && tour.lng != null && isNumber(Number(tour.lat)) && isNumber(Number(tour.lng))) {
        tourMetaBits.push(icon('navigation', 'ico-xs') + ' ' + Number(tour.lat).toFixed(4) + ', ' + Number(tour.lng).toFixed(4));
      }
      tourHtml = '<div class="tour-info">' + tourHead +
        (tourMetaBits.length ? '<p class="tour-info-meta">' + tourMetaBits.join(' · ') + '</p>' : '') +
        (tour.overview ? '<p class="tour-info-overview">' + esc(shortOverview(tour.overview, 280)) + '</p>' : '') +
        '</div>';
    }
    var tipString = tipText(spot);
    var tip = spot && tipString ? '<p class="place-tip"><strong>' + esc(t('tipLabel')) + '</strong> ' + esc(tipString) + '</p>' : '';

    // v17 affiliate slot: conditional 🎟 Tickets action for paid/landmark spots (hidden unless enabled:true)
    var tickets = '';
    if (spot && placeHasTickets(spot) && affUrl('klook_tickets_search')) {
      var ticketLabel = t('affPlaceTickets');
      tickets = affAnchor('klook_tickets_search', 'btn btn-small btn-outline aff-link aff-ticket-link', ticketLabel, { q: spot.name_en || '' }, t('affOpensNewTab', { label: ticketLabel }));
    }

    var altIds = (place.alternatives || []).filter(function (id) { return id !== place.spotId && state.byId.has(id); });
    if (!spot && place.suggestionId && state.byId.has(place.suggestionId) && altIds.indexOf(place.suggestionId) === -1) {
      altIds.unshift(place.suggestionId);
    }
    var altHtml = '';
    if (altIds.length) {
      altHtml =
        '<div class="alt-row"><span>' + esc(spot ? t('notThisOne') : t('didYouMean')) + '</span>' +
        altIds.map(function (id) {
          var s = state.byId.get(id);
          return '<button type="button" class="chip alt-chip" data-key="' + esc(place.key) + '" data-spot="' + esc(id) + '">' + esc(spotShortName(s)) + '</button>';
        }).join('') +
        '</div>';
    }
    // v21: a low/medium-confidence guess puts its candidate chips right under the facts (not
    // buried under the actions) so one tap fixes a wrong guess (e.g. Daecheon Beach for a beach).
    var prominentAlt = altHtml && conf.cls !== 'high'
      ? altHtml.replace('class="alt-row"', 'class="alt-row alt-row-prominent"')
      : '';
    var bottomAlt = prominentAlt ? '' : altHtml;

    var guide = spot && spot.blog_url
      ? '<a class="btn btn-small btn-outline" href="' + esc(withGuideUtm(spot.blog_url)) + '" target="_blank" rel="noopener noreferrer">' + icon('book-open', 'ico-sm') + '<span>' + esc(t('readGuide')) + '</span></a>'
      : '';

    var mapLink = '<a class="place-map-link" href="' + esc(mapSearchUrl(spot || place)) + '" target="_blank" rel="noopener noreferrer">' + icon('map', 'ico-sm') + '<span>' + esc(t('stopMapLink')) + '</span></a>';

    var primaryName = displayName(place.name_en, place.name_ko);
    var secondName = secondaryName(place.name_en, place.name_ko);
    var filterPlaceholder = t('filterPlaces', { n: isKo() ? E.formatNumber(state.spots.length) : state.spots.length });
    var swapOpen = state.openSwapKey === place.key;

    var article = document.createElement('article');
    article.className = 'place-card conf-' + conf.cls;
    article.setAttribute('data-key', place.key);
    article.innerHTML =
      '<div class="place-head">' +
        '<div class="place-thumb">' + thumb + '</div>' +
        '<div class="place-heading">' +
          '<div class="place-badges">' + badges + '</div>' +
          '<h4 class="place-name">' + esc(primaryName) + (secondName ? '<span class="ko">' + esc(secondName) + '</span>' : '') + '</h4>' +
        '</div>' +
      '</div>' +
      '<div class="place-body">' +
        facts +
        prominentAlt +
        note + meta + notInDb + tourHtml + tip +
        '<div class="place-actions">' +
          '<button type="button" class="btn btn-small btn-outline change-place-btn" data-key="' + esc(place.key) + '" aria-expanded="' + (swapOpen ? 'true' : 'false') + '">' + esc(t('changePlace')) + '</button>' +
          mapLink +
          guide +
          tickets +
          '<button type="button" class="link-btn not-this-btn" data-key="' + esc(place.key) + '" data-note="' + esc(t('notThisBtn') + ': ' + displayName(place.name_en, place.name_ko)) + '">' + esc(t('notThisBtn')) + '</button>' +
        '</div>' +
        (placeGuide ? '<p class="place-guide editorial-line">' + guideAnchorHtml(placeGuide) + '</p>' : '') +
        '<div class="swap-panel' + (swapOpen ? '' : ' hidden') + '" data-key="' + esc(place.key) + '">' +
          '<div class="swap-wrap">' +
            '<label for="swap-' + esc(place.key) + '">' + esc(t('changePlace')) + '</label>' +
            '<input id="filter-' + esc(place.key) + '" class="place-filter text-input" type="search" data-key="' + esc(place.key) + '" placeholder="' + esc(filterPlaceholder) + '" aria-label="' + esc(t('filterPlacesAria')) + '" autocomplete="off">' +
            '<select id="swap-' + esc(place.key) + '" class="select swap-select" data-key="' + esc(place.key) + '">' +
              optionListHtml(place.spotId || '', place.spotId ? '' : t('choosePlace')) +
            '</select>' +
          '</div>' +
        '</div>' +
        bottomAlt +
      '</div>';
    return article;
  }

  function renderPlaceCards() {
    var wrap = $('#place-cards');
    wrap.innerHTML = '';
    var used = {};
    if (!state.places.length) {
      wrap.innerHTML = '<div class="empty-state">' + esc(t('noPlacesYet')) + '</div>';
    } else {
      state.places.forEach(function (place, i) {
        wrap.appendChild(buildPlaceCard(place, i, guideForPlace(place, used)));
      });
    }
    var n = state.places.length;
    $('#places-count').textContent = t(n === 1 ? 'placesCountOne' : 'placesCountMany', { n: n });
  }

  function renderAddPlace() {
    var sel = $('#add-place');
    if (!sel) return;
    var used = {};
    selectedSpots().forEach(function (s) { used[s.id] = true; });
    var searchEl = $('#add-place-search');
    sel.innerHTML = optionListHtml('', t('addPlacePlaceholder'), searchEl ? searchEl.value : '', used);
    sel.disabled = state.places.length >= maxPlaces();
  }

  function applyCardFilter(input) {
    var key = input.getAttribute('data-key');
    var card = input.closest ? input.closest('.place-card') : null;
    if (!card) return;
    var sel = card.querySelector('select.swap-select');
    if (!sel) return;
    var place = null;
    for (var i = 0; i < state.places.length; i++) {
      if (state.places[i].key === key) { place = state.places[i]; break; }
    }
    var current = place ? (place.spotId || '') : sel.value;
    sel.innerHTML = optionListHtml(current, current ? '' : t('choosePlace'), input.value);
    if (current) sel.value = current;
  }

  function originLabelFor(leg) {
    var def = E.ORIGINS[leg.origin_id];
    if (leg.origin_id === 'my_location') return isKo() ? '내 위치' : 'My location';
    if (def) return isKo() ? (def.name_ko || def.name_en) : def.name_en;
    return leg.from_name || '';
  }

  function originAnchorPoint(leg) {
    if (!leg) return null;
    if (leg.origin_id === 'my_location') return state.originCoords;
    var def = E.ORIGINS[leg.origin_id];
    if (!def) return null;
    if (def.type === 'overseas') return { lat: E.ORIGINS.icn.lat, lng: E.ORIGINS.icn.lng };
    if (isNumber(def.lat) && isNumber(def.lng)) return { lat: def.lat, lng: def.lng };
    return null;
  }

  function naverSearchUrl(item) {
    var q = [item && (item.name_ko || item.name_en), item && item.name_en, item && (item.city || '')].filter(Boolean).join(' ');
    return 'https://map.naver.com/p/search/' + encodeURIComponent(q || 'Korea');
  }

  function appendOriginRow(tl, leg, startTime) {
    var li = document.createElement('li');
    li.className = 'tl-origin';
    var anchor = originAnchorPoint(leg);
    var oLabel = originLabelFor(leg);
    var mapLink = anchor
      ? '<a class="tl-map-link" href="' + esc(mapSearchUrl({ lat: anchor.lat, lng: anchor.lng, name_en: oLabel })) + '" target="_blank" rel="noopener noreferrer">' + icon('map', 'ico-xs') + '<span>Google</span></a>' +
        '<a class="tl-naver-link" href="' + esc(naverSearchUrl({ name_en: oLabel })) + '" target="_blank" rel="noopener noreferrer">' + icon('navigation', 'ico-xs') + '<span>Naver</span></a>'
      : '';
    li.innerHTML =
      '<div class="tl-time">' + esc(startTime || '') + '</div>' +
      '<div class="tl-dot" aria-hidden="true"></div>' +
      '<div class="tl-card">' +
        '<div class="tl-head"><strong class="tl-origin-name">' + icon('map-pin', 'ico-sm') + esc(oLabel) + '</strong></div>' +
        '<p class="tl-pills"><span class="tl-pill tl-origin-pill">' + esc(t('originPin')) + '</span>' + mapLink + '</p>' +
      '</div>';
    tl.appendChild(li);
  }

  function legHtml(leg) {
    var li = document.createElement('li');
    li.className = 'tl-leg' + (leg.origin ? ' tl-leg-origin' : '');
    var iconName = leg.mode === 'walk' ? 'walk' : leg.mode === 'ktx' ? 'train' : leg.mode === 'bus' ? 'bus' : leg.mode === 'unknown' ? 'info' : leg.mode === 'arex' ? 'train' : leg.mode === 'flight' ? 'plane' : leg.mode === 'taxi' ? 'taxi' : 'train';
    var fare = leg.mode === 'unknown' ? '' : leg.fare_krw > 0 ? E.formatWon(leg.fare_krw) : esc(t('metaFree'));
    var taxi = leg.taxi_krw
      ? '<span class="taxi-alt-line">' + t('taxiInstead', { fare: E.formatWon(leg.taxi_krw), min: leg.taxi_minutes }) + '</span>'
      : '';
    var wait = leg.wait_min ? '<span>' + esc(t('waitOpens', { min: leg.wait_min })) + '</span>' : '';
    var distance = '';
    // Walk legs already say "0.6 km on foot" — don't print the same distance again on the next line.
    if (isNumber(leg.distance_km) && leg.mode !== 'walk') {
      distance = '<span class="taxi-alt-line">' + esc(t('kmApart', { km: leg.distance_km })) + (wait ? ' · ' + wait : '') + '</span>';
    } else if (wait) {
      distance = '<span class="taxi-alt-line">' + wait + '</span>';
    }
    var timeLabel = leg.minutes > 0 ? esc(durationText(leg.minutes)) : '—';
    var legGuide = guideForLeg(leg);
    li.innerHTML =
      '<div class="tl-time">' + timeLabel + '</div>' +
      '<div class="tl-dot" aria-hidden="true"></div>' +
      '<div class="tl-card">' +
        '<div class="tl-head"><strong class="tl-leg-label">' + icon(iconName, 'ico-sm') + ' ' + esc(localizeLegLabel(leg)) + '</strong><span class="cost tl-fare">' + fare + '</span></div>' +
        '<p class="tl-meta">' +
          '<span>' + esc(localizeLegDetail(leg)) + '</span>' +
          distance +
          taxi +
        '</p>' +
        (legGuide ? '<p class="tl-guide editorial-line">' + guideAnchorHtml(legGuide) + '</p>' : '') +
      '</div>';
    return li;
  }

  function stopHtml(stop) {
    var li = document.createElement('li');
    li.className = 'tl-stop';
    var admission = isNumber(stop.admission_krw)
      ? (stop.admission_krw > 0 ? E.formatWon(stop.admission_krw) : esc(t('freeEntry')))
      : esc(t('admissionNotListed'));
    var primaryName = displayName(stop.name_en, stop.name_ko);
    var secondName = secondaryName(stop.name_en, stop.name_ko);
    var warning = localizeWarning(stop.warning);
    var pinNum = (stop.order < 10 ? '0' : '') + stop.order;
    var mapHref = mapSearchUrl({ lat: stop.lat, lng: stop.lng, name_en: stop.name_en, name_ko: stop.name_ko, city: stop.city });
    var stopMap = '<a class="tl-map-link" href="' + esc(mapHref) + '" target="_blank" rel="noopener noreferrer">' + icon('map', 'ico-xs') + '<span>Google</span></a>' +
      '<a class="tl-naver-link" href="' + esc(naverSearchUrl({ name_en: stop.name_en, name_ko: stop.name_ko, city: stop.city })) + '" target="_blank" rel="noopener noreferrer">' + icon('navigation', 'ico-xs') + '<span>Naver</span></a>';
    var photo = spotImg(stop.spot_id);
    li.innerHTML =
      '<div class="tl-time">' + esc(stop.arrive) + '<small>' + esc(t('toTime', { time: stop.leave })) + '</small></div>' +
      '<div class="tl-dot" aria-hidden="true"></div>' +
      '<div class="tl-card' + (photo ? ' has-photo' : '') + '">' +
        '<div class="tl-card-top">' +
          (photo ? '<div class="tl-photo"><img alt="" src="' + esc(photo) + '" loading="lazy"></div>' : '') +
          '<div class="tl-heading">' +
            '<div class="tl-title-row">' +
              '<span class="tl-pin">' + pinNum + '</span>' +
              '<strong class="tl-title">' + esc(primaryName) + '</strong>' +
            '</div>' +
            (secondName ? '<span class="tl-sub">' + esc(secondName) + '</span>' : '') +
          '</div>' +
        '</div>' +
        '<p class="tl-pills">' +
          '<span class="tl-pill tl-cost-line">' + icon('ticket', 'ico-xs') + '<strong class="tl-admission">' + admission + '</strong></span>' +
          '<span class="tl-pill tl-duration">' + icon('clock', 'ico-xs') + esc(durationText(stop.duration_min)) + '</span>' +
          (stop.open_hours ? '<span class="tl-pill tl-hours">' + icon('clock', 'ico-xs') + esc(stop.open_hours) + '</span>' : '') +
          (stop.nearest_station ? '<span class="tl-pill tl-station">' + icon('train', 'ico-xs') + esc(stop.nearest_station) + '</span>' : '') +
          (stop.best_time_en ? '<span class="tl-pill tl-best">' + icon('star', 'ico-xs') + esc(t('bestTime', { v: stop.best_time_en })) + '</span>' : '') +
        '</p>' +
        '<div class="tl-actions">' +
          stopMap +
          '<button type="button" class="link-btn not-this-btn" data-stop="' + esc(stop.spot_id || '') + '" data-note="' + esc(t('notThisBtn') + (stop.name_en ? ': ' + stop.name_en : '')) + '">' + esc(t('notThisBtn')) + '</button>' +
        '</div>' +
        (warning ? '<p class="tl-warning">' + icon('alert', 'ico-sm') + '<span>' + esc(warning) + '</span></p>' : '') +
      '</div>';
    return li;
  }

  function dayDateLabel(dateStr) {
    return formatDate(dateStr, 'short');
  }

  function closingWarningText(w) {
    var name = displayName(w.name_en, w.name_ko || '');
    if (w.closed_on_arrival) {
      return t('alertClosingArrival', { name: name, arrive: w.arrive, close: w.close_time || '' });
    }
    return t('alertClosingOvertime', {
      name: name,
      arrive: w.arrive,
      leave: w.leave,
      min: w.overtime_min,
      close: w.close_time || ''
    });
  }

  function darkWarningText(w) {
    var name = displayName(w.name_en, w.name_ko || '');
    return t(w.kind === 'ends_after_sunset' ? 'alertDarkLineEnds' : 'alertDarkLine', {
      name: name,
      arrive: w.arrive,
      leave: w.leave,
      sunset: w.sunset || ''
    });
  }

  /** Top-of-route alerts: closing-time overruns and the too-many-cities-in-one-day advisory. */
  function renderRouteAlerts() {
    var box = $('#route-alerts');
    if (!box) return;
    var trip = state.trip;
    var plan = trip && trip.plan;
    if (!plan || !plan.stops || !plan.stops.length) {
      box.className = 'route-alerts hidden';
      box.innerHTML = '';
      return;
    }
    var blocks = [];
    var closing = [];
    if (plan.mode === 'multi_day') {
      (plan.days || []).forEach(function (day) {
        (day.closing_warnings || []).forEach(function (w) {
          closing.push(t('alertClosingDay', { day: day.day }) + closingWarningText(w));
        });
      });
    } else {
      (plan.closing_warnings || []).forEach(function (w) { closing.push(closingWarningText(w)); });
    }
    if (closing.length) {
      blocks.push(
        '<div class="route-alert route-alert-closing"><strong>' + esc(t('alertClosingHead')) + '</strong><ul>' +
          closing.map(function (line) { return '<li>' + esc(line) + '</li>'; }).join('') +
        '</ul></div>'
      );
    }
    var dark = [];
    if (plan.mode === 'multi_day') {
      (plan.days || []).forEach(function (day) {
        (day.dark_warnings || []).forEach(function (w) {
          dark.push(t('alertDarkDay', { day: day.day }) + darkWarningText(w));
        });
      });
    } else {
      (plan.dark_warnings || []).forEach(function (w) { dark.push(darkWarningText(w)); });
    }
    if (dark.length) {
      blocks.push(
        '<div class="route-alert route-alert-dark"><strong>' + esc(t('alertDarkHead')) + '</strong><ul>' +
          dark.map(function (line) { return '<li>' + esc(line) + '</li>'; }).join('') +
        '</ul></div>'
      );
    }
    if (plan.mode !== 'multi_day' && plan.multi_city) {
      var cities = cityLabels(plan.cities || []);
      var body = t(isOpenBetaFree() ? 'alertMultiCityBodyOpenBeta' : 'alertMultiCityBody', {
        n: cities.length,
        cities: cities.join(' → '),
        time: durationLong(plan.transit_minutes || 0)
      });
      blocks.push(
        '<div class="route-alert route-alert-multicity"><strong>' + esc(t('alertMultiCityHead')) + '</strong>' +
          '<p>' + esc(body) + '</p></div>'
      );
    }
    if (!blocks.length) {
      box.className = 'route-alerts hidden';
      box.innerHTML = '';
      return;
    }
    box.className = 'route-alerts';
    box.innerHTML = blocks.join('');
  }

  function daySummaryText(day) {
    if (day.empty) return t('dayFreeSummary');
    var cities = cityLabels(day.cities);
    var time = (day.start_time || '') + '–' + (day.end_time || '');
    return t(cities.length ? 'daySummary' : 'daySummaryNoCity', {
      stops: stopsText(day.stops.length),
      cities: cities.join(' → '),
      time: time
    });
  }

  function renderMultiDayTimeline(tl, plan) {
    $('#route-summary').textContent = isKo()
      ? plan.day_count + '일 일정 · ' + stopsText(plan.total_stops) + ' · 일정 있는 날 ' + plan.active_days + '일'
      : plan.day_count + '-day itinerary · ' + stopsText(plan.total_stops) + ' · ' + plan.active_days + (plan.active_days === 1 ? ' active day' : ' active days');
    var firstDate = plan.days.length && plan.days[0].date ? plan.days[0].date : null;
    var lastDate = plan.days.length && plan.days[plan.days.length - 1].date ? plan.days[plan.days.length - 1].date : null;
    $('#route-date-note').textContent = firstDate
      ? (lastDate && lastDate !== firstDate
        ? t('dateNoteRange', { range: dayDateLabel(firstDate) + ' – ' + dayDateLabel(lastDate) })
        : t('dateNoteSingle', { date: dayDateLabel(firstDate) }))
      : '';

    plan.days.forEach(function (day) {
      var head = document.createElement('li');
      head.className = 'tl-day-head' + (day.empty ? ' empty' : '');
      var dayLabel = t('dayLabel', { n: day.day }) + (day.date ? ' · ' + dayDateLabel(day.date) : '');
      var cityText = day.cities && day.cities.length ? cityLabels(day.cities).join(' → ') : t('freeDay');
      var costLine = day.empty ? '' : krwRange(day.budget.total.krw_low, day.budget.total.krw_high) + ' · ≈ ' + usdRange(day.budget.total.usd_low, day.budget.total.usd_high);
      var summaryText = isKo() ? daySummaryText(day) : day.summary;
      head.innerHTML =
        '<div class="tl-day-badge">' + esc(dayLabel) + '</div>' +
        '<div class="tl-day-info"><strong>' + esc(cityText) + '</strong><span>' + esc(summaryText) + '</span></div>' +
        (costLine ? '<div class="tl-day-cost">' + esc(costLine) + '</div>' : '');
      tl.appendChild(head);
      if (day.empty) return;
      if (day.multi_city && (day.transit_minutes || 0) >= 180) {
        var dayNote = document.createElement('li');
        dayNote.className = 'tl-day-alert';
        dayNote.innerHTML = icon('alert', 'ico-sm') + ' ' + esc(t('alertMultiCityDay', {
          day: day.day,
          n: day.cities.length,
          cities: cityLabels(day.cities).join(' → '),
          time: durationLong(day.transit_minutes)
        }));
        tl.appendChild(dayNote);
      }
      day.stops.forEach(function (stop) {
        if (stop.leg && stop.leg.origin) {
          appendOriginRow(tl, stop.leg, day.start_time);
          tl.appendChild(legHtml(stop.leg));
        } else if (stop.leg) {
          tl.appendChild(legHtml(stop.leg));
        }
        tl.appendChild(stopHtml(stop));
      });
      if (day.skipped_spot_ids && day.skipped_spot_ids.length) {
        var note = document.createElement('li');
        note.className = 'empty-state';
        note.textContent = t('dayFits', { day: day.day, n: day.stops.length, total: day.stops.length + day.skipped_spot_ids.length });
        tl.appendChild(note);
      }
    });
  }

  function renderTimeline() {
    var tl = $('#timeline');
    tl.innerHTML = '';
    guideRenderUsed = {};
    renderRouteAlerts();
    var trip = state.trip;
    if (!trip || !trip.plan.stops.length) {
      tl.innerHTML = '<li class="empty-state">' + esc(t('choosePlaceForRoute')) + '</li>';
      $('#route-summary').textContent = '';
      $('#route-date-note').textContent = '';
      return;
    }
    var plan = trip.plan;
    if (plan.mode === 'multi_day') {
      renderMultiDayTimeline(tl, plan);
      return;
    }
    $('#route-summary').textContent = t('routeSummarySingle', {
      mode: (plan.effective_mode || plan.mode) === 'half_day' ? t('halfDay') : t('fullDay'),
      start: plan.display_start_time || plan.start_time,
      end: (plan.end_time || '') + (plan.end_next_day ? ' (+1 day)' : ''),
      stops: stopsText(plan.stops.length)
    });
    $('#route-date-note').textContent = t('dateNoteSingle', { date: formatDate(planDate(), 'long') });

    if (plan.origin_leg) {
      appendOriginRow(tl, plan.origin_leg, plan.start_time);
      tl.appendChild(legHtml(plan.origin_leg));
    }
    plan.stops.forEach(function (stop) {
      if (stop.leg && !stop.leg.origin) tl.appendChild(legHtml(stop.leg));
      tl.appendChild(stopHtml(stop));
    });
    // Same-day return flight (Day 3 QA: 1-day Jeju plans must show how to get back).
    if (plan.return_leg) tl.appendChild(legHtml(plan.return_leg));

    if (plan.skipped_spot_ids && plan.skipped_spot_ids.length) {
      var li = document.createElement('li');
      li.className = 'empty-state';
      li.textContent = t('halfDayFits', { n: plan.stops.length, total: plan.stops.length + plan.skipped_spot_ids.length });
      tl.appendChild(li);
    }
  }

  function renderBudgetHero(b, plan, dayCount) {
    var hero = $('#budget-hero');
    if (!hero) return;
    if (!b || !b.rows.length) {
      hero.innerHTML = '';
      return;
    }
    var perDayLow = Math.round(b.total.krw_low / dayCount);
    var perDayHigh = Math.round(b.total.krw_high / dayCount);
    var diffText;
    var diffCls = 'same';
    if (state.style === 'standard' || !state.standardTotal) {
      diffText = t('budgetHeroSame');
    } else {
      var mid = (b.total.krw_low + b.total.krw_high) / 2;
      var stdMid = (state.standardTotal.krw_low + state.standardTotal.krw_high) / 2;
      var d = Math.round(stdMid - mid);
      if (d > 0) { diffText = t('budgetHeroSaving', { v: E.formatWon(Math.abs(d)) }); diffCls = 'save'; }
      else if (d < 0) { diffText = t('budgetHeroMore', { v: E.formatWon(Math.abs(d)) }); diffCls = 'more'; }
      else diffText = t('budgetHeroSame');
    }
    var groupHtml = '';
    if (b.people > 1 && b.group_total) {
      groupHtml = '<p class="budget-hero-group">' + esc(t('budgetHeroGroup', {
        n: b.people,
        v: krwRange(b.group_total.krw_low, b.group_total.krw_high) + ' (≈ ' + usdRange(b.group_total.usd_low, b.group_total.usd_high) + ')'
      })) + '</p>';
    }
    hero.innerHTML =
      '<p class="budget-hero-label">' + esc(t('budgetHeroPerPerson')) + '</p>' +
      '<p class="budget-hero-total">' + krwRange(b.total.krw_low, b.total.krw_high) +
        '<span class="budget-hero-usd">≈ ' + usdRange(b.total.usd_low, b.total.usd_high) + '</span></p>' +
      '<p class="budget-hero-sub">' + esc(t('budgetHeroPerDay', { v: krwRange(perDayLow, perDayHigh) })) +
        ' <span class="budget-hero-diff ' + diffCls + '">' + esc(diffText) + '</span></p>' +
      groupHtml;
  }

  function renderBudgetControls() {
    $$('#budget-controls .style-btn').forEach(function (btn) {
      var on = btn.getAttribute('data-style') === state.style;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $$('#budget-controls .people-btn').forEach(function (btn) {
      var v = parseInt(btn.getAttribute('data-people'), 10);
      var on = v === 4 ? state.people >= 4 : state.people === v;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var lod = $('#lodging-select');
    var eff = effectiveLodging();
    if (lod && lod.value !== eff) lod.value = eff;
    var lnote = $('#lodging-note');
    if (lnote) {
      var bits = [];
      if (eff !== 'none') bits.push(t('lodgingNights', { n: state.mode === 'multi_day' ? Math.max(1, state.days - 1) : 1 }));
      if (state.lodging === 'auto' && state.mode === 'multi_day') bits.push(t('lodgingAutoNote'));
      lnote.textContent = bits.join(' · ');
    }
    var wrap = $('#experience-list');
    if (wrap) {
      var seen = {};
      var html = [];
      state.places.forEach(function (p) {
        if (!p.spotId || seen[p.spotId]) return;
        seen[p.spotId] = true;
        var spot = state.byId.get(p.spotId);
        if (!spot) return;
        var exps = E.experiencesForSpot(spot);
        if (!exps.length) return;
        var picked = state.experiences[p.key] || [];
        html.push('<div class="exp-group"><p class="exp-spot">' + esc(displayName(spot.name_en, spot.name_ko)) + '</p>');
        exps.forEach(function (ex) {
          var checked = picked.indexOf(ex.id) !== -1;
          html.push('<label class="exp-item"><input type="checkbox" data-key="' + esc(p.key) + '" data-exp="' + esc(ex.id) + '"' + (checked ? ' checked' : '') + '>' +
            '<span class="exp-name">' + esc(isKo() ? (ex.label_ko || ex.label_en) : ex.label_en) + '</span>' +
            '<span class="exp-price">' + esc(t('expAddOn', { v: E.formatWon(ex.krw) })) + '</span></label>');
        });
        html.push('</div>');
      });
      wrap.innerHTML = html.length ? html.join('') : '<p class="exp-empty">' + esc(t('expEmpty')) + '</p>';
    }
    var sum = $('#exp-details summary');
    if (sum) {
      var chosen = selectedExperiencesList();
      var total = chosen.reduce(function (a, e) { return a + (e.krw || 0); }, 0);
      sum.textContent = t('expSummary') + (total ? ' · ' + E.formatWon(total) : '');
    }
    var pvn = $('#pass-value-note');
    if (pvn) pvn.classList.toggle('hidden', isOpenBetaFree() || !!state.activePass);
  }

  function renderBudget() {
    var body = $('#budget-body');
    body.innerHTML = '';
    var trip = state.trip;
    if (!trip || !trip.budget.rows.length) {
      body.innerHTML = '<tr><td colspan="3" class="empty-state">' + esc(t('budgetEmpty')) + '</td></tr>';
      $('#taxi-alt').textContent = '';
      $('#budget-note').textContent = '';
      renderBudgetHero(null, null, 1);
      renderEditorialBudget();
      return;
    }
    var b = trip.budget;
    var plan = trip.plan;
    var dayCount = plan && plan.mode === 'multi_day' ? Math.max(1, plan.day_count) : 1;
    renderBudgetHero(b, plan, dayCount);
    if (plan && plan.mode === 'multi_day') {
      plan.days.forEach(function (day) {
        if (day.empty) return;
        var trd = document.createElement('tr');
        trd.className = 'budget-day-row';
        trd.innerHTML =
          '<th scope="row">' + esc(t('dayLabel', { n: day.day }) + (day.cities.length ? ' · ' + cityLabels(day.cities).join(' → ') : '')) +
            '<small>' + esc(stopsText(day.stops.length) + ' · ' + day.start_time + '–' + day.end_time) + '</small></th>' +
          '<td class="num">' + krwRange(day.budget.total.krw_low, day.budget.total.krw_high) + '</td>' +
          '<td class="num">' + usdRange(day.budget.total.usd_low, day.budget.total.usd_high) + '</td>';
        body.appendChild(trd);
      });
      var sep = document.createElement('tr');
      sep.className = 'budget-combined-row';
      sep.innerHTML = '<th colspan="3">' + esc(t('allDaysCombined', { n: plan.day_count })) + '</th>';
      body.appendChild(sep);
    }
    b.rows.forEach(function (row) {
      var lr = localizeBudgetRow(row, trip);
      var tr = document.createElement('tr');
      tr.setAttribute('data-budget-key', row.key);
      tr.innerHTML =
        '<th scope="row">' + esc(lr.label) + '<small>' + esc(lr.basis) + '</small>' + budgetRowAffHtml(row.key, plan) + '</th>' +
        '<td class="num">' + krwRange(row.krw_low, row.krw_high) + '</td>' +
        '<td class="num">' + usdRange(row.usd_low, row.usd_high) + '</td>';
      body.appendChild(tr);
    });
    var totalTr = document.createElement('tr');
    totalTr.className = 'total';
    var subText = (plan && plan.mode === 'multi_day')
      ? t('totalSubMulti', { days: plan.day_count, n: b.rows.length })
      : t('totalSubRange', { n: b.rows.length });
    totalTr.innerHTML =
      '<th scope="row">' + esc(t('totalPerPerson')) + '<small>' + esc(subText) + '</small></th>' +
      '<td class="num">' + krwRange(b.total.krw_low, b.total.krw_high) + '</td>' +
      '<td class="num usd">' + usdRange(b.total.usd_low, b.total.usd_high) + '</td>';
    body.appendChild(totalTr);

    $('#taxi-alt').textContent = b.taxi_alternative_krw
      ? (b.taxi_excludes_intercity
        ? t(b.flight_leg_count ? 'taxiAltNoteCityFlight' : 'taxiAltNoteCity', { v: E.formatWon(b.taxi_alternative_krw), n: (b.ktx_leg_count || 0) + (b.flight_leg_count || 0) || 1 })
        : t('taxiAltNote', { v: E.formatWon(b.taxi_alternative_krw) }))
      : '';
    $('#budget-note').textContent = t('budgetNote', { fx: E.formatNumber(b.fx_rate) });
    renderEditorialBudget();
  }

  /* ------------------------------------------------------------------ */
  /* v17 affiliate slots — OFF unless affiliate-offers.json enabled:true  */
  /* ------------------------------------------------------------------ */

  function normalizeAff(raw) {
    var out = { enabled: false, disclosure: '', links: {} };
    if (!raw || typeof raw !== 'object') return out;
    out.enabled = raw.enabled === true;
    if (typeof raw.disclosure === 'string' && raw.disclosure.trim()) out.disclosure = raw.disclosure.trim();
    if (raw.links && typeof raw.links === 'object') {
      Object.keys(raw.links).forEach(function (key) {
        var val = raw.links[key];
        if (typeof val === 'string' && val.trim()) out.links[key] = val.trim();
      });
    }
    return out;
  }

  /** Fetch affiliate-offers.json once on boot; any failure leaves affiliates OFF (never breaks the app). */
  function loadAffiliateOffers() {
    state.aff = normalizeAff(null);
    return fetchWithTimeout(AFF_OFFERS_URL, { cache: 'no-cache' }, 8000)
      .then(function (res) {
        if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : '?'));
        return res.json();
      })
      .then(function (data) {
        state.aff = normalizeAff(data);
      })
      .catch(function () {
        state.aff = normalizeAff(null);
      });
  }

  /** Deep-link URL for `id` while affiliates are enabled; '' when disabled, empty or not https. */
  function affUrl(id, vars) {
    var aff = state.aff;
    if (!aff || aff.enabled !== true) return '';
    var raw = aff.links && aff.links[id];
    if (typeof raw !== 'string' || !/^https:\/\//i.test(raw)) return '';
    if (vars) {
      raw = raw.replace(/\{(\w+)\}/g, function (m, k) {
        return vars[k] != null && vars[k] !== '' ? encodeURIComponent(String(vars[k])) : '';
      });
    }
    return raw;
  }

  /** Anchor HTML for an affiliate link — always target=_blank + rel="sponsored noopener noreferrer". */
  function affAnchor(id, cls, label, vars, ariaLabel) {
    var url = affUrl(id, vars);
    if (!url) return '';
    return '<a class="' + esc(cls) + '" href="' + esc(url) + '" target="_blank" rel="sponsored noopener noreferrer" data-aff="' + esc(id) + '"' +
      (ariaLabel ? ' aria-label="' + esc(ariaLabel) + '"' : '') + '>' + esc(label) + '</a>';
  }

  /** Paid entries and bookable landmark categories get a 🎟 Tickets action; explicitly free spots do not. */
  function placeHasTickets(spot) {
    if (!spot) return false;
    if (isNumber(spot.admission_krw)) return spot.admission_krw > 0;
    return !!AFF_TICKET_CATEGORIES[spot.category];
  }

  function planPrimaryCity(plan) {
    if (!plan) return '';
    if (plan.mode === 'multi_day' && plan.days && plan.days.length) {
      for (var i = 0; i < plan.days.length; i++) {
        if (plan.days[i].cities && plan.days[i].cities.length) return plan.days[i].cities[0];
      }
    }
    if (plan.stops && plan.stops.length) return plan.stops[0].city || '';
    return '';
  }

  function planLegs(plan) {
    if (!plan) return [];
    var legs = (plan.legs || []).slice();
    if (plan.mode === 'multi_day' && plan.days) {
      plan.days.forEach(function (d) { if (d && d.legs) legs = legs.concat(d.legs); });
    }
    return legs;
  }

  function planHasKtx(plan) {
    return planLegs(plan).some(function (l) { return l && l.mode === 'ktx'; });
  }

  function affHotelLink(city) {
    var c = city || 'Seoul';
    if (c === 'Busan' && affUrl('agoda_busan')) return { id: 'agoda_busan', vars: null };
    if (c === 'Seoul' && affUrl('agy_seoul')) return { id: 'agy_seoul', vars: null };
    if (affUrl('tripcom_hotels')) return { id: 'tripcom_hotels', vars: { city: c } };
    if (affUrl('agy_seoul')) return { id: 'agy_seoul', vars: null };
    if (affUrl('agoda_busan')) return { id: 'agoda_busan', vars: null };
    return null;
  }

  /** Inline row hint under #budget-body rows (one link per row, hidden unless enabled:true). */
  function budgetRowAffHtml(key, plan) {
    if (!state.aff || state.aff.enabled !== true) return '';
    var id = '';
    var vars = null;
    var labelKey = '';
    if (key === 'lodging') {
      var hotel = affHotelLink(planPrimaryCity(plan) || 'Seoul');
      if (hotel) { id = hotel.id; vars = hotel.vars; labelKey = 'affRowHotels'; }
    } else if (key === 'flights') {
      if (affUrl('tripcom_flights')) { id = 'tripcom_flights'; labelKey = 'affRowFlights'; }
    } else if (key === 'origin') {
      // v18: only airport / overseas origins get the AREX airport-train link (a Seoul Station start is a local subway hop)
      var oLeg = plan && plan.origin_leg;
      var oId = (oLeg && oLeg.origin_id) || state.origin;
      if (AFF_AIRPORT_ORIGINS[oId] && affUrl('klook_arex')) { id = 'klook_arex'; labelKey = 'affRowOrigin'; }
    } else if (key === 'intercity') {
      if (affUrl('tripcom_ktx')) { id = 'tripcom_ktx'; labelKey = 'affRowIntercity'; }
      else if (affUrl('klook_korail_pass')) { id = 'klook_korail_pass'; labelKey = 'affRowIntercity'; }
    } else if (key === 'admission') {
      if (affUrl('klook_tickets_search')) {
        var spots = selectedSpots();
        var ticketSpot = spots.filter(placeHasTickets)[0];
        id = 'klook_tickets_search';
        vars = { q: ticketSpot ? ticketSpot.name_en : '' };
        labelKey = 'affRowAdmission';
      }
    }
    if (!id) return '';
    var label = t(labelKey);
    var html = affAnchor(id, 'aff-link row-aff-link', label, vars, t('affOpensNewTab', { label: label }));
    return html ? '<small class="row-aff-hint">' + html + '</small>' : '';
  }

  /** One chip in #origin-bar: ICN → pre-book AREX; flying in from abroad → Korea eSIM. */
  function affOriginChip() {
    if (!state.aff || state.aff.enabled !== true) return null;
    var o = state.origin;
    if (o === 'icn') {
      if (affUrl('klook_arex')) return { id: 'klook_arex', label: t('affOriginArex') };
      if (affUrl('airalo_korea')) return { id: 'airalo_korea', label: t('affOriginEsim') };
      if (affUrl('klook_esim')) return { id: 'klook_esim', label: t('affOriginEsim') };
    } else if (AFF_OVERSEAS_ORIGINS[o]) {
      if (affUrl('airalo_korea')) return { id: 'airalo_korea', label: t('affOriginEsim') };
      if (affUrl('klook_esim')) return { id: 'klook_esim', label: t('affOriginEsim') };
    }
    return null;
  }

  function renderOriginAffChip() {
    var chip = $('#origin-aff-link');
    if (!chip) return;
    var pick = affOriginChip();
    var url = pick ? affUrl(pick.id) : '';
    if (!url) {
      chip.classList.add('hidden');
      chip.removeAttribute('href');
      chip.removeAttribute('data-aff');
      chip.removeAttribute('aria-label');
      chip.textContent = '';
      return;
    }
    chip.setAttribute('href', url);
    chip.setAttribute('target', '_blank');
    chip.setAttribute('rel', 'sponsored noopener noreferrer');
    chip.setAttribute('data-aff', pick.id);
    chip.setAttribute('aria-label', t('affOpensNewTab', { label: pick.label }));
    chip.textContent = pick.label;
    chip.classList.remove('hidden');
  }

  /** Context buttons for the “Book what this plan needs” card — at most 3, in priority order. */
  function affCardButtons() {
    var trip = state.trip;
    var plan = trip && trip.plan;
    if (!plan || !plan.stops || !plan.stops.length) return [];
    var spots = selectedSpots();
    var planSpots = spots.length ? spots : (plan.stops || []);
    var city = planPrimaryCity(plan) || 'Seoul';
    var fromAirport = !!AFF_AIRPORT_ORIGINS[state.origin];
    var buttons = [];

    if (fromAirport && affUrl('klook_arex')) {
      buttons.push({ id: 'klook_arex', label: t('affArexBtn'), vars: null });
    }
    if (fromAirport) {
      if (affUrl('airalo_korea')) buttons.push({ id: 'airalo_korea', label: t('affEsimBtn'), vars: null });
      else if (affUrl('klook_esim')) buttons.push({ id: 'klook_esim', label: t('affEsimBtn'), vars: null });
    }
    if (effectiveLodging() !== 'none' || state.mode === 'multi_day') {
      var hotel = affHotelLink(city);
      if (hotel) buttons.push({ id: hotel.id, label: t('affHotelsBtn', { city: cityLabel(city) }), vars: hotel.vars });
    }
    if (planHasKtx(plan)) {
      if (affUrl('tripcom_ktx')) buttons.push({ id: 'tripcom_ktx', label: t('affKtxBtn'), vars: null });
      else if (affUrl('klook_korail_pass')) buttons.push({ id: 'klook_korail_pass', label: t('affKtxBtn'), vars: null });
    }
    var ticketSpot = null;
    for (var i = 0; i < planSpots.length; i++) {
      if (placeHasTickets(planSpots[i])) { ticketSpot = planSpots[i]; break; }
    }
    if (ticketSpot && affUrl('klook_tickets_search')) {
      buttons.push({ id: 'klook_tickets_search', label: t('affTicketsBtn'), vars: { q: ticketSpot.name_en || '' } });
    }
    var inTourCity = !!AFF_TOUR_CITIES[city] || planSpots.some(function (s) { return s && AFF_TOUR_CITIES[s.city]; });
    if (inTourCity) {
      if (affUrl('getyourguide_korea')) buttons.push({ id: 'getyourguide_korea', label: t('affToursBtn'), vars: null });
      else if (affUrl('viator_korea')) buttons.push({ id: 'viator_korea', label: t('affToursBtn'), vars: null });
    }
    return buttons.slice(0, 3);
  }

  function renderAffiliateCard() {
    var card = $('#affiliate-card');
    var actions = $('#affiliate-card-actions');
    if (!card || !actions) return;
    if (!state.aff || state.aff.enabled !== true) {
      actions.innerHTML = '';
      card.classList.add('hidden');
      return;
    }
    var html = affCardButtons().map(function (b) {
      return affAnchor(b.id, 'btn btn-outline aff-link aff-card-btn', b.label, b.vars, t('affOpensNewTab', { label: b.label }));
    }).filter(Boolean).join('');
    actions.innerHTML = html;
    card.classList.toggle('hidden', !html);
  }

  function renderAffiliateDisclosure() {
    var el = $('#affiliate-disclosure');
    if (!el) return;
    if (!state.aff || state.aff.enabled !== true) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    var custom = state.aff.disclosure || '';
    el.textContent = isKo() ? t('affiliateDisclosure') : (custom || AFF_DISCLOSURE_DEFAULT);
    el.classList.remove('hidden');
  }

  /** After affiliate-offers.json arrives (or fails), refresh only the affiliate-related UI. */
  function refreshAffiliateUi() {
    renderAffiliateDisclosure();
    renderOriginAffChip();
    var results = $('#screen-results');
    if (results && !results.classList.contains('hidden') && state.trip) {
      renderPlaceCards();
      renderBudget();
      renderAffiliateCard();
    }
  }

  /* ------------------------------------------------------------------ */
  /* v18.2 editorial guides — plain reading links (editorial-guides.json) */
  /* Not affiliate: no sponsored rel and no commission; every link opens   */
  /* a new tab with utm_source=snaptrip&utm_medium=result_guide.          */
  /* ------------------------------------------------------------------ */

  var guideRenderUsed = {};

  function normalizeGuideItem(raw, kindDefault) {
    if (!raw || typeof raw !== 'object') return null;
    var url = typeof raw.url === 'string' ? raw.url.trim() : '';
    if (!/^https:\/\//i.test(url)) return null;
    var id = typeof raw.id === 'string' ? raw.id.trim() : '';
    var labelEn = typeof raw.label_en === 'string' ? raw.label_en.trim() : '';
    var labelKo = typeof raw.label_ko === 'string' ? raw.label_ko.trim() : '';
    if (!id || !labelEn) return null;
    return {
      id: id,
      kind: typeof raw.kind === 'string' && raw.kind ? raw.kind : (kindDefault || 'guide'),
      url: url,
      label_en: labelEn,
      label_ko: labelKo || labelEn,
      match: (raw.match && typeof raw.match === 'object') ? raw.match : {},
      active_from: /^\d{4}-\d{2}-\d{2}$/.test(raw.active_from || '') ? raw.active_from : null,
      active_until: /^\d{4}-\d{2}-\d{2}$/.test(raw.active_until || '') ? raw.active_until : null,
      priority: isFinite(Number(raw.priority)) ? Number(raw.priority) : 100
    };
  }

  function normalizeGuides(raw) {
    var out = { utm: { source: 'snaptrip', medium: 'result_guide' }, hub: null, guides: [] };
    if (!raw || typeof raw !== 'object') return out;
    if (raw.utm && typeof raw.utm === 'object') {
      if (typeof raw.utm.source === 'string' && raw.utm.source.trim()) out.utm.source = raw.utm.source.trim();
      if (typeof raw.utm.medium === 'string' && raw.utm.medium.trim()) out.utm.medium = raw.utm.medium.trim();
    }
    out.hub = normalizeGuideItem(raw.hub, 'hub');
    if (out.hub) out.hub.kind = 'hub';
    if (Array.isArray(raw.guides)) {
      raw.guides.forEach(function (g) {
        var item = normalizeGuideItem(g, 'guide');
        if (item) out.guides.push(item);
      });
    }
    out.guides.sort(function (a, b) { return a.priority - b.priority; });
    return out;
  }

  /** Fetch editorial-guides.json once on boot; any failure simply hides the guide links. */
  function loadEditorialGuides() {
    state.guides = normalizeGuides(null);
    return fetchWithTimeout(EDITORIAL_GUIDES_URL, { cache: 'no-cache' }, 8000)
      .then(function (res) {
        if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : '?'));
        return res.json();
      })
      .then(function (data) { state.guides = normalizeGuides(data); })
      .catch(function () { state.guides = normalizeGuides(null); });
  }

  /** Today's date in Asia/Seoul (YYYY-MM-DD) — honours the test clock hook __KPT_NOW__. */
  function kstTodayStr() {
    return new Date(nowMs() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }

  /** Seasonal window check: inclusive active_from..active_until in KST; no dates = always on. */
  function guideIsActive(g) {
    if (!g) return false;
    var today = kstTodayStr();
    if (g.active_from && today < g.active_from) return false;
    if (g.active_until && today > g.active_until) return false;
    return true;
  }

  function editorialGuides() {
    return (state.guides && state.guides.guides) ? state.guides.guides : [];
  }

  /** Append utm_source=snaptrip&utm_medium=result_guide to a spot guide URL (keeps its query string). */
  function withGuideUtm(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    try {
      var u = new URL(s, location.href);
      if (!u.searchParams.has('utm_source')) u.searchParams.set('utm_source', 'snaptrip');
      if (!u.searchParams.has('utm_medium')) u.searchParams.set('utm_medium', 'result_guide');
      return u.toString();
    } catch (err) {
      return s + (s.indexOf('?') === -1 ? '?' : '&') + 'utm_source=snaptrip&utm_medium=result_guide';
    }
  }

  /** Guide URL + utm_source=snaptrip&utm_medium=result_guide (keeps any existing query string). */
  function guideHref(g) {
    var utm = (state.guides && state.guides.utm) || {};
    var src = utm.source || 'snaptrip';
    var med = utm.medium || 'result_guide';
    var sep = g.url.indexOf('?') === -1 ? '?' : '&';
    return g.url + sep + 'utm_source=' + encodeURIComponent(src) + '&utm_medium=' + encodeURIComponent(med);
  }

  function guideLabel(g) {
    return isKo() && g.label_ko ? g.label_ko : g.label_en;
  }

  function guideAnchorHtml(g) {
    var label = guideLabel(g);
    return '<a class="editorial-link" data-guide="' + esc(g.id) + '" href="' + esc(guideHref(g)) + '" target="_blank" rel="' + EDITORIAL_REL + '"' +
      ' aria-label="' + esc(t('editorialOpensNewTab', { label: label })) + '">' + esc(label) + '</a>';
  }

  function spotCityOf(spotId) {
    var s = spotId ? state.byId.get(spotId) : null;
    return (s && s.city) ? s.city : '';
  }

  function legCityPair(leg) {
    var to = spotCityOf(leg && leg.to_id);
    var from = '';
    if (leg && leg.origin) {
      var o = E.ORIGINS[leg.origin_id];
      from = (o && o.city) || '';
    } else {
      from = spotCityOf(leg && leg.from_id);
    }
    return { from: from, to: to };
  }

  function guideMatchesLeg(g, leg) {
    var m = g.match && g.match.leg;
    if (!m || !leg) return false;
    if (m.mode && leg.mode !== m.mode) return false;
    if (Array.isArray(m.modes) && m.modes.indexOf(leg.mode) === -1) return false;
    var pair = legCityPair(leg);
    if (Array.isArray(m.between) && m.between.length) {
      var cities = [pair.from, pair.to];
      var ok = m.between.every(function (c) { return cities.indexOf(c) !== -1; });
      if (!ok) return false;
    }
    if (m.city && (pair.from !== m.city || pair.to !== m.city)) return false;
    return true;
  }

  /** First unused active leg guide that matches this leg; each leg guide renders at most once. */
  function guideForLeg(leg) {
    var list = editorialGuides();
    for (var i = 0; i < list.length; i++) {
      var g = list[i];
      if (g.kind !== 'leg' || guideRenderUsed[g.id] || !guideIsActive(g)) continue;
      if (!guideMatchesLeg(g, leg)) continue;
      guideRenderUsed[g.id] = true;
      return g;
    }
    return null;
  }

  /** Compare two URLs ignoring scheme, www, query and trailing slash (spot.blog_url vs guide URL). */
  function sameGuideUrl(a, b) {
    function norm(u) {
      return String(u || '').trim().toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/[?#].*$/, '')
        .replace(/\/+$/, '');
    }
    return !!a && !!b && norm(a) === norm(b);
  }

  function guideMatchesPlace(g, place) {
    var m = g.match && g.match.place;
    if (!m || !place) return false;
    var spot = place.spotId ? state.byId.get(place.spotId) : null;
    if (Array.isArray(m.spot_ids) && place.spotId && m.spot_ids.indexOf(place.spotId) !== -1) return true;
    if (Array.isArray(m.cities) && spot && spot.city && m.cities.indexOf(spot.city) !== -1) return true;
    return false;
  }

  /** One place guide per card at most; skip when the card's own Read the Guide button already opens
   *  the very same article (no duplicate link on one card). Each guide shows on its first match. */
  function guideForPlace(place, used) {
    var spot = place && place.spotId ? state.byId.get(place.spotId) : null;
    var list = editorialGuides();
    for (var i = 0; i < list.length; i++) {
      var g = list[i];
      if (g.kind !== 'place' || used[g.id] || !guideIsActive(g)) continue;
      if (!guideMatchesPlace(g, place)) continue;
      if (spot && sameGuideUrl(spot.blog_url, g.url)) continue;
      used[g.id] = true;
      return g;
    }
    return null;
  }

  function tripCitySet() {
    var set = {};
    var plan = state.trip && state.trip.plan;
    if (!plan) return set;
    (plan.cities || []).forEach(function (c) { if (c) set[c] = true; });
    (plan.stops || []).forEach(function (s) { if (s && s.city) set[s.city] = true; });
    return set;
  }

  function guideMatchesSeason(g, cities) {
    var m = (g.match && g.match.season) || {};
    if (!Array.isArray(m.cities) || !m.cities.length) return true;
    return m.cities.some(function (c) { return !!cities[c]; });
  }

  /** "This season:" one-line strip — active seasonal guides whose city scope matches the trip. */
  function renderEditorialSeason() {
    var el = $('#editorial-season');
    if (!el) return;
    var plan = state.trip && state.trip.plan;
    if (!plan || !plan.stops || !plan.stops.length) {
      el.innerHTML = '';
      el.classList.add('hidden');
      return;
    }
    var cities = tripCitySet();
    var active = editorialGuides().filter(function (g) {
      return g.kind === 'season' && guideIsActive(g) && guideMatchesSeason(g, cities);
    });
    if (!active.length) {
      el.innerHTML = '';
      el.classList.add('hidden');
      return;
    }
    el.innerHTML = '<span class="editorial-prefix">' + esc(t('editorialSeasonPrefix')) + '</span>' +
      active.map(function (g) { return guideAnchorHtml(g); }).join('<span class="editorial-sep" aria-hidden="true"> · </span>');
    el.classList.remove('hidden');
  }

  function renderEditorialHub() {
    var el = $('#editorial-hub');
    if (!el) return;
    var hub = state.guides && state.guides.hub;
    var plan = state.trip && state.trip.plan;
    if (!hub || !plan || !plan.stops || !plan.stops.length || !guideIsActive(hub)) {
      el.innerHTML = '';
      el.classList.add('hidden');
      return;
    }
    el.innerHTML = guideAnchorHtml(hub);
    el.classList.remove('hidden');
  }

  function renderEditorialBudget() {
    var el = $('#editorial-budget');
    if (!el) return;
    var trip = state.trip;
    if (!trip || !trip.budget || !trip.budget.rows.length) {
      el.innerHTML = '';
      el.classList.add('hidden');
      return;
    }
    var active = editorialGuides().filter(function (g) { return g.kind === 'budget' && guideIsActive(g); });
    if (!active.length) {
      el.innerHTML = '';
      el.classList.add('hidden');
      return;
    }
    el.innerHTML = '<span class="editorial-prefix">' + esc(t('editorialBudgetPrefix')) + '</span>' +
      active.map(function (g) { return guideAnchorHtml(g); }).join('<span class="editorial-sep" aria-hidden="true"> · </span>');
    el.classList.remove('hidden');
  }

  function renderEditorialGuides() {
    renderEditorialSeason();
    renderEditorialHub();
  }

  /** After editorial-guides.json arrives (or fails), re-render results if they are on screen. */
  function refreshEditorialUi() {
    var results = $('#screen-results');
    if (results && !results.classList.contains('hidden') && state.trip) {
      renderResults();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Route map + external map directions                                 */
  /* ------------------------------------------------------------------ */

  function routeMapPoints() {
    var trip = state.trip;
    var out = [];
    if (!trip || !trip.plan || !trip.plan.stops || !trip.plan.stops.length) return out;
    var plan = trip.plan;
    if (plan.origin_leg) {
      var o = originAnchorPoint(plan.origin_leg);
      if (o) out.push({ kind: 'origin', num: 0, lat: o.lat, lng: o.lng, name: originLabelFor(plan.origin_leg) });
    }
    var idx = 0;
    plan.stops.forEach(function (stop) {
      if (isNumber(stop.lat) && isNumber(stop.lng)) {
        idx++;
        out.push({ kind: 'stop', num: idx, lat: stop.lat, lng: stop.lng, name: displayName(stop.name_en, stop.name_ko) });
      }
    });
    return out;
  }

  function buildGoogleDirectionsUrl(points) {
    if (!points || !points.length) return '';
    var coords = points.map(function (p) { return p.lat + ',' + p.lng; });
    if (coords.length === 1) return 'https://www.google.com/maps/search/?api=1&query=' + coords[0];
    var origin = coords[0];
    var dest = coords[coords.length - 1];
    var way = coords.slice(1, -1).join('|');
    return 'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(origin) +
      '&destination=' + encodeURIComponent(dest) +
      (way ? '&waypoints=' + encodeURIComponent(way) : '') + '&travelmode=transit';
  }

  function buildNaverDirectionsUrl(points) {
    if (!points || !points.length) return '';
    function pt(p) { return p.lng + ',' + p.lat + ',' + encodeURIComponent(p.name || (p.lat + ',' + p.lng)) + ',,'; }
    if (points.length === 1) return 'https://map.naver.com/p/search/' + encodeURIComponent(points[0].name || (points[0].lat + ',' + points[0].lng));
    var start = points[0];
    var end = points[points.length - 1];
    var via = points.slice(1, -1);
    return 'https://map.naver.com/p/directions/' + pt(start) + '/' + pt(end) + '/' + (via.length ? via.map(pt).join(':') : '-') + '/transit';
  }

  function updateMapLinks(points) {
    var g = $('#btn-google-route');
    var n = $('#btn-naver-route');
    if (g) {
      g.classList.toggle('hidden', !points.length);
      if (points.length) g.setAttribute('href', buildGoogleDirectionsUrl(points));
    }
    if (n) {
      n.classList.toggle('hidden', !points.length);
      if (points.length) n.setAttribute('href', buildNaverDirectionsUrl(points));
    }
  }

  function renderSvgMap(points) {
    var box = $('#route-map-fallback');
    if (!box) return;
    if (!points.length) {
      box.innerHTML = '<p class="map-empty">' + esc(t('mapEmpty')) + '</p>';
      return;
    }
    var W = 360, H = 230, PAD = 34;
    var lats = points.map(function (p) { return p.lat; });
    var lngs = points.map(function (p) { return p.lng; });
    var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
    var minLng = Math.min.apply(null, lngs), maxLng = Math.max.apply(null, lngs);
    var spanLat = Math.max(0.002, maxLat - minLat), spanLng = Math.max(0.002, maxLng - minLng);
    var xy = points.map(function (p) {
      var x = PAD + ((p.lng - minLng) / spanLng) * (W - PAD * 2);
      var y = PAD + ((maxLat - p.lat) / spanLat) * (H - PAD * 2);
      if (points.length === 1) { x = W / 2; y = H / 2; }
      return { x: x, y: y, p: p };
    });
    var poly = xy.map(function (q) { return q.x.toFixed(1) + ',' + q.y.toFixed(1); }).join(' ');
    var parts = [];
    parts.push('<svg class="route-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(t('mapAria')) + '" preserveAspectRatio="xMidYMid meet">');
    parts.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="14" class="svg-bg"/>');
    parts.push('<g class="svg-grid">' + [1, 2, 3].map(function (i) { return '<line x1="' + (i * W / 4) + '" y1="0" x2="' + (i * W / 4) + '" y2="' + H + '"/><line x1="0" y1="' + (i * H / 4) + '" x2="' + W + '" y2="' + (i * H / 4) + '"/>'; }).join('') + '</g>');
    if (xy.length > 1) parts.push('<polyline class="svg-route" points="' + poly + '" fill="none"/>');
    xy.forEach(function (q) {
      if (q.p.kind === 'origin') {
        parts.push('<circle class="svg-origin" cx="' + q.x.toFixed(1) + '" cy="' + q.y.toFixed(1) + '" r="11"/>');
        parts.push('<text class="svg-origin-text" x="' + q.x.toFixed(1) + '" y="' + (q.y + 4).toFixed(1) + '" text-anchor="middle">S</text>');
      } else {
        parts.push('<circle class="svg-stop" cx="' + q.x.toFixed(1) + '" cy="' + q.y.toFixed(1) + '" r="11"/>');
        parts.push('<text class="svg-stop-text" x="' + q.x.toFixed(1) + '" y="' + (q.y + 4).toFixed(1) + '" text-anchor="middle">' + q.p.num + '</text>');
      }
    });
    parts.push('</svg>');
    parts.push('<p class="map-fallback-note">' + esc(t('mapFallbackNote')) + '</p>');
    box.innerHTML = parts.join('');
  }

  function renderLeafletMap(points) {
    var el = $('#route-map');
    if (!el || !window.L || !window.L.map) return false;
    try {
      if (!state.mapInstance) {
        state.mapInstance = window.L.map('route-map', { scrollWheelZoom: false, attributionControl: true });
        window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; OpenStreetMap contributors'
        }).addTo(state.mapInstance);
      }
      if (state.mapLayer) state.mapLayer.remove();
      state.mapLayer = window.L.layerGroup().addTo(state.mapInstance);
      var latlngs = points.map(function (p) { return [p.lat, p.lng]; });
      if (latlngs.length > 1) {
        window.L.polyline(latlngs, { color: '#c8102e', weight: 4, dashArray: '8 6', opacity: 0.9 }).addTo(state.mapLayer);
      }
      points.forEach(function (p) {
        var isOrigin = p.kind === 'origin';
        var icon = window.L.divIcon({
          className: 'map-pin-wrap',
          html: '<span class="map-pin ' + (isOrigin ? 'origin' : 'stop') + '">' + (isOrigin ? 'S' : p.num) + '</span>',
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        });
        window.L.marker([p.lat, p.lng], { icon: icon, title: p.name }).addTo(state.mapLayer).bindPopup(esc(p.name));
      });
      if (latlngs.length === 1) state.mapInstance.setView(latlngs[0], 14);
      else state.mapInstance.fitBounds(latlngs, { padding: [28, 28] });
      state.mapInstance.invalidateSize();
      return true;
    } catch (err) {
      return false;
    }
  }

  function ensureLeaflet(done) {
    if (window.L && window.L.map) { state.leaflet = 'ready'; done(true); return; }
    if (state.leaflet === 'failed') { done(false); return; }
    if (state.leaflet === 'loading') { state.leafletWaiters.push(done); return; }
    if (typeof document === 'undefined') { state.leaflet = 'failed'; done(false); return; }
    state.leaflet = 'loading';
    state.leafletWaiters = [done];
    var finish = function (ok) {
      if (state.leaflet !== 'loading') return;
      state.leaflet = ok ? 'ready' : 'failed';
      var list = state.leafletWaiters || [];
      state.leafletWaiters = [];
      list.forEach(function (fn) { try { fn(ok); } catch (err) { /* ignore */ } });
    };
    try {
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      css.onerror = function () { /* fallback SVG remains usable */ };
      document.head.appendChild(css);
      var s = document.createElement('script');
      s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      s.async = true;
      s.onload = function () { finish(!!(window.L && window.L.map)); };
      s.onerror = function () { finish(false); };
      document.head.appendChild(s);
      setTimeout(function () { finish(!!(window.L && window.L.map)); }, 2500);
    } catch (err) {
      finish(false);
    }
  }

  function renderMap() {
    var body = $('#map-body');
    var btn = $('#btn-map-toggle');
    var status = $('#map-status');
    var points = routeMapPoints();
    updateMapLinks(points);
    if (body) body.classList.toggle('hidden', !state.mapOpen);
    if (btn) {
      btn.setAttribute('aria-expanded', state.mapOpen ? 'true' : 'false');
      btn.textContent = state.mapOpen ? t('mapHide') : t('mapToggle');
    }
    if (!state.mapOpen) return;
    // Always draw the lightweight SVG preview first so the map works offline / without Leaflet.
    var fb = $('#route-map-fallback');
    var leafletEl = $('#route-map');
    if (leafletEl) leafletEl.classList.add('hidden');
    if (fb) fb.classList.remove('hidden');
    renderSvgMap(points);
    if (status) status.textContent = points.length ? '' : '';
    if (!points.length) return;
    if (status) status.textContent = t('mapLoading');
    ensureLeaflet(function (ok) {
      if (!ok) {
        if (status) status.textContent = '';
        return;
      }
      if (leafletEl) leafletEl.classList.remove('hidden');
      if (fb) fb.classList.add('hidden');
      var shown = renderLeafletMap(points);
      if (!shown) {
        if (leafletEl) leafletEl.classList.add('hidden');
        if (fb) fb.classList.remove('hidden');
      }
      if (status) status.textContent = '';
    });
  }

  function renderResults() {
    renderSummaryHero();
    renderBanner();
    renderModeToggle();
    renderOriginBar();
    renderPlaceCards();
    renderAddPlace();
    renderTimeline();
    renderBudgetControls();
    renderBudget();
    renderMap();
    renderAffiliateCard();
    renderEditorialGuides();
  }

  /* ------------------------------------------------------------------ */
  /* Place editing                                                       */
  /* ------------------------------------------------------------------ */

  function setPlaceSpot(key, spotId) {
    var place = null;
    for (var i = 0; i < state.places.length; i++) {
      if (state.places[i].key === key) { place = state.places[i]; break; }
    }
    if (!place) return;
    if (!spotId) {
      place.spotId = null;
    } else {
      var spot = state.byId.get(spotId);
      if (!spot) return;
      place.spotId = spot.id;
      place.name_en = spot.name_en;
      place.name_ko = spot.name_ko;
      place.city = spot.city || '';
      place.category = spot.category;
      place.source = 'curated_db';
      place.confidence = 'high';
      place.note = 'Chosen by you.';
      place.suggestionId = null;
      place.alternatives = [];
      place.tourInfo = null;
      delete state.experiences[place.key];
      delete state.expTouched[place.key];
    }
    state.openSwapKey = null;
    rebuildTrip();
    renderResults();
  }

  function addPlace(spotId) {
    var spot = state.byId.get(spotId);
    if (!spot) return;
    if (state.places.length >= maxPlaces()) {
      toast(t(hasPass() ? 'toastMaxPlacesPass' : 'toastMaxPlaces', { n: maxPlaces() }));
      return;
    }
    var exists = state.places.some(function (p) { return p.spotId === spot.id; });
    if (exists) {
      toast(t('toastAlreadyOnRoute'));
      return;
    }
    state.places.push(placeFromSpot(spot, { confidence: 'high', source: 'curated_db', note: 'Added by you.' }));
    state.openSwapKey = null;
    rebuildTrip();
    renderResults();
    toast(t('toastPlaceAdded', { name: spotShortName(spot) }));
  }

  function suggestedPassForDays(days) {
    for (var i = 0; i < PASSES.length; i++) {
      if (PASSES[i].days >= days) return PASSES[i];
    }
    return PASSES[PASSES.length - 1];
  }

  function handleModeClick(ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('.mode-btn') : null;
    if (!btn) return;
    if (btn.getAttribute('data-multi-toggle')) {
      state.multiOpen = state.mode === 'multi_day' ? true : !state.multiOpen;
      renderModeToggle();
      return;
    }
    setMode(btn.getAttribute('data-mode'), btn.getAttribute('data-days'), btn);
  }

  function setMode(mode, days, triggerEl) {
    if (mode === 'multi_day') {
      var d = parseInt(days, 10) || 3;
      if (passDayLimit() < d) {
        var suggested = suggestedPassForDays(d);
        if (suggested) state.selectedPassId = suggested.id;
        openPassModal({ reason: 'multi_day', requestedDays: d, suggestedPassId: suggested ? suggested.id : null }, triggerEl || null);
        return;
      }
      if (state.mode === 'multi_day' && state.days === d) return;
      state.mode = 'multi_day';
      state.days = d;
      state.multiOpen = true;
    } else {
      if (mode !== 'half_day' && mode !== 'full_day') return;
      if (state.mode === mode) {
        if (mode === 'full_day' && shortPlanIsHalfDay()) toast(t('toastHalfDayFits'));
        return;
      }
      state.mode = mode;
      state.multiOpen = false;
    }
    rebuildTrip();
    renderResults();
    if (mode === 'full_day' && shortPlanIsHalfDay()) toast(t('toastHalfDayFits'));
  }

  /* ------------------------------------------------------------------ */
  /* Share / copy                                                        */
  /* ------------------------------------------------------------------ */

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return legacyCopy(text); }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand && document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (err) {
      return false;
    }
  }

  function copyShare() {
    if (!selectedSpots().length) {
      toast(t('toastAddPlaceToShare'));
      return;
    }
    codeCopy(buildShareUrl(), t('toastLinkCopied'));
  }

  function codeCopy(text, successMessage) {
    copyText(text).then(function (ok) {
      if (ok) toast(successMessage, 'success');
      else toast(t('toastCopyFailed'), 'error');
    });
  }

  function appendStopLines(lines, stop) {
    var ko = isKo();
    if (stop.leg) {
      var fare = stop.leg.fare_krw > 0 ? E.formatWon(stop.leg.fare_krw) : t('notesFree');
      lines.push('   ↳ ' + (stop.leg.interday ? t('notesNextDayTransfer') : '') + localizeLegLabel(stop.leg) + ' · ' + durationText(stop.leg.minutes) + ' · ' + fare +
        (stop.leg.taxi_krw ? t('notesTaxi', { v: E.formatWon(stop.leg.taxi_krw) }) : '') + ' · ' + localizeLegDetail(stop.leg));
    }
    var stopName = ko
      ? displayName(stop.name_en, stop.name_ko) + (stop.name_ko && stop.name_en ? ' (' + stop.name_en + ')' : '')
      : stop.name_en + (stop.name_ko ? ' (' + stop.name_ko + ')' : '');
    var admission = isNumber(stop.admission_krw) ? (stop.admission_krw > 0 ? E.formatWon(stop.admission_krw) : t('metaFree')) : t('admissionNotListed');
    lines.push(stop.order + '. ' + stop.arrive + '–' + stop.leave + '  ' + stopName +
      ' · ' + admission +
      (stop.warning ? ' · Note: ' + localizeWarning(stop.warning) : ''));
    if (stop.nearest_station) lines.push('   Station: ' + stop.nearest_station);
  }

  function buildNotesText() {
    var trip = state.trip;
    if (!trip || !trip.plan.stops.length) return '';
    var plan = trip.plan;
    var b = trip.budget;
    var ko = isKo();
    var lines = [];
    if (plan.mode === 'multi_day') {
      var headStops = ko ? plan.total_stops + '곳' : stopsText(plan.total_stops);
      lines.push('SnapTrip Korea — ' + (ko
        ? plan.day_count + '일 일정 · ' + headStops + (plan.date ? ' · ' + plan.date + ' 시작' : '')
        : plan.day_count + '-day itinerary · ' + headStops + (plan.date ? ' · starts ' + plan.date : '')));
      plan.days.forEach(function (day) {
        lines.push('');
        lines.push(ko
          ? t('dayLabel', { n: day.day }) + (day.date ? ' (' + day.date + ')' : '') + ' · ' + (day.cities.length ? cityLabels(day.cities).join(' → ') : t('freeDay'))
          : 'Day ' + day.day + (day.date ? ' (' + day.date + ')' : '') + ' · ' + (day.cities.length ? day.cities.join(' → ') : 'Free day'));
        if (day.empty) {
          lines.push(t('notesDayFree'));
          return;
        }
        lines.push('   ' + (ko ? daySummaryText(day) : day.summary) + t('notesDayEstimate') + krwRange(day.budget.total.krw_low, day.budget.total.krw_high) + ' (≈ ' + usdRange(day.budget.total.usd_low, day.budget.total.usd_high) + ')');
        day.stops.forEach(function (stop) { appendStopLines(lines, stop); });
      });
    } else {
      var planLen = plan.effective_mode || plan.mode;
      lines.push('SnapTrip Korea — ' + t(planLen === 'half_day' ? 'notesHalfDayPlan' : 'notesFullDayPlan', {
        date: formatDate(planDate(), 'short'),
        start: plan.display_start_time || plan.start_time,
        end: plan.end_time
      }));
      if (plan.multi_city) {
        var mc = cityLabels(plan.cities || []);
        lines.push(t('notesAlertLine', {
          head: t('alertMultiCityHead'),
          body: t(isOpenBetaFree() ? 'alertMultiCityBodyOpenBeta' : 'alertMultiCityBody', { n: mc.length, cities: mc.join(' → '), time: durationLong(plan.transit_minutes || 0) })
        }));
      }
      plan.stops.forEach(function (stop) { appendStopLines(lines, stop); });
      if (plan.return_leg) {
        var rl = plan.return_leg;
        lines.push('   ↳ ' + t('notesReturnFlight') + ' · ' + durationText(rl.minutes) + ' · ' + (rl.fare_krw > 0 ? E.formatWon(rl.fare_krw) : t('notesFree')) + ' · ' + localizeLegDetail(rl));
      }
    }
    lines.push('');
    var daysSuffix = plan.mode === 'multi_day' ? t('notesDaysSuffix', { n: plan.day_count }) : '';
    lines.push(t('notesBudgetPerPerson', { days: daysSuffix }) + krwRange(b.total.krw_low, b.total.krw_high) + ' (≈ ' + usdRange(b.total.usd_low, b.total.usd_high) + ')');
    if (state.style !== 'standard') {
      var styleName = t(state.style === 'budget' ? 'styleBudget' : 'styleLuxury');
      lines.push('  · ' + t('notesStyle', { style: styleName }));
    }
    if (b.people > 1 && b.group_total) {
      lines.push('  · ' + t('notesGroup', {
        n: b.people,
        v: krwRange(b.group_total.krw_low, b.group_total.krw_high) + ' (≈ ' + usdRange(b.group_total.usd_low, b.group_total.usd_high) + ')'
      }));
    }
    b.rows.forEach(function (r) {
      var lr = localizeBudgetRow(r, trip);
      lines.push('  - ' + lr.label + ': ' + krwRange(r.krw_low, r.krw_high) + ' (≈ ' + usdRange(r.usd_low, r.usd_high) + ')');
    });
    lines.push(t('notesEstimatesOnly', { fx: E.formatNumber(b.fx_rate) }));
    return lines.join('\n');
  }

  function copyForNotes() {
    var text = buildNotesText();
    if (!text) {
      toast(t('toastNothingToCopy'));
      return;
    }
    codeCopy(text, t('toastPlanCopied'));
  }

  /* ------------------------------------------------------------------ */
  /* Shared link (#plan=…)                                               */
  /* ------------------------------------------------------------------ */

  function openSharedFromHash() {
    var hash = location.hash || '';
    var m = /[#&]plan=([A-Za-z0-9_-]+)/.exec(hash);
    if (!m) return false;
    try {
      var data = decodePlanToken(m[1]);
      var ids = (Array.isArray(data && data.s) ? data.s : []).filter(function (id) { return state.byId.has(id); });
      if (!ids.length) throw new Error('empty plan');
      state.places = ids.slice(0, 60).map(function (id) {
        return placeFromSpot(state.byId.get(id), { confidence: 'high', source: 'shared', note: '' });
      });
      state.mode = data.m === 'h' ? 'half_day' : data.m === 'm' ? 'multi_day' : 'full_day';
      state.days = data.m === 'm' ? Math.max(2, Math.min(30, parseInt(data.d, 10) || 3)) : 3;
      state.source = 'shared';
      state.shared = true;
      state.notice = { type: 'shared', key: 'noticeShared' };
      rebuildTrip();
      renderResults();
      showScreen('results');
      return true;
    } catch (err) {
      toast(t('toastSharedBroken'), 'error');
      clearHash();
      return false;
    }
  }

  function resetAll() {
    state.photos = [];
    state.places = [];
    state.trip = null;
    state.shared = false;
    state.source = 'demo';
    state.notice = null;
    state.mode = 'full_day';
    state.days = 3;
    state.style = 'standard';
    state.people = 1;
    state.origin = DEFAULT_ORIGIN;
    state.originCoords = null;
    state.geoBusy = false;
    state.geoError = null;
    state.geoAutoTried = false;
    state.lodging = 'auto';
    state.experiences = {};
    state.expTouched = {};
    state.standardTotal = null;
    state.multiOpen = false;
    state.openSwapKey = null;
    state.mapOpen = false;
    state.mapInstance = null;
    state.mapLayer = null;
    // v29 (Kali Day 9 P3): Start over clears the place search boxes too — the add-place search
    // and any per-card swap filter kept the previous query inside the hidden results screen.
    var addSearchEl = $('#add-place-search');
    if (addSearchEl) addSearchEl.value = '';
    var filterEls = document && document.querySelectorAll ? document.querySelectorAll('.place-filter') : [];
    for (var fi = 0; fi < filterEls.length; fi++) filterEls[fi].value = '';
    // v30 (Kali Day 10 P3): an in-flight toast from the previous trip ("1 photo ready · 768px
    // on-device resize") used to stay on the upload screen after Start over — clear it too.
    if (state.toastTimer) { clearTimeout(state.toastTimer); state.toastTimer = null; }
    var toastEl = $('#toast');
    if (toastEl) { toastEl.className = 'toast'; toastEl.textContent = ''; }
    renderPhotoList();
    clearHash();
    showScreen('upload');
    try { window.scrollTo(0, 0); } catch (err) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /* PWA                                                                 */
  /* ------------------------------------------------------------------ */

  function registerServiceWorker() {
    purgeStaleShellCaches();
    if (!('serviceWorker' in navigator)) return;
    var secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!secure) return;
    var doRegister = function () {
      navigator.serviceWorker.register('./sw.js').then(purgeStaleShellCaches).catch(function () { /* offline support is optional */ });
    };
    if (navigator.serviceWorker.addEventListener) {
      navigator.serviceWorker.addEventListener('controllerchange', purgeStaleShellCaches);
    }
    if (document.readyState === 'complete') doRegister();
    else window.addEventListener('load', doRegister);
  }

  // v28 (Kali Day 8 P3): old shell caches (snaptrip-korea-shell-v26 …) can survive when an old
  // service worker keeps writing to them after the new one activates. The page itself drops every
  // stale snaptrip-korea-shell-* cache (never other apps' caches on the shared github.io origin);
  // sw.js activate does the same. Only this app's shell prefix is touched.
  function purgeStaleShellCaches() {
    if (typeof caches === 'undefined' || !caches || !caches.keys) return;
    try {
      caches.keys().then(function (keys) {
        keys.forEach(function (k) {
          if (k.indexOf('snaptrip-korea-shell-') === 0 && k !== SW_CACHE_NAME) caches.delete(k).catch(function () {});
        });
      }).catch(function () {});
    } catch (e) { /* cache API unavailable */ }
  }

  /* ------------------------------------------------------------------ */
  /* Issue report sheet (Open Beta feedback, no photo bytes uploaded)    */
  /* ------------------------------------------------------------------ */

  function reportOriginLabel() {
    var sel = $('#origin-select');
    if (sel && sel.options && sel.selectedIndex >= 0) {
      var txt = String(sel.options[sel.selectedIndex].textContent || '').trim();
      if (txt) return txt;
    }
    return state.origin || '';
  }

  /** Diagnostics attached to a report: recognized stops + app context, never photos. */
  function feedbackDiagnostics() {
    var stops = [];
    state.places.forEach(function (p) {
      if (!p.spotId || !state.byId.has(p.spotId)) return;
      var s = state.byId.get(p.spotId);
      stops.push({
        spot_id: s.id,
        place_name_en: s.name_en || p.name_en || '',
        place_name_ko: s.name_ko || p.name_ko || '',
        city: s.city || '',
        confidence: p.confidence || ''
      });
    });
    if (!stops.length && state.trip && state.trip.plan && Array.isArray(state.trip.plan.stops)) {
      state.trip.plan.stops.forEach(function (st) {
        if (!st || !st.spot_id) return;
        stops.push({
          spot_id: st.spot_id,
          place_name_en: st.name_en || '',
          place_name_ko: st.name_ko || '',
          city: st.city || '',
          confidence: ''
        });
      });
    }
    return {
      stops: stops,
      engine_rev: (E && E.ENGINE_REV) || null,
      origin: state.origin || '',
      days: state.mode === 'multi_day' ? state.days : 1,
      mode: state.mode,
      lang: state.lang,
      source: state.source,
      app_version: APP_VERSION,
      timestamp: new Date().toISOString(),
      user_agent: (navigator && navigator.userAgent) ? String(navigator.userAgent).slice(0, 300) : ''
    };
  }

  function reportSummaryText(diag) {
    var names = diag.stops.map(function (s) {
      return (s.place_name_en || s.place_name_ko || s.spot_id) +
        (s.city || s.confidence ? ' (' + [s.spot_id, s.city, s.confidence].filter(Boolean).join(' · ') + ')' : '');
    });
    var stopsText = names.length ? names.join(', ') : t('reportDiagNoStops');
    var time = '';
    try {
      time = new Date(diag.timestamp).toLocaleString(isKo() ? 'ko-KR' : 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (err) {
      time = diag.timestamp;
    }
    return t('reportDiagnostics', {
      stops: stopsText,
      rev: diag.engine_rev != null ? diag.engine_rev : '?',
      days: t('reportDaysPlan', { n: diag.days }),
      origin: reportOriginLabel() || diag.origin || '—',
      app: diag.app_version,
      time: time
    });
  }

  function renderReportDiagnostics() {
    var diag = feedbackDiagnostics();
    var el = $('#report-diagnostics');
    if (el) el.textContent = reportSummaryText(diag);
    var ua = $('#report-diagnostics-ua');
    if (ua) {
      var shortUa = diag.user_agent ? diag.user_agent.slice(0, 150) + (diag.user_agent.length > 150 ? '…' : '') : '';
      ua.textContent = shortUa ? t('reportDiagAgent', { ua: shortUa }) : '';
    }
    syncReportChips();
  }

  function syncReportChips() {
    $$('#report-types .report-type-chip').forEach(function (chip) {
      var on = chip.getAttribute('data-issue') === state.reportIssue;
      chip.classList.toggle('selected', on);
      chip.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  function setReportStatus(text, kind) {
    var el = $('#report-status');
    if (!el) return;
    if (!text) {
      el.className = 'report-status hidden';
      el.textContent = '';
      return;
    }
    el.textContent = text;
    el.className = 'report-status' + (kind ? ' ' + kind : '');
  }

  function setReportBusy(busy) {
    state.reportBusy = !!busy;
    var btn = $('#btn-report-submit');
    if (!btn) return;
    btn.disabled = !!busy;
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
    btn.textContent = busy ? t('reportSending') : t('reportSubmit');
  }

  function openReportModal(triggerEl) {
    var modal = $('#report-modal');
    if (!modal) return;
    state.reportIssue = 'wrong_place';
    var note = $('#report-note');
    if (note) note.value = (triggerEl && triggerEl.getAttribute && triggerEl.getAttribute('data-note')) ? String(triggerEl.getAttribute('data-note')).slice(0, 300) : '';
    var email = $('#report-email');
    if (email) email.value = '';
    setReportStatus('', '');
    setReportBusy(false);
    var mail = $('#report-mailto');
    if (mail) mail.classList.add('hidden');
    renderReportDiagnostics();
    var active = document.activeElement;
    state.reportLastFocus = triggerEl || (active && active !== document.body ? active : null);
    modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
    state.reportOpen = true;
    var sheet = $('#report-sheet');
    if (sheet) {
      sheet.scrollTop = 0;
      if (sheet.focus) {
        try { sheet.focus(); } catch (err) { /* ignore */ }
      }
    }
  }

  function closeReportModal() {
    var modal = $('#report-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    if (!state.modalOpen) document.body.classList.remove('modal-open');
    state.reportOpen = false;
    var focusEl = state.reportLastFocus;
    state.reportLastFocus = null;
    if (focusEl && typeof focusEl.focus === 'function') {
      try { focusEl.focus(); } catch (err) { /* ignore */ }
    }
  }

  function feedbackEndpoint() {
    // Always send reports to the built-in Worker even when live AI is set to demo mode.
    return apiUrl(state.apiBase || DEFAULT_API_BASE, '/api/feedback');
  }

  function submitReport() {
    if (state.reportBusy) return;
    var emailEl = $('#report-email');
    var email = emailEl ? emailEl.value.trim() : '';
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setReportStatus(t('reportErrorEmail'), 'error');
      if (emailEl) { try { emailEl.focus(); } catch (err) { /* ignore */ } }
      return;
    }
    var noteEl = $('#report-note');
    var note = noteEl ? noteEl.value.trim().slice(0, 300) : '';
    var diag = feedbackDiagnostics();
    var issueType = REPORT_ISSUE_TYPES.indexOf(state.reportIssue) !== -1 ? state.reportIssue : 'wrong_place';
    var payload = {
      issue_type: issueType,
      note: note,
      email: email,
      stops: diag.stops,
      engine_rev: diag.engine_rev,
      origin: diag.origin,
      days: diag.days,
      mode: diag.mode,
      lang: diag.lang,
      source: diag.source,
      app_version: diag.app_version,
      timestamp: diag.timestamp,
      user_agent: diag.user_agent
    };
    setReportStatus('', '');
    setReportBusy(true);
    fetchWithTimeout(
      feedbackEndpoint(),
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) },
      12000
    )
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) { return { res: res, data: data }; });
      })
      .then(function (out) {
        setReportBusy(false);
        if (!out.res.ok || !out.data || out.data.ok === false) throw new Error('feedback_failed');
        closeReportModal();
        toast(t('reportSuccess'), 'success', 4500);
      })
      .catch(function () {
        setReportBusy(false);
        setReportStatus(t('reportError'), 'error');
        var mail = $('#report-mailto');
        if (mail) {
          var subject = (isKo() ? '[SnapTrip Korea 오류 제보] ' : '[SnapTrip Korea issue report] ') + (note ? note.slice(0, 60) : issueType);
          var body = (note ? note + '\n\n' : '') +
            'Issue type: ' + issueType + '\n' +
            reportSummaryText(diag) + '\n' +
            (diag.user_agent ? 'Browser: ' + diag.user_agent : '');
          mail.href = 'mailto:' + FEEDBACK_MAILTO + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
          mail.classList.remove('hidden');
        }
      });
  }

  /* ------------------------------------------------------------------ */
  /* Events                                                              */
  /* ------------------------------------------------------------------ */

  function wireEvents() {
    var langToggle = $('#lang-toggle');
    if (langToggle) {
      langToggle.addEventListener('click', function (ev) {
        var btn = ev.target.closest ? ev.target.closest('.lang-btn') : null;
        if (btn) setLang(btn.getAttribute('data-lang'));
      });
    }

    $('#btn-settings').addEventListener('click', toggleSettings);
    $('#btn-settings-close').addEventListener('click', closeSettings);
    $('#btn-reset-trial').addEventListener('click', resetTrialAndPass);

    $('#btn-view-passes').addEventListener('click', openPassesForUser);
    $('#btn-results-passes').addEventListener('click', openPassesForUser);
    var multiPassBtn = $('#btn-multi-passes');
    if (multiPassBtn) multiPassBtn.addEventListener('click', openPassesForUser);
    var budgetPassBtn = $('#btn-budget-pass');
    if (budgetPassBtn) budgetPassBtn.addEventListener('click', openPassesForUser);
    $('#btn-pass-close').addEventListener('click', closePassModal);
    $('#pass-modal').addEventListener('click', function (ev) {
      if (ev.target === ev.currentTarget) closePassModal();
    });
    $('#pass-cards').addEventListener('click', function (ev) {
      var card = ev.target.closest ? ev.target.closest('.pass-card') : null;
      if (card) selectPass(card.getAttribute('data-pass'));
    });
    $('#btn-paypal').addEventListener('click', startCheckout);
    $('#btn-beta-pass').addEventListener('click', function () { activateBetaPass(); });

    // Issue report sheet wiring
    var reportBtn = $('#btn-report');
    if (reportBtn) reportBtn.addEventListener('click', function (ev) { openReportModal(ev.currentTarget); });
    var reportUploadBtn = $('#btn-report-upload');
    if (reportUploadBtn) reportUploadBtn.addEventListener('click', function (ev) { openReportModal(ev.currentTarget); });
    $('#btn-report-close').addEventListener('click', closeReportModal);
    $('#report-modal').addEventListener('click', function (ev) {
      if (ev.target === ev.currentTarget) closeReportModal();
    });
    $('#report-types').addEventListener('click', function (ev) {
      var chip = ev.target.closest ? ev.target.closest('.report-type-chip') : null;
      if (!chip) return;
      var issue = chip.getAttribute('data-issue');
      if (REPORT_ISSUE_TYPES.indexOf(issue) === -1) return;
      state.reportIssue = issue;
      syncReportChips();
    });
    $('#btn-report-submit').addEventListener('click', submitReport);

    document.addEventListener('keydown', function (ev) {
      if (state.reportOpen) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          closeReportModal();
          return;
        }
        if (ev.key === 'Tab') trapModalFocus(ev, '#report-sheet');
        return;
      }
      if (!state.modalOpen) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closePassModal();
        return;
      }
      if (ev.key === 'Tab') trapModalFocus(ev);
    });

    $('#btn-save-settings').addEventListener('click', function () {
      var v = normalizeBase($('#api-base-input').value);
      if (v) {
        state.apiBase = v;
        writeApiBase(v);
        $('#api-base-input').value = v;
        toast(t('toastEndpointSaved'), 'success');
      } else {
        // Empty field = back to the built-in live endpoint.
        state.apiBase = DEFAULT_API_BASE;
        writeApiBase(null);
        $('#api-base-input').value = DEFAULT_API_BASE;
        toast(t('toastBuiltinEndpoint'), 'success');
      }
      closeSettings();
      probeApi();
    });

    $('#btn-clear-settings').addEventListener('click', function () {
      state.apiBase = '';
      writeApiBase(DEMO_STORAGE_VALUE);
      $('#api-base-input').value = '';
      closeSettings();
      toast(t('toastDemoRestored'), 'success');
      probeApi();
    });

    $('#btn-sample').addEventListener('click', function () { startSample('seoul-classics'); });
    $$('.sample-chip').forEach(function (chip) {
      chip.addEventListener('click', function () { startSample(chip.getAttribute('data-sample')); });
    });

    var dropzone = $('#dropzone');
    var fileInput = $('#file-input');
    var trySampleBtn = $('#btn-try-sample');
    if (trySampleBtn) {
      trySampleBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        startSample('seoul-classics');
      });
    }
    dropzone.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('#btn-try-sample')) return;
      fileInput.click();
    });
    dropzone.addEventListener('keydown', function (ev) {
      if (ev.target !== dropzone) return;
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        fileInput.click();
      }
    });
    ['dragenter', 'dragover'].forEach(function (name) {
      dropzone.addEventListener(name, function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'dragend'].forEach(function (name) {
      dropzone.addEventListener(name, function (ev) {
        ev.preventDefault();
        dropzone.classList.remove('dragover');
      });
    });
    dropzone.addEventListener('drop', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      dropzone.classList.remove('dragover');
      var dt = ev.dataTransfer;
      if (dt && dt.files && dt.files.length) handleFiles(dt.files);
    });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files.length) handleFiles(fileInput.files);
      fileInput.value = '';
    });
    // Stop the browser from navigating away when files are dropped outside the zone.
    window.addEventListener('dragover', function (ev) { ev.preventDefault(); });
    window.addEventListener('drop', function (ev) { ev.preventDefault(); });

    $('#photo-list').addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-remove]') : null;
      if (btn) removePhoto(btn.getAttribute('data-remove'));
    });

    $('#btn-analyze').addEventListener('click', function () { analyzePhotos(); });

    $('#btn-restart').addEventListener('click', resetAll);

    var modeToggle = $('#mode-toggle');
    if (modeToggle) modeToggle.addEventListener('click', handleModeClick);
    var multiRow = $('#multi-day-row');
    if (multiRow) multiRow.addEventListener('click', handleModeClick);

    var cards = $('#place-cards');
    cards.addEventListener('change', function (ev) {
      var sel = ev.target;
      if (sel && sel.classList && sel.classList.contains('swap-select')) {
        setPlaceSpot(sel.getAttribute('data-key'), sel.value);
      }
    });
    cards.addEventListener('input', function (ev) {
      var input = ev.target;
      if (input && input.classList && input.classList.contains('place-filter')) {
        applyCardFilter(input);
      }
    });
    cards.addEventListener('click', function (ev) {
      var swapBtn = ev.target.closest ? ev.target.closest('.change-place-btn') : null;
      if (swapBtn) {
        var key = swapBtn.getAttribute('data-key');
        var card = swapBtn.closest('.place-card');
        var panel = card ? card.querySelector('.swap-panel') : null;
        if (panel) {
          var opening = panel.classList.contains('hidden');
          panel.classList.toggle('hidden', !opening);
          swapBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
          state.openSwapKey = opening ? key : null;
          if (opening) {
            var inp = panel.querySelector('.place-filter');
            if (inp && inp.focus) { try { inp.focus(); } catch (err) { /* ignore */ } }
          }
        }
        return;
      }
      var notThisBtn = ev.target.closest ? ev.target.closest('.not-this-btn') : null;
      if (notThisBtn) { openReportModal(notThisBtn); return; }
      var chip = ev.target.closest ? ev.target.closest('.alt-chip') : null;
      if (chip) setPlaceSpot(chip.getAttribute('data-key'), chip.getAttribute('data-spot'));
      return;
    });
    var timelineEl = $('#timeline');
    if (timelineEl) {
      timelineEl.addEventListener('click', function (ev) {
        var notThis = ev.target.closest ? ev.target.closest('.not-this-btn') : null;
        if (notThis) openReportModal(notThis);
      });
    }

    var originSel = $('#origin-select');
    if (originSel) {
      originSel.addEventListener('change', function (ev) { setOrigin(ev.target.value); });
    }
    var geoBtn = $('#btn-origin-geo');
    if (geoBtn) {
      geoBtn.addEventListener('click', function () {
        // The dedicated button always re-requests GPS, even when My location is already selected.
        state.origin = 'my_location';
        setOriginSelectValue('my_location');
        requestOriginGeolocation();
      });
    }
    var budgetControls = $('#budget-controls');
    if (budgetControls) {
      budgetControls.addEventListener('click', function (ev) {
        var sbtn = ev.target.closest ? ev.target.closest('.style-btn') : null;
        if (sbtn) { setStyle(sbtn.getAttribute('data-style')); return; }
        var pbtn = ev.target.closest ? ev.target.closest('.people-btn') : null;
        if (pbtn) setPeople(pbtn.getAttribute('data-people'));
      });
      budgetControls.addEventListener('change', function (ev) {
        var tgt = ev.target;
        if (!tgt) return;
        if (tgt.id === 'lodging-select') { setLodging(tgt.value); return; }
        if (tgt.type === 'checkbox' && tgt.getAttribute && tgt.getAttribute('data-exp')) {
          var key = tgt.getAttribute('data-key');
          var expId = tgt.getAttribute('data-exp');
          var list = (state.experiences[key] || []).slice();
          var idx = list.indexOf(expId);
          if (tgt.checked && idx === -1) list.push(expId);
          else if (!tgt.checked && idx !== -1) list.splice(idx, 1);
          if (list.length) state.experiences[key] = list;
          else delete state.experiences[key];
          state.expTouched[key] = true;
          rebuildTrip();
          renderResults();
        }
      });
    }
    var mapBtn = $('#btn-map-toggle');
    if (mapBtn) {
      mapBtn.addEventListener('click', function () {
        state.mapOpen = !state.mapOpen;
        renderMap();
      });
    }

    $('#add-place').addEventListener('change', function (ev) {
      var id = ev.target.value;
      if (id) {
        var searchEl = $('#add-place-search');
        if (searchEl) searchEl.value = '';
        addPlace(id);
      }
      ev.target.value = '';
    });

    var addSearch = $('#add-place-search');
    if (addSearch) {
      addSearch.addEventListener('input', function () { renderAddPlace(); });
    }

    $('#btn-share').addEventListener('click', copyShare);
    $('#btn-copy-text').addEventListener('click', copyForNotes);

    window.addEventListener('hashchange', function () {
      if (/[#&]plan=/.test(location.hash || '')) openSharedFromHash();
    });

    window.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      state.installPrompt = ev;
    });
  }

  function setupStaticLinks() {
    var kdp = $('#cta-kdp');
    if (kdp) kdp.href = LINKS.kdp;
    var kdpFood = $('#cta-kdp-food');
    if (kdpFood) kdpFood.href = LINKS.kdpFood;
    var blog = $('#cta-blog');
    if (blog) blog.href = LINKS.blog;
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */

  function boot() {
    state.lang = readLang();
    if (!E || !ExifReader) {
      var main = $('#main');
      if (main) main.innerHTML = '<p class="empty-state">' + esc(t('bootScriptsFailed')) + '</p>';
      return;
    }
    wireEvents();
    setupStaticLinks();
    state.apiBase = readApiBase();
    state.trialUsed = readTrialUsed();
    state.activePass = readActivePass();
    $('#api-base-input').value = state.apiBase;
    applyUrlParams(); // may switch language via ?lang=ko / ?lang=en
    applyStaticI18n();
    renderTrialStatus();
    registerServiceWorker();

    // v17 affiliate slots load in parallel; a failure/404 simply leaves them OFF.
    var affPromise = loadAffiliateOffers();
    affPromise.then(function () {
      refreshAffiliateUi();
    });

    // v18.2 editorial guides load in parallel; a failure/404 simply leaves the guide links OFF.
    loadEditorialGuides().then(function () {
      refreshEditorialUi();
    });

    fetch('./data/spots-seed.json', { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (list) {
        if (!Array.isArray(list) || !list.length) throw new Error('empty seed');
        state.spots = list;
        state.byId = new Map(list.map(function (s) { return [s.id, s]; }));
        state.cityGroups = groupSpotsByCity(list);
        state.searchText = new Map(list.map(function (s) {
          var hay = (s.name_en || '') + ' ' + (s.name_ko || '') + ' ' + (s.city || '') + ' ' + (s.category || '') + ' ' + (Array.isArray(s.aliases) ? s.aliases.join(' ') : '') + ' ' + (s.id || '');
          return [s.id, hay.toLowerCase()];
        }));
        probeApi();
        var opened = openSharedFromHash();
        if (!opened) showScreen('upload');
        renderPhotoList();
      })
      .catch(function () {
        var main = $('#main');
        if (main) {
          main.innerHTML = '<div class="notice error" role="alert">' + esc(t('bootDbFailed')) + '</div>';
        }
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
