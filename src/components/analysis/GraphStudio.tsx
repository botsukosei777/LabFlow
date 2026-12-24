import React, { useState, useMemo, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BarChart3,
  LineChart as LineChartIcon,
  ScatterChart,
  BoxSelect,
  Download,
  FileCode,
  BookOpen,
  Presentation,
  Copy,
  Check,
  Plus,
  Trash2,
  Database,
  Sparkles,
  RefreshCw,
  Sliders,
  Table as TableIcon,
  Dna,
  AlertCircle,
  ClipboardPaste,
} from 'lucide-react';
import { api } from '../../api/client';
import {
  StatTestType,
  ErrorBarType,
  RawGroupInput,
  GroupSummary,
  PairwiseComparison,
  XYPoint,
  QpcrRowInput,
  runStatisticalTest,
  computeLinearRegression,
  computeQpcrDdCt,
  computeGroupSummary,
  formatPValue,
} from './statsEngine';

export interface GraphStudioProps {
  onInsertToSlide?: (payload: { dataUrl: string; aspect: number; title?: string }) => void;
}

type InputMode = 'groups' | 'qpcr' | 'xy' | 'custom_db';
type ChartType = 'bar_jitter' | 'box_jitter' | 'line_mean' | 'xy_scatter';
type SigOverlayMode = 'letters' | 'brackets_stars' | 'brackets_p' | 'none';
type PaletteId = 'okabe_ito' | 'nature_gray' | 'plant_emerald' | 'cobalt_classic' | 'pastel';
type FontId = 'Arial' | 'Helvetica' | 'Times New Roman' | 'IBM Plex Sans';

interface GroupColumnState {
  id: string;
  name: string;
  cells: string[];
}

interface QpcrRowState {
  id: string;
  group: string;
  sample: string;
  targetCt: string;
  refCt: string;
}

interface XYRowState {
  id: string;
  x: string;
  y: string;
  label: string;
}

const SVG_WIDTH = 680;
const SVG_HEIGHT = 460;

const PALETTES: Record<PaletteId, { labelJa: string; labelEn: string; colors: string[] }> = {
  okabe_ito: {
    labelJa: 'Okabe-Ito (色覚多様性対応・論文推奨)',
    labelEn: 'Okabe-Ito (Colorblind-Safe Standard)',
    colors: ['#0072B2', '#E69F00', '#009E73', '#D55E00', '#56B4E9', '#CC79A7', '#F0E442', '#525252'],
  },
  nature_gray: {
    labelJa: 'Nature / Cell グレースケール',
    labelEn: 'Nature / Cell Grayscale',
    colors: ['#262626', '#666666', '#A3A3A3', '#D4D4D4', '#404040', '#858585', '#BDBDBD', '#525252'],
  },
  plant_emerald: {
    labelJa: 'Plant Emerald (植物科学)',
    labelEn: 'Plant Emerald',
    colors: ['#065F46', '#10B981', '#6EE7B7', '#0F766E', '#65A30D', '#15803D', '#34D399', '#A7F3D0'],
  },
  cobalt_classic: {
    labelJa: 'Cobalt Classic (ブルー系)',
    labelEn: 'Cobalt Classic',
    colors: ['#1E3A8A', '#2563EB', '#60A5FA', '#0284C7', '#0EA5E9', '#1D4ED8', '#93C5FD', '#38BDF8'],
  },
  pastel: {
    labelJa: 'Soft Pastel (淡色・ドット強調)',
    labelEn: 'Soft Pastel',
    colors: ['#93C5FD', '#FDBA74', '#86EFAC', '#FDA4AF', '#FDE047', '#5EEAD4', '#CBD5E1', '#FCA5A5'],
  },
};

const FONT_FAMILIES: Record<FontId, string> = {
  Arial: 'Arial, Helvetica, sans-serif',
  Helvetica: 'Helvetica, Arial, sans-serif',
  'Times New Roman': "'Times New Roman', Times, serif",
  'IBM Plex Sans': "'IBM Plex Sans', 'Segoe UI', Arial, sans-serif",
};

// ============================================================================
// Sample Datasets (1-Click Demos)
// ============================================================================

function buildArabidopsisSample(): GroupColumnState[] {
  return [
    { id: 'g1', name: 'Col-0', cells: ['42.4', '44.1', '43.0', '41.6', '43.8', '42.9', '', ''] },
    { id: 'g2', name: 'mutant-1', cells: ['24.8', '26.3', '25.1', '23.7', '25.6', '24.5', '', ''] },
    { id: 'g3', name: 'mutant-2', cells: ['26.4', '25.2', '27.1', '24.9', '26.7', '25.8', '', ''] },
    { id: 'g4', name: 'OE-1', cells: ['56.8', '58.4', '55.7', '57.6', '59.2', '57.3', '', ''] },
  ];
}

function buildTwoGroupSample(): GroupColumnState[] {
  return [
    { id: 'g1', name: 'Vehicle (DMSO)', cells: ['100.2', '96.5', '104.1', '98.8', '102.4', '97.9', '101.5', ''] },
    { id: 'g2', name: 'Compound A (10 μM)', cells: ['44.6', '39.8', '48.2', '42.1', '46.5', '41.0', '43.9', ''] },
  ];
}

function buildQpcrSample(): QpcrRowState[] {
  return [
    { id: 'q1', group: 'Mock (0h)', sample: 'Rep1', targetCt: '26.42', refCt: '18.12' },
    { id: 'q2', group: 'Mock (0h)', sample: 'Rep2', targetCt: '26.18', refCt: '18.04' },
    { id: 'q3', group: 'Mock (0h)', sample: 'Rep3', targetCt: '26.55', refCt: '18.19' },
    { id: 'q4', group: 'Mock (0h)', sample: 'Rep4', targetCt: '26.30', refCt: '18.08' },
    { id: 'q5', group: 'ABA 1h', sample: 'Rep1', targetCt: '24.35', refCt: '18.10' },
    { id: 'q6', group: 'ABA 1h', sample: 'Rep2', targetCt: '24.52', refCt: '18.16' },
    { id: 'q7', group: 'ABA 1h', sample: 'Rep3', targetCt: '24.18', refCt: '18.02' },
    { id: 'q8', group: 'ABA 1h', sample: 'Rep4', targetCt: '24.40', refCt: '18.11' },
    { id: 'q9', group: 'ABA 3h', sample: 'Rep1', targetCt: '22.84', refCt: '18.14' },
    { id: 'q10', group: 'ABA 3h', sample: 'Rep2', targetCt: '23.02', refCt: '18.20' },
    { id: 'q11', group: 'ABA 3h', sample: 'Rep3', targetCt: '22.71', refCt: '18.05' },
    { id: 'q12', group: 'ABA 3h', sample: 'Rep4', targetCt: '22.90', refCt: '18.12' },
    { id: 'q13', group: 'ABA 6h', sample: 'Rep1', targetCt: '23.10', refCt: '18.15' },
    { id: 'q14', group: 'ABA 6h', sample: 'Rep2', targetCt: '22.95', refCt: '18.09' },
    { id: 'q15', group: 'ABA 6h', sample: 'Rep3', targetCt: '23.22', refCt: '18.18' },
    { id: 'q16', group: 'ABA 6h', sample: 'Rep4', targetCt: '23.05', refCt: '18.11' },
  ];
}

function buildXYSample(): XYRowState[] {
  return [
    { id: 'xy1', x: '0.0', y: '0.028', label: 'Std 0' },
    { id: 'xy2', x: '0.2', y: '0.185', label: 'Std 0.2' },
    { id: 'xy3', x: '0.4', y: '0.352', label: 'Std 0.4' },
    { id: 'xy4', x: '0.6', y: '0.508', label: 'Std 0.6' },
    { id: 'xy5', x: '0.8', y: '0.681', label: 'Std 0.8' },
    { id: 'xy6', x: '1.0', y: '0.834', label: 'Std 1.0' },
    { id: 'xy7', x: '1.2', y: '0.992', label: 'Std 1.2' },
    { id: 'xy8', x: '1.5', y: '1.248', label: 'Std 1.5' },
    { id: 'xy9', x: '2.0', y: '1.645', label: 'Std 2.0' },
    { id: 'xy10', x: '', y: '', label: '' },
  ];
}

// ============================================================================
// Axis Tick & Deterministic Jitter Helpers
// ============================================================================

function computeNiceTicks(minVal: number, maxVal: number, targetCount = 5): { min: number; max: number; ticks: number[]; step: number } {
  let lo = Number.isFinite(minVal) ? minVal : 0;
  let hi = Number.isFinite(maxVal) ? maxVal : 10;
  if (hi < lo) {
    const tmp = lo;
    lo = hi;
    hi = tmp;
  }
  if (hi - lo < 1e-12) {
    if (lo === 0) {
      hi = 1;
    } else if (lo > 0) {
      lo = 0;
      hi = hi * 1.2;
    } else {
      hi = 0;
      lo = lo * 1.2;
    }
  }

  const rawSpan = hi - lo;
  const roughStep = rawSpan / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;

  let niceNorm = 1;
  if (norm <= 1.2) niceNorm = 1;
  else if (norm <= 2.2) niceNorm = 2;
  else if (norm <= 3.0) niceNorm = 2.5;
  else if (norm <= 6.0) niceNorm = 5;
  else niceNorm = 10;

  const step = niceNorm * mag;
  const niceMin = Math.floor(lo / step + 1e-9) * step;
  const niceMax = Math.ceil(hi / step - 1e-9) * step;

  const ticks: number[] = [];
  const count = Math.min(20, Math.round((niceMax - niceMin) / step));
  for (let i = 0; i <= count; i++) {
    const val = Number((niceMin + i * step).toPrecision(12));
    ticks.push(Object.is(val, -0) ? 0 : val);
  }
  return {
    min: ticks[0] ?? niceMin,
    max: ticks[ticks.length - 1] ?? niceMax,
    ticks,
    step,
  };
}

function formatTickNumber(val: number, step: number): string {
  if (val === 0) return '0';
  const absV = Math.abs(val);
  if (absV >= 1e5 || (absV > 0 && absV < 1e-3)) {
    return val.toExponential(1);
  }
  if (step >= 1 && Math.abs(val - Math.round(val)) < 1e-8) {
    return String(Math.round(val));
  }
  const decimals = Math.max(0, Math.min(5, -Math.floor(Math.log10(step)) + (step % 1 !== 0 ? 1 : 0)));
  return Number(val.toFixed(decimals)).toString();
}

/**
 * Deterministic quasi-random jitter in [-1, 1] so replicate points never jump on re-render.
 */
function deterministicJitter(groupIdx: number, ptIdx: number, totalPts: number): number {
  if (totalPts <= 1) return 0;
  // Golden-ratio Halton-like sequence seeded by group and replicate index
  const phi = 0.6180339887498949;
  const u = ((ptIdx + 1) * phi + groupIdx * 0.27182818) % 1;
  return (u * 2 - 1);
}

function parseTableClipboard(text: string): string[][] {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line, idx, arr) => !(idx === arr.length - 1 && line.trim() === ''));
  const hasTabs = lines.some((l) => l.includes('\t'));
  return lines.map((line) =>
    hasTabs ? line.split('\t').map((c) => c.trim()) : line.split(',').map((c) => c.trim())
  );
}

function getErrorHalfSpan(g: GroupSummary, errType: ErrorBarType): number {
  if (errType === 'sd') return g.sd;
  if (errType === 'sem') return g.sem;
  if (errType === 'ci95') return g.ci95;
  return 0;
}

// ============================================================================
// Main Component: GraphStudio
// ============================================================================

