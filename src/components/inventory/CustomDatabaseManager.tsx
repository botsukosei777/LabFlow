import React, { useState, useEffect, useMemo, useRef, useCallback, useContext } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import * as XLSX from 'xlsx';
import {
  Database as DatabaseIcon, Plus, Search, Trash2, Download, Upload,
  Check, X, Save, Undo2, Redo2, ArrowUp, ArrowDown, Copy,
  Sparkles, AlertTriangle, Grid3X3, FileSpreadsheet, ChevronDown,
  Columns, Rows, Settings2, ArrowLeft, ArrowRight, Minus, Dna,
  Pin, Folder, PanelLeftOpen, SlidersHorizontal
} from 'lucide-react';
import { api } from '../../api/client';
import { ToastContext } from '../../App';
import {
  type ColumnDef,
  type ColumnCategory,
  type CustomDb,
  type CustomDbItem,
  type BoxLayoutConfig,
  PRESET_TEMPLATES,
  COLUMN_CATEGORY_META,
  cleanDnaSequence,
  calcSequenceLength,
  calcTmValue,
  calcGcPercent,
  indexToExcelCol,
  createBlankColumns,
  formatCellDisplayValue,
  resolveBoxLayoutConfig,
} from './customDbTypes';
import { FreezerBoxView, type FreezerBoxRowItem } from './FreezerBoxView';
import { CustomDbOrganizerSidebar } from './CustomDbOrganizerSidebar';
import { useUnsavedChangesGuard } from '../shared/UnsavedChangesGuard';
import {
  type NumericToken,
  type FillMode,
  isIsoDateString,
  extractNumericTokens,
  generateFilledString,
  coerceFilledValueForColumn,
  buildFillPreviewSamples,
} from './spreadsheetFillUtils';

// Re-export for backwards compatibility
export {
  PRESET_TEMPLATES,
  cleanDnaSequence,
  calcSequenceLength,
  calcTmValue,
  type ColumnDef,
  type CustomDb,
  type CustomDbItem,
};

interface GridRow {
  rowUid: string;
  id?: number; // existing DB item id (undefined for unsaved blank/new rows)
  data: Record<string, any>;
}

interface SnapshotState {
  columns: ColumnDef[];
  rows: GridRow[];
}

interface ContextMenuState {
  x: number;
  y: number;
  kind: 'col' | 'row' | 'cell';
  colIdx: number;
  rowIdx: number;
}

interface FillDragState {
  startRowIdx: number;
  startColIdx: number;
  endRowIdx: number;
  endColIdx: number;
}

interface FillOptionsMenuState {
  x: number;
  y: number;
  sourceRowIdx: number;
  sourceColIdx: number;
  targetCells: Array<{ rowIdx: number; colIdx: number }>;
  rawSourceValue: any;
  sourceText: string;
  sourceColType: ColumnCategory;
  tokens: NumericToken[];
  isIsoDate: boolean;
  step: number;
  keepZeroPad: boolean;
}

const MIN_VISIBLE_ROWS = 50;

const COLUMN_CATEGORY_LABEL_EN: Record<ColumnCategory, string> = {
  text: 'Text (No auto-convert)',
  number: 'Number',
  counter: 'Counter (− / ＋)',
  radio: 'Radio (Quick toggle)',
  date: 'Date (Calendar)',
  sequence: 'DNA Sequence (Auto Length/Tm)',
  select: 'Dropdown',
  tags: 'Tags (Multi-value)',
  checkbox: 'Checkbox',
  textarea: 'Long Text',
};

const PRESET_TEMPLATE_EN: Record<
  string,
  {
    name: string;
    description: string;
    columns: Record<string, { name: string; options?: string[] }>;
  }
> = {
  primers: {
    name: 'Primers / Nucleic Acid Oligos',
    description: 'Manage PCR, qPCR, sequencing & FISH probe sequences, length, Tm, order status, and validation',
    columns: {
      primer_code: { name: 'Primer ID' },
      oligo_type: { name: 'Type', options: ['PCR Primer', 'qPCR Primer', 'Sequencing', 'FISH Oligo', 'Cloning', 'Other'] },
      sequence: { name: "Sequence (5'→3')" },
      length: { name: 'Length (bp)' },
      tm: { name: 'Tm (°C)' },
      projects: { name: 'Project' },
      purpose: { name: 'Purpose' },
      pair_primer: { name: 'Pair Primer' },
      order_status: { name: 'Order Status', options: ['Not Ordered', 'Ordered (Pending)', 'Delivered (Ready)', 'Out of Stock / Reorder'] },
      order_date: { name: 'Order Date' },
      worked: { name: 'Performance', options: ['Good', 'Weak', 'Untested', 'Failed'] },
      storage_location: { name: 'Storage' },
      notes: { name: 'Notes' },
    },
  },
  transformants: {
    name: 'Transformants & Lines',
    description: 'Track plant/animal/microbial transformants, strains, transgenes, generation, progeny count, and genotyping',
    columns: {
      individual_id: { name: 'Line / ID' },
      projects: { name: 'Project' },
      background_strain: { name: 'Strain / Cultivar' },
      transgenes: { name: 'Transgenes' },
      genotyped: { name: 'Genotyping', options: ['Pending', 'Done (+)', 'Done (-)'] },
      generation: { name: 'Generation' },
      progeny_count: { name: 'Progeny Count' },
      selection_marker: { name: 'Selection Marker' },
      storage_location: { name: 'Storage' },
      notes: { name: 'Phenotype / Notes' },
    },
  },
  antibodies: {
    name: 'Antibodies',
    description: 'Manage primary/secondary antibodies, host species, antigen, dilution, validation, conjugate, and applications',
    columns: {
      antibody_id: { name: 'Antibody ID' },
      ab_type: { name: 'Primary / Secondary', options: ['Primary', 'Secondary'] },
      host_animal: { name: 'Host Species', options: ['Rabbit', 'Mouse', 'Goat', 'Rat', 'Guinea Pig', 'Chicken', 'Donkey', 'Other'] },
      antigen: { name: 'Antigen / Epitope' },
      worked: { name: 'Validation', options: ['Good', 'Weak', 'Untested', 'Failed'] },
      conjugate: { name: 'Conjugate' },
      applications: { name: 'Applications' },
      clonality: { name: 'Clonality' },
      storage_location: { name: 'Storage' },
      notes: { name: 'Dilution / Notes' },
    },
  },
};

