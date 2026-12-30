import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  X,
  Pin,
  Folder,
  FolderOpen,
  FileSpreadsheet,
  Grid3X3,
  Plus,
  Trash2,
  SlidersHorizontal,
  ChevronRight,
  ChevronDown,
  Loader2,
  CornerDownRight,
  PanelLeftClose,
} from 'lucide-react';
import { api } from '../../api/client';
import type { CustomDb } from './customDbTypes';

export interface CrossDbSearchMatch {
  databaseId: number;
  metaMatched: boolean;
  matchedColumns: string[];
  itemMatchCount: number;
  itemPreviews: Array<{
    itemId: number;
    label: string;
    snippet: string;
    matchedColName?: string;
  }>;
}

interface CustomDbOrganizerSidebarProps {
  isEn: boolean;
  databases: CustomDb[];
  activeDbId: number | null;
  onSelectDb: (dbId: number, targetItemId?: number) => void;
  onTogglePin: (db: CustomDb) => void;
  onOpenOrganizeModal: (db: CustomDb) => void;
  onDeleteDb: (dbId: number, name: string) => void;
  onCreateNewDb: (folder?: string) => void;
  onClose: () => void;
}

type QuickFilter = 'all' | 'pinned' | 'sheet' | 'box';
type SortMode = 'updated' | 'name' | 'rows' | 'created';

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  if (parts.length <= 1) return text;
  const qLower = q.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === qLower ? (
      <mark
        key={idx}
        className="bg-teal-500/35 text-teal-100 rounded px-0.5 font-semibold"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const CustomDbOrganizerSidebar: React.FC<CustomDbOrganizerSidebarProps> = ({
  isEn,
  databases,
  activeDbId,
  onSelectDb,
  onTogglePin,
  onOpenOrganizeModal,
  onDeleteDb,
  onCreateNewDb,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [folderFilter, setFolderFilter] = useState<string>('__all__');
  const [sortMode, setSortMode] = useState<SortMode>('updated');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});

  // Cross-DB content search results from backend
  const [contentSearching, setContentSearching] = useState(false);
  const [contentMatchMap, setContentMatchMap] = useState<Map<number, CrossDbSearchMatch>>(
    () => new Map()
  );
  const searchSeqRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Debounced cross-database content search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      searchSeqRef.current += 1;
      setContentMatchMap(new Map());
      setContentSearching(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setContentSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.get<{ query: string; matches: CrossDbSearchMatch[] }>(
          `/custom-databases/search?q=${encodeURIComponent(trimmed)}`
        );
        if (searchSeqRef.current !== seq) return;
        const map = new Map<number, CrossDbSearchMatch>();
        for (const m of res?.matches || []) {
          map.set(m.databaseId, m);
        }
        setContentMatchMap(map);
      } catch (err) {
        if (searchSeqRef.current !== seq) return;
        console.warn('Cross-DB search failed:', err);
        setContentMatchMap(new Map());
      } finally {
        if (searchSeqRef.current === seq) {
          setContentSearching(false);
        }
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [query]);

  // Distinct folders & counts
  const folderStats = useMemo(() => {
    const counts = new Map<string, number>();
    let uncategorized = 0;
    for (const d of databases) {
      const f = (d.folder || '').trim();
      if (f) {
        counts.set(f, (counts.get(f) || 0) + 1);
      } else {
        uncategorized += 1;
      }
    }
    const sortedFolders = Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], isEn ? 'en' : 'ja', { numeric: true })
    );
    return { folders: sortedFolders, uncategorized };
  }, [databases, isEn]);

  // Reset folder filter if the selected folder no longer exists
  useEffect(() => {
    if (folderFilter === '__all__' || folderFilter === '__none__') return;
    if (!folderStats.folders.some(([f]) => f === folderFilter)) {
      setFolderFilter('__all__');
    }
  }, [folderFilter, folderStats.folders]);

  const trimmedQuery = query.trim();
  const qLower = trimmedQuery.toLowerCase();

  // Filtered + sorted database list
  const filteredDbs = useMemo(() => {
    const matched = databases.filter(d => {
      // Quick filter
      if (quickFilter === 'pinned' && !d.is_pinned) return false;
      if (quickFilter === 'box' && d.box_config?.defaultViewMode !== 'box') return false;
      if (quickFilter === 'sheet' && d.box_config?.defaultViewMode === 'box') return false;

      // Folder filter
      const folder = (d.folder || '').trim();
      if (folderFilter === '__none__' && folder !== '') return false;
      if (folderFilter !== '__all__' && folderFilter !== '__none__' && folder !== folderFilter) {
        return false;
      }

      // Search filter (metadata + column names + backend cross-DB cell content matches)
      if (!qLower) return true;
      const metaHit =
        d.name.toLowerCase().includes(qLower) ||
        folder.toLowerCase().includes(qLower) ||
        (d.description || '').toLowerCase().includes(qLower) ||
        (d.category || '').toLowerCase().includes(qLower) ||
        (d.columns || []).some(c => (c.name || '').toLowerCase().includes(qLower));
      if (metaHit) return true;

      const remoteMatch = contentMatchMap.get(d.id);
      return Boolean(remoteMatch && (remoteMatch.itemMatchCount > 0 || remoteMatch.metaMatched));
    });

    const sorted = [...matched].sort((a, b) => {
      if (qLower) {
        // Relevance when searching: title match > folder/col match > cell content match
        const scoreDb = (d: CustomDb) => {
          let s = 0;
          const n = d.name.toLowerCase();
          if (n === qLower) s += 120;
          else if (n.startsWith(qLower)) s += 90;
          else if (n.includes(qLower)) s += 70;
          if ((d.folder || '').toLowerCase().includes(qLower)) s += 45;
          if ((d.columns || []).some(c => (c.name || '').toLowerCase().includes(qLower))) s += 35;
          const cm = contentMatchMap.get(d.id);
          if (cm && cm.itemMatchCount > 0) s += 30 + Math.min(20, cm.itemMatchCount);
          if (d.is_pinned) s += 5;
          return s;
        };
        const diff = scoreDb(b) - scoreDb(a);
        if (diff !== 0) return diff;
      }

      // Always keep pinned first unless explicitly sorting by name/rows
      if (sortMode === 'updated' || sortMode === 'created') {
        const pinDiff = (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0);
        if (pinDiff !== 0) return pinDiff;
      }

      if (sortMode === 'name') {
        return a.name.localeCompare(b.name, isEn ? 'en' : 'ja', { numeric: true });
      }
      if (sortMode === 'rows') {
        return (b.item_count || 0) - (a.item_count || 0);
      }
      if (sortMode === 'created') {
        return String(a.created_at || '').localeCompare(String(b.created_at || ''));
      }
      // Default: most recently updated first
      return String(b.updated_at || b.created_at || '').localeCompare(
        String(a.updated_at || a.created_at || '')
      );
    });

    return sorted;
  }, [databases, quickFilter, folderFilter, qLower, contentMatchMap, sortMode, isEn]);

  // Group into Pinned + Folders when browsing (not actively searching and viewing all folders)
  const useGroupedView =
    !trimmedQuery &&
    folderFilter === '__all__' &&
    quickFilter !== 'pinned' &&
    folderStats.folders.length > 0;

  const groupedSections = useMemo(() => {
    if (!useGroupedView) return null;
    const pinned = filteredDbs.filter(d => d.is_pinned);
    const byFolder = new Map<string, CustomDb[]>();
    const uncategorized: CustomDb[] = [];

    for (const d of filteredDbs) {
      if (d.is_pinned) continue;
      const f = (d.folder || '').trim();
      if (f) {
        const arr = byFolder.get(f) || [];
        arr.push(d);
        byFolder.set(f, arr);
      } else {
        uncategorized.push(d);
      }
    }

    const folderEntries = Array.from(byFolder.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], isEn ? 'en' : 'ja', { numeric: true })
    );

    return { pinned, folderEntries, uncategorized };
  }, [useGroupedView, filteredDbs, isEn]);

  const toggleFolderCollapse = (key: string) => {
    setCollapsedFolders(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const renderDbCard = (dbItem: CustomDb) => {
    const isActive = dbItem.id === activeDbId;
    const isBox = dbItem.box_config?.defaultViewMode === 'box';
    const remoteMatch = trimmedQuery ? contentMatchMap.get(dbItem.id) : undefined;
    const matchedCols = trimmedQuery
      ? (dbItem.columns || [])
          .filter(c => (c.name || '').toLowerCase().includes(qLower))
          .map(c => c.name)
      : [];
    const folder = (dbItem.folder || '').trim();

    return (
      <div
        key={dbItem.id}
        className={`group rounded-lg border transition-colors ${
          isActive
            ? 'bg-teal-500/15 border-teal-400/50 shadow-sm'
            : 'bg-white/[0.025] border-white/[0.06] hover:bg-white/[0.06] hover:border-white/15'
        }`}
      >
        <div
          role="button"
          tabIndex={0}
          onClick={() => onSelectDb(dbItem.id)}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectDb(dbItem.id);
            }
          }}
          className="px-2.5 py-2 cursor-pointer"
        >
          <div className="flex items-start justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              {isBox ? (
                <Grid3X3
                  className={`w-3.5 h-3.5 flex-shrink-0 ${
                    isActive ? 'text-teal-300' : 'text-teal-400/80'
                  }`}
                />
              ) : (
                <FileSpreadsheet
                  className={`w-3.5 h-3.5 flex-shrink-0 ${
                    isActive ? 'text-teal-300' : 'text-gray-400'
                  }`}
                />
              )}
              <span
                className={`text-xs truncate ${
                  isActive ? 'font-bold text-white' : 'font-medium text-gray-200'
                }`}
                title={dbItem.name}
              >
                {highlightMatch(dbItem.name, trimmedQuery)}
              </span>
            </div>

            {/* Quick inline actions */}
            <div className="flex items-center gap-0.5 flex-shrink-0">
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onTogglePin(dbItem);
                }}
                className={`p-1 rounded transition-colors ${
                  dbItem.is_pinned
                    ? 'text-amber-400 hover:bg-amber-500/15'
                    : 'text-gray-500 opacity-0 group-hover:opacity-100 hover:text-amber-300 hover:bg-white/10'
                }`}
                title={
                  dbItem.is_pinned
                    ? isEn
                      ? 'Unpin database'
                      : 'ピン留めを解除'
                    : isEn
                    ? 'Pin database to top'
                    : '上部にピン留め'
                }
              >
                <Pin className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onOpenOrganizeModal(dbItem);
                }}
                className="p-1 rounded text-gray-500 opacity-0 group-hover:opacity-100 hover:text-indigo-300 hover:bg-white/10 transition-colors"
                title={
                  isEn
                    ? 'Organize (Folder, Memo, View Mode)'
                    : '整理・設定（フォルダ・メモ・表示形式）'
                }
              >
                <SlidersHorizontal className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onDeleteDb(dbItem.id, dbItem.name);
                }}
                className="p-1 rounded text-gray-500 opacity-0 group-hover:opacity-100 hover:text-red-400 hover:bg-red-500/15 transition-colors"
                title={isEn ? 'Delete database' : 'データベースを削除'}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Meta badges row */}
          <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
            <span className="font-mono text-gray-400 bg-black/25 px-1.5 py-0.2 rounded">
              {isEn ? `${dbItem.item_count || 0} rows` : `${dbItem.item_count || 0}行`}
            </span>
            {folder && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 max-w-[125px] truncate">
                <Folder className="w-2.5 h-2.5 flex-shrink-0" />
                <span className="truncate">{highlightMatch(folder, trimmedQuery)}</span>
              </span>
            )}
            {matchedCols.length > 0 && (
              <span className="px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-200 border border-cyan-500/30 truncate max-w-[140px]">
                {isEn ? `Col: ${matchedCols[0]}` : `列: ${matchedCols[0]}`}
                {matchedCols.length > 1 ? ` +${matchedCols.length - 1}` : ''}
              </span>
            )}
            {remoteMatch && remoteMatch.itemMatchCount > 0 && (
              <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/35 font-semibold">
                {isEn
                  ? `${remoteMatch.itemMatchCount} cell hit${remoteMatch.itemMatchCount > 1 ? 's' : ''}`
                  : `内容 ${remoteMatch.itemMatchCount}件一致`}
              </span>
            )}
          </div>

          {dbItem.description && (
            <div className="mt-1 text-[10px] text-gray-400 truncate" title={dbItem.description}>
              {highlightMatch(dbItem.description, trimmedQuery)}
            </div>
          )}
        </div>

        {/* Clickable matching row previews when searching */}
        {remoteMatch && remoteMatch.itemPreviews.length > 0 && (
          <div className="border-t border-white/[0.08] px-2 py-1.5 space-y-1 bg-black/20 rounded-b-lg">
            {remoteMatch.itemPreviews.slice(0, 3).map(prev => (
              <button
                key={prev.itemId}
                type="button"
                onClick={() => onSelectDb(dbItem.id, prev.itemId)}
                className="w-full text-left px-1.5 py-1 rounded hover:bg-teal-500/20 transition-colors flex items-start gap-1.5 text-[10px]"
                title={isEn ? 'Jump to this row' : 'この行へジャンプ'}
              >
                <CornerDownRight className="w-3 h-3 text-teal-400 flex-shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="text-gray-200 font-semibold truncate">
                    {highlightMatch(prev.label, trimmedQuery)}
                  </div>
                  <div className="text-gray-400 truncate">
                    {prev.matchedColName ? `${prev.matchedColName}: ` : ''}
                    {highlightMatch(prev.snippet, trimmedQuery)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="w-72 flex-shrink-0 border-r border-white/10 bg-[#0d121c] flex flex-col min-h-[420px] max-h-[68vh]">
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 bg-[#121826]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Search className="w-3.5 h-3.5 text-teal-400 flex-shrink-0" />
          <span className="text-xs font-bold text-white truncate">
            {isEn ? 'Database Organizer' : 'データベース検索・整理'}
          </span>
          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-white/10 text-gray-300">
            {databases.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white"
          title={isEn ? 'Hide organizer sidebar' : '整理パネルを閉じる'}
        >
          <PanelLeftClose className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Search & Filter Controls */}
      <div className="p-2.5 border-b border-white/10 space-y-2 bg-[#101622]">
        {/* Cross-DB Live Search Input */}
        <div className="relative">
          {contentSearching ? (
            <Loader2 className="w-3.5 h-3.5 text-teal-400 animate-spin absolute left-2.5 top-2" />
          ) : (
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-2" />
          )}
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={
              isEn
                ? 'Search DBs, folders, columns & cells...'
                : 'DB名・フォルダ・列名・セル中身を横断検索...'
            }
            className="w-full bg-black/35 border border-white/15 focus:border-teal-400 rounded-lg pl-8 pr-7 py-1.5 text-xs text-white placeholder:text-gray-500 outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                searchInputRef.current?.focus();
              }}
              className="absolute right-2 top-2 text-gray-400 hover:text-white"
              title={isEn ? 'Clear search' : '検索をクリア'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Quick Filter Pills + Sort */}
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1 flex-wrap">
            {(
              [
                { id: 'all', label: isEn ? 'All' : 'すべて' },
                { id: 'pinned', label: isEn ? 'Pinned' : 'ピン' },
                { id: 'sheet', label: isEn ? 'Sheet' : '表' },
                { id: 'box', label: isEn ? 'Box' : 'Box' },
              ] as const
            ).map(pill => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setQuickFilter(pill.id)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
                  quickFilter === pill.id
                    ? 'bg-teal-600 text-white'
                    : 'bg-white/5 text-gray-400 hover:text-white hover:bg-white/10'
                }`}
              >
                {pill.id === 'pinned' ? '📌 ' : ''}
                {pill.label}
              </button>
            ))}
          </div>

          <select
            value={sortMode}
            onChange={e => setSortMode(e.target.value as SortMode)}
            className="bg-black/35 border border-white/10 rounded px-1.5 py-0.5 text-[10px] text-gray-300 outline-none cursor-pointer"
            title={isEn ? 'Sort databases' : '並び替え'}
          >
            <option value="updated" className="bg-[#161b22]">
              {isEn ? 'Recent' : '更新順'}
            </option>
            <option value="name" className="bg-[#161b22]">
              {isEn ? 'Name A-Z' : '名前順'}
            </option>
            <option value="rows" className="bg-[#161b22]">
              {isEn ? 'Most rows' : '行数順'}
            </option>
            <option value="created" className="bg-[#161b22]">
              {isEn ? 'Created' : '作成順'}
            </option>
          </select>
        </div>

        {/* Folder Filter Chips (only shown when folders exist) */}
        {folderStats.folders.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto custom-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setFolderFilter('__all__')}
              className={`px-2 py-0.5 rounded-full text-[10px] flex-shrink-0 border transition-colors ${
                folderFilter === '__all__'
                  ? 'bg-indigo-500/25 border-indigo-400/50 text-indigo-200 font-semibold'
                  : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
              }`}
            >
              {isEn ? 'All Folders' : '全フォルダ'}
            </button>
            {folderStats.folders.map(([fName, count]) => (
              <button
                key={fName}
                type="button"
                onClick={() => setFolderFilter(fName)}
                className={`px-2 py-0.5 rounded-full text-[10px] flex-shrink-0 border flex items-center gap-1 transition-colors ${
                  folderFilter === fName
                    ? 'bg-indigo-500/25 border-indigo-400/50 text-indigo-200 font-semibold'
                    : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                }`}
              >
                <Folder className="w-2.5 h-2.5" />
                <span className="max-w-[96px] truncate">{fName}</span>
                <span className="opacity-65 font-mono">{count}</span>
              </button>
            ))}
            {folderStats.uncategorized > 0 && (
              <button
                type="button"
                onClick={() => setFolderFilter('__none__')}
                className={`px-2 py-0.5 rounded-full text-[10px] flex-shrink-0 border transition-colors ${
                  folderFilter === '__none__'
                    ? 'bg-indigo-500/25 border-indigo-400/50 text-indigo-200 font-semibold'
                    : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                }`}
              >
                {isEn ? 'Uncategorized' : '未分類'} ({folderStats.uncategorized})
              </button>
            )}
          </div>
        )}

        {/* Live Search Summary */}
        {trimmedQuery && (
          <div className="flex items-center justify-between text-[10px] text-teal-300/90 px-0.5">
            <span>
              {isEn
                ? `${filteredDbs.length} matching database${filteredDbs.length === 1 ? '' : 's'} (incl. cell contents)`
                : `${filteredDbs.length}件のDBが一致（セル中身も検索）`}
            </span>
          </div>
        )}
      </div>

      {/* Database List */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-2">
        {filteredDbs.length === 0 ? (
          <div className="py-10 px-3 text-center space-y-2">
            <div className="text-xs text-gray-400">
              {trimmedQuery
                ? isEn
                  ? `No databases or cells matched "${trimmedQuery}".`
                  : `「${trimmedQuery}」に一致するDBやセルが見つかりませんでした。`
                : isEn
                ? 'No databases match the current filter.'
                : '条件に一致するデータベースがありません。'}
            </div>
            {(trimmedQuery || quickFilter !== 'all' || folderFilter !== '__all__') && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setQuickFilter('all');
                  setFolderFilter('__all__');
                }}
                className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/15 text-[11px] text-gray-200"
              >
                {isEn ? 'Reset filters' : 'フィルタをリセット'}
              </button>
            )}
          </div>
        ) : groupedSections ? (
          <>
            {/* Pinned Section */}
            {groupedSections.pinned.length > 0 && (
              <div className="space-y-1">
                <div className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300/90 flex items-center gap-1">
                  <Pin className="w-3 h-3" />
                  <span>{isEn ? 'Pinned' : 'ピン留め'}</span>
                  <span className="font-mono opacity-70">({groupedSections.pinned.length})</span>
                </div>
                <div className="space-y-1.5">
                  {groupedSections.pinned.map(renderDbCard)}
                </div>
              </div>
            )}

            {/* Folder Groups */}
            {groupedSections.folderEntries.map(([fName, dbsInFolder]) => {
              const isCollapsed = Boolean(collapsedFolders[fName]);
              return (
                <div key={fName} className="space-y-1">
                  <div className="flex items-center justify-between px-1 py-0.5 rounded hover:bg-white/5">
                    <button
                      type="button"
                      onClick={() => toggleFolderCollapse(fName)}
                      className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-300 min-w-0 flex-1 text-left"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5 flex-shrink-0 text-gray-400" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 flex-shrink-0 text-gray-400" />
                      )}
                      {isCollapsed ? (
                        <Folder className="w-3.5 h-3.5 flex-shrink-0" />
                      ) : (
                        <FolderOpen className="w-3.5 h-3.5 flex-shrink-0" />
                      )}
                      <span className="truncate">{fName}</span>
                      <span className="text-[10px] font-mono text-gray-400">
                        ({dbsInFolder.length})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onCreateNewDb(fName)}
                      className="p-0.5 rounded text-gray-500 hover:text-emerald-300 hover:bg-white/10"
                      title={
                        isEn
                          ? `New sheet in "${fName}"`
                          : `フォルダ「${fName}」に新規シートを作成`
                      }
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  {!isCollapsed && (
                    <div className="pl-2 space-y-1.5 border-l border-white/10 ml-2">
                      {dbsInFolder.map(renderDbCard)}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Uncategorized Section */}
            {groupedSections.uncategorized.length > 0 && (
              <div className="space-y-1">
                <div className="px-1.5 py-0.5 text-[10px] font-semibold text-gray-400 flex items-center gap-1">
                  <span>{isEn ? 'Uncategorized' : '未分類'}</span>
                  <span className="font-mono opacity-70">
                    ({groupedSections.uncategorized.length})
                  </span>
                </div>
                <div className="space-y-1.5">
                  {groupedSections.uncategorized.map(renderDbCard)}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-1.5">{filteredDbs.map(renderDbCard)}</div>
        )}
      </div>
    </aside>
  );
};
