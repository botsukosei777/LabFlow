import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Table, Check, AlignLeft, AlignCenter, AlignRight } from 'lucide-react';

export interface TableInsertModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsertTable: (markdown: string) => void;
}

export type TableAlignment = 'left' | 'center' | 'right';

const PRESETS = [
  { label: '2 × 2', rows: 2, cols: 2 },
  { label: '3 × 3', rows: 3, cols: 3 },
  { label: '4 × 3', rows: 4, cols: 3 },
  { label: '5 × 4', rows: 5, cols: 4 },
  { label: '5 × 5', rows: 5, cols: 5 },
  { label: '6 × 4', rows: 6, cols: 4 },
];

const MAX_GRID_SELECTOR_ROWS = 8;
const MAX_GRID_SELECTOR_COLS = 8;

export const TableInsertModal: React.FC<TableInsertModalProps> = ({
  isOpen,
  onClose,
  onInsertTable,
}) => {
  const { t } = useTranslation();
  const [rows, setRows] = useState<number>(3);
  const [cols, setCols] = useState<number>(3);
  const [hasHeader, setHasHeader] = useState<boolean>(true);
  const [align, setAlign] = useState<TableAlignment>('left');

  // Interactive hover selector state
  const [hoverRows, setHoverRows] = useState<number | null>(null);
  const [hoverCols, setHoverCols] = useState<number | null>(null);

  if (!isOpen) return null;

  const activeRows = hoverRows !== null ? hoverRows : rows;
  const activeCols = hoverCols !== null ? hoverCols : cols;

  const handleGridCellClick = (r: number, c: number) => {
    setRows(r);
    setCols(c);
    setHoverRows(null);
    setHoverCols(null);
  };

  const generateMarkdown = (targetRows: number, targetCols: number, withHeader: boolean, alignment: TableAlignment): string => {
    const safeCols = Math.max(1, Math.min(targetCols, 30));
    const safeRows = Math.max(1, Math.min(targetRows, 100));

    let alignMarker = ':---';
    if (alignment === 'center') alignMarker = ':---:';
    else if (alignment === 'right') alignMarker = '---:';

    const lines: string[] = [];

    // Header row
    const headerCells = Array.from({ length: safeCols }, (_, c) =>
      withHeader ? `${t('notebook.tableColumn', '列')} ${c + 1}` : ` `
    );
    lines.push(`| ${headerCells.join(' | ')} |`);

    // Separator row
    const sepCells = Array.from({ length: safeCols }, () => alignMarker);
    lines.push(`| ${sepCells.join(' | ')} |`);

    // Data rows
    for (let r = 0; r < safeRows; r++) {
      const dataCells = Array.from({ length: safeCols }, () => ' ');
      lines.push(`| ${dataCells.join(' | ')} |`);
    }

    return '\n' + lines.join('\n') + '\n';
  };

  const handleInsert = () => {
    const markdown = generateMarkdown(rows, cols, hasHeader, align);
    onInsertTable(markdown);
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal modal-lg bg-[#161b22] border border-white/10 rounded-2xl shadow-2xl overflow-hidden max-w-[620px] w-full"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-header border-b border-white/10 p-4 px-6 flex justify-between items-center bg-white/[0.02]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-400">
              <Table className="w-5 h-5" />
            </div>
            <div>
              <h3 className="modal-title font-bold text-base text-gray-100">
                {t('notebook.insertTable', '表の挿入')}
              </h3>
              <p className="text-xs text-gray-400 mt-0.5">
                {t('notebook.insertTableSubtitle', '行数と列数を指定してMarkdown形式の表を挿入します')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="modal-body p-6 space-y-5">
          {/* Grid interactive visual picker & Presets */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-gray-300">
                {t('notebook.tableDimensions', 'サイズ選択')}:{' '}
                <span className="text-indigo-400 font-mono font-bold text-sm">
                  {activeRows} {t('notebook.rows', '行')} × {activeCols} {t('notebook.columns', '列')}
                </span>
              </label>

              {/* Presets */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] text-gray-400 mr-1">{t('notebook.presets', 'プリセット:')}</span>
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setRows(p.rows);
                      setCols(p.cols);
                    }}
                    className={`px-2 py-0.5 text-xs rounded border transition-colors ${
                      rows === p.rows && cols === p.cols
                        ? 'bg-indigo-500/30 text-indigo-200 border-indigo-400/50 font-medium'
                        : 'bg-white/5 text-gray-400 border-white/10 hover:text-gray-200 hover:bg-white/10'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Visual Grid Picker (up to 8x8) */}
            <div className="p-4 bg-black/30 border border-white/10 rounded-xl flex flex-col items-center justify-center">
              <div
                className="grid gap-1.5 p-2 bg-[#0d1117] border border-white/5 rounded-lg select-none"
                style={{
                  gridTemplateColumns: `repeat(${MAX_GRID_SELECTOR_COLS}, minmax(0, 1fr))`,
                }}
                onMouseLeave={() => {
                  setHoverRows(null);
                  setHoverCols(null);
                }}
              >
                {Array.from({ length: MAX_GRID_SELECTOR_ROWS }).map((_, rIdx) =>
                  Array.from({ length: MAX_GRID_SELECTOR_COLS }).map((_, cIdx) => {
                    const rNum = rIdx + 1;
                    const cNum = cIdx + 1;
                    const isSelected = rNum <= activeRows && cNum <= activeCols;
                    return (
                      <div
                        key={`${rIdx}-${cIdx}`}
                        onMouseEnter={() => {
                          setHoverRows(rNum);
                          setHoverCols(cNum);
                        }}
                        onClick={() => handleGridCellClick(rNum, cNum)}
                        className={`w-6 h-6 sm:w-7 sm:h-7 rounded border cursor-pointer transition-all flex items-center justify-center ${
                          isSelected
                            ? 'bg-indigo-600/60 border-indigo-400 shadow-sm'
                            : 'bg-white/[0.03] border-white/10 hover:border-white/30'
                        }`}
                        title={`${rNum}行 × ${cNum}列`}
                      />
                    );
                  })
                )}
              </div>
              <span className="text-[11px] text-gray-400 mt-2">
                {t('notebook.gridSelectorHint', 'マス目をマウスでなぞって直感的に行・列数を指定できます')}
              </span>
            </div>
          </div>

          {/* Direct Input Spinboxes (for custom sizes, e.g. > 8) */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-gray-300 font-medium mb-1.5">
                {t('notebook.rowCount', '行数 (データ行)')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={rows}
                  onChange={(e) => setRows(Math.max(1, Math.min(50, parseInt(e.target.value, 10) || 1)))}
                  className="w-full bg-black/30 border border-white/10 rounded-lg px-3 py-1.5 text-sm text-white focus:border-indigo-500 outline-none font-mono"
                />
                <span className="text-xs text-gray-400 flex-shrink-0">{t('notebook.rowUnit', '行')}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs text-gray-300 font-medium mb-1.5">
                {t('notebook.colCount', '列数')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={cols}
                  onChange={(e) => setCols(Math.max(1, Math.min(20, parseInt(e.target.value, 10) || 1)))}
                  className="w-full bg-black/30 border border-white/10 rounded-lg px-3 py-1.5 text-sm text-white focus:border-indigo-500 outline-none font-mono"
                />
                <span className="text-xs text-gray-400 flex-shrink-0">{t('notebook.colUnit', '列')}</span>
              </div>
            </div>
          </div>

          {/* Alignment & Header Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/10">
            {/* Header checkbox */}
            <div className="flex items-center gap-2.5">
              <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hasHeader}
                  onChange={(e) => setHasHeader(e.target.checked)}
                  className="rounded bg-black/30 border-white/20 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                />
                <span>{t('notebook.includeHeaderRow', '見出し行 (ヘッダー) を含める')}</span>
              </label>
            </div>

            {/* Alignment segmented control */}
            <div className="flex items-center justify-start sm:justify-end gap-2">
              <span className="text-xs text-gray-400">{t('notebook.tableAlignment', '配置')}:</span>
              <div className="flex items-center bg-black/30 border border-white/10 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setAlign('left')}
                  className={`p-1.5 rounded transition-colors ${
                    align === 'left' ? 'bg-indigo-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                  }`}
                  title={t('notebook.alignLeft', '左揃え')}
                >
                  <AlignLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setAlign('center')}
                  className={`p-1.5 rounded transition-colors ${
                    align === 'center' ? 'bg-indigo-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                  }`}
                  title={t('notebook.alignCenter', '中央揃え')}
                >
                  <AlignCenter className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setAlign('right')}
                  className={`p-1.5 rounded transition-colors ${
                    align === 'right' ? 'bg-indigo-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                  }`}
                  title={t('notebook.alignRight', '右揃え')}
                >
                  <AlignRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Table Preview */}
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-gray-400">
              {t('notebook.preview', 'プレビュー')}
            </span>
            <div className="p-3 bg-black/40 border border-white/10 rounded-xl max-h-44 overflow-auto custom-scrollbar">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-white/20 bg-white/[0.04]">
                    {Array.from({ length: cols }).map((_, c) => (
                      <th
                        key={c}
                        className={`p-2 font-bold text-gray-300 border border-white/10 ${
                          align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left'
                        }`}
                      >
                        {hasHeader ? `${t('notebook.tableColumn', '列')} ${c + 1}` : '-'}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: Math.min(rows, 6) }).map((_, r) => (
                    <tr key={r} className="border-b border-white/5 hover:bg-white/[0.02]">
                      {Array.from({ length: cols }).map((_, c) => (
                        <td
                          key={c}
                          className={`p-2 text-gray-400 border border-white/10 font-mono ${
                            align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left'
                          }`}
                        >
                          {t('notebook.cell', 'セル')} {r + 1}-{c + 1}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {rows > 6 && (
                    <tr>
                      <td
                        colSpan={cols}
                        className="p-1.5 text-center text-[10px] text-gray-500 italic bg-white/[0.01]"
                      >
                        ... 他 {rows - 6} 行 ...
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="modal-footer border-t border-white/10 p-3.5 px-6 flex justify-end gap-2 bg-white/[0.02]">
          <button
            type="button"
            onClick={onClose}
            className="btn btn-secondary py-1.5 px-4 text-xs"
          >
            {t('common.cancel', 'キャンセル')}
          </button>
          <button
            type="button"
            onClick={handleInsert}
            className="btn btn-primary py-1.5 px-4 text-xs flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>{t('notebook.insertTableAction', '表を挿入')} ({rows}×{cols})</span>
          </button>
        </div>
      </div>
    </div>
  );
};
