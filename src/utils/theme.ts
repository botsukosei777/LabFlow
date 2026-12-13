export type AppTheme = 'light' | 'dark' | 'forest' | 'dreamy' | 'metallic' | 'cheddar' | 'precious-purple' | 'system';

export interface ThemeMeta {
  id: AppTheme;
  labelJa: string;
  labelEn: string;
  descJa: string;
  descEn: string;
  swatches: [string, string, string]; // [background, surface/rail, accent]
  isDarkBase: boolean;
}

export const THEME_OPTIONS: ThemeMeta[] = [
  {
    id: 'light',
    labelJa: 'ライト',
    labelEn: 'Light',
    descJa: '清潔感のある標準ホワイト＋ティール',
    descEn: 'Crisp clinical white with precision teal',
    swatches: ['#F6F8F9', '#EEF2F5', '#0F766E'],
    isDarkBase: false,
  },
  {
    id: 'dark',
    labelJa: 'ダーク',
    labelEn: 'Dark',
    descJa: '暗所・長時間作業向けスレート＋ティール',
    descEn: 'Low-light graphite slate with luminous teal',
    swatches: ['#0B0F14', '#151C25', '#14B8A6'],
    isDarkBase: true,
  },
  {
    id: 'forest',
    labelJa: 'フォレスト',
    labelEn: 'Forest',
    descJa: '濃密なダークウッドと深い森の緑を基調としたボタニカルテーマ',
    descEn: 'Rich walnut wood rail with mossy botanical greens',
    swatches: ['#3D2B1F', '#D4E4D1', '#1E563B'],
    isDarkBase: false,
  },
  {
    id: 'dreamy',
    labelJa: 'ドリーミー',
    labelEn: 'Dreamy',
    descJa: '淡い水色と桜ピンクを前面に押し出したパステルテーマ',
    descEn: 'Vivid pastel baby blue and sakura pink atmosphere',
    swatches: ['#CDEBFD', '#FBD5E9', '#E04E93'],
    isDarkBase: false,
  },
  {
    id: 'metallic',
    labelJa: 'メタリック',
    labelEn: 'Metallic',
    descJa: '削り出しチタン＆クローム光沢の本格メタリック＋サイバーブルー',
    descEn: 'Heavy brushed titanium & chrome sheen with cyber blue',
    swatches: ['#2E3D52', '#5A7496', '#2563EB'],
    isDarkBase: true,
  },
  {
    id: 'cheddar',
    labelJa: 'チェダーチーズ',
    labelEn: 'Cheddar Cheese',
    descJa: '濃厚なチェダーイエローとバターゴールドの温かみあるテーマ',
    descEn: 'Rich cheddar yellow and warm golden amber palette',
    swatches: ['#F6B92E', '#FCE38A', '#C25E00'],
    isDarkBase: false,
  },
  {
    id: 'precious-purple',
    labelJa: 'プレシャスパープル',
    labelEn: 'Precious Purple',
    descJa: '厳かで鮮やかなロイヤルパープルと落ち着いた漆黒プラム',
    descEn: 'Regal amethyst purple accents on deep obsidian plum',
    swatches: ['#0E0916', '#211435', '#9333EA'],
    isDarkBase: true,
  },
  {
    id: 'system',
    labelJa: 'システム連動',
    labelEn: 'System',
    descJa: 'OSのライト/ダーク設定に自動追従',
    descEn: 'Automatically matches OS appearance',
    swatches: ['#F6F8F9', '#0B0F14', '#0F766E'],
    isDarkBase: false,
  },
];

const THEME_CLASSES = [
  'dark-theme',
  'dark',
  'forest-theme',
  'dreamy-theme',
  'metallic-theme',
  'cheddar-theme',
  'precious-purple-theme',
] as const;

export function getStoredTheme(): AppTheme {
  const saved = localStorage.getItem('labflow-theme') as AppTheme | null;
  if (saved && THEME_OPTIONS.some(opt => opt.id === saved)) {
    return saved;
  }
  return 'light';
}

export function applyTheme(theme: AppTheme, persist = false): void {
  const root = document.documentElement;
  root.classList.remove(...THEME_CLASSES);

  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;

  let resolved = theme;
  if (theme === 'system') {
    resolved = prefersDark ? 'dark' : 'light';
  }

  if (resolved === 'dark') {
    root.classList.add('dark-theme', 'dark');
  } else if (resolved === 'forest') {
    root.classList.add('forest-theme');
  } else if (resolved === 'dreamy') {
    root.classList.add('dreamy-theme');
  } else if (resolved === 'metallic') {
    root.classList.add('dark-theme', 'dark', 'metallic-theme');
  } else if (resolved === 'cheddar') {
    root.classList.add('cheddar-theme');
  } else if (resolved === 'precious-purple') {
    root.classList.add('dark-theme', 'dark', 'precious-purple-theme');
  }

  root.setAttribute('data-theme', resolved);

  if (persist) {
    localStorage.setItem('labflow-theme', theme);
  }
}
