import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  X,
  FileCode2,
  Dna,
  Globe,
  Play,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Download,
  Copy,
  Check,
  Save,
  Search,
  LocateFixed,
  Sparkles,
} from 'lucide-react';
import { api } from '../../../api/client';
import type { GenomeContig } from './genomeHelpers';
import { saveTextFileToDisk } from '../sequence/bioinformaticsEngine';

interface BioSeqListItem {
  id: number;
  name: string;
  description?: string;
  seq_type: 'dna' | 'protein';
  folder?: string;
  sequence: string;
  annotations?: Array<{ id?: string; name?: string; type?: string }>;
  metadata?: Record<string, any>;
}

interface MappedGeneRow {
  geneId: string;
  geneSymbol: string;
  transcriptId: string;
  status: 'mapped' | 'partial' | 'unmapped';
  contig?: string;
  start?: number;
  end?: number;
  strand?: '+' | '-';
  identityPct: number;
  coveragePct: number;
  mappedExons: number;
  totalExons: number;
  orfStatus?: 'intact' | 'premature_stop' | 'frameshift' | 'no_start' | 'non_coding';
  proteinLengthAa?: number;
  message?: string;
}

interface MapGenesResponse {
  results: MappedGeneRow[];
  gff3: string;
  elapsedMs: number;
  scannedBases: number;
  summary: {
    totalGenes: number;
    mappedGenes: number;
    partialGenes: number;
    unmappedGenes: number;
    totalExons: number;
    totalCds: number;
    totalUtrs: number;
  };
  fetchErrors?: Array<{ query: string; message: string }>;
  suggestedDir?: string;
  suggestedFilePath: string;
  suggestedFilename: string;
}

interface LocalGff3MapperModalProps {
  open: boolean;
  onClose: () => void;
  fastaPath: string;
  fastaName: string;
  contigs: GenomeContig[];
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
  onSavedAndLoadTrack: (gff3FilePath: string, jumpLocus?: string) => Promise<void>;
}

const SPECIES_HINTS = [
  { id: 'auto', labelJa: '自動判定 (Auto)', labelEn: 'Auto-detect' },
  { id: 'triticum_aestivum', labelJa: 'パンコムギ (T. aestivum)', labelEn: 'Triticum aestivum (Wheat)' },
  { id: 'triticum_turgidum', labelJa: 'デュラムコムギ Svevo (T. turgidum)', labelEn: 'Triticum turgidum (Svevo)' },
  { id: 'aegilops_tauschii', labelJa: 'タルホコムギ (Ae. tauschii)', labelEn: 'Aegilops tauschii' },
  { id: 'hordeum_vulgare', labelJa: 'オオムギ (H. vulgare)', labelEn: 'Hordeum vulgare (Barley)' },
  { id: 'arabidopsis_thaliana', labelJa: 'シロイヌナズナ (A. thaliana)', labelEn: 'Arabidopsis thaliana' },
  { id: 'oryza_sativa', labelJa: 'イネ (O. sativa)', labelEn: 'Oryza sativa (Rice)' },
  { id: 'zea_mays', labelJa: 'トウモロコシ (Z. mays)', labelEn: 'Zea mays (Maize)' },
  { id: 'homo_sapiens', labelJa: 'ヒト (H. sapiens)', labelEn: 'Homo sapiens (Human)' },
];

