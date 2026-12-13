export type SeasonalEventId =
  | 'default'
  | 'new_year'
  | 'valentine'
  | 'sakura'
  | 'tsuyu'
  | 'tanabata'
  | 'tsukimi'
  | 'nobel'
  | 'halloween'
  | 'autumn'
  | 'christmas';

export type SeasonalIconMode = 'auto' | 'off' | Exclude<SeasonalEventId, 'default'>;

export interface SeasonalEventInfo {
  id: SeasonalEventId;
  labelJa: string;
  labelEn: string;
  periodJa: string;
  greetingJa: string;
  greetingEn: string;
  /** Optional custom container gradient for sidebar-logo badge */
  badgeBackground?: string;
  badgeRing?: string;
  /** Primary color used for favicon background */
  faviconBg: string;
}

export const SEASONAL_EVENTS: Record<SeasonalEventId, SeasonalEventInfo> = {
  default: {
    id: 'default',
    labelJa: '通常',
    labelEn: 'Default',
    periodJa: '通常時',
    greetingJa: 'LabFlow',
    greetingEn: 'LabFlow',
    faviconBg: '#0D9488',
  },
  new_year: {
    id: 'new_year',
    labelJa: 'お正月',
    labelEn: 'New Year',
    periodJa: '1/1 〜 1/7',
    greetingJa: 'あけましておめでとうございます！今年も実りある研究を',
    greetingEn: 'Happy New Year! Wishing you great discoveries',
    badgeBackground: 'linear-gradient(145deg, #DC2626 0%, #B91C1C 58%, #D97706 100%)',
    badgeRing: '0 0 0 1px rgba(253, 224, 71, 0.55), 0 3px 10px rgba(220, 38, 38, 0.35)',
    faviconBg: '#DC2626',
  },
  valentine: {
    id: 'valentine',
    labelJa: 'バレンタイン',
    labelEn: "Valentine's",
    periodJa: '2/12 〜 2/14',
    greetingJa: 'Happy Valentine’s Day!',
    greetingEn: "Happy Valentine's Day!",
    badgeBackground: 'linear-gradient(145deg, #F43F5E 0%, #DB2777 65%, #9D174D 100%)',
    badgeRing: '0 0 0 1px rgba(251, 207, 232, 0.55), 0 3px 10px rgba(219, 39, 119, 0.35)',
    faviconBg: '#E11D48',
  },
  sakura: {
    id: 'sakura',
    labelJa: '桜・新年度',
    labelEn: 'Sakura',
    periodJa: '3/25 〜 4/10',
    greetingJa: '桜シーズン — 新年度の実験も順調に進みますように',
    greetingEn: 'Cherry Blossom Season — Happy Spring!',
    badgeBackground: 'linear-gradient(145deg, #F472B6 0%, #EC4899 55%, #DB2777 100%)',
    badgeRing: '0 0 0 1px rgba(253, 242, 248, 0.65), 0 3px 10px rgba(236, 72, 153, 0.32)',
    faviconBg: '#EC4899',
  },
  tsuyu: {
    id: 'tsuyu',
    labelJa: '梅雨・紫陽花',
    labelEn: 'Rainy Season',
    periodJa: '6/10 〜 6/30',
    greetingJa: '梅雨シーズン — 雨音を聞きながらじっくり研究を',
    greetingEn: 'Rainy Season (Tsuyu) — Hydrangeas & calm lab days',
    badgeBackground: 'linear-gradient(145deg, #6366F1 0%, #4F46E5 50%, #0284C7 100%)',
    badgeRing: '0 0 0 1px rgba(199, 210, 254, 0.6), 0 3px 10px rgba(79, 70, 229, 0.36)',
    faviconBg: '#4F46E5',
  },
  tanabata: {
    id: 'tanabata',
    labelJa: '七夕',
    labelEn: 'Tanabata',
    periodJa: '7/1 〜 7/7',
    greetingJa: '七夕 — 研究の願いごとが叶いますように',
    greetingEn: 'Happy Tanabata Star Festival!',
    badgeBackground: 'linear-gradient(145deg, #1E3A8A 0%, #1D4ED8 55%, #0284C7 100%)',
    badgeRing: '0 0 0 1px rgba(253, 224, 71, 0.55), 0 3px 10px rgba(29, 78, 216, 0.38)',
    faviconBg: '#1D4ED8',
  },
  tsukimi: {
    id: 'tsukimi',
    labelJa: 'お月見',
    labelEn: 'Harvest Moon',
    periodJa: '9/15 〜 9/25',
    greetingJa: 'お月見シーズン — 秋の夜長も穏やかに',
    greetingEn: 'Happy Tsukimi (Harvest Moon)!',
    badgeBackground: 'linear-gradient(145deg, #312E81 0%, #1E1B4B 65%, #0F172A 100%)',
    badgeRing: '0 0 0 1px rgba(254, 240, 138, 0.5), 0 3px 10px rgba(49, 46, 129, 0.42)',
    faviconBg: '#312E81',
  },
  nobel: {
    id: 'nobel',
    labelJa: 'ノーベル賞週間',
    labelEn: 'Nobel Week',
    periodJa: '10/1 〜 10/14',
    greetingJa: 'ノーベル賞受賞者発表週間！いつかこのラボからも大発見を',
    greetingEn: 'Nobel Prize Announcement Week! Inspired by great science',
    badgeBackground: 'linear-gradient(145deg, #1E3A8A 0%, #1D4ED8 45%, #B45309 100%)',
    badgeRing: '0 0 0 1px rgba(253, 224, 71, 0.7), 0 3px 12px rgba(217, 119, 6, 0.42)',
    faviconBg: '#1E3A8A',
  },
  halloween: {
    id: 'halloween',
    labelJa: 'ハロウィン',
    labelEn: 'Halloween',
    periodJa: '10/20 〜 10/31',
    greetingJa: 'Happy Halloween! 不思議な試薬が調合中…',
    greetingEn: 'Happy Halloween! Brewing spooky reagents...',
    badgeBackground: 'linear-gradient(145deg, #EA580C 0%, #C2410C 48%, #6B21A8 100%)',
    badgeRing: '0 0 0 1px rgba(253, 186, 116, 0.55), 0 3px 10px rgba(234, 88, 12, 0.4)',
    faviconBg: '#EA580C',
  },
  autumn: {
    id: 'autumn',
    labelJa: '紅葉',
    labelEn: 'Autumn Leaves',
    periodJa: '11/15 〜 12/5',
    greetingJa: '紅葉シーズン — 学びと発見の実りの秋',
    greetingEn: 'Autumn Foliage Season — Golden autumn lab days',
    badgeBackground: 'linear-gradient(145deg, #B91C1C 0%, #EA580C 52%, #D97706 100%)',
    badgeRing: '0 0 0 1px rgba(253, 230, 138, 0.55), 0 3px 10px rgba(234, 88, 12, 0.38)',
    faviconBg: '#C2410C',
  },
  christmas: {
    id: 'christmas',
    labelJa: 'クリスマス',
    labelEn: 'Christmas',
    periodJa: '12/10 〜 12/25',
    greetingJa: 'Merry Christmas! 素敵なホリデーを',
    greetingEn: 'Merry Christmas! Happy Holidays',
    badgeBackground: 'linear-gradient(145deg, #DC2626 0%, #B91C1C 52%, #15803D 100%)',
    badgeRing: '0 0 0 1px rgba(254, 240, 138, 0.5), 0 3px 10px rgba(220, 38, 38, 0.38)',
    faviconBg: '#DC2626',
  },
};

