import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  X,
  Search,
  Loader2,
  ExternalLink,
  Copy,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  CheckCircle2,
  Dna,
  Sparkles,
  StopCircle,
} from 'lucide-react';
import { api } from '../../../api/client';
import { cleanDna, cleanProtein, reverseComplementDna, translateDna } from './bioinformaticsEngine';

export interface BlastHit {
  num: number;
  accession: string;
  title: string;
  organism: string;
  taxid?: number;
  length: number;
  bitScore: number;
  evalue: number;
  identities: number;
  alignLen: number;
  identityPercent: number;
  queryCoveragePercent: number;
  gaps: number;
  queryFrom: number;
  queryTo: number;
  hitFrom: number;
  hitTo: number;
  qseq: string;
  midline: string;
  hseq: string;
  ncbiUrl: string;
}

export interface NcbiBlastModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSequence: string;
  initialSeqType: 'dna' | 'protein';
  initialProgram?: 'blastn' | 'blastp' | 'blastx';
  initialLabel?: string;
  initialStrand?: 1 | -1;
  initialFrame?: 1 | 2 | 3;
  onNotify?: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

const BLAST_DATABASES: Record<
  'blastn' | 'blastp' | 'blastx',
  Array<{ id: string; labelJa: string; labelEn: string }>
> = {
  blastn: [
    { id: 'core_nt', labelJa: 'core_nt (標準・高速 Megablast 推奨)', labelEn: 'core_nt (Core Nucleotide — Fast Megablast)' },
    { id: 'refseq_rna', labelJa: 'refseq_rna (RefSeq mRNA — 高速)', labelEn: 'refseq_rna (RefSeq RNA — Fast)' },
    { id: 'refseq_select_rna', labelJa: 'refseq_select_rna (代表mRNA — 超高速)', labelEn: 'refseq_select_rna (RefSeq Select — Fastest)' },
    { id: 'nt', labelJa: 'nt (全塩基DB — 巨大・数分かかる場合あり)', labelEn: 'nt (All Nucleotide — Large / Slower)' },
  ],
  blastp: [
    { id: 'nr_cluster_seq', labelJa: 'ClusteredNR (nr 90%統合・高速 推奨)', labelEn: 'ClusteredNR (nr_cluster_seq — Fast Recommended)' },
    { id: 'swissprot', labelJa: 'swissprot (UniProtKB/Swiss-Prot — 超高速)', labelEn: 'swissprot (Curated Swiss-Prot — Fastest)' },
    { id: 'refseq_protein', labelJa: 'refseq_protein (RefSeq タンパク質)', labelEn: 'refseq_protein (RefSeq Proteins)' },
    { id: 'pdb', labelJa: 'pdb (立体構造決定済みタンパク質 — 超高速)', labelEn: 'pdb (Protein Data Bank — Fastest)' },
    { id: 'nr', labelJa: 'nr (全非冗長DB — 巨大・数分かかる場合あり)', labelEn: 'nr (Full Non-redundant — Very Large / Slower)' },
  ],
  blastx: [
    { id: 'nr_cluster_seq', labelJa: 'ClusteredNR (nr 90%統合・高速 推奨)', labelEn: 'ClusteredNR (nr_cluster_seq — Fast Recommended)' },
    { id: 'swissprot', labelJa: 'swissprot (UniProtKB/Swiss-Prot — 超高速)', labelEn: 'swissprot (Curated Swiss-Prot — Fastest)' },
    { id: 'refseq_protein', labelJa: 'refseq_protein (RefSeq タンパク質)', labelEn: 'refseq_protein (RefSeq Proteins)' },
    { id: 'pdb', labelJa: 'pdb (立体構造決定済みタンパク質 — 超高速)', labelEn: 'pdb (Protein Data Bank — Fastest)' },
    { id: 'nr', labelJa: 'nr (全非冗長DB — 巨大・数分かかる場合あり)', labelEn: 'nr (Full Non-redundant — Very Large / Slower)' },
  ],
};

const ORGANISM_PRESETS = [
  { value: '', labelJa: '全生物種', labelEn: 'All organisms' },
  { value: 'Triticum aestivum', labelJa: 'コムギ', labelEn: 'T. aestivum' },
  { value: 'Triticeae', labelJa: 'コムギ族', labelEn: 'Triticeae' },
  { value: 'Arabidopsis thaliana', labelJa: 'シロイヌナズナ', labelEn: 'A. thaliana' },
  { value: 'Oryza sativa', labelJa: 'イネ', labelEn: 'O. sativa' },
  { value: 'Viridiplantae', labelJa: '植物全般', labelEn: 'Plants' },
  { value: 'Homo sapiens', labelJa: 'ヒト', labelEn: 'Human' },
  { value: 'Saccharomyces cerevisiae', labelJa: '出芽酵母', labelEn: 'Yeast' },
];