export const LocalGff3MapperModal: React.FC<LocalGff3MapperModalProps> = ({
  open,
  onClose,
  fastaPath,
  fastaName,
  contigs,
  onNotify,
  onSavedAndLoadTrack,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');

  const [librarySeqs, setLibrarySeqs] = useState<BioSeqListItem[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState('');
  const [selectedSeqIds, setSelectedSeqIds] = useState<Set<number>>(new Set());

  const [ensemblInput, setEnsemblInput] = useState('');
  const [ensemblSpecies, setEnsemblSpecies] = useState('auto');

  const [targetContig, setTargetContig] = useState('');
  const [minIdentityPct, setMinIdentityPct] = useState(75);
  const [maxHitsPerGene, setMaxHitsPerGene] = useState(1);
  const [includeUtr, setIncludeUtr] = useState(true);

  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<MapGenesResponse | null>(null);

  const [saveDirPath, setSaveDirPath] = useState('');
  const [saveFileName, setSaveFileName] = useState('');
  const [savingToDisk, setSavingToDisk] = useState(false);
  const [copied, setCopied] = useState(false);

  const resolvedSavePath = useMemo(() => {
    const dir = saveDirPath.trim().replace(/[\\/]+$/, '');
    const rawName = saveFileName.trim().replace(/[\\/]+/g, '_');
    if (!rawName) return '';
    const finalName = /\.(gff3|gff)$/i.test(rawName) ? rawName : `${rawName}.gff3`;
    if (!dir) return finalName;
    const sep = dir.includes('\\') ? '\\' : '/';
    return `${dir}${sep}${finalName}`;
  }, [saveDirPath, saveFileName]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setLoadingLibrary(true);
    api
      .get<BioSeqListItem[]>('/sequences')
      .then(list => {
        const dnaOnly = (Array.isArray(list) ? list : []).filter(s => s.seq_type === 'dna');
        setLibrarySeqs(dnaOnly);
      })
      .catch(() => {
        setLibrarySeqs([]);
      })
      .finally(() => setLoadingLibrary(false));
  }, [open]);

  const filteredLibrary = useMemo(() => {
    const q = libraryFilter.trim().toLowerCase();
    if (!q) return librarySeqs;
    return librarySeqs.filter(
      s =>
        s.name.toLowerCase().includes(q) ||
        (s.folder || '').toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q) ||
        String(s.metadata?.ensembl_gene_id || '')
          .toLowerCase()
          .includes(q)
    );
  }, [librarySeqs, libraryFilter]);

  const parsedEnsemblQueries = useMemo(
    () =>
      ensemblInput
        .split(/[\n,;]+/)
        .map(s => s.trim())
        .filter(Boolean),
    [ensemblInput]
  );

  const totalSelectedCount = selectedSeqIds.size + parsedEnsemblQueries.length;

  const toggleSeqId = (id: number) => {
    setSelectedSeqIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleRunMapping = async () => {
    if (totalSelectedCount === 0) {
      setErrorMsg(
        isEn
          ? 'Select at least one gene from your LabFlow library or enter an Ensembl ID / gene symbol.'
          : 'LabFlow ライブラリの配列を選択するか、Ensembl ID / 遺伝子名を入力してください。'
      );
      return;
    }
    setRunning(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const res = await api.post<MapGenesResponse>('/genome-browser/map-genes-gff3', {
        fastaPath,
        sequenceIds: Array.from(selectedSeqIds),
        ensemblQueries: parsedEnsemblQueries,
        ensemblSpecies,
        targetContig: targetContig || undefined,
        minIdentityPct,
        maxHitsPerGene,
        includeUtr,
      });
      setResult(res);
      if (res.suggestedDir) {
        setSaveDirPath(res.suggestedDir);
      } else if (res.suggestedFilePath) {
        const idx = Math.max(res.suggestedFilePath.lastIndexOf('\\'), res.suggestedFilePath.lastIndexOf('/'));
        setSaveDirPath(idx > 0 ? res.suggestedFilePath.slice(0, idx) : '');
      }
      setSaveFileName(res.suggestedFilename || 'mapped_genes.gff3');
      const hitCount = res.summary.mappedGenes + res.summary.partialGenes;
      if (hitCount > 0) {
        onNotify(
          'success',
          isEn
            ? `Mapped ${hitCount} gene(s) onto ${fastaName} in ${(res.elapsedMs / 1000).toFixed(1)}s`
            : `${fastaName} へ ${hitCount} 遺伝子をマッピングしました (${(res.elapsedMs / 1000).toFixed(1)} 秒)`
        );
      } else {
        onNotify(
          'warning',
          isEn
            ? `No matching loci found on ${fastaName} at >= ${minIdentityPct}% identity`
            : `一致率 ${minIdentityPct}% 以上で ${fastaName} に一致する領域が見つかりませんでした`
        );
      }
    } catch (err: any) {
      setErrorMsg(
        err?.message || (isEn ? 'Failed to map genes onto local FASTA' : 'ローカルゲノムへのマッピングに失敗しました')
      );
    } finally {
      setRunning(false);
    }
  };

  const handleSaveToDiskAndLoad = async () => {
    if (!result?.gff3 || !resolvedSavePath) return;
    setSavingToDisk(true);
    try {
      const saved = await api.post<{ saved: boolean; filePath: string }>('/genome-browser/save-gff3', {
        filePath: resolvedSavePath,
        content: result.gff3,
      });
      const firstHit = result.results.find(r => r.status !== 'unmapped' && r.contig && r.start && r.end);
      let jumpLoc: string | undefined;
      if (firstHit && firstHit.contig && firstHit.start && firstHit.end) {
        const span = firstHit.end - firstHit.start + 1;
        const pad = Math.max(500, Math.round(span * 0.2));
        jumpLoc = `${firstHit.contig}:${Math.max(1, firstHit.start - pad)}-${firstHit.end + pad}`;
      }
      await onSavedAndLoadTrack(saved.filePath, jumpLoc);
      onNotify(
        'success',
        isEn
          ? `Saved GFF3 to ${saved.filePath} and loaded into Genome Browser!`
          : `GFF3 を ${saved.filePath} に保存し、ゲノムビューアへ読み込みました！`
      );
      onClose();
    } catch (err: any) {
      onNotify('error', err?.message || (isEn ? 'Failed to save GFF3' : 'GFF3 の保存に失敗しました'));
    } finally {
      setSavingToDisk(false);
    }
  };

  const handleBrowserDownload = async () => {
    if (!result?.gff3) return;
    const rawName = (saveFileName.trim() || result.suggestedFilename || 'mapped_genes.gff3').replace(/[\\/]+/g, '_');
    const dlName = /\.(gff3|gff)$/i.test(rawName) ? rawName : `${rawName}.gff3`;
    const outcome = await saveTextFileToDisk(
      result.gff3,
      dlName,
      '.gff3',
      'GFF3 Annotation File'
    );
    if (outcome !== 'cancelled') {
      onNotify('success', isEn ? `Saved "${dlName}"` : `「${dlName}」を保存しました`);
    }
  };

  const handleCopy = async () => {
    if (!result?.gff3) return;
    try {
      await navigator.clipboard.writeText(result.gff3);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      onNotify('info', isEn ? 'Copied GFF3 to clipboard' : 'GFF3 をコピーしました');
    } catch {
      // ignore
    }
  };

  const previewLines = useMemo(() => {
    if (!result?.gff3) return '';
    const lines = result.gff3.split('\n');
    return lines.length <= 36 ? result.gff3 : `${lines.slice(0, 36).join('\n')}\n... (+${lines.length - 36} more lines)`;
  }, [result]);

  if (!open) return null;

  const orfBadge = (status?: MappedGeneRow['orfStatus'], aa?: number) => {
    switch (status) {
      case 'intact':
        return (
          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[9.5px] font-mono">
            Intact ORF{aa ? ` (${aa} aa)` : ''}
          </span>
        );
      case 'premature_stop':
        return (
          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[9.5px] font-mono">
            Premature Stop
          </span>
        );
      case 'frameshift':
        return (
          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[9.5px] font-mono">
            Frameshift (indel)
          </span>
        );
      case 'no_start':
        return (
          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-amber-200 text-[9.5px] font-mono">
            No ATG{aa ? ` (${aa} aa)` : ''}
          </span>
        );
      default:
        return (
          <span className="px-1.5 py-0.5 rounded bg-white/10 text-gray-300 text-[9.5px] font-mono">
            Non-coding
          </span>
        );
    }
  };

  const hasMappedHits = Boolean(result && result.summary.mappedGenes + result.summary.partialGenes > 0);

  return (
    <div
      className="fixed inset-0 z-[1000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={e => {
        if (e.target === e.currentTarget && !running) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#0f141e] border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-gray-100 text-xs">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 bg-[#131a27] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center flex-shrink-0">
              <FileCode2 className="w-4 h-4 text-amber-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">
                {isEn
                  ? `Generate GFF3 on Local Genome — ${fastaName}`
                  : `ローカルゲノム用 GFF3 生成（簡易 Liftoff マッピング）— ${fastaName}`}
              </h3>
              <p className="text-[10.5px] text-gray-400 truncate">
                {isEn
                  ? 'Maps Exon/CDS models from LabFlow DNA Viewer or Ensembl onto your local FASTA (GT-AG splice refinement + CDS phase + ORF check).'
                  : 'DNA Viewer の登録遺伝子や Ensembl 遺伝子の Exon/CDS を手元のローカル FASTA へ高速マッピング（GT-AG境界補正・CDS位相・ORF検査付き）して GFF3 を生成します。'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto custom-scrollbar space-y-4">
          {/* Dual Query Input Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Source 1: LabFlow DNA/Protein Viewer Saved Sequences */}
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-teal-200 flex items-center gap-1.5">
                  <Dna className="w-3.5 h-3.5 text-teal-400" />
                  <span>
                    {isEn
                      ? `1. Select from LabFlow Library (${selectedSeqIds.size})`
                      : `1. LabFlow 登録済み遺伝子から選択 (${selectedSeqIds.size}件)`}
                  </span>
                </span>
                {filteredLibrary.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const slice = filteredLibrary.slice(0, 30);
                      const allOn = slice.every(s => selectedSeqIds.has(s.id));
                      if (allOn) setSelectedSeqIds(new Set());
                      else setSelectedSeqIds(new Set(slice.map(s => s.id)));
                    }}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-gray-300"
                  >
                    {filteredLibrary.slice(0, 30).every(s => selectedSeqIds.has(s.id)) && filteredLibrary.length > 0
                      ? isEn
                        ? 'Clear'
                        : '解除'
                      : isEn
                      ? 'Select All'
                      : '全選択'}
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={libraryFilter}
                  onChange={e => setLibraryFilter(e.target.value)}
                  placeholder={isEn ? 'Filter by gene name / folder / Ensembl ID...' : '遺伝子名・フォルダ・Ensembl IDで絞り込み...'}
                  className="w-full bg-black/45 border border-white/15 rounded-lg pl-8 pr-2.5 py-1.5 text-[11px] text-white outline-none focus:border-teal-400"
                />
              </div>

              <div className="max-h-44 overflow-y-auto custom-scrollbar space-y-1 pr-0.5">
                {loadingLibrary ? (
                  <div className="py-6 flex items-center justify-center gap-1.5 text-gray-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{isEn ? 'Loading library...' : 'ライブラリ読み込み中...'}</span>
                  </div>
                ) : filteredLibrary.length === 0 ? (
                  <div className="py-5 text-center text-[10.5px] text-gray-500">
                    {isEn ? 'No DNA sequences in library' : 'DNA 配列がまだ登録されていません'}
                  </div>
                ) : (
                  filteredLibrary.map(seq => {
                    const checked = selectedSeqIds.has(seq.id);
                    const exonCount = (seq.annotations || []).filter(
                      a => /^ens_(?:cdna_)?exon_/i.test(String(a.id || '')) || /^exon\s*\d+/i.test(String(a.name || ''))
                    ).length;
                    const isEnsembl = seq.metadata?.source === 'ensembl';
                    return (
                      <label
                        key={seq.id}
                        className={`p-1.5 rounded-lg border flex items-start gap-2 cursor-pointer transition-colors ${
                          checked
                            ? 'bg-teal-500/20 border-teal-400/50 text-white'
                            : 'bg-black/25 hover:bg-white/[0.06] border-white/10 text-gray-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSeqId(seq.id)}
                          className="mt-0.5 accent-teal-500 flex-shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-semibold truncate">{seq.name}</div>
                          <div className="flex flex-wrap items-center gap-1 mt-0.5 text-[9.5px] font-mono text-gray-400">
                            <span>{seq.sequence.length.toLocaleString()} bp</span>
                            {exonCount > 0 && (
                              <span className="px-1 rounded bg-teal-500/20 text-teal-200">{exonCount} exons</span>
                            )}
                            {isEnsembl && (
                              <span className="px-1 rounded bg-emerald-500/20 text-emerald-200">Ensembl</span>
                            )}
                            {seq.folder && <span className="text-gray-500 truncate">[{seq.folder}]</span>}
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            {/* Source 2: Direct Ensembl IDs / Gene Symbols */}
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-amber-200 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    {isEn
                      ? `2. Direct Ensembl Gene IDs (${parsedEnsemblQueries.length})`
                      : `2. Ensembl ID / 遺伝子名を直接入力 (${parsedEnsemblQueries.length}件)`}
                  </span>
                </span>
                <select
                  value={ensemblSpecies}
                  onChange={e => setEnsemblSpecies(e.target.value)}
                  className="bg-black/45 border border-white/15 rounded px-1.5 py-0.5 text-[10px] text-gray-200 outline-none"
                >
                  {SPECIES_HINTS.map(sp => (
                    <option key={sp.id} value={sp.id} className="bg-[#161b22]">
                      {isEn ? sp.labelEn : sp.labelJa}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={5}
                value={ensemblInput}
                onChange={e => setEnsemblInput(e.target.value)}
                placeholder={
                  isEn
                    ? 'Enter one or more Ensembl Gene/Transcript IDs or symbols (newline or comma separated):\nTraesCS1A02G314000\nTraesCS1D02G427800'
                    : 'Ensembl Gene ID・Transcript ID・遺伝子名を入力（改行またはカンマ区切りで複数指定可）:\nTraesCS1A02G314000\nTraesCS1D02G427800'
                }
                className="flex-1 w-full bg-black/45 border border-white/15 rounded-lg p-2.5 text-[11px] font-mono text-emerald-200 outline-none focus:border-amber-400 resize-none"
              />
              <p className="text-[10px] text-gray-400 leading-snug">
                {isEn
                  ? 'Fetches exact Exon/CDS structure from Ensembl Plants / Ensembl and maps directly onto your local FASTA.'
                  : 'Ensembl / Ensembl Plants から代表転写産物の Exon・CDS 配列を取得し、そのまま手元の FASTA 座標へマッピングします。'}
              </p>
            </div>
          </div>

          {/* Mapping Parameters & Execute Button */}
          <div className="p-3 rounded-xl bg-black/30 border border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              {contigs.length > 1 && (
                <label className="flex items-center gap-1.5">
                  <span className="text-gray-400">{isEn ? 'Contig:' : '対象コンティグ:'}</span>
                  <select
                    value={targetContig}
                    onChange={e => setTargetContig(e.target.value)}
                    className="bg-black/50 border border-white/15 rounded px-2 py-1 text-[11px] font-mono text-white outline-none max-w-[180px]"
                  >
                    <option value="" className="bg-[#161b22]">
                      {isEn ? `All (${contigs.length})` : `すべて (${contigs.length})`}
                    </option>
                    {contigs.slice(0, 200).map(c => (
                      <option key={c.name} value={c.name} className="bg-[#161b22]">
                        {c.name} ({(c.length / 1e6).toFixed(1)} Mb)
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="flex items-center gap-1.5">
                <span className="text-gray-400">{isEn ? 'Min Identity:' : '最小一致率:'}</span>
                <select
                  value={minIdentityPct}
                  onChange={e => setMinIdentityPct(Number(e.target.value))}
                  className="bg-black/50 border border-white/15 rounded px-2 py-1 text-[11px] font-mono text-white outline-none"
                >
                  <option value={70} className="bg-[#161b22]">70%</option>
                  <option value={75} className="bg-[#161b22]">75% (推奨)</option>
                  <option value={85} className="bg-[#161b22]">85%</option>
                  <option value={92} className="bg-[#161b22]">92%</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5">
                <span className="text-gray-400">{isEn ? 'Hits/Gene:' : '最大ヒット数:'}</span>
                <select
                  value={maxHitsPerGene}
                  onChange={e => setMaxHitsPerGene(Number(e.target.value))}
                  className="bg-black/50 border border-white/15 rounded px-2 py-1 text-[11px] text-white outline-none"
                >
                  <option value={1} className="bg-[#161b22]">
                    {isEn ? '1 (Best locus)' : '1 (最良1箇所)'}
                  </option>
                  <option value={2} className="bg-[#161b22]">2</option>
                  <option value={3} className="bg-[#161b22]">
                    {isEn ? '3 (Homoeologs A/B/D)' : '3 (ホメオログ含む)'}
                  </option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeUtr}
                  onChange={e => setIncludeUtr(e.target.checked)}
                  className="accent-amber-500"
                />
                <span className="text-gray-300">{isEn ? "5'/3' UTR" : "5'/3' UTR出力"}</span>
              </label>
            </div>

            <button
              type="button"
              disabled={running || totalSelectedCount === 0}
              onClick={handleRunMapping}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg"
            >
              {running ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    {isEn
                      ? `Scanning ${fastaName}...`
                      : `${fastaName} をストリーミング探索＆アライメント中...`}
                  </span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {isEn
                      ? `Map ${totalSelectedCount} Gene(s) & Build GFF3`
                      : `${totalSelectedCount} 件をローカルゲノムへマッピング`}
                  </span>
                </>
              )}
            </button>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Results Section */}
          {result && (
            <div className="space-y-3 pt-1">
              {/* Summary Strip */}
              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 text-emerald-200 font-bold">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                  <span>
                    {isEn
                      ? `Mapped ${result.summary.mappedGenes} full + ${result.summary.partialGenes} partial / ${result.summary.totalGenes} gene(s)`
                      : `マッピング完了: 完全一致 ${result.summary.mappedGenes}件 / 部分一致 ${result.summary.partialGenes}件 / 未検出 ${result.summary.unmappedGenes}件`}
                  </span>
                </div>
                <div className="font-mono text-[10.5px] text-gray-300 flex flex-wrap gap-3">
                  <span>{result.summary.totalExons} exons</span>
                  <span>{result.summary.totalCds} CDS</span>
                  {result.summary.totalUtrs > 0 && <span>{result.summary.totalUtrs} UTR</span>}
                  <span>
                    {(result.scannedBases / 1e6).toFixed(1)} Mb · {(result.elapsedMs / 1000).toFixed(2)}s
                  </span>
                </div>
              </div>

              {/* Fetch errors (if any Ensembl ID failed) */}
              {result.fetchErrors && result.fetchErrors.length > 0 && (
                <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-400/30 text-amber-200 text-[10.5px] space-y-0.5">
                  {result.fetchErrors.map((fe, idx) => (
                    <div key={idx}>
                      • <span className="font-mono font-semibold">{fe.query}</span>: {fe.message}
                    </div>
                  ))}
                </div>
              )}

              {/* Per-Gene Mapping Table */}
              <div className="rounded-xl border border-white/10 overflow-hidden bg-black/35">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-white/[0.04] text-[10px] uppercase text-gray-400 border-b border-white/10">
                    <tr>
                      <th className="px-2.5 py-1.5">{isEn ? 'Gene' : '遺伝子'}</th>
                      <th className="px-2.5 py-1.5">{isEn ? 'Mapped Local Locus' : 'ローカルゲノム座標'}</th>
                      <th className="px-2.5 py-1.5">{isEn ? 'Exons' : 'Exon'}</th>
                      <th className="px-2.5 py-1.5">{isEn ? 'Identity' : '一致率'}</th>
                      <th className="px-2.5 py-1.5">ORF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {result.results.map((r, idx) => (
                      <tr key={`${r.geneId}_${idx}`} className="hover:bg-white/[0.03]">
                        <td className="px-2.5 py-2">
                          <div className="font-bold text-white flex items-center gap-1.5">
                            {r.status !== 'unmapped' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
                            )}
                            <span>{r.geneSymbol}</span>
                          </div>
                          <div className="text-[9.5px] font-mono text-gray-400">{r.transcriptId}</div>
                        </td>
                        <td className="px-2.5 py-2 font-mono text-[10.5px]">
                          {r.status !== 'unmapped' && r.contig && r.start && r.end ? (
                            <span className="text-emerald-200">
                              {r.contig}:{r.start.toLocaleString()}-{r.end.toLocaleString()} ({r.strand})
                            </span>
                          ) : (
                            <span className="text-rose-300">{r.message || 'Unmapped'}</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 font-mono">
                          <span
                            className={
                              r.mappedExons === r.totalExons && r.totalExons > 0
                                ? 'text-emerald-300 font-semibold'
                                : r.mappedExons > 0
                                ? 'text-amber-300'
                                : 'text-gray-500'
                            }
                          >
                            {r.mappedExons}/{r.totalExons}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 font-mono text-gray-200">
                          {r.status !== 'unmapped' ? `${r.identityPct.toFixed(1)}%` : '-'}
                        </td>
                        <td className="px-2.5 py-2">
                          {r.status !== 'unmapped' ? orfBadge(r.orfStatus, r.proteinLengthAa) : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* GFF3 Preview */}
              {hasMappedHits && (
                <>
                  <div>
                    <div className="text-[11px] font-bold text-gray-300 mb-1">
                      {isEn ? 'Generated GFF3 Preview' : '生成された GFF3 プレビュー'}
                    </div>
                    <pre className="max-h-44 overflow-auto custom-scrollbar p-2.5 rounded-xl bg-black/55 border border-white/10 text-[10px] font-mono text-gray-200 leading-relaxed whitespace-pre">
                      {previewLines}
                    </pre>
                  </div>

                  {/* Save As Distinct Filename Directly to Disk + Load Parallel Track in IGV */}
                  <div className="p-3 rounded-xl bg-teal-950/35 border border-teal-400/35 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-[11px] font-bold text-teal-200">
                        {isEn
                          ? 'Save As (distinct filename) & Add as Parallel Track in Genome Browser'
                          : '別名で保存してゲノムビューアへ並列トラック追加'}
                      </label>
                      <span className="text-[10px] text-teal-300/80">
                        {isEn
                          ? 'Use different filenames to display & save multiple GFF3 tracks side-by-side'
                          : '別名で保存すると複数の GFF3 を重ねて並列表示・セッション保存できます'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <div className="sm:col-span-5">
                        <label className="text-[10px] text-gray-400 block mb-0.5">
                          {isEn ? 'GFF3 Filename (Save As)' : 'ファイル名（別名指定）'}
                        </label>
                        <input
                          type="text"
                          value={saveFileName}
                          onChange={e => setSaveFileName(e.target.value)}
                          placeholder="my_gene.gff3"
                          className="w-full bg-black/55 border border-teal-400/40 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-amber-200 font-semibold outline-none focus:border-amber-400"
                        />
                      </div>
                      <div className="sm:col-span-7">
                        <label className="text-[10px] text-gray-400 block mb-0.5">
                          {isEn ? 'Destination Folder' : '保存先フォルダ'}
                        </label>
                        <input
                          type="text"
                          value={saveDirPath}
                          onChange={e => setSaveDirPath(e.target.value)}
                          className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-gray-200 outline-none focus:border-teal-400"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <span className="text-[10px] font-mono text-gray-400 truncate max-w-[460px]" title={resolvedSavePath}>
                        {resolvedSavePath || '-'}
                      </span>
                      <button
                        type="button"
                        disabled={savingToDisk || !resolvedSavePath}
                        onClick={handleSaveToDiskAndLoad}
                        className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 shadow"
                      >
                        {savingToDisk ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <LocateFixed className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isEn ? 'Save & Add Parallel Track to IGV' : '保存して IGV に並列追加'}
                        </span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-white/10 bg-[#131a27] flex flex-wrap items-center justify-between gap-2">
          <div className="text-[10.5px] text-gray-400 font-mono truncate max-w-[360px]" title={fastaPath}>
            FASTA: {fastaName}
          </div>
          <div className="flex items-center gap-2">
            {hasMappedHits && (
              <>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/15 text-gray-200 font-semibold flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? (isEn ? 'Copied' : 'コピー済み') : isEn ? 'Copy' : 'コピー'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleBrowserDownload}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-100 font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Save via Browser' : '別フォルダに保存 (.gff3)'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              disabled={running}
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-gray-300"
            >
              {isEn ? 'Close' : '閉じる'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
