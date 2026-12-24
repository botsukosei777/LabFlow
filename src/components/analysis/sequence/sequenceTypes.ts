export type SequenceType = 'dna' | 'protein';
export type SequenceTopology = 'linear' | 'circular';

export type AnnotationType =
  | 'promoter'
  | 'cds'
  | 'translation'
  | 'terminator'
  | 'ori'
  | 'resistance'
  | 'tag'
  | 'primer'
  | 'utr'
  | 'misc'
  | 'domain'
  | 'signal'
  | 'ptm'
  | 'binding';

export interface SeqAnnotation {
  id: string;
  name: string;
  type: AnnotationType;
  start: number; // 1-based inclusive
  end: number;   // 1-based inclusive (may be < start if circular wrap-around)
  strand: 1 | -1;
  color: string;
  notes?: string;
  /** For `type === 'translation'`: which reading frames (1, 2, 3) to render in the sequence grid */
  translationFrames?: Array<1 | 2 | 3>;
  /** For `type === 'translation'`: 0-based cumulative amino acid offset from preceding exons */
  translationAaOffset?: number;
}

export interface SeqPrimer {
  id: string;
  name: string;
  sequence: string; // full 5' -> 3' sequence (overhang + binding)
  overhang?: string; // optional 5' overhang sequence
  bindingSequence?: string; // annealed 3' region
  strand: 1 | -1;
  start?: number; // 1-based binding start on template
  end?: number;   // 1-based binding end on template
  tm?: number;       // binding region Tm
  fullTm?: number;   // full sequence Tm
  gc?: number;
  notes?: string;
  dbSynced?: boolean;
  dbItemId?: number;
  source?: 'local' | 'inventory_db';
}

export interface BioSequenceFolder {
  id: number;
  user_id?: number;
  name: string;
  color: string;
  description?: string;
  created_at?: string;
  updated_at?: string;
}

export interface BioSequence {
  id: number;
  user_id?: number;
  name: string;
  description: string;
  seq_type: SequenceType;
  topology: SequenceTopology;
  sequence: string;
  folder: string;
  tags: string[];
  annotations: SeqAnnotation[];
  primers: SeqPrimer[];
  metadata: Record<string, any>;
  created_at?: string;
  updated_at?: string;
}

export interface RestrictionEnzyme {
  name: string;
  site: string;        // 5'->3' recognition sequence (IUPAC supported)
  topCut: number;      // offset from site start on top strand (can be > site.length for Type IIS)
  bottomCut: number;   // offset from site start on bottom strand
  isTypeIIS?: boolean;
  isCustom?: boolean;
}

export interface RestrictionSiteHit {
  enzyme: RestrictionEnzyme;
  position: number;     // 1-based recognition start
  cutTop: number;       // 1-based cut coordinate on top strand
  cutBottom: number;    // 1-based cut coordinate on bottom strand
  strand: 1 | -1;
  overhangType: "5' overhang" | "3' overhang" | 'blunt';
  cutCount: number;     // total cuts of this enzyme in sequence
}

export interface OrfHit {
  id: string;
  frame: 1 | 2 | 3 | -1 | -2 | -3;
  start: number; // 1-based
  end: number;   // 1-based
  lengthBp: number;
  lengthAa: number;
  protein: string;
  strand: 1 | -1;
}

export interface PrimerBindingHit {
  primer: SeqPrimer;
  start: number; // 1-based
  end: number;   // 1-based
  strand: 1 | -1;
  matchedLength: number;
  mismatches: number;
  bindingTm: number;
}

export interface PrimerQualityReport {
  length: number;
  bindingLength: number;
  gcPercent: number;
  bindingTm: number;
  fullTm: number;
  hasGcClamp: boolean;
  gcClampCount: number;
  hairpinMaxStem: number;
  homodimerMaxMatch: number;
  warnings: string[];
}

