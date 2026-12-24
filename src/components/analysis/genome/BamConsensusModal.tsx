import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  X,
  Dna,
  Loader2,
  CheckSquare,
  Square,
  Copy,
  Download,
  Search,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
} from 'lucide-react';
import { api } from '../../../api/client';

export interface ConsensusRegionSeed {
  id: string;
  name: string;
  type: string;
  chr: string;
  start: number;
  end: number;
  strand: 1 | -1;
  phase?: number;
  parentId?: string;
}

export interface BamTrackOption {
  name: string;
  filePath: string;
  indexKind?: string | null;
}

export interface GffTrackOption {
  name: string;
  filePath: string;
}

interface BamConsensusResult {
  chr: string;
  start: number;
  end: number;
  coreStart?: number;
  coreEnd?: number;
  upstreamBp?: number;
  downstreamBp?: number;
  strand: 1 | -1;
  mode: 'genomic' | 'spliced';
  bamName: string;
  indexKind: string;
  readCount: number;
  length: number;
  consensusSequence: string;
  referenceSequence: string;
  stats: {
    totalBasesEvaluated: number;
    meanDepth: number;
    maxDepth: number;
    minDepthThreshold: number;
    coveredBases: number;
    coveredPercent: number;
    lowCovBases: number;
    snpCount: number;
    hetCount: number;
    indelCount: number;
  };
  variants: Array<{
    genomicPos: number;
    type: 'SNP' | 'HET' | 'INS' | 'DEL';
    ref: string;
    alt: string;
    depth: number;
    counts: string;
  }>;
  annotations: Array<{
    id: string;
    name: string;
    type: string;
    start: number;
    end: number;
    strand: 1 | -1;
    color: string;
    notes?: string;
    translationFrames?: Array<1 | 2 | 3>;
    translationAaOffset?: number;
  }>;
}

