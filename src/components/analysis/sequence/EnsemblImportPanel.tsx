import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Search,
  Loader2,
  ExternalLink,
  Dna,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Download,
  GitBranch,
  ChevronDown,
  ChevronUp,
  CheckSquare,
  Square,
  ArrowRight,
  PlusCircle,
  Globe,
  FileCode2,
} from 'lucide-react';
import { api } from '../../../api/client';
import type { BioSequence, SeqAnnotation } from './sequenceTypes';
import { parseSequenceFileText } from './bioinformaticsEngine';
import { Gff3ExportModal } from './Gff3ExportModal';

type EnsemblServerKey = 'ensembl' | 'ensemblgenomes';
type EnsemblSeqMode = 'genomic' | 'cdna' | 'cds' | 'protein';
type HomologRelation = 'ortholog' | 'homoeolog' | 'paralog';
type HomologTaxonGroup = 'triticeae' | 'plant' | 'animal_yeast' | 'other';

interface EnsemblSearchCandidate {
  id: string;
  display_name: string;
  species: string;
  description: string;
  server: EnsemblServerKey;
  matchReason: 'exact_id' | 'exact_symbol' | 'synonym' | 'search';
}

interface EnsemblSearchResponse {
  query: string;
  species: string;
  candidates: EnsemblSearchCandidate[];
}

interface EnsemblTranscriptInfo {
  id: string;
  display_name: string;
  biotype: string;
  is_canonical: boolean;
  is_mane_select: boolean;
  length: number;
  start: number;
  end: number;
  exon_count: number;
  has_protein: boolean;
  protein_id?: string;
  protein_length?: number;
}

interface EnsemblLookupResponse {
  server: EnsemblServerKey;
  serverUrl: string;
  ensemblUrl: string;
  gene: {
    id: string;
    display_name: string;
    description: string;
    species: string;
    assembly_name: string;
    biotype: string;
    seq_region_name: string;
    start: number;
    end: number;
    strand: 1 | -1;
  };
  transcripts: EnsemblTranscriptInfo[];
  selectedTranscriptId: string;
}

interface EnsemblHomologItem {
  targetId: string;
  targetProteinId: string;
  targetSpecies: string;
  rawTargetSpecies?: string;
  isCultivarVariant?: boolean;
  targetSymbol: string;
  targetDescription: string;
  relation: HomologRelation;
  homologyType: string;
  percId: number;
  percPos: number;
  sourcePercId: number;
  taxonomyLevel: string;
  taxonGroup?: HomologTaxonGroup;
  isPrioritySpecies: boolean;
  crossKingdom?: boolean;
  bridgeSpecies?: string;
  server: EnsemblServerKey;
}

interface EnsemblHomologsResponse {
  sourceGeneId: string;
  sourceSpecies: string;
  totalCount: number;
  rawTotalCount?: number;
  panBridge?: { species: string; geneId: string } | null;
  counts: {
    all: number;
    ortholog: number;
    homoeolog: number;
    paralog: number;
    triticeae?: number;
    plant?: number;
    animal_yeast?: number;
  };
  homologs: EnsemblHomologItem[];
}

interface EnsemblSequenceResponse {
  server: EnsemblServerKey;
  serverUrl: string;
  seqMode: EnsemblSeqMode;
  payload: Omit<BioSequence, 'id' | 'folder'>;
  metadata: Record<string, any>;
}

interface NcbiSearchEntry {
  uid: string;
  accession: string;
  title: string;
  organism: string;
  length: number;
  biomol: string;
  updateDate: string;
  ncbiUrl: string;
}

interface NcbiSearchResponse {
  query: string;
  totalCount: number;
  entries: NcbiSearchEntry[];
}

