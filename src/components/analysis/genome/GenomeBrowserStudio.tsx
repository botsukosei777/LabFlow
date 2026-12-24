import React, { useState, useEffect, useRef, useContext, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  FolderOpen,
  Upload,
  Dna,
  Search,
  Bookmark,
  BookmarkPlus,
  Save,
  Trash2,
  Download,
  Image as ImageIcon,
  BookOpen,
  Sparkles,
  Plus,
  ChevronRight,
  ChevronLeft,
  ArrowUp,
  HardDrive,
  FileCode2,
  Layers,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  LocateFixed,
  ArrowLeftRight,
} from 'lucide-react';
import { api } from '../../../api/client';
import { ToastContext } from '../../../App';
import { NcbiBlastModal } from '../sequence/NcbiBlastModal';
import { BamConsensusModal, type ConsensusRegionSeed } from './BamConsensusModal';
import { LocalGff3MapperModal } from './LocalGff3MapperModal';
import {
  buildInMemoryFaiFile,
  buildPaddedFeatureLocus,
  createSampleGenomeBundle,
  formatBytes,
  pairDroppedGenomeFiles,
  parseFaiFileObject,
  parseGffFeaturesFromFile,
  parseLocusString,
  type GenomeBookmark,
  type GenomeContig,
  type GffFeatureItem,
  type LocalRegisteredFile,
  type SavedGenomeSession,
} from './genomeHelpers';

interface ActiveTrackEntry {
  id: string;
  name: string;
  kind: string;
  format: string;
  source: 'local_path' | 'dropped_file' | 'demo';
  filePath?: string;
  indexPath?: string | null;
  indexKind?: string | null;
  size?: number;
}

interface ActiveReferenceState {
  mode: 'local_path' | 'dropped_file' | 'preset' | 'demo';
  name: string;
  presetId?: string;
  filePath?: string;
  indexPath?: string | null;
  gziPath?: string | null;
  size?: number;
  contigs: GenomeContig[];
  demoRawSequence?: string;
  droppedFastaFile?: File;
}

interface BrowseDirResponse {
  currentDir: string;
  parentDir: string | null;
  shortcuts: Array<{ label: string; path: string }>;
  drives: Array<{ name: string; path: string }>;
  folders: Array<{ name: string; path: string }>;
  files: Array<{
    name: string;
    filePath: string;
    size: number;
    mtime: string;
    kind: 'fasta' | 'alignment' | 'variant' | 'annotation' | 'wig' | 'other';
    format: string;
    compressed: boolean;
    indexPath: string | null;
    indexKind: 'fai' | 'bai' | 'csi' | 'tbi' | 'crai' | 'idx' | null;
    gziPath: string | null;
    needsFaiIndex: boolean;
  }>;
}

const HOSTED_GENOME_PRESETS: Array<{
  id: string;
  labelJa: string;
  labelEn: string;
  defaultLocus: string;
  reference: Record<string, any>;
}> = [
  {
    id: 'tair10',
    labelJa: 'シロイヌナズナ (TAIR10 — オンライン)',
    labelEn: 'Arabidopsis (TAIR10 — Online)',
    defaultLocus: 'NC_003070.9:1-50000',
    reference: {
      id: 'tair10',
      name: 'A. thaliana (TAIR 10)',
      twoBitURL: 'https://hgdownload.soe.ucsc.edu/hubs/GCF/000/001/735/GCF_000001735.3/GCF_000001735.3.2bit',
      nameSet: 'ucsc',
      wholeGenomeView: true,
      aliasURL: 'https://hgdownload.soe.ucsc.edu/hubs/GCF/000/001/735/GCF_000001735.3/GCF_000001735.3.chromAlias.txt',
      chromSizesURL: 'https://hgdownload.soe.ucsc.edu/hubs/GCF/000/001/735/GCF_000001735.3/GCF_000001735.3.chrom.sizes.txt',
      chromosomeOrder: ['NC_003070.9', 'NC_003071.7', 'NC_003074.8', 'NC_003075.7', 'NC_003076.8'],
      tracks: [
        {
          id: 'ncbiRefSeq',
          name: 'RefSeq Genes (TAIR10)',
          url: 'https://hgdownload.soe.ucsc.edu/hubs/GCF/000/001/735/GCF_000001735.3/bbi/GCF_000001735.3_TAIR10.ncbiRefSeq.bb',
          format: 'biggenepred',
          displayMode: 'EXPANDED',
          color: '#0D9488',
          labelField: 'geneName2',
          order: 100000,
        },
      ],
    },
  },
  {
    id: 'hg38',
    labelJa: 'ヒト (GRCh38 / hg38 — オンライン)',
    labelEn: 'Human (GRCh38 / hg38 — Online)',
    defaultLocus: 'chr1:10000-80000',
    reference: {
      id: 'hg38',
      name: 'Human (GRCh38/hg38)',
      twoBitURL: 'https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/hg38.2bit',
      wholeGenomeView: true,
      chromSizesURL: 'https://igv.org/genomes/data/hg38/hg38.chrom.sizes',
      aliasURL: 'https://igv.org/data/hg38/hg38_alias.tab',
      chromosomeOrder: 'chr1,chr2,chr3,chr4,chr5,chr6,chr7,chr8,chr9,chr10,chr11,chr12,chr13,chr14,chr15,chr16,chr17,chr18,chr19,chr20,chr21,chr22,chrX,chrY',
      tracks: [
        {
          id: 'refseqAll',
          name: 'RefSeq Genes (hg38)',
          url: 'https://hgdownload.soe.ucsc.edu/goldenPath/hg38/database/ncbiRefSeq.txt.gz',
          indexed: false,
          format: 'refgene',
          order: 100000,
        },
      ],
    },
  },
  {
    id: 'mm39',
    labelJa: 'マウス (GRCm39 / mm39 — オンライン)',
    labelEn: 'Mouse (GRCm39 / mm39 — Online)',
    defaultLocus: 'chr1:3000000-3100000',
    reference: {
      id: 'mm39',
      name: 'Mouse (GRCm39/mm39)',
      twoBitURL: 'https://hgdownload.soe.ucsc.edu/goldenPath/mm39/bigZips/mm39.2bit',
      wholeGenomeView: true,
      chromSizesURL: 'https://hgdownload.soe.ucsc.edu/goldenPath/mm39/bigZips/mm39.chrom.sizes',
      aliasURL: 'https://hgdownload.soe.ucsc.edu/goldenPath/mm39/bigZips/mm39.chromAlias.txt',
      chromosomeOrder: ['chr1', 'chr2', 'chr3', 'chr4', 'chr5', 'chr6', 'chr7', 'chr8', 'chr9', 'chr10', 'chr11', 'chr12', 'chr13', 'chr14', 'chr15', 'chr16', 'chr17', 'chr18', 'chr19', 'chrX', 'chrY'],
      tracks: [
        {
          id: 'refseqCurated',
          name: 'RefSeq Curated (mm39)',
          url: 'https://hgdownload.soe.ucsc.edu/goldenPath/mm39/database/ncbiRefSeqCurated.txt.gz',
          indexed: false,
          format: 'refgene',
          displayMode: 'COLLAPSED',
          order: 100000,
        },
      ],
    },
  },
  {
    id: 'sacCer3',
    labelJa: '出芽酵母 (sacCer3 — オンライン)',
    labelEn: 'Yeast (sacCer3 — Online)',
    defaultLocus: 'chrI:1-40000',
    reference: {
      id: 'sacCer3',
      name: 'S. cerevisiae (sacCer3)',
      twoBitURL: 'https://hgdownload.soe.ucsc.edu/hubs/GCF/000/146/045/GCF_000146045.2/GCF_000146045.2.2bit',
      twoBitBptURL: 'https://hgdownload.soe.ucsc.edu/hubs/GCF/000/146/045/GCF_000146045.2/GCF_000146045.2.2bit.bpt',
      nameSet: 'ucsc',
      wholeGenomeView: true,
      chromSizesURL: 'https://hgdownload.soe.ucsc.edu/hubs/GCF/000/146/045/GCF_000146045.2/GCF_000146045.2.chrom.sizes.txt',
      chromosomeOrder: ['chrI', 'chrII', 'chrIII', 'chrIV', 'chrV', 'chrVI', 'chrVII', 'chrVIII', 'chrIX', 'chrX', 'chrXI', 'chrXII', 'chrXIII', 'chrXIV', 'chrXV', 'chrXVI'],
      tracks: [
        {
          id: 'refseqAll',
          name: 'RefSeq Genes (sacCer3)',
          url: 'https://hgdownload.soe.ucsc.edu/goldenPath/sacCer3/database/ncbiRefSeq.txt.gz',
          indexed: false,
          format: 'refgene',
          displayMode: 'COLLAPSED',
          order: 100000,
        },
      ],
    },
  },
];

const ANNOTATION_TRACK_COLORS = [
  '#0D9488', // teal
  '#D97706', // amber
  '#7C3AED', // violet
  '#DB2777', // pink
  '#2563EB', // blue
  '#059669', // emerald
  '#EA580C', // orange
  '#0891B2', // cyan
];

function getAuthHeaders(): Record<string, string> | undefined {
  const token = localStorage.getItem('labflow_token');
  return token ? { Authorization: `Bearer ${token}` } : undefined;
}