export const SEASONAL_EVENT_ORDER: Array<Exclude<SeasonalEventId, 'default'>> = [
  'new_year',
  'valentine',
  'sakura',
  'tsuyu',
  'tanabata',
  'tsukimi',
  'nobel',
  'halloween',
  'autumn',
  'christmas',
];

export const SEASONAL_ICON_STORAGE_KEY = 'labflow_seasonal_icon_mode';
export const SEASONAL_ICON_CHANGE_EVENT = 'labflow-seasonal-icon-change';

export function detectDateSeasonalEvent(date: Date = new Date()): SeasonalEventId {
  const m = date.getMonth() + 1; // 1..12
  const d = date.getDate(); // 1..31

  if (m === 1 && d >= 1 && d <= 7) return 'new_year';
  if (m === 2 && d >= 12 && d <= 14) return 'valentine';
  if ((m === 3 && d >= 25) || (m === 4 && d <= 10)) return 'sakura';
  if (m === 6 && d >= 10 && d <= 30) return 'tsuyu';
  if (m === 7 && d >= 1 && d <= 7) return 'tanabata';
  if (m === 9 && d >= 15 && d <= 25) return 'tsukimi';
  if (m === 10 && d >= 1 && d <= 14) return 'nobel';
  if (m === 10 && d >= 20 && d <= 31) return 'halloween';
  if ((m === 11 && d >= 15) || (m === 12 && d <= 5)) return 'autumn';
  if (m === 12 && d >= 10 && d <= 25) return 'christmas';
  return 'default';
}