export interface BamConsensusModalProps {
  isOpen: boolean;
  onClose: () => void;
  bamTracks: BamTrackOption[];
  gffTracks: GffTrackOption[];
  fastaPath?: string;
  fastaName?: string;
  /** Target locus or selected GFF3 feature(s) */
  seedChr: string;
  seedStart: number;
  seedEnd: number;
  seedStrand?: 1 | -1;
  seedLabel?: string;
  seedFeatureId?: string;
  /** Optional pre-selected multiple GFF3 regions (e.g. from sidebar "Select All") */
  seedRegions?: ConsensusRegionSeed[];
  onSendToSequenceViewer: (payload: {
    name: string;
    description: string;
    sequence: string;
    annotations: BamConsensusResult['annotations'];
    tags: string[];
    metadata: Record<string, any>;
  }) => Promise<void>;
  onRunBlast: (payload: {
    sequence: string;
    program: 'blastn' | 'blastp' | 'blastx';
    label: string;
  }) => void;
  onNotify?: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

export const BamConsensusModal: React.FC<BamConsensusModalProps> = ({
  isOpen,
  onClose,
  bamTracks,
  gffTracks,
  fastaPath,
  fastaName,
  seedChr,
  seedStart,
  seedEnd,
  seedStrand = 1,
  seedLabel,
  seedFeatureId,
  seedRegions,
  onSendToSequenceViewer,
  onRunBlast,
  onNotify,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');

  const [selectedBamPath, setSelectedBamPath] = useState<string>('');
  const [customBamPath, setCustomBamPath] = useState<string>('');
  const [selectedGffPath, setSelectedGffPath] = useState<string>('');

  // Region list & selection checkboxes
  const [loadingChildren, setLoadingChildren] = useState(false);
  const [transcripts, setTranscripts] = useState<
    Array<{ id: string; name: string; start: number; end: number; strand: 1 | -1 }>
  >([]);
  const [selectedTxId, setSelectedTxId] = useState<string>('');
  const [allChildFeatures, setAllChildFeatures] = useState<ConsensusRegionSeed[]>([]);
  const [regionList, setRegionList] = useState<ConsensusRegionSeed[]>([]);
  const [selectedRegionIds, setSelectedRegionIds] = useState<Set<string>>(new Set());

  // Consensus options
  const [mode, setMode] = useState<'genomic' | 'spliced'>('spliced');
  const [strand, setStrand] = useState<1 | -1>(seedStrand);
  const [upstreamBp, setUpstreamBp] = useState<number>(0);
  const [downstreamBp, setDownstreamBp] = useState<number>(0);
  const [reverseComplementOnMinus, setReverseComplementOnMinus] = useState<boolean>(true);
  const [minDepth, setMinDepth] = useState<number>(3);
  const [minBaseQual, setMinBaseQual] = useState<number>(13);
  const [minMapQual, setMinMapQual] = useState<number>(0);
  const [lowCovMode, setLowCovMode] = useState<'N' | 'ref_lower' | 'ref_upper'>(
    fastaPath ? 'ref_lower' : 'N'
  );
  const [useIupac, setUseIupac] = useState<boolean>(true);
  const [includeIndels, setIncludeIndels] = useState<boolean>(true);

  // Computation & Result state
  const [running, setRunning] = useState(false);
  const [savingToSeq, setSavingToSeq] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<BamConsensusResult | null>(null);
  const [showVariants, setShowVariants] = useState(false);

  // Initialize when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setResult(null);
    setShowVariants(false);
    setStrand(seedStrand || 1);
    setLowCovMode(fastaPath ? 'ref_lower' : 'N');

    const defaultBam = bamTracks[0]?.filePath || '';
    setSelectedBamPath(defaultBam);
    const defaultGff = gffTracks[0]?.filePath || '';
    setSelectedGffPath(defaultGff);

    // If multiple GFF3 regions were pre-selected from sidebar, use them directly
    if (seedRegions && seedRegions.length > 0) {
      setRegionList(seedRegions);
      setSelectedRegionIds(new Set(seedRegions.map(r => r.id)));
      setAllChildFeatures(seedRegions);
      setTranscripts([]);
      setMode(seedRegions.length > 1 ? 'spliced' : 'genomic');
      return;
    }

    // Otherwise start with the whole seed span, and query GFF3 child Exons/CDS if a local GFF3 is loaded
    const wholeSpanItem: ConsensusRegionSeed = {
      id: 'whole_span',
      name: seedLabel || `${seedChr}:${seedStart}-${seedEnd}`,
      type: 'region',
      chr: seedChr,
      start: seedStart,
      end: seedEnd,
      strand: seedStrand || 1,
    };
    setRegionList([wholeSpanItem]);
    setSelectedRegionIds(new Set(['whole_span']));
    setMode('genomic');

    if (defaultGff && seedChr && seedStart > 0 && seedEnd >= seedStart) {
      void fetchGffChildren(defaultGff, seedChr, seedStart, seedEnd, seedFeatureId);
    }
  }, [isOpen, seedChr, seedStart, seedEnd, seedStrand, seedLabel, seedFeatureId]);

  const fetchGffChildren = async (
    gffFilePath: string,
    chr: string,
    start: number,
    end: number,
    featureId?: string
  ) => {
    setLoadingChildren(true);
    try {
      const data = await api.post<{
        transcripts: Array<{ id: string; name: string; start: number; end: number; strand: 1 | -1 }>;
        defaultTranscriptId: string;
        allFeatures: ConsensusRegionSeed[];
        cds: ConsensusRegionSeed[];
        exons: ConsensusRegionSeed[];
        utrs: ConsensusRegionSeed[];
      }>('/genome-browser/gff-region-children', {
        filePath: gffFilePath,
        chr,
        start,
        end,
        featureId,
      });

      setTranscripts(data.transcripts || []);
      setSelectedTxId(data.defaultTranscriptId || '');
      setAllChildFeatures(data.allFeatures || []);

      if (data.cds && data.cds.length > 0) {
        setRegionList(data.cds);
        setSelectedRegionIds(new Set(data.cds.map(c => c.id)));
        setStrand(data.cds[0]!.strand);
        setMode('spliced');
      } else if (data.exons && data.exons.length > 0) {
        setRegionList(data.exons);
        setSelectedRegionIds(new Set(data.exons.map(e => e.id)));
        setStrand(data.exons[0]!.strand);
        setMode('spliced');
      }
    } catch (err: any) {
      console.warn('[BamConsensusModal] gff-region-children failed:', err);
    } finally {
      setLoadingChildren(false);
    }
  };