function kindBadgeStyle(kind: string): { label: string; cls: string } {
  switch (kind) {
    case 'fasta':
      return { label: 'FASTA', cls: 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200' };
    case 'alignment':
      return { label: 'BAM/CRAM', cls: 'bg-sky-500/20 border-sky-400/40 text-sky-200' };
    case 'variant':
      return { label: 'VCF', cls: 'bg-rose-500/20 border-rose-400/40 text-rose-200' };
    case 'annotation':
      return { label: 'GFF/BED', cls: 'bg-amber-500/20 border-amber-400/40 text-amber-200' };
    case 'wig':
      return { label: 'WIG/BW', cls: 'bg-violet-500/20 border-violet-400/40 text-violet-200' };
    default:
      return { label: kind.toUpperCase(), cls: 'bg-white/10 border-white/20 text-gray-300' };
  }
}

export default function GenomeBrowserStudio() {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const navigate = useNavigate();
  const { addToast } = useContext(ToastContext);

  const igvContainerRef = useRef<HTMLDivElement | null>(null);
  const igvBrowserRef = useRef<any>(null);
  const igvModuleRef = useRef<any>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [browserReady, setBrowserReady] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState<string>('');
  const sessionLoadingRef = useRef(false);
  const [activeReference, setActiveReference] = useState<ActiveReferenceState | null>(null);
  const [activeTracks, setActiveTracks] = useState<ActiveTrackEntry[]>([]);
  const [currentLocus, setCurrentLocus] = useState<string>('');
  const [locusInput, setLocusInput] = useState<string>('');
  const [bookmarks, setBookmarks] = useState<GenomeBookmark[]>([]);
  const [bookmarkLabel, setBookmarkLabel] = useState<string>('');
  const [dragActive, setDragActive] = useState(false);

  // Local folder browser modal state
  const [browseOpen, setBrowseOpen] = useState(false);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseData, setBrowseData] = useState<BrowseDirResponse | null>(null);
  const [browsePathInput, setBrowsePathInput] = useState('');
  const [directFilePath, setDirectFilePath] = useState('');
  const [buildingFaiPath, setBuildingFaiPath] = useState<string | null>(null);

  // Saved sessions state
  const [sessions, setSessions] = useState<SavedGenomeSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [sessionNameInput, setSessionNameInput] = useState('');
  const [savingSession, setSavingSession] = useState(false);

  // Sequence strand & 6-frame translation display state
  const [showReverseStrand, setShowReverseStrand] = useState(true);
  const [showAaTranslation, setShowAaTranslation] = useState(true);

  // GFF3 / GTF / BED 1-click jump feature navigator state
  const [gffFeatures, setGffFeatures] = useState<GffFeatureItem[]>([]);
  const [gffFilter, setGffFilter] = useState('');
  const [gffTrackFilter, setGffTrackFilter] = useState<string>('all');
  const [gffLoading, setGffLoading] = useState(false);
  const [gffTruncated, setGffTruncated] = useState(false);
  const [activeGffIndex, setActiveGffIndex] = useState<number>(-1);
  const [selectedGffIds, setSelectedGffIds] = useState<Set<string>>(new Set());

  // LabFlow integration states (extract DNA / BLAST / BAM Consensus / Local GFF3 Mapper / Notebook snapshot)
  const [extractingLocus, setExtractingLocus] = useState(false);
  const [savingSnapshotToNote, setSavingSnapshotToNote] = useState(false);
  const [gff3MapperOpen, setGff3MapperOpen] = useState(false);
  const [blastModalState, setBlastModalState] = useState<{
    open: boolean;
    sequence: string;
    program?: 'blastn' | 'blastp' | 'blastx';
    label: string;
  }>({ open: false, sequence: '', program: 'blastn', label: '' });
  const [consensusModalState, setConsensusModalState] = useState<{
    open: boolean;
    chr: string;
    start: number;
    end: number;
    strand: 1 | -1;
    label: string;
    featureId?: string;
    regions?: ConsensusRegionSeed[];
  }>({ open: false, chr: '', start: 1, end: 1, strand: 1, label: '' });

  const loadIgvModule = useCallback(async () => {
    if (!igvModuleRef.current) {
      const mod = await import('igv');
      igvModuleRef.current = mod.default || mod;
    }
    return igvModuleRef.current;
  }, []);

  const destroyExistingBrowser = useCallback(() => {
    if (igvBrowserRef.current && igvModuleRef.current) {
      try {
        igvModuleRef.current.removeBrowser(igvBrowserRef.current);
      } catch {
        // ignore cleanup error
      }
      igvBrowserRef.current = null;
    }
    if (igvContainerRef.current) {
      igvContainerRef.current.innerHTML = '';
    }
    setBrowserReady(false);
  }, []);

  useEffect(() => {
    return () => destroyExistingBrowser();
  }, [destroyExistingBrowser]);

  // Fetch saved sessions on mount
  const loadSavedSessions = useCallback(async () => {
    try {
      const list = await api.get<SavedGenomeSession[]>('/genome-browser/sessions');
      setSessions(Array.isArray(list) ? list : []);
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    void loadSavedSessions();
  }, [loadSavedSessions]);

  // Initialize IGV browser instance with a given config
  const initBrowser = useCallback(
    async (
      igvConfig: Record<string, any>,
      nextRef: ActiveReferenceState,
      initialTracks: ActiveTrackEntry[] = [],
      options?: { keepInitializing?: boolean }
    ) => {
      if (!igvContainerRef.current) return null;
      setInitializing(true);
      destroyExistingBrowser();
      try {
        // Wait a frame if layout hasn't settled yet so IGV never measures width === 0 (which yields negative bpPerPixel!)
        if (igvContainerRef.current.getBoundingClientRect().width < 200) {
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        }

        const igv = await loadIgvModule();
        const seqTracks: Record<string, any>[] = [
          {
            id: 'sequence_fwd',
            name: 'Forward (+ / 3-frame)',
            type: 'sequence',
            order: Number.MIN_SAFE_INTEGER,
            reversed: false,
            frameTranslate: showAaTranslation,
            removable: false,
          },
        ];
        if (showReverseStrand) {
          seqTracks.push({
            id: 'sequence_rev',
            name: 'Reverse (- / 3-frame)',
            type: 'sequence',
            order: Number.MIN_SAFE_INTEGER + 1,
            reversed: true,
            frameTranslate: showAaTranslation,
            removable: false,
          });
        }
        const mergedTracks = [...seqTracks, ...(Array.isArray(igvConfig.tracks) ? igvConfig.tracks : [])];
        const browser = await igv.createBrowser(igvContainerRef.current, {
          showNavigation: true,
          showRuler: true,
          showCenterGuide: true,
          showCursorTrackingGuide: true,
          showIdeogram: false,
          loadDefaultGenomes: false,
          ...igvConfig,
          tracks: mergedTracks,
        });

        // Safety guard: if any referenceFrame ended up with invalid/non-positive bpPerPixel, recompute from live viewport width
        const hasBadBpp =
          Array.isArray(browser?.referenceFrameList) &&
          browser.referenceFrameList.some(
            (rf: any) => !Number.isFinite(rf?.bpPerPixel) || rf.bpPerPixel <= 0
          );
        if (hasBadBpp && typeof browser.visibilityChange === 'function') {
          await browser.visibilityChange();
        }

        igvBrowserRef.current = browser;
        setActiveReference(nextRef);
        setActiveTracks(initialTracks);
        setGffFeatures([]);
        setGffTrackFilter('all');
        setActiveGffIndex(-1);
        setGffTruncated(false);
        setSelectedGffIds(new Set());
        setBrowserReady(true);

        const syncLocus = (refFrames?: any) => {
          try {
            if (Array.isArray(refFrames) && refFrames.length > 0) {
              const rf = refFrames[0];
              if (rf?.chr && Number.isFinite(rf.start) && Number.isFinite(rf.end) && rf.end > rf.start) {
                const loc = `${rf.chr}:${Math.max(1, Math.round(rf.start) + 1).toLocaleString()}-${Math.round(rf.end).toLocaleString()}`;
                setCurrentLocus(loc);
                setLocusInput(loc);
                return;
              }
            }
            const raw = browser.currentLoci?.();
            const first = Array.isArray(raw) ? raw[0] : raw;
            if (typeof first === 'string' && first) {
              setCurrentLocus(first);
              setLocusInput(first);
            }
          } catch {
            // ignore
          }
        };

        syncLocus(browser.referenceFrameList);
        browser.on?.('locuschange', (frameList: any) => syncLocus(frameList));
        return browser;
      } catch (err: any) {
        console.error('[GenomeBrowser] init error:', err);
        addToast(
          'error',
          err?.message ||
            (isEn ? 'Failed to initialize IGV Genome Browser' : 'ゲノムビューアの初期化に失敗しました')
        );
        return null;
      } finally {
        if (!options?.keepInitializing) {
          setInitializing(false);
          setLoadingMessage('');
        }
      }
    },
    [addToast, destroyExistingBrowser, isEn, loadIgvModule, showAaTranslation, showReverseStrand]
  );

  // Keep IGV viewport width synced when toggling the left sidebar
  useEffect(() => {
    if (!browserReady || !igvBrowserRef.current) return;
    const t = window.setTimeout(() => {
      try {
        void igvBrowserRef.current?.visibilityChange?.();
      } catch {
        // ignore
      }
    }, 80);
    return () => window.clearTimeout(t);
  }, [sidebarOpen, browserReady]);

  // Toggle 3-frame AA translation on all sequence tracks (Forward + Reverse)
  const handleToggleAaTranslation = useCallback(() => {
    const next = !showAaTranslation;
    setShowAaTranslation(next);
    const browser = igvBrowserRef.current;
    if (!browser) return;
    const translatedHeight = 115;
    const defaultHeight = 25;
    try {
      const views = browser.trackViews || [];
      for (const tv of views) {
        const trk = tv?.track;
        if (trk && trk.type === 'sequence') {
          trk.frameTranslate = next;
          const h = next ? translatedHeight : defaultHeight;
          if (Array.isArray(tv.viewports)) {
            for (const vp of tv.viewports) {
              vp.setContentHeight?.(h);
            }
          }
          tv.setTrackHeight?.(h);
          tv.repaintViews?.();
        }
      }
    } catch {
      // ignore repaint errors
    }
  }, [showAaTranslation]);

  // Toggle Reverse (-) strand sequence track on/off
  const handleToggleReverseStrand = useCallback(async () => {
    const next = !showReverseStrand;
    setShowReverseStrand(next);
    const browser = igvBrowserRef.current;
    if (!browser) return;
    try {
      if (next) {
        const exists = (browser.trackViews || []).some((tv: any) => tv?.track?.id === 'sequence_rev');
        if (!exists) {
          await browser.loadTrack({
            id: 'sequence_rev',
            name: 'Reverse (- / 3-frame)',
            type: 'sequence',
            order: Number.MIN_SAFE_INTEGER + 1,
            reversed: true,
            frameTranslate: showAaTranslation,
            removable: false,
          });
        }
      } else {
        const revTv = (browser.trackViews || []).find((tv: any) => tv?.track?.id === 'sequence_rev');
        if (revTv?.track) {
          browser.removeTrack(revTv.track);
        }
      }
    } catch {
      // ignore
    }
  }, [showAaTranslation, showReverseStrand]);

  // Load GFF3 / GTF / BED features from local disk via backend streaming endpoint
  const loadLocalGffFeatures = useCallback(
    async (filePath: string, trackName: string, query = '') => {
      setGffLoading(true);
      try {
        const res = await api.post<{ features: GffFeatureItem[]; truncated: boolean }>(
          '/genome-browser/gff-features',
          { filePath, query, limit: 300 }
        );
        const list = Array.isArray(res?.features) ? res.features : [];
        setGffFeatures(prev => {
          const others = prev.filter(f => f.trackName !== trackName);
          return [...others, ...list];
        });
        setGffTruncated(Boolean(res?.truncated));
      } catch {
        // non-fatal
      } finally {
        setGffLoading(false);
      }
    },
    []
  );

  // Build igv.js track config from a LocalRegisteredFile
  const buildLocalTrackConfig = (info: LocalRegisteredFile, annotationIdx = 0) => {
    const headers = getAuthHeaders();
    const trackType =
      info.kind === 'alignment'
        ? 'alignment'
        : info.kind === 'variant'
        ? 'variant'
        : info.kind === 'wig'
        ? 'wig'
        : 'annotation';
    const cfg: Record<string, any> = {
      name: info.name,
      type: trackType,
      format: info.format,
      url: info.streamUrl,
      headers,
    };
    if (info.indexStreamUrl) {
      cfg.indexURL = info.indexStreamUrl;
    } else if (!info.compressed && (trackType === 'variant' || trackType === 'annotation' || trackType === 'wig')) {
      cfg.indexed = false;
    }
    if (trackType === 'alignment') {
      cfg.height = 320;
      cfg.displayMode = 'EXPANDED';
      cfg.showAlignments = true;
      cfg.showCoverage = true;
      cfg.visibilityWindow = 200000;
      cfg.colorBy = 'strand';
      cfg.samplingDepth = 200;
      if (!info.indexStreamUrl && info.size <= 50 * 1024 * 1024) {
        cfg.indexed = false;
      }
    } else if (trackType === 'variant') {
      cfg.displayMode = 'EXPANDED';
      cfg.height = 140;
    } else if (trackType === 'annotation') {
      cfg.displayMode = 'EXPANDED';
      cfg.height = 120;
      cfg.color = ANNOTATION_TRACK_COLORS[annotationIdx % ANNOTATION_TRACK_COLORS.length];
    }
    return cfg;
  };

  // Load local FASTA from disk as Reference Genome (auto-building .fai if needed)
  const openLocalFastaAsReference = async (filePath: string, initialLocus?: string) => {
    setInitializing(true);
    try {
      let info = await api.post<LocalRegisteredFile>('/genome-browser/register', { filePath });
      if (info.needsFaiIndex) {
        addToast(
          'info',
          isEn
            ? `Generating .fai index for ${info.name} (streaming)...`
            : `${info.name} の .fai インデックスを自動生成中...`
        );
        info = await api.post<LocalRegisteredFile>('/genome-browser/build-fai', { filePath });
      }
      if (!info.indexStreamUrl) {
        addToast(
          'error',
          isEn
            ? `Index (.fai) is required for ${info.name}. For .fa.gz files, create .fai and .gzi via samtools faidx.`
            : `${info.name} には .fai インデックスが必要です（.fa.gz の場合は samtools faidx で .fai と .gzi を作成してください）。`
        );
        setInitializing(false);
        return;
      }

      const firstContig = info.contigs[0];
      const defaultLoc =
        initialLocus ||
        (firstContig
          ? `${firstContig.name}:1-${Math.min(firstContig.length, 20000)}`
          : undefined);

      const referenceConfig: Record<string, any> = {
        id: info.name,
        name: info.name,
        fastaURL: info.streamUrl,
        indexURL: info.indexStreamUrl,
        headers: getAuthHeaders(),
      };
      if (info.gziStreamUrl) {
        referenceConfig.compressedIndexURL = info.gziStreamUrl;
      }

      await initBrowser(
        {
          reference: referenceConfig,
          locus: defaultLoc,
        },
        {
          mode: 'local_path',
          name: info.name,
          filePath: info.filePath,
          indexPath: info.indexPath,
          gziPath: info.gziPath,
          size: info.size,
          contigs: info.contigs,
        },
        []
      );

      addToast(
        'success',
        isEn
          ? `Loaded reference genome "${info.name}" (${info.contigs.length} contig(s))`
          : `リファレンスゲノム「${info.name}」を読み込みました（${info.contigs.length} コンティグ）`
      );
      setBrowseOpen(false);
    } catch (err: any) {
      addToast('error', err?.message || (isEn ? 'Failed to open FASTA' : 'FASTA の読み込みに失敗しました'));
      setInitializing(false);
    }
  };

  // Add local disk BAM / VCF / GFF3 / GTF / BED / BigWig track
  const addLocalTrackFromDisk = async (filePath: string) => {
    if (!igvBrowserRef.current) {
      addToast(
        'warning',
        isEn
          ? 'Please load a reference genome (local FASTA or hosted preset) before adding tracks.'
          : '先にリファレンスゲノム（ローカル FASTA または標準ゲノム）を読み込んでください。'
      );
      return;
    }
    try {
      const info = await api.post<LocalRegisteredFile>('/genome-browser/register', { filePath });
      if ((info.format === 'bam' || info.format === 'cram') && !info.indexStreamUrl) {
        if (info.format === 'cram' || info.size > 50 * 1024 * 1024) {
          addToast(
            'error',
            isEn
              ? `Missing index file (.bai / .csi / .crai) next to ${info.name}. Run "samtools index" first.`
              : `${info.name} の横にインデックスファイル（.bai / .csi / .crai）が見つかりません。samtools index で作成してから開いてください。`
          );
          return;
        }
        addToast(
          'info',
          isEn
            ? `No .bai/.csi found for ${info.name} — loading as non-indexed BAM.`
            : `${info.name} の .bai/.csi が見つからないため、非インデックス BAM として読み込みます。`
        );
      }
      if (info.compressed && (info.kind === 'variant' || info.kind === 'annotation') && !info.indexStreamUrl) {
        addToast(
          'error',
          isEn
            ? `Compressed ${info.name} requires a sibling .tbi or .csi index (tabix).`
            : `圧縮ファイル ${info.name} には同フォルダ内の .tbi または .csi インデックスが必要です。`
        );
        return;
      }

      // If exact same filePath is already loaded, remove old IGV track before reloading so it refreshes cleanly;
      // distinct GFF3 filenames/paths are kept in parallel with distinct colors!
      const normNewPath = info.filePath.toLowerCase();
      const existingSamePath = activeTracks.find(
        t => t.source === 'local_path' && t.filePath && t.filePath.toLowerCase() === normNewPath
      );
      if (existingSamePath) {
        try {
          igvBrowserRef.current.removeTrackByName?.(existingSamePath.name);
        } catch {
          // ignore
        }
      }

      // Ensure unique display label if two distinct folders contain same-named GFF3 files
      const hasNameCollision = activeTracks.some(
        t => t.name === info.name && (!t.filePath || t.filePath.toLowerCase() !== normNewPath)
      );
      const displayTrackName = hasNameCollision
        ? `${info.name} (${activeTracks.filter(t => t.name.startsWith(info.name)).length + 1})`
        : info.name;

      const existingAnnotationCount = activeTracks.filter(
        t => t.kind === 'annotation' && (!t.filePath || t.filePath.toLowerCase() !== normNewPath)
      ).length;
      const trackCfg = buildLocalTrackConfig(
        { ...info, name: displayTrackName },
        existingAnnotationCount
      );
      await igvBrowserRef.current.loadTrack(trackCfg);
      setActiveTracks(prev => [
        ...prev.filter(
          t => !(t.source === 'local_path' && t.filePath && t.filePath.toLowerCase() === normNewPath)
        ),
        {
          id: `trk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: displayTrackName,
          kind: info.kind,
          format: info.format,
          source: 'local_path',
          filePath: info.filePath,
          indexPath: info.indexPath,
          indexKind: info.indexKind,
          size: info.size,
        },
      ]);
      if (info.kind === 'annotation') {
        void loadLocalGffFeatures(info.filePath, displayTrackName);
      }
      if (info.kind === 'alignment') {
        const parsed = parseLocusString(currentLocus || locusInput);
        if (parsed && parsed.end - parsed.start > 200000) {
          addToast(
            'info',
            isEn
              ? `Zoom in to <= 200 kb (or click a GFF3 feature) to view individual BAM reads.`
              : `BAM リードを表示するには 200 kb 以内にズームするか、GFF3 領域へ移動してください。`
          );
        }
      }
      addToast(
        'success',
        isEn
          ? `Added track "${info.name}"${info.indexKind ? ` (.${info.indexKind})` : ''}`
          : `トラック「${info.name}」を追加しました${info.indexKind ? `（.${info.indexKind}）` : ''}`
      );
    } catch (err: any) {
      console.error('[GenomeBrowser] addLocalTrack error:', err);
      addToast('error', err?.message || (isEn ? 'Failed to add track' : 'トラックの追加に失敗しました'));
    }
  };

  // Load hosted standard genome preset (TAIR10 / hg38 / mm39 / sacCer3) using self-contained UCSC/IGV reference URLs
  const openHostedPreset = async (presetId: string) => {
    const preset = HOSTED_GENOME_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    setLoadingMessage(
      isEn
        ? `Loading online reference ${preset.reference.name}...`
        : `標準ゲノム ${preset.reference.name} を読み込み中...`
    );
    const browser = await initBrowser(
      {
        reference: preset.reference,
        locus: preset.defaultLocus,
      },
      {
        mode: 'preset',
        name: isEn ? preset.labelEn : preset.labelJa,
        presetId,
        contigs: [],
      },
      []
    );
    if (browser) {
      addToast('success', isEn ? `Loaded reference ${presetId}` : `標準ゲノム ${presetId} を読み込みました`);
    }
  };

  // Load built-in 1-click demo genome (FASTA + GFF3 + VCF + BedGraph RNA-seq)
  const handleLoadDemo = async () => {
    setInitializing(true);
    try {
      const demo = await createSampleGenomeBundle();
      await initBrowser(
        {
          reference: {
            id: 'LabFlow_WheatDemo',
            name: 'LabFlow Wheat Demo (chr1A_demo)',
            fastaURL: demo.fastaFile,
            indexURL: demo.faiFile,
          },
          locus: demo.defaultLocus,
          tracks: [
            {
              name: 'TaREC8_demo Gene Model (GFF3)',
              type: 'annotation',
              format: 'gff3',
              url: demo.gffFile,
              indexed: false,
              displayMode: 'EXPANDED',
              height: 110,
              color: '#0D9488',
            },
            {
              name: 'EMS Mutant Variants (VCF)',
              type: 'variant',
              format: 'vcf',
              url: demo.vcfFile,
              indexed: false,
              displayMode: 'EXPANDED',
              height: 140,
            },
            {
              name: 'Meiotic RNA-seq Coverage (BedGraph)',
              type: 'wig',
              format: 'bedgraph',
              url: demo.bedGraphFile,
              indexed: false,
              height: 85,
              color: '#3B82F6',
            },
          ],
        },
        {
          mode: 'demo',
          name: 'LabFlow_WheatDemo_chr1A.fa (Demo)',
          size: demo.fastaFile.size,
          contigs: demo.contigs,
          demoRawSequence: demo.rawSequence,
        },
        [
          { id: 'demo_gff', name: 'TaREC8_demo Gene Model (GFF3)', kind: 'annotation', format: 'gff3', source: 'demo' },
          { id: 'demo_vcf', name: 'EMS Mutant Variants (VCF)', kind: 'variant', format: 'vcf', source: 'demo' },
          { id: 'demo_bg', name: 'Meiotic RNA-seq Coverage (BedGraph)', kind: 'wig', format: 'bedgraph', source: 'demo' },
        ]
      );
      setBookmarks([
        { id: 'bm_demo_1', label: 'TaREC8 Exon 1 (ATG + Missense SNP)', locus: 'chr1A_demo:850-1300' },
        { id: 'bm_demo_2', label: 'TaREC8 Exon 2 (3bp Deletion)', locus: 'chr1A_demo:1780-2380' },
        { id: 'bm_demo_3', label: 'TaREC8 Exon 3 (Stop-gained EMS SNP)', locus: 'chr1A_demo:3080-3600' },
      ]);
      const demoGffParsed = await parseGffFeaturesFromFile(demo.gffFile, 'TaREC8_demo Gene Model (GFF3)', 'gff3', 200);
      setGffFeatures(demoGffParsed.features);
      setGffTruncated(demoGffParsed.truncated);
      setActiveGffIndex(demoGffParsed.features.length > 0 ? 0 : -1);
      addToast(
        'success',
        isEn
          ? 'Loaded demo genome (FASTA + GFF3 + VCF + RNA-seq Coverage)'
          : 'デモゲノム（FASTA + GFF3 + VCF + RNA-seq カバレッジ）を読み込みました'
      );
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to load demo genome');
      setInitializing(false);
    }
  };

  // Handle dropped / picked browser File objects (zero-copy HTML5 File.slice!)
  const handleDroppedFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const { fastas, tracks } = pairDroppedGenomeFiles(files);
    if (fastas.length === 0 && tracks.length === 0) {
      addToast(
        'warning',
        isEn
          ? 'Supported formats: .fa/.fasta (+ .fai), .bam (+ .bai/.csi), .vcf/.vcf.gz (+ .tbi/.csi), .gff3/.gtf/.bed, .bw/.bedGraph'
          : '対応形式: .fa/.fasta (+ .fai), .bam (+ .bai/.csi), .vcf/.vcf.gz (+ .tbi/.csi), .gff3/.gtf/.bed, .bw/.bedGraph'
      );
      return;
    }

    // 1. If a FASTA was dropped, load it as Reference Genome first
    if (fastas.length > 0) {
      const fEntry = fastas[0]!;
      try {
        let faiFile = fEntry.indexFile;
        let contigs: GenomeContig[] = [];
        if (!faiFile) {
          if (fEntry.compressed) {
            addToast(
              'error',
              isEn
                ? `Please drop ${fEntry.file.name}.fai and .gzi together with compressed FASTA, or open via Local Disk browser.`
                : `圧縮 FASTA には .fai と .gzi を一緒にドロップするか、「ローカルフォルダから開く」をご利用ください。`
            );
            return;
          }
          const built = await buildInMemoryFaiFile(fEntry.file);
          faiFile = built.faiFile;
          contigs = built.contigs;
        } else {
          contigs = await parseFaiFileObject(faiFile);
        }

        const firstContig = contigs[0];
        const defaultLoc = firstContig
          ? `${firstContig.name}:1-${Math.min(firstContig.length, 20000)}`
          : undefined;

        const refCfg: Record<string, any> = {
          id: fEntry.file.name,
          name: fEntry.file.name,
          fastaURL: fEntry.file,
          indexURL: faiFile,
        };
        if (fEntry.gziFile) refCfg.compressedIndexURL = fEntry.gziFile;

        await initBrowser(
          { reference: refCfg, locus: defaultLoc },
          {
            mode: 'dropped_file',
            name: fEntry.file.name,
            size: fEntry.file.size,
            contigs,
            droppedFastaFile: fEntry.file,
          },
          []
        );
        addToast(
          'success',
          isEn
            ? `Loaded local FASTA "${fEntry.file.name}" (${contigs.length} contig(s))`
            : `ローカル FASTA「${fEntry.file.name}」を読み込みました（${contigs.length} コンティグ）`
        );
      } catch (err: any) {
        addToast('error', err?.message || 'Failed to load dropped FASTA');
        return;
      }
    }

    // 2. Load any dropped track files (BAM, VCF, GFF3, GTF, BED, BigWig, BedGraph)
    if (tracks.length > 0) {
      if (!igvBrowserRef.current) {
        addToast(
          'warning',
          isEn
            ? 'Drop a reference FASTA (.fa + .fai) together or choose a standard genome first.'
            : '先にリファレンス FASTA（.fa + .fai）を一緒にドロップするか、標準ゲノムを選択してください。'
        );
        return;
      }

      for (const tr of tracks) {
        if ((tr.format === 'bam' || tr.format === 'cram') && !tr.indexFile) {
          if (tr.format === 'cram' || tr.file.size > 50 * 1024 * 1024) {
            addToast(
              'error',
              isEn
                ? `Drop ${tr.file.name} TOGETHER with its .bai or .csi index file (or use Local Disk Browser for automatic index detection).`
                : `${tr.file.name} は .bai / .csi インデックスと一緒にドロップしてください（ローカルフォルダ参照なら自動検出されます）。`
            );
            continue;
          }
          addToast(
            'info',
            isEn
              ? `No .bai/.csi dropped for ${tr.file.name} — loading as non-indexed BAM.`
              : `${tr.file.name} の .bai/.csi が無いため、非インデックス BAM として読み込みます。`
          );
        }
        if (tr.compressed && (tr.kind === 'variant' || tr.kind === 'annotation') && !tr.indexFile) {
          addToast(
            'error',
            isEn
              ? `Drop ${tr.file.name} together with its .tbi or .csi index file.`
              : `${tr.file.name} は .tbi / .csi インデックスと一緒にドロップしてください。`
          );
          continue;
        }

        try {
          const cfg: Record<string, any> = {
            name: tr.file.name,
            type: tr.kind,
            format: tr.format,
            url: tr.file,
          };
          if (tr.indexFile) {
            cfg.indexURL = tr.indexFile;
          } else if (tr.kind === 'alignment' && tr.format === 'bam' && tr.file.size <= 50 * 1024 * 1024) {
            cfg.indexed = false;
          } else if (!tr.compressed && tr.kind !== 'alignment') {
            cfg.indexed = false;
          }
          if (tr.kind === 'alignment') {
            cfg.height = 320;
            cfg.displayMode = 'EXPANDED';
            cfg.showAlignments = true;
            cfg.showCoverage = true;
            cfg.visibilityWindow = 200000;
            cfg.colorBy = 'strand';
            cfg.samplingDepth = 200;
          } else if (tr.kind === 'variant') {
            cfg.displayMode = 'EXPANDED';
          } else if (tr.kind === 'annotation') {
            cfg.displayMode = 'EXPANDED';
            cfg.height = 120;
          }

          await igvBrowserRef.current.loadTrack(cfg);
          setActiveTracks(prev => [
            ...prev.filter(x => x.name !== tr.file.name),
            {
              id: `drop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              name: tr.file.name,
              kind: tr.kind,
              format: tr.format,
              source: 'dropped_file',
              indexKind: tr.indexFile ? tr.indexFile.name.split('.').pop() || null : null,
              size: tr.file.size,
            },
          ]);
          if (tr.kind === 'annotation' && !tr.compressed) {
            try {
              const parsedGff = await parseGffFeaturesFromFile(tr.file, tr.file.name, tr.format, 500);
              setGffFeatures(prev => [
                ...prev.filter(f => f.trackName !== tr.file.name),
                ...parsedGff.features,
              ]);
              setGffTruncated(parsedGff.truncated);
            } catch {
              // ignore GFF parse failure
            }
          }
          if (tr.kind === 'alignment') {
            const parsed = parseLocusString(currentLocus || locusInput);
            if (parsed && parsed.end - parsed.start > 200000) {
              addToast(
                'info',
                isEn
                  ? `Zoom in to <= 200 kb (or click a GFF3 feature) to view individual BAM reads.`
                  : `BAM リードを表示するには 200 kb 以内にズームするか、GFF3 領域へ移動してください。`
              );
            }
          }
        } catch (err: any) {
          addToast('error', `${tr.file.name}: ${err?.message || 'Failed to load track'}`);
        }
      }
    }
  };

  // Directory browser helpers
  const fetchBrowseDir = async (dir?: string) => {
    setBrowseLoading(true);
    try {
      const qs = dir ? `?dir=${encodeURIComponent(dir)}` : '';
      const data = await api.get<BrowseDirResponse>(`/genome-browser/browse${qs}`);
      setBrowseData(data);
      setBrowsePathInput(data.currentDir);
    } catch (err: any) {
      addToast('error', err?.message || (isEn ? 'Could not read folder' : 'フォルダを読み込めませんでした'));
    } finally {
      setBrowseLoading(false);
    }
  };

  const handleOpenFolderBrowser = () => {
    setBrowseOpen(true);
    if (!browseData) {
      void fetchBrowseDir();
    }
  };

  const handleBuildFaiInBrowser = async (filePath: string) => {
    setBuildingFaiPath(filePath);
    try {
      const info = await api.post<LocalRegisteredFile>('/genome-browser/build-fai', { filePath });
      addToast(
        'success',
        isEn
          ? `Created .fai index for ${info.name} (${info.contigs.length} contigs)`
          : `${info.name} の .fai インデックスを作成しました（${info.contigs.length} コンティグ）`
      );
      if (browseData) {
        void fetchBrowseDir(browseData.currentDir);
      }
    } catch (err: any) {
      addToast('error', err?.message || (isEn ? 'Failed to create .fai index' : '.fai の生成に失敗しました'));
    } finally {
      setBuildingFaiPath(null);
    }
  };

  const handleRegisterDirectPath = async () => {
    const p = directFilePath.trim().replace(/^["']|["']$/g, '');
    if (!p) return;
    try {
      const info = await api.post<LocalRegisteredFile>('/genome-browser/register', { filePath: p });
      if (info.kind === 'fasta') {
        await openLocalFastaAsReference(info.filePath);
      } else {
        await addLocalTrackFromDisk(info.filePath);
      }
      setDirectFilePath('');
    } catch (err: any) {
      addToast('error', err?.message || (isEn ? 'Invalid local file path' : 'ローカルファイルパスを開けませんでした'));
    }
  };

  // Remove a track from IGV
  const handleRemoveTrack = (trk: ActiveTrackEntry) => {
    try {
      igvBrowserRef.current?.removeTrackByName?.(trk.name);
    } catch {
      // ignore
    }
    setActiveTracks(prev => prev.filter(t => t.id !== trk.id));
    if (trk.kind === 'annotation') {
      setGffFeatures(prev => prev.filter(f => f.trackName !== trk.name));
      if (gffTrackFilter === trk.name) setGffTrackFilter('all');
    }
  };

  // Filtered GFF3 features & 1-click jump helpers
  const loadedGffTrackNames = React.useMemo(() => {
    const names = new Set<string>();
    for (const t of activeTracks) {
      if (t.kind === 'annotation') names.add(t.name);
    }
    for (const f of gffFeatures) {
      if (f.trackName) names.add(f.trackName);
    }
    return Array.from(names);
  }, [activeTracks, gffFeatures]);

  const filteredGffFeatures = React.useMemo(() => {
    const q = gffFilter.trim().toLowerCase();
    return gffFeatures.filter(f => {
      if (gffTrackFilter !== 'all' && f.trackName !== gffTrackFilter) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.id.toLowerCase().includes(q) ||
        f.chr.toLowerCase().includes(q) ||
        f.type.toLowerCase().includes(q) ||
        (f.trackName && f.trackName.toLowerCase().includes(q)) ||
        (f.description && f.description.toLowerCase().includes(q))
      );
    });
  }, [gffFeatures, gffFilter, gffTrackFilter]);

  const handleJumpToGffFeature = (feat: GffFeatureItem, idx?: number) => {
    const loc = buildPaddedFeatureLocus(feat.chr, feat.start, feat.end);
    handleGoLocus(loc);
    if (idx !== undefined) setActiveGffIndex(idx);
  };

  const handleStepGffFeature = (delta: number) => {
    if (filteredGffFeatures.length === 0) return;
    const nextIdx =
      activeGffIndex < 0
        ? 0
        : (activeGffIndex + delta + filteredGffFeatures.length) % filteredGffFeatures.length;
    const feat = filteredGffFeatures[nextIdx];
    if (feat) handleJumpToGffFeature(feat, nextIdx);
  };

  const handleServerSearchGff = async () => {
    const localGffTracks = activeTracks.filter(t => t.kind === 'annotation' && t.source === 'local_path' && t.filePath);
    if (localGffTracks.length === 0) return;
    for (const tr of localGffTracks) {
      await loadLocalGffFeatures(tr.filePath!, tr.name, gffFilter.trim());
    }
  };

  // Jump to locus
  const handleGoLocus = (target?: string) => {
    const loc = (target !== undefined ? target : locusInput).trim();
    if (!loc || !igvBrowserRef.current) return;
    try {
      igvBrowserRef.current.search(loc);
    } catch (err: any) {
      addToast('error', err?.message || 'Invalid locus');
    }
  };

  // Add bookmark
  const handleAddBookmark = () => {
    const loc = currentLocus || locusInput;
    if (!loc) return;
    const label = bookmarkLabel.trim() || loc;
    setBookmarks(prev => [
      ...prev,
      { id: `bm_${Date.now()}`, label, locus: loc },
    ]);
    setBookmarkLabel('');
    addToast('success', isEn ? `Bookmarked ${label}` : `ブックマーク「${label}」を追加しました`);
  };

  // Save current local-path session to SQLite
  const handleSaveSession = async () => {
    if (!activeReference) return;
    if (activeReference.mode === 'dropped_file' || activeReference.mode === 'demo') {
      addToast(
        'info',
        isEn
          ? 'Session saving persists local disk file paths. Open files via "Local Disk Browser" to save reloadable sessions.'
          : 'セッション保存は「ローカルフォルダから開く」で指定したファイルパスを記憶します。'
      );
      return;
    }
    const name = sessionNameInput.trim() || `${activeReference.name} Workspace`;
    setSavingSession(true);
    try {
      const saved = await api.post<SavedGenomeSession>('/genome-browser/sessions', {
        id: activeSessionId || undefined,
        name,
        reference: {
          mode: activeReference.mode,
          presetId: activeReference.presetId,
          filePath: activeReference.filePath,
          indexPath: activeReference.indexPath,
          gziPath: activeReference.gziPath,
          name: activeReference.name,
        },
        tracks: activeTracks
          .filter(t => t.source === 'local_path' && t.filePath)
          .map(t => ({
            name: t.name,
            filePath: t.filePath!,
            indexPath: t.indexPath,
            kind: t.kind,
            format: t.format,
          })),
        locus: currentLocus,
        bookmarks,
      });
      setActiveSessionId(saved.id);
      setSessionNameInput(saved.name);
      await loadSavedSessions();
      addToast('success', isEn ? `Saved session "${saved.name}"` : `セッション「${saved.name}」を保存しました`);
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to save session');
    } finally {
      setSavingSession(false);
    }
  };

  const normalizeLocusForIgv = (rawLocus?: string, contigs?: GenomeContig[]): string | undefined => {
    const trimmed = String(rawLocus || '').trim();
    if (!trimmed) return undefined;
    const parsed = parseLocusString(trimmed);
    if (!parsed) return undefined;
    let start = Math.max(1, parsed.start);
    let end = Math.max(start + 1, parsed.end);
    if (Array.isArray(contigs) && contigs.length > 0) {
      const match =
        contigs.find(c => c.name === parsed.chr) ||
        contigs.find(c => c.name.toLowerCase() === parsed.chr.toLowerCase());
      if (!match) return undefined;
      start = Math.max(1, Math.min(match.length, start));
      end = Math.max(start, Math.min(match.length, end));
      return `${match.name}:${start}-${end}`;
    }
    return `${parsed.chr}:${start}-${end}`;
  };

  const handleLoadSession = async (sess: SavedGenomeSession) => {
    if (sessionLoadingRef.current) return;
    sessionLoadingRef.current = true;
    setInitializing(true);
    setActiveSessionId(sess.id);
    setSessionNameInput(sess.name);
    setBookmarks(Array.isArray(sess.bookmarks) ? sess.bookmarks : []);

    try {
      // 1. Register saved local tracks up front so IGV initializes everything in one atomic pass
      const registeredTracks: LocalRegisteredFile[] = [];
      const skippedNames: string[] = [];
      const savedTracks = Array.isArray(sess.tracks) ? sess.tracks : [];

      for (let i = 0; i < savedTracks.length; i++) {
        const tr = savedTracks[i]!;
        if (!tr.filePath) continue;
        setLoadingMessage(
          isEn
            ? `Registering track ${i + 1}/${savedTracks.length}: ${tr.name || tr.filePath}`
            : `トラックを準備中 (${i + 1}/${savedTracks.length}): ${tr.name || tr.filePath}`
        );
        try {
          const info = await api.post<LocalRegisteredFile>('/genome-browser/register', {
            filePath: tr.filePath,
            indexPath: tr.indexPath || undefined,
          });
          if ((info.format === 'bam' || info.format === 'cram') && !info.indexStreamUrl && (info.format === 'cram' || info.size > 50 * 1024 * 1024)) {
            skippedNames.push(`${info.name} (no index)`);
            continue;
          }
          if (info.compressed && (info.kind === 'variant' || info.kind === 'annotation') && !info.indexStreamUrl) {
            skippedNames.push(`${info.name} (no .tbi/.csi)`);
            continue;
          }
          registeredTracks.push(info);
        } catch {
          skippedNames.push(tr.name || tr.filePath);
        }
      }

      let annColorIdx = 0;
      const igvTrackConfigs = registeredTracks.map(info =>
        buildLocalTrackConfig(info, info.kind === 'annotation' ? annColorIdx++ : 0)
      );
      const activeTrackEntries: ActiveTrackEntry[] = registeredTracks.map((info, idx) => ({
        id: `sess_${sess.id}_${idx}_${Date.now()}`,
        name: info.name,
        kind: info.kind,
        format: info.format,
        source: 'local_path',
        filePath: info.filePath,
        indexPath: info.indexPath,
        indexKind: info.indexKind,
        size: info.size,
      }));

      // 2. Register reference & launch IGV atomically with all tracks
      let loadedBrowser: any = null;
      if (sess.reference?.mode === 'local_path' && sess.reference.filePath) {
        setLoadingMessage(
          isEn
            ? `Loading reference: ${sess.reference.name || 'FASTA'}...`
            : `リファレンスを準備中: ${sess.reference.name || 'FASTA'}...`
        );
        let refInfo = await api.post<LocalRegisteredFile>('/genome-browser/register', {
          filePath: sess.reference.filePath,
          indexPath: sess.reference.indexPath || undefined,
          gziPath: sess.reference.gziPath || undefined,
        });
        if (refInfo.needsFaiIndex) {
          setLoadingMessage(
            isEn
              ? `Generating .fai index for ${refInfo.name}...`
              : `${refInfo.name} の .fai インデックスを自動生成中...`
          );
          refInfo = await api.post<LocalRegisteredFile>('/genome-browser/build-fai', {
            filePath: sess.reference.filePath,
          });
        }
        if (!refInfo.indexStreamUrl) {
          throw new Error(
            isEn
              ? `Index (.fai) is required for ${refInfo.name}.`
              : `${refInfo.name} には .fai インデックスが必要です。`
          );
        }

        const firstContig = refInfo.contigs[0];
        const targetLocus =
          normalizeLocusForIgv(sess.locus, refInfo.contigs) ||
          (firstContig
            ? `${firstContig.name}:1-${Math.min(firstContig.length, 20000)}`
            : undefined);

        const referenceConfig: Record<string, any> = {
          id: refInfo.name,
          name: refInfo.name,
          fastaURL: refInfo.streamUrl,
          indexURL: refInfo.indexStreamUrl,
          headers: getAuthHeaders(),
        };
        if (refInfo.gziStreamUrl) {
          referenceConfig.compressedIndexURL = refInfo.gziStreamUrl;
        }

        setLoadingMessage(
          isEn
            ? `Rendering ${refInfo.name} + ${registeredTracks.length} track(s)...`
            : `${refInfo.name} と ${registeredTracks.length} トラックを描画中...`
        );
        loadedBrowser = await initBrowser(
          {
            reference: referenceConfig,
            locus: targetLocus,
            tracks: igvTrackConfigs,
          },
          {
            mode: 'local_path',
            name: refInfo.name,
            filePath: refInfo.filePath,
            indexPath: refInfo.indexPath,
            gziPath: refInfo.gziPath,
            size: refInfo.size,
            contigs: refInfo.contigs,
          },
          activeTrackEntries,
          { keepInitializing: true }
        );
      } else if (sess.reference?.mode === 'preset' && sess.reference.presetId) {
        const preset = HOSTED_GENOME_PRESETS.find(p => p.id === sess.reference.presetId);
        const targetLocus = normalizeLocusForIgv(sess.locus) || preset?.defaultLocus;
        setLoadingMessage(
          isEn
            ? `Loading reference ${sess.reference.presetId}...`
            : `標準ゲノム ${sess.reference.presetId} を読み込み中...`
        );
        loadedBrowser = await initBrowser(
          {
            ...(preset ? { reference: preset.reference } : { genome: sess.reference.presetId }),
            ...(targetLocus ? { locus: targetLocus } : {}),
            tracks: igvTrackConfigs,
          },
          {
            mode: 'preset',
            name: preset ? (isEn ? preset.labelEn : preset.labelJa) : sess.reference.presetId,
            presetId: sess.reference.presetId,
            contigs: [],
          },
          activeTrackEntries,
          { keepInitializing: true }
        );
      } else {
        throw new Error(
          isEn ? 'Saved session has no valid reference genome.' : 'セッションに有効なリファレンス情報がありません。'
        );
      }

      // 3. Populate GFF3 1-click jump sidebar asynchronously for restored annotation tracks
      if (loadedBrowser) {
        for (const info of registeredTracks) {
          if (info.kind === 'annotation') {
            void loadLocalGffFeatures(info.filePath, info.name);
          }
        }
        if (skippedNames.length > 0) {
          addToast(
            'warning',
            isEn
              ? `Loaded "${sess.name}", skipped missing track(s): ${skippedNames.join(', ')}`
              : `「${sess.name}」を読み込みました（見つからないトラックをスキップ: ${skippedNames.join(', ')}）`
          );
        } else {
          addToast(
            'success',
            isEn
              ? `Restored session "${sess.name}" (${registeredTracks.length} track(s))`
              : `セッション「${sess.name}」を復元しました（${registeredTracks.length} トラック）`
          );
        }
      }
    } catch (err: any) {
      console.error('[GenomeBrowser] loadSession error:', err);
      addToast(
        'error',
        err?.message ||
          (isEn ? 'Failed to restore saved session' : '保存済みセッションの復元に失敗しました')
      );
    } finally {
      sessionLoadingRef.current = false;
      setInitializing(false);
      setLoadingMessage('');
    }
  };

  const handleDeleteSession = async (id: number) => {
    try {
      await api.delete(`/genome-browser/sessions/${id}`);
      if (activeSessionId === id) setActiveSessionId(null);
      await loadSavedSessions();
      addToast('info', isEn ? 'Deleted saved session' : '保存済みセッションを削除しました');
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to delete session');
    }
  };

  // Extract DNA sequence for current visible locus (works for local indexed FASTA or Demo!)
  const extractCurrentLocusDna = async (): Promise<{
    chr: string;
    start: number;
    end: number;
    sequence: string;
  } | null> => {
    const parsed = parseLocusString(currentLocus || locusInput);
    if (!parsed) {
      addToast(
        'warning',
        isEn
          ? 'Zoom into a specific chromosome region (chr:start-end) first.'
          : '特定の染色体領域（chr:start-end）にズームしてから実行してください。'
      );
      return null;
    }

    if (activeReference?.mode === 'demo' && activeReference.demoRawSequence) {
      const s = Math.max(1, parsed.start);
      const e = Math.min(activeReference.demoRawSequence.length, parsed.end);
      return {
        chr: parsed.chr,
        start: s,
        end: e,
        sequence: activeReference.demoRawSequence.slice(s - 1, e),
      };
    }

    if (activeReference?.mode === 'local_path' && activeReference.filePath) {
      const res = await api.post<{ chr: string; start: number; end: number; sequence: string }>(
        '/genome-browser/extract-locus',
        {
          fastaPath: activeReference.filePath,
          chr: parsed.chr,
          start: parsed.start,
          end: parsed.end,
        }
      );
      return res;
    }

    addToast(
      'info',
      isEn
        ? 'Sequence extraction works with local FASTA files opened via "Local Disk Browser" (or Demo).'
        : '配列抽出は「ローカルフォルダから開く」で読み込んだ FASTA（またはデモ）で利用できます。'
    );
    return null;
  };

  const handleSendLocusToSequenceViewer = async () => {
    setExtractingLocus(true);
    try {
      const extracted = await extractCurrentLocusDna();
      if (!extracted || !extracted.sequence) return;
      const created = await api.post<{ id: number; name: string }>('/sequences', {
        name: `${extracted.chr}:${extracted.start}-${extracted.end} (${activeReference?.name || 'Genome'})`,
        description: `Extracted from Genome Browser (${activeReference?.name || ''}, ${extracted.chr}:${extracted.start.toLocaleString()}-${extracted.end.toLocaleString()}, ${extracted.sequence.length.toLocaleString()} bp)`,
        seq_type: 'dna',
        topology: 'linear',
        sequence: extracted.sequence,
        tags: ['Genome Browser', extracted.chr],
        annotations: [],
        primers: [],
        metadata: {
          source: 'genome_browser',
          fasta_path: activeReference?.filePath,
          chr: extracted.chr,
          start: extracted.start,
          end: extracted.end,
        },
      });
      addToast(
        'success',
        isEn
          ? `Sent ${extracted.sequence.length.toLocaleString()} bp to DNA / Protein Viewer!`
          : `${extracted.sequence.length.toLocaleString()} bp を DNA / Protein Viewer へ保存しました！`
      );
      navigate(`/analysis/sequence?seqId=${created.id}`);
    } catch (err: any) {
      addToast('error', err?.message || (isEn ? 'Failed to extract sequence' : '配列の抽出に失敗しました'));
    } finally {
      setExtractingLocus(false);
    }
  };

  const handleBlastCurrentLocus = async () => {
    setExtractingLocus(true);
    try {
      const extracted = await extractCurrentLocusDna();
      if (!extracted || !extracted.sequence) return;
      if (extracted.sequence.length > 50000) {
        addToast(
          'warning',
          isEn
            ? `Region is ${extracted.sequence.length.toLocaleString()} bp — please zoom in to <= 50 kb for NCBI BLAST.`
            : `選択領域が ${extracted.sequence.length.toLocaleString()} bp と広すぎます。50 kb 以内にズームしてから BLAST を実行してください。`
        );
        return;
      }
      setBlastModalState({
        open: true,
        sequence: extracted.sequence,
        label: `${extracted.chr}:${extracted.start.toLocaleString()}-${extracted.end.toLocaleString()}`,
      });
    } catch (err: any) {
      addToast('error', err?.message || (isEn ? 'Failed to extract sequence for BLAST' : 'BLAST用配列の抽出に失敗しました'));
    } finally {
      setExtractingLocus(false);
    }
  };

  // Export SVG / PNG / Insert Snapshot to Lab Notebook
  const handleExportSvg = () => {
    if (!igvBrowserRef.current?.toSVG) return;
    try {
      const svgText = igvBrowserRef.current.toSVG();
      const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `genome_${(currentLocus || 'view').replace(/[^a-zA-Z0-9_-]/g, '_')}.svg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to export SVG');
    }
  };

  const renderBrowserSvgToPngBlob = async (): Promise<Blob | null> => {
    if (!igvBrowserRef.current?.toSVG) return null;
    const svgText: string = igvBrowserRef.current.toSVG();
    const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      const scale = 2;
      const w = Math.max(800, img.naturalWidth || 1200);
      const h = Math.max(300, img.naturalHeight || 500);
      const canvas = document.createElement('canvas');
      canvas.width = w * scale;
      canvas.height = h * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return await new Promise<Blob | null>(resolve => canvas.toBlob(b => resolve(b), 'image/png'));
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const handleExportPng = async () => {
    try {
      const blob = await renderBrowserSvgToPngBlob();
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `genome_${(currentLocus || 'view').replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to export PNG');
    }
  };

  const handleInsertSnapshotToNotebook = async () => {
    setSavingSnapshotToNote(true);
    try {
      const blob = await renderBrowserSvgToPngBlob();
      if (!blob) return;
      const formData = new FormData();
      const fname = `igv_${(currentLocus || 'locus').replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.png`;
      formData.append('image', blob, fname);
      const token = localStorage.getItem('labflow_token');
      const uploadRes = await fetch('/api/notebook/upload-image', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData,
      });
      if (!uploadRes.ok) throw new Error('Image upload failed');
      const { url } = (await uploadRes.json()) as { url: string };

      const today = new Date().toISOString().split('T')[0]!;
      const existing = await api.get<{ content?: string }>(`/notebook/${today}`).catch(() => ({ content: '' }));
      const caption = `### Genome Browser Snapshot (${activeReference?.name || 'IGV'} · ${currentLocus || ''})`;
      const mdBlock = `\n\n${caption}\n![${currentLocus || 'Genome Snapshot'}](${url})\n`;
      await api.put(`/notebook/${today}`, { content: (existing?.content || '') + mdBlock });
      addToast(
        'success',
        isEn
          ? `Inserted snapshot into today's Lab Notebook (${today})`
          : `本日の実験ノート（${today}）にスナップショットを貼り付けました`
      );
    } catch (err: any) {
      addToast('error', err?.message || (isEn ? 'Failed to save snapshot to notebook' : 'ノートへの貼付に失敗しました'));
    } finally {
      setSavingSnapshotToNote(false);
    }
  };

  return (
    <div
      className="flex flex-col gap-3 min-h-[76vh]"
      onDragOver={e => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={e => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={e => {
        e.preventDefault();
        setDragActive(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          void handleDroppedFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden multi-file picker */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".fa,.fasta,.fna,.fas,.fai,.gzi,.gz,.bgz,.bam,.bai,.csi,.cram,.crai,.vcf,.tbi,.idx,.gff,.gff3,.gtf,.bed,.bw,.bigwig,.bedgraph,.bg,.wig,.seg"
        className="hidden"
        onChange={e => {
          if (e.target.files) void handleDroppedFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Action Bar */}
      <div className="p-3 rounded-2xl bg-[#111724] border border-white/10 shadow-sm flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSidebarOpen(v => !v)}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-gray-300"
            title={isEn ? 'Toggle sidebar' : 'サイドバー開閉'}
          >
            {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleOpenFolderBrowser}
            className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold flex items-center gap-1.5 shadow-sm"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{isEn ? 'Open Local Disk (Multi-GB)' : 'ローカルフォルダから開く (GB級対応)'}</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/15 border border-white/15 text-gray-100 font-semibold flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5 text-sky-400" />
            <span>{isEn ? 'Select / Drop Files' : 'ファイル選択 / D&D'}</span>
          </button>

          <select
            value=""
            onChange={e => {
              if (e.target.value) void openHostedPreset(e.target.value);
            }}
            className="bg-black/45 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-gray-200 outline-none focus:border-teal-400"
          >
            <option value="" className="bg-[#161b22]">
              {isEn ? '+ Standard Online Reference...' : '+ 標準リファレンス (オンライン)...'}
            </option>
            {HOSTED_GENOME_PRESETS.map(p => (
              <option key={p.id} value={p.id} className="bg-[#161b22]">
                {isEn ? p.labelEn : p.labelJa}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleLoadDemo}
            disabled={initializing}
            className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 font-semibold flex items-center gap-1"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{isEn ? 'Load Demo' : 'サンプルで試す'}</span>
          </button>
        </div>

        {/* Right: LabFlow Integration Actions */}
        {browserReady && (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeReference?.mode === 'local_path' && activeReference.filePath && (
              <button
                type="button"
                onClick={() => setGff3MapperOpen(true)}
                className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/45 text-amber-100 font-semibold flex items-center gap-1"
                title={
                  isEn
                    ? 'Map genes from LabFlow Library or Ensembl onto this local FASTA to create a GFF3 file'
                    : 'DNA Viewer の登録遺伝子や Ensembl 遺伝子をこのローカル FASTA へマッピングして GFF3 を生成'
                }
              >
                <FileCode2 className="w-3.5 h-3.5 text-amber-300" />
                <span>{isEn ? 'Generate GFF3' : 'GFF3 生成'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const parsed = parseLocusString(currentLocus || locusInput);
                const fallbackContig = activeReference?.contigs[0];
                const chr = parsed?.chr || fallbackContig?.name || '';
                const start = parsed?.start || 1;
                const end = parsed?.end || Math.min(fallbackContig?.length || 10000, 10000);
                if (!chr) {
                  addToast(
                    'warning',
                    isEn ? 'Navigate to a chromosome region first.' : '先に対象の染色体領域へ移動してください。'
                  );
                  return;
                }
                setConsensusModalState({
                  open: true,
                  chr,
                  start,
                  end,
                  strand: 1,
                  label: `${chr}:${start.toLocaleString()}-${end.toLocaleString()}`,
                });
              }}
              className="px-2.5 py-1.5 rounded-xl bg-teal-600/25 hover:bg-teal-600/40 border border-teal-400/45 text-teal-100 font-semibold flex items-center gap-1"
              title={
                isEn
                  ? 'Generate consensus sequence from BAM across selected GFF3 regions / current locus'
                  : 'GFF3 指定領域（全選択可）や現在位置に対して BAM からコンセンサス配列を生成'
              }
            >
              <Layers className="w-3.5 h-3.5 text-teal-300" />
              <span>{isEn ? 'BAM Consensus' : 'BAMコンセンサス'}</span>
            </button>

            <button
              type="button"
              disabled={extractingLocus}
              onClick={handleBlastCurrentLocus}
              className="px-2.5 py-1.5 rounded-xl bg-sky-600/25 hover:bg-sky-600/40 border border-sky-400/40 text-sky-200 font-semibold flex items-center gap-1"
              title={
                isEn
                  ? 'Run NCBI BLAST (blastn / blastp / blastx) on the currently displayed locus'
                  : '表示中の領域を NCBI BLAST (blastn / 翻訳blastp / blastx) で検索'
              }
            >
              {extractingLocus ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>NCBI BLAST</span>
            </button>

            <button
              type="button"
              disabled={extractingLocus}
              onClick={handleSendLocusToSequenceViewer}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/40 text-emerald-200 font-semibold flex items-center gap-1"
              title={
                isEn
                  ? 'Extract DNA sequence of current locus and open in DNA / Protein Viewer'
                  : '表示中領域の塩基配列を抽出して DNA / Protein Viewer へ送る'
              }
            >
              <Dna className="w-3.5 h-3.5" />
              <span>{isEn ? 'To DNA Viewer' : 'DNA Viewerへ'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportSvg}
              className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200 flex items-center gap-1"
              title={isEn ? 'Export vector SVG snapshot' : 'SVG スナップショット保存'}
            >
              <Download className="w-3.5 h-3.5 text-teal-400" />
              <span>SVG</span>
            </button>

            <button
              type="button"
              onClick={handleExportPng}
              className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200 flex items-center gap-1"
              title={isEn ? 'Export high-res PNG snapshot' : '高解像度 PNG 保存'}
            >
              <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
              <span>PNG</span>
            </button>

            <button
              type="button"
              disabled={savingSnapshotToNote}
              onClick={handleInsertSnapshotToNotebook}
              className="px-2.5 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/35 text-indigo-200 font-semibold flex items-center gap-1"
              title={isEn ? "Insert snapshot into today's Lab Notebook" : '本日の実験ノートに画像を貼付'}
            >
              {savingSnapshotToNote ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookOpen className="w-3.5 h-3.5" />}
              <span>{isEn ? 'To Notebook' : 'ノート貼付'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 flex gap-3 min-h-[65vh]">
        {/* Left Sidebar: Reference, Tracks, Bookmarks & Saved Sessions */}
        {sidebarOpen && (
          <div className="w-72 flex-shrink-0 rounded-2xl bg-[#111724] border border-white/10 p-3 flex flex-col gap-3 text-xs overflow-y-auto max-h-[78vh] custom-scrollbar">
            {/* Active Reference */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-gray-300 uppercase tracking-wider">
                <span className="flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
                  {isEn ? 'Reference Genome' : 'リファレンスゲノム'}
                </span>
              </div>
              {activeReference ? (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 space-y-2">
                  <div className="font-bold text-emerald-200 break-all leading-snug">
                    {activeReference.name}
                  </div>
                  <div className="text-[10.5px] font-mono text-gray-400 flex flex-wrap gap-x-2 gap-y-0.5">
                    {activeReference.size !== undefined && <span>{formatBytes(activeReference.size)}</span>}
                    {activeReference.contigs.length > 0 && (
                      <span>{activeReference.contigs.length.toLocaleString()} contigs</span>
                    )}
                    {activeReference.mode === 'local_path' && (
                      <span className="text-teal-300">Range Stream</span>
                    )}
                  </div>
                  {activeReference.contigs.length > 0 && (
                    <select
                      value=""
                      onChange={e => {
                        const c = activeReference.contigs.find(x => x.name === e.target.value);
                        if (c) handleGoLocus(`${c.name}:1-${Math.min(c.length, 20000)}`);
                      }}
                      className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1 text-[11px] font-mono text-gray-200 outline-none"
                    >
                      <option value="" className="bg-[#161b22]">
                        {isEn ? 'Jump to chromosome / contig...' : '染色体・コンティグへ移動...'}
                      </option>
                      {activeReference.contigs.slice(0, 300).map(c => (
                        <option key={c.name} value={c.name} className="bg-[#161b22]">
                          {c.name} ({c.length.toLocaleString()} bp)
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-black/30 border border-dashed border-white/15 text-[11px] text-gray-400">
                  {isEn
                    ? 'No reference loaded yet. Open a local FASTA or choose a preset above.'
                    : '未読み込み。上のボタンからローカル FASTA または標準ゲノムを開いてください。'}
                </div>
              )}
            </div>

            {/* Active Tracks */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-gray-300 uppercase tracking-wider">
                <span className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-sky-400" />
                  {isEn ? `Tracks (${activeTracks.length})` : `トラック (${activeTracks.length})`}
                </span>
                {browserReady && (
                  <button
                    type="button"
                    onClick={handleOpenFolderBrowser}
                    className="text-[10.5px] font-semibold text-teal-300 hover:text-teal-200 flex items-center gap-0.5 normal-case"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{isEn ? 'Add' : '追加'}</span>
                  </button>
                )}
              </div>
              {activeTracks.length === 0 ? (
                <div className="text-[11px] text-gray-500 italic px-1">
                  {isEn
                    ? 'Add BAM, VCF, GFF3/GTF, BED, or BigWig tracks'
                    : 'BAM / VCF / GFF3 / GTF / BED / BigWig を追加できます'}
                </div>
              ) : (
                <div className="space-y-1">
                  {activeTracks.map(trk => {
                    const badge = kindBadgeStyle(trk.kind);
                    return (
                      <div
                        key={trk.id}
                        className="p-2 rounded-lg bg-white/[0.03] border border-white/10 flex items-start justify-between gap-1.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-gray-200 truncate text-[11px]" title={trk.name}>
                            {trk.name}
                          </div>
                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                            <span className={`px-1 py-0.2 rounded border text-[9px] font-mono ${badge.cls}`}>
                              {badge.label}
                            </span>
                            {trk.indexKind && (
                              <span className="text-[9.5px] font-mono text-emerald-300">.{trk.indexKind}</span>
                            )}
                            {trk.size !== undefined && (
                              <span className="text-[9.5px] font-mono text-gray-500">{formatBytes(trk.size)}</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5 flex-shrink-0">
                          {trk.kind === 'annotation' && (
                            <button
                              type="button"
                              onClick={() => {
                                const first = gffFeatures.find(f => f.trackName === trk.name);
                                if (first) {
                                  handleJumpToGffFeature(first, 0);
                                } else if (trk.source === 'local_path' && trk.filePath) {
                                  void loadLocalGffFeatures(trk.filePath, trk.name);
                                }
                              }}
                              className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/35 text-amber-200 flex items-center gap-0.5"
                              title={isEn ? 'Jump to first annotated region in this GFF3/BED' : 'このGFF3の最初の領域へ移動'}
                            >
                              <LocateFixed className="w-2.5 h-2.5" />
                              <span>{isEn ? 'Jump' : '移動'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveTrack(trk)}
                            className="p-1 rounded text-gray-500 hover:text-rose-400 hover:bg-rose-500/15"
                            title={isEn ? 'Remove track' : 'トラック削除'}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* GFF3 / Annotation 1-Click Jump Panel */}
            {(gffFeatures.length > 0 || gffLoading || activeTracks.some(t => t.kind === 'annotation')) && (
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between text-[11px] font-bold text-gray-300 uppercase tracking-wider">
                  <span className="flex items-center gap-1.5">
                    <LocateFixed className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      {isEn
                        ? `GFF3 Regions (${filteredGffFeatures.length}${gffTruncated ? '+' : ''})`
                        : `GFF3 領域ジャンプ (${filteredGffFeatures.length}${gffTruncated ? '+' : ''})`}
                    </span>
                  </span>
                  {filteredGffFeatures.length > 0 && (
                    <div className="flex items-center gap-0.5 normal-case">
                      <button
                        type="button"
                        onClick={() => handleStepGffFeature(-1)}
                        className="p-0.5 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200"
                        title={isEn ? 'Previous GFF3 region' : '前のGFF3領域へ'}
                      >
                        <ChevronLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStepGffFeature(1)}
                        className="p-0.5 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200"
                        title={isEn ? 'Next GFF3 region' : '次のGFF3領域へ'}
                      >
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>

                {loadedGffTrackNames.length > 1 && (
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setGffTrackFilter('all')}
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold border transition-colors ${
                        gffTrackFilter === 'all'
                          ? 'bg-amber-500/25 border-amber-400/50 text-amber-100'
                          : 'bg-white/5 border-white/10 text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      {isEn ? `All (${loadedGffTrackNames.length})` : `すべて (${loadedGffTrackNames.length})`}
                    </button>
                    {loadedGffTrackNames.map(tName => (
                      <button
                        key={tName}
                        type="button"
                        onClick={() => setGffTrackFilter(tName)}
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono border truncate max-w-[140px] transition-colors ${
                          gffTrackFilter === tName
                            ? 'bg-amber-500/25 border-amber-400/50 text-amber-100'
                            : 'bg-white/5 border-white/10 text-gray-400 hover:text-gray-200'
                        }`}
                        title={tName}
                      >
                        {tName}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex gap-1">
                  <input
                    type="text"
                    value={gffFilter}
                    onChange={e => setGffFilter(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        if (gffTruncated) void handleServerSearchGff();
                        else if (filteredGffFeatures.length > 0) handleJumpToGffFeature(filteredGffFeatures[0]!, 0);
                      }
                    }}
                    placeholder={isEn ? 'Filter gene ID / name...' : '遺伝子名・IDで検索...'}
                    className="flex-1 min-w-0 bg-black/45 border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white outline-none focus:border-amber-400"
                  />
                  {gffTruncated && (
                    <button
                      type="button"
                      onClick={() => void handleServerSearchGff()}
                      className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200"
                      title={isEn ? 'Search full GFF3 file on disk' : 'GFF3ファイル全体から検索'}
                    >
                      <Search className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {gffLoading ? (
                  <div className="py-2 flex items-center justify-center gap-1.5 text-[11px] text-amber-300">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{isEn ? 'Scanning GFF3...' : 'GFF3 領域をスキャン中...'}</span>
                  </div>
                ) : filteredGffFeatures.length === 0 ? (
                  <div className="text-[10.5px] text-gray-500 italic px-1">
                    {isEn ? 'No matching GFF3 features' : '一致するGFF3領域がありません'}
                  </div>
                ) : (
                  <>
                    {/* Select-All & BAM Consensus Bar for GFF3 regions */}
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          const visibleSlice = filteredGffFeatures.slice(0, 100);
                          const allChecked =
                            visibleSlice.length > 0 && visibleSlice.every(f => selectedGffIds.has(f.id));
                          if (allChecked) {
                            setSelectedGffIds(new Set());
                          } else {
                            setSelectedGffIds(new Set(visibleSlice.map(f => f.id)));
                          }
                        }}
                        className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-gray-300 font-semibold"
                      >
                        {filteredGffFeatures.slice(0, 100).every(f => selectedGffIds.has(f.id)) &&
                        filteredGffFeatures.length > 0
                          ? isEn
                            ? 'Deselect All'
                            : '全解除'
                          : isEn
                          ? `Select All (${Math.min(filteredGffFeatures.length, 100)})`
                          : `全選択 (${Math.min(filteredGffFeatures.length, 100)})`}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const chosen =
                            selectedGffIds.size > 0
                              ? filteredGffFeatures.filter(f => selectedGffIds.has(f.id))
                              : filteredGffFeatures.slice(0, 100);
                          if (chosen.length === 0) return;
                          const targetChr = chosen[0]!.chr;
                          const sameChr = chosen.filter(f => f.chr === targetChr);
                          if (sameChr.length < chosen.length) {
                            addToast(
                              'info',
                              isEn
                                ? `Filtered to ${sameChr.length} region(s) on ${targetChr} for BAM consensus`
                                : `${targetChr} 上の ${sameChr.length} 領域を対象にコンセンサスを開きます`
                            );
                          }
                          const minS = Math.min(...sameChr.map(f => f.start));
                          const maxE = Math.max(...sameChr.map(f => f.end));
                          const strandVal: 1 | -1 = sameChr[0]!.strand === '-' ? -1 : 1;
                          setConsensusModalState({
                            open: true,
                            chr: targetChr,
                            start: minS,
                            end: maxE,
                            strand: strandVal,
                            label:
                              sameChr.length === 1
                                ? sameChr[0]!.name
                                : `${sameChr[0]!.name} (+${sameChr.length - 1} regions)`,
                            featureId: sameChr.length === 1 ? sameChr[0]!.id : undefined,
                            regions:
                              sameChr.length > 1
                                ? sameChr.map(f => ({
                                    id: f.id,
                                    name: f.name,
                                    type: f.type,
                                    chr: f.chr,
                                    start: f.start,
                                    end: f.end,
                                    strand: f.strand === '-' ? -1 : 1,
                                  }))
                                : undefined,
                          });
                        }}
                        className="px-1.5 py-0.5 rounded bg-teal-600/30 hover:bg-teal-600/45 border border-teal-400/45 text-teal-100 font-semibold flex items-center gap-0.5"
                        title={
                          isEn
                            ? 'Extract BAM consensus sequence over selected GFF3 regions (or all visible if none checked)'
                            : '選択中の GFF3 領域（未選択時は表示中の全領域）から BAM コンセンサス配列を取得'
                        }
                      >
                        <Layers className="w-2.5 h-2.5" />
                        <span>
                          {selectedGffIds.size > 0
                            ? isEn
                              ? `Consensus (${selectedGffIds.size})`
                              : `BAMコンセンサス (${selectedGffIds.size})`
                            : isEn
                            ? 'All → Consensus'
                            : '全選択→コンセンサス'}
                        </span>
                      </button>
                    </div>

                    <div className="space-y-1 max-h-44 overflow-y-auto custom-scrollbar">
                      {filteredGffFeatures.slice(0, 100).map((feat, idx) => {
                        const lenBp = Math.max(1, feat.end - feat.start + 1);
                        const lenLabel = lenBp >= 1000 ? `${(lenBp / 1000).toFixed(1)} kb` : `${lenBp} bp`;
                        const isActive = idx === activeGffIndex;
                        const isChecked = selectedGffIds.has(feat.id);
                        return (
                          <div
                            key={`${feat.id}_${idx}`}
                            className={`p-1.5 rounded-lg border transition-colors flex items-start gap-1.5 ${
                              isActive
                                ? 'bg-amber-500/20 border-amber-400/50'
                                : isChecked
                                ? 'bg-teal-500/15 border-teal-400/40'
                                : 'bg-white/[0.03] hover:bg-amber-500/15 border-white/10'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                setSelectedGffIds(prev => {
                                  const next = new Set(prev);
                                  if (next.has(feat.id)) next.delete(feat.id);
                                  else next.add(feat.id);
                                  return next;
                                });
                              }}
                              className="mt-0.5 accent-teal-500 cursor-pointer flex-shrink-0"
                            />
                            <button
                              type="button"
                              onClick={() => handleJumpToGffFeature(feat, idx)}
                              className="flex-1 min-w-0 text-left"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[11px] font-semibold text-amber-200 truncate" title={feat.name}>
                                  {feat.name}
                                </span>
                                <span className="text-[9.5px] font-mono px-1 rounded bg-black/40 text-gray-300 flex-shrink-0">
                                  {feat.strand === '+' || feat.strand === '-' ? feat.strand : feat.type}
                                </span>
                              </div>
                              <div className="text-[9.5px] font-mono text-gray-400 truncate">
                                {feat.chr}:{feat.start.toLocaleString()}-{feat.end.toLocaleString()} ({lenLabel})
                              </div>
                              {loadedGffTrackNames.length > 1 && feat.trackName && (
                                <div className="text-[9px] font-mono text-amber-300/75 truncate">
                                  {feat.trackName}
                                </div>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConsensusModalState({
                                  open: true,
                                  chr: feat.chr,
                                  start: feat.start,
                                  end: feat.end,
                                  strand: feat.strand === '-' ? -1 : 1,
                                  label: feat.name,
                                  featureId: feat.id,
                                })
                              }
                              className="px-1 py-0.5 rounded bg-teal-500/20 hover:bg-teal-500/40 border border-teal-400/35 text-[9px] font-semibold text-teal-200 flex-shrink-0"
                              title={
                                isEn
                                  ? `Get BAM consensus for ${feat.name} (auto-expands Exons/CDS)`
                                  : `${feat.name} の BAM コンセンサス配列を取得（配下 Exon/CDS を自動展開）`
                              }
                            >
                              BAM
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Bookmarks */}
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="text-[11px] font-bold text-gray-300 uppercase tracking-wider flex items-center gap-1.5">
                <Bookmark className="w-3.5 h-3.5 text-amber-400" />
                <span>{isEn ? `Bookmarks (${bookmarks.length})` : `ブックマーク (${bookmarks.length})`}</span>
              </div>
              {browserReady && (
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={bookmarkLabel}
                    onChange={e => setBookmarkLabel(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleAddBookmark();
                    }}
                    placeholder={isEn ? 'Label for current locus...' : '現在位置のラベル...'}
                    className="flex-1 min-w-0 bg-black/45 border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={handleAddBookmark}
                    className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200"
                    title={isEn ? 'Bookmark current locus' : '現在位置をブックマーク'}
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {bookmarks.length > 0 && (
                <div className="space-y-1 max-h-36 overflow-y-auto custom-scrollbar">
                  {bookmarks.map(bm => (
                    <div
                      key={bm.id}
                      className="p-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.08] border border-white/10 flex items-center justify-between gap-1"
                    >
                      <button
                        type="button"
                        onClick={() => handleGoLocus(bm.locus)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div className="text-[11px] font-semibold text-amber-200 truncate">{bm.label}</div>
                        <div className="text-[9.5px] font-mono text-gray-400 truncate">{bm.locus}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBookmarks(prev => prev.filter(x => x.id !== bm.id))}
                        className="p-0.5 text-gray-500 hover:text-rose-400"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Saved Local Sessions */}
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="text-[11px] font-bold text-gray-300 uppercase tracking-wider flex items-center gap-1.5">
                <Save className="w-3.5 h-3.5 text-indigo-400" />
                <span>{isEn ? 'Saved Workspaces' : '保存済みセッション'}</span>
              </div>
              {browserReady && (activeReference?.mode === 'local_path' || activeReference?.mode === 'preset') && (
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={sessionNameInput}
                    onChange={e => setSessionNameInput(e.target.value)}
                    placeholder={isEn ? 'Workspace name...' : 'セッション名...'}
                    className="flex-1 min-w-0 bg-black/45 border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white outline-none focus:border-indigo-400"
                  />
                  <button
                    type="button"
                    disabled={savingSession}
                    onClick={handleSaveSession}
                    className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold flex items-center gap-1"
                  >
                    {savingSession ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                  </button>
                </div>
              )}
              {sessions.length === 0 ? (
                <div className="text-[10.5px] text-gray-500 italic px-1">
                  {isEn
                    ? 'Save local FASTA + BAM/VCF setups for 1-click reload'
                    : 'よく使う FASTA + BAM/VCF 構成を保存できます'}
                </div>
              ) : (
                <div className="space-y-1">
                  {sessions.map(s => (
                    <div
                      key={s.id}
                      className={`p-2 rounded-lg border flex items-center justify-between gap-1 ${
                        activeSessionId === s.id
                          ? 'bg-indigo-500/20 border-indigo-400/50'
                          : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/10'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={initializing}
                        onClick={() => void handleLoadSession(s)}
                        className="flex-1 min-w-0 text-left disabled:opacity-50"
                      >
                        <div className="text-[11px] font-semibold text-gray-100 truncate">{s.name}</div>
                        <div className="text-[9.5px] font-mono text-gray-400 truncate">
                          {s.tracks.length} tracks {s.locus ? `· ${s.locus}` : ''}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSession(s.id)}
                        className="p-1 text-gray-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Right Main Viewport: IGV Canvas + Empty Dropzone */}
        <div className="flex-1 min-w-0 flex flex-col gap-2">
          {/* Quick Locus Jump Bar */}
          {browserReady && (
            <div className="px-3 py-2 rounded-xl bg-[#111724] border border-white/10 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-gray-400 font-semibold text-[11px]">
                {isEn ? 'Locus:' : '表示座標:'}
              </span>
              <input
                type="text"
                value={locusInput}
                onChange={e => setLocusInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleGoLocus();
                }}
                placeholder="chr1A:1,000-50,000"
                className="flex-1 min-w-[200px] max-w-md bg-black/45 border border-white/15 rounded-lg px-2.5 py-1 text-xs font-mono text-emerald-200 outline-none focus:border-teal-400"
              />
              <button
                type="button"
                onClick={() => handleGoLocus()}
                className="px-3 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold"
              >
                {isEn ? 'Go' : '移動'}
              </button>

              {/* Forward + Reverse strand & 3-frame AA toggles */}
              <div className="flex items-center gap-1 pl-1 border-l border-white/10">
                <button
                  type="button"
                  onClick={() => void handleToggleReverseStrand()}
                  className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                    showReverseStrand
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/5 border-white/15 text-gray-400 hover:text-gray-200'
                  }`}
                  title={isEn ? 'Show both Forward (+) and Reverse (-) strands' : 'Forward (+) と Reverse (-) の両鎖を同時表示'}
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  <span>{isEn ? '± Strands' : '±両鎖'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleAaTranslation}
                  className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                    showAaTranslation
                      ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                      : 'bg-white/5 border-white/15 text-gray-400 hover:text-gray-200'
                  }`}
                  title={isEn ? 'Show 3-frame amino acid translation on each strand (6 frames total)' : '各鎖のアミノ酸3読み枠（両鎖で計6フレーム）を表示'}
                >
                  <span>{isEn ? 'AA 3-Frame' : 'AA 3枠'}</span>
                </button>
                {filteredGffFeatures.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleStepGffFeature(activeGffIndex < 0 ? 0 : 1)}
                    className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/45 text-amber-200 text-[11px] font-semibold flex items-center gap-1"
                    title={isEn ? 'Jump to next GFF3 annotated region' : 'GFF3 が張り付いている領域へワンクリック移動'}
                  >
                    <LocateFixed className="w-3 h-3" />
                    <span>{isEn ? 'Jump GFF3' : 'GFF3領域へ'}</span>
                  </button>
                )}
              </div>

              <span className="ml-auto text-[10.5px] text-gray-400">
                {isEn
                  ? 'Tip: Zoom in for ± strand DNA & 6-frame AA; drop BAM/VCF/GFF3 directly here'
                  : 'ヒント: 拡大すると ±両鎖の塩基とアミノ酸6枠が表示されます（BAMは200kb以内でリード表示）'}
              </span>
            </div>
          )}

          {/* IGV Viewport Container (isolated stacking context prevents IGV's high internal z-index track labels from overlapping modals!) */}
          <div
            className={`relative isolate z-0 flex-1 min-h-[560px] rounded-2xl border transition-all overflow-hidden ${
              dragActive
                ? 'border-teal-400 ring-2 ring-teal-400/40 bg-teal-950/30'
                : 'border-white/15 bg-[#0e1420]'
            }`}
          >
            {initializing && (
              <div className="absolute inset-0 z-[9999] bg-black/65 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-teal-200 px-4 text-center">
                <Loader2 className="w-7 h-7 animate-spin text-teal-400" />
                <span className="text-xs font-semibold">
                  {loadingMessage || (isEn ? 'Loading genome tracks...' : 'ゲノム・トラックを読み込み中...')}
                </span>
              </div>
            )}

            {/* Empty Welcome / Drop State (positioned as overlay so IGV mount div ALWAYS keeps non-zero layout width!) */}
            {!browserReady && !initializing && (
              <div className="absolute inset-0 z-10 bg-[#0e1420] flex flex-col items-center justify-center p-8 text-center overflow-y-auto">
                <div className="w-14 h-14 rounded-2xl bg-teal-500/15 border border-teal-400/35 flex items-center justify-center mb-4">
                  <Dna className="w-7 h-7 text-teal-300" />
                </div>
                <h2 className="text-lg font-bold text-white mb-1.5">
                  {isEn
                    ? 'LabFlow Lightweight Local Genome Browser (IGV)'
                    : 'LabFlow 軽量ローカルゲノムビューア (IGV)'}
                </h2>
                <p className="text-xs text-gray-400 max-w-xl leading-relaxed mb-5">
                  {isEn
                    ? 'Inspect multi-gigabyte local FASTA, BAM/CRAM alignments (.bai & .csi for >512 Mb wheat chromosomes), VCF/VCF.gz variants, GFF3/GTF gene models, BED, and BigWig directly from disk via HTTP Byte-Range streaming — zero upload, minimal RAM.'
                    : 'ローカル PC に保存された数 GB〜十数 GB 級のゲノム FASTA、BAM/CRAM（512 Mb 超のコムギ染色体用 .csi 対応）、VCF/VCF.gz、GFF3/GTF、BED、BigWig をアップロード不要・超低メモリ（Byte-Range ストリーミング）で IGV のように閲覧できます。'}
                </p>

                <div className="flex flex-wrap items-center justify-center gap-2.5 mb-6">
                  <button
                    type="button"
                    onClick={handleOpenFolderBrowser}
                    className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-2 shadow-lg"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>{isEn ? 'Browse Local Disk (Recommended for >100 MB)' : 'ローカルフォルダから開く（大型ファイル推奨）'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/15 border border-white/15 text-gray-100 text-xs font-semibold flex items-center gap-2"
                  >
                    <Upload className="w-4 h-4 text-sky-400" />
                    <span>{isEn ? 'Drop / Pick Local Files' : 'ファイルを選択 / ここにドロップ'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadDemo}
                    className="px-4 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 text-xs font-semibold flex items-center gap-2"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{isEn ? 'Try Demo Genome' : 'サンプルデータで試す'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-2xl w-full text-left text-[11px]">
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                    <div className="font-bold text-emerald-300 mb-0.5">FASTA + .fai</div>
                    <div className="text-gray-400 leading-snug">
                      {isEn
                        ? 'Auto-generates .fai index in streaming mode if missing. Supports .fa.gz + .fai + .gzi.'
                        : '.fai が無くてもストリーミングで自動生成。コムギ全ゲノム級も即表示。'}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                    <div className="font-bold text-sky-300 mb-0.5">BAM / CRAM + .bai / .csi</div>
                    <div className="text-gray-400 leading-snug">
                      {isEn
                        ? 'Auto-detects .csi / .bai next to your BAM with coverage, mismatches, indels & sashimi.'
                        : '隣接する .csi / .bai を自動認識。カバレッジ・ミスマッチ・スプライス表示。'}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                    <div className="font-bold text-rose-300 mb-0.5">VCF / GFF3 / GTF / BED / BW</div>
                    <div className="text-gray-400 leading-snug">
                      {isEn
                        ? 'Inspect genotypes, gene exon models, ChIP/RNA-seq peaks, and send loci to BLAST or DNA Viewer.'
                        : '変異ジェノタイプ・遺伝子構造・カバレッジを重畳し、そのまま BLAST や DNA Viewer へ。'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Actual IGV Mount Point — NEVER display:none so IGV calculateViewportWidth() is always positive */}
            <div
              ref={igvContainerRef}
              className={`w-full min-h-[560px] bg-white text-slate-900 p-2 ${
                browserReady ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            />
          </div>
        </div>
      </div>

      {/* Local Disk Folder Browser Modal */}
      {browseOpen && (
        <div
          className="fixed inset-0 z-[1000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={e => {
            if (e.target === e.currentTarget) setBrowseOpen(false);
          }}
        >
          <div className="w-full max-w-3xl max-h-[86vh] bg-[#0f141e] border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-gray-100 text-xs">
            {/* Modal Header */}
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 bg-[#131a27]">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-teal-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {isEn ? 'Local Disk Genome File Browser' : 'ローカルディスク ゲノムファイル参照'}
                  </h3>
                  <p className="text-[10.5px] text-gray-400">
                    {isEn
                      ? 'Files stay on your disk — streamed via HTTP Range with automatic .fai / .bai / .csi / .tbi detection.'
                      : 'ファイルはコピーせずディスクから直接 Byte-Range 配信します（.fai / .bai / .csi / .tbi 自動検出）。'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBrowseOpen(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Direct File Path Input */}
            <div className="px-4 py-2.5 border-b border-white/10 bg-black/25 space-y-2">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={directFilePath}
                  onChange={e => setDirectFilePath(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') void handleRegisterDirectPath();
                  }}
                  placeholder={
                    isEn
                      ? 'Or paste exact file path directly (e.g. D:\\genomes\\IWGSC_v2.1.fa or sample.bam)...'
                      : 'またはファイルパスを直接貼り付け（例: D:\\genomes\\IWGSC_v2.1.fa や sample.bam）...'
                  }
                  className="flex-1 bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-teal-400"
                />
                <button
                  type="button"
                  onClick={() => void handleRegisterDirectPath()}
                  className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold whitespace-nowrap"
                >
                  {isEn ? 'Open Path' : 'パスを開く'}
                </button>
              </div>

              {/* Drives & Shortcuts */}
              {browseData && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {browseData.drives.map(d => (
                    <button
                      key={d.path}
                      type="button"
                      onClick={() => void fetchBrowseDir(d.path)}
                      className="px-2 py-0.5 rounded bg-white/5 hover:bg-teal-500/20 border border-white/10 text-[10.5px] font-mono text-teal-200"
                    >
                      {d.name}
                    </button>
                  ))}
                  <span className="text-gray-600">|</span>
                  {browseData.shortcuts.map(sc => (
                    <button
                      key={sc.path}
                      type="button"
                      onClick={() => void fetchBrowseDir(sc.path)}
                      className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-[10.5px] text-gray-300"
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Current Directory Bar */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!browseData?.parentDir || browseLoading}
                  onClick={() => browseData?.parentDir && void fetchBrowseDir(browseData.parentDir)}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-35 border border-white/10 text-gray-200"
                  title={isEn ? 'Parent folder' : '上のフォルダへ'}
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <input
                  type="text"
                  value={browsePathInput}
                  onChange={e => setBrowsePathInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') void fetchBrowseDir(browsePathInput);
                  }}
                  className="flex-1 bg-black/45 border border-white/15 rounded-lg px-2.5 py-1 font-mono text-[11px] text-gray-200 outline-none focus:border-teal-400"
                />
                <button
                  type="button"
                  onClick={() => void fetchBrowseDir(browsePathInput)}
                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200"
                >
                  {browseLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* Directory Listing */}
            <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-2">
              {browseLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-gray-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isEn ? 'Reading folder...' : 'フォルダを読み込み中...'}</span>
                </div>
              ) : browseData ? (
                <>
                  {/* Genomics Files in Current Folder */}
                  {browseData.files.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10.5px] font-bold text-teal-300 px-1">
                        {isEn
                          ? `Genomics Files (${browseData.files.length})`
                          : `ゲノム・解析ファイル (${browseData.files.length} 件)`}
                      </div>
                      {browseData.files.map(f => {
                        const badge = kindBadgeStyle(f.kind);
                        const isBuilding = buildingFaiPath === f.filePath;
                        return (
                          <div
                            key={f.filePath}
                            className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-mono font-bold ${badge.cls}`}>
                                  {badge.label}
                                </span>
                                <span className="font-mono font-semibold text-white truncate">{f.name}</span>
                                <span className="text-[10px] font-mono text-gray-400">{formatBytes(f.size)}</span>
                                {f.indexKind ? (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-[9.5px] font-mono flex items-center gap-0.5">
                                    <CheckCircle2 className="w-2.5 h-2.5" />
                                    .{f.indexKind}
                                    {f.gziPath ? '+.gzi' : ''}
                                  </span>
                                ) : f.needsFaiIndex ? (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/35 text-amber-200 text-[9.5px]">
                                    {isEn ? 'No .fai yet' : '.fai 未作成'}
                                  </span>
                                ) : (f.format === 'bam' || f.format === 'cram' || f.compressed) ? (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/35 text-rose-200 text-[9.5px] flex items-center gap-0.5">
                                    <AlertCircle className="w-2.5 h-2.5" />
                                    {isEn ? 'Index missing' : 'インデックスなし'}
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              {f.needsFaiIndex && (
                                <button
                                  type="button"
                                  disabled={isBuilding}
                                  onClick={() => void handleBuildFaiInBrowser(f.filePath)}
                                  className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 text-[10.5px] font-semibold flex items-center gap-1"
                                >
                                  {isBuilding ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileCode2 className="w-3 h-3" />}
                                  <span>{isEn ? 'Build .fai' : '.fai 生成'}</span>
                                </button>
                              )}
                              {f.kind === 'fasta' ? (
                                <button
                                  type="button"
                                  onClick={() => void openLocalFastaAsReference(f.filePath)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-bold"
                                >
                                  {isEn ? 'Set Reference' : 'リファレンスに設定'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void addLocalTrackFromDisk(f.filePath)}
                                  className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10.5px] font-bold"
                                >
                                  {isEn ? '+ Add Track' : '+ トラック追加'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Subfolders */}
                  {browseData.folders.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10.5px] font-bold text-gray-400 px-1">
                        {isEn ? `Folders (${browseData.folders.length})` : `フォルダ (${browseData.folders.length})`}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                        {browseData.folders.map(dir => (
                          <button
                            key={dir.path}
                            type="button"
                            onClick={() => void fetchBrowseDir(dir.path)}
                            className="px-2.5 py-1.5 rounded-lg bg-white/[0.02] hover:bg-white/[0.08] border border-white/10 text-left flex items-center justify-between gap-2 text-gray-200"
                          >
                            <span className="flex items-center gap-1.5 truncate">
                              <FolderOpen className="w-3.5 h-3.5 text-amber-400/80 flex-shrink-0" />
                              <span className="truncate">{dir.name}</span>
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-gray-500 flex-shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {browseData.files.length === 0 && browseData.folders.length === 0 && (
                    <div className="py-10 text-center text-gray-500">
                      {isEn
                        ? 'No folders or supported genomics files found here.'
                        : 'このフォルダにサブフォルダまたは対応ゲノムファイルが見つかりません。'}
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Integrated NCBI BLAST Modal (for current displayed locus or BAM consensus) */}
      <NcbiBlastModal
        isOpen={blastModalState.open}
        onClose={() => setBlastModalState(prev => ({ ...prev, open: false }))}
        initialSequence={blastModalState.sequence}
        initialSeqType="dna"
        initialProgram={blastModalState.program || 'blastn'}
        initialLabel={blastModalState.label}
        onNotify={(type, msg) => addToast(type, msg)}
      />

      {/* GFF3 Region Selection -> BAM Consensus Sequence Modal */}
      <BamConsensusModal
        isOpen={consensusModalState.open}
        onClose={() => setConsensusModalState(prev => ({ ...prev, open: false }))}
        bamTracks={activeTracks
          .filter(t => t.kind === 'alignment' && t.format === 'bam' && t.filePath)
          .map(t => ({ name: t.name, filePath: t.filePath!, indexKind: t.indexKind }))}
        gffTracks={activeTracks
          .filter(t => t.kind === 'annotation' && t.filePath)
          .map(t => ({ name: t.name, filePath: t.filePath! }))}
        fastaPath={activeReference?.mode === 'local_path' ? activeReference.filePath : undefined}
        fastaName={activeReference?.name}
        seedChr={consensusModalState.chr}
        seedStart={consensusModalState.start}
        seedEnd={consensusModalState.end}
        seedStrand={consensusModalState.strand}
        seedLabel={consensusModalState.label}
        seedFeatureId={consensusModalState.featureId}
        seedRegions={consensusModalState.regions}
        onSendToSequenceViewer={async payload => {
          const created = await api.post<{ id: number; name: string }>('/sequences', {
            name: payload.name,
            description: payload.description,
            seq_type: 'dna',
            topology: 'linear',
            sequence: payload.sequence,
            tags: payload.tags,
            annotations: payload.annotations,
            primers: [],
            metadata: payload.metadata,
          });
          addToast(
            'success',
            isEn
              ? `Saved BAM consensus "${payload.name}" to DNA / Protein Viewer!`
              : `BAM コンセンサス配列「${payload.name}」を DNA / Protein Viewer へ保存しました！`
          );
          navigate(`/analysis/sequence?seqId=${created.id}`);
        }}
        onRunBlast={payload => {
          setConsensusModalState(prev => ({ ...prev, open: false }));
          setBlastModalState({
            open: true,
            sequence: payload.sequence,
            program: payload.program,
            label: payload.label,
          });
        }}
        onNotify={(type, msg) => addToast(type, msg)}
      />

      {/* Local Genome Exon-to-FASTA GFF3 Mapper Modal */}
      {activeReference?.mode === 'local_path' && activeReference.filePath && (
        <LocalGff3MapperModal
          open={gff3MapperOpen}
          onClose={() => setGff3MapperOpen(false)}
          fastaPath={activeReference.filePath}
          fastaName={activeReference.name}
          contigs={activeReference.contigs}
          onNotify={(type, msg) => addToast(type, msg)}
          onSavedAndLoadTrack={async (gff3FilePath, jumpLocus) => {
            await addLocalTrackFromDisk(gff3FilePath);
            if (jumpLocus) {
              handleGoLocus(jumpLocus);
            }
          }}
        />
      )}
    </div>
  );
}
