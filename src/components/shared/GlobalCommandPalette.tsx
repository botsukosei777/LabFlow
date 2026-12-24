import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Search,
  X,
  Loader2,
  Dna,
  LayoutDashboard,
  CalendarDays,
  FlaskConical,
  Book,
  PenLine,
  Clock,
  Microscope,
  Presentation,
  Library,
  Target,
  Package,
  Database,
  CheckSquare,
  Settings,
  FileText,
  History,
  ChevronRight,
  Layers,
} from 'lucide-react';
import { api } from '../../api/client';

type SearchResultCategory =
  | 'sequence'
  | 'notebook'
  | 'document'
  | 'manuscript'
  | 'literature'
  | 'inventory'
  | 'custom_db'
  | 'experiment'
  | 'milestone';

interface UnifiedSearchResult {
  id: string;
  category: SearchResultCategory;
  title: string;
  subtitle: string;
  snippet?: string;
  badge?: string;
  route: string;
  meta?: Record<string, any>;
}

type PaletteTabId =
  | 'all'
  | 'pages'
  | 'sequences'
  | 'notes'
  | 'inventory'
  | 'literature'
  | 'experiments';

interface QuickNavPage {
  id: string;
  route: string;
  titleJa: string;
  titleEn: string;
  subtitleJa: string;
  subtitleEn: string;
  keywords: string;
  icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>;
}

interface RecentSearchEntry {
  query: string;
  timestamp: number;
}

type PaletteActionItem =
  | {
      kind: 'recent';
      key: string;
      query: string;
    }
  | {
      kind: 'nav';
      key: string;
      page: QuickNavPage;
    }
  | {
      kind: 'result';
      key: string;
      result: UnifiedSearchResult;
    };

const RECENT_SEARCHES_KEY = 'labflow_recent_searches_v1';
const MAX_RECENT_SEARCHES = 7;

