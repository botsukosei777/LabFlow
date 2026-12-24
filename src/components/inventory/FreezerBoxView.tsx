import React, { useState, useMemo, useEffect, useCallback, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Grid3X3,
  Plus,
  Search,
  X,
  Sparkles,
  ArrowUpRight,
  Trash2,
  Thermometer,
  Settings2,
  Check,
  AlertTriangle,
  Move,
  PackageOpen,
  Minus,
  Image as ImageIcon,
  FileCode2,
} from 'lucide-react';
import { ToastContext } from '../../App';
import {
  type ColumnDef,
  type CustomDb,
  type BoxLayoutConfig,
  type BoxFormatPreset,
  BOX_PRESET_SPECS,
  isPlatePreset,
  clampBoxDim,
  formatWellCoordinate,
  parseWellCoordinate,
  inspectDedicatedBoxColumns,
  indexToExcelCol,
  formatCellDisplayValue,
  cleanDnaSequence,
} from './customDbTypes';

export interface FreezerBoxRowItem {
  rowUid: string;
  id?: number;
  rowIndex: number;
  data: Record<string, any>;
}

export interface FreezerBoxViewProps {
  db: CustomDb;
  sheetName: string;
  columns: ColumnDef[];
  rows: FreezerBoxRowItem[];
  boxConfig: BoxLayoutConfig;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onUpdateBoxConfig: (nextConfig: BoxLayoutConfig, persistNow?: boolean) => void;
  onAutoAddBoxColumns: (
    colsToAppend: ColumnDef[],
    configPatch: Partial<BoxLayoutConfig>
  ) => void;
  onUpdateRowData: (
    rowUid: string,
    nextData: Record<string, any>,
    persistNow?: boolean
  ) => void;
  onBatchUpdateRows: (
    updates: Array<{ rowUid: string; nextData: Record<string, any> }>,
    persistNow?: boolean
  ) => void;
  onCreateRowAtWell: (initialData: Record<string, any>) => string;
  onJumpToSheetRow: (rowUid: string) => void;
}

// Accessible, high-contrast scientific color palette (zero purple gradients)
const WELL_PALETTE: Array<{
  bg: string;
  border: string;
  text: string;
  dot: string;
  printFill: string;
  printStroke: string;
}> = [
  { bg: 'rgba(13, 148, 136, 0.20)', border: '#0D9488', text: '#0F766E', dot: '#14B8A6', printFill: '#CCFBF1', printStroke: '#0D9488' },
  { bg: 'rgba(2, 132, 199, 0.20)', border: '#0284C7', text: '#0369A1', dot: '#38BDF8', printFill: '#E0F2FE', printStroke: '#0284C7' },
  { bg: 'rgba(5, 150, 105, 0.20)', border: '#059669', text: '#047857', dot: '#10B981', printFill: '#D1FAE5', printStroke: '#059669' },
  { bg: 'rgba(217, 119, 6, 0.20)', border: '#D97706', text: '#B45309', dot: '#F59E0B', printFill: '#FEF3C7', printStroke: '#D97706' },
  { bg: 'rgba(225, 29, 72, 0.19)', border: '#E11D48', text: '#BE123C', dot: '#FB7185', printFill: '#FFE4E6', printStroke: '#E11D48' },
  { bg: 'rgba(37, 99, 235, 0.20)', border: '#2563EB', text: '#1D4ED8', dot: '#60A5FA', printFill: '#DBEAFE', printStroke: '#2563EB' },
  { bg: 'rgba(234, 88, 12, 0.20)', border: '#EA580C', text: '#C2410C', dot: '#FB923C', printFill: '#FFEDD5', printStroke: '#EA580C' },
  { bg: 'rgba(101, 163, 13, 0.20)', border: '#65A30D', text: '#4D7C0F', dot: '#84CC16', printFill: '#ECFCCB', printStroke: '#65A30D' },
  { bg: 'rgba(8, 145, 178, 0.20)', border: '#0891B2', text: '#0E7490', dot: '#22D3EE', printFill: '#CFFAFE', printStroke: '#0891B2' },
  { bg: 'rgba(219, 39, 119, 0.19)', border: '#DB2777', text: '#BE185D', dot: '#F472B6', printFill: '#FCE7F3', printStroke: '#DB2777' },
];

const DEFAULT_OCCUPIED_COLOR = {
  bg: 'rgba(15, 118, 110, 0.18)',
  border: '#0D9488',
  text: '#0F766E',
  dot: '#14B8A6',
  printFill: '#CCFBF1',
  printStroke: '#0D9488',
};

const UNLABELED_BOX_TOKEN = '__UNLABELED_BOX__';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function extractColorCategory(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (Array.isArray(val)) {
    const first = val.map(v => String(v ?? '').trim()).find(Boolean);
    return first || '';
  }
  if (typeof val === 'boolean') return val ? 'Yes' : '';
  return String(val).trim();
}

