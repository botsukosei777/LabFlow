import React, { useState, useEffect, useMemo, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Database as DatabaseIcon, X, Plus, Trash2, Filter, Check,
  ArrowLeft, ArrowRight, Bookmark, Table as TableIcon, RefreshCw, Sparkles, Search
} from 'lucide-react';
import { api } from '../../api/client';
import { ToastContext } from '../../App';
import {
  type CustomDb,
  type CustomDbItem,
  type ColumnDef,
  type CascadeFilterRule,
  type FilterPreset,
  formatCellDisplayValue,
  indexToExcelCol,
} from '../inventory/customDbTypes';

export interface DbTableInsertResult {
  markdown: string;
  html: string;
  rowCount: number;
  colCount: number;
  dbName: string;
}

interface DbTableInsertModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (result: DbTableInsertResult) => void;
}

function getTokensForCell(val: any, col?: ColumnDef): string[] {
  if (val === null || val === undefined || val === '') return [];
  if (Array.isArray(val)) return val.map(v => String(v).trim()).filter(Boolean);
  const str = formatCellDisplayValue(val, col).trim();
  if (!str) return [];
  if (col?.type === 'tags') {
    return str.split(/[,、;]/).map(s => s.trim()).filter(Boolean);
  }
  return [str];
}

function applySingleRule(items: CustomDbItem[], rule: CascadeFilterRule, columns: ColumnDef[]): CustomDbItem[] {
  if (!rule.columnKey) return items;
  const col = columns.find(c => c.key === rule.columnKey);

  if (rule.mode === 'values') {
    if (!rule.selectedValues || rule.selectedValues.length === 0) return items;
    const selectedSet = new Set(rule.selectedValues);
    return items.filter(item => {
      const tokens = getTokensForCell(item.data[rule.columnKey], col);
      if (tokens.length === 0) return selectedSet.has('(空欄)');
      return tokens.some(t => selectedSet.has(t));
    });
  } else {
    const q = (rule.queryText || '').trim().toLowerCase();
    if (!q) return items;
    return items.filter(item =>
      formatCellDisplayValue(item.data[rule.columnKey], col).toLowerCase().includes(q)
    );
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeMdCell(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export const DbTableInsertModal: React.FC<DbTableInsertModalProps> = ({
  isOpen,
  onClose,
  onInsert,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const { addToast } = useContext(ToastContext);

  const [databases, setDatabases] = useState<CustomDb[]>([]);
  const [selectedDbId, setSelectedDbId] = useState<number | null>(null);
  const [items, setItems] = useState<CustomDbItem[]>([]);
  const [loadingDbs, setLoadingDbs] = useState(false);
  const [loadingItems, setLoadingItems] = useState(false);

  // Cascading filter rules (Step 1: e.g. Project -> Step 2: e.g. Purpose -> ...)
  const [rules, setRules] = useState<CascadeFilterRule[]>([]);

  // Column selection, ordering & publication header rename
  const [orderedColKeys, setOrderedColKeys] = useState<string[]>([]);
  const [enabledColKeys, setEnabledColKeys] = useState<Set<string>>(new Set());
  const [headerRenames, setHeaderRenames] = useState<Record<string, string>>({});

  // Individual row exclusion (removed rows)
  const [excludedItemIds, setExcludedItemIds] = useState<Set<number>>(new Set());

  // Formatting options
  const [fillEmptyWithDash, setFillEmptyWithDash] = useState(true);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  const selectedDb = useMemo(
    () => databases.find(d => d.id === selectedDbId) || null,
    [databases, selectedDbId]
  );

  // Columns that actually have a header name or data
  const usableColumns = useMemo(() => {
    if (!selectedDb) return [];
    const cols = selectedDb.columns || [];
    const nonBlank = cols.filter(
      c => c.name.trim() !== '' || items.some(it => formatCellDisplayValue(it.data[c.key], c).trim() !== '')
    );
    return nonBlank.length > 0 ? nonBlank : cols;
  }, [selectedDb, items]);

  const colByKey = useMemo(() => {
    const map = new Map<string, ColumnDef>();
    usableColumns.forEach(c => map.set(c.key, c));
    return map;
  }, [usableColumns]);

  // Load databases when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setLoadingDbs(true);
    api
      .get<CustomDb[]>('/custom-databases')
      .then(list => {
        setDatabases(list || []);
        if (list && list.length > 0) {
          setSelectedDbId(prev => (prev && list.some(d => d.id === prev) ? prev : list[0]!.id));
        }
      })
      .catch(() => setDatabases([]))
      .finally(() => setLoadingDbs(false));
  }, [isOpen]);

  // Load items when selected DB changes
  useEffect(() => {
    if (!isOpen || !selectedDbId) return;
    setLoadingItems(true);
    setRules([]);
    setExcludedItemIds(new Set());
    setHeaderRenames({});
    api
      .get<CustomDbItem[]>(`/custom-databases/${selectedDbId}/items`)
      .then(res => setItems(res || []))
      .catch(() => setItems([]))
      .finally(() => setLoadingItems(false));
  }, [isOpen, selectedDbId]);

  // Sync default column order & enabled set when usableColumns updates
  useEffect(() => {
    const keys = usableColumns.map(c => c.key);
    setOrderedColKeys(keys);
    setEnabledColKeys(new Set(keys));
  }, [selectedDbId, usableColumns.length]);

  // Compute cascading stages: stageItems[i] = rows BEFORE rule[i] is applied
  const cascadingStages = useMemo(() => {
    const stages: CustomDbItem[][] = [items];
    let current = items;
    for (const rule of rules) {
      current = applySingleRule(current, rule, usableColumns);
      stages.push(current);
    }
    return stages;
  }, [items, rules, usableColumns]);

  const filteredItems = cascadingStages[cascadingStages.length - 1] || [];
  const finalItems = useMemo(
    () => filteredItems.filter(it => !excludedItemIds.has(it.id)),
    [filteredItems, excludedItemIds]
  );

  const activeColumns = useMemo(
    () =>
      orderedColKeys
        .filter(k => enabledColKeys.has(k))
        .map(k => colByKey.get(k))
        .filter((c): c is ColumnDef => Boolean(c)),
    [orderedColKeys, enabledColKeys, colByKey]
  );

  // Helper: get unique values & counts for a rule from its upstream stage!
  const getValueCountsForStage = (stageItems: CustomDbItem[], columnKey: string) => {
    const col = colByKey.get(columnKey);
    const counts = new Map<string, number>();
    stageItems.forEach(item => {
      const tokens = getTokensForCell(item.data[columnKey], col);
      if (tokens.length === 0) {
        counts.set('(空欄)', (counts.get('(空欄)') || 0) + 1);
      } else {
        const uniqueInRow = new Set(tokens);
        uniqueInRow.forEach(t => counts.set(t, (counts.get(t) || 0) + 1));
      }
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], isEn ? 'en' : 'ja'));
  };

  const handleAddFilterRule = () => {
    // Pick the first column not yet used in rules
    const usedKeys = new Set(rules.map(r => r.columnKey));
    const nextCol = usableColumns.find(c => !usedKeys.has(c.key)) || usableColumns[0];
    if (!nextCol) return;
    setRules(prev => [
      ...prev,
      {
        id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        columnKey: nextCol.key,
        mode: 'values',
        selectedValues: [],
        queryText: '',
      },
    ]);
  };

  const updateRule = (idx: number, patch: Partial<CascadeFilterRule>) => {
    setRules(prev => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const removeRule = (idx: number) => {
    setRules(prev => prev.filter((_, i) => i !== idx));
  };

  const toggleRuleValue = (idx: number, val: string) => {
    setRules(prev =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const exists = r.selectedValues.includes(val);
        return {
          ...r,
          selectedValues: exists ? r.selectedValues.filter(v => v !== val) : [...r.selectedValues, val],
        };
      })
    );
  };

  const toggleColumnEnabled = (key: string) => {
    setEnabledColKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const moveColumnOrder = (key: string, delta: -1 | 1) => {
    setOrderedColKeys(prev => {
      const idx = prev.indexOf(key);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved!);
      return next;
    });
  };

  // Save current filter + column configuration as a reusable preset on the database
  const handleSavePreset = async () => {
    if (!selectedDb || !presetNameInput.trim()) return;
    setSavingPreset(true);
    try {
      const newPreset: FilterPreset = {
        id: `preset_${Date.now()}`,
        name: presetNameInput.trim(),
        rules,
        selectedColumnKeys: orderedColKeys.filter(k => enabledColKeys.has(k)),
        headerRenames,
      };
      const nextPresets = [...(selectedDb.filter_presets || []), newPreset];
      const updated = await api.put<CustomDb>(`/custom-databases/${selectedDb.id}`, {
        filter_presets: nextPresets,
      });
      setDatabases(prev => prev.map(d => (d.id === updated.id ? updated : d)));
      setPresetNameInput('');
      addToast('success', isEn ? `Saved extraction preset "${newPreset.name}"` : `抽出プリセット「${newPreset.name}」を保存しました`);
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to save preset' : 'プリセットの保存に失敗しました'));
    } finally {
      setSavingPreset(false);
    }
  };

  const handleApplyPreset = (preset: FilterPreset) => {
    setRules(preset.rules || []);
    if (preset.selectedColumnKeys && preset.selectedColumnKeys.length > 0) {
      const allKeys = usableColumns.map(c => c.key);
      const rest = allKeys.filter(k => !preset.selectedColumnKeys.includes(k));
      setOrderedColKeys([...preset.selectedColumnKeys.filter(k => allKeys.includes(k)), ...rest]);
      setEnabledColKeys(new Set(preset.selectedColumnKeys));
    }
    setHeaderRenames(preset.headerRenames || {});
    setExcludedItemIds(new Set());
    addToast('info', isEn ? `Applied preset "${preset.name}"` : `プリセット「${preset.name}」を適用しました`);
  };

  const handleDeletePreset = async (presetId: string) => {
    if (!selectedDb) return;
    const nextPresets = (selectedDb.filter_presets || []).filter(p => p.id !== presetId);
    const updated = await api.put<CustomDb>(`/custom-databases/${selectedDb.id}`, {
      filter_presets: nextPresets,
    });
    setDatabases(prev => prev.map(d => (d.id === updated.id ? updated : d)));
  };

  // Build Markdown & Native HTML table and insert!
  const handleInsertTable = () => {
    if (!selectedDb || activeColumns.length === 0 || finalItems.length === 0) return;

    const headers = activeColumns.map((col, idx) => {
      const custom = (headerRenames[col.key] || '').trim();
      return custom || col.name.trim() || indexToExcelCol(idx);
    });

    const bodyMatrix = finalItems.map(item =>
      activeColumns.map(col => {
        const raw = formatCellDisplayValue(item.data[col.key], col).trim();
        return raw || (fillEmptyWithDash ? '-' : '');
      })
    );

    // Markdown Table
    const mdLines: string[] = [];
    mdLines.push(`| ${headers.map(escapeMdCell).join(' | ')} |`);
    mdLines.push(`| ${headers.map(() => '---').join(' | ')} |`);
    bodyMatrix.forEach(rowVals => {
      mdLines.push(`| ${rowVals.map(escapeMdCell).join(' | ')} |`);
    });
    const markdown = `\n${mdLines.join('\n')}\n`;

    // Native HTML Table (for Tiptap Word Paper Editor)
    const html = `<table><thead><tr>${headers
      .map(h => `<th><p>${escapeHtml(h)}</p></th>`)
      .join('')}</tr></thead><tbody>${bodyMatrix
      .map(
        rowVals =>
          `<tr>${rowVals.map(v => `<td><p>${escapeHtml(v)}</p></td>`).join('')}</tr>`
      )
      .join('')}</tbody></table>`;

    onInsert({
      markdown,
      html,
      rowCount: finalItems.length,
      colCount: activeColumns.length,
      dbName: selectedDb.name,
    });
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-[#141a26] border border-white/15 rounded-2xl w-full max-w-6xl h-[90vh] flex flex-col shadow-2xl overflow-hidden text-gray-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-white/10 bg-[#182030] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-400">
              <DatabaseIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">
                {isEn ? 'Extract & Insert Table from Custom Database' : 'カスタムDBからデータを抽出して表を挿入'}
              </h3>
              <p className="text-xs text-gray-400">
                {isEn
                  ? '① Select DB → ② Multi-stage filter (e.g. Project, Purpose) → ③ Exclude columns/rows & rename headers → ④ Insert'
                  : '① DB選択 → ② ProjectやPurpose等で多段絞り込み → ③ 不要な列/行を除外＆論文用ヘッダー名調整 → ④ Insert'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Main 2-column body */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* LEFT: DB Selector + Cascading Multi-Step Filters + Presets */}
          <div className="w-full lg:w-[370px] flex-shrink-0 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#101520] flex flex-col min-h-0 overflow-y-auto custom-scrollbar p-4 space-y-4">
            {/* Step 1: Select Database */}
            <div>
              <label className="block text-[11px] font-bold text-indigo-300 mb-1.5">
                {isEn ? 'STEP 1. Source Custom Database' : 'STEP 1. 抽出元のカスタムデータベース'}
              </label>
              {loadingDbs ? (
                <div className="text-xs text-gray-400 py-2">{isEn ? 'Loading...' : '読み込み中...'}</div>
              ) : databases.length === 0 ? (
                <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5">
                  {isEn
                    ? 'Create a custom database on the Inventory page to extract data and insert tables here.'
                    : '在庫管理ページでカスタムデータベースを作成すると、ここから抽出して表を挿入できます。'}
                </div>
              ) : (
                <select
                  value={selectedDbId || ''}
                  onChange={(e) => setSelectedDbId(Number(e.target.value))}
                  className="w-full bg-[#0b0f17] border border-white/15 rounded-lg px-3 py-2 text-xs font-semibold text-white outline-none focus:border-indigo-500"
                >
                  {databases.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({isEn ? `${d.item_count} rows` : `${d.item_count}行`})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Saved Presets */}
            {selectedDb && (selectedDb.filter_presets?.length || 0) > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-gray-400 flex items-center gap-1">
                  <Bookmark className="w-3.5 h-3.5 text-amber-400" /> {isEn ? 'Saved Extraction Presets' : '保存済み抽出プリセット'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedDb.filter_presets!.map(preset => (
                    <div
                      key={preset.id}
                      className="inline-flex items-center gap-1 bg-amber-500/15 border border-amber-500/30 rounded-full px-2.5 py-0.5 text-[11px] text-amber-200"
                    >
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(preset)}
                        className="hover:underline font-medium"
                      >
                        {preset.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePreset(preset.id)}
                        className="text-amber-300/60 hover:text-red-400"
                        title={isEn ? 'Delete' : '削除'}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Step 2: Cascading Multi-Step Filters */}
            {selectedDb && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-emerald-300 flex items-center gap-1">
                    <Filter className="w-3.5 h-3.5" /> {isEn ? 'STEP 2. Cascading Filters (Multi-stage)' : 'STEP 2. 段階的フィルタ (多段抽出)'}
                  </label>
                  <button
                    type="button"
                    onClick={handleAddFilterRule}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-200 text-[11px] font-semibold flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> {isEn ? 'Add Filter' : '絞り込み追加'}
                  </button>
                </div>

                {rules.length === 0 ? (
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-dashed border-white/15 text-[11px] text-gray-400 leading-relaxed">
                    {isEn ? (
                      <>
                        Click "+ Add Filter" for multi-stage extraction — e.g., filter by <strong className="text-gray-200">Project</strong> first, then narrow those results further by <strong className="text-gray-200">Purpose</strong>.
                      </>
                    ) : (
                      <>
                        「+ 絞り込み追加」を押すと、まず <strong className="text-gray-200">Project</strong> で抽出し、その結果の中からさらに <strong className="text-gray-200">Purpose</strong> で絞り込む…といった多段抽出ができます。
                      </>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {rules.map((rule, idx) => {
                      const upstreamItems = cascadingStages[idx] || [];
                      const afterItems = cascadingStages[idx + 1] || [];
                      const valueCounts = getValueCountsForStage(upstreamItems, rule.columnKey);

                      return (
                        <div
                          key={rule.id}
                          className="p-3 rounded-xl bg-[#161e2e] border border-indigo-500/30 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300">
                              {isEn
                                ? `Stage ${idx + 1} (${upstreamItems.length} → ${afterItems.length} rows)`
                                : `第${idx + 1}段 (${upstreamItems.length} → ${afterItems.length}行)`}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  updateRule(idx, {
                                    mode: rule.mode === 'values' ? 'contains' : 'values',
                                  })
                                }
                                className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-gray-300"
                              >
                                {rule.mode === 'values'
                                  ? (isEn ? 'Text Search' : '文字検索へ')
                                  : (isEn ? 'Select Values' : '値選択へ')}
                              </button>
                              <button
                                type="button"
                                onClick={() => removeRule(idx)}
                                className="p-0.5 rounded text-gray-400 hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <select
                            value={rule.columnKey}
                            onChange={(e) =>
                              updateRule(idx, {
                                columnKey: e.target.value,
                                selectedValues: [],
                                queryText: '',
                              })
                            }
                            className="w-full bg-black/40 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                          >
                            {usableColumns.map((c, cIdx) => (
                              <option key={c.key} value={c.key}>
                                {c.name || (isEn ? `Col ${indexToExcelCol(cIdx)}` : `列 ${indexToExcelCol(cIdx)}`)}
                              </option>
                            ))}
                          </select>

                          {rule.mode === 'values' ? (
                            <div className="max-h-36 overflow-y-auto custom-scrollbar flex flex-wrap gap-1 pt-0.5">
                              {valueCounts.length === 0 ? (
                                <span className="text-[11px] text-gray-500 italic">{isEn ? 'No matching values' : '該当する値がありません'}</span>
                              ) : (
                                valueCounts.map(([val, cnt]) => {
                                  const checked = rule.selectedValues.includes(val);
                                  return (
                                    <button
                                      key={val}
                                      type="button"
                                      onClick={() => toggleRuleValue(idx, val)}
                                      className={`px-2 py-0.5 rounded-md border text-[11px] flex items-center gap-1 transition-all ${
                                        checked
                                          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 font-semibold'
                                          : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10'
                                      }`}
                                    >
                                      {checked && <Check className="w-3 h-3" />}
                                      <span className="truncate max-w-[160px]">{val === '(空欄)' && isEn ? '(Empty)' : val}</span>
                                      <span className="text-[10px] opacity-60">({cnt})</span>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          ) : (
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-2" />
                              <input
                                type="text"
                                value={rule.queryText}
                                onChange={(e) => updateRule(idx, { queryText: e.target.value })}
                                placeholder={isEn ? 'Substring keyword...' : '部分一致キーワード...'}
                                className="w-full bg-black/40 border border-white/15 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white outline-none focus:border-emerald-500"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Save Preset Box */}
                <div className="pt-2 border-t border-white/10 flex gap-1.5">
                  <input
                    type="text"
                    value={presetNameInput}
                    onChange={(e) => setPresetNameInput(e.target.value)}
                    placeholder={isEn ? 'Name & save this extraction preset...' : 'この抽出条件に名前を付けて保存...'}
                    className="flex-1 bg-black/30 border border-white/10 rounded-lg px-2.5 py-1 text-[11px] text-white outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    disabled={!presetNameInput.trim() || savingPreset}
                    onClick={handleSavePreset}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-40 border border-amber-500/40 text-amber-200 text-[11px] font-semibold whitespace-nowrap"
                  >
                    {isEn ? 'Save' : '保存'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: Step 3 Column Selection/Rename + Row Pruning + Live Table Preview */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0d111a]">
            {/* Column Picker & Header Rename Strip */}
            {selectedDb && (
              <div className="p-3 border-b border-white/10 bg-[#131a27] space-y-2 flex-shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-indigo-300">
                    {isEn
                      ? `STEP 3. Toggle / Reorder Columns & Rename Headers (${activeColumns.length}/${usableColumns.length} cols)`
                      : `STEP 3. 不要な列の除外・並べ替え・論文用ヘッダー名変更 (${activeColumns.length}/${usableColumns.length}列)`}
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <label className="flex items-center gap-1.5 text-gray-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fillEmptyWithDash}
                        onChange={(e) => setFillEmptyWithDash(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      <span>{isEn ? 'Fill empty cells with "-"' : '空欄を「-」で補完'}</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setEnabledColKeys(new Set(usableColumns.map(c => c.key)))}
                      className="text-indigo-300 hover:underline"
                    >
                      {isEn ? 'All ON' : '全列ON'}
                    </button>
                    {excludedItemIds.size > 0 && (
                      <button
                        type="button"
                        onClick={() => setExcludedItemIds(new Set())}
                        className="text-emerald-300 hover:underline flex items-center gap-0.5"
                      >
                        <RefreshCw className="w-3 h-3" />{' '}
                        {isEn
                          ? `Restore ${excludedItemIds.size} excluded row${excludedItemIds.size > 1 ? 's' : ''}`
                          : `除外した${excludedItemIds.size}行を戻す`}
                      </button>
                    )}
                  </div>
                </div>

                {/* Columns Chips with Toggle / Order / Rename */}
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto custom-scrollbar">
                  {orderedColKeys.map((key, idx) => {
                    const col = colByKey.get(key);
                    if (!col) return null;
                    const enabled = enabledColKeys.has(key);
                    return (
                      <div
                        key={key}
                        className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] transition-all ${
                          enabled
                            ? 'bg-indigo-500/15 border-indigo-400/40 text-gray-100'
                            : 'bg-white/[0.02] border-white/10 text-gray-500 line-through opacity-60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={() => toggleColumnEnabled(key)}
                          className="accent-indigo-500 cursor-pointer"
                        />
                        {enabled ? (
                          <input
                            type="text"
                            value={headerRenames[key] ?? col.name}
                            onChange={(e) =>
                              setHeaderRenames(prev => ({ ...prev, [key]: e.target.value }))
                            }
                            title={isEn ? 'Rename header for the inserted table only' : '挿入時のみ表示されるヘッダー名を変更できます'}
                            className="bg-transparent text-[11px] font-semibold text-white outline-none w-24 focus:bg-black/40 focus:px-1 rounded"
                          />
                        ) : (
                          <span className="truncate max-w-[90px]">{col.name || indexToExcelCol(idx)}</span>
                        )}
                        {enabled && (
                          <div className="flex items-center gap-0.5 ml-0.5">
                            <button
                              type="button"
                              onClick={() => moveColumnOrder(key, -1)}
                              className="p-0.5 hover:bg-white/10 rounded text-gray-400 hover:text-white"
                              title={isEn ? 'Move left' : '左へ'}
                            >
                              <ArrowLeft className="w-2.5 h-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveColumnOrder(key, 1)}
                              className="p-0.5 hover:bg-white/10 rounded text-gray-400 hover:text-white"
                              title={isEn ? 'Move right' : '右へ'}
                            >
                              <ArrowRight className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Live Table Preview with Per-Row Delete */}
            <div className="flex-1 overflow-auto custom-scrollbar p-4">
              {loadingItems ? (
                <div className="py-16 text-center text-xs text-gray-400">{isEn ? 'Loading data...' : 'データを読み込み中...'}</div>
              ) : !selectedDb ? (
                <div className="py-16 text-center text-xs text-gray-500">{isEn ? 'Please select a database' : 'データベースを選択してください'}</div>
              ) : activeColumns.length === 0 ? (
                <div className="py-16 text-center text-xs text-amber-300">{isEn ? 'Please select at least one column to display' : '表示する列を1つ以上選択してください'}</div>
              ) : finalItems.length === 0 ? (
                <div className="py-16 text-center text-xs text-gray-400 space-y-2">
                  <p>{isEn ? 'No rows match the current filter criteria' : '現在の条件に一致する行がありません'}</p>
                  {excludedItemIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setExcludedItemIds(new Set())}
                      className="text-indigo-400 hover:underline"
                    >
                      {isEn ? 'Restore all excluded rows' : '除外した行をすべて戻す'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-white/15 overflow-hidden bg-[#121722] shadow-lg">
                  <div className="px-3 py-1.5 bg-white/[0.03] border-b border-white/10 flex items-center justify-between text-[11px] text-gray-400">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                      <span>
                        {isEn
                          ? 'Insert Preview (click × on the right to exclude individual rows)'
                          : '挿入プレビュー（不要な行は右端の × で除外できます）'}
                      </span>
                    </span>
                    <span className="font-mono text-emerald-300 font-semibold">
                      {isEn ? `${finalItems.length} rows × ${activeColumns.length} cols` : `${finalItems.length}行 × ${activeColumns.length}列`}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#1b2436] text-left">
                          <th className="px-2.5 py-2 border-b border-r border-white/10 text-[10px] text-gray-400 w-9 text-center">
                            #
                          </th>
                          {activeColumns.map((col, idx) => (
                            <th
                              key={col.key}
                              className="px-3 py-2 border-b border-r border-white/10 font-bold text-gray-100 whitespace-nowrap"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span>{(headerRenames[col.key] || '').trim() || col.name || indexToExcelCol(idx)}</span>
                                <button
                                  type="button"
                                  onClick={() => toggleColumnEnabled(col.key)}
                                  className="text-gray-500 hover:text-red-400 p-0.5 rounded"
                                  title={isEn ? 'Exclude this column' : 'この列を除外'}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </th>
                          ))}
                          <th className="px-2 py-2 border-b border-white/10 w-10 text-center text-[10px] text-gray-500">
                            {isEn ? 'Excl.' : '除外'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {finalItems.map((item, rIdx) => (
                          <tr key={item.id} className="hover:bg-white/[0.04]">
                            <td className="px-2.5 py-1.5 border-r border-white/10 text-center text-[10px] font-mono text-gray-500">
                              {rIdx + 1}
                            </td>
                            {activeColumns.map(col => {
                              const raw = formatCellDisplayValue(item.data[col.key], col).trim();
                              return (
                                <td
                                  key={col.key}
                                  className={`px-3 py-1.5 border-r border-white/5 text-gray-200 max-w-[260px] truncate ${
                                    col.type === 'sequence' ? 'font-mono text-emerald-300' : ''
                                  }`}
                                  title={raw}
                                >
                                  {raw || (fillEmptyWithDash ? '-' : '')}
                                </td>
                              );
                            })}
                            <td className="px-2 py-1.5 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  setExcludedItemIds(prev => {
                                    const next = new Set(prev);
                                    next.add(item.id);
                                    return next;
                                  })
                                }
                                className="p-1 rounded hover:bg-red-500/20 text-gray-500 hover:text-red-400"
                                title={isEn ? 'Exclude this row from the table' : 'この行を表から除外'}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-white/10 bg-[#161c28] flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-gray-400">
            {selectedDb && (
              isEn ? (
                <span>
                  Insert a <strong className="text-emerald-300">{finalItems.length} rows × {activeColumns.length} cols</strong> table from <strong>{selectedDb.name}</strong>
                </span>
              ) : (
                <span>
                  <strong>{selectedDb.name}</strong> から <strong className="text-emerald-300">{finalItems.length}行 × {activeColumns.length}列</strong> の表を作成して挿入します
                </span>
              )
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-secondary px-4 py-2 text-xs">
              {isEn ? 'Cancel' : 'キャンセル'}
            </button>
            <button
              type="button"
              disabled={!selectedDb || activeColumns.length === 0 || finalItems.length === 0}
              onClick={handleInsertTable}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 hover:from-indigo-500 hover:to-emerald-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg"
            >
              <TableIcon className="w-4 h-4" />
              <span>{isEn ? 'Insert Table' : 'Insert (表を挿入)'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