  // Switch between All CDS / All Exons / Full Genomic Span presets
  const applyPresetFilter = (preset: 'cds' | 'exon' | 'full', txIdOverride?: string) => {
    const txId = txIdOverride !== undefined ? txIdOverride : selectedTxId;
    if (preset === 'full') {
      const fullItem: ConsensusRegionSeed = {
        id: 'whole_span',
        name: seedLabel || `${seedChr}:${seedStart}-${seedEnd}`,
        type: 'region',
        chr: seedChr,
        start: seedStart,
        end: seedEnd,
        strand,
      };
      setRegionList([fullItem]);
      setSelectedRegionIds(new Set(['whole_span']));
      setMode('genomic');
      return;
    }

    const matching = allChildFeatures
      .filter(f => f.type.toLowerCase() === preset)
      .filter(f => (!txId || transcripts.length <= 1 ? true : f.parentId === txId))
      .sort((a, b) => a.start - b.start);

    if (matching.length === 0) {
      onNotify?.(
        'info',
        isEn
          ? `No ${preset.toUpperCase()} features found in this GFF3 region`
          : `この GFF3 領域内に ${preset.toUpperCase()} フィーチャーが見つかりません`
      );
      return;
    }
    setRegionList(matching);
    setSelectedRegionIds(new Set(matching.map(m => m.id)));
    setStrand(matching[0]!.strand);
    setMode('spliced');
  };

  const selectedRegions = useMemo(
    () => regionList.filter(r => selectedRegionIds.has(r.id)),
    [regionList, selectedRegionIds]
  );

