import React, { useMemo, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bookmark, Plus, Trash2, Sparkles, Scissors, Dna, FlaskConical,
  GitCompare, Upload, Database, Download, CheckCircle2, AlertTriangle,
  ArrowRight, ArrowLeft, RefreshCw, Play, FileText, Search
} from 'lucide-react';
import { api } from '../../../api/client';
import type { CustomDb, CustomDbItem } from '../../inventory/customDbTypes';
import { PRESET_TEMPLATES } from '../../inventory/customDbTypes';
import {
  ANNOTATION_TYPE_META,
  type Ab1TraceData,
  type AlignmentResult,
  type AnnotationType,
  type BioSequence,
  type CodonOrganismId,
  type OrfHit,
  type PrimerBindingHit,
  type RestrictionEnzyme,
  type RestrictionSiteHit,
  type SelectionRange,
  type SeqAnnotation,
  type SeqPrimer,
} from './sequenceTypes';
import {
  alignPairwise,
  analyzePrimerQuality,
  analyzeProteinProperties,
  autoAnnotateDna,
  BUILTIN_RESTRICTION_ENZYMES,
  calcGcPercent,
  calcNearestNeighborTm,
  cleanDna,
  CODON_ORGANISMS,
  extractFullExonTranslation,
  extractSubsequence,
  findOrfs,
  generateCdsTranslationAnnotations,
  optimizeCodonsForOrganism,
  parseAb1ArrayBuffer,
  parseSequenceFileText,
  reverseComplementDna,
  simulateCloning,
  simulateRestrictionDigest,
  simulateVirtualPcr,
  translateDna,
} from './bioinformaticsEngine';

export type SequenceToolTabId =
  | 'annotations'
  | 'primers'
  | 'enzymes'
  | 'protein_orf'
  | 'cloning'
  | 'alignment';

interface SequenceToolTabsProps {
  activeTab: SequenceToolTabId;
  onChangeTab: (tab: SequenceToolTabId) => void;
  activeSeq: BioSequence;
  allSequences: BioSequence[];
  selection: SelectionRange | null;
  restrictionSites: RestrictionSiteHit[];
  customEnzymes: RestrictionEnzyme[];
  onAddCustomEnzyme: (enz: RestrictionEnzyme) => void;
  onDeleteCustomEnzyme: (name: string) => void;
  primerHits: PrimerBindingHit[];
  inventoryPrimers: SeqPrimer[];
  inventoryDbs: CustomDb[];
  selectedPrimerDbId: number | null;
  onSelectPrimerDbId: (id: number | null) => void;
  onReloadInventoryPrimers: (dbId?: number) => Promise<void>;
  onRefreshInventoryDbs: () => Promise<CustomDb[]>;
  onUpdateAnnotations: (anns: SeqAnnotation[]) => void;
  onUpdatePrimers: (primers: SeqPrimer[]) => void;
  onCreateNewSequence: (payload: Omit<BioSequence, 'id'>) => Promise<void>;
  onSelectRange: (range: SelectionRange) => void;
  onRunBlast?: (payload: {
    sequence: string;
    seqType: 'dna' | 'protein';
    program: 'blastn' | 'blastp' | 'blastx';
    label: string;
  }) => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
  // Draft state triggered by sequence selection bar
  pendingAnnotationOpen: number;
  pendingPrimerRequest: { strand: 1 | -1; nonce: number } | null;
}

const LADDER_1KB = [10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 750, 500, 250];
const LADDER_100BP = [1500, 1200, 1000, 900, 800, 700, 600, 500, 400, 300, 200, 100];