export default function GraphStudio({ onInsertToSlide }: GraphStudioProps) {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en') ?? false;

  // Right-column panel tab: 'data' | 'style'
  const [rightTab, setRightTab] = useState<'data' | 'style'>('data');

  // Input Mode & Chart Type
  const [inputMode, setInputMode] = useState<InputMode>('groups');
  const [chartType, setChartType] = useState<ChartType>('bar_jitter');

  // Group Columns Data (Default: Arabidopsis 4-group ANOVA + Tukey demo)
  const [groupCols, setGroupCols] = useState<GroupColumnState[]>(() => buildArabidopsisSample());
  const [bulkPasteOpen, setBulkPasteOpen] = useState(false);
  const [bulkPasteText, setBulkPasteText] = useState('');
  const [bulkHasHeader, setBulkHasHeader] = useState(true);

  // RT-qPCR Data
  const [qpcrRows, setQpcrRows] = useState<QpcrRowState[]>(() => buildQpcrSample());
  const [qpcrControlGroup, setQpcrControlGroup] = useState<string>('Mock (0h)');
  const [qpcrTargetGene, setQpcrTargetGene] = useState<string>('AtDREB2A');
  const [qpcrRefGene, setQpcrRefGene] = useState<string>('AtACT2');
  const [qpcrBulkOpen, setQpcrBulkOpen] = useState(false);
  const [qpcrBulkText, setQpcrBulkText] = useState('');

  // X-Y Scatter Data
  const [xyRows, setXyRows] = useState<XYRowState[]>(() => buildXYSample());

  // Custom Databases State
  const [customDbs, setCustomDbs] = useState<any[]>([]);
  const [dbLoading, setDbLoading] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [selectedDbId, setSelectedDbId] = useState<string>('');
  const [dbItems, setDbItems] = useState<any[]>([]);
  const [dbItemsLoading, setDbItemsLoading] = useState(false);
  const [dbImportTarget, setDbImportTarget] = useState<'grouped' | 'xy'>('grouped');
  const [dbGroupCol, setDbGroupCol] = useState<string>('');
  const [dbValueCol, setDbValueCol] = useState<string>('');
  const [dbXCol, setDbXCol] = useState<string>('');
  const [dbYCol, setDbYCol] = useState<string>('');
  const [dbLabelCol, setDbLabelCol] = useState<string>('');

  // Statistical Test Controls
  const [statTest, setStatTest] = useState<StatTestType>('anova_tukey');
  const [controlGroupForDunnett, setControlGroupForDunnett] = useState<string>('Col-0');
  const [pairGroupA, setPairGroupA] = useState<string>('Col-0');
  const [pairGroupB, setPairGroupB] = useState<string>('mutant-1');
  const [sigOverlay, setSigOverlay] = useState<SigOverlayMode>('letters');
  const [showNsBrackets, setShowNsBrackets] = useState<boolean>(false);

  // Publication Styling State
  const [chartTitle, setChartTitle] = useState<string>(
    isEn ? 'Primary Root Length (7 DAG)' : 'シロイヌナズナ主根長 (播種後7日)'
  );
  const [xAxisLabel, setXAxisLabel] = useState<string>(isEn ? 'Genotype' : '系統 (Genotype)');
  const [yAxisLabel, setYAxisLabel] = useState<string>(
    isEn ? 'Primary Root Length (mm)' : '主根長 (mm)'
  );
  const [xLabelRotation, setXLabelRotation] = useState<0 | -30 | -45>(0);
  const [yMinManual, setYMinManual] = useState<string>('');
  const [yMaxManual, setYMaxManual] = useState<string>('');
  const [xMinManual, setXMinManual] = useState<string>('');
  const [xMaxManual, setXMaxManual] = useState<string>('');
  const [startYAtZero, setStartYAtZero] = useState<boolean>(true);
  const [errorBarType, setErrorBarType] = useState<ErrorBarType>('sd');
  const [fontFamily, setFontFamily] = useState<FontId>('Arial');
  const [baseFontSize, setBaseFontSize] = useState<number>(13);
  const [paletteId, setPaletteId] = useState<PaletteId>('okabe_ito');
  const [barWidthRatio, setBarWidthRatio] = useState<number>(0.56);
  const [showReplicateDots, setShowReplicateDots] = useState<boolean>(true);
  const [dotRadius, setDotRadius] = useState<number>(4.2);
  const [dotOpacity, setDotOpacity] = useState<number>(0.85);
  const [jitterSpan, setJitterSpan] = useState<number>(0.22);
  const [canvasBg, setCanvasBg] = useState<'white' | 'transparent'>('white');
  const [showGridlines, setShowGridlines] = useState<boolean>(true);
  const [boxFrame, setBoxFrame] = useState<boolean>(false);
  const [showCiBand, setShowCiBand] = useState<boolean>(true);
  const [showRegAnnotation, setShowRegAnnotation] = useState<boolean>(true);

  // Feedback / Toast State
  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [copiedStats, setCopiedStats] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    setToastMsg({ type, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 4200);
  }, []);

  // ==========================================================================
  // Derived Statistical Data
  // ==========================================================================

  const qpcrComputed = useMemo(() => {
    const parsed: QpcrRowInput[] = qpcrRows
      .map((r) => ({
        id: r.id,
        group: r.group.trim(),
        sample: r.sample.trim(),
        targetCt: parseFloat(r.targetCt),
        refCt: parseFloat(r.refCt),
      }))
      .filter((r) => r.group.length > 0 && Number.isFinite(r.targetCt) && Number.isFinite(r.refCt));
    return computeQpcrDdCt(parsed, qpcrControlGroup);
  }, [qpcrRows, qpcrControlGroup]);

  const activeRawGroups: RawGroupInput[] = useMemo(() => {
    if (inputMode === 'qpcr') {
      return qpcrComputed.groups;
    }
    return groupCols.map((col) => ({
      name: col.name.trim() || 'Group',
      values: col.cells
        .map((c) => parseFloat(c.trim()))
        .filter((v) => Number.isFinite(v)),
    }));
  }, [inputMode, qpcrComputed.groups, groupCols]);

  const activeGroupSummaries: GroupSummary[] = useMemo(
    () => activeRawGroups.map((g) => computeGroupSummary(g.name, g.values)).filter((g) => g.n > 0),
    [activeRawGroups]
  );

  // Always compute Tukey letters alongside the selected test so 'letters' overlay is always ready
  const tukeyResult = useMemo(() => {
    if (activeRawGroups.filter((g) => g.values.length > 0).length < 2) return null;
    return runStatisticalTest(activeRawGroups, 'anova_tukey');
  }, [activeRawGroups]);

  const statResult = useMemo(() => {
    const effectiveControl =
      inputMode === 'qpcr' ? qpcrComputed.controlGroup : controlGroupForDunnett;
    return runStatisticalTest(activeRawGroups, statTest, {
      controlGroup: effectiveControl,
      pairGroups: [pairGroupA, pairGroupB],
    });
  }, [activeRawGroups, statTest, inputMode, qpcrComputed.controlGroup, controlGroupForDunnett, pairGroupA, pairGroupB]);

  const activeXYPoints: XYPoint[] = useMemo(() => {
    return xyRows
      .map((r) => ({
        x: parseFloat(r.x),
        y: parseFloat(r.y),
        label: r.label.trim() || undefined,
      }))
      .filter((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y));
  }, [xyRows]);

  const regressionResult = useMemo(() => computeLinearRegression(activeXYPoints), [activeXYPoints]);

  // ==========================================================================
  // Sample Dataset Quick Loaders
  // ==========================================================================

  const loadSampleDataset = (preset: 'arabidopsis' | 'qpcr' | 'twogroup' | 'xy') => {
    setYMinManual('');
    setYMaxManual('');
    setXMinManual('');
    setXMaxManual('');
    if (preset === 'arabidopsis') {
      setGroupCols(buildArabidopsisSample());
      setInputMode('groups');
      setChartType('bar_jitter');
      setStatTest('anova_tukey');
      setSigOverlay('letters');
      setErrorBarType('sd');
      setStartYAtZero(true);
      setChartTitle(isEn ? 'Arabidopsis Primary Root Length (7 DAG)' : 'シロイヌナズナ主根長 (播種後7日)');
      setXAxisLabel(isEn ? 'Genotype' : '系統 (Genotype)');
      setYAxisLabel(isEn ? 'Primary Root Length (mm)' : '主根長 (mm)');
      showToast('info', isEn ? 'Loaded 4-group Arabidopsis ANOVA + Tukey sample.' : 'シロイヌナズナ4群比較 (ANOVA + Tukey a,b,c) サンプルを読み込みました。');
    } else if (preset === 'qpcr') {
      setQpcrRows(buildQpcrSample());
      setQpcrControlGroup('Mock (0h)');
      setQpcrTargetGene('AtDREB2A');
      setQpcrRefGene('AtACT2');
      setInputMode('qpcr');
      setChartType('bar_jitter');
      setStatTest('anova_tukey');
      setSigOverlay('letters');
      setErrorBarType('sd');
      setStartYAtZero(true);
      setChartTitle(isEn ? 'RT-qPCR Relative Expression of AtDREB2A' : 'AtDREB2A 相対発現量 (RT-qPCR ΔΔCt)');
      setXAxisLabel(isEn ? 'Treatment' : '処理条件 (Treatment)');
      setYAxisLabel(isEn ? 'Relative Expression (2^-ΔΔCt)' : '相対発現量 (2^-ΔΔCt)');
      showToast('info', isEn ? 'Loaded RT-qPCR ΔΔCt sample dataset.' : 'RT-qPCR (ΔΔCt) 発現解析サンプルを読み込みました。');
    } else if (preset === 'twogroup') {
      setGroupCols(buildTwoGroupSample());
      setInputMode('groups');
      setChartType('bar_jitter');
      setStatTest('welch_t');
      setPairGroupA('Vehicle (DMSO)');
      setPairGroupB('Compound A (10 μM)');
      setSigOverlay('brackets_stars');
      setErrorBarType('sd');
      setStartYAtZero(true);
      setChartTitle(isEn ? 'Cell Viability Assay (24 h)' : '化合物A処理による細胞生存率 (24時間)');
      setXAxisLabel(isEn ? 'Condition' : '処理群');
      setYAxisLabel(isEn ? 'Relative Viability (%)' : '相対生存率 (%)');
      showToast('info', isEn ? "Loaded 2-group Welch's t-test sample." : '2群比較 (Welchのt検定) サンプルを読み込みました。');
    } else if (preset === 'xy') {
      setXyRows(buildXYSample());
      setInputMode('xy');
      setChartType('xy_scatter');
      setStartYAtZero(true);
      setChartTitle(isEn ? 'Bradford Protein Assay Standard Curve' : 'Bradford法 タンパク質検量線');
      setXAxisLabel(isEn ? 'BSA Concentration (mg/mL)' : 'BSA 濃度 (mg/mL)');
      setYAxisLabel(isEn ? 'Absorbance (OD 595 nm)' : '吸光度 (OD 595 nm)');
      showToast('info', isEn ? 'Loaded X-Y scatter & linear regression sample.' : 'X-Y散布図・線形回帰サンプルを読み込みました。');
    }
  };

  // ==========================================================================
  // Custom DB Fetching & Import
  // ==========================================================================

  const fetchCustomDatabases = useCallback(async () => {
    setDbLoading(true);
    setDbError(null);
    try {
      const list = await api.get<any[]>('/custom-databases');
      setCustomDbs(Array.isArray(list) ? list : []);
      if (Array.isArray(list) && list.length > 0 && !selectedDbId) {
        setSelectedDbId(String(list[0].id));
      }
    } catch (err: any) {
      setDbError(
        isEn
          ? `Could not load custom databases: ${err?.message || 'Offline'}`
          : `カスタムDBの取得に失敗しました: ${err?.message || 'オフライン'}`
      );
    } finally {
      setDbLoading(false);
    }
  }, [isEn, selectedDbId]);

  const fetchDbItems = useCallback(
    async (dbId: string) => {
      if (!dbId) {
        setDbItems([]);
        return;
      }
      setDbItemsLoading(true);
      try {
        const items = await api.get<any[]>(`/custom-databases/${dbId}/items`);
        const safeItems = Array.isArray(items) ? items : [];
        setDbItems(safeItems);

        const dbDef = customDbs.find((d) => String(d.id) === String(dbId));
        const cols: Array<{ key: string; name: string; type?: string }> = dbDef?.columns || [];
        const catCol = cols.find((c) => c.type !== 'number') || cols[0];
        const numCols = cols.filter((c) => c.type === 'number');
        const firstNum = numCols[0] || cols[1] || cols[0];
        const secondNum = numCols[1] || cols[2] || firstNum;

        if (catCol) setDbGroupCol(catCol.key);
        if (firstNum) {
          setDbValueCol(firstNum.key);
          setDbXCol(firstNum.key);
        }
        if (secondNum) setDbYCol(secondNum.key);
        if (catCol) setDbLabelCol(catCol.key);
      } catch (err: any) {
        showToast(
          'error',
          isEn ? `Failed to load DB items: ${err?.message}` : `DBレコードの取得に失敗しました: ${err?.message}`
        );
      } finally {
        setDbItemsLoading(false);
      }
    },
    [customDbs, isEn, showToast]
  );

  // Trigger DB items fetch when selectedDbId changes while in custom_db mode
  React.useEffect(() => {
    if (inputMode === 'custom_db') {
      if (customDbs.length === 0 && !dbLoading && !dbError) {
        fetchCustomDatabases();
      }
    }
  }, [inputMode, customDbs.length, dbLoading, dbError, fetchCustomDatabases]);

  React.useEffect(() => {
    if (inputMode === 'custom_db' && selectedDbId) {
      fetchDbItems(selectedDbId);
    }
  }, [inputMode, selectedDbId, fetchDbItems]);

  const availableDbColumns = useMemo(() => {
    const dbDef = customDbs.find((d) => String(d.id) === String(selectedDbId));
    const schemaCols: Array<{ key: string; name: string; type?: string }> = Array.isArray(dbDef?.columns)
      ? dbDef.columns
      : [];
    const map = new Map<string, { key: string; name: string; type?: string }>();
    for (const c of schemaCols) {
      map.set(c.key, c);
    }
    for (const item of dbItems) {
      if (item?.data && typeof item.data === 'object') {
        for (const k of Object.keys(item.data)) {
          if (!map.has(k)) {
            map.set(k, { key: k, name: k });
          }
        }
      }
    }
    return Array.from(map.values());
  }, [customDbs, selectedDbId, dbItems]);

  const handleImportFromCustomDb = () => {
    if (dbItems.length === 0) {
      showToast('error', isEn ? 'Selected database has no records.' : '選択されたデータベースにレコードがありません。');
      return;
    }
    const dbDef = customDbs.find((d) => String(d.id) === String(selectedDbId));

    if (dbImportTarget === 'grouped') {
      if (!dbGroupCol || !dbValueCol) {
        showToast('error', isEn ? 'Select both category and numeric columns.' : 'グループ列と数値列を選択してください。');
        return;
      }
      const grouped = new Map<string, string[]>();
      for (const item of dbItems) {
        const rawCat = item?.data?.[dbGroupCol];
        const rawVal = item?.data?.[dbValueCol];
        const catStr = Array.isArray(rawCat)
          ? rawCat.join(', ')
          : rawCat !== undefined && rawCat !== null
          ? String(rawCat).trim()
          : '';
        const numVal = typeof rawVal === 'number' ? rawVal : parseFloat(String(rawVal ?? '').trim());
        if (!catStr || !Number.isFinite(numVal)) continue;
        if (!grouped.has(catStr)) grouped.set(catStr, []);
        grouped.get(catStr)!.push(String(numVal));
      }

      const entries = Array.from(grouped.entries()).slice(0, 16);
      if (entries.length === 0) {
        showToast(
          'error',
          isEn
            ? 'No valid numeric values found in the chosen column.'
            : '選択された列に有効な数値データが見つかりませんでした。'
        );
        return;
      }

      const maxLen = Math.max(6, ...entries.map(([, vals]) => vals.length + 1));
      const newCols: GroupColumnState[] = entries.map(([gName, vals], idx) => {
        const padded = [...vals];
        while (padded.length < maxLen) padded.push('');
        return {
          id: `db-g-${Date.now()}-${idx}`,
          name: gName,
          cells: padded,
        };
      });

      const gColLabel = availableDbColumns.find((c) => c.key === dbGroupCol)?.name || dbGroupCol;
      const vColLabel = availableDbColumns.find((c) => c.key === dbValueCol)?.name || dbValueCol;

      setGroupCols(newCols);
      setInputMode('groups');
      if (chartType === 'xy_scatter') setChartType('bar_jitter');
      setStatTest(newCols.length >= 3 ? 'anova_tukey' : 'welch_t');
      setSigOverlay(newCols.length >= 3 ? 'letters' : 'brackets_stars');
      setChartTitle(`${dbDef?.name || 'Custom DB'}: ${vColLabel}`);
      setXAxisLabel(gColLabel);
      setYAxisLabel(vColLabel);
      showToast(
        'success',
        isEn
          ? `Imported ${newCols.length} groups from "${dbDef?.name}".`
          : `「${dbDef?.name}」から ${newCols.length} グループのデータを読み込みました。`
      );
    } else {
      if (!dbXCol || !dbYCol) {
        showToast('error', isEn ? 'Select both X and Y numeric columns.' : 'X軸列とY軸列を選択してください。');
        return;
      }
      const pts: XYRowState[] = [];
      dbItems.forEach((item, idx) => {
        const xv = parseFloat(String(item?.data?.[dbXCol] ?? '').trim());
        const yv = parseFloat(String(item?.data?.[dbYCol] ?? '').trim());
        const lbl = dbLabelCol ? String(item?.data?.[dbLabelCol] ?? '').trim() : '';
        if (Number.isFinite(xv) && Number.isFinite(yv)) {
          pts.push({
            id: `db-xy-${Date.now()}-${idx}`,
            x: String(xv),
            y: String(yv),
            label: lbl,
          });
        }
      });
      if (pts.length < 2) {
        showToast(
          'error',
          isEn ? 'Need at least 2 numeric (X, Y) rows.' : '有効な (X, Y) 数値ペアが2件以上必要です。'
        );
        return;
      }
      pts.push({ id: `db-xy-empty-${Date.now()}`, x: '', y: '', label: '' });
      const xColLabel = availableDbColumns.find((c) => c.key === dbXCol)?.name || dbXCol;
      const yColLabel = availableDbColumns.find((c) => c.key === dbYCol)?.name || dbYCol;
      setXyRows(pts);
      setInputMode('xy');
      setChartType('xy_scatter');
      setChartTitle(`${dbDef?.name || 'Custom DB'}: ${yColLabel} vs ${xColLabel}`);
      setXAxisLabel(xColLabel);
      setYAxisLabel(yColLabel);
      showToast(
        'success',
        isEn
          ? `Imported ${pts.length - 1} X-Y points from "${dbDef?.name}".`
          : `「${dbDef?.name}」から ${pts.length - 1} 件の X-Y データを読み込みました。`
      );
    }
  };

  // ==========================================================================
  // Spreadsheet Editing & Excel/CSV Paste Handlers
  // ==========================================================================

  const maxGroupRows = useMemo(
    () => Math.max(6, ...groupCols.map((c) => c.cells.length)),
    [groupCols]
  );

  const handleGroupCellChange = (colIdx: number, rowIdx: number, val: string) => {
    setGroupCols((prev) =>
      prev.map((col, cI) => {
        if (cI !== colIdx) return col;
        const nextCells = [...col.cells];
        while (nextCells.length <= rowIdx) nextCells.push('');
        nextCells[rowIdx] = val;
        // Auto-append trailing blank row when typing in the last row
        if (rowIdx === nextCells.length - 1 && val.trim() !== '') {
          nextCells.push('');
        }
        return { ...col, cells: nextCells };
      })
    );
  };

  const handleGroupCellPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    startColIdx: number,
    startRowIdx: number
  ) => {
    const clip = e.clipboardData.getData('text');
    if (!clip || (!clip.includes('\t') && !clip.includes('\n') && !clip.includes('\r'))) {
      return; // Normal single-value paste
    }
    e.preventDefault();
    const matrix = parseTableClipboard(clip);
    if (matrix.length === 0) return;

    // Detect if first row is non-numeric headers when pasting at row 0
    const firstRowHasHeader =
      startRowIdx === 0 &&
      matrix.length >= 2 &&
      matrix[0].some((cell) => cell !== '' && Number.isNaN(Number(cell))) &&
      matrix[1].some((cell) => cell !== '' && !Number.isNaN(Number(cell)));

    setGroupCols((prev) => {
      const neededCols = Math.min(16, Math.max(prev.length, startColIdx + Math.max(...matrix.map((r) => r.length))));
      const nextCols: GroupColumnState[] = prev.map((c) => ({ ...c, cells: [...c.cells] }));
      while (nextCols.length < neededCols) {
        nextCols.push({
          id: `g-${Date.now()}-${nextCols.length}`,
          name: `Group ${nextCols.length + 1}`,
          cells: Array(maxGroupRows).fill(''),
        });
      }

      let dataRows = matrix;
      if (firstRowHasHeader) {
        matrix[0].forEach((hdr, offset) => {
          const targetCol = startColIdx + offset;
          if (targetCol < 16 && hdr) {
            nextCols[targetCol].name = hdr;
          }
        });
        dataRows = matrix.slice(1);
      }

      dataRows.forEach((rowVals, rOffset) => {
        const targetRow = startRowIdx + rOffset;
        rowVals.forEach((cellVal, cOffset) => {
          const targetCol = startColIdx + cOffset;
          if (targetCol >= 16) return;
          while (nextCols[targetCol].cells.length <= targetRow + 1) {
            nextCols[targetCol].cells.push('');
          }
          nextCols[targetCol].cells[targetRow] = cellVal;
        });
      });

      return nextCols;
    });
    showToast(
      'success',
      isEn ? 'Pasted table cells from clipboard.' : 'クリップボードから表データを貼り付けました。'
    );
  };

  const applyBulkGroupPaste = () => {
    const matrix = parseTableClipboard(bulkPasteText);
    if (matrix.length === 0) return;
    const colCount = Math.min(16, Math.max(1, ...matrix.map((r) => r.length)));
    const headers = bulkHasHeader
      ? Array.from({ length: colCount }, (_, i) => matrix[0]?.[i] || `Group ${i + 1}`)
      : Array.from({ length: colCount }, (_, i) => groupCols[i]?.name || `Group ${i + 1}`);
    const body = bulkHasHeader ? matrix.slice(1) : matrix;
    const rowLen = Math.max(6, body.length + 1);

    const newCols: GroupColumnState[] = headers.map((h, cIdx) => {
      const cells = Array.from({ length: rowLen }, (_, rIdx) => body[rIdx]?.[cIdx] ?? '');
      return {
        id: `g-bulk-${Date.now()}-${cIdx}`,
        name: h,
        cells,
      };
    });
    setGroupCols(newCols);
    setBulkPasteOpen(false);
    setBulkPasteText('');
    showToast('success', isEn ? 'Applied bulk pasted table.' : '一括貼り付けデータを表に反映しました。');
  };

  const handleAddGroupColumn = () => {
    if (groupCols.length >= 16) {
      showToast('info', isEn ? 'Maximum of 16 groups reached.' : 'グループ列は最大16群まで追加できます。');
      return;
    }
    setGroupCols((prev) => [
      ...prev,
      {
        id: `g-${Date.now()}`,
        name: `Group ${prev.length + 1}`,
        cells: Array(maxGroupRows).fill(''),
      },
    ]);
  };

  const handleRemoveGroupColumn = (idx: number) => {
    if (groupCols.length <= 2) {
      showToast('info', isEn ? 'At least 2 groups are kept in the table.' : '比較のため最低2列を維持します。');
      return;
    }
    setGroupCols((prev) => prev.filter((_, i) => i !== idx));
  };

  // qPCR table paste handler
  const handleQpcrPaste = (e: React.ClipboardEvent<HTMLInputElement>, startIdx: number) => {
    const clip = e.clipboardData.getData('text');
    if (!clip || (!clip.includes('\t') && !clip.includes('\n'))) return;
    e.preventDefault();
    const matrix = parseTableClipboard(clip);
    if (matrix.length === 0) return;

    const firstIsHeader =
      matrix.length >= 2 &&
      matrix[0].some((c) => /ct|group|sample/i.test(c)) &&
      matrix[1].some((c) => !Number.isNaN(parseFloat(c)));
    const rowsToApply = firstIsHeader ? matrix.slice(1) : matrix;

    setQpcrRows((prev) => {
      const next = [...prev];
      rowsToApply.forEach((cols, offset) => {
        const idx = startIdx + offset;
        const rowObj: QpcrRowState =
          cols.length >= 4
            ? {
                id: next[idx]?.id || `qp-${Date.now()}-${idx}`,
                group: cols[0] || '',
                sample: cols[1] || '',
                targetCt: cols[2] || '',
                refCt: cols[3] || '',
              }
            : {
                id: next[idx]?.id || `qp-${Date.now()}-${idx}`,
                group: cols[0] || '',
                sample: `Rep${idx + 1}`,
                targetCt: cols[1] || '',
                refCt: cols[2] || '',
              };
        if (idx < next.length) next[idx] = rowObj;
        else next.push(rowObj);
      });
      return next;
    });
    showToast('success', isEn ? 'Pasted RT-qPCR Ct rows.' : 'RT-qPCR Ctデータを貼り付けました。');
  };

  const applyQpcrBulkPaste = () => {
    const matrix = parseTableClipboard(qpcrBulkText);
    if (matrix.length === 0) return;
    const firstIsHeader =
      matrix.length >= 2 &&
      matrix[0].some((c) => Number.isNaN(parseFloat(c))) &&
      matrix[1].some((c) => !Number.isNaN(parseFloat(c)) && matrix[0].some((h) => /ct|target|ref/i.test(h)));
    const body = firstIsHeader ? matrix.slice(1) : matrix;
    const parsed: QpcrRowState[] = body.map((cols, idx) =>
      cols.length >= 4
        ? {
            id: `qp-b-${Date.now()}-${idx}`,
            group: cols[0] || 'Group1',
            sample: cols[1] || `Rep${idx + 1}`,
            targetCt: cols[2] || '',
            refCt: cols[3] || '',
          }
        : {
            id: `qp-b-${Date.now()}-${idx}`,
            group: cols[0] || 'Group1',
            sample: `Rep${idx + 1}`,
            targetCt: cols[1] || '',
            refCt: cols[2] || '',
          }
    );
    if (parsed.length > 0) {
      setQpcrRows(parsed);
      setQpcrControlGroup(parsed[0].group);
      setQpcrBulkOpen(false);
      setQpcrBulkText('');
      showToast('success', isEn ? 'Applied RT-qPCR table.' : 'RT-qPCRデータを反映しました。');
    }
  };

  // X-Y table paste handler
  const handleXYPaste = (e: React.ClipboardEvent<HTMLInputElement>, startIdx: number) => {
    const clip = e.clipboardData.getData('text');
    if (!clip || (!clip.includes('\t') && !clip.includes('\n'))) return;
    e.preventDefault();
    const matrix = parseTableClipboard(clip);
    if (matrix.length === 0) return;
    const firstIsHeader =
      matrix.length >= 2 &&
      Number.isNaN(parseFloat(matrix[0][0])) &&
      !Number.isNaN(parseFloat(matrix[1][0]));
    const body = firstIsHeader ? matrix.slice(1) : matrix;

    setXyRows((prev) => {
      const next = [...prev];
      body.forEach((cols, offset) => {
        const idx = startIdx + offset;
        const item: XYRowState = {
          id: next[idx]?.id || `xy-${Date.now()}-${idx}`,
          x: cols[0] ?? '',
          y: cols[1] ?? '',
          label: cols[2] ?? '',
        };
        if (idx < next.length) next[idx] = item;
        else next.push(item);
      });
      next.push({ id: `xy-tail-${Date.now()}`, x: '', y: '', label: '' });
      return next;
    });
    setChartType('xy_scatter');
    showToast('success', isEn ? 'Pasted X-Y coordinates.' : 'X-Y座標データを貼り付けました。');
  };

  // ==========================================================================
  // SVG Layout & Significance Stacking Geometry
  // ==========================================================================

  const chartLayout = useMemo(() => {
    const marginLeft = 78;
    const marginRight = 32;
    const marginTop = 52;
    const marginBottom = xLabelRotation !== 0 ? 88 : 68;
    const plotW = SVG_WIDTH - marginLeft - marginRight;
    const plotH = SVG_HEIGHT - marginTop - marginBottom;

    const palette = PALETTES[paletteId].colors;

    if (chartType === 'xy_scatter') {
      const pts = activeXYPoints;
      const reg = regressionResult;
      let rawXMin = pts.length > 0 ? Math.min(...pts.map((p) => p.x)) : 0;
      let rawXMax = pts.length > 0 ? Math.max(...pts.map((p) => p.x)) : 10;
      let rawYMin = pts.length > 0 ? Math.min(...pts.map((p) => p.y)) : 0;
      let rawYMax = pts.length > 0 ? Math.max(...pts.map((p) => p.y)) : 10;

      if (reg.valid && showCiBand && reg.band.length > 0) {
        rawYMin = Math.min(rawYMin, ...reg.band.map((b) => b.ciLow));
        rawYMax = Math.max(rawYMax, ...reg.band.map((b) => b.ciHigh));
      }
      if (startYAtZero && rawYMin > 0) rawYMin = 0;

      const parsedXMin = parseFloat(xMinManual);
      const parsedXMax = parseFloat(xMaxManual);
      const parsedYMin = parseFloat(yMinManual);
      const parsedYMax = parseFloat(yMaxManual);

      const xTicksObj = computeNiceTicks(
        Number.isFinite(parsedXMin) ? parsedXMin : rawXMin,
        Number.isFinite(parsedXMax) ? parsedXMax : rawXMax,
        5
      );
      const yTicksObj = computeNiceTicks(
        Number.isFinite(parsedYMin) ? parsedYMin : rawYMin,
        Number.isFinite(parsedYMax) ? parsedYMax : rawYMax * 1.06,
        5
      );

      const xMin = Number.isFinite(parsedXMin) ? parsedXMin : xTicksObj.min;
      const xMax = Number.isFinite(parsedXMax) ? parsedXMax : xTicksObj.max;
      const yMin = Number.isFinite(parsedYMin) ? parsedYMin : yTicksObj.min;
      const yMax = Number.isFinite(parsedYMax) ? parsedYMax : yTicksObj.max;

      const xToPx = (xv: number) =>
        marginLeft + ((xv - xMin) / Math.max(1e-12, xMax - xMin)) * plotW;
      const yToPx = (yv: number) =>
        marginTop + plotH - ((yv - yMin) / Math.max(1e-12, yMax - yMin)) * plotH;

      return {
        mode: 'xy' as const,
        marginLeft,
        marginRight,
        marginTop,
        marginBottom,
        plotW,
        plotH,
        xMin,
        xMax,
        yMin,
        yMax,
        xTicks: xTicksObj.ticks.filter((t) => t >= xMin - 1e-9 && t <= xMax + 1e-9),
        yTicks: yTicksObj.ticks.filter((t) => t >= yMin - 1e-9 && t <= yMax + 1e-9),
        xStep: xTicksObj.step,
        yStep: yTicksObj.step,
        xToPx,
        yToPx,
        palette,
      };
    }

    // Group-based charts: bar_jitter, box_jitter, line_mean
    const groups = activeGroupSummaries;
    const k = Math.max(1, groups.length);

    const groupTopData = groups.map((g) => {
      const err = getErrorHalfSpan(g, errorBarType);
      let top = g.mean + err;
      if (chartType === 'box_jitter') {
        top = Math.max(g.whiskerHigh, g.q3);
      }
      if (showReplicateDots && g.values.length > 0) {
        top = Math.max(top, g.max);
      }
      return top;
    });

    const groupBotData = groups.map((g) => {
      const err = getErrorHalfSpan(g, errorBarType);
      let bot = chartType === 'bar_jitter' ? Math.min(0, g.mean - err) : g.mean - err;
      if (chartType === 'box_jitter') {
        bot = Math.min(g.whiskerLow, g.q1);
      }
      if (showReplicateDots && g.values.length > 0) {
        bot = Math.min(bot, g.min);
      }
      return bot;
    });

    let rawDataMin = groups.length > 0 ? Math.min(...groupBotData) : 0;
    let rawDataMax = groups.length > 0 ? Math.max(...groupTopData) : 10;
    if (startYAtZero && rawDataMin > 0) rawDataMin = 0;

    // Determine active brackets if sigOverlay is brackets_stars or brackets_p
    let activeBrackets: Array<{
      indexA: number;
      indexB: number;
      label: string;
      level: number;
      baseDataTop: number;
    }> = [];

    if (
      (sigOverlay === 'brackets_stars' || sigOverlay === 'brackets_p') &&
      statResult.valid &&
      statResult.comparisons.length > 0
    ) {
      const isTwoGroupTest = statResult.comparisons.length === 1;
      const filtered = statResult.comparisons.filter(
        (c) => isTwoGroupTest || showNsBrackets || c.significant
      );

      // Sort by span ascending so tight neighbor brackets sit lower and wide brackets stack cleanly above
      const sortedComps = [...filtered].sort((a, b) => {
        const spanA = Math.abs(a.indexB - a.indexA);
        const spanB = Math.abs(b.indexB - b.indexA);
        if (spanA !== spanB) return spanA - spanB;
        return Math.min(a.indexA, a.indexB) - Math.min(b.indexA, b.indexB);
      });

      const colLevels = new Array(k).fill(0);
      activeBrackets = sortedComps.slice(0, 12).map((comp) => {
        const lo = Math.max(0, Math.min(comp.indexA, comp.indexB));
        const hi = Math.min(k - 1, Math.max(comp.indexA, comp.indexB));
        let maxLevelInSpan = 0;
        let maxDataInSpan = rawDataMin;
        for (let col = lo; col <= hi; col++) {
          maxLevelInSpan = Math.max(maxLevelInSpan, colLevels[col]);
          maxDataInSpan = Math.max(maxDataInSpan, groupTopData[col] ?? 0);
        }
        const assignedLevel = maxLevelInSpan + 1;
        for (let col = lo; col <= hi; col++) {
          colLevels[col] = assignedLevel;
        }
        const label =
          sigOverlay === 'brackets_stars'
            ? comp.stars
            : `p = ${formatPValue(comp.pAdj)}`;
        return {
          indexA: lo,
          indexB: hi,
          label,
          level: assignedLevel,
          baseDataTop: maxDataInSpan,
        };
      });
    }

    const maxStackLevel =
      activeBrackets.length > 0 ? Math.max(...activeBrackets.map((b) => b.level)) : 0;
    const spanForHeadroom = Math.max(1e-6, rawDataMax - rawDataMin);
    let headroomMax = rawDataMax;
    if (sigOverlay === 'letters') {
      headroomMax = rawDataMax + spanForHeadroom * 0.14;
    } else if (maxStackLevel > 0) {
      headroomMax = rawDataMax + spanForHeadroom * (0.10 + maxStackLevel * 0.115);
    } else {
      headroomMax = rawDataMax + spanForHeadroom * 0.07;
    }

    const parsedYMin = parseFloat(yMinManual);
    const parsedYMax = parseFloat(yMaxManual);

    const yTicksObj = computeNiceTicks(
      Number.isFinite(parsedYMin) ? parsedYMin : rawDataMin,
      Number.isFinite(parsedYMax) ? parsedYMax : headroomMax,
      5
    );

    const yMin = Number.isFinite(parsedYMin) ? parsedYMin : yTicksObj.min;
    const yMax = Number.isFinite(parsedYMax) ? parsedYMax : yTicksObj.max;

    const yToPx = (yv: number) =>
      marginTop + plotH - ((yv - yMin) / Math.max(1e-12, yMax - yMin)) * plotH;

    const stepX = plotW / k;
    const groupCenterX = (idx: number) => marginLeft + stepX * (idx + 0.5);
    const boxOrBarPxW = Math.max(12, Math.min(96, stepX * barWidthRatio));

    return {
      mode: 'groups' as const,
      marginLeft,
      marginRight,
      marginTop,
      marginBottom,
      plotW,
      plotH,
      yMin,
      yMax,
      yTicks: yTicksObj.ticks.filter((t) => t >= yMin - 1e-9 && t <= yMax + 1e-9),
      yStep: yTicksObj.step,
      yToPx,
      groupCenterX,
      boxOrBarPxW,
      stepX,
      groupTopData,
      activeBrackets,
      palette,
    };
  }, [
    chartType,
    xLabelRotation,
    paletteId,
    activeXYPoints,
    regressionResult,
    showCiBand,
    startYAtZero,
    xMinManual,
    xMaxManual,
    yMinManual,
    yMaxManual,
    activeGroupSummaries,
    errorBarType,
    showReplicateDots,
    sigOverlay,
    statResult,
    showNsBrackets,
    barWidthRatio,
  ]);

  // ==========================================================================
  // Export & Integration Utilities (SVG -> 3x Canvas PNG, Slide, Lab Note)
  // ==========================================================================

  const serializeSvgString = useCallback((): string => {
    const svgEl = svgRef.current;
    if (!svgEl) throw new Error('SVG canvas is not ready.');
    const serializer = new XMLSerializer();
    let raw = serializer.serializeToString(svgEl);
    if (!raw.includes('xmlns="http://www.w3.org/2000/svg"')) {
      raw = raw.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    return `<?xml version="1.0" encoding="UTF-8"?>\n${raw}`;
  }, []);

  const renderSvgToPngDataUrl = useCallback(
    (scale = 3): Promise<{ dataUrl: string; blob: Blob }> => {
      return new Promise((resolve, reject) => {
        try {
          const svgMarkup = serializeSvgString();
          const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
          const objUrl = URL.createObjectURL(svgBlob);
          const img = new Image();

          const timer = window.setTimeout(() => {
            URL.revokeObjectURL(objUrl);
            reject(new Error('SVG rasterization timed out.'));
          }, 8000);

          img.onload = () => {
            window.clearTimeout(timer);
            URL.revokeObjectURL(objUrl);
            try {
              const canvas = document.createElement('canvas');
              canvas.width = SVG_WIDTH * scale;
              canvas.height = SVG_HEIGHT * scale;
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                reject(new Error('Canvas 2D context unavailable.'));
                return;
              }
              if (canvasBg === 'white') {
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
              } else {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
              }
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              const dataUrl = canvas.toDataURL('image/png');
              canvas.toBlob(
                (pngBlob) => {
                  if (!pngBlob) {
                    reject(new Error('PNG blob generation failed.'));
                    return;
                  }
                  resolve({ dataUrl, blob: pngBlob });
                },
                'image/png',
                1.0
              );
            } catch (err) {
              reject(err);
            }
          };

          img.onerror = () => {
            window.clearTimeout(timer);
            URL.revokeObjectURL(objUrl);
            reject(new Error('Failed to load serialized SVG image.'));
          };

          img.src = objUrl;
        } catch (err) {
          reject(err);
        }
      });
    },
    [serializeSvgString, canvasBg]
  );

  const safeFileBase = useMemo(() => {
    const clean = (chartTitle || 'publication_graph')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim()
      .slice(0, 48);
    return clean || 'publication_graph';
  }, [chartTitle]);

  const handleDownloadSvg = () => {
    try {
      const svgMarkup = serializeSvgString();
      const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeFileBase}.svg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(
        'success',
        isEn ? 'Downloaded publication vector SVG.' : 'ベクター形式 (.svg) でグラフを保存しました。'
      );
    } catch (err: any) {
      showToast('error', err?.message || 'SVG export failed');
    }
  };

  const handleDownloadPng = async () => {
    setBusyAction('png');
    try {
      const { dataUrl } = await renderSvgToPngDataUrl(3);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${safeFileBase}_300dpi.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast(
        'success',
        isEn ? 'Downloaded 300-DPI high-resolution PNG.' : '高解像度 (300 DPI相当) PNGを保存しました。'
      );
    } catch (err: any) {
      showToast('error', err?.message || 'PNG export failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInsertIntoSlide = async () => {
    if (!onInsertToSlide) {
      showToast('info', isEn ? 'Slide Studio callback is not connected.' : 'スライド編集画面と連携されていません。');
      return;
    }
    setBusyAction('slide');
    try {
      const { dataUrl } = await renderSvgToPngDataUrl(3);
      onInsertToSlide({
        dataUrl,
        aspect: SVG_WIDTH / SVG_HEIGHT,
        title: chartTitle,
      });
      showToast(
        'success',
        isEn ? 'Inserted graph onto current slide!' : '現在のスライドへグラフを挿入しました！'
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Slide insertion failed');
    } finally {
      setBusyAction(null);
    }
  };

  const buildStatsClipboardText = useCallback((): string => {
    if (chartType === 'xy_scatter') {
      if (!regressionResult.valid) return regressionResult.errorEn || '';
      const lines = [
        `[${chartTitle || 'Linear Regression'}]`,
        `Equation\t${regressionResult.equationText}`,
        `N\t${regressionResult.n}`,
        `Slope ± SE\t${regressionResult.slope.toFixed(4)} ± ${regressionResult.seSlope.toFixed(4)}`,
        `Intercept\t${regressionResult.intercept.toFixed(4)}`,
        `Pearson r\t${regressionResult.r.toFixed(4)}`,
        `R²\t${regressionResult.rSquared.toFixed(4)}`,
        `t(${regressionResult.df})\t${regressionResult.tStat.toFixed(4)}`,
        `p-value (two-tailed)\t${formatPValue(regressionResult.pValue)} (${regressionResult.stars})`,
      ];
      return lines.join('\n');
    }

    const lines: string[] = [];
    lines.push(`[${chartTitle || 'Statistical Analysis'}]`);
    if (statResult.valid) {
      lines.push(
        `${isEn ? statResult.omnibusNameEn : statResult.omnibusNameJa}: ${statResult.omnibusStatLabel}, p = ${formatPValue(statResult.omnibusP)} (${statResult.omnibusStars})`
      );
    }
    lines.push('');
    lines.push('Group\tN\tMean\tSD\tSEM\t95% CI\tMedian\tTukey Letter');
    for (const g of activeGroupSummaries) {
      const ltr = tukeyResult?.letters?.[g.name] || '—';
      lines.push(
        `${g.name}\t${g.n}\t${g.mean.toFixed(4)}\t${g.sd.toFixed(4)}\t${g.sem.toFixed(4)}\t±${g.ci95.toFixed(4)}\t${g.median.toFixed(4)}\t${ltr}`
      );
    }
    if (statResult.valid && statResult.comparisons.length > 0) {
      lines.push('');
      lines.push('Comparison\tMean Diff\tStatistic\tp-adj\tSignificance');
      for (const c of statResult.comparisons) {
        lines.push(
          `${c.groupA} vs ${c.groupB}\t${c.diff.toFixed(4)}\t${c.statName} = ${c.statValue.toFixed(3)}\t${formatPValue(c.pAdj)}\t${c.stars}`
        );
      }
    }
    return lines.join('\n');
  }, [chartType, chartTitle, regressionResult, statResult, isEn, activeGroupSummaries, tukeyResult]);

  const handleCopyStats = async () => {
    try {
      const text = buildStatsClipboardText();
      await navigator.clipboard.writeText(text);
      setCopiedStats(true);
      window.setTimeout(() => setCopiedStats(false), 2200);
      showToast(
        'success',
        isEn ? 'Copied statistical summary table to clipboard.' : '統計結果テーブルをクリップボードにコピーしました。'
      );
    } catch {
      showToast('error', isEn ? 'Clipboard access denied.' : 'クリップボードへのコピーに失敗しました。');
    }
  };

  const handleAppendToTodayLabNote = async () => {
    setBusyAction('note');
    try {
      const { blob } = await renderSvgToPngDataUrl(3);
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
        now.getDate()
      ).padStart(2, '0')}`;

      const token =
        localStorage.getItem('labflow-auth-token') || localStorage.getItem('token') || '';
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const formData = new FormData();
      formData.append('image', blob, `${safeFileBase}_${Date.now()}.png`);

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 10000);

      const uploadResp = await fetch('/api/notebook/upload-image', {
        method: 'POST',
        headers,
        body: formData,
        signal: controller.signal,
      });
      window.clearTimeout(timeoutId);

      if (!uploadResp.ok) {
        throw new Error(`HTTP ${uploadResp.status}`);
      }
      const uploadJson = await uploadResp.json();
      const imgUrl: string = uploadJson.url;

      const statsHeadline =
        chartType === 'xy_scatter'
          ? regressionResult.valid
            ? `${regressionResult.equationText}, R² = ${regressionResult.rSquared.toFixed(4)}, p = ${formatPValue(regressionResult.pValue)}`
            : ''
          : statResult.valid
          ? `${isEn ? statResult.omnibusNameEn : statResult.omnibusNameJa}: ${statResult.omnibusStatLabel}, p = ${formatPValue(statResult.omnibusP)} (${statResult.omnibusStars})`
          : '';

      const mdBlock = `\n\n### 📊 ${chartTitle || (isEn ? 'Statistical Graph' : '統計解析グラフ')}\n![${chartTitle || 'Graph'}](${imgUrl})\n${statsHeadline ? `- **${isEn ? 'Statistics' : '統計検定'}**: ${statsHeadline}\n` : ''}`;

      // Append directly to Today's Notebook record on server (or create one if none exists today)
      let savedToNotebook = false;
      try {
        const todaysNotes = await api.get<any[]>(`/notebook?date=${today}`);
        if (Array.isArray(todaysNotes) && todaysNotes.length > 0) {
          const target = todaysNotes[0];
          let parsedTags: string[] = [];
          try {
            parsedTags =
              typeof target.tags === 'string'
                ? JSON.parse(target.tags || '[]')
                : Array.isArray(target.tags)
                ? target.tags
                : [];
          } catch {
            parsedTags = [];
          }
          await api.put(`/notebook/${target.id}`, {
            title: target.title,
            date: target.date || today,
            scheduled_experiment_id: target.scheduled_experiment_id || null,
            tags: parsedTags,
            content: `${target.content || ''}${mdBlock}`,
          });
          savedToNotebook = true;
        } else {
          await api.post('/notebook', {
            title: isEn ? `Lab Note (${today})` : `実験ノート (${today})`,
            date: today,
            content: `# ${isEn ? 'Lab Note' : '実験ノート'} (${today})${mdBlock}`,
            tags: ['GraphStudio'],
          });
          savedToNotebook = true;
        }
      } catch {
        savedToNotebook = false;
      }

      try {
        await navigator.clipboard.writeText(mdBlock.trim());
      } catch {
        // Ignore clipboard warning if server save succeeded
      }

      showToast(
        'success',
        savedToNotebook
          ? isEn
            ? `Appended figure & stats to Today's Lab Note (${today}) and copied Markdown!`
            : `今日の実験ノート (${today}) にグラフと統計結果を追記しました（Markdownもコピー済）！`
          : isEn
          ? 'Uploaded figure & copied Markdown embed to clipboard!'
          : 'グラフ画像を保存し、実験ノート貼り付け用Markdownをコピーしました！'
      );
    } catch {
      // Offline / unauthenticated fallback: copy PNG or stats text to clipboard
      try {
        const { blob } = await renderSvgToPngDataUrl(3);
        if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          showToast(
            'info',
            isEn
              ? 'Server unreachable — copied high-res PNG directly to clipboard for pasting!'
              : 'オフラインのため、高解像度グラフ画像(PNG)をクリップボードに直接コピーしました！'
          );
        } else {
          await navigator.clipboard.writeText(buildStatsClipboardText());
          showToast(
            'info',
            isEn
              ? 'Copied statistical summary to clipboard.'
              : '統計結果テキストをクリップボードにコピーしました。'
          );
        }
      } catch {
        showToast(
          'error',
          isEn
            ? 'Could not upload to Lab Note. Please save PNG instead.'
            : '実験ノートへの送信に失敗しました。「PNG保存」をご利用ください。'
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  // ==========================================================================
  // Render Publication SVG Figure
  // ==========================================================================

  const cssFont = FONT_FAMILIES[fontFamily];
  const inkColor = '#111827';
  const subInkColor = '#374151';
  const gridColor = '#E5E7EB';

  const renderSvgFigure = () => {
    const {
      marginLeft,
      marginTop,
      plotW,
      plotH,
      yMin,
      yMax,
      yTicks,
      yStep,
      yToPx,
      palette,
    } = chartLayout;
    const plotBottom = marginTop + plotH;
    const plotRight = marginLeft + plotW;
    const clipId = 'labflow-graph-plot-clip';

    return (
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        width="100%"
        height="100%"
        style={{ display: 'block', maxWidth: SVG_WIDTH, maxHeight: SVG_HEIGHT, userSelect: 'none' }}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={marginLeft} y={marginTop} width={plotW} height={plotH} />
          </clipPath>
        </defs>

        {/* Background */}
        {canvasBg === 'white' && (
          <rect x={0} y={0} width={SVG_WIDTH} height={SVG_HEIGHT} fill="#FFFFFF" />
        )}

        {/* Chart Title */}
        {chartTitle.trim() !== '' && (
          <text
            x={marginLeft + plotW / 2}
            y={28}
            textAnchor="middle"
            fontFamily={cssFont}
            fontSize={baseFontSize + 3}
            fontWeight="700"
            fill={inkColor}
          >
            {chartTitle}
          </text>
        )}

        {/* Horizontal Gridlines */}
        {showGridlines &&
          yTicks.map((tv, idx) => {
            const py = yToPx(tv);
            return (
              <line
                key={`yg-${idx}`}
                x1={marginLeft}
                y1={py}
                x2={plotRight}
                y2={py}
                stroke={gridColor}
                strokeWidth={1}
                strokeDasharray="3,3"
              />
            );
          })}

        {/* Zero Baseline when yMin < 0 < yMax */}
        {yMin < 0 && yMax > 0 && (
          <line
            x1={marginLeft}
            y1={yToPx(0)}
            x2={plotRight}
            y2={yToPx(0)}
            stroke="#9CA3AF"
            strokeWidth={1.1}
          />
        )}

        {/* Plot Body (Clipped to plot rectangle for data marks; annotations drawn unclipped) */}
        <g clipPath={`url(#${clipId})`}>
          {chartLayout.mode === 'xy' ? (
            <>
              {/* 95% Confidence Band */}
              {regressionResult.valid && showCiBand && regressionResult.band.length > 1 && (
                <polygon
                  points={[
                    ...regressionResult.band.map(
                      (b) => `${chartLayout.xToPx(b.x).toFixed(2)},${yToPx(b.ciHigh).toFixed(2)}`
                    ),
                    ...[...regressionResult.band]
                      .reverse()
                      .map((b) => `${chartLayout.xToPx(b.x).toFixed(2)},${yToPx(b.ciLow).toFixed(2)}`),
                  ].join(' ')}
                  fill={palette[0]}
                  fillOpacity={0.16}
                  stroke="none"
                />
              )}

              {/* Linear Regression Line */}
              {regressionResult.valid && (
                <line
                  x1={chartLayout.xToPx(regressionResult.minX)}
                  y1={yToPx(
                    regressionResult.intercept + regressionResult.slope * regressionResult.minX
                  )}
                  x2={chartLayout.xToPx(regressionResult.maxX)}
                  y2={yToPx(
                    regressionResult.intercept + regressionResult.slope * regressionResult.maxX
                  )}
                  stroke={palette[0]}
                  strokeWidth={2.2}
                />
              )}

              {/* X-Y Scatter Points */}
              {activeXYPoints.map((pt, idx) => (
                <circle
                  key={`xy-pt-${idx}`}
                  cx={chartLayout.xToPx(pt.x)}
                  cy={yToPx(pt.y)}
                  r={dotRadius + 0.6}
                  fill={palette[0]}
                  fillOpacity={dotOpacity}
                  stroke="#111827"
                  strokeWidth={1.1}
                />
              ))}
            </>
          ) : (
            <>
              {/* 1. BAR + JITTER DOTS */}
              {chartType === 'bar_jitter' &&
                activeGroupSummaries.map((g, gIdx) => {
                  const cx = chartLayout.groupCenterX(gIdx);
                  const bw = chartLayout.boxOrBarPxW;
                  const baseVal = Math.max(yMin, Math.min(yMax, 0));
                  const yZero = yToPx(baseVal);
                  const yMean = yToPx(g.mean);
                  const rectTop = Math.min(yZero, yMean);
                  const rectH = Math.max(0.5, Math.abs(yZero - yMean));
                  const color = palette[gIdx % palette.length];
                  const err = getErrorHalfSpan(g, errorBarType);
                  const capW = Math.min(18, bw * 0.38);

                  return (
                    <g key={`bar-${gIdx}`}>
                      <rect
                        x={cx - bw / 2}
                        y={rectTop}
                        width={bw}
                        height={rectH}
                        fill={color}
                        fillOpacity={0.86}
                        stroke={inkColor}
                        strokeWidth={1.4}
                      />
                      {errorBarType !== 'none' && g.n > 1 && err > 0 && (
                        <g stroke={inkColor} strokeWidth={1.5}>
                          <line
                            x1={cx}
                            y1={yToPx(g.mean - err)}
                            x2={cx}
                            y2={yToPx(g.mean + err)}
                          />
                          <line
                            x1={cx - capW / 2}
                            y1={yToPx(g.mean + err)}
                            x2={cx + capW / 2}
                            y2={yToPx(g.mean + err)}
                          />
                          <line
                            x1={cx - capW / 2}
                            y1={yToPx(g.mean - err)}
                            x2={cx + capW / 2}
                            y2={yToPx(g.mean - err)}
                          />
                        </g>
                      )}
                      {showReplicateDots &&
                        g.values.map((v, pIdx) => {
                          const jx =
                            cx +
                            deterministicJitter(gIdx, pIdx, g.values.length) * (bw * jitterSpan * 1.4);
                          return (
                            <circle
                              key={`dot-${gIdx}-${pIdx}`}
                              cx={jx}
                              cy={yToPx(v)}
                              r={dotRadius}
                              fill="#FFFFFF"
                              fillOpacity={dotOpacity}
                              stroke={inkColor}
                              strokeWidth={1.3}
                            />
                          );
                        })}
                    </g>
                  );
                })}

              {/* 2. BOX PLOT + JITTER DOTS */}
              {chartType === 'box_jitter' &&
                activeGroupSummaries.map((g, gIdx) => {
                  const cx = chartLayout.groupCenterX(gIdx);
                  const bw = chartLayout.boxOrBarPxW;
                  const color = palette[gIdx % palette.length];
                  const yQ3 = yToPx(g.q3);
                  const yQ1 = yToPx(g.q1);
                  const yMed = yToPx(g.median);
                  const yWHigh = yToPx(g.whiskerHigh);
                  const yWLow = yToPx(g.whiskerLow);
                  const capW = Math.min(20, bw * 0.45);

                  return (
                    <g key={`box-${gIdx}`}>
                      {/* Whisker lines */}
                      <line x1={cx} y1={yWHigh} x2={cx} y2={yQ3} stroke={inkColor} strokeWidth={1.4} />
                      <line x1={cx} y1={yQ1} x2={cx} y2={yWLow} stroke={inkColor} strokeWidth={1.4} />
                      <line
                        x1={cx - capW / 2}
                        y1={yWHigh}
                        x2={cx + capW / 2}
                        y2={yWHigh}
                        stroke={inkColor}
                        strokeWidth={1.4}
                      />
                      <line
                        x1={cx - capW / 2}
                        y1={yWLow}
                        x2={cx + capW / 2}
                        y2={yWLow}
                        stroke={inkColor}
                        strokeWidth={1.4}
                      />
                      {/* IQR Box */}
                      <rect
                        x={cx - bw / 2}
                        y={Math.min(yQ3, yQ1)}
                        width={bw}
                        height={Math.max(1.5, Math.abs(yQ1 - yQ3))}
                        fill={color}
                        fillOpacity={0.34}
                        stroke={inkColor}
                        strokeWidth={1.5}
                      />
                      {/* Median Line */}
                      <line
                        x1={cx - bw / 2}
                        y1={yMed}
                        x2={cx + bw / 2}
                        y2={yMed}
                        stroke={inkColor}
                        strokeWidth={2.4}
                      />
                      {/* Individual Replicate Points */}
                      {showReplicateDots &&
                        g.values.map((v, pIdx) => {
                          const jx =
                            cx +
                            deterministicJitter(gIdx, pIdx, g.values.length) * (bw * jitterSpan * 1.35);
                          return (
                            <circle
                              key={`bdot-${gIdx}-${pIdx}`}
                              cx={jx}
                              cy={yToPx(v)}
                              r={dotRadius}
                              fill={color}
                              fillOpacity={dotOpacity}
                              stroke={inkColor}
                              strokeWidth={1.1}
                            />
                          );
                        })}
                    </g>
                  );
                })}

              {/* 3. LINE / DOSE-OR-TIME PLOT */}
              {chartType === 'line_mean' && (
                <g>
                  {activeGroupSummaries.length >= 2 && (
                    <polyline
                      fill="none"
                      stroke={palette[0]}
                      strokeWidth={2.4}
                      points={activeGroupSummaries
                        .map((g, gIdx) => `${chartLayout.groupCenterX(gIdx)},${yToPx(g.mean)}`)
                        .join(' ')}
                    />
                  )}
                  {activeGroupSummaries.map((g, gIdx) => {
                    const cx = chartLayout.groupCenterX(gIdx);
                    const err = getErrorHalfSpan(g, errorBarType);
                    const capW = 12;
                    return (
                      <g key={`ln-${gIdx}`}>
                        {showReplicateDots &&
                          g.values.map((v, pIdx) => {
                            const jx =
                              cx +
                              deterministicJitter(gIdx, pIdx, g.values.length) *
                                (chartLayout.boxOrBarPxW * jitterSpan * 0.8);
                            return (
                              <circle
                                key={`ldot-${gIdx}-${pIdx}`}
                                cx={jx}
                                cy={yToPx(v)}
                                r={Math.max(2.2, dotRadius - 1)}
                                fill={palette[0]}
                                fillOpacity={0.38}
                                stroke="none"
                              />
                            );
                          })}
                        {errorBarType !== 'none' && g.n > 1 && err > 0 && (
                          <g stroke={inkColor} strokeWidth={1.5}>
                            <line
                              x1={cx}
                              y1={yToPx(g.mean - err)}
                              x2={cx}
                              y2={yToPx(g.mean + err)}
                            />
                            <line
                              x1={cx - capW / 2}
                              y1={yToPx(g.mean + err)}
                              x2={cx + capW / 2}
                              y2={yToPx(g.mean + err)}
                            />
                            <line
                              x1={cx - capW / 2}
                              y1={yToPx(g.mean - err)}
                              x2={cx + capW / 2}
                              y2={yToPx(g.mean - err)}
                            />
                          </g>
                        )}
                        <circle
                          cx={cx}
                          cy={yToPx(g.mean)}
                          r={dotRadius + 1.2}
                          fill={palette[0]}
                          stroke="#FFFFFF"
                          strokeWidth={1.4}
                        />
                      </g>
                    );
                  })}
                </g>
              )}
            </>
          )}
        </g>

        {/* Significance Overlays (Tukey Letters or Non-colliding Stacked Brackets) */}
        {chartLayout.mode === 'groups' && sigOverlay === 'letters' && tukeyResult?.valid && (
          <g>
            {activeGroupSummaries.map((g, gIdx) => {
              const ltr = tukeyResult.letters?.[g.name] || '';
              if (!ltr) return null;
              const cx = chartLayout.groupCenterX(gIdx);
              const topVal = chartLayout.groupTopData[gIdx] ?? g.mean;
              const py = Math.max(marginTop + 14, yToPx(topVal) - 10);
              return (
                <text
                  key={`tukey-ltr-${gIdx}`}
                  x={cx}
                  y={py}
                  textAnchor="middle"
                  fontFamily={cssFont}
                  fontSize={baseFontSize + 1}
                  fontWeight="700"
                  fill={inkColor}
                >
                  {ltr}
                </text>
              );
            })}
          </g>
        )}

        {chartLayout.mode === 'groups' &&
          (sigOverlay === 'brackets_stars' || sigOverlay === 'brackets_p') &&
          chartLayout.activeBrackets.length > 0 && (
            <g>
              {chartLayout.activeBrackets.map((brk, bIdx) => {
                const xA = chartLayout.groupCenterX(brk.indexA);
                const xB = chartLayout.groupCenterX(brk.indexB);
                const dataSpan = Math.max(1e-6, yMax - yMin);
                const yBracketData = brk.baseDataTop + dataSpan * (0.04 + (brk.level - 1) * 0.085);
                const py = Math.max(marginTop + 12, yToPx(yBracketData));
                const legH = 6;
                return (
                  <g key={`sig-brk-${bIdx}`}>
                    <path
                      d={`M ${xA} ${py + legH} L ${xA} ${py} L ${xB} ${py} L ${xB} ${py + legH}`}
                      fill="none"
                      stroke={inkColor}
                      strokeWidth={1.35}
                    />
                    <text
                      x={(xA + xB) / 2}
                      y={py - 4}
                      textAnchor="middle"
                      fontFamily={cssFont}
                      fontSize={sigOverlay === 'brackets_stars' ? baseFontSize + 1 : baseFontSize - 2}
                      fontWeight={brk.label === 'n.s.' ? '500' : '700'}
                      fill={inkColor}
                    >
                      {brk.label}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

        {/* Linear Regression Equation & Stats Annotation on Plot */}
        {chartLayout.mode === 'xy' && regressionResult.valid && showRegAnnotation && (
          <g>
            <rect
              x={marginLeft + 14}
              y={marginTop + 10}
              width={235}
              height={46}
              rx={4}
              fill={canvasBg === 'white' ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.82)'}
              stroke="#CBD5E1"
              strokeWidth={1}
            />
            <text
              x={marginLeft + 22}
              y={marginTop + 28}
              fontFamily={cssFont}
              fontSize={baseFontSize - 1}
              fontWeight="700"
              fill={inkColor}
            >
              {regressionResult.equationText}
            </text>
            <text
              x={marginLeft + 22}
              y={marginTop + 46}
              fontFamily={cssFont}
              fontSize={baseFontSize - 2}
              fill={subInkColor}
            >
              {`R² = ${regressionResult.rSquared.toFixed(4)}, r = ${regressionResult.r.toFixed(3)}, p = ${formatPValue(regressionResult.pValue)}`}
            </text>
          </g>
        )}

        {/* Axes Spines (L-shape open standard vs 4-sided full box) */}
        <line
          x1={marginLeft}
          y1={marginTop}
          x2={marginLeft}
          y2={plotBottom}
          stroke={inkColor}
          strokeWidth={1.6}
        />
        <line
          x1={marginLeft}
          y1={plotBottom}
          x2={plotRight}
          y2={plotBottom}
          stroke={inkColor}
          strokeWidth={1.6}
        />
        {boxFrame && (
          <>
            <line
              x1={marginLeft}
              y1={marginTop}
              x2={plotRight}
              y2={marginTop}
              stroke={inkColor}
              strokeWidth={1.4}
            />
            <line
              x1={plotRight}
              y1={marginTop}
              x2={plotRight}
              y2={plotBottom}
              stroke={inkColor}
              strokeWidth={1.4}
            />
          </>
        )}

        {/* Y-Axis Ticks & Labels */}
        {yTicks.map((tv, idx) => {
          const py = yToPx(tv);
          return (
            <g key={`yt-${idx}`}>
              <line
                x1={marginLeft - 5}
                y1={py}
                x2={marginLeft}
                y2={py}
                stroke={inkColor}
                strokeWidth={1.4}
              />
              <text
                x={marginLeft - 9}
                y={py + 4}
                textAnchor="end"
                fontFamily={cssFont}
                fontSize={baseFontSize - 1}
                fill={inkColor}
              >
                {formatTickNumber(tv, yStep)}
              </text>
            </g>
          );
        })}

        {/* X-Axis Ticks & Labels */}
        {chartLayout.mode === 'xy'
          ? chartLayout.xTicks.map((tv, idx) => {
              const px = chartLayout.xToPx(tv);
              return (
                <g key={`xt-xy-${idx}`}>
                  <line
                    x1={px}
                    y1={plotBottom}
                    x2={px}
                    y2={plotBottom + 5}
                    stroke={inkColor}
                    strokeWidth={1.4}
                  />
                  <text
                    x={px}
                    y={plotBottom + 20}
                    textAnchor="middle"
                    fontFamily={cssFont}
                    fontSize={baseFontSize - 1}
                    fill={inkColor}
                  >
                    {formatTickNumber(tv, chartLayout.xStep)}
                  </text>
                </g>
              );
            })
          : activeGroupSummaries.map((g, gIdx) => {
              const cx = chartLayout.groupCenterX(gIdx);
              return (
                <g key={`xt-g-${gIdx}`}>
                  <line
                    x1={cx}
                    y1={plotBottom}
                    x2={cx}
                    y2={plotBottom + 5}
                    stroke={inkColor}
                    strokeWidth={1.4}
                  />
                  {xLabelRotation === 0 ? (
                    <text
                      x={cx}
                      y={plotBottom + 21}
                      textAnchor="middle"
                      fontFamily={cssFont}
                      fontSize={baseFontSize}
                      fontWeight="500"
                      fill={inkColor}
                    >
                      {g.name}
                    </text>
                  ) : (
                    <text
                      x={cx}
                      y={plotBottom + 14}
                      textAnchor="end"
                      transform={`rotate(${xLabelRotation}, ${cx}, ${plotBottom + 14})`}
                      fontFamily={cssFont}
                      fontSize={baseFontSize - 0.5}
                      fontWeight="500"
                      fill={inkColor}
                    >
                      {g.name}
                    </text>
                  )}
                </g>
              );
            })}

        {/* Y-Axis Title */}
        {yAxisLabel.trim() !== '' && (
          <text
            x={21}
            y={marginTop + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90, 21, ${marginTop + plotH / 2})`}
            fontFamily={cssFont}
            fontSize={baseFontSize + 1}
            fontWeight="600"
            fill={inkColor}
          >
            {yAxisLabel}
          </text>
        )}

        {/* X-Axis Title */}
        {xAxisLabel.trim() !== '' && (
          <text
            x={marginLeft + plotW / 2}
            y={SVG_HEIGHT - 12}
            textAnchor="middle"
            fontFamily={cssFont}
            fontSize={baseFontSize + 1}
            fontWeight="600"
            fill={inkColor}
          >
            {xAxisLabel}
          </text>
        )}
      </svg>
    );
  };

  // ==========================================================================
  // JSX Layout
  // ==========================================================================

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top Action & Sample Preset Bar */}
      <div
        className="card"
        style={{
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-default)',
        }}
      >
        {/* Sample Datasets Quick-Load */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              marginRight: 2,
            }}
          >
            <Sparkles size={14} style={{ color: 'var(--color-primary)' }} />
            {isEn ? 'Sample Data:' : 'サンプル読込:'}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            style={{ fontSize: 11.5, padding: '4px 9px' }}
            onClick={() => loadSampleDataset('arabidopsis')}
            title={
              isEn
                ? 'Load 4-group Arabidopsis primary root length dataset (ANOVA + Tukey a,b,c)'
                : 'シロイヌナズナ4群の主根長データ (ANOVA + Tukey a,b,c) を読み込みます'
            }
          >
            {isEn ? 'Arabidopsis (4-Grp Tukey)' : '主根長 4群 (Tukey a,b,c)'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            style={{ fontSize: 11.5, padding: '4px 9px' }}
            onClick={() => loadSampleDataset('qpcr')}
            title={
              isEn
                ? 'Load RT-qPCR ΔΔCt relative expression dataset'
                : 'RT-qPCR (ΔΔCt法) 相対発現量サンプルを読み込みます'
            }
          >
            {isEn ? 'RT-qPCR (ΔΔCt)' : 'RT-qPCR (ΔΔCt)'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            style={{ fontSize: 11.5, padding: '4px 9px' }}
            onClick={() => loadSampleDataset('twogroup')}
            title={
              isEn
                ? "Load 2-group drug viability dataset (Welch's t-test)"
                : '薬剤処理2群比較 (Welchのt検定) サンプルを読み込みます'
            }
          >
            {isEn ? '2-Group (Welch t)' : '2群比較 (Welch t)'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            style={{ fontSize: 11.5, padding: '4px 9px' }}
            onClick={() => loadSampleDataset('xy')}
            title={
              isEn
                ? 'Load X-Y calibration curve & linear regression dataset'
                : '検量線・X-Y散布図＋線形回帰サンプルを読み込みます'
            }
          >
            {isEn ? 'X-Y Regression' : 'X-Y 検量線・回帰'}
          </button>
        </div>

        {/* 1-Click Export & Integration Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          {onInsertToSlide && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={handleInsertIntoSlide}
              disabled={busyAction !== null}
              style={{ fontWeight: 600, gap: 5 }}
              title={
                isEn
                  ? 'Render crisp 3x PNG and insert directly onto current slide in Slide Studio'
                  : '高解像度グラフとして現在のスライド上に直接挿入します'
              }
            >
              <Presentation size={15} />
              <span>{isEn ? 'Insert onto Current Slide' : '現在のスライドへ挿入'}</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={handleAppendToTodayLabNote}
            disabled={busyAction !== null}
            style={{ fontWeight: 600, gap: 5 }}
            title={
              isEn
                ? "Upload figure and append with stats summary to Today's Lab Note"
                : 'グラフ画像と統計検定結果を今日の実験ノートに直接追記します'
            }
          >
            <BookOpen size={15} />
            <span>
              {busyAction === 'note'
                ? isEn
                  ? 'Appending...'
                  : '貼付中...'
                : isEn
                ? "Append to Today's Lab Note"
                : '今日の実験ノートに貼付'}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={handleDownloadSvg}
            style={{ gap: 4 }}
            title={
              isEn
                ? 'Download editable vector SVG for Illustrator / Inkscape / BioRender'
                : 'Illustrator・論文投稿用の編集可能なベクターSVG形式で保存'
            }
          >
            <FileCode size={15} />
            <span>{isEn ? 'Save SVG (Vector)' : 'SVG 保存 (Vector)'}</span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={handleDownloadPng}
            disabled={busyAction !== null}
            style={{ gap: 4 }}
            title={
              isEn
                ? 'Download 3x high-resolution PNG (300 DPI equivalent)'
                : '300 DPI相当の高解像度PNG画像として保存'
            }
          >
            <Download size={15} />
            <span>{isEn ? 'Save PNG (300 DPI)' : 'PNG 保存 (300 DPI)'}</span>
          </button>
        </div>
      </div>

      {/* Toast Feedback Banner */}
      {toastMsg && (
        <div
          style={{
            padding: '8px 14px',
            borderRadius: 8,
            fontSize: 12.5,
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background:
              toastMsg.type === 'error'
                ? 'var(--color-danger-dim)'
                : 'var(--color-primary-dim)',
            color:
              toastMsg.type === 'error' ? 'var(--color-danger)' : 'var(--color-primary)',
            border: `1px solid ${
              toastMsg.type === 'error' ? 'var(--color-danger)' : 'var(--color-primary)'
            }`,
          }}
        >
          {toastMsg.type === 'error' ? <AlertCircle size={15} /> : <Check size={15} />}
          <span>{toastMsg.text}</span>
        </div>
      )}

      {/* Main 2-Column Studio Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 480px), 1fr))',
          gap: 16,
          alignItems: 'start',
        }}
      >
        {/* ================================================================
            LEFT COLUMN: Live Vector SVG Figure + Statistical Results Panel
            ================================================================ */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            className="card"
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-default)',
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            {/* 4 Chart Type Switcher Pills */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {[
                {
                  id: 'bar_jitter' as ChartType,
                  icon: <BarChart3 size={14} />,
                  ja: '棒グラフ + 個別ドット',
                  en: 'Bar + Jitter Dots',
                },
                {
                  id: 'box_jitter' as ChartType,
                  icon: <BoxSelect size={14} />,
                  ja: '箱ひげ図 + 個別ドット',
                  en: 'Box Plot + Dots',
                },
                {
                  id: 'line_mean' as ChartType,
                  icon: <LineChartIcon size={14} />,
                  ja: '折れ線 (平均 ± 誤差)',
                  en: 'Line (Mean ± Error)',
                },
                {
                  id: 'xy_scatter' as ChartType,
                  icon: <ScatterChart size={14} />,
                  ja: 'X-Y 散布図 + 線形回帰',
                  en: 'X-Y Scatter + Regression',
                },
              ].map((ct) => {
                const active = chartType === ct.id;
                return (
                  <button
                    key={ct.id}
                    type="button"
                    onClick={() => {
                      setChartType(ct.id);
                      if (ct.id === 'xy_scatter' && inputMode !== 'xy' && inputMode !== 'custom_db') {
                        setInputMode('xy');
                      } else if (ct.id !== 'xy_scatter' && inputMode === 'xy') {
                        setInputMode('groups');
                      }
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '6px 11px',
                      borderRadius: 7,
                      fontSize: 12,
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                      border: `1px solid ${active ? 'var(--color-primary)' : 'var(--border-default)'}`,
                      background: active ? 'var(--color-primary-dim)' : 'var(--bg-base)',
                      color: active ? 'var(--color-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {ct.icon}
                    <span>{isEn ? ct.en : ct.ja}</span>
                  </button>
                );
              })}
            </div>

            {/* Statistical Test & Significance Display Controls */}
            {chartType !== 'xy_scatter' ? (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 10,
                  alignItems: 'center',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--bg-base)',
                  border: '1px solid var(--border-default)',
                  fontSize: 12,
                }}
              >
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {isEn ? 'Test:' : '統計検定:'}
                  </span>
                  <select
                    className="form-input"
                    style={{ padding: '4px 8px', fontSize: 12, height: 30, width: 'auto' }}
                    value={statTest}
                    onChange={(e) => {
                      const next = e.target.value as StatTestType;
                      setStatTest(next);
                      if (next === 'anova_tukey') {
                        setSigOverlay('letters');
                      } else if (sigOverlay === 'letters') {
                        setSigOverlay('brackets_stars');
                      }
                    }}
                  >
                    <option value="anova_tukey">
                      {isEn
                        ? 'One-way ANOVA + Tukey-Kramer HSD (a, b, c)'
                        : 'One-way ANOVA + Tukey-Kramer HSD (a, b, c)'}
                    </option>
                    <option value="anova_dunnett_holm">
                      {isEn
                        ? 'One-way ANOVA + Holm-Šidák (vs Control)'
                        : 'One-way ANOVA + Holm-Šidák (対照群比較)'}
                    </option>
                    <option value="welch_t">
                      {isEn ? "Welch's t-test (2 groups, unequal var)" : "Welch's t検定 (2群・不等分散)"}
                    </option>
                    <option value="student_t">
                      {isEn ? "Student's t-test (2 groups, pooled)" : "Student's t検定 (2群・等分散)"}
                    </option>
                    <option value="paired_t">
                      {isEn ? 'Paired t-test (2 equal-N groups)' : '対応のあるt検定 (Paired t-test)'}
                    </option>
                    <option value="mann_whitney">
                      {isEn ? 'Mann-Whitney U test (Non-parametric)' : 'Mann-Whitney U検定 (ノンパラメトリック)'}
                    </option>
                  </select>
                </label>

                {statTest === 'anova_dunnett_holm' && inputMode !== 'qpcr' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                      {isEn ? 'Control:' : '対照群:'}
                    </span>
                    <select
                      className="form-input"
                      style={{ padding: '4px 8px', fontSize: 12, height: 30, width: 'auto' }}
                      value={controlGroupForDunnett}
                      onChange={(e) => setControlGroupForDunnett(e.target.value)}
                    >
                      {activeGroupSummaries.map((g) => (
                        <option key={g.name} value={g.name}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {['welch_t', 'student_t', 'paired_t', 'mann_whitney'].includes(statTest) &&
                  activeGroupSummaries.length > 2 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <select
                        className="form-input"
                        style={{ padding: '3px 6px', fontSize: 11.5, height: 28, width: 'auto' }}
                        value={pairGroupA}
                        onChange={(e) => setPairGroupA(e.target.value)}
                      >
                        {activeGroupSummaries.map((g) => (
                          <option key={g.name} value={g.name}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                      <span style={{ color: 'var(--text-secondary)' }}>vs</span>
                      <select
                        className="form-input"
                        style={{ padding: '3px 6px', fontSize: 11.5, height: 28, width: 'auto' }}
                        value={pairGroupB}
                        onChange={(e) => setPairGroupB(e.target.value)}
                      >
                        {activeGroupSummaries.map((g) => (
                          <option key={g.name} value={g.name}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {isEn ? 'Display:' : '有意差表示:'}
                  </span>
                  <select
                    className="form-input"
                    style={{ padding: '4px 8px', fontSize: 12, height: 30, width: 'auto' }}
                    value={sigOverlay}
                    onChange={(e) => setSigOverlay(e.target.value as SigOverlayMode)}
                  >
                    <option value="letters">
                      {isEn ? 'Tukey Letters (a, b, c)' : 'Tukey アルファベット (a, b, c)'}
                    </option>
                    <option value="brackets_stars">
                      {isEn ? 'Brackets (*, **, ***)' : 'ブラケット (*, **, ***)'}
                    </option>
                    <option value="brackets_p">
                      {isEn ? 'Brackets (Exact p = ...)' : 'ブラケット (p = 実数値)'}
                    </option>
                    <option value="none">{isEn ? 'None (Hide)' : '非表示 (None)'}</option>
                  </select>
                </label>

                {(sigOverlay === 'brackets_stars' || sigOverlay === 'brackets_p') &&
                  activeGroupSummaries.length > 2 && (
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={showNsBrackets}
                        onChange={(e) => setShowNsBrackets(e.target.checked)}
                      />
                      <span>{isEn ? 'Include n.s.' : 'n.s.も表示'}</span>
                    </label>
                  )}
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 14,
                  alignItems: 'center',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--bg-base)',
                  border: '1px solid var(--border-default)',
                  fontSize: 12,
                }}
              >
                <span style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                  {isEn
                    ? 'Ordinary Least Squares Linear Regression & Pearson Correlation'
                    : '最小二乗線形回帰・Pearson相関解析'}
                </span>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showCiBand}
                    onChange={(e) => setShowCiBand(e.target.checked)}
                  />
                  <span>{isEn ? '95% Confidence Band' : '95% 信頼区間帯'}</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showRegAnnotation}
                    onChange={(e) => setShowRegAnnotation(e.target.checked)}
                  />
                  <span>{isEn ? 'Show Equation & R² on Plot' : '図内に回帰式・R²・p値を表示'}</span>
                </label>
              </div>
            )}

            {/* SVG Preview Frame (Publication white or crisp light checkerboard mat so dark-theme users see dark ink legibly) */}
            <div
              style={{
                width: '100%',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                padding: 10,
                borderRadius: 8,
                border: '1px solid var(--border-default)',
                background:
                  canvasBg === 'white'
                    ? '#F1F5F9'
                    : 'repeating-conic-gradient(#E2E8F0 0% 25%, #F8FAFC 0% 50%) 50% / 16px 16px',
              }}
            >
              <div
                style={{
                  width: '100%',
                  maxWidth: SVG_WIDTH,
                  aspectRatio: `${SVG_WIDTH} / ${SVG_HEIGHT}`,
                  boxShadow: canvasBg === 'white' ? '0 2px 10px rgba(15, 23, 42, 0.08)' : 'none',
                  borderRadius: 4,
                  overflow: 'hidden',
                }}
              >
                {renderSvgFigure()}
              </div>
            </div>
          </div>

          {/* Statistical Results Panel */}
          <div
            className="card"
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-default)',
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <div>
                <h3
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                    margin: 0,
                  }}
                >
                  {isEn ? 'Statistical Analysis Summary' : '統計検定・記述統計レポート'}
                </h3>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                  {chartType === 'xy_scatter' ? (
                    regressionResult.valid ? (
                      <span>
                        <strong style={{ color: 'var(--color-primary)' }}>
                          {regressionResult.equationText}
                        </strong>{' '}
                        | R² = {regressionResult.rSquared.toFixed(4)} | Pearson r ={' '}
                        {regressionResult.r.toFixed(4)} | t({regressionResult.df}) ={' '}
                        {regressionResult.tStat.toFixed(3)}, p ={' '}
                        <strong>{formatPValue(regressionResult.pValue)}</strong> (
                        {regressionResult.stars})
                      </span>
                    ) : (
                      <span style={{ color: 'var(--color-danger)' }}>
                        {isEn ? regressionResult.errorEn : regressionResult.errorJa}
                      </span>
                    )
                  ) : statResult.valid ? (
                    <span>
                      <strong>{isEn ? statResult.omnibusNameEn : statResult.omnibusNameJa}</strong>:{' '}
                      <span style={{ color: 'var(--color-primary)', fontWeight: 700 }}>
                        {statResult.omnibusStatLabel}, p = {formatPValue(statResult.omnibusP)} (
                        {statResult.omnibusStars})
                      </span>
                    </span>
                  ) : (
                    <span style={{ color: 'var(--color-danger)' }}>
                      {isEn ? statResult.errorEn : statResult.errorJa}
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={handleCopyStats}
                style={{ gap: 5, fontWeight: 600 }}
              >
                {copiedStats ? <Check size={14} /> : <Copy size={14} />}
                <span>
                  {copiedStats
                    ? isEn
                      ? 'Copied!'
                      : 'コピー済'
                    : isEn
                    ? 'Copy Stats Table'
                    : '統計結果をコピー'}
                </span>
              </button>
            </div>

            {chartType === 'xy_scatter' ? (
              regressionResult.valid && (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr
                        style={{
                          borderBottom: '1px solid var(--border-default)',
                          color: 'var(--text-secondary)',
                          textAlign: 'left',
                        }}
                      >
                        <th style={{ padding: '6px 8px' }}>N</th>
                        <th style={{ padding: '6px 8px' }}>{isEn ? 'Slope ± SE' : '傾き ± SE'}</th>
                        <th style={{ padding: '6px 8px' }}>{isEn ? 'Intercept' : '切片'}</th>
                        <th style={{ padding: '6px 8px' }}>Pearson r</th>
                        <th style={{ padding: '6px 8px' }}>R²</th>
                        <th style={{ padding: '6px 8px' }}>p-value</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td style={{ padding: '6px 8px' }}>{regressionResult.n}</td>
                        <td style={{ padding: '6px 8px', fontFamily: 'monospace' }}>
                          {regressionResult.slope.toFixed(4)} ± {regressionResult.seSlope.toFixed(4)}
                        </td>
                        <td style={{ padding: '6px 8px', fontFamily: 'monospace' }}>
                          {regressionResult.intercept.toFixed(4)}
                        </td>
                        <td style={{ padding: '6px 8px', fontFamily: 'monospace' }}>
                          {regressionResult.r.toFixed(4)}
                        </td>
                        <td style={{ padding: '6px 8px', fontFamily: 'monospace', fontWeight: 700 }}>
                          {regressionResult.rSquared.toFixed(4)}
                        </td>
                        <td style={{ padding: '6px 8px', fontFamily: 'monospace', fontWeight: 700 }}>
                          {formatPValue(regressionResult.pValue)} ({regressionResult.stars})
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )
            ) : (
              <>
                {/* Group Descriptive Summary Table */}
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr
                        style={{
                          borderBottom: '1px solid var(--border-default)',
                          color: 'var(--text-secondary)',
                          textAlign: 'left',
                        }}
                      >
                        <th style={{ padding: '5px 8px' }}>{isEn ? 'Group' : 'グループ'}</th>
                        <th style={{ padding: '5px 6px' }}>N</th>
                        <th style={{ padding: '5px 8px' }}>Mean ± SD</th>
                        <th style={{ padding: '5px 8px' }}>SEM</th>
                        <th style={{ padding: '5px 8px' }}>{isEn ? 'Median (IQR)' : '中央値 (IQR)'}</th>
                        <th style={{ padding: '5px 8px', textAlign: 'center' }}>
                          {isEn ? 'Tukey Letter' : 'Tukey符号'}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeGroupSummaries.map((g) => {
                        const ltr = tukeyResult?.letters?.[g.name] || '—';
                        return (
                          <tr
                            key={g.name}
                            style={{ borderBottom: '1px solid var(--border-default)' }}
                          >
                            <td style={{ padding: '5px 8px', fontWeight: 600 }}>{g.name}</td>
                            <td style={{ padding: '5px 6px' }}>{g.n}</td>
                            <td style={{ padding: '5px 8px', fontFamily: 'monospace' }}>
                              {g.mean.toFixed(3)} ± {g.sd.toFixed(3)}
                            </td>
                            <td style={{ padding: '5px 8px', fontFamily: 'monospace' }}>
                              {g.sem.toFixed(3)}
                            </td>
                            <td style={{ padding: '5px 8px', fontFamily: 'monospace' }}>
                              {g.median.toFixed(3)} ({g.iqr.toFixed(3)})
                            </td>
                            <td
                              style={{
                                padding: '5px 8px',
                                textAlign: 'center',
                                fontWeight: 700,
                                color: 'var(--color-primary)',
                              }}
                            >
                              {ltr}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pairwise Multiple Comparisons Matrix */}
                {statResult.valid && statResult.comparisons.length > 0 && (
                  <div style={{ overflowX: 'auto', maxHeight: 220, overflowY: 'auto' }}>
                    <div
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: 'var(--text-secondary)',
                        marginBottom: 4,
                      }}
                    >
                      {isEn ? 'Pairwise Comparisons' : 'ペア別検定・多重比較マトリクス'}
                    </div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr
                          style={{
                            borderBottom: '1px solid var(--border-default)',
                            color: 'var(--text-secondary)',
                            textAlign: 'left',
                          }}
                        >
                          <th style={{ padding: '5px 8px' }}>
                            {isEn ? 'Group A vs Group B' : '比較ペア'}
                          </th>
                          <th style={{ padding: '5px 8px' }}>{isEn ? 'Diff' : '平均差'}</th>
                          <th style={{ padding: '5px 8px' }}>{isEn ? 'Stat' : '統計量'}</th>
                          <th style={{ padding: '5px 8px' }}>p-adj</th>
                          <th style={{ padding: '5px 8px' }}>Sig</th>
                        </tr>
                      </thead>
                      <tbody>
                        {statResult.comparisons.map((c, idx) => (
                          <tr
                            key={`${c.groupA}-${c.groupB}-${idx}`}
                            style={{
                              borderBottom: '1px solid var(--border-default)',
                              background: c.significant ? 'var(--color-primary-dim)' : 'transparent',
                            }}
                          >
                            <td style={{ padding: '5px 8px', fontWeight: 500 }}>
                              {c.groupA} vs {c.groupB}
                            </td>
                            <td style={{ padding: '5px 8px', fontFamily: 'monospace' }}>
                              {c.diff >= 0 ? `+${c.diff.toFixed(3)}` : c.diff.toFixed(3)}
                            </td>
                            <td style={{ padding: '5px 8px', fontFamily: 'monospace' }}>
                              {c.statName} = {c.statValue.toFixed(3)}
                            </td>
                            <td style={{ padding: '5px 8px', fontFamily: 'monospace' }}>
                              {formatPValue(c.pAdj)}
                            </td>
                            <td
                              style={{
                                padding: '5px 8px',
                                fontWeight: 700,
                                color: c.significant
                                  ? 'var(--color-primary)'
                                  : 'var(--text-secondary)',
                              }}
                            >
                              {c.stars}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* ================================================================
            RIGHT COLUMN: Data Input Modes & Publication Figure Styling
            ================================================================ */}
        <div
          className="card"
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {/* Right Column Mode Tabs: Data Input vs Publication Styling */}
          <div
            style={{
              display: 'flex',
              gap: 6,
              background: 'var(--bg-base)',
              padding: 4,
              borderRadius: 8,
              border: '1px solid var(--border-default)',
            }}
          >
            <button
              type="button"
              onClick={() => setRightTab('data')}
              style={{
                flex: 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 6,
                border: 'none',
                cursor: 'pointer',
                fontSize: 12.5,
                fontWeight: 600,
                background: rightTab === 'data' ? 'var(--bg-surface)' : 'transparent',
                color: rightTab === 'data' ? 'var(--color-primary)' : 'var(--text-secondary)',
                boxShadow: rightTab === 'data' ? 'var(--shadow-sm)' : 'none',
              }}
            >
              <TableIcon size={15} />
              <span>{isEn ? 'Data Input (Table / qPCR / DB)' : 'データ入力 (表 / qPCR / DB)'}</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('style')}
              style={{
                flex: 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 6,
                border: 'none',
                cursor: 'pointer',
                fontSize: 12.5,
                fontWeight: 600,
                background: rightTab === 'style' ? 'var(--bg-surface)' : 'transparent',
                color: rightTab === 'style' ? 'var(--color-primary)' : 'var(--text-secondary)',
                boxShadow: rightTab === 'style' ? 'var(--shadow-sm)' : 'none',
              }}
            >
              <Sliders size={15} />
              <span>{isEn ? 'Publication Styling & Axes' : '論文スタイル・軸・配色設定'}</span>
            </button>
          </div>

          {rightTab === 'data' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* Data Input Sub-Mode Selector */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {[
                  {
                    id: 'groups' as InputMode,
                    icon: <TableIcon size={13} />,
                    ja: '1. グループ別データ表',
                    en: '1. Group Columns',
                  },
                  {
                    id: 'qpcr' as InputMode,
                    icon: <Dna size={13} />,
                    ja: '2. RT-qPCR (ΔΔCt)',
                    en: '2. RT-qPCR (ΔΔCt)',
                  },
                  {
                    id: 'xy' as InputMode,
                    icon: <ScatterChart size={13} />,
                    ja: '3. X-Y 散布図データ',
                    en: '3. X-Y Scatter Table',
                  },
                  {
                    id: 'custom_db' as InputMode,
                    icon: <Database size={13} />,
                    ja: '4. カスタムDBから読込',
                    en: '4. Load Custom DB',
                  },
                ].map((m) => {
                  const active = inputMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setInputMode(m.id);
                        if (m.id === 'xy') setChartType('xy_scatter');
                        else if (
                          (m.id === 'groups' || m.id === 'qpcr') &&
                          chartType === 'xy_scatter'
                        ) {
                          setChartType('bar_jitter');
                        }
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '5px 10px',
                        borderRadius: 6,
                        fontSize: 12,
                        fontWeight: active ? 600 : 500,
                        cursor: 'pointer',
                        border: `1px solid ${
                          active ? 'var(--color-primary)' : 'var(--border-default)'
                        }`,
                        background: active ? 'var(--color-primary-dim)' : 'var(--bg-base)',
                        color: active ? 'var(--color-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {m.icon}
                      <span>{isEn ? m.en : m.ja}</span>
                    </button>
                  );
                })}
              </div>

              {/* ============================================================
                  INPUT MODE 1: Group Columns Spreadsheet
                  ============================================================ */}
              {inputMode === 'groups' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 6,
                    }}
                  >
                    <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {isEn
                        ? 'Tip: Paste directly from Excel / CSV / TSV (Ctrl+V) into any cell. Up to 16 groups.'
                        : 'ヒント: ExcelやCSVからセルに直接 Ctrl+V で複数行・複数列を貼り付けできます（最大16群）。'}
                    </span>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        style={{ fontSize: 11.5, padding: '3px 8px', gap: 4 }}
                        onClick={handleAddGroupColumn}
                      >
                        <Plus size={13} />
                        <span>{isEn ? 'Add Group' : 'グループ追加'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        style={{ fontSize: 11.5, padding: '3px 8px', gap: 4 }}
                        onClick={() =>
                          setGroupCols((prev) =>
                            prev.map((c) => ({ ...c, cells: [...c.cells, '', '', '', ''] }))
                          )
                        }
                      >
                        <Plus size={13} />
                        <span>{isEn ? '+4 Rows' : '+4 行追加'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        style={{ fontSize: 11.5, padding: '3px 8px', gap: 4 }}
                        onClick={() => setBulkPasteOpen((o) => !o)}
                      >
                        <ClipboardPaste size={13} />
                        <span>{isEn ? 'Bulk Paste' : '一括貼付'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        style={{
                          fontSize: 11.5,
                          padding: '3px 8px',
                          color: 'var(--color-danger)',
                        }}
                        onClick={() =>
                          setGroupCols((prev) =>
                            prev.map((c) => ({ ...c, cells: Array(6).fill('') }))
                          )
                        }
                      >
                        {isEn ? 'Clear Values' : '数値クリア'}
                      </button>
                    </div>
                  </div>

                  {bulkPasteOpen && (
                    <div
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        background: 'var(--bg-base)',
                        border: '1px solid var(--border-default)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <textarea
                        className="form-input"
                        rows={4}
                        placeholder={
                          isEn
                            ? 'Paste Excel / TSV / CSV table here...\nCol-0\tmutant-1\tOE-1\n42.1\t25.0\t57.3'
                            : 'Excel / TSV / CSV の表をここに貼り付け...\nCol-0\tmutant-1\tOE-1\n42.1\t25.0\t57.3'
                        }
                        value={bulkPasteText}
                        onChange={(e) => setBulkPasteText(e.target.value)}
                        style={{ fontFamily: 'monospace', fontSize: 12 }}
                      />
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
                          <input
                            type="checkbox"
                            checked={bulkHasHeader}
                            onChange={(e) => setBulkHasHeader(e.target.checked)}
                          />
                          <span>{isEn ? 'First row is group names' : '1行目をグループ名として扱う'}</span>
                        </label>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={applyBulkGroupPaste}
                        >
                          {isEn ? 'Apply to Table' : '表に反映'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    style={{
                      overflowX: 'auto',
                      overflowY: 'auto',
                      maxHeight: 430,
                      border: '1px solid var(--border-default)',
                      borderRadius: 8,
                    }}
                  >
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr style={{ background: 'var(--bg-base)' }}>
                          <th
                            style={{
                              padding: '6px 8px',
                              borderBottom: '1px solid var(--border-default)',
                              color: 'var(--text-secondary)',
                              width: 38,
                              textAlign: 'center',
                            }}
                          >
                            #
                          </th>
                          {groupCols.map((col, cIdx) => (
                            <th
                              key={col.id}
                              style={{
                                padding: 4,
                                borderBottom: '1px solid var(--border-default)',
                                borderLeft: '1px solid var(--border-default)',
                                minWidth: 112,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                                <input
                                  type="text"
                                  className="form-input"
                                  value={col.name}
                                  onChange={(e) =>
                                    setGroupCols((prev) =>
                                      prev.map((c, i) =>
                                        i === cIdx ? { ...c, name: e.target.value } : c
                                      )
                                    )
                                  }
                                  onPaste={(e) => handleGroupCellPaste(e, cIdx, 0)}
                                  placeholder={`Group ${cIdx + 1}`}
                                  style={{
                                    padding: '4px 6px',
                                    fontSize: 12,
                                    fontWeight: 700,
                                    height: 28,
                                  }}
                                />
                                {groupCols.length > 2 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveGroupColumn(cIdx)}
                                    title={isEn ? 'Remove group' : 'この列を削除'}
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      color: 'var(--text-secondary)',
                                      cursor: 'pointer',
                                      padding: 2,
                                    }}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {Array.from({ length: maxGroupRows }, (_, rIdx) => (
                          <tr
                            key={`gr-${rIdx}`}
                            style={{ borderBottom: '1px solid var(--border-default)' }}
                          >
                            <td
                              style={{
                                textAlign: 'center',
                                color: 'var(--text-secondary)',
                                fontSize: 11,
                                background: 'var(--bg-base)',
                              }}
                            >
                              {rIdx + 1}
                            </td>
                            {groupCols.map((col, cIdx) => (
                              <td
                                key={`${col.id}-${rIdx}`}
                                style={{
                                  padding: 2,
                                  borderLeft: '1px solid var(--border-default)',
                                }}
                              >
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={col.cells[rIdx] ?? ''}
                                  onChange={(e) => handleGroupCellChange(cIdx, rIdx, e.target.value)}
                                  onPaste={(e) => handleGroupCellPaste(e, cIdx, rIdx)}
                                  placeholder="—"
                                  style={{
                                    width: '100%',
                                    border: 'none',
                                    outline: 'none',
                                    background: 'transparent',
                                    color: 'var(--text-primary)',
                                    padding: '5px 8px',
                                    fontFamily: 'monospace',
                                    fontSize: 12.5,
                                  }}
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ============================================================
                  INPUT MODE 2: RT-qPCR (Delta-Delta Ct) Calculator
                  ============================================================ */}
              {inputMode === 'qpcr' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                      gap: 8,
                      padding: 10,
                      borderRadius: 8,
                      background: 'var(--bg-base)',
                      border: '1px solid var(--border-default)',
                    }}
                  >
                    <div>
                      <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {isEn ? 'Control Group (1.0x)' : '基準コントロール群'}
                      </label>
                      <select
                        className="form-input"
                        style={{ height: 30, fontSize: 12, padding: '3px 8px', marginTop: 2 }}
                        value={qpcrComputed.controlGroup}
                        onChange={(e) => setQpcrControlGroup(e.target.value)}
                      >
                        {Array.from(
                          new Set(qpcrRows.map((r) => r.group.trim()).filter(Boolean))
                        ).map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {isEn ? 'Target Gene' : '標的遺伝子 (Target)'}
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        style={{ height: 30, fontSize: 12, padding: '3px 8px', marginTop: 2 }}
                        value={qpcrTargetGene}
                        onChange={(e) => setQpcrTargetGene(e.target.value)}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {isEn ? 'Reference Gene' : '内部標準 (Reference)'}
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        style={{ height: 30, fontSize: 12, padding: '3px 8px', marginTop: 2 }}
                        value={qpcrRefGene}
                        onChange={(e) => setQpcrRefGene(e.target.value)}
                      />
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 6,
                      fontSize: 11.5,
                    }}
                  >
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {isEn
                        ? `Control Mean ΔCt = ${qpcrComputed.controlMeanDeltaCt.toFixed(3)} → Plotting 2^(-ΔΔCt)`
                        : `コントロール平均 ΔCt = ${qpcrComputed.controlMeanDeltaCt.toFixed(3)} → 相対発現量 2^(-ΔΔCt) を自動プロット中`}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        style={{ fontSize: 11, padding: '3px 8px' }}
                        onClick={() => {
                          setYAxisLabel(
                            isEn
                              ? `Relative ${qpcrTargetGene || 'Gene'} Expression / ${qpcrRefGene || 'Ref'} (2^-ΔΔCt)`
                              : `${qpcrTargetGene || '標的遺伝子'} 相対発現量 (対 ${qpcrRefGene || '内部標準'}, 2^-ΔΔCt)`
                          );
                        }}
                      >
                        {isEn ? 'Set Y-Label' : '遺伝子名をY軸に反映'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        style={{ fontSize: 11, padding: '3px 8px', gap: 4 }}
                        onClick={() => setQpcrBulkOpen((o) => !o)}
                      >
                        <ClipboardPaste size={12} />
                        <span>{isEn ? 'Bulk Paste' : '一括貼付'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        style={{ fontSize: 11, padding: '3px 8px', gap: 4 }}
                        onClick={() =>
                          setQpcrRows((prev) => [
                            ...prev,
                            {
                              id: `qp-${Date.now()}`,
                              group: prev[prev.length - 1]?.group || 'Group',
                              sample: `Rep${prev.length + 1}`,
                              targetCt: '',
                              refCt: '',
                            },
                          ])
                        }
                      >
                        <Plus size={12} />
                        <span>{isEn ? 'Add Row' : '行追加'}</span>
                      </button>
                    </div>
                  </div>

                  {qpcrBulkOpen && (
                    <div
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        background: 'var(--bg-base)',
                        border: '1px solid var(--border-default)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <textarea
                        className="form-input"
                        rows={4}
                        placeholder={
                          isEn
                            ? 'Group\tSample\tTargetCt\tRefCt\nMock\tRep1\t26.4\t18.1'
                            : 'Group\tSample\tTargetCt\tRefCt (または Group\tTargetCt\tRefCt)\nMock\tRep1\t26.4\t18.1'
                        }
                        value={qpcrBulkText}
                        onChange={(e) => setQpcrBulkText(e.target.value)}
                        style={{ fontFamily: 'monospace', fontSize: 12 }}
                      />
                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={applyQpcrBulkPaste}
                        >
                          {isEn ? 'Apply Ct Table' : 'Ctデータを反映'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    style={{
                      overflowX: 'auto',
                      overflowY: 'auto',
                      maxHeight: 380,
                      border: '1px solid var(--border-default)',
                      borderRadius: 8,
                    }}
                  >
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr
                          style={{
                            background: 'var(--bg-base)',
                            borderBottom: '1px solid var(--border-default)',
                            color: 'var(--text-secondary)',
                            textAlign: 'left',
                          }}
                        >
                          <th style={{ padding: '6px 6px' }}>{isEn ? 'Group' : '群 (Group)'}</th>
                          <th style={{ padding: '6px 6px' }}>{isEn ? 'Sample' : 'サンプル'}</th>
                          <th style={{ padding: '6px 6px' }}>Target Ct</th>
                          <th style={{ padding: '6px 6px' }}>Ref Ct</th>
                          <th style={{ padding: '6px 6px' }}>ΔCt</th>
                          <th style={{ padding: '6px 6px' }}>2^-ΔΔCt</th>
                          <th style={{ width: 28 }} />
                        </tr>
                      </thead>
                      <tbody>
                        {qpcrRows.map((row, idx) => {
                          const tCt = parseFloat(row.targetCt);
                          const rCt = parseFloat(row.refCt);
                          const valid =
                            row.group.trim() !== '' && Number.isFinite(tCt) && Number.isFinite(rCt);
                          const dCt = valid ? tCt - rCt : NaN;
                          const fc = valid
                            ? Math.pow(2, -(dCt - qpcrComputed.controlMeanDeltaCt))
                            : NaN;

                          return (
                            <tr
                              key={row.id}
                              style={{ borderBottom: '1px solid var(--border-default)' }}
                            >
                              <td style={{ padding: 3 }}>
                                <input
                                  type="text"
                                  className="form-input"
                                  style={{ height: 27, padding: '2px 6px', fontSize: 12 }}
                                  value={row.group}
                                  onPaste={(e) => handleQpcrPaste(e, idx)}
                                  onChange={(e) =>
                                    setQpcrRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx ? { ...r, group: e.target.value } : r
                                      )
                                    )
                                  }
                                />
                              </td>
                              <td style={{ padding: 3 }}>
                                <input
                                  type="text"
                                  className="form-input"
                                  style={{ height: 27, padding: '2px 6px', fontSize: 12 }}
                                  value={row.sample}
                                  onChange={(e) =>
                                    setQpcrRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx ? { ...r, sample: e.target.value } : r
                                      )
                                    )
                                  }
                                />
                              </td>
                              <td style={{ padding: 3 }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  className="form-input"
                                  style={{
                                    height: 27,
                                    padding: '2px 6px',
                                    fontSize: 12,
                                    fontFamily: 'monospace',
                                  }}
                                  value={row.targetCt}
                                  onPaste={(e) => handleQpcrPaste(e, idx)}
                                  onChange={(e) =>
                                    setQpcrRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx ? { ...r, targetCt: e.target.value } : r
                                      )
                                    )
                                  }
                                />
                              </td>
                              <td style={{ padding: 3 }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  className="form-input"
                                  style={{
                                    height: 27,
                                    padding: '2px 6px',
                                    fontSize: 12,
                                    fontFamily: 'monospace',
                                  }}
                                  value={row.refCt}
                                  onChange={(e) =>
                                    setQpcrRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx ? { ...r, refCt: e.target.value } : r
                                      )
                                    )
                                  }
                                />
                              </td>
                              <td
                                style={{
                                  padding: '4px 6px',
                                  fontFamily: 'monospace',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {Number.isFinite(dCt) ? dCt.toFixed(2) : '—'}
                              </td>
                              <td
                                style={{
                                  padding: '4px 6px',
                                  fontFamily: 'monospace',
                                  fontWeight: 700,
                                  color: 'var(--color-primary)',
                                }}
                              >
                                {Number.isFinite(fc) ? fc.toFixed(3) : '—'}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQpcrRows((prev) =>
                                      prev.length > 2 ? prev.filter((_, i) => i !== idx) : prev
                                    )
                                  }
                                  style={{
                                    background: 'none',
                                    border: 'none',
                                    color: 'var(--text-secondary)',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ============================================================
                  INPUT MODE 3: X-Y Scatter Table
                  ============================================================ */}
              {inputMode === 'xy' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 6,
                    }}
                  >
                    <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {isEn
                        ? 'Paste 2-column (X, Y) or 3-column (X, Y, Label) data from Excel directly.'
                        : 'Excel等から (X, Y) または (X, Y, ラベル) 列を直接 Ctrl+V で貼り付け可能です。'}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        style={{ fontSize: 11.5, padding: '3px 8px', gap: 4 }}
                        onClick={() =>
                          setXyRows((prev) => [
                            ...prev,
                            { id: `xy-${Date.now()}-1`, x: '', y: '', label: '' },
                            { id: `xy-${Date.now()}-2`, x: '', y: '', label: '' },
                            { id: `xy-${Date.now()}-3`, x: '', y: '', label: '' },
                          ])
                        }
                      >
                        <Plus size={13} />
                        <span>{isEn ? '+3 Rows' : '+3 行追加'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        style={{ fontSize: 11.5, padding: '3px 8px', color: 'var(--color-danger)' }}
                        onClick={() =>
                          setXyRows(
                            Array.from({ length: 6 }, (_, i) => ({
                              id: `xy-clr-${i}`,
                              x: '',
                              y: '',
                              label: '',
                            }))
                          )
                        }
                      >
                        {isEn ? 'Clear' : 'クリア'}
                      </button>
                    </div>
                  </div>

                  <div
                    style={{
                      overflowX: 'auto',
                      overflowY: 'auto',
                      maxHeight: 400,
                      border: '1px solid var(--border-default)',
                      borderRadius: 8,
                    }}
                  >
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr
                          style={{
                            background: 'var(--bg-base)',
                            borderBottom: '1px solid var(--border-default)',
                            color: 'var(--text-secondary)',
                            textAlign: 'left',
                          }}
                        >
                          <th style={{ padding: '6px 8px', width: 36 }}>#</th>
                          <th style={{ padding: '6px 8px' }}>X</th>
                          <th style={{ padding: '6px 8px' }}>Y</th>
                          <th style={{ padding: '6px 8px' }}>
                            {isEn ? 'Label (Optional)' : 'ラベル (任意)'}
                          </th>
                          <th style={{ width: 28 }} />
                        </tr>
                      </thead>
                      <tbody>
                        {xyRows.map((r, idx) => (
                          <tr
                            key={r.id}
                            style={{ borderBottom: '1px solid var(--border-default)' }}
                          >
                            <td style={{ padding: '4px 8px', color: 'var(--text-secondary)' }}>
                              {idx + 1}
                            </td>
                            <td style={{ padding: 3 }}>
                              <input
                                type="text"
                                inputMode="decimal"
                                className="form-input"
                                style={{
                                  height: 28,
                                  padding: '3px 7px',
                                  fontFamily: 'monospace',
                                  fontSize: 12,
                                }}
                                value={r.x}
                                onPaste={(e) => handleXYPaste(e, idx)}
                                onChange={(e) =>
                                  setXyRows((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, x: e.target.value } : item
                                    )
                                  )
                                }
                              />
                            </td>
                            <td style={{ padding: 3 }}>
                              <input
                                type="text"
                                inputMode="decimal"
                                className="form-input"
                                style={{
                                  height: 28,
                                  padding: '3px 7px',
                                  fontFamily: 'monospace',
                                  fontSize: 12,
                                }}
                                value={r.y}
                                onChange={(e) =>
                                  setXyRows((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, y: e.target.value } : item
                                    )
                                  )
                                }
                              />
                            </td>
                            <td style={{ padding: 3 }}>
                              <input
                                type="text"
                                className="form-input"
                                style={{ height: 28, padding: '3px 7px', fontSize: 12 }}
                                value={r.label}
                                onChange={(e) =>
                                  setXyRows((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, label: e.target.value } : item
                                    )
                                  )
                                }
                              />
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <button
                                type="button"
                                onClick={() =>
                                  setXyRows((prev) =>
                                    prev.length > 2 ? prev.filter((_, i) => i !== idx) : prev
                                  )
                                }
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: 'var(--text-secondary)',
                                  cursor: 'pointer',
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ============================================================
                  INPUT MODE 4: Load from Custom Database (/api/custom-databases)
                  ============================================================ */}
              {inputMode === 'custom_db' && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                    padding: 12,
                    borderRadius: 8,
                    background: 'var(--bg-base)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                      {isEn
                        ? 'Import Numeric Columns from Custom Databases'
                        : 'カスタムDBから数値データを集計・読込'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={fetchCustomDatabases}
                      disabled={dbLoading}
                      style={{ gap: 4, fontSize: 11.5 }}
                    >
                      <RefreshCw size={13} />
                      <span>{isEn ? 'Refresh' : '更新'}</span>
                    </button>
                  </div>

                  {dbError && (
                    <div style={{ fontSize: 12, color: 'var(--color-danger)' }}>{dbError}</div>
                  )}

                  {!dbLoading && customDbs.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', padding: '12px 0' }}>
                      {isEn
                        ? 'No Custom Databases found yet. Create a database in Custom Databases or try one of the 1-click Sample Datasets above.'
                        : 'カスタムデータベースがまだ登録されていません。左メニュー「カスタムDB」で作成するか、上部の「サンプル読込」をお試しください。'}
                    </div>
                  ) : (
                    <>
                      <div>
                        <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {isEn ? 'Select Custom Database' : 'データベースを選択'}
                        </label>
                        <select
                          className="form-input"
                          style={{ marginTop: 4, fontSize: 12.5 }}
                          value={selectedDbId}
                          onChange={(e) => setSelectedDbId(e.target.value)}
                        >
                          {customDbs.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name} ({d.item_count ?? 0} {isEn ? 'records' : '件'})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className={`btn btn-sm ${
                            dbImportTarget === 'grouped' ? 'btn-primary' : 'btn-secondary'
                          }`}
                          style={{ flex: 1, fontSize: 12 }}
                          onClick={() => setDbImportTarget('grouped')}
                        >
                          {isEn ? 'Group Comparison (Bar / Box)' : 'カテゴリ別グループ比較'}
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${
                            dbImportTarget === 'xy' ? 'btn-primary' : 'btn-secondary'
                          }`}
                          style={{ flex: 1, fontSize: 12 }}
                          onClick={() => setDbImportTarget('xy')}
                        >
                          {isEn ? 'X-Y Scatter & Regression' : 'X-Y 散布図・相関分析'}
                        </button>
                      </div>

                      {dbItemsLoading ? (
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {isEn ? 'Loading records...' : 'レコードを読み込み中...'}
                        </div>
                      ) : dbImportTarget === 'grouped' ? (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <div>
                            <label
                              style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}
                            >
                              {isEn ? 'Group Category Column' : 'グループ分け列 (カテゴリ)'}
                            </label>
                            <select
                              className="form-input"
                              style={{ marginTop: 3, fontSize: 12 }}
                              value={dbGroupCol}
                              onChange={(e) => setDbGroupCol(e.target.value)}
                            >
                              {availableDbColumns.map((c) => (
                                <option key={c.key} value={c.key}>
                                  {c.name} ({c.key})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label
                              style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}
                            >
                              {isEn ? 'Numeric Value Column (Y)' : '数値データ列 (Y軸)'}
                            </label>
                            <select
                              className="form-input"
                              style={{ marginTop: 3, fontSize: 12 }}
                              value={dbValueCol}
                              onChange={(e) => setDbValueCol(e.target.value)}
                            >
                              {availableDbColumns.map((c) => (
                                <option key={c.key} value={c.key}>
                                  {c.name} {c.type === 'number' ? '[数値]' : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <div>
                            <label
                              style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}
                            >
                              {isEn ? 'X Numeric Column' : 'X軸 数値列'}
                            </label>
                            <select
                              className="form-input"
                              style={{ marginTop: 3, fontSize: 12 }}
                              value={dbXCol}
                              onChange={(e) => setDbXCol(e.target.value)}
                            >
                              {availableDbColumns.map((c) => (
                                <option key={c.key} value={c.key}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label
                              style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}
                            >
                              {isEn ? 'Y Numeric Column' : 'Y軸 数値列'}
                            </label>
                            <select
                              className="form-input"
                              style={{ marginTop: 3, fontSize: 12 }}
                              value={dbYCol}
                              onChange={(e) => setDbYCol(e.target.value)}
                            >
                              {availableDbColumns.map((c) => (
                                <option key={c.key} value={c.key}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={handleImportFromCustomDb}
                        disabled={dbItemsLoading || dbItems.length === 0}
                        style={{ alignSelf: 'flex-end', fontWeight: 600, gap: 6 }}
                      >
                        <Database size={14} />
                        <span>
                          {isEn ? 'Load into Graph & Analyze' : 'データ表に読み込んで統計グラフ作成'}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* ================================================================
               PUBLICATION STYLING CONTROLS TAB
               ================================================================ */
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 12.5 }}>
              {/* Titles & Axis Labels */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {isEn ? 'Chart Title' : 'グラフタイトル'}
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    style={{ marginTop: 3, fontSize: 12.5 }}
                    value={chartTitle}
                    onChange={(e) => setChartTitle(e.target.value)}
                    placeholder={isEn ? 'Optional title' : 'タイトル (空欄で非表示)'}
                  />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      {isEn ? 'X-Axis Label' : 'X軸ラベル'}
                    </label>
                    <input
                      type="text"
                      className="form-input"
                      style={{ marginTop: 3, fontSize: 12.5 }}
                      value={xAxisLabel}
                      onChange={(e) => setXAxisLabel(e.target.value)}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      {isEn ? 'Y-Axis Label' : 'Y軸ラベル'}
                    </label>
                    <input
                      type="text"
                      className="form-input"
                      style={{ marginTop: 3, fontSize: 12.5 }}
                      value={yAxisLabel}
                      onChange={(e) => setYAxisLabel(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* Axis Ranges & Error Bars */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                  gap: 8,
                  padding: 10,
                  borderRadius: 8,
                  background: 'var(--bg-base)',
                  border: '1px solid var(--border-default)',
                }}
              >
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {isEn ? 'Y-Axis Min' : 'Y軸 最小値'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="form-input"
                    style={{ marginTop: 3, fontSize: 12, height: 30 }}
                    placeholder="Auto"
                    value={yMinManual}
                    onChange={(e) => setYMinManual(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {isEn ? 'Y-Axis Max' : 'Y軸 最大値'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="form-input"
                    style={{ marginTop: 3, fontSize: 12, height: 30 }}
                    placeholder="Auto"
                    value={yMaxManual}
                    onChange={(e) => setYMaxManual(e.target.value)}
                  />
                </div>
                {chartType === 'xy_scatter' ? (
                  <>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {isEn ? 'X-Axis Min' : 'X軸 最小値'}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="form-input"
                        style={{ marginTop: 3, fontSize: 12, height: 30 }}
                        placeholder="Auto"
                        value={xMinManual}
                        onChange={(e) => setXMinManual(e.target.value)}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {isEn ? 'X-Axis Max' : 'X軸 最大値'}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="form-input"
                        style={{ marginTop: 3, fontSize: 12, height: 30 }}
                        placeholder="Auto"
                        value={xMaxManual}
                        onChange={(e) => setXMaxManual(e.target.value)}
                      />
                    </div>
                  </>
                ) : (
                  <div>
                    <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      {isEn ? 'Error Bars' : 'エラーバー種別'}
                    </label>
                    <select
                      className="form-input"
                      style={{ marginTop: 3, fontSize: 12, height: 30, padding: '3px 8px' }}
                      value={errorBarType}
                      onChange={(e) => setErrorBarType(e.target.value as ErrorBarType)}
                    >
                      <option value="sd">{isEn ? 'Mean ± SD' : '標準偏差 (SD)'}</option>
                      <option value="sem">{isEn ? 'Mean ± SEM' : '標準誤差 (SEM)'}</option>
                      <option value="ci95">{isEn ? 'Mean ± 95% CI' : '95% 信頼区間 (95% CI)'}</option>
                      <option value="none">{isEn ? 'None' : 'なし'}</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Font & Color Palette */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {isEn ? 'Publication Font' : '論文フォント'}
                  </label>
                  <select
                    className="form-input"
                    style={{ marginTop: 3, fontSize: 12.5 }}
                    value={fontFamily}
                    onChange={(e) => setFontFamily(e.target.value as FontId)}
                  >
                    <option value="Arial">Arial (Nature / Cell / Science)</option>
                    <option value="Helvetica">Helvetica</option>
                    <option value="Times New Roman">Times New Roman</option>
                    <option value="IBM Plex Sans">IBM Plex Sans</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {isEn ? 'Font Size & X-Label Angle' : '文字サイズ・X軸角度'}
                  </label>
                  <div style={{ display: 'flex', gap: 6, marginTop: 3 }}>
                    <select
                      className="form-input"
                      style={{ fontSize: 12 }}
                      value={baseFontSize}
                      onChange={(e) => setBaseFontSize(Number(e.target.value))}
                    >
                      {[11, 12, 13, 14, 15, 16].map((sz) => (
                        <option key={sz} value={sz}>
                          {sz} px
                        </option>
                      ))}
                    </select>
                    <select
                      className="form-input"
                      style={{ fontSize: 12 }}
                      value={xLabelRotation}
                      onChange={(e) => setXLabelRotation(Number(e.target.value) as 0 | -30 | -45)}
                    >
                      <option value={0}>0°</option>
                      <option value={-30}>-30°</option>
                      <option value={-45}>-45°</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Color Palette Picker with Swatch Preview */}
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {isEn ? 'Color Palette' : 'カラーパレット'}
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                  {(Object.keys(PALETTES) as PaletteId[]).map((pid) => {
                    const p = PALETTES[pid];
                    const selected = paletteId === pid;
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => setPaletteId(pid)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '6px 10px',
                          borderRadius: 7,
                          cursor: 'pointer',
                          border: `1px solid ${
                            selected ? 'var(--color-primary)' : 'var(--border-default)'
                          }`,
                          background: selected ? 'var(--color-primary-dim)' : 'var(--bg-base)',
                          color: 'var(--text-primary)',
                          fontSize: 12,
                          fontWeight: selected ? 600 : 400,
                        }}
                      >
                        <span>{isEn ? p.labelEn : p.labelJa}</span>
                        <span style={{ display: 'inline-flex', gap: 3 }}>
                          {p.colors.slice(0, 6).map((hex, i) => (
                            <span
                              key={i}
                              style={{
                                width: 13,
                                height: 13,
                                borderRadius: 3,
                                background: hex,
                                border: '1px solid rgba(0,0,0,0.2)',
                              }}
                            />
                          ))}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Geometry Sliders */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 10,
                  padding: 10,
                  borderRadius: 8,
                  background: 'var(--bg-base)',
                  border: '1px solid var(--border-default)',
                }}
              >
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {isEn ? `Bar / Box Width (${Math.round(barWidthRatio * 100)}%)` : `棒・箱の幅 (${Math.round(barWidthRatio * 100)}%)`}
                  </label>
                  <input
                    type="range"
                    min={0.3}
                    max={0.85}
                    step={0.05}
                    value={barWidthRatio}
                    onChange={(e) => setBarWidthRatio(parseFloat(e.target.value))}
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {isEn ? `Dot Size (${dotRadius.toFixed(1)} px)` : `ドット半径 (${dotRadius.toFixed(1)} px)`}
                  </label>
                  <input
                    type="range"
                    min={2.0}
                    max={7.5}
                    step={0.3}
                    value={dotRadius}
                    onChange={(e) => setDotRadius(parseFloat(e.target.value))}
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {isEn ? `Dot Opacity (${Math.round(dotOpacity * 100)}%)` : `ドット不透明度 (${Math.round(dotOpacity * 100)}%)`}
                  </label>
                  <input
                    type="range"
                    min={0.25}
                    max={1.0}
                    step={0.05}
                    value={dotOpacity}
                    onChange={(e) => setDotOpacity(parseFloat(e.target.value))}
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {isEn ? `Dot Jitter Spread (${Math.round(jitterSpan * 100)}%)` : `ドットの横散らばり (${Math.round(jitterSpan * 100)}%)`}
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={0.36}
                    step={0.02}
                    value={jitterSpan}
                    onChange={(e) => setJitterSpan(parseFloat(e.target.value))}
                    style={{ width: '100%' }}
                  />
                </div>
              </div>

              {/* Canvas Background, Dots, Gridlines & Axes Frame Toggles */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 12,
                  alignItems: 'center',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--bg-base)',
                  border: '1px solid var(--border-default)',
                }}
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {isEn ? 'Background:' : '背景:'}
                  </span>
                  <button
                    type="button"
                    className={`btn btn-sm ${canvasBg === 'white' ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ padding: '2px 8px', fontSize: 11.5 }}
                    onClick={() => setCanvasBg('white')}
                  >
                    {isEn ? 'White' : '白背景'}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      canvasBg === 'transparent' ? 'btn-primary' : 'btn-secondary'
                    }`}
                    style={{ padding: '2px 8px', fontSize: 11.5 }}
                    onClick={() => setCanvasBg('transparent')}
                  >
                    {isEn ? 'Transparent' : '透過'}
                  </button>
                </div>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showReplicateDots}
                    onChange={(e) => setShowReplicateDots(e.target.checked)}
                  />
                  <span>{isEn ? 'Individual Dots' : '個別プロット表示'}</span>
                </label>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showGridlines}
                    onChange={(e) => setShowGridlines(e.target.checked)}
                  />
                  <span>{isEn ? 'Gridlines' : '補助グリッド線'}</span>
                </label>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={startYAtZero}
                    onChange={(e) => setStartYAtZero(e.target.checked)}
                  />
                  <span>{isEn ? 'Include Y = 0' : 'Y=0 を含める'}</span>
                </label>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={boxFrame}
                    onChange={(e) => setBoxFrame(e.target.checked)}
                  />
                  <span>{isEn ? 'Full Box Frame' : '四方枠で囲む'}</span>
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