export function getSeasonalIconMode(): SeasonalIconMode {
  try {
    const raw = localStorage.getItem(SEASONAL_ICON_STORAGE_KEY);
    if (!raw || raw === 'auto') return 'auto';
    if (raw === 'off') return 'off';
    if (raw in SEASONAL_EVENTS && raw !== 'default') {
      return raw as Exclude<SeasonalEventId, 'default'>;
    }
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function setSeasonalIconMode(mode: SeasonalIconMode): void {
  try {
    localStorage.setItem(SEASONAL_ICON_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(SEASONAL_ICON_CHANGE_EVENT, { detail: mode }));
}

export function resolveActiveSeasonalEvent(
  mode: SeasonalIconMode = getSeasonalIconMode(),
  date: Date = new Date()
): SeasonalEventInfo {
  if (mode === 'off') return SEASONAL_EVENTS.default;
  if (mode === 'auto') return SEASONAL_EVENTS[detectDateSeasonalEvent(date)];
  return SEASONAL_EVENTS[mode] || SEASONAL_EVENTS.default;
}

/**
 * Generates an inline SVG string suitable for updating the browser tab favicon.
 */
export function buildSeasonalFaviconSvg(eventId: SeasonalEventId): string {
  const info = SEASONAL_EVENTS[eventId];
  const bg = info.faviconBg;

  let inner = '';
  switch (eventId) {
    case 'halloween':
      inner = `
        <path d="M10 11v4.5l-4 7.5a1.5 1.5 0 0 0 1.3 2.2h13.4a1.5 1.5 0 0 0 1.3-2.2l-4-7.5V11" fill="#F97316" fill-opacity="0.35" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 21.5h11l1.2 2.2a.8.8 0 0 1-.7 1.1H8a.8.8 0 0 1-.7-1.1l1.2-2.2Z" fill="#FB923C"/>
        <polygon points="11.5,22 12.6,23.4 10.4,23.4" fill="#1F2937"/>
        <polygon points="16.5,22 17.6,23.4 15.4,23.4" fill="#1F2937"/>
        <path d="M8 10.5c3.5-1.2 8.5-1.2 12 0" stroke="#A855F7" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M10.5 10 L14.5 3 L18 10 Z" fill="#1E1B4B" stroke="#FDE047" stroke-width="1"/>
      `;
      break;
    case 'christmas':
      inner = `
        <path d="M10 11v4.5l-4 7.5a1.5 1.5 0 0 0 1.3 2.2h13.4a1.5 1.5 0 0 0 1.3-2.2l-4-7.5V11" fill="#22C55E" fill-opacity="0.3" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 20.5h11l1.4 2.7a.8.8 0 0 1-.7 1.2H7.8a.8.8 0 0 1-.7-1.2l1.4-2.7Z" fill="#4ADE80"/>
        <path d="M9.5 10.5 C10 5.5 16 4 19.5 7 L17.5 10.5 Z" fill="#EF4444" stroke="#FFFFFF" stroke-width="0.9"/>
        <rect x="8.8" y="9.6" width="9.8" height="2.4" rx="1.2" fill="#FFFFFF"/>
        <circle cx="20.4" cy="7.4" r="1.7" fill="#FFFFFF"/>
      `;
      break;
    case 'new_year':
      inner = `
        <circle cx="14" cy="12" r="7" fill="#FDE047" fill-opacity="0.3"/>
        <path d="M10 11v4.5l-4 7.5a1.5 1.5 0 0 0 1.3 2.2h13.4a1.5 1.5 0 0 0 1.3-2.2l-4-7.5V11" fill="#FDE047" fill-opacity="0.25" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 20.5h11l1.4 2.7a.8.8 0 0 1-.7 1.2H7.8a.8.8 0 0 1-.7-1.2l1.4-2.7Z" fill="#FACC15"/>
        <ellipse cx="14" cy="8.5" rx="4.2" ry="2" fill="#FFFFFF"/>
        <circle cx="14" cy="5.6" r="1.8" fill="#FB923C"/>
        <path d="M14 3.7 L15.4 2.6" stroke="#4ADE80" stroke-width="1.3" stroke-linecap="round"/>
      `;
      break;
    case 'sakura':
      inner = `
        <path d="M10 10v5l-4 8a1.5 1.5 0 0 0 1.3 2.2h13.4a1.5 1.5 0 0 0 1.3-2.2l-4-8v-5" fill="#FBCFE8" fill-opacity="0.3" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 20.5h11l1.4 2.7a.8.8 0 0 1-.7 1.2H7.8a.8.8 0 0 1-.7-1.2l1.4-2.7Z" fill="#F9A8D4"/>
        <circle cx="14" cy="6.2" r="2.2" fill="#FFF1F2"/>
        <circle cx="19.5" cy="10.5" r="1.6" fill="#FCE7F3"/>
        <circle cx="8" cy="9" r="1.4" fill="#FCE7F3"/>
      `;
      break;
    case 'valentine':
      inner = `
        <path d="M10 10v5l-4 8a1.5 1.5 0 0 0 1.3 2.2h13.4a1.5 1.5 0 0 0 1.3-2.2l-4-8v-5" fill="#FDA4AF" fill-opacity="0.3" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 20.5h11l1.4 2.7a.8.8 0 0 1-.7 1.2H7.8a.8.8 0 0 1-.7-1.2l1.4-2.7Z" fill="#FB7185"/>
        <path d="M14 9.5 C14 9.5 10.5 7 10.5 5.2 A1.8 1.8 0 0 1 14 4.8 A1.8 1.8 0 0 1 17.5 5.2 C17.5 7 14 9.5 14 9.5 Z" fill="#FFF1F2"/>
      `;
      break;
    case 'tanabata':
      inner = `
        <path d="M10 10v5l-4 8a1.5 1.5 0 0 0 1.3 2.2h13.4a1.5 1.5 0 0 0 1.3-2.2l-4-8v-5" fill="#38BDF8" fill-opacity="0.3" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 20.5h11l1.4 2.7a.8.8 0 0 1-.7 1.2H7.8a.8.8 0 0 1-.7-1.2l1.4-2.7Z" fill="#38BDF8"/>
        <polygon points="14,2.5 15.2,5.3 18.2,5.5 15.9,7.4 16.6,10.3 14,8.7 11.4,10.3 12.1,7.4 9.8,5.5 12.8,5.3" fill="#FDE047"/>
      `;
      break;
    case 'tsuyu':
      inner = `
        <path d="M10 10.5v4.8l-4 7.7a1.5 1.5 0 0 0 1.3 2.2h13.4a1.5 1.5 0 0 0 1.3-2.2l-4-7.7v-4.8" fill="#818CF8" fill-opacity="0.3" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 20.5h11l1.4 2.7a.8.8 0 0 1-.7 1.2H7.8a.8.8 0 0 1-.7-1.2l1.4-2.7Z" fill="#93C5FD"/>
        <circle cx="11.8" cy="6.6" r="1.9" fill="#C4B5FD"/>
        <circle cx="14.6" cy="5.6" r="1.9" fill="#93C5FD"/>
        <circle cx="16.4" cy="7.5" r="1.7" fill="#A5B4FC"/>
        <path d="M7.5 4.2 L6.5 6.8 M21.2 4.5 L20.2 7.1" stroke="#BAE6FD" stroke-width="1.3" stroke-linecap="round"/>
      `;
      break;
    case 'nobel':
      inner = `
        <path d="M10 11v4.5l-4 7.5a1.5 1.5 0 0 0 1.3 2.2h13.4a1.5 1.5 0 0 0 1.3-2.2l-4-7.5V11" fill="#F59E0B" fill-opacity="0.28" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 20.5h11l1.4 2.7a.8.8 0 0 1-.7 1.2H7.8a.8.8 0 0 1-.7-1.2l1.4-2.7Z" fill="#FACC15"/>
        <path d="M11.6 10.5 L10 4.5 L13.5 5.5 L14 10.5 Z" fill="#3B82F6"/>
        <path d="M16.4 10.5 L18 4.5 L14.5 5.5 L14 10.5 Z" fill="#EF4444"/>
        <circle cx="14" cy="5.8" r="3.4" fill="#FACC15" stroke="#FEF08A" stroke-width="1"/>
        <circle cx="14" cy="5.8" r="1.4" fill="#B45309"/>
      `;
      break;
    case 'autumn':
      inner = `
        <path d="M10 10.5v4.8l-4 7.7a1.5 1.5 0 0 0 1.3 2.2h13.4a1.5 1.5 0 0 0 1.3-2.2l-4-7.7v-4.8" fill="#FB923C" fill-opacity="0.3" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 20.5h11l1.4 2.7a.8.8 0 0 1-.7 1.2H7.8a.8.8 0 0 1-.7-1.2l1.4-2.7Z" fill="#F97316"/>
        <path d="M14 2.5 L15.2 5.4 L18.2 4.6 L16.3 7.1 L18.4 8.6 L14.8 8.3 L14 10.2 L13.2 8.3 L9.6 8.6 L11.7 7.1 L9.8 4.6 L12.8 5.4 Z" fill="#EF4444" stroke="#FDE68A" stroke-width="0.6"/>
      `;
      break;
    case 'tsukimi':
      inner = `
        <circle cx="19" cy="7.5" r="3.5" fill="#FDE047"/>
        <path d="M10 10v5l-4 8a1.5 1.5 0 0 0 1.3 2.2h13.4a1.5 1.5 0 0 0 1.3-2.2l-4-8v-5" fill="#818CF8" fill-opacity="0.28" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 20.5h11l1.4 2.7a.8.8 0 0 1-.7 1.2H7.8a.8.8 0 0 1-.7-1.2l1.4-2.7Z" fill="#FACC15"/>
      `;
      break;
    default:
      inner = `
        <path d="M10 6v7.5l-4.5 9a1.4 1.4 0 0 0 1.25 2h14.5a1.4 1.4 0 0 0 1.25-2l-4.5-9V6" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8.5 6h11" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/>
        <path d="M7.5 19h13" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/>
      `;
      break;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 28 28"><rect width="28" height="28" rx="7" fill="${bg}"/>${inner}</svg>`;
}