interface EnsemblImportPanelProps {
  targetFolder: string;
  initialQuery?: string;
  initialSpecies?: string;
  autoOpenHomologs?: boolean;
  onImportSequence: (payload: Omit<BioSequence, 'id'>, options?: { keepOpen?: boolean }) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

const TRITICEAE_SPECIES_LIST = [
  { id: 'triticum_aestivum', labelJa: 'パンコムギ (T. aestivum, 6x AABBDD)', labelEn: 'Triticum aestivum (Bread Wheat, 6x)' },
  { id: 'triticum_turgidum', labelJa: 'デュラムコムギ Svevo (T. turgidum, 4x AABB)', labelEn: 'Triticum turgidum cv. Svevo (Durum Wheat, 4x)' },
  { id: 'triticum_dicoccoides', labelJa: '野生二粒コムギ Zavitan (T. dicoccoides, 4x AABB)', labelEn: 'Triticum dicoccoides (Wild Emmer, 4x)' },
  { id: 'aegilops_tauschii', labelJa: 'タルホコムギ (Aegilops tauschii, 2x DD)', labelEn: 'Aegilops tauschii (D-genome progenitor, 2x)' },
  { id: 'triticum_urartu', labelJa: 'ウラルツコムギ (T. urartu, 2x AA)', labelEn: 'Triticum urartu (A-genome progenitor, 2x)' },
  { id: 'triticum_spelta', labelJa: 'スペルトコムギ (T. spelta, 6x AABBDD)', labelEn: 'Triticum spelta (Spelt Wheat, 6x)' },
  { id: 'secale_cereale', labelJa: 'ライムギ (Secale cereale, 2x RR)', labelEn: 'Secale cereale (Rye, 2x)' },
  { id: 'hordeum_vulgare', labelJa: 'オオムギ (Hordeum vulgare)', labelEn: 'Hordeum vulgare (Barley)' },
  { id: 'brachypodium_distachyon', labelJa: 'ミナトカモジグサ (Brachypodium distachyon)', labelEn: 'Brachypodium distachyon' },
];

const PLANT_SPECIES = [
  { id: 'arabidopsis_thaliana', labelJa: 'シロイヌナズナ (Arabidopsis thaliana)', labelEn: 'Arabidopsis thaliana' },
  { id: 'oryza_sativa', labelJa: 'イネ (Oryza sativa)', labelEn: 'Oryza sativa (Rice)' },
  { id: 'zea_mays', labelJa: 'トウモロコシ (Zea mays)', labelEn: 'Zea mays (Maize)' },
  { id: 'sorghum_bicolor', labelJa: 'ソルガム (Sorghum bicolor)', labelEn: 'Sorghum bicolor' },
  { id: 'solanum_lycopersicum', labelJa: 'トマト (Solanum lycopersicum)', labelEn: 'Solanum lycopersicum (Tomato)' },
  { id: 'glycine_max', labelJa: 'ダイズ (Glycine max)', labelEn: 'Glycine max (Soybean)' },
  { id: 'brassica_napus', labelJa: 'セイヨウアブラナ (Brassica napus)', labelEn: 'Brassica napus' },
  { id: 'marchantia_polymorpha', labelJa: 'ゼニゴケ (Marchantia polymorpha)', labelEn: 'Marchantia polymorpha' },
  { id: 'physcomitrium_patens', labelJa: 'ヒメツリガネゴケ (Physcomitrium patens)', labelEn: 'Physcomitrium patens' },
];

const ANIMAL_MODEL_SPECIES = [
  { id: 'homo_sapiens', labelJa: 'ヒト (Homo sapiens)', labelEn: 'Homo sapiens (Human)' },
  { id: 'mus_musculus', labelJa: 'マウス (Mus musculus)', labelEn: 'Mus musculus (Mouse)' },
  { id: 'rattus_norvegicus', labelJa: 'ラット (Rattus norvegicus)', labelEn: 'Rattus norvegicus (Rat)' },
  { id: 'danio_rerio', labelJa: 'ゼブラフィッシュ (Danio rerio)', labelEn: 'Danio rerio (Zebrafish)' },
  { id: 'drosophila_melanogaster', labelJa: 'ショウジョウバエ (Drosophila)', labelEn: 'Drosophila melanogaster' },
  { id: 'caenorhabditis_elegans', labelJa: '線虫 (C. elegans)', labelEn: 'Caenorhabditis elegans' },
  { id: 'saccharomyces_cerevisiae', labelJa: '出芽酵母 (S. cerevisiae)', labelEn: 'Saccharomyces cerevisiae' },
  { id: 'schizosaccharomyces_pombe', labelJa: '分裂酵母 (S. pombe)', labelEn: 'Schizosaccharomyces pombe' },
  { id: 'escherichia_coli_str_k_12_substr_mg1655', labelJa: '大腸菌 K-12 (E. coli)', labelEn: 'Escherichia coli K-12' },
];

const NCBI_FALLBACK_SPECIES = [
  { id: 'ncbi:Callitriche', labelJa: 'ミズハコベ属 (Callitriche — NCBI GenBank)', labelEn: 'Callitriche (NCBI GenBank)' },
  { id: 'ncbi:custom', labelJa: 'その他の非 Ensembl 生物種 (NCBI GenBank 検索)', labelEn: 'Other non-Ensembl species (NCBI GenBank)' },
];

const SPECIES_LABEL_MAP: Record<string, { ja: string; en: string }> = {
  arabidopsis_thaliana: { ja: 'シロイヌナズナ', en: 'A. thaliana' },
  triticum_aestivum: { ja: 'パンコムギ', en: 'T. aestivum (6x)' },
  triticum_turgidum: { ja: 'デュラムコムギ (Svevo)', en: 'T. turgidum (Svevo 4x)' },
  triticum_dicoccoides: { ja: '野生二粒コムギ (Zavitan)', en: 'T. dicoccoides (4x)' },
  aegilops_tauschii: { ja: 'タルホコムギ (Ae. tauschii)', en: 'Ae. tauschii (DD)' },
  triticum_urartu: { ja: 'ウラルツコムギ (T. urartu)', en: 'T. urartu (AA)' },
  triticum_spelta: { ja: 'スペルトコムギ', en: 'T. spelta (6x)' },
  secale_cereale: { ja: 'ライムギ', en: 'S. cereale (Rye)' },
  hordeum_vulgare: { ja: 'オオムギ', en: 'H. vulgare (Barley)' },
  brachypodium_distachyon: { ja: 'ミナトカモジグサ', en: 'B. distachyon' },
  oryza_sativa: { ja: 'イネ', en: 'O. sativa (Rice)' },
  zea_mays: { ja: 'トウモロコシ', en: 'Z. mays (Maize)' },
  sorghum_bicolor: { ja: 'ソルガム', en: 'S. bicolor' },
  solanum_lycopersicum: { ja: 'トマト', en: 'S. lycopersicum' },
  glycine_max: { ja: 'ダイズ', en: 'G. max (Soybean)' },
  brassica_napus: { ja: 'セイヨウアブラナ', en: 'B. napus' },
  marchantia_polymorpha: { ja: 'ゼニゴケ', en: 'M. polymorpha' },
  physcomitrium_patens: { ja: 'ヒメツリガネゴケ', en: 'P. patens' },
  homo_sapiens: { ja: 'ヒト', en: 'H. sapiens' },
  mus_musculus: { ja: 'マウス', en: 'M. musculus' },
  rattus_norvegicus: { ja: 'ラット', en: 'R. norvegicus' },
  danio_rerio: { ja: 'ゼブラフィッシュ', en: 'D. rerio' },
  drosophila_melanogaster: { ja: 'ショウジョウバエ', en: 'D. melanogaster' },
  caenorhabditis_elegans: { ja: '線虫', en: 'C. elegans' },
  saccharomyces_cerevisiae: { ja: '出芽酵母', en: 'S. cerevisiae' },
  schizosaccharomyces_pombe: { ja: '分裂酵母', en: 'S. pombe' },
};

const QUICK_EXAMPLES: Array<{ label: string; query: string; species: string }> = [
  { label: 'REC8 (全生物種)', query: 'REC8', species: 'auto' },
  { label: 'KNL1 (全生物種)', query: 'KNL1', species: 'auto' },
  { label: 'TraesCS1D02G427800 (Wheat Rec8)', query: 'TraesCS1D02G427800', species: 'triticum_aestivum' },
  { label: 'AET1Gv20995900 (Ae. tauschii)', query: 'AET1Gv20995900', species: 'aegilops_tauschii' },
  { label: 'TRITD1Bv1G219610 (Svevo 4x)', query: 'TRITD1Bv1G219610', species: 'triticum_turgidum' },
  { label: 'Callitriche (NCBI)', query: 'rbcL', species: 'ncbi:Callitriche' },
];

function isLikelyStableEnsemblId(q: string): boolean {
  const s = q.trim();
  if (/^https?:\/\/[^/]*ensembl/i.test(s)) return true;
  return (
    /^AT[1-5MC]G\d{5}(\.\d+)?$/i.test(s) ||
    /^(TraesCS|TRIAE_|TRITD|TRIDC|AET\d+G|TuG\d+|SECCE)/i.test(s) ||
    /^(Os\d{2}[gt]\d+|LOC_Os\d{2}g|BGIOSGA)/i.test(s) ||
    /^(Zm00\d+[a-z]+\d+|GRMZM)/i.test(s) ||
    /^Solyc\d{2}g/i.test(s) ||
    /^Glyma\./i.test(s) ||
    /^HORVU/i.test(s) ||
    /^(Mp\d+g\d+|Mapoly)/i.test(s) ||
    /^Pp3c/i.test(s) ||
    /^SP[ABC][CP]?\d+/i.test(s) ||
    /^ENS[A-Z]*[GTP]\d{11}(\.\d+)?$/i.test(s) ||
    /^FB(gn|tr|pp)\d+/i.test(s) ||
    /^WBGene\d+/i.test(s) ||
    /^Y[A-P][LR]\d{3}[CW](-[A-Z])?$/i.test(s)
  );
}

function formatSpeciesShort(sp: string, isEn: boolean): string {
  const clean = String(sp || '').trim().toLowerCase();
  const known = SPECIES_LABEL_MAP[clean];
  if (known) return isEn ? known.en : known.ja;
  if (!clean) return '-';
  // Format cultivar variants nicely (e.g. triticum_aestivum_lancer -> T. aestivum (lancer))
  if (clean.startsWith('triticum_aestivum_')) {
    const cv = clean.replace('triticum_aestivum_', '');
    return isEn ? `T. aestivum (${cv})` : `パンコムギ (${cv})`;
  }
  if (clean.startsWith('hordeum_vulgare_')) {
    const cv = clean.replace('hordeum_vulgare_', '');
    return isEn ? `H. vulgare (${cv})` : `オオムギ (${cv})`;
  }
  const parts = clean.split('_');
  if (parts.length >= 2) {
    return `${parts[0]![0]?.toUpperCase() || ''}. ${parts.slice(1).join(' ')}`;
  }
  return clean;
}

export const EnsemblImportPanel: React.FC<EnsemblImportPanelProps> = ({
  targetFolder,
  initialQuery,
  initialSpecies,
  autoOpenHomologs,
  onImportSequence,
  onNotify,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');

  const [panelMode, setPanelMode] = useState<'gene' | 'homologs'>(autoOpenHomologs ? 'homologs' : 'gene');
  const [species, setSpecies] = useState<string>(initialSpecies || 'auto');
  const [query, setQuery] = useState<string>(initialQuery || '');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [searchCandidates, setSearchCandidates] = useState<EnsemblSearchCandidate[]>([]);
  const [lookupData, setLookupData] = useState<EnsemblLookupResponse | null>(null);

  // NCBI GenBank fallback state (for Callitriche & non-Ensembl species)
  const [ncbiEntries, setNcbiEntries] = useState<NcbiSearchEntry[]>([]);
  const [ncbiTotalCount, setNcbiTotalCount] = useState<number>(0);
  const [ncbiImportingAcc, setNcbiImportingAcc] = useState<string | null>(null);

  const [selectedTxId, setSelectedTxId] = useState<string>('');
  const [seqMode, setSeqMode] = useState<EnsemblSeqMode>('genomic');
  const [upstreamBp, setUpstreamBp] = useState<number>(2000);
  const [downstreamBp, setDownstreamBp] = useState<number>(500);
  const [autoTranslateExons, setAutoTranslateExons] = useState<boolean>(true);

  const [fetchingSeq, setFetchingSeq] = useState(false);
  const [fetchedPreview, setFetchedPreview] = useState<EnsemblSequenceResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [gff3ModalOpen, setGff3ModalOpen] = useState(false);

  // Homologs (Orthologs / Homoeologs / Paralogs) state
  const [homologsOpen, setHomologsOpen] = useState(false);
  const [loadingHomologs, setLoadingHomologs] = useState(false);
  const [homologsError, setHomologsError] = useState<string | null>(null);
  const [homologsData, setHomologsData] = useState<EnsemblHomologsResponse | null>(null);
  const [homologRelationFilter, setHomologRelationFilter] = useState<'all' | HomologRelation>('all');
  const [homologTaxonFilter, setHomologTaxonFilter] = useState<'all' | 'triticeae' | 'plant' | 'animal_yeast'>('all');
  const [homologSearchFilter, setHomologSearchFilter] = useState<string>('');
  const [prioritySpeciesOnly, setPrioritySpeciesOnly] = useState<boolean>(true);
  const [selectedHomologIds, setSelectedHomologIds] = useState<Set<string>>(new Set());
  const [homologImportMode, setHomologImportMode] = useState<EnsemblSeqMode>('cds');
  const [batchImporting, setBatchImporting] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; label: string } | null>(null);
  const [importedHomologIds, setImportedHomologIds] = useState<Set<string>>(new Set());

  const isNcbiMode = species.startsWith('ncbi:');

  const resetHomologsState = () => {
    setHomologsOpen(false);
    setHomologsData(null);
    setHomologsError(null);
    setSelectedHomologIds(new Set());
    setHomologRelationFilter('all');
    setHomologTaxonFilter('all');
    setHomologSearchFilter('');
  };

  // Direct lookup by known Gene/Transcript ID (or single resolved symbol)
  const loadGeneDetails = async (targetQuery: string, targetSpecies?: string, openHomologsAfter = false) => {
    setLookingUp(true);
    setLookupError(null);
    setLookupData(null);
    setFetchedPreview(null);
    setNcbiEntries([]);
    resetHomologsState();
    try {
      const res = await api.post<EnsemblLookupResponse>('/sequences/ensembl/lookup', {
        query: targetQuery,
        species: targetSpecies || 'auto',
      });
      setLookupData(res);
      setSelectedTxId(res.selectedTranscriptId || res.transcripts[0]?.id || '');
      const tx = res.transcripts.find(t => t.id === (res.selectedTranscriptId || res.transcripts[0]?.id));
      if (tx && !tx.has_protein && (seqMode === 'cds' || seqMode === 'protein')) {
        setSeqMode('genomic');
      }
      if (openHomologsAfter) {
        void fetchHomologsForGene(res.gene.id, res.gene.species);
      }
    } catch (err: any) {
      setLookupError(err?.message || (isEn ? 'Failed to query Ensembl API' : 'Ensembl API の検索に失敗しました'));
    } finally {
      setLookingUp(false);
    }
  };

  // NCBI GenBank search (for Callitriche & any non-Ensembl species)
  const runNcbiSearch = async (overrideQuery?: string, overrideSpecies?: string) => {
    const q = (overrideQuery !== undefined ? overrideQuery : query).trim();
    const sp = overrideSpecies !== undefined ? overrideSpecies : species;
    const organism = sp === 'ncbi:Callitriche' ? 'Callitriche' : '';
    if (!organism && !q) {
      onNotify(
        'warning',
        isEn ? 'Enter an organism or gene name to search NCBI GenBank' : 'NCBI GenBank で検索する生物種または遺伝子名を入力してください'
      );
      return;
    }

    setLookingUp(true);
    setLookupError(null);
    setSearchCandidates([]);
    setLookupData(null);
    setFetchedPreview(null);
    setNcbiEntries([]);
    resetHomologsState();

    try {
      const res = await api.post<NcbiSearchResponse>('/sequences/ncbi/search', {
        organism,
        query: q,
      });
      setNcbiTotalCount(res.totalCount || 0);
      setNcbiEntries(res.entries || []);
      if (!res.entries || res.entries.length === 0) {
        setLookupError(
          isEn
            ? `No NCBI GenBank sequences found for "${organism ? `${organism} ` : ''}${q}".`
            : `NCBI GenBank で「${organism ? `${organism} ` : ''}${q}」に一致する配列が見つかりませんでした。`
        );
      }
    } catch (err: any) {
      setLookupError(err?.message || (isEn ? 'Failed to search NCBI GenBank' : 'NCBI GenBank の検索に失敗しました'));
    } finally {
      setLookingUp(false);
    }
  };

  const handleImportNcbiEntry = async (entry: NcbiSearchEntry) => {
    setNcbiImportingAcc(entry.accession);
    try {
      const res = await api.post<{
        accession: string;
        format: 'genbank' | 'fasta';
        ncbiUrl: string;
        rawContent: string;
      }>('/sequences/ncbi/fetch', { accession: entry.accession });

      const parsed = parseSequenceFileText(res.rawContent, `${entry.accession}.gb`);
      const importedAnns = autoTranslateExons
        ? parsed.annotations || []
        : (parsed.annotations || []).filter(a => a.type !== 'translation');
      await onImportSequence({
        name: parsed.name && parsed.name !== 'Untitled' ? `${parsed.name} (${entry.accession})` : `${entry.organism || 'NCBI'} ${entry.accession}`,
        description: entry.title || parsed.description || `Imported from NCBI GenBank (${entry.accession})`,
        seq_type: parsed.seq_type,
        topology: parsed.topology,
        sequence: parsed.sequence,
        folder: targetFolder,
        tags: ['NCBI GenBank', entry.organism || 'Non-Ensembl'].filter(Boolean),
        annotations: importedAnns,
        primers: [],
        metadata: {
          source: 'ncbi_genbank',
          accession: entry.accession,
          organism: entry.organism,
          ncbi_url: res.ncbiUrl,
        },
      });
    } catch (err: any) {
      onNotify('error', err?.message || (isEn ? 'Failed to import NCBI record' : 'NCBI 配列の取り込みに失敗しました'));
    } finally {
      setNcbiImportingAcc(null);
    }
  };

  // Smart search entry point: handles Ensembl IDs, URLs, gene names (REC8, KNL1...), and NCBI species (Callitriche)
  const runSearchOrLookup = async (overrideQuery?: string, overrideSpecies?: string, openHomologsAfter?: boolean) => {
    const q = (overrideQuery !== undefined ? overrideQuery : query).trim();
    const sp = overrideSpecies !== undefined ? overrideSpecies : species;

    if (sp.startsWith('ncbi:')) {
      await runNcbiSearch(q, sp);
      return;
    }

    const shouldOpenHomologs = openHomologsAfter !== undefined ? openHomologsAfter : panelMode === 'homologs';
    if (!q) {
      onNotify(
        'warning',
        isEn
          ? 'Enter a Gene Name (e.g. REC8, KNL1), Gene ID, or Transcript ID'
          : '遺伝子名（例: REC8, KNL1）・Gene ID・Transcript ID を入力してください'
      );
      return;
    }

    // Fast path for exact Ensembl stable IDs (AT1G65480, TraesCS..., TRITD..., AET..., ENSG..., ENSP...) or URLs
    if (isLikelyStableEnsemblId(q)) {
      setSearchCandidates([]);
      setNcbiEntries([]);
      await loadGeneDetails(q, sp, shouldOpenHomologs);
      return;
    }

    // Gene name / symbol / keyword search across species (or within selected species)
    setLookingUp(true);
    setLookupError(null);
    setSearchCandidates([]);
    setLookupData(null);
    setFetchedPreview(null);
    setNcbiEntries([]);
    resetHomologsState();

    try {
      const searchRes = await api.post<EnsemblSearchResponse>('/sequences/ensembl/search', {
        query: q,
        species: sp,
      });
      const cands = searchRes.candidates || [];
      if (cands.length === 0) {
        setLookupError(
          isEn
            ? `No matching genes found for "${q}"${sp !== 'auto' ? ` in ${sp}` : ''}. Try switching species to "All Species (Auto)" or "NCBI GenBank" for non-Ensembl organisms.`
            : `「${q}」${sp !== 'auto' ? ` (${formatSpeciesShort(sp, false)})` : ''} に一致する遺伝子が見つかりませんでした。生物種を「自動判別」または非 Ensembl 種の場合は「NCBI GenBank」に切り替えてお試しください。`
        );
        return;
      }

      if (cands.length === 1) {
        const only = cands[0]!;
        await loadGeneDetails(only.id, only.species || sp, shouldOpenHomologs);
        return;
      }

      setSearchCandidates(cands);
    } catch (err: any) {
      setLookupError(err?.message || (isEn ? 'Failed to search Ensembl' : 'Ensembl 遺伝子検索に失敗しました'));
    } finally {
      setLookingUp(false);
    }
  };

  // Auto-run when launched from an existing Ensembl sequence or Homologs shortcut
  useEffect(() => {
    if (autoOpenHomologs) {
      setPanelMode('homologs');
    }
    if (initialQuery && initialQuery.trim()) {
      setQuery(initialQuery.trim());
      setSpecies(initialSpecies || 'auto');
      void runSearchOrLookup(initialQuery.trim(), initialSpecies || 'auto', Boolean(autoOpenHomologs));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery, initialSpecies, autoOpenHomologs]);

  const fetchHomologsForGene = async (geneId: string, geneSpecies: string) => {
    setHomologsOpen(true);
    setLoadingHomologs(true);
    setHomologsError(null);
    setSelectedHomologIds(new Set());
    setHomologTaxonFilter('all');
    try {
      const res = await api.post<EnsemblHomologsResponse>('/sequences/ensembl/homologs', {
        geneId,
        species: geneSpecies,
        type: 'all',
      });
      setHomologsData(res);
      const hasPriority = (res.homologs || []).some(h => h.isPrioritySpecies);
      setPrioritySpeciesOnly(hasPriority);
      setHomologImportMode(seqMode);
    } catch (err: any) {
      setHomologsError(
        err?.message || (isEn ? 'Failed to fetch homologs from Ensembl Compara' : 'Ensembl Compara からのホモログ取得に失敗しました')
      );
    } finally {
      setLoadingHomologs(false);
    }
  };

  const handleFetchSequence = async () => {
    if (!lookupData) return;
    setFetchingSeq(true);
    setLookupError(null);
    setFetchedPreview(null);
    try {
      const res = await api.post<EnsemblSequenceResponse>('/sequences/ensembl/sequence', {
        server: lookupData.server,
        geneId: lookupData.gene.id,
        transcriptId: selectedTxId || lookupData.selectedTranscriptId,
        seqMode,
        upstreamBp: seqMode === 'genomic' ? Math.max(0, Math.min(10000, upstreamBp || 0)) : 0,
        downstreamBp: seqMode === 'genomic' ? Math.max(0, Math.min(10000, downstreamBp || 0)) : 0,
        autoTranslateExons,
      });
      setFetchedPreview(res);
    } catch (err: any) {
      setLookupError(err?.message || (isEn ? 'Failed to fetch sequence from Ensembl' : 'Ensembl からの配列取得に失敗しました'));
    } finally {
      setFetchingSeq(false);
    }
  };

  const handleImportNow = async () => {
    if (!fetchedPreview) return;
    setSaving(true);
    try {
      await onImportSequence({
        ...fetchedPreview.payload,
        folder: targetFolder,
      });
    } finally {
      setSaving(false);
    }
  };

  const filteredHomologs = useMemo(() => {
    if (!homologsData?.homologs) return [];
    const kw = homologSearchFilter.trim().toLowerCase();
    return homologsData.homologs.filter(h => {
      if (homologRelationFilter !== 'all' && h.relation !== homologRelationFilter) return false;
      if (homologTaxonFilter !== 'all' && h.taxonGroup !== homologTaxonFilter) return false;
      if (prioritySpeciesOnly && !kw && !h.isPrioritySpecies && h.relation !== 'homoeolog' && !h.crossKingdom) {
        return false;
      }
      if (kw) {
        const hay = `${h.targetId} ${h.targetSymbol} ${h.targetSpecies} ${h.rawTargetSpecies || ''} ${formatSpeciesShort(h.targetSpecies, false)} ${formatSpeciesShort(h.targetSpecies, true)} ${h.targetDescription} ${h.homologyType}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [homologsData, homologRelationFilter, homologTaxonFilter, homologSearchFilter, prioritySpeciesOnly]);

  const toggleSelectHomolog = (targetId: string) => {
    setSelectedHomologIds(prev => {
      const next = new Set(prev);
      if (next.has(targetId)) next.delete(targetId);
      else next.add(targetId);
      return next;
    });
  };

  const handleSelectAllVisibleHomologs = () => {
    const visibleIds = filteredHomologs.map(h => h.targetId);
    const allSelected = visibleIds.length > 0 && visibleIds.every(id => selectedHomologIds.has(id));
    if (allSelected) {
      setSelectedHomologIds(prev => {
        const next = new Set(prev);
        visibleIds.forEach(id => next.delete(id));
        return next;
      });
    } else {
      setSelectedHomologIds(prev => {
        const next = new Set(prev);
        visibleIds.slice(0, 20).forEach(id => next.add(id));
        return next;
      });
    }
  };

  const handleBatchImportHomologs = async () => {
    if (!homologsData || selectedHomologIds.size === 0) return;
    const targets = homologsData.homologs.filter(h => selectedHomologIds.has(h.targetId));
    if (targets.length === 0) return;

    setBatchImporting(true);
    let successCount = 0;
    const failedLabels: string[] = [];

    try {
      for (let i = 0; i < targets.length; i++) {
        const item = targets[i]!;
        const label = item.targetSymbol !== item.targetId ? `${item.targetSymbol} (${item.targetId})` : item.targetId;
        setBatchProgress({ current: i + 1, total: targets.length, label });

        try {
          const seqRes = await api.post<EnsemblSequenceResponse>('/sequences/ensembl/sequence', {
            server: item.server,
            geneId: item.targetId,
            transcriptId: '',
            seqMode: homologImportMode,
            upstreamBp: homologImportMode === 'genomic' ? Math.max(0, Math.min(10000, upstreamBp || 0)) : 0,
            downstreamBp: homologImportMode === 'genomic' ? Math.max(0, Math.min(10000, downstreamBp || 0)) : 0,
            autoTranslateExons,
          });

          const relationTag =
            item.relation === 'homoeolog'
              ? 'Homoeolog'
              : item.relation === 'paralog'
              ? 'Paralog'
              : 'Ortholog';
          const sourceLabel = lookupData?.gene.display_name || lookupData?.gene.id || homologsData.sourceGeneId;

          await onImportSequence(
            {
              ...seqRes.payload,
              folder: targetFolder,
              tags: Array.from(
                new Set([
                  ...(seqRes.payload.tags || []),
                  relationTag,
                  `Homolog of ${sourceLabel}`,
                ])
              ),
              metadata: {
                ...(seqRes.payload.metadata || {}),
                homolog_of: lookupData?.gene.id || homologsData.sourceGeneId,
                homolog_of_symbol: sourceLabel,
                homology_relation: item.relation,
                homology_type: item.homologyType,
                homology_perc_id: item.percId,
              },
            },
            { keepOpen: true }
          );

          successCount++;
          setImportedHomologIds(prev => new Set(prev).add(item.targetId));
          setSelectedHomologIds(prev => {
            const next = new Set(prev);
            next.delete(item.targetId);
            return next;
          });
        } catch (err: any) {
          console.error('[EnsemblImportPanel] homolog batch import failed:', item.targetId, err);
          failedLabels.push(`${label} (${err?.message || 'Error'})`);
        }
      }

      if (successCount > 0) {
        onNotify(
          'success',
          isEn
            ? `Added ${successCount} homolog sequence${successCount > 1 ? 's' : ''} to your library${targetFolder ? ` (${targetFolder})` : ''}`
            : `${successCount} 件のホモログ配列をライブラリに追加しました${targetFolder ? `（フォルダ: ${targetFolder}）` : ''}`
        );
      }
      if (failedLabels.length > 0) {
        onNotify(
          'warning',
          isEn
            ? `Failed to import ${failedLabels.length}: ${failedLabels.slice(0, 2).join(', ')}`
            : `${failedLabels.length} 件の取得に失敗しました: ${failedLabels.slice(0, 2).join(', ')}`
        );
      }
    } finally {
      setBatchImporting(false);
      setBatchProgress(null);
    }
  };

  const selectedTx = lookupData?.transcripts.find(t => t.id === selectedTxId) || lookupData?.transcripts[0];

  const summarizeAnnotations = (anns: SeqAnnotation[]) => {
    const counts: Record<string, number> = {};
    for (const a of anns) {
      counts[a.type] = (counts[a.type] || 0) + 1;
    }
    return Object.entries(counts)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' · ');
  };

  const relationBadge = (relation: HomologRelation, homologyType: string) => {
    if (relation === 'homoeolog') {
      return {
        label: isEn ? 'Homoeolog (A/B/D)' : '同祖 (Homoeolog)',
        cls: 'bg-amber-500/20 border-amber-400/40 text-amber-200',
      };
    }
    if (relation === 'paralog') {
      return {
        label: isEn ? 'Paralog' : 'パラログ',
        cls: 'bg-violet-500/20 border-violet-400/40 text-violet-200',
      };
    }
    const ratio = homologyType.includes('one2one')
      ? '1:1'
      : homologyType.includes('one2many')
      ? '1:N'
      : homologyType.includes('many2many')
      ? 'N:N'
      : '';
    return {
      label: isEn ? `Ortholog${ratio ? ` ${ratio}` : ''}` : `オルソログ${ratio ? ` ${ratio}` : ''}`,
      cls: 'bg-sky-500/20 border-sky-400/40 text-sky-200',
    };
  };

  return (
    <div className="space-y-3">
      {/* Mode Switcher: Single Gene Import vs Homologs (Orthologs / Paralogs / Homoeologs) */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/35 border border-white/10">
        <button
          type="button"
          onClick={() => setPanelMode('gene')}
          className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            panelMode === 'gene'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-gray-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Dna className="w-3.5 h-3.5" />
          <span>{isEn ? 'Search Gene / Import' : '遺伝子・配列を検索して取得'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setPanelMode('homologs');
            if (isNcbiMode) setSpecies('auto');
            if (lookupData && !homologsOpen) {
              void fetchHomologsForGene(lookupData.gene.id, lookupData.gene.species);
            }
          }}
          className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            panelMode === 'homologs'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-indigo-300 hover:text-white hover:bg-indigo-500/15'
          }`}
        >
          <GitBranch className="w-3.5 h-3.5" />
          <span>{isEn ? 'Add Homologs (Ortho / Para)' : 'ホモログを追加 (オルソログ / パラログ)'}</span>
        </button>
      </div>

      {panelMode === 'homologs' && !lookupData && (
        <div className="px-3 py-2 rounded-lg bg-indigo-500/10 border border-indigo-400/30 text-[11px] text-indigo-200 leading-relaxed">
          {isEn
            ? 'Enter a query gene name (e.g. REC8, KNL1) or Ensembl ID (e.g. TraesCS1D02G427800, TRITD1Bv1G219610, AET1Gv20995900, AT5G05490) below to list orthologs, paralogs, Triticeae relatives (Svevo, Ae. tauschii), plants (Rice, Maize, Arabidopsis), and cross-kingdom homologs (Human, Mouse, Yeast).'
            : '基準遺伝子（例: REC8, KNL1, TraesCS1D02G427800, AT5G05490）を検索すると、コムギ近縁種（Svevo・Ae. tauschii・野生二粒コムギ等）、主要植物（イネ・トウモロコシ・シロイヌナズナ）、および界横断ホモログ（ヒト・マウス・酵母）を一覧表示してまとめて追加できます。'}
        </div>
      )}

      {/* Species + Query row */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
        <div className="sm:col-span-5">
          <label className="text-gray-400 text-[11px] block mb-1">
            {isEn ? 'Species (Ensembl Plants / Vertebrates / NCBI)' : '生物種（コムギ近縁種・植物・動物・NCBI）'}
          </label>
          <select
            value={species}
            onChange={e => setSpecies(e.target.value)}
            className="w-full bg-black/45 border border-white/15 rounded-lg px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
          >
            <option value="auto" className="bg-[#161b22]">
              {isEn ? 'Auto-detect (Search All Major Species)' : '自動判別（全主要生物種から検索）'}
            </option>
            <optgroup label={isEn ? 'Wheat & Triticeae Relatives (Ensembl Plants)' : 'コムギ・近縁野生種 (Ensembl Plants)'} className="bg-[#161b22]">
              {TRITICEAE_SPECIES_LIST.map(sp => (
                <option key={sp.id} value={sp.id} className="bg-[#161b22]">
                  {isEn ? sp.labelEn : sp.labelJa}
                </option>
              ))}
            </optgroup>
            <optgroup label={isEn ? 'Major Plants (Ensembl Plants)' : '主要植物 (Ensembl Plants)'} className="bg-[#161b22]">
              {PLANT_SPECIES.map(sp => (
                <option key={sp.id} value={sp.id} className="bg-[#161b22]">
                  {isEn ? sp.labelEn : sp.labelJa}
                </option>
              ))}
            </optgroup>
            <optgroup label={isEn ? 'Animals, Yeast & Models (Ensembl)' : '動物・酵母・モデル生物 (Ensembl)'} className="bg-[#161b22]">
              {ANIMAL_MODEL_SPECIES.map(sp => (
                <option key={sp.id} value={sp.id} className="bg-[#161b22]">
                  {isEn ? sp.labelEn : sp.labelJa}
                </option>
              ))}
            </optgroup>
            <optgroup label={isEn ? 'Non-Ensembl Species (NCBI GenBank)' : '非 Ensembl 生物種 (NCBI GenBank 検索)'} className="bg-[#161b22]">
              {NCBI_FALLBACK_SPECIES.map(sp => (
                <option key={sp.id} value={sp.id} className="bg-[#161b22]">
                  {isEn ? sp.labelEn : sp.labelJa}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div className="sm:col-span-7">
          <label className="text-gray-400 text-[11px] block mb-1">
            {isNcbiMode
              ? isEn
                ? 'NCBI GenBank Query (gene name, keyword, or Accession — blank to browse)'
                : 'NCBI GenBank 検索語（遺伝子名・キーワード・Accession、空欄で一覧）'
              : isEn
              ? 'Gene Name / Symbol, Gene ID, or Ensembl URL'
              : '遺伝子名・シンボル（REC8, KNL1 等）・Gene ID・URL'}
          </label>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  runSearchOrLookup();
                }
              }}
              placeholder={
                isNcbiMode
                  ? species === 'ncbi:Callitriche'
                    ? isEn
                      ? 'e.g. rbcL, matK, Callitriche palustris (or leave blank)'
                      : '例: rbcL, matK, palustris（空欄で Callitriche 配列一覧）'
                    : isEn
                    ? 'e.g. Callitriche palustris rbcL, or GenBank Accession'
                    : '例: Callitriche palustris rbcL または GenBank Accession'
                  : isEn
                  ? 'e.g. REC8, KNL1, TraesCS1D02G427800, TRITD..., AET..., AT1G65480'
                  : '例: REC8, KNL1, TraesCS1D02G427800, TRITD..., AET..., AT5G05490'
              }
              className="flex-1 bg-black/45 border border-white/15 rounded-lg px-2.5 py-2 text-xs text-white font-mono outline-none focus:border-emerald-400"
            />
            <button
              type="button"
              disabled={lookingUp}
              onClick={() => runSearchOrLookup()}
              className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              {lookingUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>{isEn ? 'Search' : '検索'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 1-Click Examples */}
      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
        <span className="text-gray-500">{isEn ? 'Quick test:' : 'サンプル:'}</span>
        {QUICK_EXAMPLES.map(ex => (
          <button
            key={`${ex.species}-${ex.query}`}
            type="button"
            disabled={lookingUp}
            onClick={() => {
              setQuery(ex.query);
              setSpecies(ex.species);
              runSearchOrLookup(ex.query, ex.species);
            }}
            className="px-2 py-0.5 rounded-md bg-white/[0.05] hover:bg-emerald-500/20 border border-white/10 hover:border-emerald-400/40 text-gray-300 hover:text-emerald-200 transition-colors"
          >
            {ex.label}
          </button>
        ))}
      </div>

      {/* Error Banner */}
      {lookupError && (
        <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-400" />
          <div className="leading-relaxed">{lookupError}</div>
        </div>
      )}

      {/* NCBI GenBank Results (Callitriche & non-Ensembl species) */}
      {ncbiEntries.length > 0 && (
        <div className="p-3 rounded-xl bg-sky-950/35 border border-sky-400/40 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-sky-200">
              <Globe className="w-4 h-4 text-sky-400" />
              <span>
                {isEn
                  ? `NCBI GenBank Results (showing ${ncbiEntries.length} of ${ncbiTotalCount.toLocaleString()})`
                  : `NCBI GenBank 検索結果（全 ${ncbiTotalCount.toLocaleString()} 件中 ${ncbiEntries.length} 件表示）`}
              </span>
            </div>
            <span className="text-[10px] text-sky-300/80">
              {isEn ? 'Imports full GenBank (.gb) annotations' : 'GenBank 形式 (.gb) でアノテーション付き取り込み'}
            </span>
          </div>

          <div className="max-h-64 overflow-y-auto custom-scrollbar space-y-1.5 pr-1">
            {ncbiEntries.map(entry => (
              <div
                key={entry.accession}
                className="p-2 rounded-lg bg-black/35 border border-white/10 hover:border-sky-400/45 flex items-start justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-mono font-bold text-emerald-300">{entry.accession}</span>
                    {entry.organism && (
                      <span className="px-1.5 py-0.5 rounded text-[9.5px] bg-sky-500/20 border border-sky-400/30 text-sky-200 italic">
                        {entry.organism}
                      </span>
                    )}
                    <span className="text-[10px] font-mono text-gray-400">
                      {entry.length.toLocaleString()} bp
                    </span>
                  </div>
                  <div className="text-[11px] text-gray-200 mt-0.5 leading-snug">{entry.title}</div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <a
                    href={entry.ncbiUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-gray-300"
                    title="NCBI"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    disabled={ncbiImportingAcc !== null}
                    onClick={() => handleImportNcbiEntry(entry)}
                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[10.5px] font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    {ncbiImportingAcc === entry.accession ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Download className="w-3 h-3" />
                    )}
                    <span>{isEn ? 'Import' : '取り込む'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Multi-Match Candidate Selector (for Gene Name / Symbol search like REC8, KNL1) */}
      {searchCandidates.length > 0 && (
        <div className="p-2.5 rounded-xl bg-white/[0.03] border border-sky-500/35 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-sky-200">
              {isEn
                ? `Found ${searchCandidates.length} matching genes — select one to inspect & import:`
                : `${searchCandidates.length} 件の候補遺伝子が見つかりました（クリックして選択）:`}
            </span>
            {lookupData && (
              <button
                type="button"
                onClick={() => setSearchCandidates([])}
                className="text-[10px] text-gray-400 hover:text-white"
              >
                {isEn ? 'Hide list' : '候補を隠す'}
              </button>
            )}
          </div>
          <div className="max-h-52 overflow-y-auto custom-scrollbar space-y-1 pr-1">
            {searchCandidates.map(cand => {
              const isSelected = lookupData?.gene.id === cand.id;
              return (
                <button
                  key={`${cand.species}_${cand.id}`}
                  type="button"
                  disabled={lookingUp}
                  onClick={() => loadGeneDetails(cand.id, cand.species || species, panelMode === 'homologs')}
                  className={`w-full text-left p-2 rounded-lg border transition-all flex items-start justify-between gap-2 ${
                    isSelected
                      ? 'bg-emerald-500/20 border-emerald-400/60 text-white'
                      : 'bg-black/30 hover:bg-white/[0.07] border-white/10 hover:border-sky-400/50 text-gray-200'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-white">{cand.display_name}</span>
                      <span className="text-[10.5px] font-mono text-emerald-300">{cand.id}</span>
                      <span className="px-1.5 py-0.5 rounded text-[9.5px] bg-sky-500/20 border border-sky-400/30 text-sky-200">
                        {formatSpeciesShort(cand.species, isEn)}
                      </span>
                      {cand.matchReason === 'synonym' && (
                        <span className="px-1.5 py-0.5 rounded text-[9.5px] bg-amber-500/20 border border-amber-400/30 text-amber-200">
                          {isEn ? 'Alias / Synonym' : '別名一致'}
                        </span>
                      )}
                    </div>
                    {cand.description && (
                      <div className="text-[10.5px] text-gray-400 truncate mt-0.5">{cand.description}</div>
                    )}
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-gray-400 flex-shrink-0 mt-1" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step 1 Result: Gene Metadata + Transcript Selector + Sequence Mode Options */}
      {lookupData && (
        <div className="p-3 rounded-xl bg-white/[0.04] border border-emerald-500/30 space-y-3">
          {/* Gene Header */}
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-bold text-white">{lookupData.gene.display_name}</span>
                <span className="text-[11px] font-mono text-emerald-300">{lookupData.gene.id}</span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 border border-emerald-400/40 text-emerald-200">
                  {lookupData.server === 'ensemblgenomes' ? 'Ensembl Plants / Genomes' : 'Ensembl'}
                </span>
                {lookupData.gene.biotype && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] bg-white/10 text-gray-300">
                    {lookupData.gene.biotype}
                  </span>
                )}
              </div>
              {lookupData.gene.description && (
                <p className="text-[11px] text-gray-300 mt-1">{lookupData.gene.description}</p>
              )}
              <div className="text-[10.5px] font-mono text-gray-400 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                <span>
                  {formatSpeciesShort(lookupData.gene.species, isEn)} ({lookupData.gene.species})
                </span>
                {lookupData.gene.assembly_name && <span>{lookupData.gene.assembly_name}</span>}
                <span>
                  Chr {lookupData.gene.seq_region_name}:{lookupData.gene.start.toLocaleString()}–
                  {lookupData.gene.end.toLocaleString()} ({lookupData.gene.strand === 1 ? '+ strand' : '- strand'})
                </span>
              </div>
            </div>
            <a
              href={lookupData.ensemblUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[10.5px] text-sky-300 flex items-center gap-1 flex-shrink-0"
            >
              <span>Ensembl</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          {/* Transcript Isoform Picker */}
          {lookupData.transcripts.length > 0 && (
            <div>
              <label className="text-[11px] text-gray-400 block mb-1">
                {isEn
                  ? `Transcript Isoform (${lookupData.transcripts.length} available — Canonical selected by default)`
                  : `転写産物アイソフォーム（${lookupData.transcripts.length} 件 — 代表転写産物を自動選択済み）`}
              </label>
              <select
                value={selectedTxId}
                onChange={e => {
                  setSelectedTxId(e.target.value);
                  setFetchedPreview(null);
                }}
                className="w-full bg-black/45 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none focus:border-emerald-400"
              >
                {lookupData.transcripts.map(tx => {
                  const badges = [
                    tx.is_mane_select ? 'MANE Select' : '',
                    tx.is_canonical ? 'Canonical' : '',
                  ]
                    .filter(Boolean)
                    .join(', ');
                  const meta = [
                    `${tx.exon_count} exons`,
                    `${tx.length.toLocaleString()} bp`,
                    tx.protein_length ? `${tx.protein_length} aa` : tx.biotype,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <option key={tx.id} value={tx.id} className="bg-[#161b22]">
                      {tx.id} {badges ? `[${badges}] ` : ''}— {meta}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {/* Sequence Mode Selector */}
          <div>
            <label className="text-[11px] text-gray-400 block mb-1.5">
              {isEn ? 'Sequence Type & Auto-Annotations' : '取得する配列種別（Exon / CDS / UTR / Promoter を自動アノテーション）'}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'genomic', labelJa: 'Genomic DNA', labelEn: 'Genomic DNA', subJa: 'プロモーター+Exon/Intron', subEn: 'Promoter + Exon/Intron' },
                  { id: 'cdna', labelJa: 'cDNA / mRNA', labelEn: 'cDNA / mRNA', subJa: "5'UTR + CDS + 3'UTR", subEn: "5'UTR + CDS + 3'UTR" },
                  { id: 'cds', labelJa: 'CDS のみ', labelEn: 'CDS Only', subJa: '翻訳領域 (ATG..Stop)', subEn: 'Coding (ATG..Stop)' },
                  { id: 'protein', labelJa: 'Protein', labelEn: 'Protein', subJa: 'アミノ酸配列', subEn: 'Amino Acid Seq' },
                ] as const
              ).map(opt => {
                const disabled = (opt.id === 'cds' || opt.id === 'protein') && selectedTx && !selectedTx.has_protein;
                const active = seqMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setSeqMode(opt.id);
                      setFetchedPreview(null);
                    }}
                    className={`p-2 rounded-lg border text-left transition-all disabled:opacity-35 ${
                      active
                        ? 'bg-emerald-600/30 border-emerald-400 text-white'
                        : 'bg-black/30 border-white/10 text-gray-300 hover:border-white/25'
                    }`}
                  >
                    <div className="text-[11px] font-bold">{isEn ? opt.labelEn : opt.labelJa}</div>
                    <div className="text-[9.5px] text-gray-400 truncate mt-0.5">
                      {isEn ? opt.subEn : opt.subJa}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Upstream / Downstream Promoter Flank Controls (Genomic mode) */}
          {seqMode === 'genomic' && (
            <div className="p-2.5 rounded-lg bg-black/30 border border-white/10 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-amber-300">
                  {isEn ? "Upstream Promoter (5' flank)" : "上流プロモーター領域 (5' 側拡張)"}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {[0, 500, 1000, 2000, 3000].map(bp => (
                    <button
                      key={bp}
                      type="button"
                      onClick={() => {
                        setUpstreamBp(bp);
                        setFetchedPreview(null);
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                        upstreamBp === bp
                          ? 'bg-amber-500/30 border-amber-400 text-amber-100 font-bold'
                          : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                      }`}
                    >
                      {bp === 0 ? '0' : `${bp / 1000 >= 1 ? `${bp / 1000}kb` : `${bp}bp`}`}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    step={100}
                    value={upstreamBp}
                    onChange={e => {
                      setUpstreamBp(Math.max(0, Math.min(10000, Number(e.target.value) || 0)));
                      setFetchedPreview(null);
                    }}
                    className="w-16 bg-black/50 border border-white/15 rounded px-1.5 py-0.5 text-[10.5px] font-mono text-white text-right outline-none"
                  />
                  <span className="text-[10px] text-gray-400">bp</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-gray-400">
                  {isEn ? "Downstream Region (3' flank)" : "下流領域 (3' 側拡張)"}
                </span>
                <div className="flex items-center gap-1">
                  {[0, 500, 1000].map(bp => (
                    <button
                      key={bp}
                      type="button"
                      onClick={() => {
                        setDownstreamBp(bp);
                        setFetchedPreview(null);
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                        downstreamBp === bp
                          ? 'bg-teal-500/30 border-teal-400 text-teal-100 font-bold'
                          : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                      }`}
                    >
                      {bp === 0 ? '0' : `${bp}bp`}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    step={100}
                    value={downstreamBp}
                    onChange={e => {
                      setDownstreamBp(Math.max(0, Math.min(10000, Number(e.target.value) || 0)));
                      setFetchedPreview(null);
                    }}
                    className="w-16 bg-black/50 border border-white/15 rounded px-1.5 py-0.5 text-[10.5px] font-mono text-white text-right outline-none"
                  />
                  <span className="text-[10px] text-gray-400">bp</span>
                </div>
              </div>
            </div>
          )}

          {/* Auto-add In-Frame Exon / CDS Translation Toggle */}
          {seqMode !== 'protein' && (
            <label className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-emerald-500/10 border border-emerald-400/25 text-[11px] text-emerald-100 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoTranslateExons}
                onChange={e => {
                  setAutoTranslateExons(e.target.checked);
                  setFetchedPreview(null);
                }}
                className="accent-emerald-500 rounded"
              />
              <span className="leading-snug">
                {isEn
                  ? 'Auto-attach in-frame amino acid translation annotations on coding Exon / CDS regions (preserves reading frame across introns)'
                  : 'Exon / CDS 領域に合わせて翻訳アノテーション（アミノ酸）を自動付与する（イントロン跨ぎの読み枠も自動維持）'}
              </span>
            </label>
          )}

          {/* Fetch Sequence Action + Homologs Toggle */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={fetchingSeq}
              onClick={handleFetchSequence}
              className="flex-1 min-w-[200px] py-2 px-3 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              {fetchingSeq ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>
                {fetchingSeq
                  ? isEn
                    ? 'Fetching sequence & annotations...'
                    : '配列取得＆アノテーション生成中...'
                  : isEn
                  ? 'Fetch Sequence & Auto-Annotate'
                  : '配列を取得＆自動アノテーション'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setGff3ModalOpen(true)}
              className="py-2 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              title={
                isEn
                  ? 'Generate & save a standard GFF3 annotation file for this Ensembl gene'
                  : 'この Ensembl 遺伝子の構造から GFF3 ファイルを作成して保存'
              }
            >
              <FileCode2 className="w-3.5 h-3.5 text-amber-300" />
              <span>{isEn ? 'Export .gff3' : '.gff3 作成・保存'}</span>
            </button>

            <button
              type="button"
              disabled={loadingHomologs}
              onClick={() => {
                if (homologsOpen && homologsData) {
                  setHomologsOpen(false);
                } else if (homologsData) {
                  setHomologsOpen(true);
                } else {
                  void fetchHomologsForGene(lookupData.gene.id, lookupData.gene.species);
                }
              }}
              className={`py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                homologsOpen
                  ? 'bg-indigo-600/35 border-indigo-400 text-indigo-100'
                  : 'bg-indigo-500/15 hover:bg-indigo-500/25 border-indigo-400/40 text-indigo-200'
              }`}
            >
              {loadingHomologs ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <GitBranch className="w-3.5 h-3.5" />
              )}
              <span>
                {isEn ? 'Add Homologs (Ortho/Para)' : 'ホモログを追加 (オルソログ/パラログ)'}
              </span>
              {homologsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      )}

      {/* Homologs (Orthologs / Homoeologs / Paralogs + Cross-Kingdom Pan-Compara) Drawer */}
      {lookupData && homologsOpen && (
        <div className="p-3 rounded-xl bg-indigo-950/35 border border-indigo-400/40 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-200">
              <GitBranch className="w-4 h-4 text-indigo-400" />
              <span>
                {isEn
                  ? `Homologs of ${lookupData.gene.display_name} (${lookupData.gene.id})`
                  : `${lookupData.gene.display_name} (${lookupData.gene.id}) のホモログ`}
              </span>
              {homologsData && (
                <span className="text-[10.5px] font-mono font-normal text-indigo-300/80">
                  ({homologsData.totalCount} {isEn ? 'shown' : '件'})
                </span>
              )}
            </div>
            {homologsData && homologsData.totalCount > 0 && (
              <label className="flex items-center gap-1.5 text-[10.5px] text-gray-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={prioritySpeciesOnly}
                  onChange={e => setPrioritySpeciesOnly(e.target.checked)}
                  className="accent-indigo-500"
                />
                <span>{isEn ? 'Reference model & crop species only' : '主要モデル・作物・近縁基準種のみ表示'}</span>
              </label>
            )}
          </div>

          {homologsData?.panBridge && (
            <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-400/25 text-[10.5px] text-emerald-200">
              {isEn
                ? `Cross-kingdom homologs (Human, Mouse, Yeast, etc.) were automatically bridged via ${formatSpeciesShort(homologsData.panBridge.species, true)} (${homologsData.panBridge.geneId}) using Ensembl Pan-Taxonomic Compara.`
                : `ヒト・マウス・酵母等の界横断ホモログは Ensembl Pan-Taxonomic Compara（${formatSpeciesShort(homologsData.panBridge.species, false)} ${homologsData.panBridge.geneId} 経由）で自動取得しています。`}
            </div>
          )}

          {loadingHomologs ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-indigo-200">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                {isEn
                  ? 'Querying Ensembl Compara & Pan-Taxonomic Compara (Triticeae, Plants, Animals & Yeast)...'
                  : 'Ensembl Compara および Pan-Taxonomic Compara からコムギ近縁種・植物・動物・酵母のホモログを取得中...'}
              </span>
            </div>
          ) : homologsError ? (
            <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-400" />
              <span>{homologsError}</span>
            </div>
          ) : homologsData && homologsData.homologs.length === 0 ? (
            <div className="py-4 text-center text-xs text-gray-400">
              {isEn
                ? 'No orthologs or paralogs were found for this gene in Ensembl Compara.'
                : 'Ensembl Compara にこの遺伝子のオルソログ・パラログ情報が見つかりませんでした。'}
            </div>
          ) : homologsData ? (
            <>
              {/* Taxon Group Quick Filter Chips */}
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all', labelJa: '全生物群', labelEn: 'All Taxa', count: homologsData.counts.all },
                    ...(Number(homologsData.counts.triticeae || 0) > 0
                      ? [{ id: 'triticeae' as const, labelJa: 'コムギ・近縁種 (Svevo/Ae. tauschii等)', labelEn: 'Wheat & Triticeae', count: homologsData.counts.triticeae || 0 }]
                      : []),
                    ...(Number(homologsData.counts.plant || 0) > 0
                      ? [{ id: 'plant' as const, labelJa: 'イネ・トウモロコシ・シロイヌナズナ等', labelEn: 'Rice / Maize / Arabidopsis', count: homologsData.counts.plant || 0 }]
                      : []),
                    ...(Number(homologsData.counts.animal_yeast || 0) > 0
                      ? [{ id: 'animal_yeast' as const, labelJa: 'ヒト・マウス・酵母等', labelEn: 'Human / Mouse / Yeast', count: homologsData.counts.animal_yeast || 0 }]
                      : []),
                  ] as const
                ).map(g => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setHomologTaxonFilter(g.id)}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors ${
                      homologTaxonFilter === g.id
                        ? 'bg-emerald-600/40 border-emerald-400 text-emerald-100'
                        : 'bg-black/30 border-white/10 text-gray-300 hover:border-white/25'
                    }`}
                  >
                    {isEn ? g.labelEn : g.labelJa} <span className="font-mono opacity-80">({g.count})</span>
                  </button>
                ))}
              </div>

              {/* Relation filter pills + Search */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'all', labelJa: 'すべて', labelEn: 'All', count: homologsData.counts.all },
                      { id: 'ortholog', labelJa: 'オルソログ', labelEn: 'Orthologs', count: homologsData.counts.ortholog },
                      ...(homologsData.counts.homoeolog > 0
                        ? [{ id: 'homoeolog' as const, labelJa: '同祖 (A/B/D)', labelEn: 'Homoeologs', count: homologsData.counts.homoeolog }]
                        : []),
                      { id: 'paralog', labelJa: 'パラログ', labelEn: 'Paralogs', count: homologsData.counts.paralog },
                    ] as const
                  ).map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHomologRelationFilter(tab.id)}
                      className={`px-2 py-1 rounded-md text-[10.5px] font-semibold border transition-colors ${
                        homologRelationFilter === tab.id
                          ? 'bg-indigo-600/40 border-indigo-400 text-white'
                          : 'bg-black/30 border-white/10 text-gray-300 hover:border-white/25'
                      }`}
                    >
                      {isEn ? tab.labelEn : tab.labelJa}{' '}
                      <span className="font-mono opacity-80">({tab.count})</span>
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 min-w-[160px] max-w-[240px]">
                  <Search className="w-3 h-3 text-gray-500 absolute left-2 top-2" />
                  <input
                    type="text"
                    value={homologSearchFilter}
                    onChange={e => setHomologSearchFilter(e.target.value)}
                    placeholder={isEn ? 'Filter species, ID, symbol...' : '生物種・ID・遺伝子名で絞込...'}
                    className="w-full bg-black/45 border border-white/15 rounded-lg pl-6 pr-2 py-1 text-[11px] text-white outline-none focus:border-indigo-400"
                  />
                </div>
              </div>

              {/* Homolog List */}
              <div className="max-h-64 overflow-y-auto custom-scrollbar space-y-1 pr-1">
                {filteredHomologs.length === 0 ? (
                  <div className="py-4 text-center text-[11px] text-gray-400 space-y-1">
                    <div>
                      {isEn
                        ? 'No homologs match the current filter.'
                        : '現在のフィルタ条件に一致するホモログがありません。'}
                    </div>
                    {prioritySpeciesOnly && (
                      <button
                        type="button"
                        onClick={() => setPrioritySpeciesOnly(false)}
                        className="text-indigo-300 hover:underline text-[11px]"
                      >
                        {isEn ? 'Show all species (including cultivars)' : 'すべての生物種・品種を表示する'}
                      </button>
                    )}
                  </div>
                ) : (
                  filteredHomologs.map(h => {
                    const checked = selectedHomologIds.has(h.targetId);
                    const alreadyAdded = importedHomologIds.has(h.targetId);
                    const badge = relationBadge(h.relation, h.homologyType);
                    return (
                      <div
                        key={h.targetId}
                        className={`p-2 rounded-lg border transition-colors flex items-start gap-2 ${
                          checked
                            ? 'bg-indigo-500/20 border-indigo-400/60'
                            : 'bg-black/30 border-white/10 hover:border-white/25'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleSelectHomolog(h.targetId)}
                          className="mt-0.5 text-indigo-300 hover:text-white flex-shrink-0"
                          title={isEn ? 'Select for batch import' : '一括追加の対象に選択'}
                        >
                          {checked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-gray-500" />}
                        </button>

                        <div
                          onClick={() => toggleSelectHomolog(h.targetId)}
                          className="min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-white">{h.targetSymbol}</span>
                            {h.targetSymbol !== h.targetId && (
                              <span className="text-[10px] font-mono text-emerald-300">{h.targetId}</span>
                            )}
                            <span className="px-1.5 py-0.5 rounded text-[9.5px] bg-white/10 text-gray-200">
                              {formatSpeciesShort(h.targetSpecies, isEn)}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[9.5px] border ${badge.cls}`}>
                              {badge.label}
                            </span>
                            {h.crossKingdom && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] bg-emerald-500/15 border border-emerald-400/35 text-emerald-200">
                                {isEn ? 'Cross-kingdom' : '界横断'}
                              </span>
                            )}
                            <span className="text-[10px] font-mono text-teal-300 font-semibold">
                              {h.percId}% id
                            </span>
                            {alreadyAdded && (
                              <span className="px-1.5 py-0.5 rounded text-[9.5px] bg-emerald-500/25 border border-emerald-400/40 text-emerald-200">
                                {isEn ? 'Added' : '追加済'}
                              </span>
                            )}
                          </div>
                          {h.targetDescription && (
                            <div className="text-[10.5px] text-gray-400 truncate mt-0.5">
                              {h.targetDescription}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={lookingUp || batchImporting}
                          onClick={() => {
                            setQuery(h.targetId);
                            setSpecies(h.targetSpecies || 'auto');
                            void loadGeneDetails(h.targetId, h.targetSpecies);
                          }}
                          className="px-2 py-1 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-[10px] text-gray-300 hover:text-white flex-shrink-0 whitespace-nowrap"
                          title={isEn ? 'Inspect transcripts & promoter of this homolog' : 'このホモログの転写産物・プロモーターを詳細表示'}
                        >
                          {isEn ? 'Inspect' : '詳細'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Batch Import Controls */}
              <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    disabled={filteredHomologs.length === 0 || batchImporting}
                    onClick={handleSelectAllVisibleHomologs}
                    className="px-2 py-1 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-gray-300 text-[10.5px]"
                  >
                    {filteredHomologs.length > 0 && filteredHomologs.every(h => selectedHomologIds.has(h.targetId))
                      ? isEn
                        ? 'Deselect visible'
                        : '表示中を解除'
                      : isEn
                      ? `Select visible (${Math.min(filteredHomologs.length, 20)})`
                      : `表示中を選択 (最大20件)`}
                  </button>

                  <div className="flex items-center gap-1">
                    <span className="text-gray-400 text-[10.5px]">{isEn ? 'Type:' : '取得種別:'}</span>
                    <select
                      value={homologImportMode}
                      onChange={e => setHomologImportMode(e.target.value as EnsemblSeqMode)}
                      disabled={batchImporting}
                      className="bg-black/45 border border-white/15 rounded px-1.5 py-1 text-[10.5px] text-white outline-none"
                    >
                      <option value="genomic" className="bg-[#161b22]">Genomic DNA</option>
                      <option value="cdna" className="bg-[#161b22]">cDNA / mRNA</option>
                      <option value="cds" className="bg-[#161b22]">CDS</option>
                      <option value="protein" className="bg-[#161b22]">Protein (aa)</option>
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={selectedHomologIds.size === 0 || batchImporting}
                  onClick={handleBatchImportHomologs}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  {batchImporting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>
                        {batchProgress
                          ? `${batchProgress.current}/${batchProgress.total}: ${batchProgress.label}`
                          : isEn
                          ? 'Importing...'
                          : '追加中...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <PlusCircle className="w-3.5 h-3.5" />
                      <span>
                        {isEn
                          ? `Add ${selectedHomologIds.size} Selected Homolog${selectedHomologIds.size === 1 ? '' : 's'}`
                          : `選択した ${selectedHomologIds.size} 件のホモログを追加`}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* Step 2 Preview + Final Import Button */}
      {fetchedPreview && (
        <div className="p-3 rounded-xl bg-teal-950/50 border border-teal-400/40 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-teal-200 font-bold text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                <span className="truncate">{fetchedPreview.payload.name}</span>
              </div>
              <div className="text-[11px] font-mono text-gray-300 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                <span>
                  {fetchedPreview.payload.sequence.length.toLocaleString()}{' '}
                  {fetchedPreview.payload.seq_type === 'protein' ? 'aa' : 'bp'}
                </span>
                <span>
                  {fetchedPreview.payload.annotations.length}{' '}
                  {isEn ? 'auto-annotations' : '件の自動アノテーション'}
                </span>
              </div>
              {fetchedPreview.payload.annotations.length > 0 && (
                <div className="text-[10px] font-mono text-teal-300/85 mt-1">
                  {summarizeAnnotations(fetchedPreview.payload.annotations)}
                </div>
              )}
            </div>
            <Dna className="w-5 h-5 text-teal-400 flex-shrink-0" />
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleImportNow}
            className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>
              {isEn ? 'Import to LabFlow Library & Open' : 'LabFlow ライブラリに保存して開く'}
            </span>
          </button>
        </div>
      )}

      {/* Subtle Attribution */}
      <div className="text-[10px] text-gray-500 flex items-center justify-between pt-1">
        <span>
          {isEn
            ? 'Powered by Ensembl REST API (Plants/Triticeae & Vertebrates), Ensembl Pan-Taxonomic Compara, EBI Search, and NCBI GenBank.'
            : 'Ensembl REST API（パンコムギ・Svevo・Ae. tauschii・主要植物・動物・酵母）、Pan-Taxonomic Compara、EBI Search、NCBI GenBank に対応しています。'}
        </span>
      </div>

      {/* Direct Ensembl GFF3 Export Modal */}
      <Gff3ExportModal
        open={gff3ModalOpen}
        onClose={() => setGff3ModalOpen(false)}
        directEnsembl={
          lookupData
            ? {
                server: lookupData.server,
                geneId: lookupData.gene.id,
                geneSymbol: lookupData.gene.display_name,
                transcriptId: selectedTxId || lookupData.selectedTranscriptId,
                seqRegion: lookupData.gene.seq_region_name,
                species: lookupData.gene.species,
                assembly: lookupData.gene.assembly_name,
                transcriptCount: lookupData.transcripts.length,
              }
            : null
        }
        onNotify={onNotify}
      />
    </div>
  );
};