  const effectiveBamPath = (selectedBamPath === '__custom__' ? customBamPath : selectedBamPath)
    .trim()
    .replace(/^["']|["']$/g, '');

  const handleToggleAllRegions = () => {
    if (selectedRegionIds.size === regionList.length) {
      setSelectedRegionIds(new Set());
    } else {
      setSelectedRegionIds(new Set(regionList.map(r => r.id)));
    }
  };

  const handleToggleOneRegion = (id: string) => {
    setSelectedRegionIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleRunConsensus = async () => {
    if (!effectiveBamPath) {
      setErrorMsg(
        isEn
          ? 'Please load a local BAM file (+ .bai/.csi) via "Open Local Disk" or enter its local path above.'
          : '先に「ローカルフォルダから開く」で BAM ファイル（+ .bai/.csi）を読み込むか、上の入力欄にローカルパスを指定してください。'
      );
      return;
    }
    if (selectedRegions.length === 0) {
      setErrorMsg(
        isEn ? 'Select at least one region from the list.' : '対象領域を 1 つ以上選択してください。'
      );
      return;
    }

    setRunning(true);
    setErrorMsg(null);
    setResult(null);

    try {
      const res = await api.post<BamConsensusResult>('/genome-browser/bam-consensus', {
        bamPath: effectiveBamPath,
        fastaPath: fastaPath || undefined,
        chr: selectedRegions[0]!.chr || seedChr,
        regions: selectedRegions.map(r => ({
          start: r.start,
          end: r.end,
          name: r.name,
          type: r.type,
          phase: r.phase || 0,
        })),
        strand,
        mode,
        upstreamBp: Math.max(0, Math.min(10000, upstreamBp || 0)),
        downstreamBp: Math.max(0, Math.min(10000, downstreamBp || 0)),
        minDepth,
        minBaseQual,
        minMapQual,
        lowCovMode,
        useIupac,
        includeIndels,
        reverseComplementOnMinus,
      });
      setResult(res);
      onNotify?.(
        'success',
        isEn
          ? `Generated BAM consensus (${res.length.toLocaleString()} bp, mean depth ${res.stats.meanDepth}×)`
          : `BAM コンセンサス配列を生成しました（${res.length.toLocaleString()} bp, 平均深度 ${res.stats.meanDepth}×）`
      );
    } catch (err: any) {
      setErrorMsg(
        err?.message || (isEn ? 'Failed to compute BAM consensus' : 'BAM コンセンサス配列の生成に失敗しました')
      );
    } finally {
      setRunning(false);
    }
  };

  const fastaFormatted = useMemo(() => {
    if (!result) return '';
    const flankTag =
      (result.upstreamBp || 0) > 0 || (result.downstreamBp || 0) > 0
        ? ` (-${result.upstreamBp || 0}/+${result.downstreamBp || 0}bp)`
        : '';
    const hdr = `>${(seedLabel || `${result.chr}_${result.start}_${result.end}`).replace(/\s+/g, '_')}_consensus_${result.mode} | ${result.bamName} | ${result.chr}:${result.start}-${result.end}${flankTag} (${result.strand === 1 ? '+' : '-'}) | ${result.length}bp depth=${result.stats.meanDepth}x`;
    const lines = [hdr];
    for (let i = 0; i < result.consensusSequence.length; i += 70) {
      lines.push(result.consensusSequence.slice(i, i + 70));
    }
    return lines.join('\n') + '\n';
  }, [result, seedLabel]);

  const handleDownloadFasta = () => {
    if (!fastaFormatted || !result) return;
    const blob = new Blob([fastaFormatted], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(seedLabel || result.chr).replace(/[^a-zA-Z0-9._-]/g, '_')}_consensus.fa`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 800);
  };

  const handleSaveToViewer = async () => {
    if (!result) return;
    setSavingToSeq(true);
    try {
      const baseLabel = seedLabel || `${result.chr}:${result.start}-${result.end}`;
      const flankSuffix =
        (result.upstreamBp || 0) > 0 || (result.downstreamBp || 0) > 0
          ? ` (-${result.upstreamBp || 0}/+${result.downstreamBp || 0} bp)`
          : '';
      await onSendToSequenceViewer({
        name: `${baseLabel} — BAM Consensus (${result.mode === 'spliced' ? 'Spliced' : 'Genomic'}${flankSuffix})`,
        description: `Consensus from ${result.bamName} (${result.chr}:${result.start.toLocaleString()}-${result.end.toLocaleString()}, ${result.strand === 1 ? '+' : '-'} strand, mean depth ${result.stats.meanDepth}×, ${result.stats.coveredPercent}% cov, SNPs=${result.stats.snpCount}, Het=${result.stats.hetCount}, Indels=${result.stats.indelCount})`,
        sequence: result.consensusSequence.toUpperCase(),
        annotations: result.annotations,
        tags: ['BAM Consensus', result.mode.toUpperCase(), result.chr],
        metadata: {
          source: 'bam_consensus',
          bam_path: effectiveBamPath,
          fasta_path: fastaPath,
          chr: result.chr,
          start: result.start,
          end: result.end,
          strand: result.strand,
          mean_depth: result.stats.meanDepth,
        },
      });
      onClose();
    } finally {
      setSavingToSeq(false);
    }
  };

  if (!isOpen) return null;

  const hasCdsInGff = allChildFeatures.some(f => f.type.toLowerCase() === 'cds');
  const hasExonInGff = allChildFeatures.some(f => f.type.toLowerCase() === 'exon');

  return (
    <div
      className="fixed inset-0 z-[1000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#0f141e] border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-gray-100 text-xs">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 bg-gradient-to-r from-emerald-950/60 via-[#121926] to-sky-950/50 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center flex-shrink-0">
              <Layers className="w-4 h-4 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">
                {isEn
                  ? 'GFF3 Region → BAM Consensus Sequence'
                  : 'GFF3 指定領域 → BAM コンセンサス配列生成'}
              </h3>
              <p className="text-[11px] text-gray-400 truncate">
                {seedLabel ? `${seedLabel} · ` : ''}
                {seedChr}:{seedStart.toLocaleString()}–{seedEnd.toLocaleString()} ({strand === 1 ? '+' : '-'})
                {fastaName ? ` · Ref: ${fastaName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3.5">
          {/* 1. Source BAM & GFF3 Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] text-gray-400 block mb-1 font-semibold">
                {isEn ? 'Source BAM File (.bai / .csi indexed)' : '対象 BAM ファイル（.bai / .csi 対応）'}
              </label>
              <select
                value={selectedBamPath}
                onChange={e => setSelectedBamPath(e.target.value)}
                className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none focus:border-emerald-400"
              >
                {bamTracks.length === 0 && (
                  <option value="" className="bg-[#161b22]">
                    {isEn ? '-- No local BAM track loaded --' : '-- ローカル BAM 未読み込み --'}
                  </option>
                )}
                {bamTracks.map(b => (
                  <option key={b.filePath} value={b.filePath} className="bg-[#161b22]">
                    {b.name} {b.indexKind ? `[.${b.indexKind}]` : ''}
                  </option>
                ))}
                <option value="__custom__" className="bg-[#161b22]">
                  {isEn ? '+ Specify custom local .bam path...' : '+ ローカル .bam パスを直接入力...'}
                </option>
              </select>
              {(selectedBamPath === '__custom__' || bamTracks.length === 0) && (
                <input
                  type="text"
                  value={customBamPath}
                  onChange={e => {
                    setSelectedBamPath('__custom__');
                    setCustomBamPath(e.target.value);
                  }}
                  placeholder={isEn ? 'e.g. D:\\rnaseq\\sample1.bam' : '例: D:\\rnaseq\\sample1.bam'}
                  className="mt-1.5 w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none focus:border-emerald-400"
                />
              )}
            </div>

            <div>
              <label className="text-[11px] text-gray-400 block mb-1 font-semibold">
                {isEn ? 'GFF3 / GTF Annotation Source (for Exon/CDS sub-regions)' : 'GFF3 / GTF ソース（Exon / CDS 自動展開）'}
              </label>
              <select
                value={selectedGffPath}
                onChange={e => {
                  const p = e.target.value;
                  setSelectedGffPath(p);
                  if (p) void fetchGffChildren(p, seedChr, seedStart, seedEnd, seedFeatureId);
                }}
                className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none focus:border-amber-400"
              >
                {gffTracks.length === 0 ? (
                  <option value="" className="bg-[#161b22]">
                    {isEn ? 'Current region / manually selected' : '現在の指定領域のみ'}
                  </option>
                ) : (
                  gffTracks.map(g => (
                    <option key={g.filePath} value={g.filePath} className="bg-[#161b22]">
                      {g.name}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {/* 2. Target GFF3 Regions / Exon Checklist */}
          <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-bold text-amber-200 text-xs">
                  {isEn
                    ? `Target Regions (${selectedRegions.length}/${regionList.length} selected)`
                    : `対象 GFF3 領域 (${selectedRegions.length}/${regionList.length} 件選択)`}
                </span>
                {loadingChildren && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />}
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {hasCdsInGff && (
                  <button
                    type="button"
                    onClick={() => applyPresetFilter('cds')}
                    className="px-2 py-0.5 rounded-md bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-sky-200 text-[10.5px] font-semibold"
                  >
                    {isEn ? 'All CDS' : '全CDS選択'}
                  </button>
                )}
                {hasExonInGff && (
                  <button
                    type="button"
                    onClick={() => applyPresetFilter('exon')}
                    className="px-2 py-0.5 rounded-md bg-teal-500/20 hover:bg-teal-500/35 border border-teal-400/40 text-teal-200 text-[10.5px] font-semibold"
                  >
                    {isEn ? 'All Exons' : '全Exon選択'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => applyPresetFilter('full')}
                  className="px-2 py-0.5 rounded-md bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 text-[10.5px] font-semibold"
                >
                  {isEn ? 'Full Genomic Span' : '遺伝子全域'}
                </button>
                <button
                  type="button"
                  onClick={handleToggleAllRegions}
                  className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/15 border border-white/15 text-gray-200 text-[10.5px] font-semibold"
                >
                  {selectedRegionIds.size === regionList.length
                    ? isEn
                      ? 'Deselect All'
                      : '全解除'
                    : isEn
                    ? 'Select All'
                    : '全選択'}
                </button>
              </div>
            </div>

            {/* Transcript isoform selector when gene has multiple mRNAs */}
            {transcripts.length > 1 && (
              <div className="flex items-center gap-2 text-[11px]">
                <span className="text-gray-400">{isEn ? 'Isoform:' : '転写産物:'}</span>
                <select
                  value={selectedTxId}
                  onChange={e => {
                    const nextId = e.target.value;
                    setSelectedTxId(nextId);
                    applyPresetFilter(hasCdsInGff ? 'cds' : 'exon', nextId);
                  }}
                  className="bg-black/50 border border-white/15 rounded px-2 py-0.5 font-mono text-[11px] text-white outline-none"
                >
                  {transcripts.map(tx => (
                    <option key={tx.id} value={tx.id} className="bg-[#161b22]">
                      {tx.name} ({tx.start.toLocaleString()}–{tx.end.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="max-h-36 overflow-y-auto custom-scrollbar grid grid-cols-1 sm:grid-cols-2 gap-1 pr-1">
              {regionList.map((r, idx) => {
                const checked = selectedRegionIds.has(r.id);
                return (
                  <button
                    key={`${r.id}-${idx}`}
                    type="button"
                    onClick={() => handleToggleOneRegion(r.id)}
                    className={`p-1.5 rounded-lg border text-left flex items-center gap-2 transition-colors ${
                      checked
                        ? 'bg-emerald-500/15 border-emerald-400/45 text-white'
                        : 'bg-black/30 border-white/10 text-gray-400 hover:border-white/20'
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-gray-500 flex-shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="px-1 rounded bg-white/10 text-[9px] font-mono text-amber-200 uppercase">
                          {r.type}
                        </span>
                        <span className="font-semibold truncate text-[11px]">{r.name}</span>
                      </div>
                      <div className="text-[9.5px] font-mono text-gray-400">
                        {r.chr}:{r.start.toLocaleString()}..{r.end.toLocaleString()} (
                        {(r.end - r.start + 1).toLocaleString()} bp, {r.strand === 1 ? '+' : '-'})
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Consensus Parameters */}
          <div className="p-3 rounded-xl bg-black/30 border border-white/10 space-y-2.5">
            {/* Upstream (5') & Downstream (3') Flank Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pb-2.5 border-b border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[11px] font-semibold text-amber-300">
                  {isEn ? "Upstream (5' flank)" : "上流領域 (5' 側拡張)"}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {[0, 200, 500, 1000, 2000].map(bp => (
                    <button
                      key={`up-${bp}`}
                      type="button"
                      onClick={() => setUpstreamBp(bp)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                        upstreamBp === bp
                          ? 'bg-amber-500/30 border-amber-400 text-amber-100 font-bold'
                          : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                      }`}
                    >
                      {bp === 0 ? '0' : bp >= 1000 ? `${bp / 1000}kb` : `${bp}`}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    step={100}
                    value={upstreamBp}
                    onChange={e => setUpstreamBp(Math.max(0, Math.min(10000, Number(e.target.value) || 0)))}
                    className="w-16 bg-black/50 border border-white/15 rounded px-1.5 py-0.5 text-[10.5px] font-mono text-white text-right outline-none focus:border-amber-400"
                  />
                  <span className="text-[10px] text-gray-400">bp</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[11px] font-semibold text-teal-300">
                  {isEn ? "Downstream (3' flank)" : "下流領域 (3' 側拡張)"}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {[0, 200, 500, 1000, 2000].map(bp => (
                    <button
                      key={`dn-${bp}`}
                      type="button"
                      onClick={() => setDownstreamBp(bp)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                        downstreamBp === bp
                          ? 'bg-teal-500/30 border-teal-400 text-teal-100 font-bold'
                          : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                      }`}
                    >
                      {bp === 0 ? '0' : bp >= 1000 ? `${bp / 1000}kb` : `${bp}`}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    step={100}
                    value={downstreamBp}
                    onChange={e => setDownstreamBp(Math.max(0, Math.min(10000, Number(e.target.value) || 0)))}
                    className="w-16 bg-black/50 border border-white/15 rounded px-1.5 py-0.5 text-[10.5px] font-mono text-white text-right outline-none focus:border-teal-400"
                  />
                  <span className="text-[10px] text-gray-400">bp</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="text-[10.5px] text-gray-400 block mb-1">
                  {isEn ? 'Assembly Mode' : '出力モード'}
                </label>
                <select
                  value={mode}
                  onChange={e => setMode(e.target.value as 'genomic' | 'spliced')}
                  className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white outline-none"
                >
                  <option value="spliced" className="bg-[#161b22]">
                    {isEn ? 'Spliced (Concatenate Selected)' : 'Spliced（選択Exon/CDS連結）'}
                  </option>
                  <option value="genomic" className="bg-[#161b22]">
                    {isEn ? 'Genomic (Full Span + Introns)' : 'Genomic（イントロン含む全域）'}
                  </option>
                </select>
              </div>

              <div>
                <label className="text-[10.5px] text-gray-400 block mb-1">
                  {isEn ? 'Min Read Depth' : '最小リード深度 (Min Depth)'}
                </label>
                <select
                  value={minDepth}
                  onChange={e => setMinDepth(Number(e.target.value))}
                  className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1 text-[11px] font-mono text-white outline-none"
                >
                  {[1, 2, 3, 5, 10, 20].map(d => (
                    <option key={d} value={d} className="bg-[#161b22]">
                      ≥ {d}×
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10.5px] text-gray-400 block mb-1">
                  {isEn ? 'Low-Coverage Fallback' : '低カバレッジ部位の補完'}
                </label>
                <select
                  value={lowCovMode}
                  onChange={e => setLowCovMode(e.target.value as 'N' | 'ref_lower' | 'ref_upper')}
                  className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white outline-none"
                >
                  <option value="N" className="bg-[#161b22]">
                    {isEn ? 'Mask with N' : 'N でマスク'}
                  </option>
                  <option value="ref_lower" className="bg-[#161b22]">
                    {isEn ? 'Lowercase Reference (a/t/g/c)' : 'リファレンス小文字補完 (a/t/g/c)'}
                  </option>
                  <option value="ref_upper" className="bg-[#161b22]">
                    {isEn ? 'Uppercase Reference (A/T/G/C)' : 'リファレンス大文字補完'}
                  </option>
                </select>
              </div>

              <div>
                <label className="text-[10.5px] text-gray-400 block mb-1">
                  {isEn ? 'Min Base / Map Qual' : '最小品質 (BQ / MQ)'}
                </label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={minBaseQual}
                    onChange={e => setMinBaseQual(Math.max(0, Number(e.target.value) || 0))}
                    title="Min Base Quality (Phred)"
                    className="w-1/2 bg-black/50 border border-white/15 rounded-lg px-1.5 py-1 text-[11px] font-mono text-white text-center outline-none"
                  />
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={minMapQual}
                    onChange={e => setMinMapQual(Math.max(0, Number(e.target.value) || 0))}
                    title="Min Mapping Quality (MAPQ)"
                    className="w-1/2 bg-black/50 border border-white/15 rounded-lg px-1.5 py-1 text-[11px] font-mono text-white text-center outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-gray-200">
              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useIupac}
                  onChange={e => setUseIupac(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>
                  {isEn
                    ? 'Heterozygous IUPAC codes (R/Y/S/W/K/M ≥25%)'
                    : 'ヘテロ部位を IUPAC 塩基で表記 (R/Y/S/W/K/M ≥25%)'}
                </span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeIndels}
                  onChange={e => setIncludeIndels(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>{isEn ? 'Call majority Indels (≥50%)' : '多数派の挿入・欠失 (Indel ≥50%) を反映'}</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={reverseComplementOnMinus}
                  onChange={e => setReverseComplementOnMinus(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>
                  {isEn
                    ? "Auto reverse-complement on '-' strand"
                    : "'-' 鎖遺伝子は自動で逆相補 (5'→3')"}
                </span>
              </label>
            </div>
          </div>

          {/* Run Button */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={running || selectedRegions.length === 0}
              onClick={handleRunConsensus}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-bold flex items-center gap-1.5 shadow-md"
            >
              {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>
                {running
                  ? isEn
                    ? 'Computing BAM pileup & consensus...'
                    : 'BAM パイルアップ＆コンセンサス計算中...'
                  : isEn
                  ? 'Generate Consensus Sequence from BAM'
                  : 'BAM からコンセンサス配列を生成'}
              </span>
            </button>
          </div>

          {/* Error */}
          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              <div className="leading-relaxed">{errorMsg}</div>
            </div>
          )}

          {/* Result Panel */}
          {result && (
            <div className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-400/35 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>
                    {isEn ? 'Consensus Ready' : 'コンセンサス配列を生成しました'} (
                    {result.length.toLocaleString()} bp · {result.readCount.toLocaleString()} reads)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={savingToSeq}
                    onClick={handleSaveToViewer}
                    className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-bold flex items-center gap-1"
                  >
                    {savingToSeq ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Dna className="w-3.5 h-3.5" />}
                    <span>{isEn ? 'Open in DNA Viewer' : 'DNA Viewerへ送る'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunBlast({
                        sequence: result.consensusSequence.toUpperCase(),
                        program: 'blastn',
                        label: `${seedLabel || result.chr} (BAM Consensus)`,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-sky-600/30 hover:bg-sky-600/50 border border-sky-400/45 text-sky-100 font-semibold flex items-center gap-1"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>BLASTn</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunBlast({
                        sequence: result.consensusSequence.toUpperCase(),
                        program: 'blastp',
                        label: `${seedLabel || result.chr} (BAM Consensus Translated)`,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600/30 hover:bg-emerald-600/50 border border-emerald-400/45 text-emerald-100 font-semibold flex items-center gap-1"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>{isEn ? 'AA→BLASTp' : '翻訳BLASTp'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(fastaFormatted);
                      onNotify?.('info', isEn ? 'Copied consensus FASTA' : 'コンセンサス FASTA をコピーしました');
                    }}
                    className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/15 text-gray-200 flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Copy' : 'コピー'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadFasta}
                    className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/15 text-gray-200 flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>.fa</span>
                  </button>
                </div>
              </div>

              {/* QC Stat Chips */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 font-mono text-center">
                <div className="p-1.5 rounded-lg bg-black/35 border border-white/10">
                  <div className="text-[9.5px] text-gray-400">{isEn ? 'Mean Depth' : '平均深度'}</div>
                  <div className="text-xs font-bold text-sky-300">{result.stats.meanDepth}×</div>
                </div>
                <div className="p-1.5 rounded-lg bg-black/35 border border-white/10">
                  <div className="text-[9.5px] text-gray-400">{isEn ? 'Covered' : 'カバー率'}</div>
                  <div className="text-xs font-bold text-emerald-300">{result.stats.coveredPercent}%</div>
                </div>
                <div className="p-1.5 rounded-lg bg-black/35 border border-white/10">
                  <div className="text-[9.5px] text-gray-400">SNPs</div>
                  <div className="text-xs font-bold text-rose-300">{result.stats.snpCount}</div>
                </div>
                <div className="p-1.5 rounded-lg bg-black/35 border border-white/10">
                  <div className="text-[9.5px] text-gray-400">Het (IUPAC)</div>
                  <div className="text-xs font-bold text-amber-300">{result.stats.hetCount}</div>
                </div>
                <div className="p-1.5 rounded-lg bg-black/35 border border-white/10">
                  <div className="text-[9.5px] text-gray-400">Indels</div>
                  <div className="text-xs font-bold text-violet-300">{result.stats.indelCount}</div>
                </div>
                <div className="p-1.5 rounded-lg bg-black/35 border border-white/10">
                  <div className="text-[9.5px] text-gray-400">{isEn ? 'Low Cov' : '低深度'}</div>
                  <div className="text-xs font-bold text-gray-300">{result.stats.lowCovBases} bp</div>
                </div>
              </div>

              {/* Variant Diffs vs Reference (Expandable) */}
              {result.variants.length > 0 && (
                <div className="rounded-lg bg-black/35 border border-white/10 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowVariants(v => !v)}
                    className="w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-semibold text-amber-200 hover:bg-white/5"
                  >
                    <span>
                      {isEn
                        ? `Detected Differences vs Reference (${result.variants.length})`
                        : `リファレンスとの差分（変異・Indel: ${result.variants.length} 箇所）`}
                    </span>
                    {showVariants ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                  {showVariants && (
                    <div className="max-h-40 overflow-y-auto custom-scrollbar border-t border-white/10">
                      <table className="w-full text-[10.5px] font-mono">
                        <thead className="bg-white/5 text-gray-400">
                          <tr>
                            <th className="px-2 py-1 text-left">Pos</th>
                            <th className="px-2 py-1 text-left">Type</th>
                            <th className="px-2 py-1 text-left">Ref → Cons</th>
                            <th className="px-2 py-1 text-right">Depth</th>
                            <th className="px-2 py-1 text-left">Counts</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {result.variants.slice(0, 150).map((v, i) => (
                            <tr key={`${v.genomicPos}-${v.type}-${i}`} className="hover:bg-white/[0.04]">
                              <td className="px-2 py-1 text-gray-300">{v.genomicPos.toLocaleString()}</td>
                              <td className="px-2 py-1">
                                <span
                                  className={`px-1 rounded text-[9.5px] font-bold ${
                                    v.type === 'SNP'
                                      ? 'bg-rose-500/25 text-rose-200'
                                      : v.type === 'HET'
                                      ? 'bg-amber-500/25 text-amber-200'
                                      : 'bg-violet-500/25 text-violet-200'
                                  }`}
                                >
                                  {v.type}
                                </span>
                              </td>
                              <td className="px-2 py-1 text-emerald-300 font-bold">
                                {v.ref} → {v.alt}
                              </td>
                              <td className="px-2 py-1 text-right text-sky-300">{v.depth}×</td>
                              <td className="px-2 py-1 text-gray-400">{v.counts}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* FASTA Sequence Preview */}
              <textarea
                readOnly
                rows={5}
                value={fastaFormatted}
                className="w-full bg-black/55 border border-white/15 rounded-lg p-2.5 font-mono text-[10.5px] text-emerald-200 break-all outline-none"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
