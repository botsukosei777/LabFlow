import { Dna, FlaskConical, Shield } from 'lucide-react';

export type ColumnCategory =
  | 'text'
  | 'number'
  | 'counter'
  | 'radio'
  | 'date'
  | 'sequence'
  | 'select'
  | 'checkbox'
  | 'tags'
  | 'textarea';

export interface ColumnDef {
  key: string;
  name: string;
  type: ColumnCategory;
  required?: boolean;
  options?: string[]; // for select & radio
  hint?: string;
  computed?: boolean; // length, tm, gc
  width?: number;
}

export interface CascadeFilterRule {
  id: string;
  columnKey: string;
  mode: 'values' | 'contains';
  selectedValues: string[];
  queryText: string;
}

export interface FilterPreset {
  id: string;
  name: string;
  rules: CascadeFilterRule[];
  selectedColumnKeys: string[];
  headerRenames?: Record<string, string>;
}

export type BoxFormatPreset =
  | '9x9'
  | '10x10'
  | '96well'
  | '384well'
  | '24well'
  | '48well'
  | 'custom';

export interface BoxLayoutConfig {
  preset: BoxFormatPreset;
  rows: number; // 1..26
  cols: number; // 1..30
  coordStyle: 'alpha_num' | 'numeric'; // e.g. A1..I9 / A01..H12 vs 1..81
  boxColumnKey?: string;      // column storing box/plate name (e.g. "Box A-1", "Plate 1")
  positionColumnKey?: string; // column storing well position (e.g. "A1", "B04", "15")
  labelColumnKey?: string;    // primary display label column
  colorByColumnKey?: string;  // categorical/tag column for color-coding wells
  temperatureNote?: string;   // e.g. "-80°C Deep Freezer Rack 2"
  boxNames?: string[];        // explicit list of created box/plate names
  defaultViewMode?: 'sheet' | 'box'; // per-database preferred view mode
}

export interface CustomDb {
  id: number;
  name: string;
  description: string;
  category: string;
  folder?: string;
  is_pinned?: boolean;
  columns: ColumnDef[];
  filter_presets?: FilterPreset[];
  box_config?: Partial<BoxLayoutConfig>;
  item_count: number;
  created_at: string;
  updated_at: string;
}

export interface CustomDbItem {
  id: number;
  database_id: number;
  data: Record<string, any>;
  created_at?: string;
  updated_at?: string;
}

// ─── DNA / Primer Tm, Length & GC% Auto-Calculation ───
export function cleanDnaSequence(seq: string): string {
  return (seq || '').toUpperCase().replace(/[^ATGCNU]/g, '');
}

export function calcSequenceLength(seq: string): number {
  return cleanDnaSequence(seq).length;
}

export function calcGcPercent(seq: string): number {
  const clean = cleanDnaSequence(seq);
  if (clean.length === 0) return 0;
  let gc = 0;
  for (const base of clean) {
    if (base === 'G' || base === 'C') gc++;
  }
  return Number(((gc / clean.length) * 100).toFixed(1));
}

export function calcTmValue(seq: string): number {
  const clean = cleanDnaSequence(seq);
  const len = clean.length;
  if (len === 0) return 0;

  let a = 0, t = 0, g = 0, c = 0;
  for (const base of clean) {
    if (base === 'A') a++;
    else if (base === 'T' || base === 'U') t++;
    else if (base === 'G') g++;
    else if (base === 'C') c++;
  }

  if (len < 14) {
    return (a + t) * 2 + (g + c) * 4;
  } else {
    const tm = 64.9 + (41 * (g + c - 16.4)) / len;
    return Number(tm.toFixed(1));
  }
}