function formatEvalue(ev: number): string {
  if (!Number.isFinite(ev)) return '-';
  if (ev === 0) return '0.0';
  if (ev < 0.001) return ev.toExponential(1);
  return ev.toFixed(3);
}

export const NcbiBlastModal: React.FC<NcbiBlastModalProps> = ({
  isOpen,
  onClose,
  initialSequence,
  initialSeqType,
  initialProgram,
  initialLabel,
  initialStrand = 1,
  initialFrame = 1,
  onNotify,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');

  const [program, setProgram] = useState<'blastn' | 'blastp' | 'blastx'>(
    initialProgram || (initialSeqType === 'protein' ? 'blastp' : 'blastn')
  );
  const [database, setDatabase] = useState<string>(
    (initialProgram || (initialSeqType === 'protein' ? 'blastp' : 'blastn')) === 'blastn' ? 'core_nt' : 'nr_cluster_seq'
  );
  const [organism, setOrganism] = useState<string>('');
  const [hitlistSize, setHitlistSize] = useState<number>(20);
  const [transStrand, setTransStrand] = useState<1 | -1>(initialStrand);
  const [transFrame, setTransFrame] = useState<1 | 2 | 3>(initialFrame);
  const [customQuery, setCustomQuery] = useState<string>('');
  const [useCustomEdit, setUseCustomEdit] = useState<boolean>(false);

  const [submitting, setSubmitting] = useState(false);
  const [polling, setPolling] = useState(false);
  const [rid, setRid] = useState<string | null>(null);
  const [rtoe, setRtoe] = useState<number>(15);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [ncbiUrl, setNcbiUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hits, setHits] = useState<BlastHit[] | null>(null);
  const [resultMeta, setResultMeta] = useState<{
    program: string;
    database: string;
    queryLength: number;
  } | null>(null);
  const [expandedHitNum, setExpandedHitNum] = useState<number | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const tickTimerRef = useRef<number | null>(null);
  const activeRunIdRef = useRef<number>(0);

  const stopPolling = () => {
    activeRunIdRef.current++;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (tickTimerRef.current !== null) {
      window.clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
    setPolling(false);
    setSubmitting(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopPolling();
      return;
    }
    const nextProg = initialProgram || (initialSeqType === 'protein' ? 'blastp' : 'blastn');
    setProgram(nextProg);
    setDatabase(nextProg === 'blastn' ? 'core_nt' : 'nr_cluster_seq');
    setTransStrand(initialStrand);
    setTransFrame(initialFrame);
    setUseCustomEdit(false);
    setCustomQuery('');
    setHits(null);
    setErrorMsg(null);
    setRid(null);
    setNcbiUrl(null);
    setExpandedHitNum(null);
  }, [isOpen, initialSequence, initialSeqType, initialProgram, initialStrand, initialFrame]);

  useEffect(() => {
    return () => stopPolling();
  }, []);

  // Keep valid database whenever program switches
  useEffect(() => {
    const validIds = BLAST_DATABASES[program].map(d => d.id);
    if (!validIds.includes(database)) {
      setDatabase(validIds[0]!);
    }
  }, [program]);

  // Compute the effective query sequence (supports auto-translating DNA -> AA for blastp)
  const autoQuerySeq = useMemo(() => {
    if (initialSeqType === 'protein') {
      return cleanProtein(initialSequence).replace(/\*/g, '');
    }
    const dna = cleanDna(initialSequence);
    if (program === 'blastp') {
      const oriented = transStrand === 1 ? dna : reverseComplementDna(dna);
      const rawAa = translateDna(oriented, transFrame);
      // Trim trailing stop codon if present, keep internal * visible in preview (stripped on submit)
      return rawAa.replace(/\*+$/, '');
    }
    return dna;
  }, [initialSequence, initialSeqType, program, transStrand, transFrame]);

  const effectiveQuery = useCustomEdit ? customQuery : autoQuerySeq;
  const internalStopCount = useMemo(
    () => (program === 'blastp' ? (effectiveQuery.match(/\*/g) || []).length : 0),
    [program, effectiveQuery]
  );

  const handleRunBlast = async () => {
    stopPolling();
    const runId = ++activeRunIdRef.current;
    setErrorMsg(null);
    setHits(null);
    setExpandedHitNum(null);
    setSubmitting(true);
    setElapsedSec(0);

    try {
      const res = await api.post<{
        rid: string;
        rtoe: number;
        program: 'blastn' | 'blastp' | 'blastx';
        database: string;
        queryLength: number;
        ncbiUrl: string;
      }>('/sequences/blast/submit', {
        sequence: effectiveQuery,
        program,
        database,
        organism: organism.trim() || undefined,
        hitlistSize,
      });

      if (activeRunIdRef.current !== runId) return;
      setRid(res.rid);
      setRtoe(res.rtoe || 15);
      setNcbiUrl(res.ncbiUrl);
      setSubmitting(false);
      setPolling(true);

      const startedAt = Date.now();
      tickTimerRef.current = window.setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
      }, 1000);

      const pollStatus = async () => {
        if (activeRunIdRef.current !== runId) return;
        try {
          const st = await api.get<{
            status: 'WAITING' | 'READY' | 'FAILED' | 'UNKNOWN';
            rid: string;
            program?: string;
            database?: string;
            queryLength?: number;
            hits?: BlastHit[];
            ncbiUrl?: string;
            message?: string;
          }>(`/sequences/blast/status/${encodeURIComponent(res.rid)}`);

          if (activeRunIdRef.current !== runId) return;

          if (st.status === 'READY') {
            stopPolling();
            setHits(st.hits || []);
            setResultMeta({
              program: st.program || res.program,
              database: st.database || res.database,
              queryLength: st.queryLength || res.queryLength,
            });
            if (st.hits && st.hits.length > 0) {
              setExpandedHitNum(st.hits[0]!.num);
            }
            onNotify?.(
              'success',
              isEn
                ? `NCBI ${res.program.toUpperCase()} completed: ${(st.hits || []).length} hit(s)`
                : `NCBI ${res.program.toUpperCase()} 完了: ${(st.hits || []).length} 件ヒット`
            );
            return;
          }

          if (st.status === 'FAILED' || st.status === 'UNKNOWN') {
            stopPolling();
            setErrorMsg(st.message || 'NCBI BLAST search failed.');
            return;
          }

          // Polite 10-second NCBI polling interval to avoid QBlast IP throttling (stop after 5 min max)
          if (Date.now() - startedAt > 300000) {
            stopPolling();
            setErrorMsg(
              isEn
                ? 'Polling timed out after 5 minutes. You can still view results directly on NCBI via the RID link above, or retry with ClusteredNR / swissprot.'
                : '5分経過しても処理が完了しませんでした。上の RID リンクから NCBI 側の結果を直接確認するか、ClusteredNR / swissprot で再試行してください。'
            );
            return;
          }

          pollTimerRef.current = window.setTimeout(pollStatus, 10000);
        } catch (err: any) {
          if (activeRunIdRef.current !== runId) return;
          // Transient network hiccup -> retry after 12s
          pollTimerRef.current = window.setTimeout(pollStatus, 12000);
        }
      };

      // Initial wait respecting NCBI RTOE (8–12s prevents immediate QBlast throttle)
      const firstDelayMs = Math.max(8000, Math.min(12000, (res.rtoe || 15) * 500));
      pollTimerRef.current = window.setTimeout(pollStatus, firstDelayMs);
    } catch (err: any) {
      if (activeRunIdRef.current !== runId) return;
      stopPolling();
      setErrorMsg(err?.message || (isEn ? 'Failed to submit NCBI BLAST job' : 'NCBI BLAST の送信に失敗しました'));
    }
  };

  if (!isOpen) return null;

  const isRunning = submitting || polling;

  return (
    <div
      className="fixed inset-0 z-[1000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#0f141e] border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-gray-100">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 bg-gradient-to-r from-sky-950/60 via-[#121926] to-emerald-950/50 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center flex-shrink-0">
              <Search className="w-4 h-4 text-sky-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white flex items-center gap-2 truncate">
                <span>NCBI BLAST ({program.toUpperCase()})</span>
                {initialLabel && (
                  <span className="text-[11px] font-mono font-normal text-sky-300/90 truncate">
                    — {initialLabel}
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-gray-400 truncate">
                {isEn
                  ? 'Run blastn, blastp (with automatic DNA translation), or blastx directly via NCBI QBlast API'
                  : '選択範囲の塩基配列または翻訳アミノ酸を NCBI QBlast API (blastn / blastp / blastx) で直接相同性検索します'}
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
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3.5 text-xs">
          {/* Program Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                {
                  id: 'blastn',
                  title: 'BLASTn',
                  descJa: '塩基 → 塩基DB (core_nt / nt)',
                  descEn: 'DNA → Nucleotide DB',
                  disabled: initialSeqType === 'protein',
                },
                {
                  id: 'blastp',
                  title: initialSeqType === 'dna' ? 'BLASTp (翻訳アミノ酸)' : 'BLASTp',
                  descJa:
                    initialSeqType === 'dna'
                      ? '選択DNAを翻訳してタンパク質DB検索'
                      : 'アミノ酸 → タンパク質DB (nr / Swiss-Prot)',
                  descEn:
                    initialSeqType === 'dna'
                      ? 'Auto-translate DNA → Protein DB'
                      : 'Protein → Protein DB (nr / Swiss-Prot)',
                  disabled: false,
                },
                {
                  id: 'blastx',
                  title: 'BLASTx',
                  descJa: 'DNA 6枠翻訳 → タンパク質DB',
                  descEn: '6-frame Translated DNA → Protein DB',
                  disabled: initialSeqType === 'protein',
                },
              ] as const
            ).map(opt => {
              const active = program === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={opt.disabled || isRunning}
                  onClick={() => {
                    setProgram(opt.id);
                    setUseCustomEdit(false);
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-all disabled:opacity-35 ${
                    active
                      ? 'bg-sky-600/25 border-sky-400 text-white shadow-sm'
                      : 'bg-white/[0.03] border-white/10 text-gray-300 hover:border-white/25'
                  }`}
                >
                  <div className="font-bold text-xs flex items-center gap-1.5">
                    <Dna className="w-3.5 h-3.5 text-sky-300" />
                    <span>{opt.title}</span>
                  </div>
                  <div className="text-[10.5px] text-gray-400 mt-0.5">
                    {isEn ? opt.descEn : opt.descJa}
                  </div>
                </button>
              );
            })}
          </div>

          {/* DNA -> Amino Acid translation controls when program === 'blastp' and source is DNA */}
          {initialSeqType === 'dna' && program === 'blastp' && (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-emerald-200 font-semibold text-[11px]">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                <span>{isEn ? 'Auto-Translation Frame for BLASTp:' : 'BLASTp 用の自動翻訳設定:'}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                  {([1, -1] as const).map(s => (
                    <button
                      key={s}
                      type="button"
                      disabled={isRunning}
                      onClick={() => {
                        setTransStrand(s);
                        setUseCustomEdit(false);
                      }}
                      className={`px-2 py-0.5 rounded text-[10.5px] font-mono border ${
                        transStrand === s
                          ? 'bg-emerald-600 border-emerald-300 text-white font-bold'
                          : 'bg-black/35 border-white/10 text-gray-400 hover:text-white'
                      }`}
                    >
                      {s === 1 ? "Fwd (5'→3')" : "Rev (3'→5')"}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  {([1, 2, 3] as const).map(f => (
                    <button
                      key={f}
                      type="button"
                      disabled={isRunning}
                      onClick={() => {
                        setTransFrame(f);
                        setUseCustomEdit(false);
                      }}
                      className={`px-2 py-0.5 rounded text-[10.5px] font-mono border ${
                        transFrame === f
                          ? 'bg-teal-600 border-teal-300 text-white font-bold'
                          : 'bg-black/35 border-white/10 text-gray-400 hover:text-white'
                      }`}
                    >
                      {transStrand === 1 ? `+${f}` : `-${f}`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Database, Organism & Max Hits */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-5">
              <label className="text-[11px] text-gray-400 block mb-1">
                {isEn ? 'Database' : 'データベース'}
              </label>
              <select
                value={database}
                disabled={isRunning}
                onChange={e => setDatabase(e.target.value)}
                className="w-full bg-black/45 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400"
              >
                {BLAST_DATABASES[program].map(db => (
                  <option key={db.id} value={db.id} className="bg-[#161b22]">
                    {isEn ? db.labelEn : db.labelJa}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-5">
              <label className="text-[11px] text-gray-400 block mb-1">
                {isEn ? 'Organism Filter (Optional)' : '生物種フィルタ（任意）'}
              </label>
              <input
                type="text"
                disabled={isRunning}
                value={organism}
                onChange={e => setOrganism(e.target.value)}
                placeholder={isEn ? 'e.g. Triticum aestivum, Arabidopsis thaliana' : '例: Triticum aestivum, Arabidopsis thaliana'}
                className="w-full bg-black/45 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-[11px] text-gray-400 block mb-1">
                {isEn ? 'Max Hits' : '最大件数'}
              </label>
              <select
                value={hitlistSize}
                disabled={isRunning}
                onChange={e => setHitlistSize(Number(e.target.value))}
                className="w-full bg-black/45 border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white outline-none focus:border-sky-400"
              >
                {[10, 20, 50].map(n => (
                  <option key={n} value={n} className="bg-[#161b22]">
                    {n}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Organism quick chips */}
          <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
            <span className="text-gray-500 mr-1">{isEn ? 'Quick taxon:' : '生物種プリセット:'}</span>
            {ORGANISM_PRESETS.map(op => {
              const active = organism.trim().toLowerCase() === op.value.toLowerCase();
              return (
                <button
                  key={op.value || 'all'}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setOrganism(op.value)}
                  className={`px-2 py-0.5 rounded-md border transition-colors ${
                    active
                      ? 'bg-sky-500/25 border-sky-400 text-sky-100 font-semibold'
                      : 'bg-white/[0.04] border-white/10 text-gray-400 hover:text-white'
                  }`}
                >
                  {isEn ? op.labelEn : op.labelJa}
                </button>
              );
            })}
          </div>

          {/* Query Sequence Preview / Editable Box */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-gray-300 font-semibold">
                {isEn ? 'Query Sequence' : 'クエリ配列'} (
                <span className="font-mono text-sky-300">
                  {effectiveQuery.length.toLocaleString()} {program === 'blastp' ? 'aa' : 'bp'}
                </span>
                )
              </span>
              <div className="flex items-center gap-2">
                {internalStopCount > 0 && (
                  <span className="text-[10px] text-amber-300">
                    {isEn
                      ? `⚠ ${internalStopCount} internal stop (*) — try switching frame/strand`
                      : `⚠ 内部終止コドン (*) が ${internalStopCount} 箇所あります（枠・向きを確認してください）`}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(effectiveQuery);
                    onNotify?.('info', isEn ? 'Copied query sequence' : 'クエリ配列をコピーしました');
                  }}
                  className="text-[10.5px] text-gray-400 hover:text-white flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" />
                  <span>{isEn ? 'Copy' : 'コピー'}</span>
                </button>
              </div>
            </div>
            <textarea
              rows={3}
              disabled={isRunning}
              value={effectiveQuery}
              onChange={e => {
                setUseCustomEdit(true);
                setCustomQuery(e.target.value);
              }}
              className="w-full bg-black/50 border border-white/15 rounded-xl p-2.5 text-[11px] font-mono text-emerald-200 break-all outline-none focus:border-sky-400 resize-y"
            />
          </div>

          {/* Run / Cancel Action Row */}
          <div className="flex flex-wrap items-center gap-2">
            {!isRunning ? (
              <button
                type="button"
                onClick={handleRunBlast}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-md"
              >
                <Search className="w-3.5 h-3.5" />
                <span>
                  {isEn
                    ? `Run NCBI ${program.toUpperCase()} (${database})`
                    : `NCBI ${program.toUpperCase()} を実行 (${database})`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopPolling}
                className="px-4 py-2 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <StopCircle className="w-3.5 h-3.5" />
                <span>{isEn ? 'Cancel' : 'キャンセル'}</span>
              </button>
            )}

            {isRunning && (
              <div className="flex items-center gap-2 text-sky-200 text-xs">
                <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                <span>
                  {submitting
                    ? isEn
                      ? 'Submitting to NCBI BLAST...'
                      : 'NCBI BLAST へ送信中...'
                    : isEn
                    ? `Searching NCBI (${elapsedSec}s elapsed, est. ~${rtoe}s)...`
                    : `NCBI サーバーで解析中...（経過 ${elapsedSec}秒 / 目安 約${rtoe}秒）`}
                </span>
              </div>
            )}

            {rid && ncbiUrl && (
              <a
                href={ncbiUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-auto px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] text-sky-300 flex items-center gap-1 font-mono"
              >
                <span>RID: {rid}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          {/* Error Banner */}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              <div className="leading-relaxed">{errorMsg}</div>
            </div>
          )}

          {/* Results Table */}
          {hits !== null && (
            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-emerald-300 text-xs">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>
                    {isEn
                      ? `BLAST Results: ${hits.length} hit(s)`
                      : `検索結果: ${hits.length} 件ヒット`}
                  </span>
                  {resultMeta && (
                    <span className="text-[10.5px] font-mono font-normal text-gray-400">
                      ({resultMeta.program.toUpperCase()} / {resultMeta.database} · Query {resultMeta.queryLength}{' '}
                      {resultMeta.program === 'blastp' ? 'aa' : 'bp'})
                    </span>
                  )}
                </div>
              </div>

              {hits.length === 0 ? (
                <div className="py-6 text-center text-gray-400 bg-black/25 rounded-xl border border-white/10">
                  {isEn
                    ? 'No significant similarity found. Try relaxing the organism filter or switching database.'
                    : '有意な相同配列が見つかりませんでした。生物種フィルタを解除するかデータベースを変更してお試しください。'}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {hits.map(hit => {
                    const isOpenHit = expandedHitNum === hit.num;
                    const idBadgeCls =
                      hit.identityPercent >= 95
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                        : hit.identityPercent >= 75
                        ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                        : 'bg-amber-500/20 border-amber-400/40 text-amber-200';
                    return (
                      <div
                        key={`${hit.num}-${hit.accession}`}
                        className="rounded-xl bg-white/[0.03] border border-white/10 overflow-hidden"
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => setExpandedHitNum(isOpenHit ? null : hit.num)}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setExpandedHitNum(isOpenHit ? null : hit.num);
                            }
                          }}
                          className="p-2.5 hover:bg-white/[0.05] cursor-pointer flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] font-mono text-gray-500">#{hit.num}</span>
                              <a
                                href={hit.ncbiUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()}
                                className="font-mono font-bold text-sky-300 hover:underline flex items-center gap-0.5"
                              >
                                <span>{hit.accession}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                              {hit.organism && (
                                <span className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-gray-300 italic">
                                  {hit.organism}
                                </span>
                              )}
                              <span className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold ${idBadgeCls}`}>
                                {hit.identityPercent}% id
                              </span>
                              <span className="text-[10px] font-mono text-teal-300">
                                Cov {hit.queryCoveragePercent}%
                              </span>
                              <span className="text-[10px] font-mono text-gray-400">
                                E={formatEvalue(hit.evalue)}
                              </span>
                              <span className="text-[10px] font-mono text-gray-400">
                                Score {hit.bitScore}
                              </span>
                            </div>
                            <div className="text-[11px] text-gray-200 mt-1 leading-snug line-clamp-2">
                              {hit.title}
                            </div>
                          </div>
                          <div className="text-gray-400 pt-0.5 flex-shrink-0">
                            {isOpenHit ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </div>
                        </div>

                        {/* Pairwise Alignment Detail */}
                        {isOpenHit && hit.qseq && (
                          <div className="px-3 pb-3 pt-2 border-t border-white/10 bg-black/40 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-gray-400">
                              <span>
                                Identities: {hit.identities}/{hit.alignLen} ({hit.identityPercent}%) · Gaps:{' '}
                                {hit.gaps} · Query: {hit.queryFrom}..{hit.queryTo} · Subject: {hit.hitFrom}..
                                {hit.hitTo} (len {hit.length.toLocaleString()})
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(hit.accession);
                                  onNotify?.('info', `Copied ${hit.accession}`);
                                }}
                                className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200 flex items-center gap-1"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Accession</span>
                              </button>
                            </div>
                            <div className="overflow-x-auto custom-scrollbar p-2 rounded-lg bg-[#090d14] border border-white/10 font-mono text-[10.5px] leading-[1.35] space-y-2">
                              {Array.from(
                                { length: Math.ceil(hit.qseq.length / 70) },
                                (_, blockIdx) => {
                                  const off = blockIdx * 70;
                                  const qSlice = hit.qseq.slice(off, off + 70);
                                  const mSlice = hit.midline.slice(off, off + 70);
                                  const hSlice = hit.hseq.slice(off, off + 70);
                                  return (
                                    <div key={blockIdx} className="whitespace-pre">
                                      <div className="text-sky-300">Query  {qSlice}</div>
                                      <div className="text-emerald-400/80">       {mSlice}</div>
                                      <div className="text-gray-300">Sbjct  {hSlice}</div>
                                    </div>
                                  );
                                }
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