const SequenceToolTabsInner: React.FC<SequenceToolTabsProps> = ({
  activeTab,
  onChangeTab,
  activeSeq,
  allSequences,
  selection,
  restrictionSites,
  customEnzymes,
  onAddCustomEnzyme,
  onDeleteCustomEnzyme,
  primerHits,
  inventoryPrimers,
  inventoryDbs,
  selectedPrimerDbId,
  onSelectPrimerDbId,
  onReloadInventoryPrimers,
  onRefreshInventoryDbs,
  onUpdateAnnotations,
  onUpdatePrimers,
  onCreateNewSequence,
  onSelectRange,
  onRunBlast,
  onNotify,
  pendingAnnotationOpen,
  pendingPrimerRequest,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const isDna = activeSeq.seq_type === 'dna';
  const isCircular = isDna && activeSeq.topology === 'circular';

  const getAnnTypeLabel = (type: AnnotationType): string => {
    if (type === 'translation') return isEn ? '3-Frame Translation' : ANNOTATION_TYPE_META.translation.label;
    return ANNOTATION_TYPE_META[type]?.label || type;
  };

  const translatePrimerWarning = (w: string): string => {
    if (!isEn) return w;
    let m = w.match(/^結合領域が短め \((.+?); 推奨 (.+?)\)$/);
    if (m) return `Binding region is short (${m[1]}; recommended ${m[2]})`;
    m = w.match(/^結合領域が長め \((.+?)\)$/);
    if (m) return `Binding region is long (${m[1]})`;
    m = w.match(/^GC含量が偏っています \((.+?); 推奨 (.+?)\)$/);
    if (m) return `Skewed GC content (${m[1]}; recommended ${m[2]})`;
    m = w.match(/^3'末端5bpにGCが多すぎます \((.+?)\)$/);
    if (m) return `Too many G/C bases in 3' 5 bp (${m[1]})`;
    m = w.match(/^ヘアピン構造リスク \(連続(\d+)bp相補\)$/);
    if (m) return `Hairpin risk (${m[1]} bp complementary stem)`;
    m = w.match(/^ホモダイマー形成リスク \(連続(\d+)bp相補\)$/);
    if (m) return `Homodimer risk (${m[1]} bp complementary run)`;
    if (w.includes('ホモポリマー')) return 'Contains a homopolymer run of 5+ bases';
    return w;
  };

  const translateCloningMsg = (msg: string): string => {
    if (!isEn) return msg;
    if (msg === 'ベクターとインサートの塩基配列が短すぎます') {
      return 'Vector or insert sequence is too short.';
    }
    let m = msg.match(/^ベクターに指定酵素 \((.+?)\) の切断サイトが見つかりません$/);
    if (m) return `No recognition/cut site for ${m[1]} found in vector.`;
    m = msg.match(/^Gibson Assembly 成功: (\d+) bp の両端ホモロジーアームを検出し、計 ([\d,]+) bp の環状プラスミドを構築しました。$/);
    if (m) return `Gibson Assembly succeeded: matched ${m[1]} bp homology arms on both ends; constructed a ${m[2]} bp circular plasmid.`;
    m = msg.match(/^ホモロジー重複なしのため直鎖末端連結として Gibson Assembly をシミュレートしました（全長 ([\d,]+) bp）。$/);
    if (m) return `No internal homology overlap found; simulated end-to-end seamless Gibson Assembly (total ${m[1]} bp).`;
    m = msg.match(/^(.+?) 完了: ベクター主鎖 ([\d,]+) bp \+ インサート ([\d,]+) bp → 計 ([\d,]+) bp$/);
    if (m) {
      const methodLabel = m[1]!.replace(/^制限酵素ライゲーション/, 'Restriction Ligation');
      return `${methodLabel} completed: Vector backbone ${m[2]} bp + Insert ${m[3]} bp → Total ${m[4]} bp`;
    }
    return msg;
  };

  const translateAb1Error = (msg: string): string => {
    if (!isEn) return msg;
    if (msg === '有効な .ab1 (ABIF) ファイルではありません') return 'Not a valid .ab1 (ABIF) file.';
    const m = msg.match(/^ABIFヘッダが見つかりません \(検出: "(.*)"\)$/);
    if (m) return `ABIF header not found (detected: "${m[1]}").`;
    return msg;
  };

  // ── 1. Annotation form state ──
  const [annName, setAnnName] = useState('');
  const [annType, setAnnType] = useState<AnnotationType>(isDna ? 'cds' : 'domain');
  const [annStart, setAnnStart] = useState('1');
  const [annEnd, setAnnEnd] = useState('100');
  const [annStrand, setAnnStrand] = useState<1 | -1>(1);
  const [annColor, setAnnColor] = useState('#0EA5E9');
  const [annNotes, setAnnNotes] = useState('');
  const [annTransFrames, setAnnTransFrames] = useState<Array<1 | 2 | 3>>([1, 2, 3]);

  React.useEffect(() => {
    if (pendingAnnotationOpen > 0 && selection) {
      setAnnStart(String(selection.start));
      setAnnEnd(String(selection.end));
      setAnnType(isDna ? 'cds' : 'domain');
      setAnnColor(isDna ? '#0EA5E9' : '#14B8A6');
      onChangeTab('annotations');
    }
  }, [pendingAnnotationOpen]);

  // ── 2. Primer designer & Inventory DB state ──
  const [primerName, setPrimerName] = useState('');
  const [primerStrand, setPrimerStrand] = useState<1 | -1>(1);
  const [primerBinding, setPrimerBinding] = useState('');
  const [primerOverhang, setPrimerOverhang] = useState('');
  const [primerNotes, setPrimerNotes] = useState('');
  const [syncingPrimerId, setSyncingPrimerId] = useState<string | null>(null);
  const [creatingPrimerDb, setCreatingPrimerDb] = useState(false);

  React.useEffect(() => {
    if (!pendingPrimerRequest || !selection || !isDna) return;
    const sub = extractSubsequence(activeSeq.sequence, selection.start, selection.end, isCircular);
    const bindSeq = pendingPrimerRequest.strand === 1 ? sub : reverseComplementDna(sub);
    setPrimerStrand(pendingPrimerRequest.strand);
    setPrimerBinding(bindSeq);
    setPrimerOverhang('');
    setPrimerName(
      `${activeSeq.name.replace(/\s+/g, '_').slice(0, 14)}_${
        pendingPrimerRequest.strand === 1 ? 'Fwd' : 'Rev'
      }_${selection.start}`
    );
    onChangeTab('primers');
  }, [pendingPrimerRequest?.nonce]);

  const fullPrimerDraft = cleanDna(primerOverhang) + cleanDna(primerBinding);
  const primerReport = useMemo(
    () => (fullPrimerDraft ? analyzePrimerQuality(fullPrimerDraft, primerOverhang) : null),
    [fullPrimerDraft, primerOverhang]
  );

  // ── 3. Restriction Enzymes, Custom Enzyme Form & Virtual Gel ──
  const [enzymeFilter, setEnzymeFilter] = useState<'all' | 'unique' | 'typeiis' | 'custom'>('all');
  const [enzymeSearch, setEnzymeSearch] = useState('');
  const [selectedDigestEnzymes, setSelectedDigestEnzymes] = useState<string[]>([]);
  const [gelLadder, setGelLadder] = useState<'1kb' | '100bp'>('1kb');
  const [showCustomEnzForm, setShowCustomEnzForm] = useState(false);
  const [newEnzName, setNewEnzName] = useState('');
  const [newEnzSite, setNewEnzSite] = useState('');
  const [newEnzTopCut, setNewEnzTopCut] = useState('1');
  const [newEnzBottomCut, setNewEnzBottomCut] = useState('5');
  const gelSvgRef = useRef<SVGSVGElement | null>(null);

  const uniqueEnzymeSummaries = useMemo(() => {
    const map = new Map<
      string,
      { enzyme: RestrictionEnzyme; positions: number[]; cutCount: number }
    >();
    for (const hit of restrictionSites) {
      const existing = map.get(hit.enzyme.name);
      if (existing) {
        existing.positions.push(hit.position);
        existing.cutCount = hit.cutCount;
      } else {
        map.set(hit.enzyme.name, {
          enzyme: hit.enzyme,
          positions: [hit.position],
          cutCount: hit.cutCount,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      // Pin BsaI / BbsI / BsmBI and custom enzymes near top
      const score = (e: RestrictionEnzyme) =>
        e.isCustom ? 0 : e.name === 'BsaI' || e.name === 'BbsI' ? 1 : e.isTypeIIS ? 2 : 3;
      const diff = score(a.enzyme) - score(b.enzyme);
      if (diff !== 0) return diff;
      return a.cutCount - b.cutCount || a.enzyme.name.localeCompare(b.enzyme.name);
    });
  }, [restrictionSites]);

  const filteredEnzymes = useMemo(() => {
    return uniqueEnzymeSummaries.filter(item => {
      if (enzymeFilter === 'unique' && item.cutCount !== 1) return false;
      if (enzymeFilter === 'typeiis' && !item.enzyme.isTypeIIS) return false;
      if (enzymeFilter === 'custom' && !item.enzyme.isCustom) return false;
      if (enzymeSearch.trim()) {
        const q = enzymeSearch.trim().toLowerCase();
        if (
          !item.enzyme.name.toLowerCase().includes(q) &&
          !item.enzyme.site.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [uniqueEnzymeSummaries, enzymeFilter, enzymeSearch]);

  const digestFragments = useMemo(
    () =>
      isDna
        ? simulateRestrictionDigest(
            activeSeq.sequence,
            isCircular,
            selectedDigestEnzymes,
            restrictionSites
          )
        : [],
    [isDna, activeSeq.sequence, isCircular, selectedDigestEnzymes, restrictionSites]
  );

  // ── 4. ORF / Protein Properties / Codon Optimization ──
  const [minOrfAa, setMinOrfAa] = useState(50);
  const [codonOrganism, setCodonOrganism] = useState<CodonOrganismId>('arabidopsis');
  const [avoidSites, setAvoidSites] = useState<string[]>(['BsaI', 'BbsI', 'BsmBI']);
  const [optimizedDnaResult, setOptimizedDnaResult] = useState<{
    dnaSequence: string;
    gcPercent: number;
    removedSitesCount: number;
    remainingForbiddenSites: string[];
    organism: CodonOrganismId;
  } | null>(null);

  const orfs = useMemo<OrfHit[]>(
    () => (isDna ? findOrfs(activeSeq.sequence, minOrfAa, isCircular) : []),
    [isDna, activeSeq.sequence, minOrfAa, isCircular]
  );

  const proteinProps = useMemo(
    () => (!isDna ? analyzeProteinProperties(activeSeq.sequence) : null),
    [isDna, activeSeq.sequence]
  );

  // ── 5. Virtual PCR & in silico Cloning ──
  const [pcrFwdId, setPcrFwdId] = useState('');
  const [pcrRevId, setPcrRevId] = useState('');
  const [cloningMethod, setCloningMethod] = useState<
    'restriction' | 'gibson' | 'golden_gate_bsai' | 'golden_gate_bbsi' | 'golden_gate_bsmbi'
  >('golden_gate_bsai');
  const [insertSeqId, setInsertSeqId] = useState<string>('');
  const [cloneEnzyme1, setCloneEnzyme1] = useState('EcoRI');
  const [cloneEnzyme2, setCloneEnzyme2] = useState('BamHI');
  const [cloningOutcome, setCloningOutcome] = useState<{
    sequence: string;
    length: number;
    annotations: SeqAnnotation[];
    summary: string;
  } | null>(null);

  const fwdHits = useMemo(() => primerHits.filter(h => h.strand === 1), [primerHits]);
  const revHits = useMemo(() => primerHits.filter(h => h.strand === -1), [primerHits]);

  const pcrResult = useMemo(() => {
    if (!isDna || !pcrFwdId || !pcrRevId) return null;
    const f = fwdHits.find(h => `${h.primer.id}@${h.start}` === pcrFwdId);
    const r = revHits.find(h => `${h.primer.id}@${h.start}` === pcrRevId);
    if (!f || !r) return null;
    return simulateVirtualPcr(activeSeq.sequence, isCircular, f, r);
  }, [isDna, activeSeq.sequence, isCircular, pcrFwdId, pcrRevId, fwdHits, revHits]);

  const dnaSequences = useMemo(
    () => allSequences.filter(s => s.seq_type === 'dna'),
    [allSequences]
  );

  // ── 6. Alignment & AB1 Sanger Trace ──
  const [alignQuerySeq, setAlignQuerySeq] = useState('');
  const [alignQueryName, setAlignQueryName] = useState('');
  const [ab1Trace, setAb1Trace] = useState<Ab1TraceData | null>(null);
  const [ab1WindowStart, setAb1WindowStart] = useState(0);
  const [alignResult, setAlignResult] = useState<AlignmentResult | null>(null);
  const ab1FileRef = useRef<HTMLInputElement>(null);

  // ── Handlers ──
  const handleAddAnnotation = (e: React.FormEvent) => {
    e.preventDefault();
    const s = Math.max(1, Math.min(activeSeq.sequence.length, parseInt(annStart, 10) || 1));
    const end = Math.max(1, Math.min(activeSeq.sequence.length, parseInt(annEnd, 10) || s));
    if (!annName.trim()) {
      onNotify('warning', isEn ? 'Please enter an annotation name' : 'アノテーション名を入力してください');
      return;
    }
    const next: SeqAnnotation = {
      id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: annName.trim(),
      type: annType,
      start: s,
      end,
      strand: annStrand,
      color: annColor,
      notes: annNotes.trim() || undefined,
      ...(annType === 'translation'
        ? { translationFrames: annTransFrames.length > 0 ? annTransFrames : [1, 2, 3] }
        : {}),
    };
    onUpdateAnnotations([...activeSeq.annotations, next]);
    setAnnName('');
    setAnnNotes('');
    onNotify(
      'success',
      isEn ? `Added annotation "${next.name}"` : `アノテーション「${next.name}」を追加しました`
    );
  };

  const handleAutoAnnotate = () => {
    if (!isDna) return;
    const found = autoAnnotateDna(activeSeq.sequence, isCircular, activeSeq.annotations);
    if (found.length === 0) {
      onNotify(
        'info',
        isEn ? 'No new common features were detected' : '新たに検出された定番パーツはありませんでした'
      );
      return;
    }
    onUpdateAnnotations([...activeSeq.annotations, ...found]);
    onNotify(
      'success',
      isEn
        ? `Auto-annotated ${found.length} common feature(s)`
        : `${found.length} 件の定番パーツを自動アノテーションしました`
    );
  };

  const handleTranslateCdsExons = () => {
    if (!isDna) return;
    const hasCdsOrExon = activeSeq.annotations.some(
      a =>
        a.type === 'cds' ||
        (a.type !== 'translation' &&
          (/^ens_(?:cdna_)?exon_\d+$/i.test(a.id) || /\bexon\s*\d*/i.test(a.name)))
    );
    if (!hasCdsOrExon) {
      onNotify(
        'info',
        isEn
          ? 'No CDS or Exon annotations found on this sequence. Import a gene from Ensembl/GenBank or add an Exon/CDS annotation first.'
          : 'この配列には CDS または Exon アノテーションがありません。Ensembl/GenBank から遺伝子を取り込むか、先に Exon / CDS アノテーションを追加してください。'
      );
      return;
    }
    const added = generateCdsTranslationAnnotations(activeSeq.annotations, activeSeq.sequence.length);
    if (added.length === 0) {
      onNotify(
        'info',
        isEn
          ? 'All CDS / Exon regions already have translation annotations'
          : 'すべての CDS / Exon 領域に翻訳アノテーションが付与済みです'
      );
      return;
    }
    onUpdateAnnotations([...activeSeq.annotations, ...added]);
    onNotify(
      'success',
      isEn
        ? `Added ${added.length} translation annotation(s) for coding exons/CDS`
        : `CDS / Exon に合わせて ${added.length} 件の翻訳アノテーションを自動付与しました`
    );
  };

  const fullExonTranslation = useMemo(
    () => (isDna ? extractFullExonTranslation(activeSeq.sequence, activeSeq.annotations, isCircular) : null),
    [isDna, activeSeq.sequence, activeSeq.annotations, isCircular]
  );

  const handleBlastFullExonTranslation = () => {
    if (!fullExonTranslation || !onRunBlast) return;
    onRunBlast({
      sequence: fullExonTranslation.protein,
      seqType: 'protein',
      program: 'blastp',
      label: fullExonTranslation.summary,
    });
  };

  const handleSavePrimer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!primerName.trim() || fullPrimerDraft.length < 10) {
      onNotify(
        'warning',
        isEn ? 'Enter a primer name and a sequence of at least 10 bp' : 'プライマー名と10bp以上の配列を入力してください'
      );
      return;
    }
    const report = analyzePrimerQuality(fullPrimerDraft, primerOverhang);
    const next: SeqPrimer = {
      id: `pr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: primerName.trim(),
      sequence: fullPrimerDraft,
      overhang: cleanDna(primerOverhang) || undefined,
      bindingSequence: cleanDna(primerBinding) || fullPrimerDraft,
      strand: primerStrand,
      start: selection?.start,
      end: selection?.end,
      tm: report.bindingTm,
      fullTm: report.fullTm,
      gc: report.gcPercent,
      notes: primerNotes.trim() || undefined,
      source: 'local',
    };
    onUpdatePrimers([...activeSeq.primers, next]);
    setPrimerName('');
    setPrimerOverhang('');
    setPrimerBinding('');
    setPrimerNotes('');
    onNotify(
      'success',
      isEn
        ? `Saved primer "${next.name}" (Tm ${report.bindingTm}°C)`
        : `プライマー「${next.name}」を登録しました (Tm ${report.bindingTm}°C)`
    );
  };

  const handleCreateDefaultPrimerDb = async () => {
    setCreatingPrimerDb(true);
    try {
      const preset = PRESET_TEMPLATES.find(p => p.id === 'primers')!;
      const created = await api.post<CustomDb>('/custom-databases', {
        name: preset.name,
        description: preset.description,
        category: preset.category,
        columns: preset.columns,
      });
      await onRefreshInventoryDbs();
      onSelectPrimerDbId(created.id);
      await onReloadInventoryPrimers(created.id);
      onNotify(
        'success',
        isEn
          ? `Created and linked "${created.name}" in Inventory`
          : `在庫管理に「${created.name}」を作成し連携しました`
      );
    } catch (err: any) {
      onNotify('error', err.message || (isEn ? 'Failed to create Primer DB' : 'プライマーDBの作成に失敗しました'));
    } finally {
      setCreatingPrimerDb(false);
    }
  };

  const handleRegisterPrimerToInventoryDb = async (primer: SeqPrimer) => {
    let targetDbId = selectedPrimerDbId;
    const targetDb = inventoryDbs.find(d => d.id === targetDbId);
    if (!targetDbId || !targetDb) {
      onNotify(
        'warning',
        isEn ? 'Select or create a target Primer DB first' : '先に連携先のプライマーDBを選択または作成してください'
      );
      return;
    }

    setSyncingPrimerId(primer.id);
    try {
      // Map primer fields smartly onto the chosen custom DB's columns
      const cols = targetDb.columns || [];
      const rowData: Record<string, any> = {};
      const seqCol = cols.find(c => c.type === 'sequence' || c.key.toLowerCase().includes('seq'));
      const codeCol = cols.find(c => c.key === 'primer_code' || c.name.includes('コード') || c.name.includes('ID') || c.type === 'text');
      const lenCol = cols.find(c => c.key === 'length' || c.name.includes('長'));
      const tmCol = cols.find(c => c.key === 'tm' || c.name.toLowerCase().includes('tm'));
      const typeCol = cols.find(c => c.key === 'oligo_type' || c.name.includes('種別'));
      const purposeCol = cols.find(c => c.key === 'purpose' || c.name.toLowerCase().includes('purpose') || c.name.includes('用途'));
      const projCol = cols.find(c => c.key === 'projects' || c.name.toLowerCase().includes('project'));
      const statusCol = cols.find(c => c.key === 'order_status' || c.name.includes('発注'));
      const notesCol = cols.find(c => c.key === 'notes' || c.name.includes('備考'));

      if (codeCol) rowData[codeCol.key] = primer.name;
      if (seqCol) rowData[seqCol.key] = primer.sequence;
      if (lenCol) rowData[lenCol.key] = primer.sequence.length;
      if (tmCol) rowData[tmCol.key] = primer.tm ?? calcNearestNeighborTm(primer.sequence);
      if (typeCol) rowData[typeCol.key] = primer.overhang ? 'クローニング用' : 'PCRプライマー';
      if (purposeCol) rowData[purposeCol.key] = `${activeSeq.name} (${primer.strand === 1 ? 'Fwd' : 'Rev'})`;
      if (projCol) rowData[projCol.key] = activeSeq.folder ? [activeSeq.folder] : [activeSeq.name];
      if (statusCol) rowData[statusCol.key] = '未発注';
      if (notesCol) {
        rowData[notesCol.key] = [
          primer.notes,
          primer.overhang ? `5' Overhang: ${primer.overhang}` : '',
          `Binding Tm: ${primer.tm ?? calcNearestNeighborTm(primer.sequence)}°C / GC: ${primer.gc ?? calcGcPercent(primer.sequence)}%`,
        ]
          .filter(Boolean)
          .join(' | ');
      }

      const created = await api.post<CustomDbItem>(`/custom-databases/${targetDbId}/items`, {
        data: rowData,
      });

      // Mark primer as synced
      const updatedPrimers = activeSeq.primers.map(p =>
        p.id === primer.id ? { ...p, dbSynced: true, dbItemId: created.id } : p
      );
      onUpdatePrimers(updatedPrimers);
      await onReloadInventoryPrimers(targetDbId);
      onNotify(
        'success',
        isEn
          ? `Registered "${primer.name}" in Inventory DB "${targetDb.name}"`
          : `「${primer.name}」を在庫DB「${targetDb.name}」へ登録しました`
      );
    } catch (err: any) {
      onNotify('error', err.message || (isEn ? 'Failed to register to Inventory DB' : '在庫DBへの登録に失敗しました'));
    } finally {
      setSyncingPrimerId(null);
    }
  };

  const handleAddCustomEnzymeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSite = cleanDna(newEnzSite);
    if (!newEnzName.trim() || cleanSite.length < 4) {
      onNotify(
        'warning',
        isEn
          ? 'Enter an enzyme name and a recognition site of at least 4 bp (IUPAC supported)'
          : '酵素名と4bp以上の認識配列（IUPAC塩基可）を入力してください'
      );
      return;
    }
    const topCut = parseInt(newEnzTopCut, 10);
    const bottomCut = parseInt(newEnzBottomCut, 10);
    if (Number.isNaN(topCut) || Number.isNaN(bottomCut)) {
      onNotify(
        'warning',
        isEn ? 'Enter integer values for cut-site offsets' : '切断位置オフセットを整数で入力してください'
      );
      return;
    }
    const enz: RestrictionEnzyme = {
      name: newEnzName.trim(),
      site: cleanSite,
      topCut,
      bottomCut,
      isTypeIIS: topCut > cleanSite.length || bottomCut > cleanSite.length || topCut < 0 || bottomCut < 0,
      isCustom: true,
    };
    onAddCustomEnzyme(enz);
    setNewEnzName('');
    setNewEnzSite('');
    setNewEnzTopCut('1');
    setNewEnzBottomCut('5');
    setShowCustomEnzForm(false);
    onNotify(
      'success',
      isEn
        ? `Registered custom restriction enzyme "${enz.name} (${enz.site})"`
        : `カスタム制限酵素「${enz.name} (${enz.site})」を登録しました`
    );
  };

  const handleExportGelPng = () => {
    if (!gelSvgRef.current) return;
    const source = new XMLSerializer().serializeToString(gelSvgRef.current);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 760;
      canvas.height = 640;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#090d16';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = `${activeSeq.name.replace(/\s+/g, '_')}_virtual_gel.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleRunCodonOptimization = () => {
    const protSeq = isDna
      ? selection
        ? translateDna(extractSubsequence(activeSeq.sequence, selection.start, selection.end, isCircular), 1)
        : translateDna(activeSeq.sequence, 1)
      : activeSeq.sequence;
    if (protSeq.length < 3) {
      onNotify(
        'warning',
        isEn ? 'Target amino acid sequence is too short to optimize' : '最適化対象のアミノ酸配列が短すぎます'
      );
      return;
    }
    const res = optimizeCodonsForOrganism(protSeq, codonOrganism, avoidSites, customEnzymes);
    setOptimizedDnaResult({ ...res, organism: codonOrganism });
    const orgDef = CODON_ORGANISMS[codonOrganism];
    onNotify(
      'success',
      isEn
        ? `Codon-optimized for ${orgDef.nameEn} (${res.dnaSequence.length} bp, GC ${res.gcPercent}%)`
        : `${orgDef.nameJa} 向けにコドン最適化しました (${res.dnaSequence.length} bp, GC ${res.gcPercent}%)`
    );
  };

  const handleRunCloning = () => {
    const ins = dnaSequences.find(s => String(s.id) === insertSeqId);
    if (!ins) {
      onNotify('warning', isEn ? 'Please select an insert sequence' : 'インサート配列を選択してください');
      return;
    }
    const res = simulateCloning({
      method: cloningMethod,
      vectorSeq: activeSeq.sequence,
      vectorAnnotations: activeSeq.annotations,
      vectorCircular: isCircular,
      insertSeq: ins.sequence,
      insertAnnotations: ins.annotations,
      enzyme1: cloneEnzyme1,
      enzyme2: cloneEnzyme2,
      customEnzymes,
    });
    if ('error' in res) {
      onNotify('error', translateCloningMsg(res.error));
      setCloningOutcome(null);
      return;
    }
    setCloningOutcome(res.result);
    onNotify(
      'success',
      isEn ? 'Cloning simulation completed' : 'クローニングシミュレーションが完了しました'
    );
  };

  const handleUploadAlignmentFile = async (file: File) => {
    try {
      if (file.name.toLowerCase().endsWith('.ab1')) {
        const buf = await file.arrayBuffer();
        const trace = parseAb1ArrayBuffer(buf, file.name);
        setAb1Trace(trace);
        setAb1WindowStart(0);
        setAlignQueryName(file.name);
        setAlignQuerySeq(trace.sequence);
        const aligned = alignPairwise(activeSeq.sequence, trace.sequence, activeSeq.seq_type);
        setAlignResult(aligned);
        onNotify(
          'success',
          isEn
            ? `Parsed and aligned ${file.name} (${trace.sequence.length} bp, Avg QV ${trace.averageQuality})`
            : `${file.name} を解析・アラインメントしました (${trace.sequence.length} bp, 平均QV ${trace.averageQuality})`
        );
      } else {
        const text = await file.text();
        const parsed = parseSequenceFileText(text, file.name);
        setAb1Trace(null);
        setAlignQueryName(parsed.name);
        setAlignQuerySeq(parsed.sequence);
        const aligned = alignPairwise(activeSeq.sequence, parsed.sequence, activeSeq.seq_type);
        setAlignResult(aligned);
        onNotify(
          'success',
          isEn ? `Aligned ${file.name}` : `${file.name} をアラインメントしました`
        );
      }
    } catch (err: any) {
      onNotify(
        'error',
        err.message
          ? translateAb1Error(err.message)
          : isEn
          ? 'Failed to load file'
          : 'ファイルの読み込みに失敗しました'
      );
    }
  };

  const allAvailableEnzymes = useMemo(
    () => [...BUILTIN_RESTRICTION_ENZYMES, ...customEnzymes],
    [customEnzymes]
  );

  // Helper: map fragment bp length to vertical gel position (log scale)
  const bpToGelY = (bp: number, ladder: number[]) => {
    const maxBp = Math.max(ladder[0]!, 12000);
    const minBp = Math.min(ladder[ladder.length - 1]!, 80);
    const clamped = Math.max(minBp, Math.min(maxBp, bp));
    const norm = (Math.log10(maxBp) - Math.log10(clamped)) / (Math.log10(maxBp) - Math.log10(minBp));
    return 44 + norm * 230;
  };

  return (
    <div className="flex flex-col h-full bg-[#121722] border-l border-white/10 min-h-0">
      {/* Tool Tab Strip */}
      <div className="grid grid-cols-3 gap-1 p-1.5 border-b border-white/10 bg-black/25 text-[10.5px]">
        {(
          [
            { id: 'annotations', label: isEn ? 'Features' : 'アノテ', icon: Bookmark },
            { id: 'primers', label: isEn ? 'Primers' : 'プライマー', icon: Dna },
            { id: 'enzymes', label: isEn ? 'Enzymes/Gel' : '制限酵素/ゲル', icon: Scissors },
            {
              id: 'protein_orf',
              label: isDna
                ? isEn
                  ? 'ORF/Trans'
                  : 'ORF/翻訳'
                : isEn
                ? 'Props/Codon'
                : '物性/コドン',
              icon: Sparkles,
            },
            { id: 'cloning', label: isEn ? 'PCR/Cloning' : 'PCR/クローニング', icon: FlaskConical },
            { id: 'alignment', label: isEn ? 'Align/.ab1' : '照合/.ab1', icon: GitCompare },
          ] as const
        ).map(tab => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`py-1.5 px-1 rounded-lg font-semibold flex items-center justify-center gap-1 transition-colors ${
                active
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-white/[0.03] text-gray-400 hover:text-white hover:bg-white/10'
              }`}
            >
              <Icon className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-3 text-xs">
        {/* ═══ TAB 1: ANNOTATIONS ═══ */}
        {activeTab === 'annotations' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-bold text-gray-200">
                {isEn ? 'Features' : 'フィーチャー'} ({activeSeq.annotations.length})
              </span>
              {isDna && (
                <div className="flex flex-wrap items-center gap-1">
                  {fullExonTranslation && onRunBlast && (
                    <button
                      type="button"
                      onClick={handleBlastFullExonTranslation}
                      className="px-2 py-1 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-400/45 text-sky-100 text-[10.5px] font-semibold flex items-center gap-1"
                      title={
                        isEn
                          ? `Concatenate all Exon/CDS translations (${fullExonTranslation.summary}) and run NCBI BLASTp`
                          : `全Exon/CDS翻訳を連結して NCBI BLASTp を実行 (${fullExonTranslation.summary})`
                      }
                    >
                      <Search className="w-3 h-3" />
                      <span>{isEn ? 'Exon BLASTp' : '全Exon翻訳→BLASTp'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleTranslateCdsExons}
                    className="px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-[10.5px] font-semibold flex items-center gap-1"
                    title={
                      isEn
                        ? 'Auto-attach amino acid translation tracks to all CDS / Exon annotations'
                        : '登録済みの CDS / Exon アノテーションに合わせて翻訳トラックを一括付与'
                    }
                  >
                    <Dna className="w-3 h-3" />
                    <span>{isEn ? 'Translate Exons' : 'Exon翻訳付与'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAutoAnnotate}
                    className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[10.5px] font-semibold flex items-center gap-1"
                    title={
                      isEn
                        ? 'Auto-detect common features (T7, lac, AmpR, KanR, ColE1 ori, EGFP, His6, FLAG, NOS, etc.)'
                        : 'T7, lac, AmpR, KanR, ColE1 ori, EGFP, His6, FLAG, NOS等の定番パーツを自動検出'
                    }
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{isEn ? 'Auto-Annotate' : '自動アノテ'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Add Annotation Form */}
            <form
              onSubmit={handleAddAnnotation}
              className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 space-y-2"
            >
              <div className="text-[11px] font-semibold text-teal-300">
                {isEn ? 'Add New Annotation' : '新規アノテーション登録'}
              </div>
              <input
                type="text"
                value={annName}
                onChange={e => setAnnName(e.target.value)}
                placeholder={isEn ? 'Name (e.g., 35S Promoter, EGFP, NLS)' : '名前 (例: 35S Promoter, EGFP, NLS)'}
                className="w-full bg-black/35 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white outline-none focus:border-teal-400"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={annType}
                  onChange={e => {
                    const nextType = e.target.value as AnnotationType;
                    setAnnType(nextType);
                    setAnnColor(ANNOTATION_TYPE_META[nextType].color);
                  }}
                  className="bg-black/35 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-gray-200 outline-none"
                >
                  {Object.entries(ANNOTATION_TYPE_META)
                    .filter(([, meta]) => meta.forSeq === 'both' || meta.forSeq === activeSeq.seq_type)
                    .map(([k]) => (
                      <option key={k} value={k} className="bg-[#161b22]">
                        {getAnnTypeLabel(k as AnnotationType)}
                      </option>
                    ))}
                </select>
                <div className="flex items-center gap-1.5">
                  <select
                    value={annStrand}
                    onChange={e => setAnnStrand(Number(e.target.value) as 1 | -1)}
                    className="flex-1 bg-black/35 border border-white/10 rounded-lg px-1.5 py-1 text-[11px] text-gray-200 outline-none"
                  >
                    <option value={1} className="bg-[#161b22]">Fwd (+)</option>
                    <option value={-1} className="bg-[#161b22]">Rev (-)</option>
                  </select>
                  <input
                    type="color"
                    value={annColor}
                    onChange={e => setAnnColor(e.target.value)}
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border border-white/15 p-0"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, activeSeq.sequence.length)}
                  value={annStart}
                  onChange={e => setAnnStart(e.target.value)}
                  placeholder={isEn ? 'Start' : '開始位置'}
                  className="bg-black/35 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white font-mono outline-none"
                />
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, activeSeq.sequence.length)}
                  value={annEnd}
                  onChange={e => setAnnEnd(e.target.value)}
                  placeholder={isEn ? 'End' : '終了位置'}
                  className="bg-black/35 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white font-mono outline-none"
                />
              </div>
              {isDna && annType === 'translation' && (
                <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-400/30 space-y-1.5">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="font-semibold text-emerald-300">
                      {isEn ? 'Reading Frames (3 frames)' : '表示する読み枠 (3フレーム)'}
                    </span>
                    <span className="text-gray-400 font-mono">
                      {annStrand === 1 ? "Fwd 5'→3'" : "Rev 3'→5'"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {([1, 2, 3] as const).map(f => {
                      const active = annTransFrames.includes(f);
                      return (
                        <button
                          key={f}
                          type="button"
                          onClick={() => {
                            setAnnTransFrames(prev => {
                              if (prev.includes(f)) {
                                const next = prev.filter(x => x !== f);
                                return next.length > 0 ? next : [f];
                              }
                              return [...prev, f].sort() as Array<1 | 2 | 3>;
                            });
                          }}
                          className={`flex-1 py-1 rounded border font-mono text-[10.5px] font-semibold transition ${
                            active
                              ? 'bg-emerald-600 border-emerald-300 text-white'
                              : 'bg-black/30 border-white/10 text-gray-400 hover:text-white'
                          }`}
                        >
                          {isEn ? 'Frame' : '枠'} {annStrand === 1 ? `+${f}` : `-${f}`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <input
                type="text"
                value={annNotes}
                onChange={e => setAnnNotes(e.target.value)}
                placeholder={isEn ? 'Notes (optional)' : 'メモ (任意)'}
                className="w-full bg-black/35 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-gray-200 outline-none"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isEn ? 'Add Annotation' : 'アノテーションを追加'}</span>
              </button>
            </form>

            {/* Annotations List */}
            <div className="space-y-1.5">
              {activeSeq.annotations.length === 0 ? (
                <p className="text-[11px] text-gray-500 italic text-center py-4">
                  {isEn
                    ? 'Drag to select a range on the sequence or add one using the form above'
                    : '配列上で範囲をドラッグ選択するか、上のフォームから追加できます'}
                </p>
              ) : (
                activeSeq.annotations.map(ann => (
                  <div
                    key={ann.id}
                    className="p-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 group space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectRange({ start: ann.start, end: ann.end })}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-sm flex-shrink-0"
                            style={{ backgroundColor: ann.color }}
                          />
                          <span className="font-semibold text-gray-100 truncate">{ann.name}</span>
                          <span className="text-[10px] text-gray-400">
                            {ann.strand === 1 ? '→' : '←'}
                          </span>
                        </div>
                        <div className="text-[10px] text-gray-400 font-mono mt-0.5">
                          {ann.start}..{ann.end} ({Math.abs(ann.end - ann.start) + 1}{' '}
                          {isDna ? 'bp' : 'aa'}) • {getAnnTypeLabel(ann.type)}
                        </div>
                        {ann.notes && (
                          <div className="text-[10px] text-gray-500 truncate mt-0.5">{ann.notes}</div>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateAnnotations(activeSeq.annotations.filter(a => a.id !== ann.id))
                        }
                        className="p-1 rounded text-gray-500 hover:text-rose-400 hover:bg-rose-500/15"
                        title={isEn ? 'Delete' : '削除'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Interactive controls for 3-Frame Translation annotations */}
                    {isDna && ann.type === 'translation' && (
                      <div className="pt-1.5 border-t border-white/10 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          {/* Direction Flip */}
                          <button
                            type="button"
                            onClick={() => {
                              const nextStrand: 1 | -1 = ann.strand === 1 ? -1 : 1;
                              onUpdateAnnotations(
                                activeSeq.annotations.map(a =>
                                  a.id === ann.id
                                    ? {
                                        ...a,
                                        strand: nextStrand,
                                        translationAaOffset: undefined,
                                        color:
                                          a.color === '#22C55E' && nextStrand === -1
                                            ? '#A855F7'
                                            : a.color === '#A855F7' && nextStrand === 1
                                            ? '#22C55E'
                                            : a.color,
                                      }
                                    : a
                                )
                              );
                            }}
                            className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/15 border border-white/15 text-[10px] font-mono text-gray-200"
                            title={
                              isEn
                                ? 'Click to flip translation direction (Fwd ⇄ Rev)'
                                : 'クリックで翻訳方向 (Fwd ⇄ Rev) を反転'
                            }
                          >
                            {ann.strand === 1 ? "→ Fwd (5'→3')" : "← Rev (3'→5')"}
                          </button>

                          {/* 3-Frame Live Toggles */}
                          <div className="flex items-center gap-1">
                            {([1, 2, 3] as const).map(f => {
                              const curFrames =
                                ann.translationFrames && ann.translationFrames.length > 0
                                  ? ann.translationFrames
                                  : ([1, 2, 3] as Array<1 | 2 | 3>);
                              const active = curFrames.includes(f);
                              return (
                                <button
                                  key={f}
                                  type="button"
                                  onClick={() => {
                                    const nextFrames = active
                                      ? curFrames.length > 1
                                        ? curFrames.filter(x => x !== f)
                                        : curFrames
                                      : ([...curFrames, f].sort() as Array<1 | 2 | 3>);
                                    onUpdateAnnotations(
                                      activeSeq.annotations.map(a =>
                                        a.id === ann.id ? { ...a, translationFrames: nextFrames } : a
                                      )
                                    );
                                  }}
                                  className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold ${
                                    active
                                      ? 'bg-emerald-600/80 border-emerald-300 text-white'
                                      : 'bg-black/30 border-white/10 text-gray-500 hover:text-gray-200'
                                  }`}
                                  title={
                                    isEn
                                      ? `Toggle frame ${ann.strand === 1 ? `+${f}` : `-${f}`}`
                                      : `読み枠 ${ann.strand === 1 ? `+${f}` : `-${f}`} の表示切替`
                                  }
                                >
                                  {ann.strand === 1 ? `+${f}` : `-${f}`}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Quick Amino Acid copy buttons per active frame */}
                        <div className="flex flex-wrap gap-1">
                          {(ann.translationFrames && ann.translationFrames.length > 0
                            ? ann.translationFrames
                            : ([1, 2, 3] as Array<1 | 2 | 3>)
                          ).map(f => {
                            const sub = extractSubsequence(
                              activeSeq.sequence,
                              Math.min(ann.start, ann.end),
                              Math.max(ann.start, ann.end),
                              isCircular
                            );
                            const directed = ann.strand === 1 ? sub : reverseComplementDna(sub);
                            const aaSeq = translateDna(directed, f);
                            return (
                              <div key={`cp-${f}`} className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard?.writeText(aaSeq);
                                    onNotify(
                                      'info',
                                      isEn
                                        ? `Copied ${ann.name} frame ${ann.strand === 1 ? `+${f}` : `-${f}`} amino acid sequence (${aaSeq.length} aa)`
                                        : `${ann.name} 枠${ann.strand === 1 ? `+${f}` : `-${f}`} のアミノ酸配列 (${aaSeq.length} aa) をコピーしました`
                                    );
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-black/30 hover:bg-white/10 border border-white/10 text-[9.5px] font-mono text-gray-300"
                                  title={aaSeq.slice(0, 60) + (aaSeq.length > 60 ? '…' : '')}
                                >
                                  {ann.strand === 1 ? `+${f}` : `-${f}`}: {aaSeq.length}aa {isEn ? 'Copy' : 'コピー'}
                                </button>
                                {onRunBlast && aaSeq.replace(/\*/g, '').length >= 6 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onRunBlast({
                                        sequence: aaSeq,
                                        seqType: 'protein',
                                        program: 'blastp',
                                        label: `${ann.name} (${ann.strand === 1 ? `+${f}` : `-${f}`})`,
                                      })
                                    }
                                    className="px-1.5 py-0.5 rounded bg-sky-600/25 hover:bg-sky-600/45 border border-sky-400/40 text-[9.5px] font-mono font-semibold text-sky-200"
                                    title={
                                      isEn
                                        ? `Run NCBI BLASTp on ${ann.name} frame ${ann.strand === 1 ? `+${f}` : `-${f}`}`
                                        : `${ann.name} 枠${ann.strand === 1 ? `+${f}` : `-${f}`} の翻訳アミノ酸を NCBI BLASTp で検索`
                                    }
                                  >
                                    BLASTp
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {/* ═══ TAB 2: PRIMERS & INVENTORY DB TWO-WAY SYNC ═══ */}
        {activeTab === 'primers' && (
          <>
            {!isDna ? (
              <div className="text-center py-8 text-gray-500">
                {isEn ? 'Primer design is available for DNA sequences' : 'プライマー設計は DNA 配列でご利用いただけます'}
              </div>
            ) : (
              <>
                {/* Inventory Primer DB Integration Panel */}
                <div className="p-2.5 rounded-xl bg-cyan-950/35 border border-cyan-500/30 space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-cyan-200 flex items-center gap-1.5 text-[11px]">
                      <Database className="w-3.5 h-3.5 text-cyan-400" />
                      {isEn ? 'Inventory Primer DB Sync' : '在庫管理 プライマーDB連携'}
                    </span>
                    {selectedPrimerDbId && (
                      <button
                        type="button"
                        onClick={() => onReloadInventoryPrimers(selectedPrimerDbId)}
                        className="p-1 rounded hover:bg-white/10 text-cyan-300"
                        title={isEn ? 'Resync from Inventory DB' : '在庫DBから再同期'}
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {inventoryDbs.length === 0 ? (
                    <div className="space-y-1.5">
                      <p className="text-[10.5px] text-gray-400">
                        {isEn
                          ? 'No custom DB with a sequence column exists yet. Create a Primer DB in one click.'
                          : '配列列を持つカスタムDBがまだありません。ワンクリックでプライマーDBを作成できます。'}
                      </p>
                      <button
                        type="button"
                        disabled={creatingPrimerDb}
                        onClick={handleCreateDefaultPrimerDb}
                        className="w-full py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-[11px]"
                      >
                        {creatingPrimerDb
                          ? isEn
                            ? 'Creating...'
                            : '作成中...'
                          : isEn
                          ? '+ Create Primer DB in Inventory'
                          : '+ 在庫管理にプライマーDBを作成'}
                      </button>
                    </div>
                  ) : (
                    <>
                      <select
                        value={selectedPrimerDbId ?? ''}
                        onChange={e => {
                          const id = e.target.value ? Number(e.target.value) : null;
                          onSelectPrimerDbId(id);
                          if (id) onReloadInventoryPrimers(id);
                        }}
                        className="w-full bg-black/40 border border-cyan-500/30 rounded-lg px-2 py-1 text-[11px] text-cyan-100 outline-none"
                      >
                        <option value="" className="bg-[#161b22]">
                          {isEn ? 'Select linked DB...' : '連携DBを選択...'}
                        </option>
                        {inventoryDbs.map(db => (
                          <option key={db.id} value={db.id} className="bg-[#161b22]">
                            {db.name} ({db.item_count}{isEn ? ' items' : '件'})
                          </option>
                        ))}
                      </select>
                      <div className="text-[10px] text-cyan-300/80 flex items-center justify-between">
                        <span>
                          {isEn ? `Loaded: ${inventoryPrimers.length}` : `DB読込済み: ${inventoryPrimers.length}本`}
                        </span>
                        <span>
                          {isEn ? 'Bound here: ' : 'この配列に結合: '}
                          <strong className="text-cyan-200">
                            {primerHits.filter(h => h.primer.source === 'inventory_db').length}
                            {isEn ? '' : '箇所'}
                          </strong>
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {/* Primer Designer Form */}
                <form
                  onSubmit={handleSavePrimer}
                  className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-teal-300">
                      {isEn ? 'Design Primer' : 'プライマー作成'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPrimerStrand(1)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-0.5 ${
                          primerStrand === 1
                            ? 'bg-cyan-600 text-white'
                            : 'bg-white/5 text-gray-400'
                        }`}
                      >
                        <ArrowRight className="w-2.5 h-2.5" /> Fwd
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrimerStrand(-1)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-0.5 ${
                          primerStrand === -1
                            ? 'bg-pink-600 text-white'
                            : 'bg-white/5 text-gray-400'
                        }`}
                      >
                        <ArrowLeft className="w-2.5 h-2.5" /> Rev
                      </button>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={primerName}
                    onChange={e => setPrimerName(e.target.value)}
                    placeholder={isEn ? 'Primer name (e.g., P042_Actin_Fwd)' : 'プライマー名 (例: P042_Actin_Fwd)'}
                    className="w-full bg-black/35 border border-white/10 rounded-lg px-2 py-1 text-xs text-white outline-none focus:border-cyan-400"
                  />
                  <div>
                    <label className="text-[10px] text-gray-400 block mb-0.5">
                      {isEn
                        ? "5' Overhang (BsaI/BbsI, restriction site, Gibson arm, etc. — optional)"
                        : "5' オーバーハング（BsaI/BbsI・制限酵素サイト・Gibsonアーム等・任意）"}
                    </label>
                    <input
                      type="text"
                      value={primerOverhang}
                      onChange={e => setPrimerOverhang(e.target.value.toUpperCase())}
                      placeholder={isEn ? 'e.g., GGTCTCA (BsaI) / GAAGACAA (BbsI)' : '例: GGTCTCA (BsaI) / GAAGACAA (BbsI)'}
                      className="w-full bg-black/35 border border-amber-500/25 rounded-lg px-2 py-1 text-[11px] font-mono text-amber-200 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-400 block mb-0.5">
                      {isEn
                        ? "3' Binding sequence (5'→3') — auto-filled when selecting sequence"
                        : "3' 結合配列 (5'→3') — 配列を選択すると自動入力"}
                    </label>
                    <textarea
                      rows={2}
                      value={primerBinding}
                      onChange={e => setPrimerBinding(e.target.value.toUpperCase())}
                      placeholder="ATGGTGAGCAAGGGCGAGGAG"
                      className="w-full bg-black/35 border border-white/10 rounded-lg px-2 py-1 text-[11px] font-mono text-cyan-100 outline-none resize-none"
                    />
                  </div>

                  {/* Live Nearest-Neighbor Diagnostics */}
                  {primerReport && (
                    <div className="p-2 rounded-lg bg-black/35 border border-white/10 space-y-1 text-[10.5px]">
                      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono">
                        <span>
                          {isEn ? 'Bind Tm:' : '結合Tm:'}{' '}
                          <strong className="text-cyan-300">{primerReport.bindingTm}°C</strong>
                        </span>
                        <span>
                          {isEn ? 'Full Tm:' : '全長Tm:'}{' '}
                          <strong className="text-amber-300">{primerReport.fullTm}°C</strong>
                        </span>
                        <span>
                          {isEn ? 'Len:' : '長さ:'} <strong>{primerReport.length} bp</strong> ({primerReport.bindingLength})
                        </span>
                        <span>
                          GC: <strong>{primerReport.gcPercent}%</strong>
                        </span>
                        <span>
                          {isEn ? "3' GC Clamp:" : "3' GCクランプ:"}{' '}
                          <strong className={primerReport.hasGcClamp ? 'text-emerald-400' : 'text-gray-400'}>
                            {primerReport.hasGcClamp
                              ? isEn
                                ? 'Yes'
                                : 'あり'
                              : isEn
                              ? 'No'
                              : 'なし'}{' '}
                            ({primerReport.gcClampCount}/5)
                          </strong>
                        </span>
                        <span>
                          Hairpin/Dimer: <strong>{primerReport.hairpinMaxStem}/{primerReport.homodimerMaxMatch}bp</strong>
                        </span>
                      </div>
                      {primerReport.warnings.length > 0 && (
                        <div className="pt-1 border-t border-white/10 space-y-0.5">
                          {primerReport.warnings.map((w, i) => (
                            <div key={i} className="text-[10px] text-amber-300 flex items-start gap-1">
                              <AlertTriangle className="w-3 h-3 flex-shrink-0 mt-0.5" />
                              <span>{translatePrimerWarning(w)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Save Primer to Sequence' : 'プライマーを配列に保存'}</span>
                  </button>
                </form>

                {/* Saved Local Primers */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-gray-300">
                    {isEn ? 'Designed Primers' : '設計済みプライマー'} ({activeSeq.primers.length})
                  </div>
                  {activeSeq.primers.map(p => (
                    <div
                      key={p.id}
                      className="p-2 rounded-lg bg-white/[0.03] border border-white/10 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-gray-100 truncate flex items-center gap-1">
                          <span
                            className={`text-[9.5px] px-1 rounded font-mono ${
                              p.strand === 1
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : 'bg-pink-500/20 text-pink-300'
                            }`}
                          >
                            {p.strand === 1 ? 'Fwd' : 'Rev'}
                          </span>
                          {p.name}
                        </span>
                        <div className="flex items-center gap-1">
                          {selectedPrimerDbId && (
                            <button
                              type="button"
                              disabled={syncingPrimerId === p.id}
                              onClick={() => handleRegisterPrimerToInventoryDb(p)}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border flex items-center gap-0.5 ${
                                p.dbSynced
                                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                                  : 'bg-cyan-500/15 hover:bg-cyan-500/30 border-cyan-400/40 text-cyan-200'
                              }`}
                              title={isEn ? 'Register in Inventory Primer DB' : '在庫管理のプライマーDBへ登録'}
                            >
                              {p.dbSynced ? (
                                <CheckCircle2 className="w-2.5 h-2.5" />
                              ) : (
                                <Database className="w-2.5 h-2.5" />
                              )}
                              <span>
                                {p.dbSynced ? (isEn ? 'Synced' : 'DB済') : isEn ? 'Add to DB' : 'DB登録'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onUpdatePrimers(activeSeq.primers.filter(x => x.id !== p.id))
                            }
                            className="p-0.5 text-gray-500 hover:text-rose-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="text-[10px] font-mono text-gray-300 break-all bg-black/30 rounded px-1.5 py-1">
                        {p.overhang && <span className="text-amber-300">{p.overhang}</span>}
                        <span>{p.bindingSequence || p.sequence}</span>
                      </div>
                      <div className="text-[10px] text-gray-400 font-mono flex items-center gap-2">
                        <span>{p.sequence.length} bp</span>
                        <span>Tm: {p.tm ?? calcNearestNeighborTm(p.sequence)}°C</span>
                        <span>GC: {p.gc ?? calcGcPercent(p.sequence)}%</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Mapped Binding Sites (Local + Inventory DB) */}
                {primerHits.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-white/10">
                    <div className="text-[11px] font-semibold text-gray-300">
                      {isEn ? 'Mapped Primer Binding Sites' : '配列上のプライマー結合部位'} ({primerHits.length})
                    </div>
                    {primerHits.map((hit, i) => (
                      <button
                        key={`bh-${hit.primer.id}-${i}`}
                        type="button"
                        onClick={() => onSelectRange({ start: hit.start, end: hit.end })}
                        className="w-full text-left p-1.5 rounded-lg bg-white/[0.03] hover:bg-white/10 border border-white/5 flex items-center justify-between gap-1 text-[10.5px]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className={hit.strand === 1 ? 'text-cyan-300' : 'text-pink-300'}>
                              {hit.strand === 1 ? '→' : '←'}
                            </span>
                            <span className="font-semibold text-gray-200 truncate">
                              {hit.primer.name}
                            </span>
                            {hit.primer.source === 'inventory_db' && (
                              <span className="text-[9px] px-1 rounded bg-cyan-500/20 text-cyan-300">
                                {isEn ? 'Inv DB' : '在庫DB'}
                              </span>
                            )}
                          </div>
                          <div className="text-[9.5px] font-mono text-gray-400">
                            {hit.start}..{hit.end} • Tm {hit.bindingTm}°C • mm:{hit.mismatches}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ═══ TAB 3: RESTRICTION ENZYMES (BsaI/BbsI + CUSTOM) & VIRTUAL GEL ═══ */}
        {activeTab === 'enzymes' && (
          <>
            {!isDna ? (
              <div className="text-center py-8 text-gray-500">
                {isEn
                  ? 'Restriction enzyme analysis is available for DNA sequences'
                  : '制限酵素解析は DNA 配列でご利用いただけます'}
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-gray-200">
                    {isEn ? 'Restriction Enzymes & Custom' : '制限酵素 & カスタム登録'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCustomEnzForm(v => !v)}
                    className="px-2 py-1 rounded-lg bg-teal-600/30 hover:bg-teal-600/50 border border-teal-400/40 text-teal-200 text-[10.5px] font-semibold flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{isEn ? 'Custom Enzyme' : 'カスタム酵素'}</span>
                  </button>
                </div>

                {/* Custom Restriction Enzyme Creator */}
                {showCustomEnzForm && (
                  <form
                    onSubmit={handleAddCustomEnzymeSubmit}
                    className="p-2.5 rounded-xl bg-teal-950/40 border border-teal-500/40 space-y-2"
                  >
                    <div className="text-[11px] font-bold text-teal-200">
                      {isEn
                        ? 'Add Custom Restriction Enzyme (IUPAC & Type IIS supported)'
                        : 'カスタム制限酵素を追加（IUPAC塩基・Type IIS対応）'}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={newEnzName}
                        onChange={e => setNewEnzName(e.target.value)}
                        placeholder={isEn ? 'Enzyme name (e.g., BspMI)' : '酵素名 (例: BspMI)'}
                        className="bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white outline-none"
                      />
                      <input
                        type="text"
                        value={newEnzSite}
                        onChange={e => setNewEnzSite(e.target.value.toUpperCase())}
                        placeholder={isEn ? 'Site (e.g., ACCTGC)' : '認識配列 (例: ACCTGC)'}
                        className="bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-[11px] font-mono text-amber-200 outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="text-[9.5px] text-gray-400 block">
                          {isEn ? 'Top Strand Cut Offset' : '上鎖切断オフセット'}
                        </label>
                        <input
                          type="number"
                          value={newEnzTopCut}
                          onChange={e => setNewEnzTopCut(e.target.value)}
                          className="w-full bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-[11px] font-mono text-white outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-[9.5px] text-gray-400 block">
                          {isEn ? 'Bottom Strand Cut Offset' : '下鎖切断オフセット'}
                        </label>
                        <input
                          type="number"
                          value={newEnzBottomCut}
                          onChange={e => setNewEnzBottomCut(e.target.value)}
                          className="w-full bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-[11px] font-mono text-white outline-none"
                        />
                      </div>
                    </div>
                    <div className="text-[9.5px] text-gray-400">
                      {isEn ? 'Examples:' : '例:'} EcoRI (GAATTC, 1/5) · BsaI (GGTCTC, 7/11) · BbsI (GAAGAC, 8/12)
                    </div>
                    <button
                      type="submit"
                      className="w-full py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold text-[11px]"
                    >
                      {isEn ? 'Save Custom Enzyme' : 'カスタム酵素を保存'}
                    </button>
                  </form>
                )}

                {/* Registered Custom Enzymes quick list */}
                {customEnzymes.length > 0 && (
                  <div className="p-2 rounded-lg bg-white/[0.03] border border-white/10 space-y-1">
                    <div className="text-[10px] font-semibold text-teal-300">
                      {isEn ? 'Registered Custom Enzymes' : '登録済みカスタム酵素'} ({customEnzymes.length})
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {customEnzymes.map(ce => (
                        <span
                          key={ce.name}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-500/15 border border-teal-400/30 text-[10px] text-teal-200 font-mono"
                        >
                          {ce.name} ({ce.site})
                          <button
                            type="button"
                            onClick={() => onDeleteCustomEnzyme(ce.name)}
                            className="text-gray-400 hover:text-rose-400"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Filter & Search */}
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={enzymeSearch}
                    onChange={e => setEnzymeSearch(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Search enzyme name or site (e.g., BsaI, BbsI, EcoRI)'
                        : '酵素名・認識配列を検索 (例: BsaI, BbsI, EcoRI)'
                    }
                    className="w-full bg-black/35 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white outline-none focus:border-teal-400"
                  />
                  <div className="grid grid-cols-4 gap-1 text-[10px]">
                    {(
                      [
                        { id: 'all', label: isEn ? 'All' : 'すべて' },
                        { id: 'unique', label: isEn ? 'Unique' : '1回切断' },
                        { id: 'typeiis', label: 'Type IIS' },
                        { id: 'custom', label: isEn ? 'Custom' : 'カスタム' },
                      ] as const
                    ).map(f => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setEnzymeFilter(f.id)}
                        className={`py-1 rounded font-semibold ${
                          enzymeFilter === f.id
                            ? 'bg-teal-600 text-white'
                            : 'bg-white/5 text-gray-400 hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Enzyme Checklist (select for Virtual Gel) */}
                <div className="max-h-48 overflow-y-auto custom-scrollbar space-y-1 pr-0.5">
                  {filteredEnzymes.length === 0 ? (
                    <p className="text-[11px] text-gray-500 text-center py-3">
                      {isEn ? 'No matching restriction sites found' : '該当する切断サイトがありません'}
                    </p>
                  ) : (
                    filteredEnzymes.map(item => {
                      const checked = selectedDigestEnzymes.includes(item.enzyme.name);
                      return (
                        <div
                          key={item.enzyme.name}
                          className={`p-1.5 rounded-lg border flex items-center justify-between gap-1.5 text-[11px] ${
                            checked
                              ? 'bg-teal-500/20 border-teal-400/50'
                              : 'bg-white/[0.03] border-white/5 hover:bg-white/[0.07]'
                          }`}
                        >
                          <label className="flex items-center gap-1.5 cursor-pointer min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={e => {
                                setSelectedDigestEnzymes(prev =>
                                  e.target.checked
                                    ? [...prev, item.enzyme.name]
                                    : prev.filter(n => n !== item.enzyme.name)
                                );
                              }}
                              className="accent-teal-500"
                            />
                            <span
                              className={`font-bold ${
                                item.enzyme.isTypeIIS ? 'text-amber-300' : 'text-sky-200'
                              }`}
                            >
                              {item.enzyme.name}
                            </span>
                            <span className="font-mono text-[10px] text-gray-400">
                              {item.enzyme.site}
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              onSelectRange({
                                start: item.positions[0]!,
                                end: Math.min(
                                  activeSeq.sequence.length,
                                  item.positions[0]! + item.enzyme.site.length - 1
                                ),
                              })
                            }
                            className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/35 text-gray-300 hover:text-white flex-shrink-0"
                            title={`${isEn ? 'Positions' : '位置'}: ${item.positions.join(', ')}`}
                          >
                            {item.cutCount} cut ({item.positions[0]})
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Virtual Agarose Gel Simulation */}
                <div className="p-2.5 rounded-xl bg-[#090d16] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-teal-300 text-[11px]">
                      {isEn ? 'Virtual Gel' : 'バーチャル電気泳動'} (
                      {selectedDigestEnzymes.length > 0
                        ? selectedDigestEnzymes.join(' + ')
                        : isEn
                        ? 'Uncut'
                        : '未消化'}
                      )
                    </span>
                    <div className="flex items-center gap-1">
                      <select
                        value={gelLadder}
                        onChange={e => setGelLadder(e.target.value as '1kb' | '100bp')}
                        className="bg-white/10 border border-white/10 rounded px-1.5 py-0.5 text-[10px] text-gray-200"
                      >
                        <option value="1kb" className="bg-[#161b22]">1kb Ladder</option>
                        <option value="100bp" className="bg-[#161b22]">100bp Ladder</option>
                      </select>
                      <button
                        type="button"
                        onClick={handleExportGelPng}
                        className="p-1 rounded bg-white/10 hover:bg-white/20 text-gray-200"
                        title={isEn ? 'Export gel image as PNG' : 'ゲル画像をPNG保存'}
                      >
                        <Download className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* SVG Agarose Gel */}
                  <svg
                    ref={gelSvgRef}
                    viewBox="0 0 280 295"
                    className="w-full rounded-lg bg-[#05080f] border border-white/10"
                  >
                    {/* Wells */}
                    <rect x="65" y="18" width="44" height="8" rx="1.5" fill="#1e293b" stroke="#475569" />
                    <rect x="165" y="18" width="54" height="8" rx="1.5" fill="#1e293b" stroke="#475569" />
                    <text x="87" y="13" textAnchor="middle" fill="#94a3b8" fontSize="9">
                      Ladder
                    </text>
                    <text x="192" y="13" textAnchor="middle" fill="#2dd4bf" fontSize="9" fontWeight="700">
                      Digest ({digestFragments.length})
                    </text>

                    {/* Ladder Lane */}
                    {(gelLadder === '1kb' ? LADDER_1KB : LADDER_100BP).map(bp => {
                      const ladderArr = gelLadder === '1kb' ? LADDER_1KB : LADDER_100BP;
                      const y = bpToGelY(bp, ladderArr);
                      const isBright = bp === 3000 || bp === 1000 || bp === 500;
                      return (
                        <g key={`lad-${bp}`}>
                          <rect
                            x="67"
                            y={y - 1.2}
                            width="40"
                            height={isBright ? 3 : 2}
                            rx="1"
                            fill={isBright ? '#e2e8f0' : '#94a3b8'}
                            fillOpacity={isBright ? 0.95 : 0.7}
                          />
                          <text
                            x="61"
                            y={y + 3}
                            textAnchor="end"
                            fill="#64748b"
                            fontSize="8"
                            fontFamily="ui-monospace, monospace"
                          >
                            {bp >= 1000 ? `${bp / 1000}k` : bp}
                          </text>
                        </g>
                      );
                    })}

                    {/* Sample Digest Lane */}
                    {digestFragments.map(frag => {
                      const ladderArr = gelLadder === '1kb' ? LADDER_1KB : LADDER_100BP;
                      const y = bpToGelY(frag.length, ladderArr);
                      return (
                        <g key={`band-${frag.index}`}>
                          <rect
                            x="167"
                            y={y - 1.5}
                            width="50"
                            height="3.2"
                            rx="1.2"
                            fill="#38bdf8"
                            fillOpacity="0.92"
                          />
                          <text
                            x="223"
                            y={y + 3}
                            fill="#bae6fd"
                            fontSize="8.5"
                            fontFamily="ui-monospace, monospace"
                          >
                            {frag.length.toLocaleString()}
                          </text>
                        </g>
                      );
                    })}
                  </svg>

                  {/* Fragment Table */}
                  <div className="space-y-1 max-h-28 overflow-y-auto custom-scrollbar">
                    {digestFragments.map(f => (
                      <div
                        key={`ft-${f.index}`}
                        className="flex items-center justify-between text-[10.5px] px-2 py-1 rounded bg-white/[0.04] font-mono"
                      >
                        <span className="text-sky-300 font-bold">#{f.index}: {f.length.toLocaleString()} bp</span>
                        <span className="text-gray-400 truncate max-w-[140px]">
                          {f.leftEnzyme} – {f.rightEnzyme}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {/* ═══ TAB 4: ORF / TRANSLATION / PROTEIN PROPERTIES / CODON OPTIMIZATION ═══ */}
        {activeTab === 'protein_orf' && (
          <>
            {isDna ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-gray-200">
                    {isEn ? 'Auto-Detected ORFs' : 'ORF 自動検出'} ({orfs.length})
                  </span>
                  <label className="flex items-center gap-1 text-[10.5px] text-gray-400">
                    <span>{isEn ? 'Min' : '最小'}</span>
                    <input
                      type="number"
                      min={15}
                      max={500}
                      value={minOrfAa}
                      onChange={e => setMinOrfAa(Math.max(15, Number(e.target.value) || 50))}
                      className="w-12 bg-black/40 border border-white/15 rounded px-1 py-0.5 text-white font-mono text-[10.5px]"
                    />
                    <span>aa</span>
                  </label>
                </div>

                <div className="space-y-1.5 max-h-64 overflow-y-auto custom-scrollbar">
                  {orfs.length === 0 ? (
                    <p className="text-[11px] text-gray-500 text-center py-4">
                      {isEn
                        ? `No ORFs ≥ ${minOrfAa} aa found`
                        : `${minOrfAa} aa 以上の ORF は見つかりませんでした`}
                    </p>
                  ) : (
                    orfs.map(orf => (
                      <div
                        key={orf.id}
                        className="p-2 rounded-lg bg-white/[0.03] border border-white/10 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => onSelectRange({ start: orf.start, end: orf.end })}
                            className="font-semibold text-emerald-300 hover:underline text-left font-mono"
                          >
                            Frame {orf.frame > 0 ? `+${orf.frame}` : orf.frame} ({orf.start}..{orf.end})
                          </button>
                          <span className="text-[10.5px] font-mono text-gray-300">
                            {orf.lengthAa} aa / {orf.lengthBp} bp
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-gray-400 truncate">
                          {orf.protein.slice(0, 42)}…
                        </div>
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateAnnotations([
                                ...activeSeq.annotations,
                                {
                                  id: `orf_ann_${Date.now()}`,
                                  name: `ORF (${orf.lengthAa} aa)`,
                                  type: 'cds',
                                  start: orf.start,
                                  end: orf.end,
                                  strand: orf.strand,
                                  color: '#0EA5E9',
                                  notes: `Frame ${orf.frame > 0 ? '+' : ''}${orf.frame}, ${orf.lengthAa} aa`,
                                },
                              ]);
                              onNotify(
                                'success',
                                isEn ? 'Added ORF as a CDS annotation' : 'ORFをCDSアノテーションに追加しました'
                              );
                            }}
                            className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-[10px] text-gray-200"
                          >
                            {isEn ? 'Add CDS' : 'CDS登録'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onCreateNewSequence({
                                name: `${activeSeq.name}_ORF_${orf.start}_${orf.end}`,
                                description: `Translated from ${activeSeq.name} (${orf.start}..${orf.end}, Frame ${orf.frame})`,
                                seq_type: 'protein',
                                topology: 'linear',
                                sequence: orf.protein,
                                folder: 'Proteins',
                                tags: ['Translated'],
                                annotations: [],
                                primers: [],
                                metadata: {},
                              })
                            }
                            className="px-2 py-0.5 rounded bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/40 text-[10px] text-emerald-200 font-semibold"
                          >
                            {isEn ? 'Save as Protein →' : 'Proteinとして保存 →'}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              /* Protein Physicochemical Dashboard + Hydropathy Plot */
              proteinProps && (
                <div className="space-y-3">
                  <div className="font-bold text-gray-200">
                    {isEn ? 'Protein Properties (NanoDrop / SDS-PAGE)' : 'タンパク質物性 (NanoDrop / SDS-PAGE)'}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                    <div className="p-2 rounded-lg bg-white/[0.04] border border-white/10">
                      <div className="text-[9.5px] text-gray-400 font-sans">
                        {isEn ? 'Molecular Weight (MW)' : '分子量 (MW)'}
                      </div>
                      <div className="text-sm font-bold text-teal-300">
                        {proteinProps.molecularWeightKda} kDa
                      </div>
                      <div className="text-[9.5px] text-gray-500">
                        {proteinProps.molecularWeightDa.toLocaleString()} Da
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-white/[0.04] border border-white/10">
                      <div className="text-[9.5px] text-gray-400 font-sans">
                        {isEn ? 'Isoelectric Point (pI) / Charge' : '等電点 (pI) / 電荷'}
                      </div>
                      <div className="text-sm font-bold text-sky-300">
                        pI {proteinProps.isoelectricPoint}
                      </div>
                      <div className="text-[9.5px] text-gray-500">
                        pH 7.4: {proteinProps.netChargeAt74 >= 0 ? '+' : ''}
                        {proteinProps.netChargeAt74}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-white/[0.04] border border-white/10">
                      <div className="text-[9.5px] text-gray-400 font-sans">
                        {isEn ? 'Extinction Coeff. ε₂₈₀ (Reduced)' : '吸光係数 ε₂₈₀ (還元)'}
                      </div>
                      <div className="font-bold text-amber-300">
                        {proteinProps.extinctionReduced.toLocaleString()}
                      </div>
                      <div className="text-[9.5px] text-gray-400">
                        Abs 0.1%: {proteinProps.abs01Reduced}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-white/[0.04] border border-white/10">
                      <div className="text-[9.5px] text-gray-400 font-sans">
                        {isEn ? 'GRAVY (Hydropathy)' : 'GRAVY (疎水性)'}
                      </div>
                      <div className="font-bold text-emerald-300">{proteinProps.gravy}</div>
                      <div className="text-[9.5px] text-gray-400">
                        {proteinProps.gravy > 0
                          ? isEn
                            ? 'Hydrophobic'
                            : '疎水性寄り'
                          : isEn
                          ? 'Hydrophilic'
                          : '親水性寄り'}
                      </div>
                    </div>
                  </div>

                  {/* Kyte-Doolittle Hydropathy Plot SVG */}
                  {proteinProps.hydropathyProfile.length > 2 && (
                    <div className="p-2 rounded-xl bg-[#090d16] border border-white/10 space-y-1">
                      <div className="text-[10.5px] font-semibold text-gray-300">
                        {isEn
                          ? 'Kyte-Doolittle Hydropathy Plot (Window = 9)'
                          : 'Kyte-Doolittle ハイドロパシープロット (Window = 9)'}
                      </div>
                      <svg viewBox="0 0 280 110" className="w-full">
                        <line x1="22" y1="55" x2="274" y2="55" stroke="#475569" strokeDasharray="3 3" strokeWidth="0.8" />
                        <text x="18" y="18" textAnchor="end" fill="#f97316" fontSize="8">+4</text>
                        <text x="18" y="58" textAnchor="end" fill="#94a3b8" fontSize="8">0</text>
                        <text x="18" y="98" textAnchor="end" fill="#38bdf8" fontSize="8">-4</text>
                        <polyline
                          fill="none"
                          stroke="#14b8a6"
                          strokeWidth="1.4"
                          points={proteinProps.hydropathyProfile
                            .map((pt, idx) => {
                              const x = 24 + (idx / Math.max(1, proteinProps.hydropathyProfile.length - 1)) * 248;
                              const y = 55 - (pt.score / 4.5) * 42;
                              return `${x.toFixed(1)},${Math.max(8, Math.min(102, y)).toFixed(1)}`;
                            })
                            .join(' ')}
                        />
                      </svg>
                    </div>
                  )}
                </div>
              )
            )}

            {/* Codon Optimization (Arabidopsis, Wheat, E. coli, Yeast, Human) */}
            <div className="p-2.5 rounded-xl bg-teal-950/30 border border-teal-500/30 space-y-2">
              <div className="font-bold text-teal-200 text-[11px] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-teal-400" />
                <span>
                  {isEn
                    ? 'Codon Optimization (Arabidopsis, Wheat & more)'
                    : 'コドン最適化（シロイヌナズナ・コムギ対応）'}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                <select
                  value={codonOrganism}
                  onChange={e => setCodonOrganism(e.target.value as CodonOrganismId)}
                  className="w-full bg-black/40 border border-white/15 rounded-lg px-2 py-1.5 text-[11px] text-white outline-none"
                >
                  {Object.values(CODON_ORGANISMS).map(org => (
                    <option key={org.id} value={org.id} className="bg-[#161b22]">
                      {isEn ? org.nameEn : org.nameJa} ({org.scientificName})
                    </option>
                  ))}
                </select>
                <div>
                  <div className="text-[10px] text-gray-400 mb-1">
                    {isEn ? 'Restriction sites to avoid:' : '回避する制限酵素サイト:'}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {['BsaI', 'BbsI', 'BsmBI', 'EcoRI', 'BamHI', 'HindIII', ...customEnzymes.map(c => c.name)].map(
                      enzName => {
                        const on = avoidSites.includes(enzName);
                        return (
                          <button
                            key={enzName}
                            type="button"
                            onClick={() =>
                              setAvoidSites(prev =>
                                prev.includes(enzName)
                                  ? prev.filter(n => n !== enzName)
                                  : [...prev, enzName]
                              )
                            }
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                              on
                                ? 'bg-amber-500/25 border-amber-400/50 text-amber-200 font-bold'
                                : 'bg-white/5 border-white/10 text-gray-400'
                            }`}
                          >
                            {enzName}
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRunCodonOptimization}
                  className="w-full py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold flex items-center justify-center gap-1"
                >
                  <Play className="w-3 h-3" />
                  <span>
                    {isDna
                      ? isEn
                        ? 'Optimize Selection / CDS'
                        : '選択範囲/CDSをコドン最適化'
                      : isEn
                      ? 'Generate Codon-Optimized DNA'
                      : 'コドン最適化DNAを生成'}
                  </span>
                </button>
              </div>

              {optimizedDnaResult && (
                <div className="p-2 rounded-lg bg-black/40 border border-white/10 space-y-1.5">
                  <div className="flex items-center justify-between text-[10.5px] font-mono">
                    <span className="text-teal-300 font-bold">
                      {isEn
                        ? `Optimized for ${CODON_ORGANISMS[optimizedDnaResult.organism].nameEn}`
                        : `${CODON_ORGANISMS[optimizedDnaResult.organism].nameJa} 最適化済`}
                    </span>
                    <span>
                      {optimizedDnaResult.dnaSequence.length} bp • GC {optimizedDnaResult.gcPercent}%
                    </span>
                  </div>
                  <div className="text-[10px] text-gray-400">
                    {isEn
                      ? `Avoided site edits: ${optimizedDnaResult.removedSitesCount}`
                      : `回避置換: ${optimizedDnaResult.removedSitesCount}箇所`}
                    {optimizedDnaResult.remainingForbiddenSites.length > 0 && (
                      <span className="text-amber-300 ml-1">
                        ({isEn ? 'Remaining' : '残存'}: {optimizedDnaResult.remainingForbiddenSites.join(', ')})
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] font-mono text-gray-300 break-all max-h-20 overflow-y-auto bg-black/30 p-1.5 rounded">
                    {optimizedDnaResult.dnaSequence}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onCreateNewSequence({
                        name: `${activeSeq.name}_opt_${CODON_ORGANISMS[optimizedDnaResult.organism].nameEn}`,
                        description: `Codon-optimized for ${CODON_ORGANISMS[optimizedDnaResult.organism].scientificName} (GC ${optimizedDnaResult.gcPercent}%)`,
                        seq_type: 'dna',
                        topology: 'linear',
                        sequence: optimizedDnaResult.dnaSequence,
                        folder: 'Codon Optimized',
                        tags: ['CodonOpt', CODON_ORGANISMS[optimizedDnaResult.organism].nameEn],
                        annotations: [
                          {
                            id: `opt_cds_${Date.now()}`,
                            name: `${activeSeq.name} (Optimized CDS)`,
                            type: 'cds',
                            start: 1,
                            end: optimizedDnaResult.dnaSequence.length,
                            strand: 1,
                            color: '#10B981',
                          },
                        ],
                        primers: [],
                        metadata: { organism: CODON_ORGANISMS[optimizedDnaResult.organism].scientificName },
                      })
                    }
                    className="w-full py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
                  >
                    {isEn ? 'Save as New DNA Sequence' : '新規DNA配列として保存'}
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {/* ═══ TAB 5: VIRTUAL PCR & IN SILICO CLONING ═══ */}
        {activeTab === 'cloning' && (
          <>
            {!isDna ? (
              <div className="text-center py-8 text-gray-500">
                {isEn
                  ? 'Virtual PCR & cloning tools are available for DNA sequences'
                  : 'PCR・クローニング機能は DNA 配列でご利用いただけます'}
              </div>
            ) : (
              <>
                {/* Virtual PCR Simulator */}
                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                  <div className="font-bold text-cyan-300 text-[11px]">
                    {isEn ? 'Virtual PCR Simulator' : 'バーチャル PCR シミュレータ'}
                  </div>
                  <div className="space-y-1.5">
                    <select
                      value={pcrFwdId}
                      onChange={e => setPcrFwdId(e.target.value)}
                      className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white"
                    >
                      <option value="" className="bg-[#161b22]">
                        {isEn ? `Select Forward Primer (${fwdHits.length})` : `Forward プライマーを選択 (${fwdHits.length})`}
                      </option>
                      {fwdHits.map((h, i) => (
                        <option key={`pf-${i}`} value={`${h.primer.id}@${h.start}`} className="bg-[#161b22]">
                          → {h.primer.name} ({h.start} bp, Tm {h.bindingTm}°C)
                        </option>
                      ))}
                    </select>
                    <select
                      value={pcrRevId}
                      onChange={e => setPcrRevId(e.target.value)}
                      className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white"
                    >
                      <option value="" className="bg-[#161b22]">
                        {isEn ? `Select Reverse Primer (${revHits.length})` : `Reverse プライマーを選択 (${revHits.length})`}
                      </option>
                      {revHits.map((h, i) => (
                        <option key={`pr-${i}`} value={`${h.primer.id}@${h.start}`} className="bg-[#161b22]">
                          ← {h.primer.name} ({h.end} bp, Tm {h.bindingTm}°C)
                        </option>
                      ))}
                    </select>
                  </div>

                  {pcrResult && (
                    <div className="p-2 rounded-lg bg-black/40 border border-cyan-500/30 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between font-mono">
                        <span className="text-cyan-300 font-bold">
                          {isEn ? 'Product:' : '産物:'} {pcrResult.length.toLocaleString()} bp
                        </span>
                        <span className="text-amber-300 font-bold">
                          {isEn ? 'Rec. Ta:' : '推奨 Ta:'} {pcrResult.recommendedTa}°C
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-400">
                        {isEn ? 'Heterodimer risk:' : 'ヘテロダイマーリスク:'}{' '}
                        <strong
                          className={
                            pcrResult.heterodimer.risk === 'high'
                              ? 'text-rose-400'
                              : pcrResult.heterodimer.risk === 'medium'
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                          }
                        >
                          {pcrResult.heterodimer.risk.toUpperCase()}
                        </strong>{' '}
                        ({isEn ? `max ${pcrResult.heterodimer.maxMatch} bp run` : `最大連続 ${pcrResult.heterodimer.maxMatch} bp`})
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onCreateNewSequence({
                            name: `PCR_${pcrResult.forward.primer.name}_${pcrResult.reverse.primer.name}`,
                            description: `Virtual PCR product (${pcrResult.length} bp, Ta ${pcrResult.recommendedTa}°C) from ${activeSeq.name}`,
                            seq_type: 'dna',
                            topology: 'linear',
                            sequence: pcrResult.ampliconSequence,
                            folder: 'PCR Products',
                            tags: ['PCR'],
                            annotations: [],
                            primers: [pcrResult.forward.primer, pcrResult.reverse.primer],
                            metadata: {},
                          })
                        }
                        className="w-full py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold"
                      >
                        {isEn ? 'Save Amplicon as New DNA' : 'アンプリコンを新規DNAとして保存'}
                      </button>
                    </div>
                  )}
                </div>

                {/* in silico Cloning Simulator */}
                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                  <div className="font-bold text-teal-300 text-[11px]">
                    {isEn
                      ? 'in silico Cloning (Current Sequence = Vector)'
                      : 'in silico クローニング（現在の配列 = ベクター）'}
                  </div>
                  <select
                    value={cloningMethod}
                    onChange={e => setCloningMethod(e.target.value as any)}
                    className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white"
                  >
                    <option value="golden_gate_bsai" className="bg-[#161b22]">Golden Gate Assembly (BsaI)</option>
                    <option value="golden_gate_bbsi" className="bg-[#161b22]">Golden Gate Assembly (BbsI)</option>
                    <option value="golden_gate_bsmbi" className="bg-[#161b22]">Golden Gate Assembly (BsmBI)</option>
                    <option value="gibson" className="bg-[#161b22]">
                      {isEn ? 'Gibson Assembly (Homology)' : 'Gibson Assembly (ホモロジー結合)'}
                    </option>
                    <option value="restriction" className="bg-[#161b22]">
                      {isEn ? 'Restriction Enzyme Ligation' : '制限酵素ライゲーション'}
                    </option>
                  </select>

                  {cloningMethod === 'restriction' && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={cloneEnzyme1}
                        onChange={e => setCloneEnzyme1(e.target.value)}
                        className="bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white"
                      >
                        {allAvailableEnzymes.map(e => (
                          <option key={e.name} value={e.name} className="bg-[#161b22]">
                            {e.name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={cloneEnzyme2}
                        onChange={e => setCloneEnzyme2(e.target.value)}
                        className="bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white"
                      >
                        {allAvailableEnzymes.map(e => (
                          <option key={e.name} value={e.name} className="bg-[#161b22]">
                            {e.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <select
                    value={insertSeqId}
                    onChange={e => setInsertSeqId(e.target.value)}
                    className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white"
                  >
                    <option value="" className="bg-[#161b22]">
                      {isEn ? 'Select Insert DNA...' : 'インサートDNAを選択...'}
                    </option>
                    {dnaSequences.map(s => (
                      <option key={s.id} value={String(s.id)} className="bg-[#161b22]">
                        {s.name} ({s.sequence.length.toLocaleString()} bp)
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={handleRunCloning}
                    className="w-full py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold flex items-center justify-center gap-1"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Run Cloning' : 'クローニングを実行'}</span>
                  </button>

                  {cloningOutcome && (
                    <div className="p-2 rounded-lg bg-black/40 border border-emerald-500/30 space-y-1.5">
                      <p className="text-[10.5px] text-emerald-200 leading-relaxed">
                        {translateCloningMsg(cloningOutcome.summary)}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const ins = dnaSequences.find(s => String(s.id) === insertSeqId);
                          onCreateNewSequence({
                            name: `${activeSeq.name}+${ins?.name || 'Insert'}`,
                            description: translateCloningMsg(cloningOutcome.summary),
                            seq_type: 'dna',
                            topology: 'circular',
                            sequence: cloningOutcome.sequence,
                            folder: 'Cloned Constructs',
                            tags: ['Cloned'],
                            annotations: cloningOutcome.annotations,
                            primers: [],
                            metadata: {},
                          });
                        }}
                        className="w-full py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
                      >
                        {isEn ? 'Save Constructed Plasmid' : '構築プラスミドを新規保存'}
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}

        {/* ═══ TAB 6: PAIRWISE ALIGNMENT & SANGER .AB1 CHROMATOGRAM ═══ */}
        {activeTab === 'alignment' && (
          <div className="space-y-3">
            <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-1">
                <span className="font-bold text-gray-200 text-[11px]">
                  {isEn ? 'Alignment / Sanger .ab1 Trace' : 'アラインメント / サンガー .ab1 照合'}
                </span>
                <button
                  type="button"
                  onClick={() => ab1FileRef.current?.click()}
                  className="px-2 py-1 rounded-lg bg-sky-600/30 hover:bg-sky-600/50 border border-sky-400/40 text-sky-200 text-[10.5px] font-semibold flex items-center gap-1"
                >
                  <Upload className="w-3 h-3" />
                  <span>{isEn ? 'Load .ab1 / .seq' : '.ab1 / .seq読込'}</span>
                </button>
                <input
                  ref={ab1FileRef}
                  type="file"
                  accept=".ab1,.seq,.fa,.fasta,.txt"
                  className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadAlignmentFile(f);
                    e.target.value = '';
                  }}
                />
              </div>

              <select
                value=""
                onChange={e => {
                  const s = allSequences.find(x => String(x.id) === e.target.value);
                  if (s) {
                    setAb1Trace(null);
                    setAlignQueryName(s.name);
                    setAlignQuerySeq(s.sequence);
                  }
                }}
                className="w-full bg-black/35 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-gray-300"
              >
                <option value="" className="bg-[#161b22]">
                  {isEn ? 'Select query sequence from library...' : 'ライブラリから比較配列を選択...'}
                </option>
                {allSequences
                  .filter(s => s.seq_type === activeSeq.seq_type && s.id !== activeSeq.id)
                  .map(s => (
                    <option key={s.id} value={String(s.id)} className="bg-[#161b22]">
                      {s.name} ({s.sequence.length})
                    </option>
                  ))}
              </select>

              <textarea
                rows={3}
                value={alignQuerySeq}
                onChange={e => setAlignQuerySeq(e.target.value)}
                placeholder={
                  isEn
                    ? 'Paste DNA/protein or Sanger read sequence to align...'
                    : '比較したいDNA/タンパク質配列またはサンガー配列を貼り付け...'
                }
                className="w-full bg-black/35 border border-white/10 rounded-lg px-2 py-1.5 text-[11px] font-mono text-gray-100 outline-none resize-none"
              />

              <button
                type="button"
                onClick={() => {
                  if (!alignQuerySeq.trim()) {
                    onNotify(
                      'warning',
                      isEn ? 'Enter or load a sequence to align' : '比較配列を入力または読み込んでください'
                    );
                    return;
                  }
                  const res = alignPairwise(activeSeq.sequence, alignQuerySeq, activeSeq.seq_type);
                  setAlignResult(res);
                }}
                className="w-full py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold flex items-center justify-center gap-1"
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span>{isEn ? 'Run Alignment' : 'アラインメント実行'}</span>
              </button>
            </div>

            {/* Sanger .ab1 Chromatogram Trace Viewer */}
            {ab1Trace && ab1Trace.peakLocations.length > 0 && (
              <div className="p-2.5 rounded-xl bg-[#090d16] border border-sky-500/30 space-y-2">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="font-bold text-sky-300 truncate flex items-center gap-1">
                    <FileText className="w-3 h-3" />
                    {ab1Trace.fileName}
                  </span>
                  <span className="font-mono text-gray-400">
                    {ab1Trace.sequence.length}bp • QV {ab1Trace.averageQuality}
                  </span>
                </div>

                {/* Window Scroller */}
                <div className="flex items-center gap-2 text-[10px] text-gray-400">
                  <span>{isEn ? 'Position:' : '表示位置:'}</span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, ab1Trace.sequence.length - 45)}
                    value={ab1WindowStart}
                    onChange={e => setAb1WindowStart(Number(e.target.value))}
                    className="flex-1 accent-sky-500"
                  />
                  <span className="font-mono">
                    {ab1WindowStart + 1}–{Math.min(ab1Trace.sequence.length, ab1WindowStart + 45)}
                  </span>
                </div>

                {/* Chromatogram SVG */}
                {(() => {
                  const winBases = 45;
                  const sBase = ab1WindowStart;
                  const eBase = Math.min(ab1Trace.sequence.length - 1, sBase + winBases - 1);
                  const xMin = Math.max(0, (ab1Trace.peakLocations[sBase] || 0) - 8);
                  const xMax = Math.max(xMin + 10, (ab1Trace.peakLocations[eBase] || xMin + 400) + 8);
                  const spanX = xMax - xMin;

                  let maxAmp = 100;
                  (['A', 'C', 'G', 'T'] as const).forEach(b => {
                    const ch = ab1Trace.channels[b];
                    for (let k = xMin; k <= xMax && k < ch.length; k++) {
                      if (ch[k]! > maxAmp) maxAmp = ch[k]!;
                    }
                  });

                  const W = 280;
                  const H = 115;
                  const mapX = (sampleIdx: number) => ((sampleIdx - xMin) / spanX) * W;
                  const mapY = (val: number) => H - 16 - (Math.max(0, val) / maxAmp) * (H - 36);

                  const colors: Record<'A' | 'C' | 'G' | 'T', string> = {
                    A: '#22c55e',
                    C: '#38bdf8',
                    G: '#e2e8f0',
                    T: '#f43f5e',
                  };

                  return (
                    <svg viewBox={`0 0 ${W} ${H}`} className="w-full bg-[#05080f] rounded border border-white/10">
                      {/* Quality bars */}
                      {Array.from({ length: eBase - sBase + 1 }, (_, i) => {
                        const bIdx = sBase + i;
                        const px = mapX(ab1Trace.peakLocations[bIdx] || 0);
                        const qv = ab1Trace.qualities[bIdx] || 0;
                        const qh = Math.min(14, (qv / 60) * 14);
                        const base = ab1Trace.sequence[bIdx] || 'N';
                        return (
                          <g key={`qb-${bIdx}`}>
                            <rect
                              x={px - 2.2}
                              y={14 - qh}
                              width="4.4"
                              height={qh}
                              fill={qv >= 30 ? '#14b8a6' : qv >= 20 ? '#f59e0b' : '#ef4444'}
                              fillOpacity="0.65"
                            />
                            <text
                              x={px}
                              y={H - 4}
                              textAnchor="middle"
                              fill={colors[base as 'A' | 'C' | 'G' | 'T'] || '#94a3b8'}
                              fontSize="7.5"
                              fontWeight="700"
                              fontFamily="ui-monospace, monospace"
                            >
                              {base}
                            </text>
                          </g>
                        );
                      })}

                      {/* 4-channel trace curves */}
                      {(['A', 'C', 'G', 'T'] as const).map(b => {
                        const ch = ab1Trace.channels[b];
                        if (!ch.length) return null;
                        const pts: string[] = [];
                        const step = Math.max(1, Math.floor(spanX / 220));
                        for (let k = xMin; k <= xMax && k < ch.length; k += step) {
                          pts.push(`${mapX(k).toFixed(1)},${mapY(ch[k]!).toFixed(1)}`);
                        }
                        return (
                          <polyline
                            key={`tr-${b}`}
                            fill="none"
                            stroke={colors[b]}
                            strokeWidth="1.05"
                            strokeOpacity="0.88"
                            points={pts.join(' ')}
                          />
                        );
                      })}
                    </svg>
                  );
                })()}
              </div>
            )}

            {/* Alignment Results */}
            {alignResult && alignResult.length > 0 && (
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-teal-300">
                    {isEn ? 'Identity' : '一致率'} {alignResult.identityPercent}%
                    {alignResult.usedReverseComplement && (
                      <span className="ml-1 text-[9.5px] px-1 rounded bg-amber-500/20 text-amber-300">
                        RevComp
                      </span>
                    )}
                  </span>
                  <span className="font-mono text-[10px] text-gray-400">
                    Ref {alignResult.refStart}..{alignResult.refEnd}
                  </span>
                </div>
                <div className="text-[10px] font-mono text-gray-300 flex items-center gap-2">
                  <span>{isEn ? 'Match:' : '一致:'} {alignResult.matches}</span>
                  <span className="text-rose-300">{isEn ? 'Mismatch:' : '変異:'} {alignResult.mismatches}</span>
                  <span className="text-amber-300">Gap: {alignResult.gaps}</span>
                </div>

                {/* Compact alignment preview blocks */}
                <div className="bg-black/40 rounded-lg p-2 font-mono text-[10px] leading-tight overflow-x-auto max-h-40 custom-scrollbar space-y-2">
                  {Array.from({ length: Math.min(20, Math.ceil(alignResult.length / 40)) }, (_, b) => {
                    const s = b * 40;
                    const rSeg = alignResult.alignedRef.slice(s, s + 40);
                    const mSeg = alignResult.midline.slice(s, s + 40);
                    const qSeg = alignResult.alignedQuery.slice(s, s + 40);
                    return (
                      <div key={b} className="whitespace-pre">
                        <div className="text-gray-400">Ref: {rSeg}</div>
                        <div className="text-teal-400">     {mSeg}</div>
                        <div className="text-sky-200">Qry: {qSeg}</div>
                      </div>
                    );
                  })}
                </div>

                {/* Mutation / Diff jump list */}
                {alignResult.diffs.length > 0 && (
                  <div className="space-y-1 max-h-32 overflow-y-auto custom-scrollbar">
                    <div className="text-[10px] font-semibold text-rose-300">
                      {isEn
                        ? `Detected Differences (${alignResult.diffs.length} — click to jump)`
                        : `検出された差異 (${alignResult.diffs.length}件 — クリックで移動)`}
                    </div>
                    {alignResult.diffs.slice(0, 40).map((d, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onSelectRange({ start: d.refPos, end: d.refPos })}
                        className="w-full text-left px-2 py-1 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-[10px] font-mono flex items-center justify-between"
                      >
                        <span className="text-rose-200">
                          Pos {d.refPos}: {d.refBase} → {d.queryBase}
                        </span>
                        <span className="text-gray-400 uppercase">{d.type}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const SequenceToolTabs = React.memo(SequenceToolTabsInner);