export function indexToExcelCol(idx: number): string {
  let n = idx;
  let s = '';
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

export function formatCellDisplayValue(val: any, col?: ColumnDef): string {
  if (val === null || val === undefined) return '';
  if (Array.isArray(val)) return val.join(', ');
  if (typeof val === 'boolean') return val ? '✓' : '';
  if (col?.type === 'checkbox') return val ? '✓' : '';
  return String(val);
}

export function createBlankColumns(count = 10): ColumnDef[] {
  return Array.from({ length: count }, (_, idx) => ({
    key: `col_${Date.now()}_${idx}`,
    name: '',
    type: 'text',
    width: 145,
  }));
}

// ─── Preset Templates (displayed directly on the Excel-like spreadsheet) ───
export const PRESET_TEMPLATES: {
  id: string;
  name: string;
  icon: any;
  color: string;
  description: string;
  category: string;
  columns: ColumnDef[];
}[] = [
  {
    id: 'primers',
    name: 'プライマー/核酸オリゴ管理',
    icon: Dna,
    color: '#06B6D4',
    description: 'PCR・qPCR・シーケンス・FISHプローブ等の配列・塩基長・Tm値・発注・work状況を管理',
    category: 'oligo',
    columns: [
      { key: 'primer_code', name: 'プライマーコードID', type: 'text', width: 150 },
      { key: 'oligo_type', name: '種別', type: 'select', width: 140, options: ['PCRプライマー', 'qPCRプライマー', 'シーケンス用', 'FISH用オリゴ', 'クローニング用', 'その他'] },
      { key: 'sequence', name: "配列 (5'→3')", type: 'sequence', width: 250 },
      { key: 'length', name: '配列長 (bp)', type: 'number', computed: true, width: 95 },
      { key: 'tm', name: 'Tm値 (℃)', type: 'number', computed: true, width: 95 },
      { key: 'projects', name: 'Project', type: 'tags', width: 145 },
      { key: 'purpose', name: 'Purpose', type: 'text', width: 150 },
      { key: 'pair_primer', name: 'ペアプライマー', type: 'text', width: 130 },
      { key: 'order_status', name: '発注状況', type: 'select', width: 145, options: ['未発注', '発注済 (納期確認中)', '納品済 (使用可能)', '在庫切れ/再発注必要'] },
      { key: 'order_date', name: '発注日', type: 'date', width: 125 },
      { key: 'worked', name: 'Work状況', type: 'radio', width: 165, options: ['良好', '微弱', '未確認', 'NG'] },
      { key: 'storage_location', name: '保管場所', type: 'text', width: 140 },
      { key: 'notes', name: '備考', type: 'text', width: 180 },
    ],
  },
  {
    id: 'transformants',
    name: '形質転換体等の管理',
    icon: FlaskConical,
    color: '#10B981',
    description: '植物・動物・微生物等の形質転換体、系統、導入遺伝子、世代数、子孫数、ジェノタイピング状況を管理',
    category: 'sample',
    columns: [
      { key: 'individual_id', name: '個体識別ID', type: 'text', width: 140 },
      { key: 'projects', name: 'Project', type: 'tags', width: 140 },
      { key: 'background_strain', name: '系統/品種', type: 'text', width: 145 },
      { key: 'transgenes', name: '導入遺伝子', type: 'tags', width: 180 },
      { key: 'genotyped', name: 'ジェノタイピング', type: 'radio', width: 130, options: ['未', '済 (+)', '済 (-)'] },
      { key: 'generation', name: '現世代数', type: 'text', width: 100 },
      { key: 'progeny_count', name: '子孫の数', type: 'counter', width: 120 },
      { key: 'selection_marker', name: '選抜マーカー', type: 'text', width: 145 },
      { key: 'storage_location', name: '保管場所', type: 'text', width: 145 },
      { key: 'notes', name: '表現型/備考', type: 'text', width: 200 },
    ],
  },
  {
    id: 'antibodies',
    name: '抗体の管理',
    icon: Shield,
    color: '#EC4899',
    description: '一次/二次抗体の宿主動物、抗原名、希釈倍率、work状況、標識物質、使用用途を管理',
    category: 'antibody',
    columns: [
      { key: 'antibody_id', name: '抗体ID', type: 'text', width: 130 },
      { key: 'ab_type', name: '一次/二次', type: 'radio', width: 130, options: ['一次', '二次'] },
      { key: 'host_animal', name: '免疫動物', type: 'select', width: 135, options: ['Rabbit', 'Mouse', 'Goat', 'Rat', 'Guinea Pig', 'Chicken', 'Donkey', 'その他'] },
      { key: 'antigen', name: '抗原名/配列', type: 'text', width: 170 },
      { key: 'worked', name: 'Work状況', type: 'radio', width: 165, options: ['良好', '微弱', '未確認', 'NG'] },
      { key: 'conjugate', name: '標識物質', type: 'text', width: 140 },
      { key: 'applications', name: '使用用途', type: 'tags', width: 160 },
      { key: 'clonality', name: 'クロナリティ', type: 'select', width: 130, options: ['Monoclonal', 'Polyclonal', 'Recombinant'] },
      { key: 'storage_location', name: '保管場所', type: 'text', width: 140 },
      { key: 'notes', name: '希釈倍率/備考', type: 'text', width: 180 },
    ],
  },
];

export const COLUMN_CATEGORY_META: Record<
  ColumnCategory,
  { label: string; shortBadge: string; description: string }
> = {
  text: { label: '文字列 (自動変換なし)', shortBadge: 'Aa', description: '入力した文字をそのまま保持（遺伝子名・日付誤変換を防止）' },
  number: { label: '数値', shortBadge: '123', description: '数値としてソート・集計' },
  counter: { label: 'カウント (− / ＋)', shortBadge: '±', description: 'ボタンで手早く増減できるカウンター' },
  radio: { label: 'ラジオボタン (選択肢切替)', shortBadge: '◉', description: 'Yes/No や ○/△/× 等をワンクリック選択' },
  date: { label: '日付 (カレンダー)', shortBadge: '📅', description: '日付ピッカーから選択' },
  sequence: { label: 'DNA配列 (長さ/Tm自動計算)', shortBadge: '🧬', description: 'ATGC配列から塩基長とTm値を自動算出' },
  select: { label: 'ドロップダウン', shortBadge: '▾', description: 'リストから1つ選択' },
  tags: { label: 'タグ (複数入力)', shortBadge: '#', description: 'プロジェクト名や用途など複数タグ' },
  checkbox: { label: 'チェックボックス', shortBadge: '☑', description: 'ON / OFF チェック' },
  textarea: { label: '長文テキスト', shortBadge: '¶', description: '複数行メモ' },
};

// ─── Freezer Box & Well-Plate Presets & Coordinate Helpers ───

export const BOX_PRESET_SPECS: Record<
  Exclude<BoxFormatPreset, 'custom'>,
  { rows: number; cols: number; isPlate: boolean; labelJa: string; labelEn: string }
> = {
  '9x9': {
    rows: 9,
    cols: 9,
    isPlate: false,
    labelJa: '9×9 フリーズボックス (81本)',
    labelEn: '9×9 Cryobox (81 tubes)',
  },
  '10x10': {
    rows: 10,
    cols: 10,
    isPlate: false,
    labelJa: '10×10 フリーズボックス (100本)',
    labelEn: '10×10 Cryobox (100 tubes)',
  },
  '96well': {
    rows: 8,
    cols: 12,
    isPlate: true,
    labelJa: '96ウェルプレート (8×12)',
    labelEn: '96-Well Plate (8×12)',
  },
  '384well': {
    rows: 16,
    cols: 24,
    isPlate: true,
    labelJa: '384ウェルプレート (16×24)',
    labelEn: '384-Well Plate (16×24)',
  },
  '24well': {
    rows: 4,
    cols: 6,
    isPlate: true,
    labelJa: '24ウェル (4×6)',
    labelEn: '24-Well Plate (4×6)',
  },
  '48well': {
    rows: 6,
    cols: 8,
    isPlate: true,
    labelJa: '48ウェル (6×8)',
    labelEn: '48-Well Plate (6×8)',
  },
};

export function isPlatePreset(preset: BoxFormatPreset): boolean {
  return preset === '96well' || preset === '384well' || preset === '24well' || preset === '48well';
}

export function clampBoxDim(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * Formats 0-based (row, col) back into canonical well coordinate label:
 * - 'alpha_num': A1..I9, A1..H12, A1..P24 (or zero-padded A01 if zeroPad=true)
 * - 'numeric': 1..81, 1..100
 */
export function formatWellCoordinate(
  row: number,
  col: number,
  cols: number,
  coordStyle: 'alpha_num' | 'numeric' = 'alpha_num',
  zeroPad = false
): string {
  const safeRow = Math.max(0, Math.floor(row));
  const safeCol = Math.max(0, Math.floor(col));
  const safeCols = Math.max(1, Math.floor(cols));
  if (coordStyle === 'numeric') {
    return String(safeRow * safeCols + safeCol + 1);
  }
  const rowAlpha = indexToExcelCol(safeRow);
  const colStr = zeroPad ? String(safeCol + 1).padStart(2, '0') : String(safeCol + 1);
  return `${rowAlpha}${colStr}`;
}

/**
 * Flexibly parses well coordinates into 0-based { row, col } within [0..rows-1] x [0..cols-1].
 * Accepts:
 * - Alpha-numeric: "A1", "A01", "a-1", "B_04", "C 12", "H:12", full-width "Ａ１"
 * - Explicit row/col: "Row 2 Col 3", "R2C3", "R02 C03", "2行3列", "2,3"
 * - Sequential number: "1".."81", "01", "#15"
 */
export function parseWellCoordinate(
  raw: unknown,
  rows: number,
  cols: number
): { row: number; col: number } | null {
  if (raw === null || raw === undefined) return null;
  const maxRows = Math.max(1, Math.floor(rows));
  const maxCols = Math.max(1, Math.floor(cols));

  // Normalize full-width ASCII characters (e.g. Ａ０１ -> A01)
  const norm = String(raw)
    .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, ' ')
    .trim();
  if (!norm) return null;

  // 1. Alpha-numeric pattern: A1, A01, a-1, B_04, C:12, (A, 1)
  const alphaMatch = norm.match(/^\(?([A-Za-z])\s*[-_:,/\s]?\s*(\d{1,2})\)?$/);
  if (alphaMatch) {
    const row = alphaMatch[1]!.toUpperCase().charCodeAt(0) - 65;
    const col = parseInt(alphaMatch[2]!, 10) - 1;
    if (row >= 0 && row < maxRows && col >= 0 && col < maxCols) {
      return { row, col };
    }
    return null;
  }

  // 2. Explicit Row / Col pattern: "Row 2 Col 3", "R2C3", "R02 C03", "2行3列"
  const rcMatch =
    norm.match(/^(?:row|r)\s*(\d{1,2})\s*[,;/\s_-]*\s*(?:col|column|c)\s*(\d{1,2})$/i) ||
    norm.match(/^(\d{1,2})\s*行\s*(\d{1,2})\s*列$/);
  if (rcMatch) {
    const row = parseInt(rcMatch[1]!, 10) - 1;
    const col = parseInt(rcMatch[2]!, 10) - 1;
    if (row >= 0 && row < maxRows && col >= 0 && col < maxCols) {
      return { row, col };
    }
    return null;
  }

  // 3. Coordinate pair "2,3" or "2-3"
  const pairMatch = norm.match(/^\(?(\d{1,2})\s*[,:]\s*(\d{1,2})\)?$/);
  if (pairMatch) {
    const row = parseInt(pairMatch[1]!, 10) - 1;
    const col = parseInt(pairMatch[2]!, 10) - 1;
    if (row >= 0 && row < maxRows && col >= 0 && col < maxCols) {
      return { row, col };
    }
    return null;
  }

  // 4. Sequential numeric slot: "1".."81", "05", "#15", "No.15"
  const numMatch = norm.match(/^(?:#|no\.?\s*)?(\d{1,4})$/i);
  if (numMatch) {
    const idx = parseInt(numMatch[1]!, 10) - 1;
    if (idx >= 0 && idx < maxRows * maxCols) {
      return {
        row: Math.floor(idx / maxCols),
        col: idx % maxCols,
      };
    }
    return null;
  }

  return null;
}

export function normalizeWellCoordinate(
  raw: unknown,
  rows: number,
  cols: number,
  coordStyle: 'alpha_num' | 'numeric' = 'alpha_num'
): string | null {
  const parsed = parseWellCoordinate(raw, rows, cols);
  if (!parsed) return null;
  return formatWellCoordinate(parsed.row, parsed.col, cols, coordStyle);
}

export function inspectDedicatedBoxColumns(columns: ColumnDef[]): {
  dedicatedBoxCol?: ColumnDef;
  fallbackBoxCol?: ColumnDef;
  wellPositionCol?: ColumnDef;
} {
  const nonComputed = columns.filter(c => !c.computed);

  const dedicatedBoxCol = nonComputed.find(c => {
    const k = c.key.toLowerCase();
    const n = (c.name || '').toLowerCase();
    return (
      /^(box_name|box|plate_name|plate|freezer_box|cryobox|box_id|plate_id)$/.test(k) ||
      /\b(box|plate|cryobox)\b/.test(n) ||
      n.includes('ボックス') ||
      n.includes('プレート')
    );
  });

  const fallbackBoxCol = nonComputed.find(c => {
    if (dedicatedBoxCol && c.key === dedicatedBoxCol.key) return false;
    const k = c.key.toLowerCase();
    const n = (c.name || '').toLowerCase();
    return (
      /(storage_location|storage|location|freezer|rack)/.test(k) ||
      n.includes('保管') ||
      n.includes('保存場所') ||
      n.includes('冷凍庫') ||
      n.includes('フリーザー')
    );
  });

  const wellPositionCol = nonComputed.find(c => {
    if (c.key === dedicatedBoxCol?.key || c.key === fallbackBoxCol?.key) return false;
    const k = c.key.toLowerCase();
    const n = (c.name || '').toLowerCase();
    return (
      /^(well_position|well|well_id|position|pos|coord|coordinate|slot|tube_pos)$/.test(k) ||
      /\b(well|position|coord|slot)\b/.test(n) ||
      n.includes('ウェル') ||
      n.includes('位置') ||
      n.includes('座標') ||
      n.includes('番地')
    );
  });

  return { dedicatedBoxCol, fallbackBoxCol, wellPositionCol };
}

export function autoDetectBoxColumnKeys(columns: ColumnDef[]): {
  boxColumnKey?: string;
  positionColumnKey?: string;
  labelColumnKey?: string;
  colorByColumnKey?: string;
} {
  const nonComputed = columns.filter(c => !c.computed);
  const { dedicatedBoxCol, fallbackBoxCol, wellPositionCol } = inspectDedicatedBoxColumns(columns);
  const boxColumnKey = dedicatedBoxCol?.key || fallbackBoxCol?.key;
  const positionColumnKey = wellPositionCol?.key;

  const excludedForLabel = new Set([boxColumnKey, positionColumnKey].filter(Boolean) as string[]);

  const labelCol =
    nonComputed.find(c => !excludedForLabel.has(c.key) && c.required && c.type === 'text') ||
    nonComputed.find(c => {
      if (excludedForLabel.has(c.key)) return false;
      const k = c.key.toLowerCase();
      const n = (c.name || '').toLowerCase();
      return (
        /(code|id|name|label|sample|primer|antibody|strain|title)/.test(k) ||
        /(id|名|コード|番号|サンプル|系統)/.test(n)
      );
    }) ||
    nonComputed.find(c => !excludedForLabel.has(c.key) && c.type === 'text' && c.name.trim() !== '') ||
    nonComputed.find(c => !excludedForLabel.has(c.key));

  const labelColumnKey = labelCol?.key;
  const excludedForColor = new Set(
    [boxColumnKey, positionColumnKey, labelColumnKey].filter(Boolean) as string[]
  );

  const priorityColorKeys = [
    'projects',
    'oligo_type',
    'selection_marker',
    'worked',
    'ab_type',
    'host_animal',
    'order_status',
    'genotyped',
    'transgenes',
    'applications',
    'clonality',
  ];

  let colorCol: ColumnDef | undefined;
  for (const pk of priorityColorKeys) {
    const match = nonComputed.find(c => !excludedForColor.has(c.key) && c.key.toLowerCase() === pk);
    if (match) {
      colorCol = match;
      break;
    }
  }
  if (!colorCol) {
    colorCol = nonComputed.find(
      c =>
        !excludedForColor.has(c.key) &&
        (c.type === 'select' || c.type === 'radio' || c.type === 'tags')
    );
  }

  return {
    boxColumnKey,
    positionColumnKey,
    labelColumnKey,
    colorByColumnKey: colorCol?.key,
  };
}

export function resolveBoxLayoutConfig(
  saved: Partial<BoxLayoutConfig> | undefined,
  columns: ColumnDef[]
): BoxLayoutConfig {
  const validPresets: BoxFormatPreset[] = [
    '9x9',
    '10x10',
    '96well',
    '384well',
    '24well',
    '48well',
    'custom',
  ];
  const preset: BoxFormatPreset =
    saved?.preset && validPresets.includes(saved.preset) ? saved.preset : '9x9';

  const spec = preset !== 'custom' ? BOX_PRESET_SPECS[preset] : undefined;
  const rows = spec ? spec.rows : clampBoxDim(saved?.rows, 1, 26, 9);
  const cols = spec ? spec.cols : clampBoxDim(saved?.cols, 1, 30, 9);
  const coordStyle: 'alpha_num' | 'numeric' =
    saved?.coordStyle === 'numeric' ? 'numeric' : 'alpha_num';

  const colKeySet = new Set(columns.map(c => c.key));
  const detected = autoDetectBoxColumnKeys(columns);

  const resolveKey = (
    explicitVal: string | undefined,
    hasExplicitField: boolean,
    fallbackVal: string | undefined
  ): string | undefined => {
    if (hasExplicitField) {
      if (explicitVal === '') return undefined; // user explicitly chose "(None)"
      if (explicitVal && colKeySet.has(explicitVal)) return explicitVal;
    }
    return fallbackVal && colKeySet.has(fallbackVal) ? fallbackVal : undefined;
  };

  return {
    preset,
    rows,
    cols,
    coordStyle,
    boxColumnKey: resolveKey(
      saved?.boxColumnKey,
      saved !== undefined && 'boxColumnKey' in saved,
      detected.boxColumnKey
    ),
    positionColumnKey: resolveKey(
      saved?.positionColumnKey,
      saved !== undefined && 'positionColumnKey' in saved,
      detected.positionColumnKey
    ),
    labelColumnKey: resolveKey(
      saved?.labelColumnKey,
      saved !== undefined && 'labelColumnKey' in saved,
      detected.labelColumnKey
    ),
    colorByColumnKey: resolveKey(
      saved?.colorByColumnKey,
      saved !== undefined && 'colorByColumnKey' in saved,
      detected.colorByColumnKey
    ),
    temperatureNote: typeof saved?.temperatureNote === 'string' ? saved.temperatureNote : '',
    boxNames: Array.isArray(saved?.boxNames)
      ? Array.from(new Set(saved.boxNames.map(s => String(s).trim()).filter(Boolean)))
      : [],
    defaultViewMode: saved?.defaultViewMode === 'box' ? 'box' : 'sheet',
  };
}
