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

export interface CustomDb {
  id: number;
  name: string;
  description: string;
  category: string;
  columns: ColumnDef[];
  filter_presets?: FilterPreset[];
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
