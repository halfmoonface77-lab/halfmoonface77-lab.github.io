/**
 * cities.js — 출생지 도시 프리셋(시간대·경도) + 전체 IANA 시간대 목록
 *
 * 도시를 고르면 IANA 시간대와 경도가 함께 정해져 서머타임과 진태양시 보정이 정확해진다.
 * 목록에 없는 곳은 "Other timezone" 에서 IANA 시간대를 고르고 필요하면 경도를 직접 넣는다.
 */

export const CITY_PRESETS = [
  // North America
  { id: 'seoul', city: 'Seoul', country: 'South Korea', tz: 'Asia/Seoul', lon: 126.978, lat: 37.5665 },
  { id: 'busan', city: 'Busan', country: 'South Korea', tz: 'Asia/Seoul', lon: 129.0756, lat: 35.1796 },
  { id: 'new-york', city: 'New York', country: 'USA', tz: 'America/New_York', lon: -74.006, lat: 40.7128 },
  { id: 'los-angeles', city: 'Los Angeles', country: 'USA', tz: 'America/Los_Angeles', lon: -118.2437, lat: 34.0522 },
  { id: 'chicago', city: 'Chicago', country: 'USA', tz: 'America/Chicago', lon: -87.6298, lat: 41.8781 },
  { id: 'houston', city: 'Houston', country: 'USA', tz: 'America/Chicago', lon: -95.3698, lat: 29.7604 },
  { id: 'dallas', city: 'Dallas', country: 'USA', tz: 'America/Chicago', lon: -96.797, lat: 32.7767 },
  { id: 'denver', city: 'Denver', country: 'USA', tz: 'America/Denver', lon: -104.9903, lat: 39.7392 },
  { id: 'phoenix', city: 'Phoenix', country: 'USA', tz: 'America/Phoenix', lon: -112.074, lat: 33.4484 },
  { id: 'san-francisco', city: 'San Francisco', country: 'USA', tz: 'America/Los_Angeles', lon: -122.4194, lat: 37.7749 },
  { id: 'seattle', city: 'Seattle', country: 'USA', tz: 'America/Los_Angeles', lon: -122.3321, lat: 47.6062 },
  { id: 'miami', city: 'Miami', country: 'USA', tz: 'America/New_York', lon: -80.1918, lat: 25.7617 },
  { id: 'atlanta', city: 'Atlanta', country: 'USA', tz: 'America/New_York', lon: -84.388, lat: 33.749 },
  { id: 'boston', city: 'Boston', country: 'USA', tz: 'America/New_York', lon: -71.0589, lat: 42.3601 },
  { id: 'washington-dc', city: 'Washington, D.C.', country: 'USA', tz: 'America/New_York', lon: -77.0369, lat: 38.9072 },
  { id: 'honolulu', city: 'Honolulu', country: 'USA', tz: 'Pacific/Honolulu', lon: -157.8583, lat: 21.3069 },
  { id: 'anchorage', city: 'Anchorage', country: 'USA', tz: 'America/Anchorage', lon: -149.9003, lat: 61.2181 },
  { id: 'toronto', city: 'Toronto', country: 'Canada', tz: 'America/Toronto', lon: -79.3832, lat: 43.6532 },
  { id: 'vancouver', city: 'Vancouver', country: 'Canada', tz: 'America/Vancouver', lon: -123.1207, lat: 49.2827 },
  { id: 'montreal', city: 'Montreal', country: 'Canada', tz: 'America/Toronto', lon: -73.5673, lat: 45.5017 },
  { id: 'mexico-city', city: 'Mexico City', country: 'Mexico', tz: 'America/Mexico_City', lon: -99.1332, lat: 19.4326 },
  { id: 'sao-paulo', city: 'São Paulo', country: 'Brazil', tz: 'America/Sao_Paulo', lon: -46.6333, lat: -23.5505 },
  { id: 'buenos-aires', city: 'Buenos Aires', country: 'Argentina', tz: 'America/Argentina/Buenos_Aires', lon: -58.3816, lat: -34.6037 },
  // Europe
  { id: 'london', city: 'London', country: 'United Kingdom', tz: 'Europe/London', lon: -0.1276, lat: 51.5072 },
  { id: 'manchester', city: 'Manchester', country: 'United Kingdom', tz: 'Europe/London', lon: -2.2426, lat: 53.4808 },
  { id: 'dublin', city: 'Dublin', country: 'Ireland', tz: 'Europe/Dublin', lon: -6.2603, lat: 53.3498 },
  { id: 'paris', city: 'Paris', country: 'France', tz: 'Europe/Paris', lon: 2.3522, lat: 48.8566 },
  { id: 'berlin', city: 'Berlin', country: 'Germany', tz: 'Europe/Berlin', lon: 13.405, lat: 52.52 },
  { id: 'munich', city: 'Munich', country: 'Germany', tz: 'Europe/Berlin', lon: 11.582, lat: 48.1351 },
  { id: 'amsterdam', city: 'Amsterdam', country: 'Netherlands', tz: 'Europe/Amsterdam', lon: 4.9041, lat: 52.3676 },
  { id: 'brussels', city: 'Brussels', country: 'Belgium', tz: 'Europe/Brussels', lon: 4.3517, lat: 50.8503 },
  { id: 'madrid', city: 'Madrid', country: 'Spain', tz: 'Europe/Madrid', lon: -3.7038, lat: 40.4168 },
  { id: 'barcelona', city: 'Barcelona', country: 'Spain', tz: 'Europe/Madrid', lon: 2.1734, lat: 41.3851 },
  { id: 'rome', city: 'Rome', country: 'Italy', tz: 'Europe/Rome', lon: 12.4964, lat: 41.9028 },
  { id: 'zurich', city: 'Zurich', country: 'Switzerland', tz: 'Europe/Zurich', lon: 8.5417, lat: 47.3769 },
  { id: 'vienna', city: 'Vienna', country: 'Austria', tz: 'Europe/Vienna', lon: 16.3738, lat: 48.2082 },
  { id: 'stockholm', city: 'Stockholm', country: 'Sweden', tz: 'Europe/Stockholm', lon: 18.0686, lat: 59.3293 },
  { id: 'warsaw', city: 'Warsaw', country: 'Poland', tz: 'Europe/Warsaw', lon: 21.0122, lat: 52.2297 },
  { id: 'istanbul', city: 'Istanbul', country: 'Türkiye', tz: 'Europe/Istanbul', lon: 28.9784, lat: 41.0082 },
  { id: 'moscow', city: 'Moscow', country: 'Russia', tz: 'Europe/Moscow', lon: 37.6173, lat: 55.7558 },
  // Asia-Pacific
  { id: 'tokyo', city: 'Tokyo', country: 'Japan', tz: 'Asia/Tokyo', lon: 139.6917, lat: 35.6895 },
  { id: 'osaka', city: 'Osaka', country: 'Japan', tz: 'Asia/Tokyo', lon: 135.5023, lat: 34.6937 },
  { id: 'beijing', city: 'Beijing', country: 'China', tz: 'Asia/Shanghai', lon: 116.4074, lat: 39.9042 },
  { id: 'shanghai', city: 'Shanghai', country: 'China', tz: 'Asia/Shanghai', lon: 121.4737, lat: 31.2304 },
  { id: 'hong-kong', city: 'Hong Kong', country: 'Hong Kong', tz: 'Asia/Hong_Kong', lon: 114.1694, lat: 22.3193 },
  { id: 'taipei', city: 'Taipei', country: 'Taiwan', tz: 'Asia/Taipei', lon: 121.5654, lat: 25.033 },
  { id: 'singapore', city: 'Singapore', country: 'Singapore', tz: 'Asia/Singapore', lon: 103.8198, lat: 1.3521 },
  { id: 'kuala-lumpur', city: 'Kuala Lumpur', country: 'Malaysia', tz: 'Asia/Kuala_Lumpur', lon: 101.6869, lat: 3.139 },
  { id: 'bangkok', city: 'Bangkok', country: 'Thailand', tz: 'Asia/Bangkok', lon: 100.5018, lat: 13.7563 },
  { id: 'jakarta', city: 'Jakarta', country: 'Indonesia', tz: 'Asia/Jakarta', lon: 106.8456, lat: -6.2088 },
  { id: 'manila', city: 'Manila', country: 'Philippines', tz: 'Asia/Manila', lon: 120.9842, lat: 14.5995 },
  { id: 'hanoi', city: 'Hanoi', country: 'Vietnam', tz: 'Asia/Ho_Chi_Minh', lon: 105.8342, lat: 21.0278 },
  { id: 'mumbai', city: 'Mumbai', country: 'India', tz: 'Asia/Kolkata', lon: 72.8777, lat: 19.076 },
  { id: 'delhi', city: 'New Delhi', country: 'India', tz: 'Asia/Kolkata', lon: 77.209, lat: 28.6139 },
  { id: 'dubai', city: 'Dubai', country: 'UAE', tz: 'Asia/Dubai', lon: 55.2708, lat: 25.2048 },
  { id: 'sydney', city: 'Sydney', country: 'Australia', tz: 'Australia/Sydney', lon: 151.2093, lat: -33.8688 },
  { id: 'melbourne', city: 'Melbourne', country: 'Australia', tz: 'Australia/Melbourne', lon: 144.9631, lat: -37.8136 },
  { id: 'brisbane', city: 'Brisbane', country: 'Australia', tz: 'Australia/Brisbane', lon: 153.0251, lat: -27.4698 },
  { id: 'perth', city: 'Perth', country: 'Australia', tz: 'Australia/Perth', lon: 115.8605, lat: -31.9505 },
  { id: 'auckland', city: 'Auckland', country: 'New Zealand', tz: 'Pacific/Auckland', lon: 174.7633, lat: -36.8485 },
  // Africa & Middle East
  { id: 'cairo', city: 'Cairo', country: 'Egypt', tz: 'Africa/Cairo', lon: 31.2357, lat: 30.0444 },
  { id: 'lagos', city: 'Lagos', country: 'Nigeria', tz: 'Africa/Lagos', lon: 3.3792, lat: 6.5244 },
  { id: 'nairobi', city: 'Nairobi', country: 'Kenya', tz: 'Africa/Nairobi', lon: 36.8219, lat: -1.2921 },
  { id: 'johannesburg', city: 'Johannesburg', country: 'South Africa', tz: 'Africa/Johannesburg', lon: 28.0473, lat: -26.2041 },
  { id: 'tel-aviv', city: 'Tel Aviv', country: 'Israel', tz: 'Asia/Jerusalem', lon: 34.7818, lat: 32.0853 },
  { id: 'riyadh', city: 'Riyadh', country: 'Saudi Arabia', tz: 'Asia/Riyadh', lon: 46.6753, lat: 24.7136 },
];