function makeRowUid(): string {
  return `r_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function isRowNonEmpty(data: Record<string, any>, columns: ColumnDef[]): boolean {
  for (const col of columns) {
    if (col.computed) continue;
    const v = data[col.key];
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (typeof v === 'boolean' && v === false) continue;
    return true;
  }
  return false;
}

function padGridRows(existingRows: GridRow[], minCount = MIN_VISIBLE_ROWS): GridRow[] {
  const padded = [...existingRows];
  const target = Math.max(minCount, padded.length);
  while (padded.length < target) {
    padded.push({ rowUid: makeRowUid(), data: {} });
  }
  return padded;
}

function recomputeSequenceRow(data: Record<string, any>, columns: ColumnDef[]): Record<string, any> {
  const seqCol = columns.find(c => c.type === 'sequence');
  if (!seqCol) return data;
  const rawSeq = String(data[seqCol.key] || '');
  if (!rawSeq.trim()) {
    const next = { ...data };
    columns.forEach(c => {
      if (c.computed && (c.key === 'length' || c.key === 'tm' || c.key === 'gc')) {
        next[c.key] = '';
      }
    });
    return next;
  }
  const len = calcSequenceLength(rawSeq);
  const tm = calcTmValue(rawSeq);
  const gc = calcGcPercent(rawSeq);
  const next = { ...data };
  columns.forEach(c => {
    if (c.computed || c.key === 'length' || c.key === 'tm' || c.key === 'gc') {
      if (c.key === 'length') next[c.key] = len;
      else if (c.key === 'tm') next[c.key] = tm;
      else if (c.key === 'gc') next[c.key] = gc;
    }
  });
  return next;
}

export const CustomDatabaseManager: React.FC = () => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const { addToast } = useContext(ToastContext);
  const [searchParams, setSearchParams] = useSearchParams();

  const getCategoryLabel = useCallback(
    (cat: ColumnCategory) => (isEn ? COLUMN_CATEGORY_LABEL_EN[cat] : COLUMN_CATEGORY_META[cat].label),
    [isEn]
  );

  // Databases & active sheet
  const [databases, setDatabases] = useState<CustomDb[]>([]);
  const [activeDbId, setActiveDbId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [sheetLoading, setSheetLoading] = useState(false);

  // Search-centered Database Organizer UI state
  const [organizerOpen, setOrganizerOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('labflow_custom_db_organizer_open') === 'true';
    } catch {
      return false;
    }
  });
  const [tabFilterQuery, setTabFilterQuery] = useState('');
  const [organizeModalDb, setOrganizeModalDb] = useState<CustomDb | null>(null);
  const [orgName, setOrgName] = useState('');
  const [orgFolder, setOrgFolder] = useState('');
  const [orgDescription, setOrgDescription] = useState('');
  const [orgPinned, setOrgPinned] = useState(false);
  const [orgViewMode, setOrgViewMode] = useState<'sheet' | 'box'>('sheet');
  const [orgSaving, setOrgSaving] = useState(false);
  const pendingJumpItemIdRef = useRef<number | null>(null);

  const toggleOrganizerOpen = useCallback((next?: boolean) => {
    setOrganizerOpen(prev => {
      const val = typeof next === 'boolean' ? next : !prev;
      try {
        localStorage.setItem('labflow_custom_db_organizer_open', String(val));
      } catch {
        // Ignore storage errors
      }
      return val;
    });
  }, []);

  // Live Spreadsheet & Box Map State
  const [viewMode, setViewMode] = useState<'sheet' | 'box'>('sheet');
  const [sheetName, setSheetName] = useState('');
  const [columns, setColumns] = useState<ColumnDef[]>([]);
  const [rows, setRows] = useState<GridRow[]>([]);
  const [boxConfig, setBoxConfig] = useState<BoxLayoutConfig>(() =>
    resolveBoxLayoutConfig(undefined, [])
  );
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedTime, setLastSavedTime] = useState<string>('');

  // Undo / Redo history
  const [undoStack, setUndoStack] = useState<SnapshotState[]>([]);
  const [redoStack, setRedoStack] = useState<SnapshotState[]>([]);

  // Selection, search, sort & visual features
  const [selectedCell, setSelectedCell] = useState<{ rowIdx: number; colIdx: number } | null>(null);
  const [editingCell, setEditingCell] = useState<{ rowIdx: number; colIdx: number } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightDuplicates, setHighlightDuplicates] = useState(false);
  const [sortConfig, setSortConfig] = useState<{ colKey: string; dir: 'asc' | 'desc' } | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [optionEditColIdx, setOptionEditColIdx] = useState<number | null>(null);
  const [optionEditText, setOptionEditText] = useState('');

  // Excel-like Drag-Fill Handle & Auto-Fill Series Menu
  const [fillDrag, setFillDrag] = useState<FillDragState | null>(null);
  const fillDragRef = useRef<FillDragState | null>(null);
  fillDragRef.current = fillDrag;
  const [fillOptionsMenu, setFillOptionsMenu] = useState<FillOptionsMenuState | null>(null);

  // Create Sheet / Excel Import UI
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [excelSheetPicker, setExcelSheetPicker] = useState<{
    fileName: string;
    workbook: XLSX.WorkBook;
    sheetNames: string[];
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const resizingRef = useRef<{ colIdx: number; startX: number; startW: number } | null>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);

  const activeDb = useMemo(
    () => databases.find(d => d.id === activeDbId) || null,
    [databases, activeDbId]
  );

  // ─── History Helpers ──────────────────────────────────────────────────────
  const pushUndo = useCallback((currCols: ColumnDef[], currRows: GridRow[]) => {
    setUndoStack(prev => [
      ...prev.slice(-49),
      {
        columns: currCols.map(c => ({ ...c, options: c.options ? [...c.options] : undefined })),
        rows: currRows.map(r => ({ ...r, data: { ...r.data } })),
      },
    ]);
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack(prev => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1]!;
      setRedoStack(r => [...r.slice(-49), { columns, rows }]);
      setColumns(last.columns);
      setRows(last.rows);
      setIsDirty(true);
      return prev.slice(0, -1);
    });
  }, [columns, rows]);

  const handleRedo = useCallback(() => {
    setRedoStack(prev => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1]!;
      setUndoStack(u => [...u.slice(-49), { columns, rows }]);
      setColumns(next.columns);
      setRows(next.rows);
      setIsDirty(true);
      return prev.slice(0, -1);
    });
  }, [columns, rows]);

  // ─── Load Databases & Active Sheet ────────────────────────────────────────
  const fetchDatabases = useCallback(async (selectId?: number) => {
    setLoading(true);
    try {
      const list = await api.get<CustomDb[]>('/custom-databases');
      const safeList = list || [];
      setDatabases(safeList);

      // Auto-open organizer sidebar once user has 4+ databases (only if they haven't explicitly set a preference)
      try {
        if (safeList.length >= 4 && localStorage.getItem('labflow_custom_db_organizer_open') === null) {
          setOrganizerOpen(true);
        }
      } catch {
        // Ignore storage errors
      }

      const urlDbId = Number(searchParams.get('dbId'));
      const urlItemId = Number(searchParams.get('itemId'));
      if (!selectId && Number.isInteger(urlDbId) && urlDbId > 0 && safeList.some(d => d.id === urlDbId)) {
        if (Number.isInteger(urlItemId) && urlItemId > 0) {
          pendingJumpItemIdRef.current = urlItemId;
        }
        setActiveDbId(urlDbId);
      } else if (selectId) {
        setActiveDbId(selectId);
      } else if (!activeDbId && safeList.length > 0) {
        setActiveDbId(safeList[0]!.id);
      }
    } catch (err: any) {
      console.error('Failed to load custom databases:', err);
      addToast('error', isEn ? 'Failed to load custom databases' : 'カスタムデータベースの読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  }, [activeDbId, addToast, isEn, searchParams]);

  useEffect(() => {
    fetchDatabases();
  }, []);

  // Deep-link watcher when navigating via Ctrl+K (?tab=custom_db&dbId=...&itemId=...)
  const urlDbIdParam = searchParams.get('dbId');
  const urlItemIdParam = searchParams.get('itemId');
  useEffect(() => {
    if (!urlDbIdParam || databases.length === 0) return;
    const targetDbId = Number(urlDbIdParam);
    const targetItemId = urlItemIdParam ? Number(urlItemIdParam) : null;
    if (Number.isInteger(targetDbId) && targetDbId > 0 && databases.some(d => d.id === targetDbId)) {
      if (targetItemId && Number.isInteger(targetItemId) && targetItemId > 0) {
        pendingJumpItemIdRef.current = targetItemId;
      }
      if (activeDbId !== targetDbId) {
        setActiveDbId(targetDbId);
      } else if (targetItemId) {
        // Already on target DB: jump straight to row
        const matchRow = rows.find(r => r.id === targetItemId);
        if (matchRow) {
          pendingJumpItemIdRef.current = null;
          setViewMode('sheet');
          setSortConfig(null);
          setSearchQuery('');
          const idx = rows.findIndex(r => r.id === targetItemId);
          if (idx >= 0) {
            setSelectedCell({ rowIdx: idx, colIdx: 0 });
            setTimeout(() => {
              const trEl = gridContainerRef.current?.querySelector(
                `tr[data-row-uid="${matchRow.rowUid}"]`
              ) as HTMLElement | null;
              trEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 60);
          }
        }
      }
      setSearchParams(
        prev => {
          const next = new URLSearchParams(prev);
          next.delete('dbId');
          next.delete('itemId');
          return next;
        },
        { replace: true }
      );
    }
  }, [urlDbIdParam, urlItemIdParam, databases, activeDbId, rows, setSearchParams]);

  const loadSheet = useCallback(async (dbObj: CustomDb) => {
    setSheetLoading(true);
    try {
      const items = await api.get<CustomDbItem[]>(`/custom-databases/${dbObj.id}/items`);
      const cols =
        Array.isArray(dbObj.columns) && dbObj.columns.length > 0
          ? dbObj.columns.map(c => ({ ...c, width: c.width || 145 }))
          : createBlankColumns(10);
      const loadedRows: GridRow[] = (items || []).map(it => ({
        rowUid: makeRowUid(),
        id: it.id,
        data: recomputeSequenceRow(it.data || {}, cols),
      }));
      const paddedRows = padGridRows(loadedRows);
      const resolvedBox = resolveBoxLayoutConfig(dbObj.box_config, cols);
      const jumpItemId = pendingJumpItemIdRef.current;
      const jumpIdx = jumpItemId ? paddedRows.findIndex(r => r.id === jumpItemId) : -1;

      setSheetName(dbObj.name);
      setColumns(cols);
      setRows(paddedRows);
      setBoxConfig(resolvedBox);
      setViewMode(jumpIdx >= 0 ? 'sheet' : resolvedBox.defaultViewMode === 'box' ? 'box' : 'sheet');
      setUndoStack([]);
      setRedoStack([]);
      setSelectedCell(jumpIdx >= 0 ? { rowIdx: jumpIdx, colIdx: 0 } : null);
      setEditingCell(null);
      setSortConfig(null);
      setSearchQuery('');
      setIsDirty(false);

      if (jumpIdx >= 0) {
        pendingJumpItemIdRef.current = null;
        const jumpUid = paddedRows[jumpIdx]!.rowUid;
        setTimeout(() => {
          const trEl = gridContainerRef.current?.querySelector(
            `tr[data-row-uid="${jumpUid}"]`
          ) as HTMLElement | null;
          trEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 80);
      } else if (jumpItemId) {
        pendingJumpItemIdRef.current = null;
      }
    } catch (err: any) {
      console.error('Failed to load sheet items:', err);
      addToast('error', isEn ? 'Failed to load sheet data' : 'シートデータの取得に失敗しました');
    } finally {
      setSheetLoading(false);
    }
  }, [addToast, isEn]);

  useEffect(() => {
    if (activeDb) {
      loadSheet(activeDb);
    }
  }, [activeDbId]);

  const effectiveBoxConfig = useMemo(
    () => resolveBoxLayoutConfig(boxConfig, columns),
    [boxConfig, columns]
  );

  // ─── Save Sheet & Box Config (Bulk Sync) ──────────────────────────────────
  const performBulkSync = useCallback(
    async (
      colsToSave: ColumnDef[],
      rowsToSave: GridRow[],
      configToSave: BoxLayoutConfig,
      silent = false
    ): Promise<boolean> => {
      if (!activeDbId) return true;
      setSaving(true);
      try {
        // Keep only non-empty rows (preserve exact row order!)
        const nonEmptySourceRows = rowsToSave.filter(r => isRowNonEmpty(r.data, colsToSave));
        const nonEmptyRows = nonEmptySourceRows.map(r => ({
          id: r.id,
          data: recomputeSequenceRow(r.data, colsToSave),
        }));

        const res = await api.put<{ database: CustomDb; items: CustomDbItem[] }>(
          `/custom-databases/${activeDbId}/bulk-sync`,
          {
            name: sheetName.trim() || activeDb?.name || 'Untitled Sheet',
            columns: colsToSave,
            items: nonEmptyRows,
            box_config: configToSave,
          }
        );

        // Attach newly assigned DB IDs back onto rows by rowUid without resetting scroll, cursor, or blank tail
        const uidToId = new Map<string, number>();
        (res.items || []).forEach((it, idx) => {
          const srcUid = nonEmptySourceRows[idx]?.rowUid;
          if (srcUid && typeof it.id === 'number') {
            uidToId.set(srcUid, it.id);
          }
        });
        setRows(prev =>
          padGridRows(
            prev.map(r => (uidToId.has(r.rowUid) ? { ...r, id: uidToId.get(r.rowUid) } : r)),
            Math.max(MIN_VISIBLE_ROWS, prev.length)
          )
        );
        setDatabases(prev => prev.map(d => (d.id === res.database.id ? res.database : d)));
        setIsDirty(false);
        setLastSavedTime(
          new Date().toLocaleTimeString(isEn ? 'en-US' : 'ja-JP', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );
        if (!silent) {
          addToast(
            'success',
            isEn
              ? `Saved "${res.database.name}" (${nonEmptyRows.length} rows)`
              : `「${res.database.name}」を保存しました (${nonEmptyRows.length}行)`
          );
        }
        return true;
      } catch (err: any) {
        console.error('Bulk sync failed:', err);
        addToast('error', err.message || (isEn ? 'Failed to save' : '保存に失敗しました'));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [activeDbId, sheetName, activeDb?.name, addToast, isEn]
  );

  const handleSaveSheet = useCallback(
    async (silent = false): Promise<boolean> => {
      return performBulkSync(columns, rows, effectiveBoxConfig, silent);
    },
    [performBulkSync, columns, rows, effectiveBoxConfig]
  );

  // Warn before leaving page, switching Inventory tabs, switching DB sheets, or closing browser tab when unsaved
  const unsavedGuard = useUnsavedChangesGuard({
    isDirty: Boolean(activeDbId && isDirty),
    onSave: () => handleSaveSheet(false),
    itemName: sheetName.trim() || activeDb?.name || (isEn ? 'Custom Database' : 'カスタムデータベース'),
    shouldBlockRoute: useCallback(
      ({ currentLocation, nextLocation }: { currentLocation: { pathname: string; search: string }; nextLocation: { pathname: string; search: string } }) => {
        if (currentLocation.pathname !== nextLocation.pathname) return true;
        const nextTab = new URLSearchParams(nextLocation.search).get('tab');
        return nextTab !== 'custom_db';
      },
      []
    ),
  });

  // ─── Freezer Box / Well-Plate Synchronization Handlers ────────────────────
  const nonEmptyBoxRows = useMemo<FreezerBoxRowItem[]>(
    () =>
      rows
        .map((r, idx) => ({ rowUid: r.rowUid, id: r.id, rowIndex: idx, data: r.data }))
        .filter(r => isRowNonEmpty(r.data, columns)),
    [rows, columns]
  );

  const handleUpdateBoxConfig = useCallback(
    async (nextConfig: BoxLayoutConfig, persistNow = false) => {
      const mergedConfig: BoxLayoutConfig = {
        ...nextConfig,
        defaultViewMode: nextConfig.defaultViewMode ?? viewMode,
      };
      setBoxConfig(mergedConfig);
      if (activeDbId) {
        setDatabases(prev =>
          prev.map(d => (d.id === activeDbId ? { ...d, box_config: mergedConfig } : d))
        );
      }
      if (persistNow && activeDbId) {
        try {
          const updated = await api.put<CustomDb>(`/custom-databases/${activeDbId}`, {
            box_config: mergedConfig,
          });
          setDatabases(prev => prev.map(d => (d.id === updated.id ? updated : d)));
        } catch (err) {
          console.error('Failed to persist box_config:', err);
          setIsDirty(true);
        }
      } else {
        setIsDirty(true);
      }
    },
    [activeDbId, viewMode]
  );

  const handleSwitchViewMode = useCallback(
    (nextMode: 'sheet' | 'box') => {
      if (viewMode === nextMode) return;
      setViewMode(nextMode);
      void handleUpdateBoxConfig({ ...effectiveBoxConfig, defaultViewMode: nextMode }, true);
    },
    [viewMode, effectiveBoxConfig, handleUpdateBoxConfig]
  );

  const handleAutoAddBoxColumns = useCallback(
    (colsToAppend: ColumnDef[], configPatch: Partial<BoxLayoutConfig>) => {
      pushUndo(columns, rows);
      const nextCols = [...columns, ...colsToAppend];
      const nextCfg = resolveBoxLayoutConfig({ ...effectiveBoxConfig, ...configPatch }, nextCols);
      setColumns(nextCols);
      setBoxConfig(nextCfg);
      performBulkSync(nextCols, rows, nextCfg, true);
    },
    [columns, rows, effectiveBoxConfig, pushUndo, performBulkSync]
  );

  const handleBoxUpdateRowData = useCallback(
    (rowUid: string, nextData: Record<string, any>, persistNow = false) => {
      if (persistNow) pushUndo(columns, rows);
      const computedData = recomputeSequenceRow(nextData, columns);
      const nextRows = rows.map(r => (r.rowUid === rowUid ? { ...r, data: computedData } : r));
      setRows(nextRows);
      if (persistNow) {
        performBulkSync(columns, nextRows, effectiveBoxConfig, true);
      } else {
        setIsDirty(true);
      }
    },
    [columns, rows, effectiveBoxConfig, pushUndo, performBulkSync]
  );

  const handleBoxBatchUpdateRows = useCallback(
    (
      updates: Array<{ rowUid: string; nextData: Record<string, any> }>,
      persistNow = true
    ) => {
      pushUndo(columns, rows);
      const updateMap = new Map(
        updates.map(u => [u.rowUid, recomputeSequenceRow(u.nextData, columns)])
      );
      const nextRows = rows.map(r =>
        updateMap.has(r.rowUid) ? { ...r, data: updateMap.get(r.rowUid)! } : r
      );
      setRows(nextRows);
      if (persistNow) {
        performBulkSync(columns, nextRows, effectiveBoxConfig, true);
      } else {
        setIsDirty(true);
      }
    },
    [columns, rows, effectiveBoxConfig, pushUndo, performBulkSync]
  );

  const handleBoxCreateRowAtWell = useCallback(
    (initialData: Record<string, any>): string => {
      pushUndo(columns, rows);
      const computedData = recomputeSequenceRow(initialData, columns);
      const firstBlankIdx = rows.findIndex(r => !isRowNonEmpty(r.data, columns));
      let createdUid = '';
      let nextRows: GridRow[];
      if (firstBlankIdx >= 0) {
        createdUid = rows[firstBlankIdx]!.rowUid;
        nextRows = rows.map((r, idx) =>
          idx === firstBlankIdx ? { ...r, data: computedData } : r
        );
      } else {
        createdUid = makeRowUid();
        nextRows = [...rows, { rowUid: createdUid, data: computedData }];
      }
      const padded = padGridRows(nextRows, Math.max(MIN_VISIBLE_ROWS, nextRows.length));
      setRows(padded);
      performBulkSync(columns, padded, effectiveBoxConfig, true);
      return createdUid;
    },
    [columns, rows, effectiveBoxConfig, pushUndo, performBulkSync]
  );

  const handleJumpToSheetRow = useCallback(
    (rowUid: string) => {
      const targetRow = rows.find(r => r.rowUid === rowUid);
      if (!targetRow) return;

      let nextQuery = searchQuery;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matches = columns.some(col =>
          formatCellDisplayValue(targetRow.data[col.key], col).toLowerCase().includes(q)
        );
        if (!matches) {
          nextQuery = '';
          setSearchQuery('');
        }
      }

      setViewMode('sheet');
      setSortConfig(null);

      setTimeout(() => {
        const visibleList = nextQuery.trim()
          ? rows.filter(r =>
              columns.some(col =>
                formatCellDisplayValue(r.data[col.key], col)
                  .toLowerCase()
                  .includes(nextQuery.trim().toLowerCase())
              )
            )
          : rows;
        const dispIdx = visibleList.findIndex(r => r.rowUid === rowUid);
        if (dispIdx >= 0) {
          setSelectedCell({ rowIdx: dispIdx, colIdx: 0 });
        }
        const trEl = gridContainerRef.current?.querySelector(
          `tr[data-row-uid="${rowUid}"]`
        ) as HTMLElement | null;
        trEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 50);
    },
    [rows, columns, searchQuery]
  );

  // Auto-save after 1.5s of inactivity when dirty (paused while editing or while unsaved-changes prompt is open)
  useEffect(() => {
    if (!isDirty || !activeDbId || editingCell || unsavedGuard.isOpen) return;
    const timer = setTimeout(() => {
      handleSaveSheet(true);
    }, 1500);
    return () => clearTimeout(timer);
  }, [isDirty, activeDbId, editingCell, unsavedGuard.isOpen, handleSaveSheet]);

  // ─── Create Blank Excel Sheet or From Template ────────────────────────────
  const handleCreateDatabase = async (templateId?: string, initialFolder?: string) => {
    setCreateMenuOpen(false);
    try {
      let name = isEn ? `New Sheet ${databases.length + 1}` : `新規シート ${databases.length + 1}`;
      let category = 'general';
      let cols = createBlankColumns(10);
      let description = '';

      if (templateId) {
        const tpl = PRESET_TEMPLATES.find(t => t.id === templateId);
        if (tpl) {
          const enTpl = isEn ? PRESET_TEMPLATE_EN[tpl.id] : undefined;
          name = enTpl?.name || tpl.name;
          category = tpl.category;
          cols = tpl.columns.map(c => {
            const enCol = enTpl?.columns[c.key];
            return {
              ...c,
              name: enCol?.name || c.name,
              options: enCol?.options ? [...enCol.options] : c.options ? [...c.options] : undefined,
            };
          });
          description = enTpl?.description || tpl.description;
        }
      }

      const created = await api.post<CustomDb>('/custom-databases', {
        name,
        description,
        category,
        folder: (initialFolder || '').trim(),
        columns: cols,
      });

      setDatabases(prev => [...prev, created]);
      setActiveDbId(created.id);
      addToast(
        'success',
        isEn
          ? `Created sheet "${created.name}". You can start typing directly in the cells!`
          : `シート「${created.name}」を作成しました。そのままセルに入力できます！`
      );
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to create database' : 'データベースの作成に失敗しました'));
    }
  };

  // ─── Database Organization Helpers (Pin, Folder, Memo, Jump) ──────────────
  const existingFolders = useMemo(() => {
    const set = new Set<string>();
    for (const d of databases) {
      const f = (d.folder || '').trim();
      if (f) set.add(f);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, isEn ? 'en' : 'ja', { numeric: true }));
  }, [databases, isEn]);

  const sortedTabDatabases = useMemo(() => {
    const q = tabFilterQuery.trim().toLowerCase();
    const list = q
      ? databases.filter(
          d =>
            d.name.toLowerCase().includes(q) ||
            (d.folder || '').toLowerCase().includes(q) ||
            (d.description || '').toLowerCase().includes(q)
        )
      : databases;
    return [...list].sort((a, b) => {
      const pinDiff = (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      return 0;
    });
  }, [databases, tabFilterQuery]);

  const handleSelectDbFromOrganizer = useCallback(
    (dbId: number, targetItemId?: number) => {
      if (dbId === activeDbId) {
        if (targetItemId) {
          const idx = rows.findIndex(r => r.id === targetItemId);
          if (idx >= 0) {
            const uid = rows[idx]!.rowUid;
            setViewMode('sheet');
            setSortConfig(null);
            setSearchQuery('');
            setSelectedCell({ rowIdx: idx, colIdx: 0 });
            setTimeout(() => {
              const trEl = gridContainerRef.current?.querySelector(
                `tr[data-row-uid="${uid}"]`
              ) as HTMLElement | null;
              trEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 60);
          }
        }
        return;
      }
      unsavedGuard.confirmAction(() => {
        pendingJumpItemIdRef.current = targetItemId ?? null;
        setActiveDbId(dbId);
      });
    },
    [activeDbId, rows, unsavedGuard]
  );

  const handleTogglePinDb = useCallback(
    async (targetDb: CustomDb) => {
      const nextPinned = !targetDb.is_pinned;
      try {
        const updated = await api.put<CustomDb>(`/custom-databases/${targetDb.id}`, {
          is_pinned: nextPinned,
        });
        setDatabases(prev => prev.map(d => (d.id === updated.id ? updated : d)));
        addToast(
          'info',
          nextPinned
            ? isEn
              ? `Pinned "${targetDb.name}"`
              : `「${targetDb.name}」をピン留めしました`
            : isEn
            ? `Unpinned "${targetDb.name}"`
            : `「${targetDb.name}」のピン留めを解除しました`
        );
      } catch (err: any) {
        addToast('error', err.message || (isEn ? 'Failed to update pin' : 'ピン留めの更新に失敗しました'));
      }
    },
    [addToast, isEn]
  );

  const openOrganizeModal = useCallback((targetDb: CustomDb) => {
    setOrganizeModalDb(targetDb);
    setOrgName(targetDb.name);
    setOrgFolder(targetDb.folder || '');
    setOrgDescription(targetDb.description || '');
    setOrgPinned(Boolean(targetDb.is_pinned));
    setOrgViewMode(targetDb.box_config?.defaultViewMode === 'box' ? 'box' : 'sheet');
  }, []);

  const handleSaveOrganizeModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizeModalDb) return;
    const trimmedName = orgName.trim();
    if (!trimmedName) {
      addToast('warning', isEn ? 'Please enter a database name' : 'データベース名を入力してください');
      return;
    }
    setOrgSaving(true);
    try {
      const mergedBoxConfig: Partial<BoxLayoutConfig> = {
        ...(organizeModalDb.box_config || {}),
        defaultViewMode: orgViewMode,
      };
      const updated = await api.put<CustomDb>(`/custom-databases/${organizeModalDb.id}`, {
        name: trimmedName,
        folder: orgFolder.trim(),
        description: orgDescription.trim(),
        is_pinned: orgPinned,
        box_config: mergedBoxConfig,
      });
      setDatabases(prev => prev.map(d => (d.id === updated.id ? updated : d)));
      if (activeDbId === updated.id) {
        setSheetName(updated.name);
        setBoxConfig(prev => ({ ...prev, defaultViewMode: orgViewMode }));
        setViewMode(orgViewMode);
      }
      setOrganizeModalDb(null);
      addToast(
        'success',
        isEn ? `Updated organization for "${updated.name}"` : `「${updated.name}」の整理設定を保存しました`
      );
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to save settings' : '設定の保存に失敗しました'));
    } finally {
      setOrgSaving(false);
    }
  };

  const handleDeleteDatabase = async (dbId: number, name: string) => {
    if (
      !window.confirm(
        isEn
          ? `Delete database "${name}" and all of its rows?`
          : `データベース「${name}」と全行データを削除してもよろしいですか？`
      )
    )
      return;
    try {
      await api.delete(`/custom-databases/${dbId}`);
      const remaining = databases.filter(d => d.id !== dbId);
      setDatabases(remaining);
      if (activeDbId === dbId) {
        setActiveDbId(remaining.length > 0 ? remaining[0]!.id : null);
      }
      addToast('success', isEn ? `Deleted "${name}"` : `「${name}」を削除しました`);
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to delete' : '削除に失敗しました'));
    }
  };

  // ─── Excel (.xlsx / .xls / .csv) Import (No Auto-Date Destruction!) ───────
  const importWorksheetAsNewDb = async (wb: XLSX.WorkBook, sheetKey: string, baseFileName: string) => {
    try {
      const ws = wb.Sheets[sheetKey];
      if (!ws) return;

      // IMPORTANT: raw: false preserves formatted text as seen in Excel without converting strings to dates
      const matrix = XLSX.utils.sheet_to_json<any[]>(ws, {
        header: 1,
        raw: false,
        defval: '',
      });

      const nonEmptyMatrix = matrix.filter(r => Array.isArray(r) && r.some(cell => String(cell ?? '').trim() !== ''));
      if (nonEmptyMatrix.length === 0) {
        addToast('warning', isEn ? 'No data found in the selected sheet' : '選択されたシートにデータが見つかりませんでした');
        return;
      }

      const headerRow = nonEmptyMatrix[0]!;
      const maxCols = Math.max(
        headerRow.length,
        ...nonEmptyMatrix.slice(1).map(r => r.length)
      );

      const cols: ColumnDef[] = Array.from({ length: Math.max(maxCols, 6) }, (_, idx) => {
        const rawHeader = String(headerRow[idx] ?? '').trim();
        return {
          key: `col_${Date.now()}_${idx}`,
          name: rawHeader,
          type: 'text', // Always default to raw text (no auto date conversion!)
          width: Math.min(280, Math.max(120, rawHeader.length * 11 + 40)),
        };
      });

      const dataRows = nonEmptyMatrix.slice(1).map(rawRow => {
        const obj: Record<string, any> = {};
        cols.forEach((col, cIdx) => {
          const v = rawRow[cIdx];
          obj[col.key] = v === undefined || v === null ? '' : String(v);
        });
        return { data: obj };
      });

      const cleanBase = baseFileName.replace(/\.(xlsx?|csv|tsv)$/i, '');
      const dbTitle = wb.SheetNames.length > 1 ? `${cleanBase} - ${sheetKey}` : cleanBase;

      const created = await api.post<CustomDb>('/custom-databases', {
        name: dbTitle,
        description: isEn ? `Imported from ${baseFileName}` : `${baseFileName} からインポート`,
        category: 'general',
        columns: cols,
      });

      await api.put(`/custom-databases/${created.id}/bulk-sync`, {
        name: dbTitle,
        columns: cols,
        items: dataRows,
      });

      await fetchDatabases(created.id);
      setExcelSheetPicker(null);
      addToast(
        'success',
        isEn
          ? `Imported "${dbTitle}" (${dataRows.length} rows × ${maxCols} cols)`
          : `「${dbTitle}」をインポートしました (${dataRows.length}行 × ${maxCols}列)`
      );
    } catch (err: any) {
      console.error('Excel import failed:', err);
      addToast('error', err.message || (isEn ? 'Failed to read Excel file' : 'Excelファイルの読み込みに失敗しました'));
    }
  };

  const handleExcelFileSelected = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      // cellDates: false ensures no forced Date conversion on strings
      const wb = XLSX.read(buf, { type: 'array', cellDates: false });
      if (!wb.SheetNames || wb.SheetNames.length === 0) {
        addToast('warning', isEn ? 'No sheets found in file' : 'シートが含まれていません');
        return;
      }
      if (wb.SheetNames.length === 1) {
        await importWorksheetAsNewDb(wb, wb.SheetNames[0]!, file.name);
      } else {
        setExcelSheetPicker({
          fileName: file.name,
          workbook: wb,
          sheetNames: wb.SheetNames,
        });
      }
    } catch (err: any) {
      console.error('Failed to parse file:', err);
      addToast(
        'error',
        isEn
          ? 'Failed to parse file (supports .xlsx / .xls / .csv)'
          : 'ファイルの解析に失敗しました (.xlsx / .xls / .csv に対応しています)'
      );
    }
  };

  // ─── Export to .xlsx or .csv ──────────────────────────────────────────────
  const handleExportSpreadsheet = (format: 'xlsx' | 'csv') => {
    if (!activeDb) return;
    const activeCols = columns.filter((c, idx) => {
      if (c.name.trim()) return true;
      return rows.some(r => formatCellDisplayValue(r.data[c.key], c).trim() !== '');
    });
    const exportCols = activeCols.length > 0 ? activeCols : columns;
    const headers = exportCols.map((c, idx) => c.name.trim() || indexToExcelCol(idx));
    const nonEmptyRows = rows.filter(r => isRowNonEmpty(r.data, columns));

    const aoa: any[][] = [
      headers,
      ...nonEmptyRows.map(r =>
        exportCols.map(c => formatCellDisplayValue(r.data[c.key], c))
      ),
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, (sheetName || 'Sheet1').slice(0, 31));

    const safeName = (sheetName || 'database').replace(/[\\/:*?"<>|]/g, '_');
    if (format === 'xlsx') {
      XLSX.writeFile(wb, `${safeName}.xlsx`);
    } else {
      XLSX.writeFile(wb, `${safeName}.csv`, { bookType: 'csv' });
    }
    addToast('success', isEn ? `Downloaded ${safeName}.${format}` : `${safeName}.${format} をダウンロードしました`);
  };

  // ─── Cell Value Mutation (Zero Auto-Date Conversion!) ─────────────────────
  const updateCellValue = useCallback(
    (rowUid: string, col: ColumnDef, rawValue: any, recordUndo = true) => {
      if (col.computed) return;
      if (recordUndo) pushUndo(columns, rows);

      setRows(prev =>
        prev.map(r => {
          if (r.rowUid !== rowUid) return r;
          const updatedData = { ...r.data, [col.key]: rawValue };
          return {
            ...r,
            data: col.type === 'sequence' ? recomputeSequenceRow(updatedData, columns) : updatedData,
          };
        })
      );
      setIsDirty(true);
    },
    [columns, rows, pushUndo]
  );

  // ─── Column Operations (Header Rename, Category Change, Insert/Delete/Move) ─
  const updateColumnName = (colIdx: number, newName: string) => {
    setColumns(prev => prev.map((c, i) => (i === colIdx ? { ...c, name: newName } : c)));
    setIsDirty(true);
  };

  const changeColumnCategory = (colIdx: number, newType: ColumnCategory) => {
    pushUndo(columns, rows);
    let nextCols = columns.map((c, i) => {
      if (i !== colIdx) return c;
      const updated: ColumnDef = { ...c, type: newType, computed: false };
      if (newType === 'radio' && (!updated.options || updated.options.length === 0)) {
        updated.options = ['○', '△', '×'];
      }
      if (newType === 'select' && (!updated.options || updated.options.length === 0)) {
        updated.options = ['Option 1', 'Option 2', 'Option 3'];
      }
      return updated;
    });

    // If user converts a column to DNA sequence, automatically add Length & Tm columns if missing
    if (newType === 'sequence') {
      const hasLen = nextCols.some(c => c.key === 'length');
      const hasTm = nextCols.some(c => c.key === 'tm');
      const toInsert: ColumnDef[] = [];
      if (!hasLen) toInsert.push({ key: 'length', name: isEn ? 'Length (bp)' : '配列長 (bp)', type: 'number', computed: true, width: 95 });
      if (!hasTm) toInsert.push({ key: 'tm', name: isEn ? 'Tm (°C)' : 'Tm値 (℃)', type: 'number', computed: true, width: 95 });
      if (toInsert.length > 0) {
        nextCols = [
          ...nextCols.slice(0, colIdx + 1),
          ...toInsert,
          ...nextCols.slice(colIdx + 1),
        ];
      }
      setRows(prev => prev.map(r => ({ ...r, data: recomputeSequenceRow(r.data, nextCols) })));
    }

    setColumns(nextCols);
    setIsDirty(true);
    setContextMenu(null);
    addToast(
      'info',
      isEn
        ? `Changed column category to "${getCategoryLabel(newType)}"`
        : `列のカテゴリを「${COLUMN_CATEGORY_META[newType].label}」に変更しました`
    );
  };

  const insertColumnAt = (index: number) => {
    pushUndo(columns, rows);
    const newCol: ColumnDef = {
      key: `col_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: '',
      type: 'text',
      width: 145,
    };
    setColumns(prev => [...prev.slice(0, index), newCol, ...prev.slice(index)]);
    setIsDirty(true);
    setContextMenu(null);
  };

  const deleteColumnAt = (colIdx: number) => {
    if (columns.length <= 1) {
      addToast('warning', isEn ? 'At least 1 column is required' : '最低1列は必要です');
      return;
    }
    pushUndo(columns, rows);
    const targetKey = columns[colIdx]!.key;
    setColumns(prev => prev.filter((_, i) => i !== colIdx));
    setRows(prev =>
      prev.map(r => {
        const nextData = { ...r.data };
        delete nextData[targetKey];
        return { ...r, data: nextData };
      })
    );
    setIsDirty(true);
    setContextMenu(null);
  };

  const moveColumn = (colIdx: number, delta: -1 | 1) => {
    const target = colIdx + delta;
    if (target < 0 || target >= columns.length) return;
    pushUndo(columns, rows);
    setColumns(prev => {
      const next = [...prev];
      const [moved] = next.splice(colIdx, 1);
      next.splice(target, 0, moved!);
      return next;
    });
    setIsDirty(true);
    setContextMenu(null);
  };

  // ─── Row Operations (Insert Above/Below, Duplicate, Delete) ───────────────
  const insertRowAt = (rowIdx: number) => {
    pushUndo(columns, rows);
    setRows(prev => [...prev.slice(0, rowIdx), { rowUid: makeRowUid(), data: {} }, ...prev.slice(rowIdx)]);
    setIsDirty(true);
    setContextMenu(null);
  };

  const duplicateRowAt = (rowIdx: number) => {
    const src = rows[rowIdx];
    if (!src) return;
    pushUndo(columns, rows);
    const copy: GridRow = { rowUid: makeRowUid(), data: { ...src.data } };
    setRows(prev => [...prev.slice(0, rowIdx + 1), copy, ...prev.slice(rowIdx + 1)]);
    setIsDirty(true);
    setContextMenu(null);
  };

  const deleteRowAt = (rowIdx: number) => {
    pushUndo(columns, rows);
    setRows(prev => {
      const next = prev.filter((_, i) => i !== rowIdx);
      return padGridRows(next, MIN_VISIBLE_ROWS);
    });
    setIsDirty(true);
    setContextMenu(null);
  };

  const appendBlankRows = (count = 50) => {
    setRows(prev => [
      ...prev,
      ...Array.from({ length: count }, () => ({ rowUid: makeRowUid(), data: {} })),
    ]);
  };

  // ─── Column Resize Drag ───────────────────────────────────────────────────
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!resizingRef.current) return;
      const { colIdx, startX, startW } = resizingRef.current;
      const nextW = Math.max(70, Math.min(520, startW + (e.clientX - startX)));
      setColumns(prev => prev.map((c, i) => (i === colIdx ? { ...c, width: nextW } : c)));
    };
    const onMouseUp = () => {
      if (resizingRef.current) {
        resizingRef.current = null;
        setIsDirty(true);
      }
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  // Close context menu on outside click
  useEffect(() => {
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  // ─── Displayed Rows (Search + Sort) ───────────────────────────────────────
  const displayedRows = useMemo(() => {
    let list = rows.map((r, originalIndex) => ({ ...r, originalIndex }));

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(r =>
        columns.some(col => formatCellDisplayValue(r.data[col.key], col).toLowerCase().includes(q))
      );
    }

    if (sortConfig) {
      const col = columns.find(c => c.key === sortConfig.colKey);
      const nonEmpty = list.filter(r => isRowNonEmpty(r.data, columns));
      const empty = list.filter(r => !isRowNonEmpty(r.data, columns));
      nonEmpty.sort((a, b) => {
        const av = formatCellDisplayValue(a.data[sortConfig.colKey], col);
        const bv = formatCellDisplayValue(b.data[sortConfig.colKey], col);
        if (col?.type === 'number' || col?.type === 'counter') {
          const an = parseFloat(av);
          const bn = parseFloat(bv);
          const diff = (Number.isNaN(an) ? -Infinity : an) - (Number.isNaN(bn) ? -Infinity : bn);
          return sortConfig.dir === 'asc' ? diff : -diff;
        }
        const cmp = av.localeCompare(bv, isEn ? 'en' : 'ja', { numeric: true });
        return sortConfig.dir === 'asc' ? cmp : -cmp;
      });
      list = [...nonEmpty, ...empty];
    }

    return list;
  }, [rows, columns, searchQuery, sortConfig]);

  // ─── Duplicate Cell Detection Map ─────────────────────────────────────────
  const duplicateMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    if (!highlightDuplicates) return map;
    columns.forEach(col => {
      if (col.computed || col.type === 'checkbox' || col.type === 'radio' || col.type === 'counter') return;
      const counts = new Map<string, number>();
      rows.forEach(r => {
        const val = formatCellDisplayValue(r.data[col.key], col).trim().toLowerCase();
        if (!val) return;
        counts.set(val, (counts.get(val) || 0) + 1);
      });
      const dups = new Set<string>();
      counts.forEach((cnt, val) => {
        if (cnt > 1) dups.add(val);
      });
      if (dups.size > 0) map.set(col.key, dups);
    });
    return map;
  }, [rows, columns, highlightDuplicates]);

  // ─── Excel Multi-Cell Paste (TSV) & Copy & Keyboard Navigation ────────────
  const handleGridPaste = useCallback(
    (e: React.ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Allow normal native paste inside column header inputs or any text/textarea field (unless multi-cell TSV in body)
      if (target?.closest('thead')) return;
      const clipText = e.clipboardData.getData('text/plain');
      if (!clipText) return;
      const isMultiCell = clipText.includes('\t') || clipText.includes('\n');
      const isEditableField =
        (target instanceof HTMLInputElement && target.type !== 'checkbox') ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);
      if (!isMultiCell && (editingCell || isEditableField)) return;
      if (!selectedCell) return;

      e.preventDefault();
      pushUndo(columns, rows);

      const pastedLines = clipText
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .split('\n');
      // Drop single trailing empty line common in Excel copies
      if (pastedLines.length > 1 && pastedLines[pastedLines.length - 1] === '') {
        pastedLines.pop();
      }
      const gridData = pastedLines.map(line => line.split('\t'));
      const maxPasteCols = Math.max(...gridData.map(r => r.length));

      const startDispRow = selectedCell.rowIdx;
      const startColIdx = selectedCell.colIdx;

      // Auto-expand columns if pasted data exceeds current column count
      let nextCols = [...columns];
      while (startColIdx + maxPasteCols > nextCols.length) {
        nextCols.push({
          key: `col_${Date.now()}_${nextCols.length}`,
          name: '',
          type: 'text',
          width: 145,
        });
      }

      const nextRows = rows.map(r => ({ ...r, data: { ...r.data } }));
      const baseOriginalIdx = displayedRows[startDispRow]?.originalIndex ?? startDispRow;

      while (baseOriginalIdx + gridData.length + 5 > nextRows.length) {
        nextRows.push({ rowUid: makeRowUid(), data: {} });
      }

      gridData.forEach((lineCells, rOffset) => {
        const targetRow = nextRows[baseOriginalIdx + rOffset];
        if (!targetRow) return;
        lineCells.forEach((cellStr, cOffset) => {
          const col = nextCols[startColIdx + cOffset];
          if (!col || col.computed) return;
          // Store exact string (no auto-date conversion!)
          if (col.type === 'tags') {
            targetRow.data[col.key] = cellStr
              .split(/[,、;]/)
              .map(s => s.trim())
              .filter(Boolean);
          } else {
            targetRow.data[col.key] = cellStr;
          }
        });
        targetRow.data = recomputeSequenceRow(targetRow.data, nextCols);
      });

      setColumns(nextCols);
      setRows(nextRows);
      setIsDirty(true);
      setEditingCell(null);
      addToast('info', isEn ? `Pasted ${gridData.length} rows × ${maxPasteCols} cols` : `${gridData.length}行 × ${maxPasteCols}列を貼り付けました`);
    },
    [selectedCell, editingCell, columns, rows, displayedRows, pushUndo, addToast, isEn]
  );

  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveSheet(false);
        return;
      }

      // Never hijack keystrokes when focused inside a column header input, cell editor, date input, or select
      const target = e.target as HTMLElement | null;
      const isEditableControl =
        (target instanceof HTMLInputElement && target.type !== 'checkbox') ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);
      if (isEditableControl) return;

      if (e.nativeEvent.isComposing || e.keyCode === 229) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !editingCell) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !editingCell) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (!selectedCell) return;

      const { rowIdx, colIdx } = selectedCell;
      const dispRow = displayedRows[rowIdx];
      const col = columns[colIdx];

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !editingCell && dispRow && col) {
        const val = formatCellDisplayValue(dispRow.data[col.key], col);
        navigator.clipboard?.writeText(val).catch(() => {});
        return;
      }

      if (!editingCell) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedCell({ rowIdx: Math.min(displayedRows.length - 1, rowIdx + 1), colIdx });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedCell({ rowIdx: Math.max(0, rowIdx - 1), colIdx });
        } else if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
          e.preventDefault();
          setSelectedCell({ rowIdx, colIdx: Math.min(columns.length - 1, colIdx + 1) });
        } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
          e.preventDefault();
          setSelectedCell({ rowIdx, colIdx: Math.max(0, colIdx - 1) });
        } else if (e.key === 'Enter' || e.key === 'F2') {
          e.preventDefault();
          if (col && !col.computed && col.type !== 'radio' && col.type !== 'counter' && col.type !== 'checkbox') {
            setEditingCell({ rowIdx, colIdx });
          }
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          if (dispRow && col && !col.computed) {
            updateCellValue(dispRow.rowUid, col, col.type === 'tags' ? [] : '');
          }
        } else if (
          e.key.length === 1 &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          dispRow &&
          col &&
          !col.computed &&
          col.type !== 'radio' &&
          col.type !== 'counter' &&
          col.type !== 'checkbox' &&
          col.type !== 'select' &&
          col.type !== 'date'
        ) {
          // Excel-style direct typing: start editing immediately with pressed char
          updateCellValue(dispRow.rowUid, col, e.key);
          setEditingCell({ rowIdx, colIdx });
          e.preventDefault();
        }
      }
    },
    [selectedCell, editingCell, displayedRows, columns, handleSaveSheet, handleUndo, handleRedo, updateCellValue]
  );

  // ─── Excel-like Drag-Fill Handle Execution & Range Preview ────────────────
  const applyFillOperation = useCallback(
    (params: {
      targetCells: Array<{ rowIdx: number; colIdx: number }>;
      rawSourceValue: any;
      sourceText: string;
      tokens: NumericToken[];
      mode: FillMode;
    }) => {
      const { targetCells, rawSourceValue, sourceText, tokens, mode } = params;
      if (targetCells.length === 0) return;

      pushUndo(columns, rows);

      // Group cell updates by rowUid so sorted/filtered views map to exact underlying rows
      const rowUpdates = new Map<string, Array<{ col: ColumnDef; val: any }>>();
      let appliedCount = 0;
      let firstPreview = '';
      let lastPreview = '';

      targetCells.forEach((cell, idx) => {
        const dispRow = displayedRows[cell.rowIdx];
        const targetCol = columns[cell.colIdx];
        if (!dispRow || !targetCol || targetCol.computed) return;

        const offset = idx + 1;
        const genStr = generateFilledString(sourceText, tokens, mode, offset);
        const typedVal = coerceFilledValueForColumn(rawSourceValue, genStr, mode, targetCol);

        const list = rowUpdates.get(dispRow.rowUid) || [];
        list.push({ col: targetCol, val: typedVal });
        rowUpdates.set(dispRow.rowUid, list);

        appliedCount += 1;
        if (appliedCount === 1) firstPreview = genStr;
        lastPreview = genStr;
      });

      if (appliedCount === 0) {
        setFillOptionsMenu(null);
        return;
      }

      setRows(prev =>
        prev.map(r => {
          const updates = rowUpdates.get(r.rowUid);
          if (!updates) return r;
          let nextData = { ...r.data };
          let touchedSeq = false;
          for (const u of updates) {
            nextData[u.col.key] = u.val;
            if (u.col.type === 'sequence') touchedSeq = true;
          }
          if (touchedSeq) {
            nextData = recomputeSequenceRow(nextData, columns);
          }
          return { ...r, data: nextData };
        })
      );

      const lastTarget = targetCells[targetCells.length - 1];
      if (lastTarget) {
        setSelectedCell({ rowIdx: lastTarget.rowIdx, colIdx: lastTarget.colIdx });
      }
      setIsDirty(true);
      setFillOptionsMenu(null);

      if (mode.kind === 'copy') {
        addToast(
          'info',
          isEn
            ? `Copied to ${appliedCount} cell${appliedCount > 1 ? 's' : ''}`
            : `${appliedCount}マスにコピーしました`
        );
      } else {
        const rangeHint =
          appliedCount > 1 && firstPreview !== lastPreview
            ? ` (${firstPreview} → ${lastPreview})`
            : firstPreview
            ? ` (${firstPreview})`
            : '';
        addToast(
          'info',
          isEn
            ? `Filled ${appliedCount} cell${appliedCount > 1 ? 's' : ''}${rangeHint}`
            : `${appliedCount}マスに連続入力しました${rangeHint}`
        );
      }
    },
    [columns, rows, displayedRows, pushUndo, addToast, isEn]
  );

  // Finish drag-fill on global mouseup
  useEffect(() => {
    if (!fillDrag) return;

    const handleMouseUp = (e: MouseEvent) => {
      const drag = fillDragRef.current;
      setFillDrag(null);
      if (!drag) return;

      const { startRowIdx, startColIdx, endRowIdx, endColIdx } = drag;
      if (startRowIdx === endRowIdx && startColIdx === endColIdx) return;

      const targets: Array<{ rowIdx: number; colIdx: number }> = [];
      if (startColIdx === endColIdx) {
        const dir = endRowIdx > startRowIdx ? 1 : -1;
        for (let r = startRowIdx + dir; dir > 0 ? r <= endRowIdx : r >= endRowIdx; r += dir) {
          targets.push({ rowIdx: r, colIdx: startColIdx });
        }
      } else if (startRowIdx === endRowIdx) {
        const dir = endColIdx > startColIdx ? 1 : -1;
        for (let c = startColIdx + dir; dir > 0 ? c <= endColIdx : c >= endColIdx; c += dir) {
          targets.push({ rowIdx: startRowIdx, colIdx: c });
        }
      }

      if (targets.length === 0) return;

      const srcDispRow = displayedRows[startRowIdx];
      const srcCol = columns[startColIdx];
      if (!srcDispRow || !srcCol) return;

      const rawSourceValue = srcDispRow.data[srcCol.key];
      const sourceText =
        rawSourceValue === null || rawSourceValue === undefined
          ? ''
          : Array.isArray(rawSourceValue)
          ? rawSourceValue.join(', ')
          : String(rawSourceValue);

      const isCheckboxOrRadio = srcCol.type === 'checkbox' || srcCol.type === 'radio';
      const isDate = srcCol.type === 'date' && isIsoDateString(sourceText);
      const tokens = isCheckboxOrRadio || isDate ? [] : extractNumericTokens(sourceText);

      // No numeric tokens (or checkbox/radio/empty): copy immediately like Excel
      if (!isDate && tokens.length === 0) {
        applyFillOperation({
          targetCells: targets,
          rawSourceValue,
          sourceText,
          tokens: [],
          mode: { kind: 'copy' },
        });
        return;
      }

      // Contains numbers or ISO date: open Auto-Fill Options popover right near release position
      const isReverse = endRowIdx < startRowIdx || endColIdx < startColIdx;
      const defaultStep = isReverse ? -1 : 1;
      const hasAnyZeroPad = tokens.some(t => t.hasLeadingZero);

      setFillOptionsMenu({
        x: e.clientX,
        y: e.clientY,
        sourceRowIdx: startRowIdx,
        sourceColIdx: startColIdx,
        targetCells: targets,
        rawSourceValue,
        sourceText,
        sourceColType: srcCol.type,
        tokens,
        isIsoDate: isDate,
        step: defaultStep,
        keepZeroPad: hasAnyZeroPad,
      });
    };

    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, [fillDrag, displayedRows, columns, applyFillOperation]);

  // Keyboard shortcuts while Auto-Fill Options popover is open (Enter = apply default, Escape = cancel)
  useEffect(() => {
    if (!fillOptionsMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFillOptionsMenu(null);
      } else if (e.key === 'Enter' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        const defaultMode: FillMode = fillOptionsMenu.isIsoDate
          ? { kind: 'date_series', unit: 'day', step: fillOptionsMenu.step || 1 }
          : fillOptionsMenu.tokens.length > 0
          ? {
              kind: 'increment_token',
              tokenIndex: fillOptionsMenu.tokens.length - 1,
              step: fillOptionsMenu.step || 1,
              keepZeroPad: fillOptionsMenu.keepZeroPad,
            }
          : { kind: 'copy' };
        applyFillOperation({
          targetCells: fillOptionsMenu.targetCells,
          rawSourceValue: fillOptionsMenu.rawSourceValue,
          sourceText: fillOptionsMenu.sourceText,
          tokens: fillOptionsMenu.tokens,
          mode: defaultMode,
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fillOptionsMenu, applyFillOperation]);

  // Fast O(1) lookup set for cells currently highlighted by drag-fill or pending fill options menu
  const fillPreviewCellSet = useMemo(() => {
    const set = new Set<string>();
    if (fillDrag) {
      const { startRowIdx, startColIdx, endRowIdx, endColIdx } = fillDrag;
      if (startColIdx === endColIdx && startRowIdx !== endRowIdx) {
        const dir = endRowIdx > startRowIdx ? 1 : -1;
        for (let r = startRowIdx + dir; dir > 0 ? r <= endRowIdx : r >= endRowIdx; r += dir) {
          set.add(`${r}:${startColIdx}`);
        }
      } else if (startRowIdx === endRowIdx && startColIdx !== endColIdx) {
        const dir = endColIdx > startColIdx ? 1 : -1;
        for (let c = startColIdx + dir; dir > 0 ? c <= endColIdx : c >= endColIdx; c += dir) {
          set.add(`${startRowIdx}:${c}`);
        }
      }
    } else if (fillOptionsMenu) {
      for (const cell of fillOptionsMenu.targetCells) {
        set.add(`${cell.rowIdx}:${cell.colIdx}`);
      }
    }
    return set;
  }, [fillDrag, fillOptionsMenu]);

  // Save edited dropdown/radio options
  const handleSaveColumnOptions = () => {
    if (optionEditColIdx === null) return;
    const parsed = optionEditText
      .split(/[\n,、]/)
      .map(s => s.trim())
      .filter(Boolean);
    pushUndo(columns, rows);
    setColumns(prev =>
      prev.map((c, i) => (i === optionEditColIdx ? { ...c, options: parsed.length > 0 ? parsed : ['○', '×'] } : c))
    );
    setIsDirty(true);
    setOptionEditColIdx(null);
  };

  const filledRowCount = useMemo(
    () => rows.filter(r => isRowNonEmpty(r.data, columns)).length,
    [rows, columns]
  );

  // ─── Render Cell Content by Category ──────────────────────────────────────
  const renderCell = (dispRow: GridRow & { originalIndex: number }, rowIdx: number, col: ColumnDef, colIdx: number) => {
    const val = dispRow.data[col.key];
    const isEditing = editingCell?.rowIdx === rowIdx && editingCell?.colIdx === colIdx;
    const displayStr = formatCellDisplayValue(val, col);

    // Computed DNA columns (Length, Tm)
    if (col.computed) {
      return (
        <div className="px-2 py-1 text-xs font-mono text-cyan-300/90 text-right select-all">
          {displayStr}
        </div>
      );
    }

    // Counter category (- / value / +)
    if (col.type === 'counter') {
      const numVal = Number(val) || 0;
      return (
        <div className="flex items-center justify-between gap-1 px-1.5 py-0.5 h-full">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              updateCellValue(dispRow.rowUid, col, numVal - 1);
            }}
            className="w-5 h-5 rounded bg-white/10 hover:bg-red-500/30 text-gray-200 flex items-center justify-center text-xs"
            title="-1"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="font-mono text-xs font-semibold text-white min-w-[24px] text-center">
            {val === '' || val === undefined ? '' : numVal}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              updateCellValue(dispRow.rowUid, col, numVal + 1);
            }}
            className="w-5 h-5 rounded bg-white/10 hover:bg-emerald-500/30 text-gray-200 flex items-center justify-center text-xs"
            title="+1"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      );
    }

    // Radio button category (ワンクリック切替)
    if (col.type === 'radio') {
      const opts = col.options && col.options.length > 0 ? col.options : ['○', '△', '×'];
      return (
        <div className="flex flex-wrap items-center gap-1 px-1.5 py-0.5 h-full">
          {opts.map(opt => {
            const active = String(val || '') === opt;
            const colorClass = active
              ? opt.includes('良好') || opt === '○' || opt === 'Yes' || opt === 'Good' || opt.includes('+')
                ? 'bg-emerald-500 text-white border-emerald-400'
                : opt.includes('NG') || opt === '×' || opt === 'No' || opt === 'Failed' || opt.includes('-') || opt.includes('機能せず')
                ? 'bg-red-500 text-white border-red-400'
                : 'bg-indigo-500 text-white border-indigo-400'
              : 'bg-white/5 text-gray-400 border-white/10 hover:bg-white/15 hover:text-white';
            return (
              <button
                key={opt}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  updateCellValue(dispRow.rowUid, col, active ? '' : opt);
                }}
                className={`px-1.5 py-0.5 rounded-full border text-[10px] font-semibold transition-all leading-tight ${colorClass}`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      );
    }

    // Checkbox category
    if (col.type === 'checkbox') {
      const checked = Boolean(val);
      return (
        <div className="flex items-center justify-center h-full">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => updateCellValue(dispRow.rowUid, col, e.target.checked)}
            className="w-4 h-4 accent-emerald-500 cursor-pointer"
          />
        </div>
      );
    }

    // Date category (only when explicitly chosen as Date!)
    if (col.type === 'date') {
      return (
        <input
          type="date"
          value={typeof val === 'string' ? val : ''}
          onChange={(e) => updateCellValue(dispRow.rowUid, col, e.target.value)}
          className="w-full h-full px-1.5 py-0.5 bg-transparent text-xs text-gray-100 outline-none"
        />
      );
    }

    // Select dropdown category
    if (col.type === 'select') {
      const opts = col.options || [];
      return (
        <select
          value={typeof val === 'string' ? val : ''}
          onChange={(e) => updateCellValue(dispRow.rowUid, col, e.target.value)}
          className="w-full h-full px-1.5 py-1 bg-transparent text-xs text-gray-100 outline-none cursor-pointer"
        >
          <option value="" className="bg-[#161b22] text-gray-400"></option>
          {opts.map(opt => (
            <option key={opt} value={opt} className="bg-[#161b22] text-white">
              {opt}
            </option>
          ))}
        </select>
      );
    }

    // Editing state for text / number / sequence / tags / textarea
    if (isEditing) {
      return (
        <input
          type={col.type === 'number' ? 'number' : 'text'}
          autoFocus
          value={Array.isArray(val) ? val.join(', ') : String(val ?? '')}
          onChange={(e) => {
            const v = e.target.value;
            if (col.type === 'tags') {
              updateCellValue(
                dispRow.rowUid,
                col,
                v
                  .split(/[,、]/)
                  .map(s => s.trim())
                  .filter(Boolean),
                false
              );
            } else {
              updateCellValue(dispRow.rowUid, col, v, false);
            }
          }}
          onBlur={() => setEditingCell(null)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              setEditingCell(null);
              setSelectedCell({ rowIdx: Math.min(displayedRows.length - 1, rowIdx + 1), colIdx });
              requestAnimationFrame(() => gridContainerRef.current?.focus());
            } else if (e.key === 'Tab') {
              e.preventDefault();
              setEditingCell(null);
              const nextC = e.shiftKey ? Math.max(0, colIdx - 1) : Math.min(columns.length - 1, colIdx + 1);
              setSelectedCell({ rowIdx, colIdx: nextC });
              requestAnimationFrame(() => gridContainerRef.current?.focus());
            } else if (e.key === 'Escape') {
              setEditingCell(null);
              requestAnimationFrame(() => gridContainerRef.current?.focus());
            }
          }}
          className={`w-full h-full px-2 py-1 bg-[#0b1020] text-xs text-white outline-none ring-2 ring-inset ring-indigo-500 ${
            col.type === 'sequence' ? 'font-mono tracking-wider uppercase' : ''
          }`}
        />
      );
    }

    // Read view for tags
    if (col.type === 'tags' && Array.isArray(val) && val.length > 0) {
      return (
        <div className="flex flex-wrap gap-1 px-1.5 py-0.5 overflow-hidden">
          {val.map((tag: string, i: number) => (
            <span
              key={i}
              className="px-1.5 py-0.2 rounded bg-indigo-500/20 border border-indigo-500/30 text-indigo-200 text-[10px] truncate max-w-[110px]"
            >
              {tag}
            </span>
          ))}
        </div>
      );
    }

    // Read view for DNA sequence
    if (col.type === 'sequence' && displayStr) {
      return (
        <div className="px-2 py-1 text-xs font-mono text-emerald-300 tracking-wider truncate" title={displayStr}>
          {cleanDnaSequence(displayStr) || displayStr}
        </div>
      );
    }

    // Read view for standard text / number (preserves raw text with zero date conversion)
    return (
      <div
        className={`px-2 py-1 text-xs text-gray-100 truncate min-h-[26px] ${
          col.type === 'number' ? 'font-mono text-right' : ''
        }`}
        title={displayStr}
      >
        {displayStr}
      </div>
    );
  };

  return (
    <div
      className={`bg-[#121722] border rounded-2xl overflow-hidden flex flex-col shadow-xl transition-colors ${
        isDraggingFile ? 'border-emerald-400 ring-2 ring-emerald-400/40' : 'border-white/10'
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const f = e.dataTransfer.files?.[0];
        if (f && /\.(xlsx?|csv|tsv)$/i.test(f.name)) {
          handleExcelFileSelected(f);
        }
      }}
    >
      {/* ─── TOP RIBBON BAR ─── */}
      <div className="p-3 border-b border-white/10 bg-[#161c28] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex-shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-sm text-white">
                {isEn ? 'Custom Databases (Excel-like Spreadsheet)' : 'カスタムデータベース (Excelスプレッドシート管理)'}
              </h3>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-gray-400">
                {isEn ? 'Auto-Date OFF' : '自動日付変換OFF'}
              </span>
            </div>
            <p className="text-[11px] text-gray-400 truncate">
              {isEn
                ? 'Right-click a column header or row to set column category (Text, Number, Counter, Radio, Date, DNA Sequence). Supports Excel copy/paste & .xlsx import.'
                : '列ヘッダーや行を右クリックで値のカテゴリ（文字列・数値・カウント・ラジオ・日付・DNA配列）を設定。Excelのコピペ・.xlsx一括読込対応。'}
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Toggle Search-Centered Database Organizer Sidebar */}
          {databases.length > 0 && (
            <button
              type="button"
              onClick={() => toggleOrganizerOpen()}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                organizerOpen
                  ? 'bg-teal-600/25 border-teal-400/50 text-teal-200'
                  : 'bg-white/5 hover:bg-white/10 border-white/15 text-gray-200'
              }`}
              title={
                isEn
                  ? 'Open/close search-centered database organizer (search names, folders, columns & cell contents)'
                  : 'データベース検索・整理パネルを開閉（DB名・フォルダ・列名・セル中身を横断検索）'
              }
            >
              <PanelLeftOpen className="w-3.5 h-3.5 text-teal-400" />
              <span>{isEn ? 'Search & Organize' : 'DB検索・整理'}</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/30 text-teal-200">
                {databases.length}
              </span>
            </button>
          )}

          {/* Create Database Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setCreateMenuOpen(v => !v)}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isEn ? 'Create Database' : 'データベースを作成'}</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-80" />
            </button>

            {createMenuOpen && (
              <div
                className="absolute right-0 top-full mt-1.5 w-72 bg-[#1a2232] border border-white/15 rounded-xl shadow-2xl py-1.5 z-50 text-xs"
                onMouseLeave={() => setCreateMenuOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => handleCreateDatabase()}
                  className="w-full text-left px-3 py-2 hover:bg-indigo-500/20 flex items-center gap-2.5"
                >
                  <Grid3X3 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                  <div>
                    <div className="font-bold text-white">{isEn ? 'Blank Excel Sheet' : '白紙のExcelシートを作成'}</div>
                    <div className="text-[10px] text-gray-400">{isEn ? 'Build freely from empty headers & cells' : '項目欄と空白マスから自由に構築'}</div>
                  </div>
                </button>
                <div className="my-1 border-t border-white/10" />
                <div className="px-3 py-1 text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
                  {isEn ? 'Research Templates (Instant Sheet)' : '研究テンプレート (Excel形式で即作成)'}
                </div>
                {PRESET_TEMPLATES.map(tpl => {
                  const Icon = tpl.icon;
                  const enTpl = isEn ? PRESET_TEMPLATE_EN[tpl.id] : undefined;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleCreateDatabase(tpl.id)}
                      className="w-full text-left px-3 py-2 hover:bg-indigo-500/20 flex items-center gap-2.5"
                    >
                      <Icon className="w-4 h-4 flex-shrink-0" style={{ color: tpl.color }} />
                      <div className="min-w-0">
                        <div className="font-semibold text-gray-100 truncate">{enTpl?.name || tpl.name}</div>
                        <div className="text-[10px] text-gray-400 truncate">{enTpl?.description || tpl.description}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Excel / CSV Import */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-1.5"
            title={isEn ? 'Import a local .xlsx / .xls / .csv file directly as a sheet' : 'PCの .xlsx / .xls / .csv ファイルをそのままシートとして一括インポート'}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{isEn ? 'Import Excel/CSV' : 'Excel/CSV読込'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.tsv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleExcelFileSelected(f);
              e.target.value = '';
            }}
          />

          {activeDb && (
            <>
              <button
                type="button"
                onClick={() => handleExportSpreadsheet('xlsx')}
                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 text-xs flex items-center gap-1"
                title={isEn ? 'Export as Excel (.xlsx)' : 'Excel (.xlsx) 形式でエクスポート'}
              >
                <Download className="w-3.5 h-3.5 text-blue-400" />
                <span>{isEn ? 'Export .xlsx' : '.xlsx出力'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportSpreadsheet('csv')}
                className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 text-xs"
                title={isEn ? 'Export as CSV' : 'CSV形式でエクスポート'}
              >
                CSV
              </button>
            </>
          )}
        </div>
      </div>

      {/* ─── SHEET TOOLBAR (Active Sheet Controls) ─── */}
      {activeDb && (
        <div className="px-3 py-2 border-b border-white/10 bg-[#0f141e] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {/* Editable Sheet Title */}
            <input
              type="text"
              value={sheetName}
              onChange={(e) => {
                setSheetName(e.target.value);
                setIsDirty(true);
              }}
              className="bg-white/5 border border-white/10 focus:border-indigo-500 rounded-lg px-2.5 py-1 text-xs font-bold text-white outline-none w-44"
              placeholder={isEn ? 'Sheet name...' : 'シート名...'}
            />

            {/* Quick Pin & Folder Organization Controls for Active DB */}
            <button
              type="button"
              onClick={() => handleTogglePinDb(activeDb)}
              className={`p-1.5 rounded-lg border transition-colors ${
                activeDb.is_pinned
                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                  : 'bg-white/5 border-white/10 text-gray-400 hover:text-amber-300 hover:bg-white/10'
              }`}
              title={
                activeDb.is_pinned
                  ? isEn
                    ? 'Pinned (click to unpin)'
                    : 'ピン留め中（クリックで解除）'
                  : isEn
                  ? 'Pin this database'
                  : 'このデータベースをピン留め'
              }
            >
              <Pin className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => openOrganizeModal(activeDb)}
              className={`px-2 py-1 rounded-lg border text-[11px] flex items-center gap-1 transition-colors max-w-[160px] ${
                activeDb.folder
                  ? 'bg-indigo-500/15 border-indigo-400/35 text-indigo-200 hover:bg-indigo-500/25'
                  : 'bg-white/5 border-white/10 text-gray-400 hover:text-white hover:bg-white/10'
              }`}
              title={
                isEn
                  ? 'Set folder, memo, pin & default view for this database'
                  : 'このデータベースのフォルダ・メモ・表示形式を整理'
              }
            >
              <Folder className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="truncate">
                {activeDb.folder || (isEn ? 'Set folder' : 'フォルダ設定')}
              </span>
            </button>

            {/* View Mode Toggle Pill: Sheet View vs Box / Plate Map (saved per database) */}
            <div className="flex items-center p-0.5 rounded-lg bg-black/40 border border-white/15">
              <button
                type="button"
                onClick={() => handleSwitchViewMode('sheet')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  viewMode === 'sheet'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-gray-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{isEn ? 'Sheet View' : '表ビュー (Excelシート)'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchViewMode('box')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  viewMode === 'box'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-gray-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Grid3X3 className="w-3.5 h-3.5" />
                <span>{isEn ? 'Box / Plate Map' : 'ボックス / プレートマップ'}</span>
              </button>
            </div>

            {/* Undo / Redo */}
            <div className="flex items-center gap-0.5 bg-white/5 rounded-lg p-0.5 border border-white/10">
              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                className="p-1 rounded hover:bg-white/10 disabled:opacity-30 text-gray-300"
                title={isEn ? 'Undo (Ctrl+Z)' : '元に戻す (Ctrl+Z)'}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                className="p-1 rounded hover:bg-white/10 disabled:opacity-30 text-gray-300"
                title={isEn ? 'Redo (Ctrl+Y)' : 'やり直す (Ctrl+Y)'}
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {viewMode === 'sheet' && (
              <>
                {/* Add Row / Add Column */}
                <button
                  type="button"
                  onClick={() => appendBlankRows(50)}
                  className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 flex items-center gap-1"
                  title={isEn ? 'Append 50 blank rows' : '空白行を50行追加'}
                >
                  <Rows className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{isEn ? '+50 Rows' : '+50行追加'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => insertColumnAt(columns.length)}
                  className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 flex items-center gap-1"
                  title={isEn ? 'Add a column on the right' : '右端に列を追加'}
                >
                  <Columns className="w-3.5 h-3.5 text-indigo-400" />
                  <span>{isEn ? '+Column' : '+列追加'}</span>
                </button>

                {/* Duplicate highlight toggle */}
                <button
                  type="button"
                  onClick={() => setHighlightDuplicates(v => !v)}
                  className={`px-2 py-1 rounded-lg border flex items-center gap-1 transition-colors ${
                    highlightDuplicates
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                  }`}
                  title={isEn ? 'Highlight duplicate IDs, sequences, or values' : '重複するID・配列・値をハイライト表示'}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Duplicates' : '重複チェック'}</span>
                </button>

                {/* Search */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={isEn ? 'Search in sheet...' : 'シート内検索...'}
                    className="bg-black/30 border border-white/10 rounded-lg pl-8 pr-6 py-1 text-xs text-white outline-none focus:border-indigo-500 w-44"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-1.5 top-1.5 text-gray-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-gray-400 font-mono">
              {isEn ? `${filledRowCount} rows × ${columns.length} cols` : `データ ${filledRowCount}行 × ${columns.length}列`}
            </span>
            {isDirty ? (
              <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                {isEn ? 'Unsaved' : '未保存'}
              </span>
            ) : lastSavedTime ? (
              <span className="text-[10px] text-emerald-400/90">
                {isEn ? `✓ Saved ${lastSavedTime}` : `✓ ${lastSavedTime} 保存済`}
              </span>
            ) : null}

            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveSheet(false)}
              className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1"
              title={isEn ? 'Save (Ctrl+S)' : '保存 (Ctrl+S)'}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? (isEn ? 'Saving...' : '保存中...') : (isEn ? 'Save' : '保存')}</span>
            </button>

            <button
              type="button"
              onClick={() => handleDeleteDatabase(activeDb.id, activeDb.name)}
              className="p-1.5 rounded-lg hover:bg-red-500/20 text-gray-500 hover:text-red-400"
              title={isEn ? 'Delete this database' : 'このデータベースを削除'}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ─── MAIN WORKSPACE (OPTIONAL LEFT ORGANIZER SIDEBAR + ACTIVE SHEET / BOX VIEW) ─── */}
      <div className="flex flex-1 min-h-0">
        {organizerOpen && databases.length > 0 && (
          <CustomDbOrganizerSidebar
            isEn={isEn}
            databases={databases}
            activeDbId={activeDbId}
            onSelectDb={handleSelectDbFromOrganizer}
            onTogglePin={handleTogglePinDb}
            onOpenOrganizeModal={openOrganizeModal}
            onDeleteDb={handleDeleteDatabase}
            onCreateNewDb={(folder) => handleCreateDatabase(undefined, folder)}
            onClose={() => toggleOrganizerOpen(false)}
          />
        )}

        <div className="flex-1 min-w-0 flex flex-col">
      {/* ─── EXCEL-LIKE SPREADSHEET GRID ─── */}
      {loading ? (
        <div className="py-16 text-center text-sm text-gray-400">{isEn ? 'Loading...' : '読み込み中...'}</div>
      ) : !activeDb ? (
        <div className="py-16 px-6 flex flex-col items-center justify-center text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <FileSpreadsheet className="w-8 h-8" />
          </div>
          <div className="max-w-lg space-y-1.5">
            <h4 className="text-base font-bold text-white">
              {isEn ? 'Manage All Your Lab Spreadsheets in One Place' : 'PCに散らばったExcelファイルをここで一括管理'}
            </h4>
            <p className="text-xs text-gray-400 leading-relaxed">
              {isEn
                ? 'Click "Create Database" to open a blank spreadsheet or a research template (Primers, Transformants, Antibodies). You can also drag & drop existing .xlsx / .csv files directly here.'
                : '「データベースを作成」で白紙のExcelシートや研究テンプレート（プライマー・形質転換体・抗体）を即座に開けます。既存の `.xlsx` / `.csv` ファイルをここにドラッグ＆ドロップして読み込むこともできます。'}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => handleCreateDatabase()}
              className="btn-primary px-4 py-2 text-xs font-semibold flex items-center gap-1.5"
            >
              <Grid3X3 className="w-4 h-4" /> {isEn ? 'Create Blank Sheet' : '白紙のExcelシートを作成'}
            </button>
            <button
              type="button"
              onClick={() => handleCreateDatabase('primers')}
              className="px-4 py-2 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/40 text-cyan-200 text-xs font-semibold flex items-center gap-1.5"
            >
              <Dna className="w-4 h-4" /> {isEn ? 'Primer Management Template' : 'プライマー管理テンプレート'}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold flex items-center gap-1.5"
            >
              <Upload className="w-4 h-4" /> {isEn ? 'Import .xlsx / .csv' : '.xlsx / .csv を読み込み'}
            </button>
          </div>
        </div>
      ) : viewMode === 'box' ? (
        <div className="relative flex-1 overflow-auto custom-scrollbar">
          {sheetLoading && (
            <div className="absolute inset-0 bg-black/40 z-30 flex items-center justify-center text-xs text-gray-200">
              {isEn ? 'Loading box map...' : 'ボックスマップを読み込み中...'}
            </div>
          )}
          <FreezerBoxView
            db={activeDb}
            sheetName={sheetName}
            columns={columns}
            rows={nonEmptyBoxRows}
            boxConfig={effectiveBoxConfig}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            onUpdateBoxConfig={handleUpdateBoxConfig}
            onAutoAddBoxColumns={handleAutoAddBoxColumns}
            onUpdateRowData={handleBoxUpdateRowData}
            onBatchUpdateRows={handleBoxBatchUpdateRows}
            onCreateRowAtWell={handleBoxCreateRowAtWell}
            onJumpToSheetRow={handleJumpToSheetRow}
          />
        </div>
      ) : (
        <div
          ref={gridContainerRef}
          tabIndex={0}
          onKeyDown={handleGridKeyDown}
          onPaste={handleGridPaste}
          className="relative flex-1 overflow-auto custom-scrollbar outline-none bg-[#0b0f17]"
          style={{ maxHeight: '62vh', minHeight: '420px' }}
        >
          {sheetLoading && (
            <div className="absolute inset-0 bg-black/40 z-30 flex items-center justify-center text-xs text-gray-200">
              {isEn ? 'Loading sheet...' : 'シートを読み込み中...'}
            </div>
          )}

          <table className={`border-collapse table-fixed w-max min-w-full select-none ${fillDrag ? 'cursor-crosshair' : ''}`}>
            <thead className="sticky top-0 z-20">
              {/* Row 1: Excel Column Letters (A, B, C...) + Category Badge */}
              <tr className="bg-[#182030] text-[10px] text-gray-400">
                <th className="w-12 min-w-[48px] border border-white/10 bg-[#141a26] text-center font-mono sticky left-0 z-30">
                  #
                </th>
                {columns.map((col, colIdx) => {
                  const meta = COLUMN_CATEGORY_META[col.type] || COLUMN_CATEGORY_META.text;
                  const catLabel = getCategoryLabel(col.type);
                  const isSorted = sortConfig?.colKey === col.key;
                  return (
                    <th
                      key={col.key}
                      style={{ width: `${col.width || 145}px`, minWidth: `${col.width || 145}px` }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({ x: e.clientX, y: e.clientY, kind: 'col', colIdx, rowIdx: 0 });
                      }}
                      className="relative border border-white/10 px-1.5 py-0.5 font-normal hover:bg-white/5 cursor-context-menu"
                      title={
                        isEn
                          ? `Right-click to change column category, sort, or edit (${catLabel})`
                          : `右クリックで列カテゴリ変更・ソート・列操作 (${meta.label})`
                      }
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono font-bold text-gray-400">{indexToExcelCol(colIdx)}</span>
                        <div className="flex items-center gap-1">
                          {isSorted && (
                            <span className="text-indigo-400">
                              {sortConfig.dir === 'asc' ? '▲' : '▼'}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              setContextMenu({ x: rect.left, y: rect.bottom + 2, kind: 'col', colIdx, rowIdx: 0 });
                            }}
                            className={`px-1 rounded text-[9px] font-mono border transition-colors ${
                              col.type === 'text'
                                ? 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                                : 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
                            }`}
                            title={
                              isEn
                                ? `Category: ${catLabel} (click or right-click to change)`
                                : `カテゴリ: ${meta.label} (クリックまたは右クリックで変更)`
                            }
                          >
                            {meta.shortBadge}
                          </button>
                        </div>
                      </div>

                      {/* Column Width Resize Handle */}
                      <div
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          resizingRef.current = {
                            colIdx,
                            startX: e.clientX,
                            startW: col.width || 145,
                          };
                        }}
                        className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-indigo-400/60"
                      />
                    </th>
                  );
                })}
                <th className="w-10 border border-white/10 bg-[#141a26] text-center">
                  <button
                    type="button"
                    onClick={() => insertColumnAt(columns.length)}
                    className="p-1 text-gray-400 hover:text-emerald-400"
                    title={isEn ? 'Add column' : '列を追加'}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </th>
              </tr>

              {/* Row 2: Editable Column Headers (項目入力欄) */}
              <tr className="bg-[#1e293b]">
                <th className="w-12 min-w-[48px] border border-white/15 bg-[#182030] text-[10px] font-semibold text-indigo-300 sticky left-0 z-30">
                  {isEn ? 'Header' : '項目'}
                </th>
                {columns.map((col, colIdx) => (
                  <th
                    key={`hdr-${col.key}`}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({ x: e.clientX, y: e.clientY, kind: 'col', colIdx, rowIdx: 0 });
                    }}
                    className="border border-white/15 p-0 bg-[#1c2638]"
                  >
                    <input
                      type="text"
                      value={col.name}
                      onFocus={() => {
                        setSelectedCell(null);
                        setEditingCell(null);
                      }}
                      onChange={(e) => updateColumnName(colIdx, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter' || e.key === 'Escape') {
                          e.currentTarget.blur();
                        }
                      }}
                      placeholder={isEn ? `Col ${indexToExcelCol(colIdx)}...` : `項目 ${indexToExcelCol(colIdx)}...`}
                      className="w-full bg-transparent px-2 py-1.5 text-xs font-bold text-white placeholder:text-gray-500 outline-none select-text focus:bg-indigo-950/60 focus:ring-1 focus:ring-inset focus:ring-indigo-400"
                    />
                  </th>
                ))}
                <th className="border border-white/15 bg-[#182030]" />
              </tr>
            </thead>

            <tbody>
              {displayedRows.map((dispRow, rowIdx) => (
                <tr key={dispRow.rowUid} data-row-uid={dispRow.rowUid} className="hover:bg-white/[0.025]">
                  {/* Left Row Number Gutter (Right-click for row/category context menu) */}
                  <td
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        kind: 'row',
                        colIdx: selectedCell?.colIdx ?? 0,
                        rowIdx: dispRow.originalIndex,
                      });
                    }}
                    className="border border-white/10 bg-[#141a26] text-center text-[10px] font-mono text-gray-500 hover:text-white hover:bg-indigo-500/20 cursor-context-menu sticky left-0 z-10"
                    title={isEn ? 'Right-click for row actions & column category' : '右クリックで行操作・カテゴリ設定'}
                  >
                    {rowIdx + 1}
                  </td>

                  {columns.map((col, colIdx) => {
                    const isSelected = selectedCell?.rowIdx === rowIdx && selectedCell?.colIdx === colIdx;
                    const isEditingThis = editingCell?.rowIdx === rowIdx && editingCell?.colIdx === colIdx;
                    const isFillPreview = fillPreviewCellSet.has(`${rowIdx}:${colIdx}`);
                    const cellText = formatCellDisplayValue(dispRow.data[col.key], col).trim().toLowerCase();
                    const isDup =
                      highlightDuplicates &&
                      cellText !== '' &&
                      duplicateMap.get(col.key)?.has(cellText);

                    return (
                      <td
                        key={`${dispRow.rowUid}-${col.key}`}
                        onClick={() => {
                          setSelectedCell({ rowIdx, colIdx });
                          if (editingCell && (editingCell.rowIdx !== rowIdx || editingCell.colIdx !== colIdx)) {
                            setEditingCell(null);
                          }
                        }}
                        onDoubleClick={() => {
                          if (!col.computed && col.type !== 'radio' && col.type !== 'counter' && col.type !== 'checkbox') {
                            setSelectedCell({ rowIdx, colIdx });
                            setEditingCell({ rowIdx, colIdx });
                          }
                        }}
                        onMouseEnter={() => {
                          if (!fillDragRef.current) return;
                          const drag = fillDragRef.current;
                          const dRow = Math.abs(rowIdx - drag.startRowIdx);
                          const dCol = Math.abs(colIdx - drag.startColIdx);
                          if (dRow >= dCol) {
                            setFillDrag(prev =>
                              prev ? { ...prev, endRowIdx: rowIdx, endColIdx: prev.startColIdx } : null
                            );
                          } else {
                            setFillDrag(prev =>
                              prev ? { ...prev, endRowIdx: prev.startRowIdx, endColIdx: colIdx } : null
                            );
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setSelectedCell({ rowIdx, colIdx });
                          setContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            kind: 'cell',
                            colIdx,
                            rowIdx: dispRow.originalIndex,
                          });
                        }}
                        className={`relative border p-0 align-middle transition-colors ${
                          isFillPreview
                            ? 'border-emerald-400 border-dashed ring-1 ring-inset ring-emerald-400/80 bg-emerald-500/15'
                            : isSelected
                            ? 'border-indigo-400 ring-1 ring-inset ring-indigo-400 bg-indigo-500/10'
                            : isDup
                            ? 'border-amber-400/60 bg-amber-500/15'
                            : 'border-white/[0.08] bg-[#0e131e]'
                        }`}
                      >
                        {renderCell(dispRow, rowIdx, col, colIdx)}

                        {/* Excel-style Bottom-Right Fill Handle */}
                        {isSelected && !isEditingThis && !col.computed && (
                          <div
                            onMouseDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setFillOptionsMenu(null);
                              setFillDrag({
                                startRowIdx: rowIdx,
                                startColIdx: colIdx,
                                endRowIdx: rowIdx,
                                endColIdx: colIdx,
                              });
                            }}
                            title={
                              isEn
                                ? 'Drag to copy or auto-fill numeric series'
                                : '右下をドラッグしてコピー・連番入力'
                            }
                            className="absolute -bottom-[4px] -right-[4px] w-[9px] h-[9px] bg-indigo-400 hover:bg-emerald-400 border border-[#0b0f17] rounded-[1px] cursor-crosshair z-[15] shadow-sm transition-colors"
                          />
                        )}
                      </td>
                    );
                  })}

                  <td className="border border-white/[0.06] bg-[#0c1018]" />
                </tr>
              ))}
            </tbody>
          </table>

          {/* Bottom +50 Rows Append Bar */}
          <div className="p-2.5 bg-[#101622] border-t border-white/10 flex items-center justify-center sticky left-0">
            <button
              type="button"
              onClick={() => appendBlankRows(50)}
              className="px-4 py-1.5 rounded-lg bg-white/5 hover:bg-emerald-500/20 border border-white/10 hover:border-emerald-400/40 text-xs font-semibold text-gray-300 hover:text-emerald-200 flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-400" />
              <span>{isEn ? `Add 50 rows (currently ${rows.length} rows)` : `50行を追加する（現在 ${rows.length}行）`}</span>
            </button>
          </div>
        </div>
      )}
        </div>
      </div>

      {/* ─── BOTTOM EXCEL-STYLE SHEET TABS BAR ─── */}
      <div className="px-2 py-1.5 border-t border-white/10 bg-[#151b26] flex items-center gap-1.5 overflow-x-auto custom-scrollbar">
        <button
          type="button"
          onClick={() => handleCreateDatabase()}
          className="px-2 py-1 rounded-md bg-white/5 hover:bg-indigo-600 text-gray-300 hover:text-white text-xs flex items-center gap-1 flex-shrink-0 transition-colors"
          title={isEn ? 'Add new blank Excel sheet' : '新しい白紙Excelシートを追加'}
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        {databases.length >= 4 && (
          <div className="relative flex-shrink-0">
            <Search className="w-3 h-3 text-gray-500 absolute left-2 top-1.5" />
            <input
              type="text"
              value={tabFilterQuery}
              onChange={(e) => setTabFilterQuery(e.target.value)}
              placeholder={isEn ? 'Filter tabs...' : 'タブ絞り込み...'}
              className="w-32 bg-black/30 border border-white/10 focus:border-teal-400 rounded-md pl-6 pr-5 py-0.5 text-[11px] text-white placeholder:text-gray-500 outline-none"
            />
            {tabFilterQuery && (
              <button
                type="button"
                onClick={() => setTabFilterQuery('')}
                className="absolute right-1.5 top-1.5 text-gray-400 hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        {sortedTabDatabases.map(dbItem => {
          const isActive = dbItem.id === activeDbId;
          return (
            <button
              key={dbItem.id}
              type="button"
              onClick={() => handleSelectDbFromOrganizer(dbItem.id)}
              title={
                dbItem.folder
                  ? `[${dbItem.folder}] ${dbItem.name}${dbItem.description ? ` — ${dbItem.description}` : ''}`
                  : dbItem.description
                  ? `${dbItem.name} — ${dbItem.description}`
                  : dbItem.name
              }
              className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 flex-shrink-0 border transition-colors ${
                isActive
                  ? 'bg-teal-500/15 text-teal-200 border-teal-400/40 font-semibold'
                  : 'bg-white/[0.03] text-gray-400 border-transparent hover:bg-white/10 hover:text-white'
              }`}
            >
              {dbItem.is_pinned && (
                <Pin className="w-3 h-3 text-amber-400 flex-shrink-0" />
              )}
              {dbItem.box_config?.defaultViewMode === 'box' ? (
                <Grid3X3 className="w-3 h-3 text-teal-400 opacity-90" />
              ) : (
                <FileSpreadsheet className="w-3 h-3 opacity-75" />
              )}
              {dbItem.folder && (
                <span className="text-[10px] px-1 rounded bg-indigo-500/20 text-indigo-300 max-w-[70px] truncate">
                  {dbItem.folder}
                </span>
              )}
              <span className="max-w-[160px] truncate">{dbItem.name}</span>
              <span className="text-[10px] opacity-60 font-mono">({dbItem.item_count || 0})</span>
            </button>
          );
        })}

        {tabFilterQuery && sortedTabDatabases.length === 0 && (
          <span className="text-[11px] text-gray-500 px-2 flex-shrink-0">
            {isEn ? 'No matching tabs' : '一致するタブがありません'}
          </span>
        )}
      </div>

      {/* ─── RIGHT-CLICK CONTEXT MENU (Column Category / Sort / Row & Column Ops) ─── */}
      {contextMenu && columns[contextMenu.colIdx] && (
        <div
          style={{
            position: 'fixed',
            top: Math.min(contextMenu.y, window.innerHeight - 440),
            left: Math.min(contextMenu.x, window.innerWidth - 260),
          }}
          onClick={(e) => e.stopPropagation()}
          className="z-[1100] w-64 bg-[#1a2232] border border-white/15 rounded-xl shadow-2xl py-1.5 text-xs text-gray-200 overflow-hidden"
        >
          <div className="px-3 py-1 text-[10px] font-bold text-indigo-300 border-b border-white/10 flex items-center justify-between">
            <span>
              {isEn
                ? `Column ${indexToExcelCol(contextMenu.colIdx)}${columns[contextMenu.colIdx]!.name ? ` (${columns[contextMenu.colIdx]!.name})` : ''} Category`
                : `列 ${indexToExcelCol(contextMenu.colIdx)}${columns[contextMenu.colIdx]!.name ? ` (${columns[contextMenu.colIdx]!.name})` : ''} のカテゴリ`}
            </span>
          </div>

          <div className="py-1">
            {(
              ['text', 'number', 'counter', 'radio', 'date', 'sequence', 'select', 'tags'] as ColumnCategory[]
            ).map(cat => {
              const meta = COLUMN_CATEGORY_META[cat];
              const active = columns[contextMenu.colIdx]!.type === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => changeColumnCategory(contextMenu.colIdx, cat)}
                  className={`w-full text-left px-3 py-1.5 hover:bg-indigo-500/20 flex items-center justify-between ${
                    active ? 'bg-indigo-500/15 text-indigo-200 font-bold' : ''
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-6 text-center font-mono text-[10px] px-1 rounded bg-white/10">
                      {meta.shortBadge}
                    </span>
                    <span>{getCategoryLabel(cat)}</span>
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                </button>
              );
            })}
          </div>

          {(columns[contextMenu.colIdx]!.type === 'radio' || columns[contextMenu.colIdx]!.type === 'select') && (
            <button
              type="button"
              onClick={() => {
                setOptionEditColIdx(contextMenu.colIdx);
                setOptionEditText((columns[contextMenu.colIdx]!.options || []).join(', '));
                setContextMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 bg-indigo-500/10 hover:bg-indigo-500/25 text-indigo-300 font-semibold flex items-center gap-2 border-y border-white/10"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>{isEn ? 'Edit choices...' : '選択肢を編集...'}</span>
            </button>
          )}

          {/* Sort & Column operations */}
          <div className="border-t border-white/10 pt-1 mt-1">
            <div className="grid grid-cols-2 gap-1 px-2 pb-1">
              <button
                type="button"
                onClick={() => {
                  setSortConfig({ colKey: columns[contextMenu.colIdx]!.key, dir: 'asc' });
                  setContextMenu(null);
                }}
                className="py-1 rounded bg-white/5 hover:bg-white/10 flex items-center justify-center gap-1 text-[11px]"
              >
                <ArrowUp className="w-3 h-3" /> {isEn ? 'Sort A→Z' : '昇順'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSortConfig({ colKey: columns[contextMenu.colIdx]!.key, dir: 'desc' });
                  setContextMenu(null);
                }}
                className="py-1 rounded bg-white/5 hover:bg-white/10 flex items-center justify-center gap-1 text-[11px]"
              >
                <ArrowDown className="w-3 h-3" /> {isEn ? 'Sort Z→A' : '降順'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 px-2 pb-1">
              <button
                type="button"
                onClick={() => insertColumnAt(contextMenu.colIdx)}
                className="py-1 rounded bg-white/5 hover:bg-white/10 text-[11px]"
              >
                {isEn ? '+ Col Left' : '+ 左に列挿入'}
              </button>
              <button
                type="button"
                onClick={() => insertColumnAt(contextMenu.colIdx + 1)}
                className="py-1 rounded bg-white/5 hover:bg-white/10 text-[11px]"
              >
                {isEn ? '+ Col Right' : '+ 右に列挿入'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 px-2 pb-1">
              <button
                type="button"
                onClick={() => moveColumn(contextMenu.colIdx, -1)}
                className="py-1 rounded bg-white/5 hover:bg-white/10 flex items-center justify-center text-[11px]"
                title={isEn ? 'Move left' : '左へ移動'}
              >
                <ArrowLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => moveColumn(contextMenu.colIdx, 1)}
                className="py-1 rounded bg-white/5 hover:bg-white/10 flex items-center justify-center text-[11px]"
                title={isEn ? 'Move right' : '右へ移動'}
              >
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => deleteColumnAt(contextMenu.colIdx)}
                className="py-1 rounded bg-red-500/15 hover:bg-red-500/30 text-red-300 text-[11px]"
              >
                {isEn ? 'Delete Col' : '列削除'}
              </button>
            </div>
          </div>

          {/* Row operations */}
          {contextMenu.kind !== 'col' && (
            <div className="border-t border-white/10 pt-1 mt-1 px-2 space-y-1">
              <div className="text-[10px] text-gray-500 px-1">
                {isEn ? `Row #${contextMenu.rowIdx + 1} Actions` : `行 #${contextMenu.rowIdx + 1} の操作`}
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => insertRowAt(contextMenu.rowIdx)}
                  className="py-1 rounded bg-white/5 hover:bg-white/10 text-[11px]"
                >
                  {isEn ? '+ Row Above' : '+ 上に行挿入'}
                </button>
                <button
                  type="button"
                  onClick={() => insertRowAt(contextMenu.rowIdx + 1)}
                  className="py-1 rounded bg-white/5 hover:bg-white/10 text-[11px]"
                >
                  {isEn ? '+ Row Below' : '+ 下に行挿入'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => duplicateRowAt(contextMenu.rowIdx)}
                  className="py-1 rounded bg-white/5 hover:bg-white/10 flex items-center justify-center gap-1 text-[11px]"
                >
                  <Copy className="w-3 h-3" /> {isEn ? 'Duplicate Row' : '行を複製'}
                </button>
                <button
                  type="button"
                  onClick={() => deleteRowAt(contextMenu.rowIdx)}
                  className="py-1 rounded bg-red-500/15 hover:bg-red-500/30 text-red-300 text-[11px]"
                >
                  {isEn ? 'Delete Row' : '行を削除'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ─── COLUMN OPTIONS EDITOR MODAL (Radio / Dropdown) ─── */}
      {optionEditColIdx !== null && (
        <div
          className="fixed inset-0 z-[1150] bg-black/70 flex items-center justify-center p-4"
          onClick={() => setOptionEditColIdx(null)}
        >
          <div
            className="bg-[#161b22] border border-white/15 rounded-xl w-full max-w-md p-4 space-y-3 shadow-2xl text-gray-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm">{isEn ? 'Customize Choices' : '選択肢のカスタマイズ'}</h4>
              <button onClick={() => setOptionEditColIdx(null)} className="text-gray-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-400">
              {isEn
                ? 'Enter choices separated by commas or line breaks (e.g., Good, Weak, Untested, Failed / ○, △, ×)'
                : 'カンマまたは改行区切りで選択肢を入力してください（例: 良好, 微弱, 未確認, NG / ○, △, ×）'}
            </p>
            <textarea
              rows={4}
              value={optionEditText}
              onChange={(e) => setOptionEditText(e.target.value)}
              className="w-full bg-black/30 border border-white/15 rounded-lg p-2.5 text-xs text-white outline-none focus:border-indigo-500"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOptionEditColIdx(null)} className="btn-secondary px-3 py-1.5 text-xs">
                {isEn ? 'Cancel' : 'キャンセル'}
              </button>
              <button type="button" onClick={handleSaveColumnOptions} className="btn-primary px-4 py-1.5 text-xs font-semibold">
                {isEn ? 'Apply' : '反映'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── DATABASE ORGANIZATION MODAL (Folder, Pin, Description, Default View) ─── */}
      {organizeModalDb && (
        <div
          className="fixed inset-0 z-[1150] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setOrganizeModalDb(null)}
        >
          <div
            className="bg-[#161b22] border border-white/15 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl text-gray-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-teal-400" />
                <span>{isEn ? 'Organize Database' : 'データベースの整理・設定'}</span>
              </h4>
              <button
                type="button"
                onClick={() => setOrganizeModalDb(null)}
                className="text-gray-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveOrganizeModal} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-gray-300 mb-1">
                  {isEn ? 'Database Name' : 'データベース名'}
                </label>
                <input
                  type="text"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="w-full bg-black/35 border border-white/15 focus:border-teal-400 rounded-lg px-3 py-2 text-xs text-white outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-gray-300 mb-1">
                  {isEn ? 'Folder / Group' : 'フォルダ / グループ'}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    list="custom-db-folder-suggestions"
                    value={orgFolder}
                    onChange={(e) => setOrgFolder(e.target.value)}
                    placeholder={
                      isEn
                        ? 'e.g. Project A, -80°C Freezer, Primers...'
                        : '例: Project A、-80℃冷凍庫、プライマー類...'
                    }
                    className="flex-1 bg-black/35 border border-white/15 focus:border-indigo-400 rounded-lg px-3 py-2 text-xs text-white outline-none"
                  />
                  {orgFolder && (
                    <button
                      type="button"
                      onClick={() => setOrgFolder('')}
                      className="px-2 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white"
                      title={isEn ? 'Clear folder' : 'フォルダを解除'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <datalist id="custom-db-folder-suggestions">
                  {existingFolders.map(f => (
                    <option key={f} value={f} />
                  ))}
                </datalist>

                {existingFolders.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {existingFolders.map(f => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setOrgFolder(f)}
                        className={`px-2 py-0.5 rounded-full text-[10px] border transition-colors flex items-center gap-1 ${
                          orgFolder.trim() === f
                            ? 'bg-indigo-500/25 border-indigo-400 text-indigo-200 font-semibold'
                            : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                        }`}
                      >
                        <Folder className="w-2.5 h-2.5" />
                        <span>{f}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-gray-300 mb-1">
                  {isEn ? 'Description / Searchable Memo' : '説明・検索用メモ'}
                </label>
                <textarea
                  rows={2}
                  value={orgDescription}
                  onChange={(e) => setOrgDescription(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Optional notes, freezer rack location, or keywords for search...'
                      : '用途・保管ラック番号・検索用キーワードなど...'
                  }
                  className="w-full bg-black/35 border border-white/15 focus:border-teal-400 rounded-lg px-3 py-2 text-xs text-white outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-300 mb-1">
                    {isEn ? 'Default View' : '標準の表示形式'}
                  </label>
                  <div className="flex items-center p-0.5 rounded-lg bg-black/40 border border-white/15">
                    <button
                      type="button"
                      onClick={() => setOrgViewMode('sheet')}
                      className={`flex-1 py-1.5 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 ${
                        orgViewMode === 'sheet'
                          ? 'bg-teal-600 text-white'
                          : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      <FileSpreadsheet className="w-3 h-3" />
                      <span>{isEn ? 'Sheet' : '表'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrgViewMode('box')}
                      className={`flex-1 py-1.5 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 ${
                        orgViewMode === 'box'
                          ? 'bg-teal-600 text-white'
                          : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      <Grid3X3 className="w-3 h-3" />
                      <span>{isEn ? 'Box' : 'Box'}</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-col justify-end">
                  <button
                    type="button"
                    onClick={() => setOrgPinned(p => !p)}
                    className={`w-full py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      orgPinned
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                        : 'bg-white/5 border-white/15 text-gray-300 hover:bg-white/10'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" />
                    <span>
                      {orgPinned
                        ? isEn
                          ? 'Pinned to top'
                          : '上部にピン留め中'
                        : isEn
                        ? 'Pin to top'
                        : '上部にピン留め'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setOrganizeModalDb(null)}
                  className="btn-secondary px-3 py-1.5 text-xs"
                >
                  {isEn ? 'Cancel' : 'キャンセル'}
                </button>
                <button
                  type="submit"
                  disabled={orgSaving}
                  className="px-4 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{orgSaving ? (isEn ? 'Saving...' : '保存中...') : isEn ? 'Save' : '保存'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── MULTI-SHEET EXCEL PICKER MODAL ─── */}
      {excelSheetPicker && (
        <div
          className="fixed inset-0 z-[1150] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setExcelSheetPicker(null)}
        >
          <div
            className="bg-[#161b22] border border-white/15 rounded-2xl w-full max-w-md p-5 space-y-3 shadow-2xl text-gray-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                {isEn ? 'Select Sheet to Import' : '読み込むシートを選択'}
              </h4>
              <button onClick={() => setExcelSheetPicker(null)} className="text-gray-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-400">
              {isEn
                ? `"${excelSheetPicker.fileName}" contains multiple sheets. Choose a sheet to import (you can import additional sheets afterward):`
                : `「${excelSheetPicker.fileName}」に複数のシートが含まれています。取り込むシートを選択してください（複数回取り込み可）：`}
            </p>
            <div className="space-y-1.5 max-h-60 overflow-y-auto custom-scrollbar">
              {excelSheetPicker.sheetNames.map(sName => (
                <button
                  key={sName}
                  type="button"
                  onClick={() => importWorksheetAsNewDb(excelSheetPicker.workbook, sName, excelSheetPicker.fileName)}
                  className="w-full text-left px-3 py-2 rounded-lg bg-white/5 hover:bg-emerald-500/20 border border-white/10 hover:border-emerald-400/40 text-xs font-semibold flex items-center justify-between"
                >
                  <span>{sName}</span>
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ─── EXCEL-LIKE AUTO-FILL OPTIONS POPOVER (Choose plain copy or which number to increment) ─── */}
      {fillOptionsMenu && (
        <div
          className="fixed inset-0 z-[1140]"
          onMouseDown={() => setFillOptionsMenu(null)}
        >
          <div
            style={{
              position: 'fixed',
              top: Math.max(
                12,
                Math.min(
                  fillOptionsMenu.y + 8,
                  window.innerHeight - Math.min(460, 210 + fillOptionsMenu.tokens.length * 64 + (fillOptionsMenu.isIsoDate ? 210 : 0))
                )
              ),
              left: Math.max(12, Math.min(fillOptionsMenu.x + 8, window.innerWidth - 340)),
            }}
            onMouseDown={(e) => e.stopPropagation()}
            className="w-80 max-w-[calc(100vw-24px)] bg-[#161e2e] border border-emerald-400/40 rounded-xl shadow-2xl overflow-hidden text-xs text-gray-100"
          >
            {/* Header */}
            <div className="px-3 py-2 bg-[#111826] border-b border-white/10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                <span className="font-bold text-white truncate">
                  {isEn
                    ? `Auto-Fill (${fillOptionsMenu.targetCells.length} cells)`
                    : `オートフィル形式を選択 (${fillOptionsMenu.targetCells.length}マス)`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFillOptionsMenu(null)}
                className="p-0.5 rounded text-gray-400 hover:text-white hover:bg-white/10"
                title={isEn ? 'Cancel (Esc)' : 'キャンセル (Esc)'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Step & Zero-Pad Controls */}
            <div className="px-3 py-2 bg-black/25 border-b border-white/10 space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] text-gray-400 flex-shrink-0">
                  {isEn ? 'Step:' : '増分:'}
                </span>
                <div className="flex items-center gap-1 flex-wrap justify-end">
                  {[-1, 1, 2, 5, 10].map(presetStep => (
                    <button
                      key={presetStep}
                      type="button"
                      onClick={() =>
                        setFillOptionsMenu(prev => (prev ? { ...prev, step: presetStep } : null))
                      }
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                        fillOptionsMenu.step === presetStep
                          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 font-bold'
                          : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10'
                      }`}
                    >
                      {presetStep > 0 ? `+${presetStep}` : presetStep}
                    </button>
                  ))}
                  <input
                    type="number"
                    value={fillOptionsMenu.step}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10);
                      setFillOptionsMenu(prev =>
                        prev ? { ...prev, step: Number.isNaN(n) ? 0 : n } : null
                      );
                    }}
                    className="w-14 bg-black/40 border border-white/15 focus:border-emerald-400 rounded px-1.5 py-0.5 text-[11px] font-mono text-white text-right outline-none"
                    title={isEn ? 'Custom step' : '任意の増分'}
                  />
                </div>
              </div>

              {fillOptionsMenu.tokens.some(t => t.hasLeadingZero) && (
                <label className="flex items-center gap-1.5 text-[11px] text-gray-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={fillOptionsMenu.keepZeroPad}
                    onChange={(e) =>
                      setFillOptionsMenu(prev =>
                        prev ? { ...prev, keepZeroPad: e.target.checked } : null
                      )
                    }
                    className="accent-emerald-500"
                  />
                  <span>
                    {isEn ? 'Preserve zero-padding (001 → 002)' : 'ゼロ埋めを維持する (001 → 002)'}
                  </span>
                </label>
              )}
            </div>

            {/* Choices List */}
            <div className="p-2 space-y-1.5 max-h-72 overflow-y-auto custom-scrollbar">
              {/* Option 1: Plain Copy */}
              <button
                type="button"
                onClick={() =>
                  applyFillOperation({
                    targetCells: fillOptionsMenu.targetCells,
                    rawSourceValue: fillOptionsMenu.rawSourceValue,
                    sourceText: fillOptionsMenu.sourceText,
                    tokens: fillOptionsMenu.tokens,
                    mode: { kind: 'copy' },
                  })
                }
                className="w-full text-left px-2.5 py-2 rounded-lg bg-white/[0.04] hover:bg-indigo-500/20 border border-white/10 hover:border-indigo-400/50 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-gray-100 flex items-center gap-1.5">
                    <Copy className="w-3.5 h-3.5 text-indigo-300" />
                    <span>{isEn ? 'Copy cells (no increment)' : '単純コピー（そのまま複製）'}</span>
                  </span>
                </div>
                <div className="mt-1 text-[10px] font-mono text-gray-400 truncate">
                  {buildFillPreviewSamples(
                    fillOptionsMenu.sourceText,
                    fillOptionsMenu.tokens,
                    { kind: 'copy' },
                    fillOptionsMenu.targetCells.length
                  )}
                </div>
              </button>

              {/* Date Series Options (when dragging an ISO date column) */}
              {fillOptionsMenu.isIsoDate &&
                (
                  [
                    { unit: 'day', labelJa: '日を進める', labelEn: 'Fill Days' },
                    { unit: 'week', labelJa: '週を進める (+7日)', labelEn: 'Fill Weeks (+7d)' },
                    { unit: 'month', labelJa: '月を進める', labelEn: 'Fill Months' },
                    { unit: 'year', labelJa: '年を進める', labelEn: 'Fill Years' },
                  ] as const
                ).map((opt, idx) => {
                  const mode: FillMode = {
                    kind: 'date_series',
                    unit: opt.unit,
                    step: fillOptionsMenu.step || 1,
                  };
                  return (
                    <button
                      key={opt.unit}
                      type="button"
                      onClick={() =>
                        applyFillOperation({
                          targetCells: fillOptionsMenu.targetCells,
                          rawSourceValue: fillOptionsMenu.rawSourceValue,
                          sourceText: fillOptionsMenu.sourceText,
                          tokens: fillOptionsMenu.tokens,
                          mode,
                        })
                      }
                      className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors ${
                        idx === 0
                          ? 'bg-emerald-500/12 hover:bg-emerald-500/25 border-emerald-400/40'
                          : 'bg-white/[0.04] hover:bg-emerald-500/20 border-white/10 hover:border-emerald-400/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          {isEn ? opt.labelEn : opt.labelJa}
                          <span className="ml-1.5 text-[10px] font-mono text-emerald-300">
                            ({(fillOptionsMenu.step || 1) > 0 ? `+${fillOptionsMenu.step || 1}` : fillOptionsMenu.step || 1})
                          </span>
                        </span>
                        {idx === 0 && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/25 text-emerald-200 font-semibold">
                            Enter
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-[10px] font-mono text-emerald-200/90 truncate">
                        →{' '}
                        {buildFillPreviewSamples(
                          fillOptionsMenu.sourceText,
                          fillOptionsMenu.tokens,
                          mode,
                          fillOptionsMenu.targetCells.length
                        )}
                      </div>
                    </button>
                  );
                })}

              {/* Numeric Token Series Options (one choice per number segment found in cell!) */}
              {!fillOptionsMenu.isIsoDate &&
                fillOptionsMenu.tokens.map((tok, idx) => {
                  const isDefault = idx === fillOptionsMenu.tokens.length - 1;
                  const effectiveStep = fillOptionsMenu.step;
                  const mode: FillMode = {
                    kind: 'increment_token',
                    tokenIndex: tok.index,
                    step: effectiveStep,
                    keepZeroPad: fillOptionsMenu.keepZeroPad,
                  };
                  const preview = buildFillPreviewSamples(
                    fillOptionsMenu.sourceText,
                    fillOptionsMenu.tokens,
                    mode,
                    fillOptionsMenu.targetCells.length
                  );
                  return (
                    <button
                      key={`${tok.start}-${tok.end}`}
                      type="button"
                      onClick={() =>
                        applyFillOperation({
                          targetCells: fillOptionsMenu.targetCells,
                          rawSourceValue: fillOptionsMenu.rawSourceValue,
                          sourceText: fillOptionsMenu.sourceText,
                          tokens: fillOptionsMenu.tokens,
                          mode,
                        })
                      }
                      className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors ${
                        isDefault
                          ? 'bg-emerald-500/12 hover:bg-emerald-500/25 border-emerald-400/45'
                          : 'bg-white/[0.04] hover:bg-emerald-500/20 border-white/10 hover:border-emerald-400/45'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-mono text-xs text-gray-200 truncate">
                          <span className="text-gray-400">{tok.prefix}</span>
                          <span className="px-1 py-0.2 mx-0.5 rounded bg-emerald-500/30 border border-emerald-400/60 text-emerald-100 font-bold">
                            {tok.raw}
                          </span>
                          <span className="text-gray-400">{tok.suffix}</span>
                        </div>
                        <span className="text-[10px] font-mono text-emerald-300 flex-shrink-0 flex items-center gap-1">
                          <span>{effectiveStep >= 0 ? `+${effectiveStep}` : effectiveStep}</span>
                          {isDefault && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/25 text-emerald-200 font-sans font-semibold">
                              Enter
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="mt-1 text-[10px] font-mono text-emerald-200/90 truncate">
                        → {preview}
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {unsavedGuard.modal}
    </div>
  );
};