const QUICK_NAV_PAGES: QuickNavPage[] = [
  {
    id: 'nav-dashboard',
    route: '/',
    titleJa: 'ダッシュボード',
    titleEn: 'Dashboard',
    subtitleJa: '本日の予定・進捗サマリー・ミニメモ',
    subtitleEn: "Today's schedule, summary & quick memos",
    keywords: 'home overview summary memo ホーム 概要 メモ',
    icon: LayoutDashboard,
  },
  {
    id: 'nav-calendar',
    route: '/calendar',
    titleJa: 'カレンダー',
    titleEn: 'Calendar',
    subtitleJa: '実験スケジュール・イベント・タイムライン',
    subtitleEn: 'Experiment schedule, events & timeline',
    keywords: 'schedule event month week day 予定 スケジュール 日程',
    icon: CalendarDays,
  },
  {
    id: 'nav-experiments',
    route: '/experiments',
    titleJa: '実験プロトコル管理',
    titleEn: 'Experiments',
    subtitleJa: '実験種・プロトコル・ブロック・サブプロトコル',
    subtitleEn: 'Experiment types, protocols, blocks & steps',
    keywords: 'protocol step block pcr western blot プロトコル 手順 実験',
    icon: FlaskConical,
  },
  {
    id: 'nav-notebook',
    route: '/notebook/documents',
    titleJa: '実験ノート・ドキュメント',
    titleEn: 'Lab Notebook',
    subtitleJa: '日々の実験記録・Markdown研究ドキュメント',
    subtitleEn: 'Daily lab notes & research markdown documents',
    keywords: 'notes eln markdown diary document 記録 日記 ドキュメント ノート',
    icon: Book,
  },
  {
    id: 'nav-paper-editor',
    route: '/notebook/papereditor',
    titleJa: '論文エディタ',
    titleEn: 'Paper Editor',
    subtitleJa: 'IMRaD論文執筆・バージョン履歴・査読コメント',
    subtitleEn: 'Manuscript writing, version history & review comments',
    keywords: 'manuscript paper draft journal nature imrad 原稿 論文 執筆',
    icon: PenLine,
  },
  {
    id: 'nav-duration-analysis',
    route: '/analysis/experiment_time',
    titleJa: '実験時間分析',
    titleEn: 'Duration Analysis',
    subtitleJa: 'プロトコル所要時間の見積もり vs 実測比較',
    subtitleEn: 'Estimated vs. actual experiment duration analytics',
    keywords: 'time benchmark duration analytics 時間 分析 予実',
    icon: Clock,
  },
  {
    id: 'nav-image-processor',
    route: '/analysis/image_analysis',
    titleJa: '画像処理ツール',
    titleEn: 'Image Processor',
    subtitleJa: 'ROI定量・バンド解析・顕微鏡画像ラベリング',
    subtitleEn: 'ROI quantification, gel bands & microscopy labeling',
    keywords: 'image gel roi fluorescence microscopy 画像 顕微鏡 バンド 定量',
    icon: Microscope,
  },
  {
    id: 'nav-slides-studio',
    route: '/analysis/slides',
    titleJa: 'スライド・作図スタジオ',
    titleEn: 'Slides & Graph Studio',
    subtitleJa: '研究発表スライド・グラフ作成・PPTX出力',
    subtitleEn: 'Scientific slides, graphs & PPTX export',
    keywords: 'slides pptx powerpoint figure graph chart スライド グラフ 作図 発表',
    icon: Presentation,
  },
  {
    id: 'nav-sequence-viewer',
    route: '/analysis/sequence',
    titleJa: 'DNA / タンパク質配列ビューア',
    titleEn: 'DNA/Protein Viewer',
    subtitleJa: 'プラスミドマップ・プライマー設計・制限酵素・NCBI BLAST・ab1照合',
    subtitleEn: 'Plasmid map, primer design, restriction sites, NCBI BLAST & .ab1 alignment',
    keywords: 'dna rna protein plasmid primer fasta genbank ab1 sequence blast blastn blastp 配列 プラスミド プライマー 制限酵素',
    icon: Dna,
  },
  {
    id: 'nav-genome-viewer',
    route: '/analysis/genome',
    titleJa: 'ゲノムビューア (IGV)',
    titleEn: 'Genome Viewer (IGV)',
    subtitleJa: 'ローカル FASTA / BAM / VCF / GFF3 / BED / BigWig 軽量ブラウザ',
    subtitleEn: 'Lightweight local IGV browser for FASTA, BAM, VCF, GFF3, BED & BigWig',
    keywords: 'igv genome browser fasta bam cram vcf gff gtf bed bigwig csi bai fai ゲノム ビューア マッピング 変異',
    icon: Layers,
  },
  {
    id: 'nav-literature',
    route: '/literature',
    titleJa: '文献管理',
    titleEn: 'Literature',
    subtitleJa: '論文PDF・DOI・PMID・読書ステータス・引用管理',
    subtitleEn: 'Papers, PDFs, DOI/PMID lookup & citations',
    keywords: 'papers pubmed doi pdf bibliography citation 文献 論文 引用',
    icon: Library,
  },
  {
    id: 'nav-milestones',
    route: '/milestones',
    titleJa: 'マイルストーン',
    titleEn: 'Milestones',
    subtitleJa: '研究目標・タスク優先度・定量進捗トラッキング',
    subtitleEn: 'Research goals, task priorities & progress tracking',
    keywords: 'goals tasks todo deadline progress 目標 タスク 進捗 締切',
    icon: Target,
  },
  {
    id: 'nav-inventory',
    route: '/inventory',
    titleJa: '試薬在庫・カスタムDB',
    titleEn: 'Inventory',
    subtitleJa: '試薬残量アラート・プライマー/抗体/系統スプレッドシートDB',
    subtitleEn: 'Reagent stock alerts & primer/antibody/sample custom DBs',
    keywords: 'reagents stock freezer box primer antibody sample database 試薬 在庫 保管 プライマー 抗体 データベース',
    icon: Package,
  },
  {
    id: 'nav-polls',
    route: '/polls',
    titleJa: '投票・日程調整',
    titleEn: 'Polls',
    subtitleJa: 'ラボミーティング日程調整・アンケート投票',
    subtitleEn: 'Lab meeting scheduling & team polls',
    keywords: 'poll vote survey meeting schedule 投票 日程 アンケート',
    icon: CheckSquare,
  },
  {
    id: 'nav-settings',
    route: '/settings',
    titleJa: '設定',
    titleEn: 'Settings',
    subtitleJa: 'テーマ切替・言語設定・バックアップ・クラウド連携',
    subtitleEn: 'Themes, language, database backup & integrations',
    keywords: 'theme dark light backup restore language 設定 テーマ バックアップ 言語',
    icon: Settings,
  },
];

const PALETTE_TABS: Array<{ id: PaletteTabId; labelJa: string; labelEn: string }> = [
  { id: 'all', labelJa: 'すべて', labelEn: 'All' },
  { id: 'pages', labelJa: '画面移動', labelEn: 'Pages' },
  { id: 'sequences', labelJa: '配列・プライマー', labelEn: 'Sequences' },
  { id: 'notes', labelJa: 'ノート・論文', labelEn: 'Notes & Papers' },
  { id: 'inventory', labelJa: '在庫・DB', labelEn: 'Inventory & DB' },
  { id: 'literature', labelJa: '文献', labelEn: 'Literature' },
  { id: 'experiments', labelJa: '実験・目標', labelEn: 'Experiments & Goals' },
];

function loadRecentSearches(): RecentSearchEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.query === 'string' && x.query.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

