import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  X,
  Download,
  Copy,
  Check,
  Loader2,
  FileCode2,
  Globe,
  Dna,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { api } from '../../../api/client';
import type { BioSequence } from './sequenceTypes';
import {
  exportToGff3,
  parseEnsemblGenomicContext,
  saveTextFileToDisk,
} from './bioinformaticsEngine';

export interface EnsemblDirectGff3Seed {
  server?: 'ensembl' | 'ensemblgenomes';
  geneId: string;
  geneSymbol?: string;
  transcriptId?: string;
  seqRegion?: string;
  species?: string;
  assembly?: string;
  transcriptCount?: number;
}

interface Gff3ExportModalProps {
  open: boolean;
  onClose: () => void;
  /** Existing sequence in LabFlow DNA/Protein Viewer (optional if directEnsembl is provided) */
  sequence?: BioSequence | null;
  /** Direct Ensembl lookup seed (from EnsemblImportPanel before/without importing) */
  directEnsembl?: EnsemblDirectGff3Seed | null;
  onNotify?: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

type Gff3Mode = 'ensembl_api' | 'annotations_genomic' | 'annotations_local';

interface EnsemblGff3ApiResponse {
  filename: string;
  gff3: string;
  seqId: string;
  originalSeqRegion: string;
  start: number;
  end: number;
  strand: string;
  summary: {
    genes: number;
    transcripts: number;
    exons: number;
    cds: number;
    utrs: number;
  };
}

export const Gff3ExportModal: React.FC<Gff3ExportModalProps> = ({
  open,
  onClose,
  sequence,
  directEnsembl,
  onNotify,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');

  const ensemblCtx = useMemo(
    () => (sequence ? parseEnsemblGenomicContext(sequence.metadata, sequence.sequence.length) : null),
    [sequence]
  );

  const hasEnsemblApiSource = Boolean(
    directEnsembl?.geneId || ensemblCtx?.geneId || ensemblCtx?.transcriptId
  );
  const canUseLocalGenomic = Boolean(sequence && sequence.seq_type === 'dna' && ensemblCtx?.canMapLocalToGenomic);
  const canUseLocalSeq = Boolean(sequence && sequence.seq_type === 'dna');

  const defaultMode: Gff3Mode = useMemo(() => {
    if (directEnsembl) return 'ensembl_api';
    if (canUseLocalGenomic) return 'annotations_genomic';
    if (hasEnsemblApiSource) return 'ensembl_api';
    return 'annotations_local';
  }, [directEnsembl, canUseLocalGenomic, hasEnsemblApiSource]);

  const [mode, setMode] = useState<Gff3Mode>(defaultMode);
  const [customSeqId, setCustomSeqId] = useState<string>('');
  const [customFilename, setCustomFilename] = useState<string>('');
  const [includeAllTranscripts, setIncludeAllTranscripts] = useState<boolean>(false);
  const [includeUtr, setIncludeUtr] = useState<boolean>(true);
  const [includeFlanksAndCustom, setIncludeFlanksAndCustom] = useState<boolean>(false);
  const [includeFasta, setIncludeFasta] = useState<boolean>(false);

  const [apiLoading, setApiLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiResult, setApiResult] = useState<EnsemblGff3ApiResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  const defaultSeqIdPlaceholder = useMemo(() => {
    if (mode === 'annotations_local') {
      return (
        ensemblCtx?.geneSymbol ||
        ensemblCtx?.geneId ||
        sequence?.name?.replace(/\s+/g, '_').slice(0, 40) ||
        'seq1'
      );
    }
    return directEnsembl?.seqRegion || ensemblCtx?.seqRegion || 'chr1';
  }, [mode, directEnsembl, ensemblCtx, sequence]);

  // Reset modal defaults whenever opened for a new gene/sequence
  useEffect(() => {
    if (!open) return;
    setMode(defaultMode);
    setCustomSeqId('');
    setCustomFilename('');
    setIncludeAllTranscripts(false);
    setIncludeUtr(true);
    setIncludeFlanksAndCustom(false);
    setIncludeFasta(false);
    setApiError(null);
    setApiResult(null);
    setCopied(false);
  }, [open, defaultMode, sequence?.id, directEnsembl?.geneId, directEnsembl?.transcriptId]);

  // Fetch Ensembl GFF3 via backend when in `ensembl_api` mode
  const fetchEnsemblGff3 = useCallback(async () => {
    const geneId = directEnsembl?.geneId || ensemblCtx?.geneId || '';
    const transcriptId = directEnsembl?.transcriptId || ensemblCtx?.transcriptId || '';
    const server = directEnsembl?.server || ensemblCtx?.server;
    if (!geneId && !transcriptId) return;

    setApiLoading(true);
    setApiError(null);
    try {
      const res = await api.post<EnsemblGff3ApiResponse>('/sequences/ensembl/gff3', {
        server,
        geneId,
        transcriptId: transcriptId || undefined,
        includeAllTranscripts,
        includeUtr,
        customSeqId: customSeqId.trim() || undefined,
      });
      setApiResult(res);
    } catch (err: any) {
      setApiError(
        err?.message || (isEn ? 'Failed to generate GFF3 from Ensembl' : 'Ensembl からの GFF3 生成に失敗しました')
      );
      setApiResult(null);
    } finally {
      setApiLoading(false);
    }
  }, [directEnsembl, ensemblCtx, includeAllTranscripts, includeUtr, customSeqId, isEn]);

  // Auto-fetch when switching to Ensembl API mode or changing isoform/UTR options
  useEffect(() => {
    if (!open || mode !== 'ensembl_api') return;
    const t = window.setTimeout(() => {
      void fetchEnsemblGff3();
    }, 200);
    return () => window.clearTimeout(t);
  }, [open, mode, fetchEnsemblGff3]);

  // Client-side GFF3 generation for `annotations_genomic` and `annotations_local`
  const localResult = useMemo(() => {
    if (!open || mode === 'ensembl_api' || !sequence || sequence.seq_type !== 'dna') return null;
    return exportToGff3(sequence, {
      coordinateMode: mode === 'annotations_genomic' ? 'genomic' : 'local',
      customSeqId: customSeqId.trim() || undefined,
      includeFlanksAndCustom,
      includeFasta: mode === 'annotations_local' && includeFasta,
    });
  }, [open, mode, sequence, customSeqId, includeFlanksAndCustom, includeFasta]);

  const activeGff3Text = mode === 'ensembl_api' ? apiResult?.gff3 || '' : localResult?.gff3 || '';
  const defaultFilename = mode === 'ensembl_api' ? apiResult?.filename || 'gene.gff3' : localResult?.filename || 'sequence.gff3';
  const activeFilename = useMemo(() => {
    const raw = (customFilename.trim() || defaultFilename).replace(/[\\/]+/g, '_');
    return /\.(gff3|gff)$/i.test(raw) ? raw : `${raw}.gff3`;
  }, [customFilename, defaultFilename]);
  const activeSummary = mode === 'ensembl_api' ? apiResult?.summary : localResult?.summary;
  const activeSeqId = mode === 'ensembl_api' ? apiResult?.seqId : localResult?.seqId;
  const activeSpan =
    mode === 'ensembl_api' && apiResult
      ? `${apiResult.seqId}:${apiResult.start.toLocaleString()}-${apiResult.end.toLocaleString()} (${apiResult.strand})`
      : localResult
      ? `${localResult.seqId}:${localResult.start.toLocaleString()}-${localResult.end.toLocaleString()}`
      : '';

  const previewLines = useMemo(() => {
    if (!activeGff3Text) return '';
    const lines = activeGff3Text.split('\n');
    if (lines.length <= 40) return activeGff3Text;
    return `${lines.slice(0, 40).join('\n')}\n... (+${lines.length - 40} more lines)`;
  }, [activeGff3Text]);

  const handleSaveFile = async () => {
    if (!activeGff3Text) return;
    setSaving(true);
    try {
      const outcome = await saveTextFileToDisk(
        activeGff3Text,
        activeFilename,
        '.gff3',
        'GFF3 Gene Annotation File'
      );
      if (outcome !== 'cancelled') {
        onNotify?.(
          'success',
          isEn
            ? `Saved GFF3 file "${activeFilename}"`
            : `GFF3 ファイル「${activeFilename}」を保存しました`
        );
      }
    } catch (err: any) {
      onNotify?.(
        'error',
        err?.message || (isEn ? 'Failed to save GFF3 file' : 'GFF3 ファイルの保存に失敗しました')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!activeGff3Text) return;
    try {
      await navigator.clipboard.writeText(activeGff3Text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      onNotify?.('info', isEn ? 'Copied GFF3 to clipboard' : 'GFF3 テキストをクリップボードにコピーしました');
    } catch {
      // ignore clipboard errors
    }
  };

  if (!open) return null;

  const titleGene =
    directEnsembl?.geneSymbol ||
    directEnsembl?.geneId ||
    ensemblCtx?.geneSymbol ||
    sequence?.name ||
    'GFF3';

  return (
    <div
      className="fixed inset-0 z-[1000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[88vh] bg-[#0f141e] border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-gray-100 text-xs">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 bg-[#131a27] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center flex-shrink-0">
              <FileCode2 className="w-4 h-4 text-amber-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">
                {isEn ? `Export GFF3 Annotation — ${titleGene}` : `GFF3 ファイル作成・保存 — ${titleGene}`}
              </h3>
              <p className="text-[10.5px] text-gray-400 truncate">
                {isEn
                  ? 'Standard GFF3 v3 (gene → mRNA → exon / UTR / CDS with exact splice phases) ready for IGV, Genome Browser & gffread.'
                  : 'IGV・ゲノムビューア・gffread 互換の標準 GFF3 v3（gene → mRNA → exon / UTR / 位相付き CDS）を生成します。'}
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
        <div className="p-4 overflow-y-auto custom-scrollbar space-y-3.5">
          {/* Source / Coordinate Mode Selector */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-gray-300 block">
              {isEn ? 'Coordinate System & Source' : '座標系・データソース'}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              {canUseLocalGenomic && (
                <button
                  type="button"
                  onClick={() => setMode('annotations_genomic')}
                  className={`p-2 rounded-xl border text-left transition-all ${
                    mode === 'annotations_genomic'
                      ? 'bg-emerald-500/20 border-emerald-400 text-white'
                      : 'bg-white/[0.03] border-white/10 text-gray-300 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center gap-1 font-bold text-[11px]">
                    <Dna className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{isEn ? 'Genomic (Current)' : 'ゲノム座標 (現在の編集反映)'}</span>
                  </div>
                  <div className="text-[9.5px] text-gray-400 mt-0.5 leading-snug">
                    {isEn
                      ? 'Instant export on chromosome coordinates including LabFlow edits'
                      : '染色体座標で即時生成（LabFlow上の手動アノテーションも反映）'}
                  </div>
                </button>
              )}

              {hasEnsemblApiSource && (
                <button
                  type="button"
                  onClick={() => setMode('ensembl_api')}
                  className={`p-2 rounded-xl border text-left transition-all ${
                    mode === 'ensembl_api'
                      ? 'bg-amber-500/20 border-amber-400 text-white'
                      : 'bg-white/[0.03] border-white/10 text-gray-300 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center gap-1 font-bold text-[11px]">
                    <Globe className="w-3.5 h-3.5 text-amber-400" />
                    <span>{isEn ? 'Ensembl Official (API)' : 'Ensembl 公式座標 (API取得)'}</span>
                  </div>
                  <div className="text-[9.5px] text-gray-400 mt-0.5 leading-snug">
                    {isEn
                      ? 'Exact chromosome coords, supports all transcript isoforms'
                      : 'Ensemblから最新構造を取得（全アイソフォーム出力・cDNA/CDSからも可）'}
                  </div>
                </button>
              )}

              {canUseLocalSeq && (
                <button
                  type="button"
                  onClick={() => setMode('annotations_local')}
                  className={`p-2 rounded-xl border text-left transition-all ${
                    mode === 'annotations_local'
                      ? 'bg-sky-500/20 border-sky-400 text-white'
                      : 'bg-white/[0.03] border-white/10 text-gray-300 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center gap-1 font-bold text-[11px]">
                    <FileCode2 className="w-3.5 h-3.5 text-sky-400" />
                    <span>{isEn ? 'Local Sequence (1..N)' : 'ローカル配列座標 (1..N bp)'}</span>
                  </div>
                  <div className="text-[9.5px] text-gray-400 mt-0.5 leading-snug">
                    {isEn
                      ? 'Matches the .fasta exported from LabFlow (optional ##FASTA)'
                      : 'LabFlowから書き出した .fasta と対になる 1始まりの座標'}
                  </div>
                </button>
              )}
            </div>
          </div>

          {/* Length mismatch warning when local edits occurred on genomic slice */}
          {mode === 'annotations_genomic' && ensemblCtx?.lengthMismatch && (
            <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[10.5px] flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-amber-400" />
              <span>
                {isEn
                  ? 'Sequence length differs from original Ensembl genomic span (due to edits). Switch to "Ensembl Official (API)" for unmodified reference coordinates.'
                  : '配列編集により元の Ensembl 領域長と差分があります。無改変のリファレンス座標が必要な場合は「Ensembl 公式座標 (API取得)」を選択してください。'}
              </span>
            </div>
          )}

          {/* Options Box */}
          <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5">
            <div>
              <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                {isEn
                  ? 'Chromosome / Contig Name (Column 1 seqid — optional override)'
                  : '染色体 / コンティグ名（第1列 seqid — 任意で変更可能）'}
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={customSeqId}
                  onChange={e => setCustomSeqId(e.target.value)}
                  placeholder={defaultSeqIdPlaceholder}
                  className="flex-1 bg-black/45 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-emerald-200 outline-none focus:border-amber-400"
                />
                {customSeqId && (
                  <button
                    type="button"
                    onClick={() => setCustomSeqId('')}
                    className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[10.5px] text-gray-300"
                  >
                    {isEn ? 'Reset' : '戻す'}
                  </button>
                )}
              </div>
              <p className="text-[10px] text-gray-400 mt-1">
                {isEn
                  ? 'Tip: If your local FASTA uses a custom contig name (e.g., chr1A or LT934111.1_RagTag), enter it here so this .gff3 overlays directly in Genome Browser / IGV.'
                  : 'ヒント: 手元の FASTA の染色体名（例: chr1A や LT934111.1_RagTag）に合わせると、ゲノムビューア (IGV) にそのまま重ねて表示できます。'}
              </p>
            </div>

            {mode === 'ensembl_api' && (
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 pt-1 border-t border-white/10">
                <label className="flex items-center gap-1.5 text-[11px] text-gray-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeAllTranscripts}
                    onChange={e => setIncludeAllTranscripts(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>
                    {isEn
                      ? `Include all transcript isoforms${directEnsembl?.transcriptCount ? ` (${directEnsembl.transcriptCount})` : ''}`
                      : `全転写産物アイソフォームを含める${directEnsembl?.transcriptCount ? ` (${directEnsembl.transcriptCount}件)` : ''}`}
                  </span>
                </label>
                <label className="flex items-center gap-1.5 text-[11px] text-gray-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeUtr}
                    onChange={e => setIncludeUtr(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>{isEn ? "Include 5' / 3' UTR rows" : "5' / 3' UTR 行を含める"}</span>
                </label>
              </div>
            )}

            {mode !== 'ensembl_api' && (
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 pt-1 border-t border-white/10">
                <label className="flex items-center gap-1.5 text-[11px] text-gray-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeFlanksAndCustom}
                    onChange={e => setIncludeFlanksAndCustom(e.target.checked)}
                    className="accent-teal-500"
                  />
                  <span>
                    {isEn
                      ? 'Include promoter, flanks & custom annotations'
                      : 'プロモーター・上下流フランク・カスタムアノテーションも含める'}
                  </span>
                </label>
                {mode === 'annotations_local' && (
                  <label className="flex items-center gap-1.5 text-[11px] text-gray-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeFasta}
                      onChange={e => setIncludeFasta(e.target.checked)}
                      className="accent-sky-500"
                    />
                    <span>{isEn ? 'Embed ##FASTA sequence at end' : '末尾に ##FASTA 配列を埋め込む'}</span>
                  </label>
                )}
              </div>
            )}
          </div>

          {/* Preview Area */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-gray-300">
                {isEn ? 'GFF3 Preview' : 'GFF3 プレビュー'}
              </span>
              {activeSummary && (
                <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
                  {activeSpan && (
                    <span className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-emerald-300">
                      {activeSpan}
                    </span>
                  )}
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-amber-200">
                    {activeSummary.genes} gene · {activeSummary.transcripts} tx · {activeSummary.exons} exon ·{' '}
                    {activeSummary.cds} CDS
                    {activeSummary.utrs > 0 ? ` · ${activeSummary.utrs} UTR` : ''}
                  </span>
                </div>
              )}
            </div>

            {mode === 'ensembl_api' && apiLoading ? (
              <div className="h-44 rounded-xl bg-black/45 border border-white/10 flex flex-col items-center justify-center gap-2 text-amber-200">
                <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
                <span className="text-xs">
                  {isEn ? 'Fetching gene structure from Ensembl...' : 'Ensembl から遺伝子構造を取得して GFF3 を生成中...'}
                </span>
              </div>
            ) : mode === 'ensembl_api' && apiError ? (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-400" />
                  <span>{apiError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchEnsemblGff3()}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/40 text-[11px] font-semibold flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{isEn ? 'Retry' : '再試行'}</span>
                </button>
              </div>
            ) : (
              <pre className="max-h-56 overflow-auto custom-scrollbar p-3 rounded-xl bg-black/55 border border-white/10 text-[10.5px] font-mono text-gray-200 leading-relaxed whitespace-pre">
                {previewLines || (isEn ? '(No features to export)' : '（出力するフィーチャーがありません）')}
              </pre>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-white/10 bg-[#131a27] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-1 min-w-[200px] max-w-[320px]">
            <span className="text-[10px] text-gray-400 flex-shrink-0">{isEn ? 'Save as:' : '別名:'}</span>
            <input
              type="text"
              value={customFilename}
              onChange={e => setCustomFilename(e.target.value)}
              placeholder={defaultFilename}
              className="flex-1 min-w-0 bg-black/45 border border-white/15 rounded-lg px-2 py-1 text-[11px] font-mono text-amber-200 outline-none focus:border-amber-400"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!activeGff3Text || apiLoading}
              onClick={handleCopy}
              className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-40 border border-white/15 text-gray-200 font-semibold flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? (isEn ? 'Copied' : 'コピー済み') : isEn ? 'Copy' : 'コピー'}</span>
            </button>
            <button
              type="button"
              disabled={!activeGff3Text || apiLoading || saving}
              onClick={handleSaveFile}
              className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-bold flex items-center gap-1.5 shadow"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>{isEn ? 'Save .gff3 File' : '.gff3 ファイルを保存'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