export const FreezerBoxView: React.FC<FreezerBoxViewProps> = ({
  db,
  sheetName,
  columns,
  rows,
  boxConfig,
  searchQuery,
  onSearchQueryChange,
  onUpdateBoxConfig,
  onAutoAddBoxColumns,
  onUpdateRowData,
  onBatchUpdateRows,
  onCreateRowAtWell,
  onJumpToSheetRow,
}) => {
  const { i18n } = useTranslation();
  const isEn = Boolean(i18n.language?.startsWith('en'));
  const { addToast } = useContext(ToastContext);

  const [showMappingBar, setShowMappingBar] = useState(false);
  const [activeBoxName, setActiveBoxName] = useState<string>('');
  const [addingBoxOpen, setAddingBoxOpen] = useState(false);
  const [newBoxInput, setNewBoxInput] = useState('');

  // Selected well coordinate: { row, col }
  const [selectedWell, setSelectedWell] = useState<{ row: number; col: number } | null>(null);
  const [selectedStackIdx, setSelectedStackIdx] = useState(0);

  // Drag & drop state
  const [dragSource, setDragSource] = useState<{
    rowUid: string;
    fromRow: number;
    fromCol: number;
  } | null>(null);
  const [dragOverCoord, setDragOverCoord] = useState<string | null>(null);

  // Legend category highlight filter
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string | null>(null);

  // Empty-well inspector state
  const [emptyInspectorMode, setEmptyInspectorMode] = useState<'unassigned' | 'create'>('unassigned');
  const [unassignedSearch, setUnassignedSearch] = useState('');
  const [newItemDraft, setNewItemDraft] = useState<Record<string, any>>({});
  const [showAllCreateFields, setShowAllCreateFields] = useState(false);
  const [exportingImage, setExportingImage] = useState(false);

  const isPlate = isPlatePreset(boxConfig.preset);
  const totalSlots = boxConfig.rows * boxConfig.cols;

  // Check if DB has dedicated Box & Well columns
  const { dedicatedBoxCol, wellPositionCol } = useMemo(
    () => inspectDedicatedBoxColumns(columns),
    [columns]
  );
  const needsAutoColumns = !dedicatedBoxCol || !wellPositionCol || !boxConfig.positionColumnKey;

  const boxCol = useMemo(
    () => columns.find(c => c.key === boxConfig.boxColumnKey),
    [columns, boxConfig.boxColumnKey]
  );
  const posCol = useMemo(
    () => columns.find(c => c.key === boxConfig.positionColumnKey),
    [columns, boxConfig.positionColumnKey]
  );
  const labelCol = useMemo(
    () =>
      columns.find(c => c.key === boxConfig.labelColumnKey) ||
      columns.find(c => !c.computed) ||
      columns[0],
    [columns, boxConfig.labelColumnKey]
  );
  const colorCol = useMemo(
    () => columns.find(c => c.key === boxConfig.colorByColumnKey),
    [columns, boxConfig.colorByColumnKey]
  );

  const getItemLabel = useCallback(
    (item: FreezerBoxRowItem): string => {
      if (labelCol) {
        const v = formatCellDisplayValue(item.data[labelCol.key], labelCol).trim();
        if (v) return v;
      }
      for (const c of columns) {
        if (c.computed || c.key === boxConfig.boxColumnKey || c.key === boxConfig.positionColumnKey) continue;
        const v = formatCellDisplayValue(item.data[c.key], c).trim();
        if (v) return v;
      }
      return isEn ? `Row #${item.rowIndex + 1}` : `行 #${item.rowIndex + 1}`;
    },
    [labelCol, columns, boxConfig.boxColumnKey, boxConfig.positionColumnKey, isEn]
  );

  // Determine available boxes/plates across data + config.boxNames
  const { boxTabs, hasNamedBoxesInRows, unlabeledPositionedRows } = useMemo(() => {
    const defaultFirstName = isPlate
      ? isEn
        ? 'Plate 1'
        : 'プレート 1'
      : isEn
      ? 'Box 1'
      : 'Box 1';

    const namesSet = new Set<string>();
    const orderedNames: string[] = [];

    (boxConfig.boxNames || []).forEach(n => {
      const trimmed = n.trim();
      if (trimmed && !namesSet.has(trimmed)) {
        namesSet.add(trimmed);
        orderedNames.push(trimmed);
      }
    });

    let foundNamedInRows = false;
    const unlabeledWithPos: FreezerBoxRowItem[] = [];

    rows.forEach(r => {
      const rawBox = boxCol ? String(r.data[boxCol.key] ?? '').trim() : '';
      const rawPos = posCol ? r.data[posCol.key] : undefined;
      const parsedPos = posCol
        ? parseWellCoordinate(rawPos, boxConfig.rows, boxConfig.cols)
        : null;

      if (rawBox) {
        foundNamedInRows = true;
        if (!namesSet.has(rawBox)) {
          namesSet.add(rawBox);
          orderedNames.push(rawBox);
        }
      } else if (parsedPos) {
        unlabeledWithPos.push(r);
      }
    });

    if (orderedNames.length === 0) {
      orderedNames.push(defaultFirstName);
    }

    // If named boxes exist AND some items have a valid well position with an empty box name, expose an Unlabeled tab
    if (boxCol && foundNamedInRows && unlabeledWithPos.length > 0) {
      orderedNames.push(UNLABELED_BOX_TOKEN);
    }

    return {
      boxTabs: orderedNames,
      hasNamedBoxesInRows: foundNamedInRows,
      unlabeledPositionedRows: unlabeledWithPos,
    };
  }, [
    boxConfig.boxNames,
    boxConfig.rows,
    boxConfig.cols,
    rows,
    boxCol,
    posCol,
    isPlate,
    isEn,
  ]);

  // Keep activeBoxName valid
  useEffect(() => {
    if (!activeBoxName || !boxTabs.includes(activeBoxName)) {
      setActiveBoxName(boxTabs[0] || 'Box 1');
      setSelectedWell(null);
    }
  }, [boxTabs, activeBoxName]);

  // Helper: does row belong to a given box tab?
  const doesRowBelongToBox = useCallback(
    (item: FreezerBoxRowItem, targetBox: string): boolean => {
      if (!posCol) return false;
      const parsed = parseWellCoordinate(
        item.data[posCol.key],
        boxConfig.rows,
        boxConfig.cols
      );
      if (!parsed) return false;

      if (!boxCol) {
        return targetBox === boxTabs[0];
      }

      const rawBox = String(item.data[boxCol.key] ?? '').trim();
      if (targetBox === UNLABELED_BOX_TOKEN) {
        return rawBox === '';
      }
      if (!rawBox && !hasNamedBoxesInRows && targetBox === boxTabs[0]) {
        // Seamless display for single-plate / newly added box column sheets
        return true;
      }
      return rawBox === targetBox;
    },
    [posCol, boxCol, boxConfig.rows, boxConfig.cols, boxTabs, hasNamedBoxesInRows]
  );

  // Search matching set across all rows
  const matchingRowUids = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<string>();
    rows.forEach(r => {
      const hit = columns.some(col =>
        formatCellDisplayValue(r.data[col.key], col).toLowerCase().includes(q)
      );
      if (hit) set.add(r.rowUid);
    });
    return set;
  }, [rows, columns, searchQuery]);

  // Occupancy & search hits per box tab
  const boxTabStats = useMemo(() => {
    const stats = new Map<string, { occupiedWells: number; searchHits: number }>();
    boxTabs.forEach(bName => {
      const wellSet = new Set<string>();
      let hits = 0;
      rows.forEach(r => {
        if (!posCol || !doesRowBelongToBox(r, bName)) return;
        const coord = parseWellCoordinate(r.data[posCol.key], boxConfig.rows, boxConfig.cols);
        if (!coord) return;
        wellSet.add(`${coord.row}_${coord.col}`);
        if (matchingRowUids?.has(r.rowUid)) {
          hits++;
        }
      });
      stats.set(bName, { occupiedWells: wellSet.size, searchHits: hits });
    });
    return stats;
  }, [boxTabs, rows, posCol, doesRowBelongToBox, boxConfig.rows, boxConfig.cols, matchingRowUids]);

  // Map wells in activeBoxName: key `${row}_${col}` -> FreezerBoxRowItem[]
  const wellMap = useMemo(() => {
    const map = new Map<string, FreezerBoxRowItem[]>();
    if (!posCol) return map;
    rows.forEach(r => {
      if (!doesRowBelongToBox(r, activeBoxName)) return;
      const coord = parseWellCoordinate(r.data[posCol.key], boxConfig.rows, boxConfig.cols);
      if (!coord) return;
      const key = `${coord.row}_${coord.col}`;
      const list = map.get(key) || [];
      list.push(r);
      map.set(key, list);
    });
    return map;
  }, [rows, posCol, doesRowBelongToBox, activeBoxName, boxConfig.rows, boxConfig.cols]);

  // Unassigned items (items with no valid well position in any box)
  const unassignedItems = useMemo(() => {
    if (!posCol) return rows;
    return rows.filter(r => {
      const coord = parseWellCoordinate(r.data[posCol.key], boxConfig.rows, boxConfig.cols);
      return coord === null;
    });
  }, [rows, posCol, boxConfig.rows, boxConfig.cols]);

  const filteredUnassignedItems = useMemo(() => {
    const q = unassignedSearch.trim().toLowerCase();
    if (!q) return unassignedItems;
    return unassignedItems.filter(r =>
      columns.some(c => formatCellDisplayValue(r.data[c.key], c).toLowerCase().includes(q))
    );
  }, [unassignedItems, unassignedSearch, columns]);

  // Color-By category -> palette mapping across database + counts in active box
  const { categoryColorMap, legendEntries } = useMemo(() => {
    const catMap = new Map<string, (typeof WELL_PALETTE)[number]>();
    const countsInActiveBox = new Map<string, number>();

    if (colorCol) {
      // Seed deterministic order from column options first if available
      const orderedCats: string[] = [];
      (colorCol.options || []).forEach(opt => {
        const s = opt.trim();
        if (s && !orderedCats.includes(s)) orderedCats.push(s);
      });
      rows.forEach(r => {
        const cat = extractColorCategory(r.data[colorCol.key]);
        if (cat && !orderedCats.includes(cat)) orderedCats.push(cat);
      });

      orderedCats.forEach((cat, idx) => {
        catMap.set(cat, WELL_PALETTE[idx % WELL_PALETTE.length]!);
      });

      wellMap.forEach(itemsAtWell => {
        const primary = itemsAtWell[0];
        if (!primary) return;
        const cat = extractColorCategory(primary.data[colorCol.key]);
        const key = cat || '__UNSPECIFIED__';
        countsInActiveBox.set(key, (countsInActiveBox.get(key) || 0) + 1);
      });
    }

    const entries: Array<{
      key: string;
      label: string;
      color: (typeof WELL_PALETTE)[number];
      count: number;
    }> = [];

    catMap.forEach((color, cat) => {
      const cnt = countsInActiveBox.get(cat) || 0;
      if (cnt > 0 || (colorCol?.options || []).includes(cat)) {
        entries.push({ key: cat, label: cat, color, count: cnt });
      }
    });

    const unspecCount = countsInActiveBox.get('__UNSPECIFIED__') || 0;
    if (colorCol && unspecCount > 0) {
      entries.push({
        key: '__UNSPECIFIED__',
        label: isEn ? 'Unspecified' : '未設定',
        color: {
          bg: 'rgba(100, 116, 139, 0.18)',
          border: '#64748B',
          text: '#475569',
          dot: '#94A3B8',
          printFill: '#F1F5F9',
          printStroke: '#64748B',
        },
        count: unspecCount,
      });
    }

    return { categoryColorMap: catMap, legendEntries: entries };
  }, [colorCol, rows, wellMap, isEn]);

  const getColorForItem = useCallback(
    (item: FreezerBoxRowItem) => {
      if (!colorCol) return DEFAULT_OCCUPIED_COLOR;
      const cat = extractColorCategory(item.data[colorCol.key]);
      if (!cat) {
        return {
          bg: 'rgba(100, 116, 139, 0.18)',
          border: '#64748B',
          text: '#475569',
          dot: '#94A3B8',
          printFill: '#F1F5F9',
          printStroke: '#64748B',
        };
      }
      return categoryColorMap.get(cat) || DEFAULT_OCCUPIED_COLOR;
    },
    [colorCol, categoryColorMap]
  );

  // ─── 1-Click Auto-Add Box & Well Columns ─────────────────────────────────
  const handleAutoAddColumns = () => {
    const existingKeys = new Set(columns.map(c => c.key));
    const toAdd: ColumnDef[] = [];
    const patch: Partial<BoxLayoutConfig> = {};

    if (!dedicatedBoxCol) {
      let boxKey = 'box_name';
      let suffix = 1;
      while (existingKeys.has(boxKey)) {
        boxKey = `box_name_${suffix++}`;
      }
      toAdd.push({
        key: boxKey,
        name: isEn ? 'Box / Plate' : 'ボックス/プレート名',
        type: 'text',
        width: 145,
      });
      existingKeys.add(boxKey);
      patch.boxColumnKey = boxKey;
    } else if (!boxConfig.boxColumnKey) {
      patch.boxColumnKey = dedicatedBoxCol.key;
    }

    if (!wellPositionCol) {
      let posKey = 'well_position';
      let suffix = 1;
      while (existingKeys.has(posKey)) {
        posKey = `well_position_${suffix++}`;
      }
      toAdd.push({
        key: posKey,
        name: isEn ? 'Well Position' : 'ウェル位置',
        type: 'text',
        width: 105,
      });
      existingKeys.add(posKey);
      patch.positionColumnKey = posKey;
    } else if (!boxConfig.positionColumnKey) {
      patch.positionColumnKey = wellPositionCol.key;
    }

    if (toAdd.length === 0 && Object.keys(patch).length > 0) {
      onUpdateBoxConfig({ ...boxConfig, ...patch }, true);
      addToast(
        'success',
        isEn ? 'Mapped Box & Well Position columns' : 'ボックス列とウェル位置列を自動割り当てしました'
      );
      return;
    }

    onAutoAddBoxColumns(toAdd, patch);
    addToast(
      'success',
      isEn
        ? `Added ${toAdd.map(c => `"${c.name}"`).join(' & ')} columns!`
        : `${toAdd.map(c => `「${c.name}」`).join('・')} 列を自動追加しました！`
    );
  };

  // Ensure position column exists before placing an item; returns { boxKey, posKey } or null
  const ensurePositionColumnsReady = (): { boxKey?: string; posKey: string } | null => {
    if (posCol) {
      return { boxKey: boxCol?.key, posKey: posCol.key };
    }
    handleAutoAddColumns();
    addToast(
      'info',
      isEn
        ? 'Created Box & Well columns automatically. Click once more to place the item.'
        : 'ボックス・ウェル位置列を自動作成しました。もう一度クリックして配置してください。'
    );
    return null;
  };

  // ─── Preset & Config Handlers ─────────────────────────────────────────────
  const handlePresetChange = (preset: BoxFormatPreset) => {
    if (preset === 'custom') {
      onUpdateBoxConfig({ ...boxConfig, preset: 'custom' }, true);
    } else {
      const spec = BOX_PRESET_SPECS[preset];
      onUpdateBoxConfig(
        {
          ...boxConfig,
          preset,
          rows: spec.rows,
          cols: spec.cols,
        },
        true
      );
    }
    setSelectedWell(null);
  };

  const handleAddNewBox = () => {
    const trimmed = newBoxInput.trim();
    if (!trimmed) return;
    if (boxTabs.includes(trimmed)) {
      setActiveBoxName(trimmed);
      setAddingBoxOpen(false);
      setNewBoxInput('');
      return;
    }
    const nextBoxNames = Array.from(
      new Set([...(boxConfig.boxNames || []), ...boxTabs.filter(b => b !== UNLABELED_BOX_TOKEN), trimmed])
    );

    if (!boxCol) {
      // Auto-add box_name column if missing so multi-box works immediately
      const existingKeys = new Set(columns.map(c => c.key));
      let boxKey = 'box_name';
      let i = 1;
      while (existingKeys.has(boxKey)) boxKey = `box_name_${i++}`;
      const colsToAdd: ColumnDef[] = [
        {
          key: boxKey,
          name: isEn ? 'Box / Plate' : 'ボックス/プレート名',
          type: 'text',
          width: 145,
        },
      ];
      const patch: Partial<BoxLayoutConfig> = {
        boxColumnKey: boxKey,
        boxNames: nextBoxNames,
      };
      if (!posCol) {
        let posKey = 'well_position';
        let j = 1;
        while (existingKeys.has(posKey)) posKey = `well_position_${j++}`;
        colsToAdd.push({
          key: posKey,
          name: isEn ? 'Well Position' : 'ウェル位置',
          type: 'text',
          width: 105,
        });
        patch.positionColumnKey = posKey;
      }
      onAutoAddBoxColumns(colsToAdd, patch);
    } else {
      onUpdateBoxConfig({ ...boxConfig, boxNames: nextBoxNames }, true);
    }

    setActiveBoxName(trimmed);
    setSelectedWell(null);
    setAddingBoxOpen(false);
    setNewBoxInput('');
    addToast('success', isEn ? `Added "${trimmed}"` : `「${trimmed}」を追加しました`);
  };

  const handleRemoveEmptyBoxTab = (targetName: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextNames = (boxConfig.boxNames || []).filter(n => n !== targetName);
    onUpdateBoxConfig({ ...boxConfig, boxNames: nextNames }, true);
    if (activeBoxName === targetName) {
      const fallback = boxTabs.find(b => b !== targetName) || 'Box 1';
      setActiveBoxName(fallback);
    }
  };

  // ─── Drag-and-Drop Relocation / Swap ──────────────────────────────────────
  const handleDropOnWell = (targetRow: number, targetCol: number) => {
    setDragOverCoord(null);
    if (!dragSource) return;
    if (dragSource.fromRow === targetRow && dragSource.fromCol === targetCol) {
      setDragSource(null);
      return;
    }
    if (!posCol) {
      setDragSource(null);
      return;
    }

    const draggedItem = rows.find(r => r.rowUid === dragSource.rowUid);
    if (!draggedItem) {
      setDragSource(null);
      return;
    }

    const targetLabel = formatWellCoordinate(
      targetRow,
      targetCol,
      boxConfig.cols,
      boxConfig.coordStyle
    );
    const sourceLabel = formatWellCoordinate(
      dragSource.fromRow,
      dragSource.fromCol,
      boxConfig.cols,
      boxConfig.coordStyle
    );

    const targetKey = `${targetRow}_${targetCol}`;
    const targetOccupants = wellMap.get(targetKey) || [];
    const targetBoxValue = activeBoxName === UNLABELED_BOX_TOKEN ? '' : activeBoxName;

    if (targetOccupants.length === 0) {
      // Move into empty well
      const nextData: Record<string, any> = {
        ...draggedItem.data,
        [posCol.key]: targetLabel,
      };
      if (boxCol) {
        nextData[boxCol.key] = targetBoxValue;
      }
      onUpdateRowData(draggedItem.rowUid, nextData, true);
      setSelectedWell({ row: targetRow, col: targetCol });
      setSelectedStackIdx(0);
      addToast(
        'info',
        isEn
          ? `Moved "${getItemLabel(draggedItem)}" to ${targetLabel}`
          : `「${getItemLabel(draggedItem)}」を ${targetLabel} へ移動しました`
      );
    } else {
      // Swap with occupant at target well
      const otherItem = targetOccupants[0]!;
      const nextDragged: Record<string, any> = {
        ...draggedItem.data,
        [posCol.key]: targetLabel,
      };
      const nextOther: Record<string, any> = {
        ...otherItem.data,
        [posCol.key]: sourceLabel,
      };
      if (boxCol) {
        nextDragged[boxCol.key] = targetBoxValue;
        nextOther[boxCol.key] = targetBoxValue;
      }
      onBatchUpdateRows(
        [
          { rowUid: draggedItem.rowUid, nextData: nextDragged },
          { rowUid: otherItem.rowUid, nextData: nextOther },
        ],
        true
      );
      setSelectedWell({ row: targetRow, col: targetCol });
      setSelectedStackIdx(0);
      addToast(
        'info',
        isEn
          ? `Swapped ${sourceLabel} ⇄ ${targetLabel}`
          : `${sourceLabel} ⇄ ${targetLabel} の位置を入れ替えました`
      );
    }

    setDragSource(null);
  };

  // ─── Assign Unassigned Item / Create New Item / Clear Well ────────────────
  const handleAssignItemToSelectedWell = (item: FreezerBoxRowItem) => {
    if (!selectedWell) return;
    const keys = ensurePositionColumnsReady();
    if (!keys) return;

    const coordLabel = formatWellCoordinate(
      selectedWell.row,
      selectedWell.col,
      boxConfig.cols,
      boxConfig.coordStyle
    );
    const nextData: Record<string, any> = {
      ...item.data,
      [keys.posKey]: coordLabel,
    };
    if (keys.boxKey && activeBoxName !== UNLABELED_BOX_TOKEN) {
      nextData[keys.boxKey] = activeBoxName;
    }
    onUpdateRowData(item.rowUid, nextData, true);
    setSelectedStackIdx(0);
    addToast(
      'success',
      isEn
        ? `Placed "${getItemLabel(item)}" at ${coordLabel}`
        : `「${getItemLabel(item)}」を ${coordLabel} に配置しました`
    );
  };

  const handleCreateNewItemAtWell = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWell) return;
    const keys = ensurePositionColumnsReady();
    if (!keys) return;

    const coordLabel = formatWellCoordinate(
      selectedWell.row,
      selectedWell.col,
      boxConfig.cols,
      boxConfig.coordStyle
    );

    const payload: Record<string, any> = { ...newItemDraft };
    // Ensure at least primary label has a value so row isn't treated as blank
    if (labelCol) {
      const cur = String(payload[labelCol.key] ?? '').trim();
      if (!cur) {
        payload[labelCol.key] = `${coordLabel}_Sample`;
      }
    }
    payload[keys.posKey] = coordLabel;
    if (keys.boxKey && activeBoxName !== UNLABELED_BOX_TOKEN) {
      payload[keys.boxKey] = activeBoxName;
    }

    onCreateRowAtWell(payload);
    setNewItemDraft({});
    setSelectedStackIdx(0);
    addToast(
      'success',
      isEn
        ? `Created new item at ${activeBoxName} / ${coordLabel}`
        : `${activeBoxName} / ${coordLabel} に新規アイテムを登録しました`
    );
  };

  const handleClearItemPosition = (item: FreezerBoxRowItem) => {
    if (!posCol) return;
    const nextData: Record<string, any> = {
      ...item.data,
      [posCol.key]: '',
    };
    if (boxCol && dedicatedBoxCol && boxCol.key === dedicatedBoxCol.key) {
      nextData[boxCol.key] = '';
    }
    onUpdateRowData(item.rowUid, nextData, true);
    addToast(
      'info',
      isEn
        ? `Removed "${getItemLabel(item)}" from box (kept in database)`
        : `「${getItemLabel(item)}」のウェル位置をクリアしました（シート内の行データは保持されます）`
    );
  };

  const selectFirstEmptyWell = () => {
    for (let r = 0; r < boxConfig.rows; r++) {
      for (let c = 0; c < boxConfig.cols; c++) {
        if (!wellMap.has(`${r}_${c}`)) {
          setSelectedWell({ row: r, col: c });
          setEmptyInspectorMode('unassigned');
          return;
        }
      }
    }
    addToast(
      'warning',
      isEn ? 'All wells in this box are occupied!' : 'このボックスに空きウェルがありません'
    );
  };

  // ─── Printable Lid Map SVG & PNG Generator ────────────────────────────────
  const buildLidMapSvgString = useCallback((): string => {
    const cols = boxConfig.cols;
    const numRows = boxConfig.rows;
    const cellSize = cols > 18 ? 38 : cols > 11 ? 54 : 66;
    const gap = cols > 18 ? 4 : 6;
    const leftGutter = 38;
    const topHeaderH = 92;
    const colHeaderH = 26;
    const padX = 28;
    const padBottom = 28;

    const gridW = cols * cellSize + (cols - 1) * gap;
    const gridH = numRows * cellSize + (numRows - 1) * gap;
    const legendRows = Math.max(1, Math.ceil(Math.max(legendEntries.length, 1) / 5));
    const legendH = legendEntries.length > 0 ? 28 + legendRows * 24 : 24;

    const svgW = Math.max(580, padX * 2 + leftGutter + gridW);
    const svgH = topHeaderH + colHeaderH + gridH + legendH + padBottom;

    const displayBoxTitle =
      activeBoxName === UNLABELED_BOX_TOKEN
        ? isEn
          ? 'Default Box'
          : '未指定ボックス'
        : activeBoxName;
    const occupiedCount = wellMap.size;
    const pct = totalSlots > 0 ? ((occupiedCount / totalSlots) * 100).toFixed(1) : '0.0';
    const dateStr = new Date().toISOString().slice(0, 10);
    const formatTitle =
      boxConfig.preset !== 'custom'
        ? isEn
          ? BOX_PRESET_SPECS[boxConfig.preset].labelEn
          : BOX_PRESET_SPECS[boxConfig.preset].labelJa
        : `${numRows}×${cols}`;

    const parts: string[] = [];
    parts.push(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" font-family="'Segoe UI', 'Hiragino Sans', 'Meiryo', sans-serif">`
    );
    // Clean printable white background with outer cut/tape border
    parts.push(
      `<rect x="1" y="1" width="${svgW - 2}" height="${svgH - 2}" rx="12" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.5"/>`
    );

    // Header Title Block
    parts.push(
      `<text x="${padX}" y="34" font-size="18" font-weight="700" fill="#0F172A">${escapeXml(
        `${sheetName || db.name} — ${displayBoxTitle}`
      )}</text>`
    );
    const subLine = [
      formatTitle,
      boxConfig.temperatureNote ? `${boxConfig.temperatureNote}` : '',
      isEn
        ? `Occupancy: ${occupiedCount} / ${totalSlots} (${pct}%)`
        : `使用率: ${occupiedCount} / ${totalSlots} (${pct}%)`,
      `${isEn ? 'Date' : '出力日'}: ${dateStr}`,
    ]
      .filter(Boolean)
      .join('   |   ');
    parts.push(
      `<text x="${padX}" y="56" font-size="11.5" fill="#475569">${escapeXml(subLine)}</text>`
    );
    parts.push(
      `<line x1="${padX}" y1="72" x2="${svgW - padX}" y2="72" stroke="#E2E8F0" stroke-width="1.5"/>`
    );

    const gridOriginX = padX + leftGutter;
    const gridOriginY = topHeaderH + colHeaderH;

    // Column Headers
    for (let c = 0; c < cols; c++) {
      const cx = gridOriginX + c * (cellSize + gap) + cellSize / 2;
      parts.push(
        `<text x="${cx}" y="${topHeaderH + 16}" text-anchor="middle" font-size="11" font-weight="700" fill="#334155">${
          c + 1
        }</text>`
      );
    }

    // Rows & Wells
    for (let r = 0; r < numRows; r++) {
      const ry = gridOriginY + r * (cellSize + gap);
      const rowHeader =
        boxConfig.coordStyle === 'alpha_num'
          ? indexToExcelCol(r)
          : `${r * cols + 1}–${(r + 1) * cols}`;
      parts.push(
        `<text x="${padX + leftGutter - 10}" y="${
          ry + cellSize / 2 + 4
        }" text-anchor="end" font-size="${
          boxConfig.coordStyle === 'alpha_num' ? '12' : '9.5'
        }" font-weight="700" fill="#334155">${escapeXml(rowHeader)}</text>`
      );

      for (let c = 0; c < cols; c++) {
        const cx = gridOriginX + c * (cellSize + gap);
        const coordLabel = formatWellCoordinate(r, c, cols, boxConfig.coordStyle);
        const occupants = wellMap.get(`${r}_${c}`) || [];
        const primary = occupants[0];

        if (!primary) {
          if (isPlate) {
            const rad = cellSize / 2 - 1;
            parts.push(
              `<circle cx="${cx + cellSize / 2}" cy="${
                ry + cellSize / 2
              }" r="${rad}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.2" stroke-dasharray="3,2"/>`
            );
          } else {
            parts.push(
              `<rect x="${cx}" y="${ry}" width="${cellSize}" height="${cellSize}" rx="7" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.2"/>`
            );
          }
          parts.push(
            `<text x="${cx + cellSize / 2}" y="${
              ry + cellSize / 2 + 3.5
            }" text-anchor="middle" font-size="${
              cellSize < 44 ? '8.5' : '10'
            }" fill="#94A3B8">${escapeXml(coordLabel)}</text>`
          );
        } else {
          const clr = getColorForItem(primary);
          if (isPlate) {
            const rad = cellSize / 2 - 1;
            parts.push(
              `<circle cx="${cx + cellSize / 2}" cy="${ry + cellSize / 2}" r="${rad}" fill="${
                clr.printFill
              }" stroke="${clr.printStroke}" stroke-width="2"/>`
            );
          } else {
            parts.push(
              `<rect x="${cx}" y="${ry}" width="${cellSize}" height="${cellSize}" rx="7" fill="${clr.printFill}" stroke="${clr.printStroke}" stroke-width="2"/>`
            );
          }

          const rawLabel = getItemLabel(primary);
          const maxChars = cellSize < 44 ? 5 : cellSize < 58 ? 8 : 10;
          const line1 = rawLabel.slice(0, maxChars);
          const line2 =
            rawLabel.length > maxChars
              ? rawLabel.slice(maxChars, maxChars * 2 - 1) +
                (rawLabel.length > maxChars * 2 - 1 ? '…' : '')
              : '';

          if (cellSize < 44) {
            parts.push(
              `<text x="${cx + cellSize / 2}" y="${
                ry + 13
              }" text-anchor="middle" font-size="7.5" font-weight="700" fill="#475569">${escapeXml(
                coordLabel
              )}</text>`
            );
            parts.push(
              `<text x="${cx + cellSize / 2}" y="${
                ry + 25
              }" text-anchor="middle" font-size="8" font-weight="700" fill="#0F172A">${escapeXml(
                line1
              )}</text>`
            );
          } else {
            parts.push(
              `<text x="${cx + (isPlate ? cellSize / 2 : 6)}" y="${
                ry + 14
              }" text-anchor="${
                isPlate ? 'middle' : 'start'
              }" font-size="9" font-weight="700" fill="#475569">${escapeXml(coordLabel)}${
                occupants.length > 1 ? ` (×${occupants.length})` : ''
              }</text>`
            );
            parts.push(
              `<text x="${cx + cellSize / 2}" y="${
                ry + (line2 ? 31 : 36)
              }" text-anchor="middle" font-size="10" font-weight="700" fill="#0F172A">${escapeXml(
                line1
              )}</text>`
            );
            if (line2) {
              parts.push(
                `<text x="${cx + cellSize / 2}" y="${
                  ry + 44
                }" text-anchor="middle" font-size="9.5" font-weight="600" fill="#1E293B">${escapeXml(
                  line2
                )}</text>`
              );
            }
          }
        }
      }
    }

    // Bottom Color Legend
    if (legendEntries.length > 0) {
      const legendTop = gridOriginY + gridH + 18;
      const colW = Math.floor((svgW - padX * 2) / Math.min(5, legendEntries.length));
      legendEntries.forEach((entry, idx) => {
        const rIdx = Math.floor(idx / 5);
        const cIdx = idx % 5;
        const lx = padX + cIdx * colW;
        const ly = legendTop + rIdx * 22;
        parts.push(
          `<rect x="${lx}" y="${ly}" width="12" height="12" rx="3" fill="${entry.color.printFill}" stroke="${entry.color.printStroke}" stroke-width="1.5"/>`
        );
        const txt = `${entry.label} (${entry.count})`;
        parts.push(
          `<text x="${lx + 18}" y="${ly + 10}" font-size="10.5" fill="#1E293B">${escapeXml(
            txt.length > 22 ? txt.slice(0, 21) + '…' : txt
          )}</text>`
        );
      });
    }

    parts.push('</svg>');
    return parts.join('\n');
  }, [
    boxConfig,
    activeBoxName,
    isEn,
    wellMap,
    totalSlots,
    sheetName,
    db.name,
    legendEntries,
    isPlate,
    getColorForItem,
    getItemLabel,
  ]);

  const handleExportLidMap = async (format: 'svg' | 'png') => {
    setExportingImage(true);
    try {
      const svgString = buildLidMapSvgString();
      const safeBase = `${sheetName || db.name}_${
        activeBoxName === UNLABELED_BOX_TOKEN ? 'Box' : activeBoxName
      }`
        .replace(/[\\/:*?"<>|\s]+/g, '_')
        .slice(0, 60);

      if (format === 'svg') {
        const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeBase}_map.svg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        addToast(
          'success',
          isEn
            ? `Saved printable SVG lid map (${safeBase}_map.svg)`
            : `印刷用ボックス配置図 (${safeBase}_map.svg) を保存しました`
        );
        return;
      }

      // Render high-DPI 2x PNG via Canvas
      const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      await new Promise<void>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          try {
            const scale = 2;
            const canvas = document.createElement('canvas');
            canvas.width = img.width * scale;
            canvas.height = img.height * scale;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('Canvas 2D context unavailable'));
              return;
            }
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.scale(scale, scale);
            ctx.drawImage(img, 0, 0);
            canvas.toBlob(
              pngBlob => {
                URL.revokeObjectURL(url);
                if (!pngBlob) {
                  reject(new Error('Failed to encode PNG'));
                  return;
                }
                const pngUrl = URL.createObjectURL(pngBlob);
                const a = document.createElement('a');
                a.href = pngUrl;
                a.download = `${safeBase}_map.png`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(pngUrl);
                resolve();
              },
              'image/png',
              1.0
            );
          } catch (e) {
            URL.revokeObjectURL(url);
            reject(e);
          }
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('SVG rasterization failed'));
        };
        img.src = url;
      });

      addToast(
        'success',
        isEn
          ? `Saved printable PNG lid map (${safeBase}_map.png)`
          : `印刷用ボックス配置図 (${safeBase}_map.png) を保存しました`
      );
    } catch (err: any) {
      console.error('Failed to export box map:', err);
      addToast(
        'error',
        err?.message ||
          (isEn ? 'Failed to export lid map image' : 'ボックス配置図の画像出力に失敗しました')
      );
    } finally {
      setExportingImage(false);
    }
  };

  // ─── Computed Selection & Stats ───────────────────────────────────────────
  const occupiedWellCount = wellMap.size;
  const emptyWellCount = Math.max(0, totalSlots - occupiedWellCount);
  const occupancyPct =
    totalSlots > 0 ? Math.min(100, Math.round((occupiedWellCount / totalSlots) * 1000) / 10) : 0;

  const selectedWellKey = selectedWell ? `${selectedWell.row}_${selectedWell.col}` : null;
  const selectedOccupants = selectedWellKey ? wellMap.get(selectedWellKey) || [] : [];
  const activeSelectedOccupant =
    selectedOccupants[Math.min(selectedStackIdx, Math.max(0, selectedOccupants.length - 1))] ||
    null;
  const selectedCoordLabel = selectedWell
    ? formatWellCoordinate(
        selectedWell.row,
        selectedWell.col,
        boxConfig.cols,
        boxConfig.coordStyle
      )
    : '';

  // Cell visual size based on column count
  const isDenseGrid = boxConfig.cols >= 16;
  const isMediumGrid = boxConfig.cols >= 11 && boxConfig.cols < 16;

  // Editable columns for inspector
  const editableColumns = useMemo(
    () =>
      columns.filter(
        c =>
          !c.computed &&
          c.key !== boxConfig.boxColumnKey &&
          c.key !== boxConfig.positionColumnKey
      ),
    [columns, boxConfig.boxColumnKey, boxConfig.positionColumnKey]
  );

  const computedColumns = useMemo(() => columns.filter(c => c.computed), [columns]);

  // Inline field renderer for right-hand inspector
  const renderInspectorFieldInput = (
    col: ColumnDef,
    val: any,
    onChangeVal: (nextVal: any) => void
  ) => {
    if (col.type === 'counter') {
      const numVal = Number(val) || 0;
      return (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeVal(numVal - 1)}
            className="w-7 h-7 rounded-lg flex items-center justify-center border transition-colors"
            style={{
              backgroundColor: 'var(--bg-surface-hover)',
              borderColor: 'var(--border-default)',
              color: 'var(--text-primary)',
            }}
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <input
            type="number"
            value={val === '' || val === undefined ? '' : numVal}
            onChange={e => onChangeVal(e.target.value === '' ? '' : Number(e.target.value))}
            className="w-20 text-center font-mono text-xs px-2 py-1 rounded-lg border outline-none"
            style={{
              backgroundColor: 'var(--bg-base)',
              borderColor: 'var(--border-default)',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="button"
            onClick={() => onChangeVal(numVal + 1)}
            className="w-7 h-7 rounded-lg flex items-center justify-center border transition-colors"
            style={{
              backgroundColor: 'var(--bg-surface-hover)',
              borderColor: 'var(--border-default)',
              color: 'var(--text-primary)',
            }}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }

    if (col.type === 'radio') {
      const opts = col.options && col.options.length > 0 ? col.options : ['○', '△', '×'];
      return (
        <div className="flex flex-wrap gap-1.5">
          {opts.map(opt => {
            const active = String(val ?? '') === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => onChangeVal(active ? '' : opt)}
                className="px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--color-primary)',
                        borderColor: 'var(--color-primary)',
                        color: '#FFFFFF',
                      }
                    : {
                        backgroundColor: 'var(--bg-base)',
                        borderColor: 'var(--border-default)',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                {opt}
              </button>
            );
          })}
        </div>
      );
    }

    if (col.type === 'select') {
      return (
        <select
          value={typeof val === 'string' ? val : ''}
          onChange={e => onChangeVal(e.target.value)}
          className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
          style={{
            backgroundColor: 'var(--bg-base)',
            borderColor: 'var(--border-default)',
            color: 'var(--text-primary)',
          }}
        >
          <option value="">{isEn ? '— Select —' : '— 選択 —'}</option>
          {(col.options || []).map(opt => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }

    if (col.type === 'checkbox') {
      return (
        <label className="inline-flex items-center gap-2 cursor-pointer text-xs">
          <input
            type="checkbox"
            checked={Boolean(val)}
            onChange={e => onChangeVal(e.target.checked)}
            className="w-4 h-4 accent-teal-600"
          />
          <span style={{ color: 'var(--text-secondary)' }}>
            {Boolean(val) ? (isEn ? 'Checked' : 'ON') : isEn ? 'Unchecked' : 'OFF'}
          </span>
        </label>
      );
    }

    if (col.type === 'textarea') {
      return (
        <textarea
          rows={2}
          value={String(val ?? '')}
          onChange={e => onChangeVal(e.target.value)}
          className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none resize-y"
          style={{
            backgroundColor: 'var(--bg-base)',
            borderColor: 'var(--border-default)',
            color: 'var(--text-primary)',
          }}
        />
      );
    }

    if (col.type === 'tags') {
      const display = Array.isArray(val) ? val.join(', ') : String(val ?? '');
      return (
        <input
          type="text"
          value={display}
          placeholder={isEn ? 'Comma-separated tags...' : 'カンマ区切りでタグ入力...'}
          onChange={e =>
            onChangeVal(
              e.target.value
                .split(/[,、]/)
                .map(s => s.trim())
                .filter(Boolean)
            )
          }
          className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
          style={{
            backgroundColor: 'var(--bg-base)',
            borderColor: 'var(--border-default)',
            color: 'var(--text-primary)',
          }}
        />
      );
    }

    return (
      <input
        type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'}
        value={String(val ?? '')}
        onChange={e => onChangeVal(e.target.value)}
        className={`w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none ${
          col.type === 'sequence' ? 'font-mono uppercase tracking-wider' : ''
        }`}
        style={{
          backgroundColor: 'var(--bg-base)',
          borderColor: 'var(--border-default)',
          color: 'var(--text-primary)',
        }}
      />
    );
  };

  return (
    <div
      className="flex flex-col"
      style={{
        backgroundColor: 'var(--bg-base)',
        color: 'var(--text-primary)',
      }}
    >
      {/* ─── TOP HEADER: PRESET SWITCHER, AUTO-ADD COLUMNS, SEARCH & LID MAP EXPORT ─── */}
      <div
        className="px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2.5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-default)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          {/* Format Preset Selector */}
          <div className="flex items-center gap-1.5">
            <span
              className="text-[11px] font-semibold"
              style={{ color: 'var(--text-secondary)' }}
            >
              {isEn ? 'Format:' : '規格:'}
            </span>
            <select
              value={boxConfig.preset}
              onChange={e => handlePresetChange(e.target.value as BoxFormatPreset)}
              className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold outline-none cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-base)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              {(Object.keys(BOX_PRESET_SPECS) as Array<Exclude<BoxFormatPreset, 'custom'>>).map(
                pKey => (
                  <option key={pKey} value={pKey}>
                    {isEn ? BOX_PRESET_SPECS[pKey].labelEn : BOX_PRESET_SPECS[pKey].labelJa}
                  </option>
                )
              )}
              <option value="custom">
                {isEn
                  ? 'Custom Size (Rows 1–26 × Cols 1–30)'
                  : 'カスタムサイズ (行 1〜26 × 列 1〜30)'}
              </option>
            </select>
          </div>

          {/* Custom Rows x Cols Inputs */}
          {boxConfig.preset === 'custom' && (
            <div
              className="flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs"
              style={{
                backgroundColor: 'var(--bg-base)',
                borderColor: 'var(--border-default)',
              }}
            >
              <span style={{ color: 'var(--text-secondary)' }}>{isEn ? 'Rows' : '行'}</span>
              <input
                type="number"
                min={1}
                max={26}
                value={boxConfig.rows}
                onChange={e =>
                  onUpdateBoxConfig(
                    {
                      ...boxConfig,
                      rows: clampBoxDim(e.target.value, 1, 26, boxConfig.rows),
                    },
                    true
                  )
                }
                className="w-12 px-1.5 py-0.5 rounded border text-center font-mono text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              />
              <span style={{ color: 'var(--text-tertiary)' }}>×</span>
              <span style={{ color: 'var(--text-secondary)' }}>{isEn ? 'Cols' : '列'}</span>
              <input
                type="number"
                min={1}
                max={30}
                value={boxConfig.cols}
                onChange={e =>
                  onUpdateBoxConfig(
                    {
                      ...boxConfig,
                      cols: clampBoxDim(e.target.value, 1, 30, boxConfig.cols),
                    },
                    true
                  )
                }
                className="w-12 px-1.5 py-0.5 rounded border text-center font-mono text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          )}

          {/* Coordinate Style Toggle (A1, A2 vs 1, 2, 3) */}
          <div
            className="flex items-center p-0.5 rounded-lg border text-[11px]"
            style={{
              backgroundColor: 'var(--bg-base)',
              borderColor: 'var(--border-default)',
            }}
            title={
              isEn
                ? 'Switch well coordinate notation (both formats are parsed automatically)'
                : 'ウェル番地の表記形式を切替（A1形式・通し番号どちらも自動認識します）'
            }
          >
            <button
              type="button"
              onClick={() =>
                onUpdateBoxConfig({ ...boxConfig, coordStyle: 'alpha_num' }, true)
              }
              className="px-2 py-1 rounded-md font-mono font-semibold transition-colors"
              style={
                boxConfig.coordStyle === 'alpha_num'
                  ? {
                      backgroundColor: 'var(--color-primary)',
                      color: '#FFFFFF',
                    }
                  : { color: 'var(--text-secondary)' }
              }
            >
              A1..{indexToExcelCol(boxConfig.rows - 1)}
              {boxConfig.cols}
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateBoxConfig({ ...boxConfig, coordStyle: 'numeric' }, true)
              }
              className="px-2 py-1 rounded-md font-mono font-semibold transition-colors"
              style={
                boxConfig.coordStyle === 'numeric'
                  ? {
                      backgroundColor: 'var(--color-primary)',
                      color: '#FFFFFF',
                    }
                  : { color: 'var(--text-secondary)' }
              }
            >
              1..{totalSlots}
            </button>
          </div>

          {/* 1-Click Auto-Add Box & Well Columns Button */}
          {needsAutoColumns && (
            <button
              type="button"
              onClick={handleAutoAddColumns}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors"
              style={{
                backgroundColor: 'var(--color-primary-dim)',
                borderColor: 'var(--color-primary-border)',
                color: 'var(--color-primary)',
              }}
              title={
                isEn
                  ? 'Add dedicated "Box / Plate" and "Well Position" columns to this database in 1 click'
                  : 'このデータベースに「ボックス/プレート名」と「ウェル位置」列をワンクリックで自動追加します'
              }
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {isEn
                  ? 'Auto-Add Box & Well Columns'
                  : 'ボックス・位置列を自動追加'}
              </span>
            </button>
          )}
        </div>

        {/* Right Controls: Search, Column Mapping Toggle, Printable Lid Map Export */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Live Search Filter */}
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-2"
              style={{ color: 'var(--text-tertiary)' }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={e => onSearchQueryChange(e.target.value)}
              placeholder={isEn ? 'Highlight tubes...' : 'チューブ検索・強調...'}
              className="pl-8 pr-7 py-1.5 rounded-lg border text-xs outline-none w-44"
              style={{
                backgroundColor: 'var(--bg-base)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-primary)',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                className="absolute right-2 top-2"
                style={{ color: 'var(--text-tertiary)' }}
                title={isEn ? 'Clear search' : '検索をクリア'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Column Mapping & Temp Note Toggle */}
          <button
            type="button"
            onClick={() => setShowMappingBar(v => !v)}
            className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors"
            style={
              showMappingBar
                ? {
                    backgroundColor: 'var(--color-primary-dim)',
                    borderColor: 'var(--color-primary-border)',
                    color: 'var(--color-primary)',
                  }
                : {
                    backgroundColor: 'var(--bg-base)',
                    borderColor: 'var(--border-default)',
                    color: 'var(--text-secondary)',
                  }
            }
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>{isEn ? 'Column Mapping' : '列割当・保管メモ'}</span>
          </button>

          {/* Printable Lid Map Export (PNG / SVG) */}
          <div
            className="flex items-center rounded-lg border overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-base)',
              borderColor: 'var(--border-default)',
            }}
            title={
              isEn
                ? 'Export printable freezer box lid map as PNG or SVG'
                : 'フリーズボックスのフタに貼れる印刷用配置図を PNG / SVG 画像として保存'
            }
          >
            <button
              type="button"
              disabled={exportingImage}
              onClick={() => handleExportLidMap('png')}
              className="px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1 hover:opacity-80 transition-opacity"
              style={{ color: 'var(--text-primary)' }}
            >
              <ImageIcon className="w-3.5 h-3.5" style={{ color: 'var(--color-primary)' }} />
              <span>{isEn ? 'Save Map PNG' : '配置図 PNG保存'}</span>
            </button>
            <div
              className="w-px h-4"
              style={{ backgroundColor: 'var(--border-default)' }}
            />
            <button
              type="button"
              disabled={exportingImage}
              onClick={() => handleExportLidMap('svg')}
              className="px-2 py-1.5 text-xs font-mono font-semibold hover:opacity-80 transition-opacity flex items-center gap-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>SVG</span>
            </button>
          </div>
        </div>
      </div>

      {/* ─── EXPANDABLE COLUMN MAPPING & FREEZER NOTE BAR ─── */}
      {showMappingBar && (
        <div
          className="px-3.5 py-2.5 border-b grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs"
          style={{
            backgroundColor: 'var(--bg-rail)',
            borderColor: 'var(--border-default)',
          }}
        >
          <div>
            <label
              className="block text-[10px] font-semibold mb-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              {isEn ? 'Box / Plate Name Column' : 'ボックス / プレート名 列'}
            </label>
            <select
              value={boxConfig.boxColumnKey || ''}
              onChange={e =>
                onUpdateBoxConfig(
                  { ...boxConfig, boxColumnKey: e.target.value || '' },
                  true
                )
              }
              className="w-full px-2 py-1.5 rounded-lg border text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">{isEn ? '(Single Box / None)' : '(単一ボックス / 指定なし)'}</option>
              {columns
                .filter(c => !c.computed)
                .map((c, idx) => (
                  <option key={c.key} value={c.key}>
                    {c.name.trim() || `${isEn ? 'Col' : '列'} ${indexToExcelCol(idx)}`}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label
              className="block text-[10px] font-semibold mb-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              {isEn ? 'Well Position Column (A1..I9)' : 'ウェル位置 列 (A1〜I9 等)'}
            </label>
            <select
              value={boxConfig.positionColumnKey || ''}
              onChange={e =>
                onUpdateBoxConfig(
                  { ...boxConfig, positionColumnKey: e.target.value || '' },
                  true
                )
              }
              className="w-full px-2 py-1.5 rounded-lg border text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">{isEn ? '— Select column —' : '— 列を選択 —'}</option>
              {columns
                .filter(c => !c.computed)
                .map((c, idx) => (
                  <option key={c.key} value={c.key}>
                    {c.name.trim() || `${isEn ? 'Col' : '列'} ${indexToExcelCol(idx)}`}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label
              className="block text-[10px] font-semibold mb-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              {isEn ? 'Well Display Label Column' : 'ウェル表示ラベル 列'}
            </label>
            <select
              value={boxConfig.labelColumnKey || ''}
              onChange={e =>
                onUpdateBoxConfig(
                  { ...boxConfig, labelColumnKey: e.target.value || '' },
                  true
                )
              }
              className="w-full px-2 py-1.5 rounded-lg border text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              {columns
                .filter(c => !c.computed)
                .map((c, idx) => (
                  <option key={c.key} value={c.key}>
                    {c.name.trim() || `${isEn ? 'Col' : '列'} ${indexToExcelCol(idx)}`}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label
              className="block text-[10px] font-semibold mb-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              {isEn ? 'Color-Code Wells By' : 'ウェルの色分け基準 列'}
            </label>
            <select
              value={boxConfig.colorByColumnKey || ''}
              onChange={e => {
                setActiveCategoryFilter(null);
                onUpdateBoxConfig(
                  { ...boxConfig, colorByColumnKey: e.target.value || '' },
                  true
                );
              }}
              className="w-full px-2 py-1.5 rounded-lg border text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">{isEn ? '(Uniform Color)' : '(色分けなし・単色)'}</option>
              {columns
                .filter(c => !c.computed)
                .map((c, idx) => (
                  <option key={c.key} value={c.key}>
                    {c.name.trim() || `${isEn ? 'Col' : '列'} ${indexToExcelCol(idx)}`}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label
              className="block text-[10px] font-semibold mb-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              {isEn ? 'Freezer / Rack Location Note' : '保管冷凍庫・ラックメモ (印刷用)'}
            </label>
            <div className="relative">
              <Thermometer
                className="w-3.5 h-3.5 absolute left-2 top-2"
                style={{ color: 'var(--text-tertiary)' }}
              />
              <input
                type="text"
                value={boxConfig.temperatureNote || ''}
                onChange={e =>
                  onUpdateBoxConfig({ ...boxConfig, temperatureNote: e.target.value }, false)
                }
                onBlur={() => onUpdateBoxConfig(boxConfig, true)}
                placeholder={isEn ? '-80°C Freezer Rack 2' : '-80°C ディープフリーザー 棚2'}
                className="w-full pl-7 pr-2 py-1.5 rounded-lg border text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ─── MULTI-BOX / MULTI-PLATE TABS BAR ─── */}
      <div
        className="px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--bg-rail)',
          borderColor: 'var(--border-default)',
        }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {boxTabs.map(bName => {
            const isActive = bName === activeBoxName;
            const st = boxTabStats.get(bName) || { occupiedWells: 0, searchHits: 0 };
            const label =
              bName === UNLABELED_BOX_TOKEN
                ? isEn
                  ? '(Unlabeled Box)'
                  : '(ボックス未指定)'
                : bName;
            const canDeleteEmpty =
              bName !== UNLABELED_BOX_TOKEN &&
              boxTabs.length > 1 &&
              st.occupiedWells === 0 &&
              (boxConfig.boxNames || []).includes(bName);

            return (
              <button
                key={bName}
                type="button"
                onClick={() => {
                  setActiveBoxName(bName);
                  setSelectedWell(null);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 border transition-colors"
                style={
                  isActive
                    ? {
                        backgroundColor: 'var(--color-primary)',
                        borderColor: 'var(--color-primary)',
                        color: '#FFFFFF',
                      }
                    : {
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-default)',
                        color: 'var(--text-primary)',
                      }
                }
              >
                <span>{label}</span>
                <span
                  className="px-1.5 py-0.2 rounded-full text-[10px] font-mono"
                  style={
                    isActive
                      ? {
                          backgroundColor: 'rgba(255,255,255,0.22)',
                          color: '#FFFFFF',
                        }
                      : {
                          backgroundColor: 'var(--bg-surface-hover)',
                          color: 'var(--text-secondary)',
                        }
                  }
                >
                  {st.occupiedWells} / {totalSlots}
                </span>
                {matchingRowUids && st.searchHits > 0 && (
                  <span
                    className="px-1.5 py-0.2 rounded-full text-[10px] font-bold"
                    style={{
                      backgroundColor: '#F59E0B',
                      color: '#0F172A',
                    }}
                    title={
                      isEn
                        ? `${st.searchHits} search match(es) in this box`
                        : `このボックスに検索一致が ${st.searchHits} 件あります`
                    }
                  >
                    {st.searchHits}
                  </span>
                )}
                {canDeleteEmpty && (
                  <span
                    role="button"
                    onClick={e => handleRemoveEmptyBoxTab(bName, e)}
                    className="opacity-70 hover:opacity-100 ml-0.5"
                    title={isEn ? 'Remove empty box tab' : '空のボックスタブを削除'}
                  >
                    <X className="w-3 h-3" />
                  </span>
                )}
              </button>
            );
          })}

          {/* + New Box Inline Pill */}
          {addingBoxOpen ? (
            <div
              className="flex items-center gap-1 px-2 py-1 rounded-lg border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--color-primary)',
              }}
            >
              <input
                type="text"
                autoFocus
                value={newBoxInput}
                onChange={e => setNewBoxInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddNewBox();
                  } else if (e.key === 'Escape') {
                    setAddingBoxOpen(false);
                    setNewBoxInput('');
                  }
                }}
                placeholder={
                  isPlate
                    ? isEn
                      ? `Plate ${boxTabs.length + 1}`
                      : `プレート ${boxTabs.length + 1}`
                    : isEn
                    ? `-80°C Box ${boxTabs.length + 1}`
                    : `-80°C Box ${boxTabs.length + 1}`
                }
                className="text-xs bg-transparent outline-none w-32"
                style={{ color: 'var(--text-primary)' }}
              />
              <button
                type="button"
                onClick={handleAddNewBox}
                className="p-1 rounded hover:opacity-80"
                style={{ color: 'var(--color-primary)' }}
                title={isEn ? 'Add' : '追加'}
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingBoxOpen(false);
                  setNewBoxInput('');
                }}
                className="p-1 rounded hover:opacity-80"
                style={{ color: 'var(--text-tertiary)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                const suggested = isPlate
                  ? isEn
                    ? `Plate ${boxTabs.length + 1}`
                    : `Plate ${boxTabs.length + 1}`
                  : `Box ${boxTabs.length + 1}`;
                setNewBoxInput(suggested);
                setAddingBoxOpen(true);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-dashed text-xs font-semibold flex items-center gap-1 transition-colors"
              style={{
                borderColor: 'var(--border-hover)',
                color: 'var(--text-secondary)',
                backgroundColor: 'transparent',
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {isPlate
                  ? isEn
                    ? '+ New Plate'
                    : '+ 新規プレート'
                  : isEn
                  ? '+ New Box'
                  : '+ 新規ボックス'}
              </span>
            </button>
          )}
        </div>

        {/* Occupancy Progress Bar */}
        <div className="flex items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
              {occupiedWellCount} / {totalSlots} ({occupancyPct}%)
            </span>
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {isEn ? `${emptyWellCount} Empty` : `空き ${emptyWellCount}`}
            </span>
          </div>
          <div
            className="w-28 h-2 rounded-full overflow-hidden border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-default)',
            }}
          >
            <div
              className="h-full transition-all"
              style={{
                width: `${occupancyPct}%`,
                backgroundColor:
                  occupancyPct >= 95
                    ? 'var(--color-warning)'
                    : 'var(--color-primary)',
              }}
            />
          </div>
        </div>
      </div>

      {/* ─── MAIN WORKSPACE: INTERACTIVE BOX/PLATE GRID (LEFT) + INSPECTOR (RIGHT) ─── */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 p-3.5">
        {/* LEFT: VISUAL WELL / TUBE GRID */}
        <div className="xl:col-span-8 flex flex-col gap-3 min-w-0">
          {/* Live Color-By Legend */}
          {legendEntries.length > 0 && (
            <div
              className="px-3 py-2 rounded-xl border flex flex-wrap items-center gap-1.5 text-xs"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-default)',
              }}
            >
              <span
                className="text-[11px] font-semibold mr-1"
                style={{ color: 'var(--text-secondary)' }}
              >
                {colorCol?.name || (isEn ? 'Legend' : '色分け凡例')}:
              </span>
              {legendEntries.map(entry => {
                const isFiltered = activeCategoryFilter === entry.key;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() =>
                      setActiveCategoryFilter(prev => (prev === entry.key ? null : entry.key))
                    }
                    className="px-2 py-0.5 rounded-full border text-[11px] font-medium flex items-center gap-1.5 transition-all"
                    style={{
                      backgroundColor: isFiltered ? entry.color.bg : 'var(--bg-base)',
                      borderColor: isFiltered ? entry.color.border : 'var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                    title={
                      isEn
                        ? 'Click to filter/highlight this category'
                        : 'クリックでこのカテゴリのみ強調表示'
                    }
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                      style={{ backgroundColor: entry.color.border }}
                    />
                    <span className="truncate max-w-[140px]">{entry.label}</span>
                    <span
                      className="font-mono text-[10px]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      ({entry.count})
                    </span>
                  </button>
                );
              })}
              {activeCategoryFilter && (
                <button
                  type="button"
                  onClick={() => setActiveCategoryFilter(null)}
                  className="px-2 py-0.5 text-[11px] underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {isEn ? 'Reset' : '解除'}
                </button>
              )}
            </div>
          )}

          {/* Physical Freezer Box / Microtiter Plate Frame */}
          <div
            className={`p-3.5 border overflow-x-auto custom-scrollbar ${
              isPlate ? 'rounded-3xl' : 'rounded-2xl'
            }`}
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-default)',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            {/* Box / Plate Top Label Bar */}
            <div className="flex items-center justify-between mb-2.5 px-1 text-xs">
              <div className="flex items-center gap-2">
                <Grid3X3 className="w-4 h-4" style={{ color: 'var(--color-primary)' }} />
                <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
                  {activeBoxName === UNLABELED_BOX_TOKEN
                    ? isEn
                      ? 'Unlabeled Box'
                      : 'ボックス未指定'
                    : activeBoxName}
                </span>
                {boxConfig.temperatureNote && (
                  <span
                    className="px-2 py-0.5 rounded-md border text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-base)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {boxConfig.temperatureNote}
                  </span>
                )}
              </div>
              <span
                className="text-[11px] flex items-center gap-1"
                style={{ color: 'var(--text-tertiary)' }}
              >
                <Move className="w-3 h-3" />
                {isEn
                  ? 'Drag tubes to move or swap • Click any well to inspect/assign'
                  : 'ドラッグ＆ドロップで移動・入替 • ウェルをクリックで編集・配置'}
              </span>
            </div>

            {/* Coordinate Matrix */}
            <div className="inline-block min-w-full">
              {/* Column Numbers Header */}
              <div
                className="grid items-center mb-1"
                style={{
                  gridTemplateColumns: `34px repeat(${boxConfig.cols}, minmax(${
                    isDenseGrid ? '28px' : isMediumGrid ? '44px' : '54px'
                  }, 1fr))`,
                  gap: isDenseGrid ? '3px' : '5px',
                }}
              >
                <div className="text-[10px] font-mono text-center" style={{ color: 'var(--text-tertiary)' }}>
                  {isPlate ? '◯' : '□'}
                </div>
                {Array.from({ length: boxConfig.cols }, (_, cIdx) => (
                  <div
                    key={`ch-${cIdx}`}
                    className="text-center font-mono font-bold text-[11px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {cIdx + 1}
                  </div>
                ))}
              </div>

              {/* Rows */}
              <div className="flex flex-col" style={{ gap: isDenseGrid ? '3px' : '5px' }}>
                {Array.from({ length: boxConfig.rows }, (_, rIdx) => {
                  const rowHeader =
                    boxConfig.coordStyle === 'alpha_num'
                      ? indexToExcelCol(rIdx)
                      : `${rIdx * boxConfig.cols + 1}`;
                  return (
                    <div
                      key={`row-${rIdx}`}
                      className="grid items-center"
                      style={{
                        gridTemplateColumns: `34px repeat(${boxConfig.cols}, minmax(${
                          isDenseGrid ? '28px' : isMediumGrid ? '44px' : '54px'
                        }, 1fr))`,
                        gap: isDenseGrid ? '3px' : '5px',
                      }}
                    >
                      {/* Row Letter / Index */}
                      <div
                        className="text-center font-mono font-bold text-[11px] select-none"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {rowHeader}
                      </div>

                      {/* Wells in Row */}
                      {Array.from({ length: boxConfig.cols }, (_, cIdx) => {
                        const cellKey = `${rIdx}_${cIdx}`;
                        const coordLabel = formatWellCoordinate(
                          rIdx,
                          cIdx,
                          boxConfig.cols,
                          boxConfig.coordStyle
                        );
                        const occupants = wellMap.get(cellKey) || [];
                        const primary = occupants[0];
                        const isSelected =
                          selectedWell?.row === rIdx && selectedWell?.col === cIdx;
                        const isDragOver = dragOverCoord === cellKey;

                        const itemColor = primary ? getColorForItem(primary) : null;
                        const itemLabel = primary ? getItemLabel(primary) : '';
                        const itemCat =
                          primary && colorCol
                            ? extractColorCategory(primary.data[colorCol.key]) || '__UNSPECIFIED__'
                            : null;

                        // Search & legend dimming / ring highlight
                        const hasSearch = matchingRowUids !== null;
                        const matchesSearch =
                          hasSearch && occupants.some(o => matchingRowUids.has(o.rowUid));
                        const matchesLegend =
                          !activeCategoryFilter || itemCat === activeCategoryFilter;

                        const isDimmed =
                          Boolean(primary) &&
                          ((hasSearch && !matchesSearch) ||
                            (Boolean(activeCategoryFilter) && !matchesLegend));
                        const isSearchHighlighted = Boolean(primary) && matchesSearch;

                        const tooltipLines = primary
                          ? [
                              `[${coordLabel}] ${itemLabel}`,
                              colorCol && itemCat && itemCat !== '__UNSPECIFIED__'
                                ? `${colorCol.name}: ${itemCat}`
                                : '',
                              occupants.length > 1
                                ? isEn
                                  ? `⚠ ${occupants.length} items assigned to this well`
                                  : `⚠ このウェルに ${occupants.length} 件重複しています`
                                : '',
                            ]
                              .filter(Boolean)
                              .join('\n')
                          : isEn
                          ? `${coordLabel} — Empty (Click to place or create item)`
                          : `${coordLabel} — 空きウェル（クリックして配置・新規登録）`;

                        return (
                          <button
                            key={cellKey}
                            type="button"
                            draggable={Boolean(primary)}
                            onDragStart={e => {
                              if (!primary) return;
                              setDragSource({
                                rowUid: primary.rowUid,
                                fromRow: rIdx,
                                fromCol: cIdx,
                              });
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', primary.rowUid);
                            }}
                            onDragEnd={() => {
                              setDragSource(null);
                              setDragOverCoord(null);
                            }}
                            onDragOver={e => {
                              if (!dragSource) return;
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (dragOverCoord !== cellKey) setDragOverCoord(cellKey);
                            }}
                            onDragLeave={() => {
                              if (dragOverCoord === cellKey) setDragOverCoord(null);
                            }}
                            onDrop={e => {
                              e.preventDefault();
                              handleDropOnWell(rIdx, cIdx);
                            }}
                            onClick={() => {
                              setSelectedWell({ row: rIdx, col: cIdx });
                              setSelectedStackIdx(0);
                            }}
                            title={tooltipLines}
                            className={`relative flex flex-col items-center justify-center transition-all select-none ${
                              isPlate ? 'rounded-full aspect-square' : 'rounded-lg'
                            } ${
                              isDenseGrid
                                ? 'h-7 p-0.5'
                                : isMediumGrid
                                ? isPlate
                                  ? 'min-h-[44px] p-1'
                                  : 'h-12 p-1'
                                : isPlate
                                ? 'min-h-[54px] p-1.5'
                                : 'h-14 p-1.5'
                            } ${primary ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
                            style={{
                              backgroundColor: primary
                                ? itemColor!.bg
                                : isDragOver
                                ? 'var(--color-primary-dim)'
                                : 'var(--bg-base)',
                              borderWidth: isSelected || isDragOver || isSearchHighlighted ? '2px' : '1.5px',
                              borderStyle: primary ? 'solid' : 'dashed',
                              borderColor: isSelected
                                ? 'var(--color-primary)'
                                : isSearchHighlighted
                                ? '#F59E0B'
                                : isDragOver
                                ? 'var(--color-primary)'
                                : primary
                                ? itemColor!.border
                                : 'var(--border-default)',
                              opacity: isDimmed ? 0.25 : 1,
                              boxShadow: isSelected
                                ? '0 0 0 2px var(--color-primary-glow)'
                                : isSearchHighlighted
                                ? '0 0 0 2px rgba(245, 158, 11, 0.35)'
                                : 'none',
                            }}
                          >
                            {/* Coordinate label */}
                            <span
                              className={`font-mono leading-none ${
                                isDenseGrid
                                  ? 'text-[8px]'
                                  : 'text-[9px] font-semibold'
                              }`}
                              style={{
                                color: primary
                                  ? 'var(--text-secondary)'
                                  : 'var(--text-tertiary)',
                              }}
                            >
                              {coordLabel}
                            </span>

                            {/* Sample short label (shown on non-384 grids) */}
                            {primary && !isDenseGrid && (
                              <span
                                className="mt-0.5 w-full text-center font-bold text-[10px] leading-tight truncate px-0.5"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {itemLabel}
                              </span>
                            )}

                            {/* Duplicate collision indicator badge */}
                            {occupants.length > 1 && (
                              <span
                                className="absolute -top-1 -right-1 px-1 rounded-full text-[9px] font-bold"
                                style={{
                                  backgroundColor: '#EF4444',
                                  color: '#FFFFFF',
                                }}
                              >
                                ×{occupants.length}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT: WELL INSPECTOR & QUICK-ASSIGN PANEL */}
        <div className="xl:col-span-4 flex flex-col">
          <div
            className="rounded-2xl border p-4 flex flex-col gap-3 h-full"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-default)',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            {!selectedWell ? (
              /* ─── OVERVIEW STATE (No Well Clicked Yet) ─── */
              <div className="flex flex-col justify-between h-full gap-4">
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <div
                      className="p-2 rounded-xl border"
                      style={{
                        backgroundColor: 'var(--color-primary-dim)',
                        borderColor: 'var(--color-primary-border)',
                        color: 'var(--color-primary)',
                      }}
                    >
                      <PackageOpen className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-sm" style={{ color: 'var(--text-primary)' }}>
                        {isEn ? 'Well Inspector & Quick Placement' : 'ウェル詳細・クイック配置'}
                      </h4>
                      <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {isEn
                          ? 'Click any tube or empty slot on the grid'
                          : '左のマップのチューブまたは空きマスをクリックしてください'}
                      </p>
                    </div>
                  </div>

                  {/* Quick Summary Cards */}
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div
                      className="p-2.5 rounded-xl border"
                      style={{
                        backgroundColor: 'var(--bg-base)',
                        borderColor: 'var(--border-default)',
                      }}
                    >
                      <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                        {isEn ? 'Occupied in Box' : 'このボックスの配置数'}
                      </div>
                      <div className="text-base font-bold font-mono mt-0.5">
                        {occupiedWellCount}{' '}
                        <span className="text-xs font-normal" style={{ color: 'var(--text-tertiary)' }}>
                          / {totalSlots}
                        </span>
                      </div>
                    </div>

                    <div
                      className="p-2.5 rounded-xl border"
                      style={{
                        backgroundColor: 'var(--bg-base)',
                        borderColor: 'var(--border-default)',
                      }}
                    >
                      <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                        {isEn ? 'Unassigned in DB' : '未配置アイテム数'}
                      </div>
                      <div className="text-base font-bold font-mono mt-0.5">
                        {unassignedItems.length}
                      </div>
                    </div>
                  </div>

                  {unassignedItems.length > 0 && emptyWellCount > 0 && (
                    <button
                      type="button"
                      onClick={selectFirstEmptyWell}
                      className="w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-colors"
                      style={{
                        backgroundColor: 'var(--color-primary-dim)',
                        borderColor: 'var(--color-primary-border)',
                        color: 'var(--color-primary)',
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        {isEn
                          ? `Select First Empty Well (${unassignedItems.length} unassigned ready)`
                          : `最初の空きウェルを選択して未配置アイテム (${unassignedItems.length}件) を配置`}
                      </span>
                    </button>
                  )}

                  {unlabeledPositionedRows.length > 0 &&
                    hasNamedBoxesInRows &&
                    activeBoxName !== UNLABELED_BOX_TOKEN && (
                      <div
                        className="p-2.5 rounded-xl border text-xs flex items-start gap-2"
                        style={{
                          backgroundColor: 'var(--color-warning-dim)',
                          borderColor: 'var(--color-warning)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: 'var(--color-warning)' }} />
                        <div>
                          {isEn
                            ? `${unlabeledPositionedRows.length} item(s) have a well coordinate without a box name. View them in the "(Unlabeled Box)" tab.`
                            : `ウェル位置のみ入力されボックス名が未入力のアイテムが ${unlabeledPositionedRows.length} 件あります。「(ボックス未指定)」タブで確認できます。`}
                        </div>
                      </div>
                    )}
                </div>

                <div
                  className="text-[11px] space-y-1 pt-3 border-t"
                  style={{
                    borderColor: 'var(--border-default)',
                    color: 'var(--text-tertiary)',
                  }}
                >
                  <div>
                    •{' '}
                    {isEn
                      ? 'Drag an occupied well onto an empty well to relocate.'
                      : '配置済みチューブを空きウェルへドラッグすると移動します。'}
                  </div>
                  <div>
                    •{' '}
                    {isEn
                      ? 'Drag onto another occupied well to swap their coordinates.'
                      : '別のチューブの上にドロップすると2本の位置を入れ替えます。'}
                  </div>
                  <div>
                    •{' '}
                    {isEn
                      ? 'Export PNG/SVG to print a physical -80°C freezer box lid map.'
                      : '右上の「配置図 PNG保存 / SVG」で -80°C ボックスのフタ貼付用シートを印刷できます。'}
                  </div>
                </div>
              </div>
            ) : activeSelectedOccupant ? (
              /* ─── OCCUPIED WELL INSPECTOR (Inline Edit, Remove from Box, Jump to Sheet) ─── */
              <div className="flex flex-col gap-3 h-full">
                <div
                  className="flex items-start justify-between gap-2 pb-2.5 border-b"
                  style={{ borderColor: 'var(--border-default)' }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className="px-2 py-0.5 rounded-md font-mono font-bold text-xs"
                        style={{
                          backgroundColor: 'var(--color-primary)',
                          color: '#FFFFFF',
                        }}
                      >
                        {selectedCoordLabel}
                      </span>
                      <span
                        className="text-xs font-semibold truncate"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {activeBoxName === UNLABELED_BOX_TOKEN
                          ? isEn
                            ? 'Unlabeled Box'
                            : 'ボックス未指定'
                          : activeBoxName}
                      </span>
                    </div>
                    <h4
                      className="font-bold text-sm mt-1 truncate"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {getItemLabel(activeSelectedOccupant)}
                    </h4>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedWell(null)}
                    className="p-1 rounded-lg hover:opacity-80"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Collision Switcher if >1 item shares this coordinate */}
                {selectedOccupants.length > 1 && (
                  <div
                    className="p-2 rounded-xl border text-xs space-y-1.5"
                    style={{
                      backgroundColor: 'var(--color-warning-dim)',
                      borderColor: 'var(--color-warning)',
                    }}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" style={{ color: 'var(--color-warning)' }} />
                      <span>
                        {isEn
                          ? `${selectedOccupants.length} items share well ${selectedCoordLabel}:`
                          : `ウェル ${selectedCoordLabel} に ${selectedOccupants.length} 件重複しています:`}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {selectedOccupants.map((occ, idx) => (
                        <button
                          key={occ.rowUid}
                          type="button"
                          onClick={() => setSelectedStackIdx(idx)}
                          className="px-2 py-0.5 rounded text-[11px] font-semibold border"
                          style={
                            idx === selectedStackIdx
                              ? {
                                  backgroundColor: 'var(--color-primary)',
                                  borderColor: 'var(--color-primary)',
                                  color: '#FFFFFF',
                                }
                              : {
                                  backgroundColor: 'var(--bg-surface)',
                                  borderColor: 'var(--border-default)',
                                  color: 'var(--text-primary)',
                                }
                          }
                        >
                          #{idx + 1} {getItemLabel(occ)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Action Buttons: Highlight in Sheet & Remove from Box */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onJumpToSheetRow(activeSelectedOccupant.rowUid)}
                    className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-base)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" style={{ color: 'var(--color-primary)' }} />
                    <span>{isEn ? 'Highlight in Sheet' : '表の行へ移動'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleClearItemPosition(activeSelectedOccupant)}
                    className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                    style={{
                      backgroundColor: 'var(--color-danger-dim)',
                      borderColor: 'var(--color-danger)',
                      color: 'var(--color-danger)',
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Remove from Box' : '位置をクリア'}</span>
                  </button>
                </div>

                {/* Computed DNA badges (Length / Tm / GC) if present */}
                {computedColumns.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {computedColumns.map(cc => {
                      const v = formatCellDisplayValue(
                        activeSelectedOccupant.data[cc.key],
                        cc
                      );
                      if (!v) return null;
                      return (
                        <span
                          key={cc.key}
                          className="px-2 py-0.5 rounded-md border text-[11px] font-mono"
                          style={{
                            backgroundColor: 'var(--bg-base)',
                            borderColor: 'var(--border-default)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {cc.name}: <strong>{v}</strong>
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Inline Editable Fields */}
                <div className="space-y-2.5 overflow-y-auto custom-scrollbar pr-1 max-h-[420px]">
                  {editableColumns.map((col, idx) => (
                    <div key={col.key}>
                      <label
                        className="block text-[11px] font-semibold mb-1"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {col.name.trim() || `${isEn ? 'Column' : '項目'} ${indexToExcelCol(idx)}`}
                      </label>
                      {renderInspectorFieldInput(
                        col,
                        activeSelectedOccupant.data[col.key],
                        nextVal => {
                          onUpdateRowData(
                            activeSelectedOccupant.rowUid,
                            {
                              ...activeSelectedOccupant.data,
                              [col.key]: nextVal,
                            },
                            false
                          );
                        }
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              /* ─── EMPTY WELL QUICK-ASSIGN & CREATE NEW ITEM PANEL ─── */
              <div className="flex flex-col gap-3 h-full">
                <div
                  className="flex items-center justify-between pb-2.5 border-b"
                  style={{ borderColor: 'var(--border-default)' }}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="px-2 py-0.5 rounded-md font-mono font-bold text-xs border"
                      style={{
                        backgroundColor: 'var(--color-primary-dim)',
                        borderColor: 'var(--color-primary-border)',
                        color: 'var(--color-primary)',
                      }}
                    >
                      {selectedCoordLabel}
                    </span>
                    <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                      {isEn ? 'Empty Well' : '空きウェル'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedWell(null)}
                    className="p-1 rounded-lg hover:opacity-80"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Mode Switcher: Place Unassigned vs Create New Item */}
                <div
                  className="grid grid-cols-2 p-0.5 rounded-xl border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-base)',
                    borderColor: 'var(--border-default)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setEmptyInspectorMode('unassigned')}
                    className="py-1.5 px-2 rounded-lg font-semibold transition-colors"
                    style={
                      emptyInspectorMode === 'unassigned'
                        ? {
                            backgroundColor: 'var(--color-primary)',
                            color: '#FFFFFF',
                          }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {isEn
                      ? `Unassigned (${unassignedItems.length})`
                      : `未配置から選択 (${unassignedItems.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEmptyInspectorMode('create')}
                    className="py-1.5 px-2 rounded-lg font-semibold transition-colors"
                    style={
                      emptyInspectorMode === 'create'
                        ? {
                            backgroundColor: 'var(--color-primary)',
                            color: '#FFFFFF',
                          }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {isEn ? '+ Create New Here' : '+ 新規アイテム登録'}
                  </button>
                </div>

                {emptyInspectorMode === 'unassigned' ? (
                  <div className="flex flex-col gap-2 flex-1 min-h-0">
                    <div className="relative">
                      <Search
                        className="w-3.5 h-3.5 absolute left-2.5 top-2"
                        style={{ color: 'var(--text-tertiary)' }}
                      />
                      <input
                        type="text"
                        value={unassignedSearch}
                        onChange={e => setUnassignedSearch(e.target.value)}
                        placeholder={
                          isEn ? 'Filter unassigned items...' : '未配置アイテムを検索...'
                        }
                        className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border text-xs outline-none"
                        style={{
                          backgroundColor: 'var(--bg-base)',
                          borderColor: 'var(--border-default)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>

                    {filteredUnassignedItems.length === 0 ? (
                      <div
                        className="py-8 px-3 text-center text-xs rounded-xl border border-dashed space-y-2"
                        style={{
                          borderColor: 'var(--border-default)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <p>
                          {unassignedItems.length === 0
                            ? isEn
                              ? 'All items in this database are already placed in a box!'
                              : 'シート内のすべてのアイテムが配置済みです。'
                            : isEn
                            ? 'No unassigned items match your filter.'
                            : '条件に一致する未配置アイテムがありません。'}
                        </p>
                        <button
                          type="button"
                          onClick={() => setEmptyInspectorMode('create')}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                          style={{
                            backgroundColor: 'var(--color-primary)',
                            color: '#FFFFFF',
                          }}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>
                            {isEn
                              ? `Create New Item at ${selectedCoordLabel}`
                              : `${selectedCoordLabel} に新規アイテムを登録`}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1.5 overflow-y-auto custom-scrollbar max-h-[360px] pr-1">
                        {filteredUnassignedItems.map(item => {
                          const lbl = getItemLabel(item);
                          const subCol = editableColumns.find(
                            c => c.key !== labelCol?.key && formatCellDisplayValue(item.data[c.key], c)
                          );
                          const subText = subCol
                            ? colValuePreview(item.data[subCol.key], subCol)
                            : '';

                          return (
                            <button
                              key={item.rowUid}
                              type="button"
                              onClick={() => handleAssignItemToSelectedWell(item)}
                              className="w-full text-left p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-colors hover:opacity-95"
                              style={{
                                backgroundColor: 'var(--bg-base)',
                                borderColor: 'var(--border-default)',
                              }}
                            >
                              <div className="min-w-0">
                                <div
                                  className="text-xs font-bold truncate"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  {lbl}
                                </div>
                                {subText && (
                                  <div
                                    className="text-[11px] truncate mt-0.5"
                                    style={{ color: 'var(--text-secondary)' }}
                                  >
                                    {subText}
                                  </div>
                                )}
                              </div>
                              <span
                                className="px-2 py-1 rounded-lg text-[11px] font-semibold flex-shrink-0"
                                style={{
                                  backgroundColor: 'var(--color-primary-dim)',
                                  color: 'var(--color-primary)',
                                }}
                              >
                                {isEn ? `Place → ${selectedCoordLabel}` : `${selectedCoordLabel} に配置`}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  /* Create New Item Directly at Box X / Well Y */
                  <form onSubmit={handleCreateNewItemAtWell} className="space-y-2.5">
                    <div
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono flex items-center justify-between"
                      style={{
                        backgroundColor: 'var(--bg-base)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span>
                        {activeBoxName === UNLABELED_BOX_TOKEN
                          ? isEn
                            ? 'Default Box'
                            : '未指定ボックス'
                          : activeBoxName}
                      </span>
                      <span className="font-bold" style={{ color: 'var(--color-primary)' }}>
                        Well {selectedCoordLabel}
                      </span>
                    </div>

                    <div className="space-y-2 max-h-[310px] overflow-y-auto custom-scrollbar pr-1">
                      {(showAllCreateFields
                        ? editableColumns
                        : editableColumns.slice(0, 4)
                      ).map((col, idx) => (
                        <div key={col.key}>
                          <label
                            className="block text-[11px] font-semibold mb-1"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {col.name.trim() ||
                              `${isEn ? 'Column' : '項目'} ${indexToExcelCol(idx)}`}
                          </label>
                          {renderInspectorFieldInput(col, newItemDraft[col.key], nextVal =>
                            setNewItemDraft(prev => ({ ...prev, [col.key]: nextVal }))
                          )}
                        </div>
                      ))}
                    </div>

                    {editableColumns.length > 4 && (
                      <button
                        type="button"
                        onClick={() => setShowAllCreateFields(v => !v)}
                        className="text-[11px] underline"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {showAllCreateFields
                          ? isEn
                            ? 'Show fewer fields'
                            : '主要項目のみ表示'
                          : isEn
                          ? `Show all ${editableColumns.length} fields...`
                          : `全 ${editableColumns.length} 項目を表示...`}
                      </button>
                    )}

                    <button
                      type="submit"
                      className="w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--color-primary)',
                        color: '#FFFFFF',
                      }}
                    >
                      <Plus className="w-4 h-4" />
                      <span>
                        {isEn
                          ? `Create & Place at ${selectedCoordLabel}`
                          : `${selectedCoordLabel} に登録して配置`}
                      </span>
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

function colValuePreview(val: any, col: ColumnDef): string {
  if (col.type === 'sequence') {
    const clean = cleanDnaSequence(String(val ?? ''));
    return clean ? `${clean.slice(0, 22)}${clean.length > 22 ? '…' : ''}` : '';
  }
  const s = formatCellDisplayValue(val, col).trim();
  return s ? `${col.name ? `${col.name}: ` : ''}${s}` : '';
}