function persistRecentSearches(entries: RecentSearchEntry[]): void {
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(entries.slice(0, MAX_RECENT_SEARCHES)));
  } catch {
    // Ignore storage quota errors
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedText(
  text: string,
  query: string,
  extraHighlight?: string
): React.ReactNode {
  if (!text) return null;
  const terms = [query.trim(), extraHighlight?.trim() || '']
    .filter((t) => t.length > 0)
    // Sort longer terms first so full subsequence match highlights cleanly
    .sort((a, b) => b.length - a.length);

  if (terms.length === 0) return text;
  const uniqueEscaped = Array.from(new Set(terms.map((t) => escapeRegExp(t))));
  const pattern = new RegExp(`(${uniqueEscaped.join('|')})`, 'gi');
  const parts = text.split(pattern);

  if (parts.length <= 1) return text;

  const lowerTerms = terms.map((t) => t.toLowerCase());
  return parts.map((part, idx) => {
    const isHit = lowerTerms.some((lt) => part.toLowerCase() === lt);
    if (!isHit) return <React.Fragment key={idx}>{part}</React.Fragment>;
    return (
      <mark
        key={idx}
        style={{
          background: 'var(--color-primary-dim)',
          color: 'var(--color-primary)',
          fontWeight: 600,
          borderRadius: '3px',
          padding: '0 2px',
        }}
      >
        {part}
      </mark>
    );
  });
}

function getCategoryMeta(
  cat: SearchResultCategory,
  isEn: boolean
): {
  label: string;
  Icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>;
} {
  switch (cat) {
    case 'sequence':
      return { label: isEn ? 'Sequence' : '配列', Icon: Dna };
    case 'notebook':
      return { label: isEn ? 'Notebook' : '実験ノート', Icon: Book };
    case 'document':
      return { label: isEn ? 'Document' : 'ドキュメント', Icon: FileText };
    case 'manuscript':
      return { label: isEn ? 'Manuscript' : '論文原稿', Icon: PenLine };
    case 'literature':
      return { label: isEn ? 'Literature' : '文献', Icon: Library };
    case 'inventory':
      return { label: isEn ? 'Reagent' : '試薬・物品', Icon: Package };
    case 'custom_db':
      return { label: isEn ? 'Custom DB' : 'カスタムDB', Icon: Database };
    case 'experiment':
      return { label: isEn ? 'Experiment' : '実験プロトコル', Icon: FlaskConical };
    case 'milestone':
      return { label: isEn ? 'Milestone' : 'マイルストーン', Icon: Target };
  }
}

export default function GlobalCommandPalette() {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<PaletteTabId>('all');
  const [results, setResults] = useState<UnifiedSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recentSearches, setRecentSearches] = useState<RecentSearchEntry[]>(() =>
    loadRecentSearches()
  );
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const requestSeqRef = useRef(0);

  // Detect live DNA / Protein query mode for instant researcher feedback
  const bioQueryMode = useMemo(() => {
    const cleaned = query.trim().toUpperCase().replace(/\s+/g, '');
    if (cleaned.length >= 6 && /^[ACGTRYSWKMBDHVN]+$/.test(cleaned)) {
      return {
        type: 'dna' as const,
        length: cleaned.length,
        label: isEn
          ? `DNA ${cleaned.length} nt (5'→3' & RevComp)`
          : `DNA配列 ${cleaned.length}塩基 (順鎖・逆相補鎖)`,
      };
    }
    if (cleaned.length >= 4 && /^[ACDEFGHIKLMNPQRSTVWY]+$/.test(cleaned)) {
      return {
        type: 'protein' as const,
        length: cleaned.length,
        label: isEn ? `Peptide ${cleaned.length} aa` : `ペプチド ${cleaned.length}残基`,
      };
    }
    return null;
  }, [query, isEn]);

  // Global keyboard listener (Ctrl+K / Cmd+K) & custom open event
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopPropagation();
        setOpen((prev) => !prev);
      }
    };

    const handleCustomOpen = (evt: Event) => {
      const custom = evt as CustomEvent<{ initialQuery?: string; initialTab?: PaletteTabId }>;
      if (custom.detail?.initialQuery !== undefined) {
        setQuery(custom.detail.initialQuery);
      }
      if (custom.detail?.initialTab) {
        setActiveTab(custom.detail.initialTab);
      }
      setOpen(true);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('labflow-open-command-palette', handleCustomOpen);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('labflow-open-command-palette', handleCustomOpen);
    };
  }, []);

  // Auto-focus input when opened
  useEffect(() => {
    if (open) {
      setRecentSearches(loadRecentSearches());
      setActiveIndex(0);
      const id = requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
      return () => cancelAnimationFrame(id);
    }
  }, [open]);

  // Debounced live search (160ms)
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      requestSeqRef.current += 1;
      setResults([]);
      setLoading(false);
      setErrorMsg(null);
      return;
    }

    const seq = ++requestSeqRef.current;
    setLoading(true);
    setErrorMsg(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await api.get<{ results: UnifiedSearchResult[] }>(
          `/search?q=${encodeURIComponent(trimmed)}`
        );
        if (requestSeqRef.current !== seq) return;
        setResults(Array.isArray(res?.results) ? res.results : []);
      } catch (err: any) {
        if (requestSeqRef.current !== seq) return;
        setErrorMsg(
          isEn
            ? 'Search temporarily unavailable.'
            : '検索結果の取得中にエラーが発生しました。'
        );
        setResults([]);
      } finally {
        if (requestSeqRef.current === seq) {
          setLoading(false);
        }
      }
    }, 160);

    return () => window.clearTimeout(timer);
  }, [query, open, isEn]);

  const recordRecentSearch = useCallback((rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (trimmed.length < 2) return;
    setRecentSearches((prev) => {
      const next: RecentSearchEntry[] = [
        { query: trimmed, timestamp: Date.now() },
        ...prev.filter((item) => item.query.toLowerCase() !== trimmed.toLowerCase()),
      ].slice(0, MAX_RECENT_SEARCHES);
      persistRecentSearches(next);
      return next;
    });
  }, []);

  const removeRecentSearch = useCallback((targetQuery: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setRecentSearches((prev) => {
      const next = prev.filter((item) => item.query !== targetQuery);
      persistRecentSearches(next);
      return next;
    });
  }, []);

  const clearAllRecentSearches = useCallback(() => {
    setRecentSearches([]);
    persistRecentSearches([]);
  }, []);

  // Filter Quick Navigation pages by query
  const matchingPages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return QUICK_NAV_PAGES;
    return QUICK_NAV_PAGES.filter(
      (p) =>
        p.titleJa.toLowerCase().includes(q) ||
        p.titleEn.toLowerCase().includes(q) ||
        p.subtitleJa.toLowerCase().includes(q) ||
        p.subtitleEn.toLowerCase().includes(q) ||
        p.keywords.toLowerCase().includes(q) ||
        p.route.toLowerCase().includes(q)
    );
  }, [query]);

  // Tab counts for live visual feedback
  const tabCounts = useMemo(() => {
    const hasQ = query.trim().length > 0;
    const seqCount = results.filter(
      (r) => r.category === 'sequence' || Boolean(r.meta?.isSubsequenceMatch)
    ).length;
    const notesCount = results.filter(
      (r) => r.category === 'notebook' || r.category === 'document' || r.category === 'manuscript'
    ).length;
    const invCount = results.filter(
      (r) => r.category === 'inventory' || r.category === 'custom_db'
    ).length;
    const litCount = results.filter((r) => r.category === 'literature').length;
    const expCount = results.filter(
      (r) => r.category === 'experiment' || r.category === 'milestone'
    ).length;
    const pageCount = matchingPages.length;

    return {
      all: hasQ ? results.length + pageCount : 0,
      pages: hasQ ? pageCount : QUICK_NAV_PAGES.length,
      sequences: seqCount,
      notes: notesCount,
      inventory: invCount,
      literature: litCount,
      experiments: expCount,
    } satisfies Record<PaletteTabId, number>;
  }, [results, matchingPages, query]);

  // Filter API results according to active tab
  const filteredResults = useMemo(() => {
    switch (activeTab) {
      case 'pages':
        return [];
      case 'sequences':
        return results.filter(
          (r) => r.category === 'sequence' || Boolean(r.meta?.isSubsequenceMatch)
        );
      case 'notes':
        return results.filter(
          (r) =>
            r.category === 'notebook' || r.category === 'document' || r.category === 'manuscript'
        );
      case 'inventory':
        return results.filter((r) => r.category === 'inventory' || r.category === 'custom_db');
      case 'literature':
        return results.filter((r) => r.category === 'literature');
      case 'experiments':
        return results.filter((r) => r.category === 'experiment' || r.category === 'milestone');
      case 'all':
      default:
        return results;
    }
  }, [results, activeTab]);

  // Build sections & unified flat keyboard-navigable items list
  const { sections, flatItems } = useMemo(() => {
    const hasQuery = query.trim().length > 0;
    const builtSections: Array<{
      id: string;
      title: string;
      rightAction?: 'clear-recent';
      items: Array<{ action: PaletteActionItem; flatIndex: number }>;
    }> = [];
    const flat: PaletteActionItem[] = [];

    const pushSection = (
      id: string,
      title: string,
      actions: PaletteActionItem[],
      rightAction?: 'clear-recent'
    ) => {
      if (actions.length === 0) return;
      const wrapped = actions.map((action) => {
        const flatIndex = flat.length;
        flat.push(action);
        return { action, flatIndex };
      });
      builtSections.push({ id, title, rightAction, items: wrapped });
    };

    // 1. Recent Searches when query is empty on 'all' tab
    if (!hasQuery && activeTab === 'all' && recentSearches.length > 0) {
      pushSection(
        'recent',
        isEn ? 'Recent Searches' : '最近の検索履歴',
        recentSearches.map((r) => ({
          kind: 'recent' as const,
          key: `recent-${r.query}`,
          query: r.query,
        })),
        'clear-recent'
      );
    }

    // 2. Quick Navigation when on 'pages' tab, or 'all' tab (empty query or matching pages)
    if (activeTab === 'pages' || (activeTab === 'all' && (!hasQuery || matchingPages.length > 0))) {
      const pagesToShow =
        activeTab === 'all' && hasQuery ? matchingPages.slice(0, 5) : matchingPages;
      pushSection(
        'pages',
        isEn ? 'Quick Navigation' : 'クイック画面移動',
        pagesToShow.map((page) => ({
          kind: 'nav' as const,
          key: page.id,
          page,
        }))
      );
    }

    // 3. Search Results
    if (hasQuery && filteredResults.length > 0) {
      pushSection(
        'results',
        isEn
          ? `Search Results (${filteredResults.length})`
          : `検索結果 (${filteredResults.length}件)`,
        filteredResults.map((result) => ({
          kind: 'result' as const,
          key: result.id,
          result,
        }))
      );
    }

    return { sections: builtSections, flatItems: flat };
  }, [query, activeTab, recentSearches, matchingPages, filteredResults, isEn]);

  // Reset activeIndex when list changes
  useEffect(() => {
    setActiveIndex(0);
  }, [query, activeTab, results.length]);

  const executeItem = useCallback(
    (item: PaletteActionItem) => {
      if (item.kind === 'recent') {
        setQuery(item.query);
        requestAnimationFrame(() => inputRef.current?.focus());
        return;
      }
      if (query.trim().length >= 2) {
        recordRecentSearch(query);
      }
      const targetRoute = item.kind === 'nav' ? item.page.route : item.result.route;
      setOpen(false);
      navigate(targetRoute);
    },
    [navigate, query, recordRecentSearch]
  );

  const handleModalKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      return;
    }

    if (flatItems.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = (activeIndex + 1) % flatItems.length;
      setActiveIndex(next);
      itemRefs.current[next]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = (activeIndex - 1 + flatItems.length) % flatItems.length;
      setActiveIndex(prev);
      itemRefs.current[prev]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = flatItems[activeIndex];
      if (target) {
        executeItem(target);
      }
    }
  };

  if (!open) return null;

  const hasQuery = query.trim().length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Global Command Palette & Search' : 'グローバル検索・コマンドパレット'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setOpen(false);
        }
      }}
      onKeyDown={handleModalKeyDown}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'var(--bg-overlay, rgba(15, 23, 42, 0.52))',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: '7vh 16px 24px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '720px',
          maxHeight: '82vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-default)',
          borderRadius: '14px',
          boxShadow: 'var(--shadow-xl, 0 24px 48px -12px rgba(0, 0, 0, 0.36))',
          overflow: 'hidden',
        }}
      >
        {/* Top Search Input Row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '13px 16px',
            borderBottom: '1px solid var(--border-default)',
            background: 'var(--bg-surface)',
          }}
        >
          {loading ? (
            <Loader2
              size={19}
              className="animate-spin"
              style={{ color: 'var(--color-primary)', flexShrink: 0 }}
            />
          ) : (
            <Search size={19} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
          )}

          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isEn
                ? 'Search pages, notes, reagents, papers, or DNA/peptide sequences (e.g. ATGGTG...)...'
                : '画面・ノート・試薬・文献・プライマー・塩基/アミノ酸配列 (例: ATGGTG...) を横断検索...'
            }
            style={{
              flex: 1,
              minWidth: 0,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              color: 'var(--text-primary)',
              fontSize: '0.95rem',
              fontFamily: 'inherit',
            }}
          />

          {bioQueryMode && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '3px 8px',
                borderRadius: '999px',
                fontSize: '0.72rem',
                fontWeight: 600,
                fontFamily: 'var(--font-mono)',
                background: 'var(--color-primary-dim)',
                color: 'var(--color-primary)',
                border: '1px solid var(--color-primary-border, var(--border-default))',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              <Dna size={12} />
              {bioQueryMode.label}
            </span>
          )}

          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              title={isEn ? 'Clear query' : '入力をクリア'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '4px',
                borderRadius: '6px',
                border: 'none',
                background: 'transparent',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <X size={16} />
            </button>
          )}

          <kbd
            onClick={() => setOpen(false)}
            title={isEn ? 'Close (Esc)' : '閉じる (Esc)'}
            style={{
              fontSize: '0.7rem',
              fontFamily: 'var(--font-mono)',
              fontWeight: 600,
              padding: '2px 6px',
              borderRadius: '5px',
              background: 'var(--bg-canvas, var(--bg-base))',
              color: 'var(--text-secondary)',
              border: '1px solid var(--border-default)',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            ESC
          </kbd>
        </div>

        {/* Category Filter Tabs */}
        <div
          role="tablist"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            borderBottom: '1px solid var(--border-default)',
            background: 'var(--bg-canvas, var(--bg-base))',
            overflowX: 'auto',
          }}
        >
          {PALETTE_TABS.map((tab) => {
            const isSelected = activeTab === tab.id;
            const count = tabCounts[tab.id];
            const showCount = hasQuery && count > 0;

            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setActiveTab(tab.id);
                  inputRef.current?.focus();
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  fontSize: '0.76rem',
                  fontWeight: isSelected ? 600 : 500,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  transition: 'background-color 140ms ease, color 140ms ease, border-color 140ms ease',
                  background: isSelected ? 'var(--color-primary-dim)' : 'transparent',
                  color: isSelected ? 'var(--color-primary)' : 'var(--text-secondary)',
                  border: isSelected
                    ? '1px solid var(--color-primary-border, var(--color-primary))'
                    : '1px solid transparent',
                }}
              >
                <span>{isEn ? tab.labelEn : tab.labelJa}</span>
                {showCount && (
                  <span
                    style={{
                      fontSize: '0.68rem',
                      fontFamily: 'var(--font-mono)',
                      padding: '0 5px',
                      borderRadius: '999px',
                      background: isSelected
                        ? 'var(--color-primary)'
                        : 'var(--bg-surface)',
                      color: isSelected
                        ? 'var(--text-inverse, #FFFFFF)'
                        : 'var(--text-secondary)',
                      border: isSelected ? 'none' : '1px solid var(--border-default)',
                    }}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Results List */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '8px 10px 10px',
            minHeight: '220px',
          }}
        >
          {errorMsg && (
            <div
              style={{
                padding: '12px 14px',
                margin: '6px 4px',
                borderRadius: '8px',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-canvas, var(--bg-base))',
                color: 'var(--color-danger, #DC2626)',
                fontSize: '0.84rem',
              }}
            >
              {errorMsg}
            </div>
          )}

          {!errorMsg && sections.length === 0 && (
            <div
              style={{
                padding: '38px 20px',
                textAlign: 'center',
                color: 'var(--text-secondary)',
              }}
            >
              {!hasQuery ? (
                <>
                  <Dna
                    size={28}
                    style={{ margin: '0 auto 10px', color: 'var(--color-primary)', opacity: 0.75 }}
                  />
                  <div
                    style={{
                      fontSize: '0.9rem',
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                      marginBottom: '4px',
                    }}
                  >
                    {activeTab === 'sequences'
                      ? isEn
                        ? 'Search Sequences, Plasmids & Primers'
                        : '塩基配列・プラスミド・プライマーを検索'
                      : isEn
                      ? 'Type a keyword to search this category'
                      : 'キーワードを入力してこのカテゴリを検索'}
                  </div>
                  <div style={{ fontSize: '0.78rem', maxWidth: '460px', margin: '0 auto' }}>
                    {activeTab === 'sequences'
                      ? isEn
                        ? "Paste ≥6 nt of DNA (auto-scans both 5'→3' Forward and 3'→5' Reverse-Complement across sequences & Primer DBs) or ≥4 aa peptide."
                        : '6塩基以上のDNA配列（登録配列・カスタムDBの順鎖 5\'→3\' および逆相補鎖 3\'→5\' を自動スキャン）や4残基以上のペプチド、遺伝子名を入力してください。'
                      : isEn
                      ? 'Results update live as you type.'
                      : '入力するとリアルタイムに検索結果が表示されます。'}
                  </div>
                </>
              ) : loading ? (
                <div style={{ fontSize: '0.85rem' }}>
                  {isEn ? 'Searching workspace...' : 'ワークスペース内を検索中...'}
                </div>
              ) : (
                <>
                  <div
                    style={{
                      fontSize: '0.9rem',
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                      marginBottom: '4px',
                    }}
                  >
                    {isEn
                      ? `No matches found for "${query.trim()}"`
                      : `「${query.trim()}」に一致する項目は見つかりませんでした`}
                  </div>
                  <div style={{ fontSize: '0.78rem' }}>
                    {activeTab !== 'all'
                      ? isEn
                        ? 'Try switching to the "All" tab or adjusting your search terms.'
                        : '「すべて」タブに切り替えるか、別のキーワード・部分配列でお試しください。'
                      : isEn
                      ? 'Try searching by title, reagent name, DOI, tag, or ≥6 bp DNA subsequence.'
                      : 'タイトル・試薬名・DOI・タグ、または6塩基以上のDNA部分配列でお試しください。'}
                  </div>
                </>
              )}
            </div>
          )}

          {sections.map((section) => (
            <div key={section.id} style={{ marginBottom: '10px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '4px 8px 5px',
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  letterSpacing: '0.03em',
                  textTransform: 'uppercase',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>{section.title}</span>
                {section.rightAction === 'clear-recent' && (
                  <button
                    type="button"
                    onClick={clearAllRecentSearches}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-secondary)',
                      fontSize: '0.72rem',
                      cursor: 'pointer',
                      padding: '1px 4px',
                      borderRadius: '4px',
                    }}
                  >
                    {isEn ? 'Clear' : '履歴をクリア'}
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {section.items.map(({ action, flatIndex }) => {
                  const isActive = flatIndex === activeIndex;

                  if (action.kind === 'recent') {
                    return (
                      <button
                        key={action.key}
                        ref={(el) => {
                          itemRefs.current[flatIndex] = el;
                        }}
                        type="button"
                        onMouseEnter={() => setActiveIndex(flatIndex)}
                        onClick={() => executeItem(action)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: isActive
                            ? '1px solid var(--color-primary-border, var(--border-default))'
                            : '1px solid transparent',
                          background: isActive ? 'var(--color-primary-dim)' : 'transparent',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          textAlign: 'left',
                          fontFamily: 'inherit',
                        }}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '9px',
                            minWidth: 0,
                          }}
                        >
                          <History
                            size={15}
                            style={{
                              color: isActive ? 'var(--color-primary)' : 'var(--text-secondary)',
                              flexShrink: 0,
                            }}
                          />
                          <span
                            style={{
                              fontSize: '0.86rem',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {action.query}
                          </span>
                        </span>
                        <span
                          role="button"
                          tabIndex={-1}
                          title={isEn ? 'Remove from history' : '履歴から削除'}
                          onClick={(e) => removeRecentSearch(action.query, e)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '2px 4px',
                            borderRadius: '4px',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <X size={13} />
                        </span>
                      </button>
                    );
                  }

                  if (action.kind === 'nav') {
                    const PageIcon = action.page.icon;
                    const pageTitle = isEn ? action.page.titleEn : action.page.titleJa;
                    const pageSub = isEn ? action.page.subtitleEn : action.page.subtitleJa;

                    return (
                      <button
                        key={action.key}
                        ref={(el) => {
                          itemRefs.current[flatIndex] = el;
                        }}
                        type="button"
                        onMouseEnter={() => setActiveIndex(flatIndex)}
                        onClick={() => executeItem(action)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: isActive
                            ? '1px solid var(--color-primary-border, var(--border-default))'
                            : '1px solid transparent',
                          background: isActive ? 'var(--color-primary-dim)' : 'transparent',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          textAlign: 'left',
                          fontFamily: 'inherit',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            minWidth: 0,
                            flex: 1,
                          }}
                        >
                          <div
                            style={{
                              width: '30px',
                              height: '30px',
                              borderRadius: '7px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                              background: isActive
                                ? 'var(--color-primary)'
                                : 'var(--bg-canvas, var(--bg-base))',
                              color: isActive
                                ? 'var(--text-inverse, #FFFFFF)'
                                : 'var(--color-primary)',
                              border: isActive ? 'none' : '1px solid var(--border-default)',
                            }}
                          >
                            <PageIcon size={16} />
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                fontSize: '0.875rem',
                                fontWeight: 600,
                                color: 'var(--text-primary)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {hasQuery ? renderHighlightedText(pageTitle, query) : pageTitle}
                            </div>
                            <div
                              style={{
                                fontSize: '0.75rem',
                                color: 'var(--text-secondary)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {hasQuery ? renderHighlightedText(pageSub, query) : pageSub}
                            </div>
                          </div>
                        </div>

                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '0.72rem',
                            color: isActive ? 'var(--color-primary)' : 'var(--text-secondary)',
                            flexShrink: 0,
                          }}
                        >
                          <span>{isEn ? 'Go' : '移動'}</span>
                          <ChevronRight size={14} />
                        </span>
                      </button>
                    );
                  }

                  // Search Result Row
                  const res = action.result;
                  const { label: catLabel, Icon: CatIcon } = getCategoryMeta(res.category, isEn);
                  const isBioSubseq = Boolean(res.meta?.isSubsequenceMatch);
                  const matchedSubseq =
                    typeof res.meta?.matchedSubseq === 'string'
                      ? res.meta.matchedSubseq
                      : undefined;

                  return (
                    <button
                      key={action.key}
                      ref={(el) => {
                        itemRefs.current[flatIndex] = el;
                      }}
                      type="button"
                      onMouseEnter={() => setActiveIndex(flatIndex)}
                      onClick={() => executeItem(action)}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: '10px',
                        width: '100%',
                        padding: '9px 10px',
                        borderRadius: '8px',
                        border: isActive
                          ? '1px solid var(--color-primary-border, var(--border-default))'
                          : '1px solid transparent',
                        background: isActive ? 'var(--color-primary-dim)' : 'transparent',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        textAlign: 'left',
                        fontFamily: 'inherit',
                      }}
                    >
                      <div
                        style={{
                          width: '30px',
                          height: '30px',
                          marginTop: '2px',
                          borderRadius: '7px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          background: isActive
                            ? 'var(--color-primary)'
                            : 'var(--bg-canvas, var(--bg-base))',
                          color: isActive
                            ? 'var(--text-inverse, #FFFFFF)'
                            : 'var(--color-primary)',
                          border: isActive ? 'none' : '1px solid var(--border-default)',
                        }}
                      >
                        {isBioSubseq ? <Dna size={16} /> : <CatIcon size={16} />}
                      </div>

                      <div style={{ minWidth: 0, flex: 1 }}>
                        {/* Title + Badges */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '6px',
                          }}
                        >
                          <span
                            style={{
                              fontSize: '0.88rem',
                              fontWeight: 600,
                              color: 'var(--text-primary)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: '100%',
                            }}
                          >
                            {renderHighlightedText(res.title, query)}
                          </span>

                          <span
                            style={{
                              fontSize: '0.68rem',
                              fontWeight: 600,
                              padding: '1px 6px',
                              borderRadius: '4px',
                              background: 'var(--bg-canvas, var(--bg-base))',
                              color: 'var(--text-secondary)',
                              border: '1px solid var(--border-default)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {catLabel}
                          </span>

                          {isBioSubseq && res.badge && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '0.7rem',
                                fontWeight: 600,
                                fontFamily: 'var(--font-mono)',
                                padding: '1px 7px',
                                borderRadius: '999px',
                                background: 'var(--color-primary-dim)',
                                color: 'var(--color-primary)',
                                border:
                                  '1px solid var(--color-primary-border, var(--color-primary))',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <Dna size={11} />
                              {res.badge}
                            </span>
                          )}

                          {!isBioSubseq && res.badge && (
                            <span
                              style={{
                                fontSize: '0.68rem',
                                fontFamily: 'var(--font-mono)',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                background: 'var(--bg-canvas, var(--bg-base))',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--border-default)',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {res.badge}
                            </span>
                          )}
                        </div>

                        {/* Subtitle */}
                        {res.subtitle && (
                          <div
                            style={{
                              fontSize: '0.75rem',
                              color: 'var(--text-secondary)',
                              marginTop: '1px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {renderHighlightedText(res.subtitle, query)}
                          </div>
                        )}

                        {/* Context / Sequence Snippet */}
                        {res.snippet && (
                          <div
                            style={{
                              fontSize: '0.76rem',
                              fontFamily: isBioSubseq ? 'var(--font-mono)' : 'inherit',
                              color: 'var(--text-secondary)',
                              marginTop: '3px',
                              lineHeight: 1.4,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {renderHighlightedText(res.snippet, query, matchedSubseq)}
                          </div>
                        )}
                      </div>

                      <ChevronRight
                        size={15}
                        style={{
                          marginTop: '8px',
                          color: isActive ? 'var(--color-primary)' : 'var(--text-secondary)',
                          opacity: isActive ? 1 : 0.55,
                          flexShrink: 0,
                        }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Footer Keyboard Hints */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '8px 16px',
            borderTop: '1px solid var(--border-default)',
            background: 'var(--bg-canvas, var(--bg-base))',
            fontSize: '0.73rem',
            color: 'var(--text-secondary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <kbd
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.68rem',
                  padding: '1px 5px',
                  borderRadius: '4px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-default)',
                }}
              >
                ↑↓
              </kbd>
              <span>{isEn ? 'Select' : '選択'}</span>
            </span>

            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <kbd
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.68rem',
                  padding: '1px 5px',
                  borderRadius: '4px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-default)',
                }}
              >
                Enter
              </kbd>
              <span>{isEn ? 'Open' : '開く'}</span>
            </span>

            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <kbd
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.68rem',
                  padding: '1px 5px',
                  borderRadius: '4px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-default)',
                }}
              >
                Esc
              </kbd>
              <span>{isEn ? 'Close' : '閉じる'}</span>
            </span>
          </div>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              color: 'var(--text-secondary)',
            }}
          >
            <Dna size={12} style={{ color: 'var(--color-primary)' }} />
            <span>
              {isEn
                ? "Auto-matches 5'→3' & RevComp DNA (≥6 bp)"
                : "6bp以上のDNA配列で順鎖・逆相補鎖を自動照合"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