export interface DigestFragment {
  index: number;
  start: number;
  end: number;
  length: number;
  leftEnzyme: string;
  rightEnzyme: string;
  sequence: string;
}

export interface ProteinProperties {
  length: number;
  molecularWeightDa: number;
  molecularWeightKda: number;
  isoelectricPoint: number;
  extinctionReduced: number;
  extinctionOxidized: number;
  abs01Reduced: number;
  abs01Oxidized: number;
  gravy: number;
  netChargeAt74: number;
  composition: Record<string, number>;
  hydropathyProfile: Array<{ pos: number; aa: string; score: number }>;
}

export type CodonOrganismId = 'arabidopsis' | 'wheat' | 'ecoli' | 'yeast' | 'human';

export interface AlignmentDiff {
  type: 'mismatch' | 'insertion' | 'deletion';
  refPos: number; // 1-based
  queryPos: number;
  refBase: string;
  queryBase: string;
}

export interface AlignmentResult {
  alignedRef: string;
  alignedQuery: string;
  midline: string;
  identityPercent: number;
  matches: number;
  mismatches: number;
  gaps: number;
  length: number;
  refStart: number; // 1-based
  refEnd: number;   // 1-based
  usedReverseComplement: boolean;
  diffs: AlignmentDiff[];
}

export interface Ab1TraceData {
  fileName: string;
  sequence: string;
  qualities: number[];
  peakLocations: number[];
  channels: {
    A: number[];
    C: number[];
    G: number[];
    T: number[];
  };
  averageQuality: number;
}

export interface SelectionRange {
  start: number; // 1-based inclusive
  end: number;   // 1-based inclusive
}

export const ANNOTATION_TYPE_META: Record<
  AnnotationType,
  { label: string; color: string; forSeq: 'dna' | 'protein' | 'both' }
> = {
  promoter: { label: 'Promoter', color: '#F59E0B', forSeq: 'dna' },
  cds: { label: 'CDS / Gene', color: '#0EA5E9', forSeq: 'dna' },
  translation: { label: '3枠翻訳 (Translation)', color: '#22C55E', forSeq: 'dna' },
  terminator: { label: 'Terminator', color: '#EF4444', forSeq: 'dna' },
  ori: { label: 'Origin (ori)', color: '#8B5CF6', forSeq: 'dna' },
  resistance: { label: 'Resistance', color: '#10B981', forSeq: 'dna' },
  tag: { label: 'Tag / Linker', color: '#EC4899', forSeq: 'both' },
  primer: { label: 'Primer', color: '#06B6D4', forSeq: 'dna' },
  utr: { label: 'UTR / Regulatory', color: '#6366F1', forSeq: 'dna' },
  domain: { label: 'Domain', color: '#14B8A6', forSeq: 'protein' },
  signal: { label: 'Signal Peptide', color: '#F97316', forSeq: 'protein' },
  ptm: { label: 'PTM Site', color: '#D946EF', forSeq: 'protein' },
  binding: { label: 'Binding Site', color: '#3B82F6', forSeq: 'protein' },
  misc: { label: 'Misc Feature', color: '#64748B', forSeq: 'both' },
};