export const CITY_BY_ID = Object.fromEntries(CITY_PRESETS.map((c) => [c.id, c]));

/** 도시 이름 → 'Seoul, South Korea' */
export function cityLabel(c) {
  return c ? `${c.city}, ${c.country}` : '';
}

/**
 * 전체 IANA 시간대 목록.
 * Intl.supportedValuesOf('timeZone') 이 있으면 그것을, 없으면 주요 시간대 목록을 돌려준다.
 */
export function allTimeZones() {
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.supportedValuesOf === 'function') {
      const list = Intl.supportedValuesOf('timeZone');
      if (Array.isArray(list) && list.length > 50) return list;
    }
  } catch {
    /* 아래 대체 목록 */
  }
  return [
    'Africa/Cairo', 'Africa/Johannesburg', 'Africa/Lagos', 'Africa/Nairobi',
    'America/Anchorage', 'America/Argentina/Buenos_Aires', 'America/Chicago', 'America/Denver',
    'America/Honolulu', 'America/Los_Angeles', 'America/Mexico_City', 'America/New_York',
    'America/Phoenix', 'America/Sao_Paulo', 'America/Toronto', 'America/Vancouver',
    'Asia/Bangkok', 'Asia/Dubai', 'Asia/Ho_Chi_Minh', 'Asia/Hong_Kong', 'Asia/Jakarta',
    'Asia/Jerusalem', 'Asia/Kolkata', 'Asia/Kuala_Lumpur', 'Asia/Manila', 'Asia/Riyadh',
    'Asia/Seoul', 'Asia/Shanghai', 'Asia/Singapore', 'Asia/Taipei', 'Asia/Tokyo',
    'Australia/Brisbane', 'Australia/Melbourne', 'Australia/Perth', 'Australia/Sydney',
    'Europe/Amsterdam', 'Europe/Berlin', 'Europe/Brussels', 'Europe/Dublin', 'Europe/Istanbul',
    'Europe/London', 'Europe/Madrid', 'Europe/Moscow', 'Europe/Paris', 'Europe/Rome',
    'Europe/Stockholm', 'Europe/Vienna', 'Europe/Warsaw', 'Europe/Zurich',
    'Pacific/Auckland', 'Pacific/Honolulu', 'UTC',
  ];
}

/** 브라우저 시간대 → 가장 가까운 도시 프리셋(없으면 null) */
export function guessCityByTimeZone(tz) {
  const list = CITY_PRESETS.filter((c) => c.tz === tz);
  if (!list.length) return null;
  // 같은 시간대에 도시가 여럿이면 목록 첫 번째(대표 도시)를 쓴다
  return list[0];
}

/** 오프셋 라벨: 분 → 'UTC+9' / 'UTC−4' / 'UTC+5:30' */
export function utcOffsetLabel(offsetMinutes) {
  const sign = offsetMinutes < 0 ? '−' : '+';
  const abs = Math.abs(offsetMinutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

/**
 * 경도 표기 — 부호 대신 절댓값 + E/W 로 통일한다.
 *  -74.006 → '74.006°W' · 126.978 → '126.978°E' · 0 → '0°'
 */
export function formatLongitude(lon) {
  const n = Number(lon);
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs === 0) return '0°';
  return `${Number(abs.toFixed(3))}°${n > 0 ? 'E' : 'W'}`;
}