export const SAMPLE_SEQUENCES: Array<Omit<BioSequence, 'id'>> = [
  {
    name: 'pLF-35S-EGFP-NOS (Plant Expression Plasmid)',
    description: 'CaMV 35Sプロモーター駆動 EGFP 発現用サンプル環状プラスミド（BsaI / BbsI / EcoRI / BamHI サイト付き）',
    seq_type: 'dna',
    topology: 'circular',
    folder: 'Plasmids',
    tags: ['Plant', 'EGFP', 'GoldenGate'],
    sequence:
      'GCGCCCAATACGCAAACCGCCTCTCCCCGCGCGTTGGCCGATTCATTAATGCAGCTGGCACGACAGGTTTCCCGACTGGAAAGCGGGCAGTGAGCGCAACGCAATTAATGTGAGTTAGCTCACTCATTAGGCACCCCAGGCTTTACACTTTATGCTTCCGGCTCGTATGTTGTGTGGAATTGTGAGCGGATAACAATTTCACACAGGAAACAGCTATGACCATGATTACGCCAAGCTTGCATGCCTGCAGGTCGACTCTAGAGGATCCCCGGTCTCAAATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAACGGCCACAAGTTCAGCGTGTCCGGCGAGGGCGAGGGCGATGCCACCTACGGCAAGCTGACCCTGAAGTTCATCTGCACCACCGGCAAGCTGCCCGTGCCCTGGCCCACCCTCGTGACCACCCTGACCTACGGCGTGCAGTGCTTCAGCCGCTACCCCGACCACATGAAGCAGCACGACTTCTTCAKS'.replace('KS', 'CA') +
      'AGTCCGCCATGCCCGAAGGCTACGTCCAGGAGCGCACCATCTTCTTCAAGGACGACGGCAACTACAAGACCCGCGCCGAGGTGAAGTTCGAGGGCGACACCCTGGTGAACCGCATCGAGCTGAAGGGCATCGACTTCAAGGAGGACGGCAACATCCTGGGGCACAAGCTGGAGTACAACTACAACAGCCACAACGTCTATATCATGGCCGACAAGCAGAAGAACGGCATCAAGGTGAACTTCAAGATCCGCCACAACATCGAGGACGGCAGCGTGCAGCTCGCCGACCACTACCAGCAGAACACCCCCATCGGCGACGGCCCCGTGCTGCTGCCCGACAACCACTACCTGAGCACCCAGTCCGCCCTGAGCAAAGACCCCAACGAGAAGCGCGATCACATGGTCCTGCTGGAGTTCGTGACCGCCGCCGGGATCACTCTCGGCATGGACGAGCTGTACAAGCATCACCATCACCATCACTAAGGTCTCGGATCCGAATTCGATCGTTCAAACATTTGGCAATAAAGTTTCTTAAGATTGAATCCTGTTGCCGGTCTTGCGATGATTATCATATAATTTCTGTTGAATTACGTTAAGCATGTAATAATTAACATGTAATGCATGACGTTATTTATGAGATGGGTTTTTATGATTAGAGTCCCGCAATTATACATTTAATACGCGATAGAAAACAAAATATAGCGCGCAAACTAGGATAAATTATCGCGCGCGGTGTCATCTATGTTACTAGATCGGAAGACGCTAGCTTGGCGTAATCATGGTCATAGCTGTTTCCTGTGTGAAATTGTTATCCGCTCACAATTCCACACAACATACGAGCCGGAAGCATAAAGTGTAAAGCCTGGGGTGCCTAATGAGTGAGCTAACTCACATTAATTGCGTTGCGCTCACTGCCCGCTTTCCAGTCGGGAAACCTGTCGTGCCAGCTGCATTAATGAATCGGCCAACGCGCGGGGAGAGGCGGTTTGCGTATTGGGCGCTCTTCCGCTTCCTCGCTCACTGACTCGCTGCGCTCGGTCGTTCGGCTGCGGCGAGCGGTATCAGCTCACTCAAAGGCGGTAATACGGTTATCCACAGAATCAGGGGATAACGCAGGAAAGAACATGTGAGCAAAAGGCCAGCAAAAGGCCAGGAACCGTAAAAAGGCCGCGTTGCTGGCGTTTTTCCATAGGCTCCGCCCCCCTGACGAGCATCACAAAAATCGACGCTCAAGTCAGAGGTGGCGAAACCCGACAGGACTATAAAGATACCAGGCGTTTCCCCCTGGAAGCTCCCTCGTGCGCTCTCCTGTTCCGACCCTGCCGCTTACCGGATACCTGTCCGCCTTTCTCCCTTCGGGAAGCGTGGCGCTTTCTCATAGCTCACGCTGTAGGTATCTCAGTTCGGTGTAGGTCGTTCGCTCCAAGCTGGGCTGTGTGCACGAACCCCCCGTTCAGCCCGACCGCTGCGCCTTATCCGGTAACTATCGTCTTGAGTCCAACCCGGTAAGACACGACTTATCGCCACTGGCAGCAGCCACTGGTAACAGGATTAGCAGAGCGAGGTATGTAGGCGGTGCTACAGAGTTCTTGAAGTGGTGGCCTAACTACGGCTACACTAGAAGAACAGTATTTGGTATCTGCGCTCGCTGAAGCCAGTTACCTTCGGAAAAAGAGTTGGTAGCTCTTGATCCGGCAAACAAACCACCGCTGGTAGCGGTGGTTTTTTTGTTTGCAAGCAGCAGATTACGCGCAGAAAAAAAGGATCTCAAGAAGATCCTTTGATCTTTTCTACGGGGTCTGACGCTCAGTGGAACGAAAACTCACGTTAAGGGATTTTGGTCATGAGATTATCAAAAAGGATCTTCACCTAGATCCTTTTAAATTAAAAATGAAGTTTTAAATCAATCTAAAGTATATATGAGTAAACTTGGTCTGACAGTTACCAATGCTTAATCAGTGAGGCACCTATCTCAGCGATCTGTCTATTTCGTTCATCCATAGTTGCCTGACTCCCCGTCGTGTAGATAACTACGATACGGGAGGGCTTACCATCTGGCCCCAGTGCTGCAATGATACCGCGAGACCCACGCTCACCGGCTCCAGATTTATCAGCAATAAACCAGCCAGCCGGAAGGGCCGAGCGCAGAAGTGGTCCTGCAACTTTATCCGCCTCCATCCAGTCTATTAATTGTTGCCGGGAAGCTAGAGTAAGTAGTTCGCCAGTTAATAGTTTGCGCAACGTTGTTGCCATTGCTACAGGCATCGTGGTGTCACGCTCGTCGTTTGGTATGGCTTCATTCAGCTCCGGTTCCCAACGATCAAGGCGAGTTACATGATCCCCCATGTTGTGCAAAAAAGCGGTTAGCTCCTTCGGTCCTCCGATCGTTGTCAGAAGTAAGTTGGCCGCAGTGTTATCACTCATGGTTATGGCAGCACTGCATAATTCTCTTACTGTCATGCCATCCGTAAGATGCTTTTCTGTGACTGGTGAGTACTCAACCAAGTCATTCTGAGAATAGTGTATGCGGCGACCGAGTTGCTCTTGCCCGGCGTCAATACGGGATAATACCGCGCCACATAGCAGAACTTTAAAAGTGCTCATCATTGGAAAACGTTCTTCGGGGCGAAAACTCTCAAGGATCTTACCGCTGTTGAGATCCAGTTCGATGTAACCCACTCGTGCACCCAACTGATCTTCAGCATCTTTTACTTTCACCAGCGTTTCTGGGTGAGCAAAAACAGGAAGGCAAAATGCCGCKKAAAAGGGAATAAGGGCGACACGGAAATGTTGAATACTCATACTCTTCCTTTTTCAATATTATTGAAGCATTTATCAGGGTTATTGTCTCATGAGCGGATACATATTTGAATGTATTTAGAAAAATAAACAAATAGGGGTTCCGCGCACATTTCCCCGAAAAGTGCCACCTGACGTCTAAGAAACCATTATTATCATGACATTAACCTATAAAAATAGGCGTATCACGAGGCCCTTTCGTCTCGCGCGTTTCGGTGATGACGGTGAAAACCTCTGACACATGCAGCTCCCGGAGACGGTCACAGCTTGTCTGTAAGCGGATGCCGGGAGCAGACAAGCCCGTCAGGGCGCGTCAGCGGGTGTTGGCGGGTGTCGGGGCTGGCTTAACTATGCGGCATCAGAGCAGATTGTACTGAGAGTGCACCATATGCGGTGTGAAATACCGCACAGATGCGTAAGGAGAAAATACCGCATCAGGCGCCATTCGCCATTCAGGCTGCGCAACTGTTGGGAAGGGCGATCGGTGCGGGCCTCTTCGCTATTACGCCAGCTGGCGAAAGGGGGATGTGCTGCAAGGCGATTAAGTTGGGTAACGCCAGGGTTTTCCCAGTCACGACGTTGTAAAACGACGGCCAGT'.replace('KK', 'AA'),
    annotations: [
      { id: 'ann-1', name: 'lac promoter', type: 'promoter', start: 118, end: 195, strand: 1, color: '#F59E0B', notes: 'Bacterial lac promoter' },
      { id: 'ann-2', name: 'EGFP', type: 'cds', start: 277, end: 993, strand: 1, color: '#10B981', notes: 'Enhanced Green Fluorescent Protein' },
      { id: 'ann-3', name: 'His6-tag', type: 'tag', start: 994, end: 1011, strand: 1, color: '#EC4899', notes: 'C-terminal 6xHis affinity tag' },
      { id: 'ann-4', name: 'NOS terminator', type: 'terminator', start: 1030, end: 1282, strand: 1, color: '#EF4444', notes: 'Agrobacterium nopaline synthase terminator' },
      { id: 'ann-5', name: 'pUC / ColE1 ori', type: 'ori', start: 1630, end: 2218, strand: 1, color: '#8B5CF6', notes: 'High-copy replication origin' },
      { id: 'ann-6', name: 'AmpR (bla)', type: 'resistance', start: 2388, end: 3248, strand: -1, color: '#0EA5E9', notes: 'Ampicillin resistance gene' },
    ],
    primers: [
      { id: 'pr-1', name: 'EGFP_Fwd', sequence: 'ATGGTGAGCAAGGGCGAGGAG', bindingSequence: 'ATGGTGAGCAAGGGCGAGGAG', strand: 1, start: 277, end: 297, tm: 63.4, fullTm: 63.4, gc: 61.9 },
      { id: 'pr-2', name: 'EGFP_His_Rev', sequence: 'TTAGTGATGGTGATGGTGATGCTTG', bindingSequence: 'TTAGTGATGGTGATGGTGATGCTTG', strand: -1, start: 990, end: 1014, tm: 59.8, fullTm: 59.8, gc: 44.0 },
    ],
    metadata: { organism: 'Plant / E. coli shuttle' },
  },
  {
    name: 'EGFP (Enhanced Green Fluorescent Protein)',
    description: 'オワンクラゲ由来 EGFP タンパク質配列（239 aa）— 分子量・pI・ハイドロパシー・コドン最適化テスト用',
    seq_type: 'protein',
    topology: 'linear',
    folder: 'Proteins',
    tags: ['Reporter', 'Fluorescent'],
    sequence:
      'MVSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTLTYGVQCFSRYPDHMKQHDFFKSAMPEGYVQERTIFFKDDGNYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNYNSHNVYIMADKQKNGIKVNFKIRHNIEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSALSKDPNEKRDHMVLLEFVTAAGITLGMDELYK',
    annotations: [
      { id: 'pann-1', name: 'Chromophore (T66-Y67-G68)', type: 'binding', start: 66, end: 68, strand: 1, color: '#10B981', notes: 'Fluorescent chromophore triad' },
      { id: 'pann-2', name: 'Beta-barrel core', type: 'domain', start: 10, end: 228, strand: 1, color: '#14B8A6', notes: '11-stranded beta-barrel fold' },
    ],
    primers: [],
    metadata: { source: 'Aequorea victoria (engineered)' },
  },
];
