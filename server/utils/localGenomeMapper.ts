import fs from 'fs';
import type { MappingQueryExon, MappingQueryGene } from '../routes/sequences.js';

export interface LocalFaiEntry {
  name: string;
  length: number;
  offset: number;
  lineBases: number;
  lineWidth: number;
}

export interface MappedExonCoord {
  rank: number;
  exonId: string;
  genomicStart: number; // 1-based inclusive, always <= genomicEnd
  genomicEnd: number;   // 1-based inclusive
  identity: number;     // 0..100
  queryLen: number;
  alignedLen: number;
  cdsStart?: number;    // 1-based genomic inclusive
  cdsEnd?: number;      // 1-based genomic inclusive
  utr5Start?: number;
  utr5End?: number;
  utr3Start?: number;
  utr3End?: number;
  cdsPhase?: 0 | 1 | 2;
}

export interface MappedGeneResult {
  geneId: string;
  geneSymbol: string;
  transcriptId: string;
  proteinId?: string;
  biotype: string;
  description: string;
  source: string;
  status: 'mapped' | 'partial' | 'unmapped';
  contig?: string;
  start?: number;
  end?: number;
  strand?: '+' | '-';
  identityPct: number;
  coveragePct: number;
  mappedExons: number;
  totalExons: number;
  exons: MappedExonCoord[];
  orfStatus?: 'intact' | 'premature_stop' | 'frameshift' | 'no_start' | 'non_coding';
  proteinLengthAa?: number;
  message?: string;
}

export interface MapGenesToLocalFastaOptions {
  fastaPath: string;
  faiEntries: LocalFaiEntry[];
  genes: MappingQueryGene[];
  targetContig?: string;     // optional: restrict scan to one contig for instant mapping
  minIdentityPct?: number;   // default 75
  maxIntronBp?: number;      // default 60000
  maxHitsPerGene?: number;   // default 1 (best locus); up to 3 for homoeologs/paralogs
  includeUtr?: boolean;      // default true
}

export interface MapGenesToLocalFastaResponse {
  results: MappedGeneResult[];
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
}

// Fast ASCII -> 2-bit DNA lookup table (A=0, C=1, G=2, T/U=3, other=255)
const BASE_TO_2BIT = new Uint8Array(256).fill(255);
BASE_TO_2BIT[65] = 0; BASE_TO_2BIT[97] = 0;  // A, a
BASE_TO_2BIT[67] = 1; BASE_TO_2BIT[99] = 1;  // C, c
BASE_TO_2BIT[71] = 2; BASE_TO_2BIT[103] = 2; // G, g
BASE_TO_2BIT[84] = 3; BASE_TO_2BIT[116] = 3; // T, t
BASE_TO_2BIT[85] = 3; BASE_TO_2BIT[117] = 3; // U, u

const COMPLEMENT_MAP: Record<string, string> = {
  A: 'T', T: 'A', U: 'A', C: 'G', G: 'C',
  R: 'Y', Y: 'R', S: 'S', W: 'W', K: 'M', M: 'K',
  B: 'V', V: 'B', D: 'H', H: 'D', N: 'N',
};

function reverseComplement(seq: string): string {
  let out = '';
  for (let i = seq.length - 1; i >= 0; i--) {
    const ch = seq[i]!.toUpperCase();
    out += COMPLEMENT_MAP[ch] || 'N';
  }
  return out;
}

const CODON_TABLE: Record<string, string> = {
  TTT: 'F', TTC: 'F', TTA: 'L', TTG: 'L', CTT: 'L', CTC: 'L', CTA: 'L', CTG: 'L',
  ATT: 'I', ATC: 'I', ATA: 'I', ATG: 'M', GTT: 'V', GTC: 'V', GTA: 'V', GTG: 'V',
  TCT: 'S', TCC: 'S', TCA: 'S', TCG: 'S', CCT: 'P', CCC: 'P', CCA: 'P', CCG: 'P',
  ACT: 'T', ACC: 'T', ACA: 'T', ACG: 'T', GCT: 'A', GCC: 'A', GCA: 'A', GCG: 'A',
  TAT: 'Y', TAC: 'Y', TAA: '*', TAG: '*', CAT: 'H', CAC: 'H', CAA: 'Q', CAG: 'Q',
  AAT: 'N', AAC: 'N', AAA: 'K', AAG: 'K', GAT: 'D', GAC: 'D', GAA: 'E', GAG: 'E',
  TGT: 'C', TGC: 'C', TGA: '*', TGG: 'W', CGT: 'R', CGC: 'R', CGA: 'R', CGG: 'R',
  AGT: 'S', AGC: 'S', AGA: 'R', AGG: 'R', GGT: 'G', GGC: 'G', GGA: 'G', GGG: 'G',
};

function translateCds(dna: string): string {
  const s = dna.toUpperCase();
  let aa = '';
  for (let i = 0; i + 3 <= s.length; i += 3) {
    aa += CODON_TABLE[s.slice(i, i + 3)] || 'X';
  }
  return aa;
}

// Fast random slice reader using .fai byte offsets (<1 ms per locus)
function readFastaSliceByFai(
  fastaPath: string,
  rec: LocalFaiEntry,
  start1: number,
  end1: number
): { start: number; end: number; sequence: string } {
  const s = Math.max(1, Math.min(rec.length, Math.floor(start1)));
  const e = Math.max(s, Math.min(rec.length, Math.floor(end1)));
  const start0 = s - 1;
  const end0 = e - 1;
  const startLine = Math.floor(start0 / rec.lineBases);
  const startCol = start0 % rec.lineBases;
  const endLine = Math.floor(end0 / rec.lineBases);
  const endCol = end0 % rec.lineBases;

  const byteStart = rec.offset + startLine * rec.lineWidth + startCol;
  const byteEnd = rec.offset + endLine * rec.lineWidth + endCol;
  const byteLen = Math.max(0, byteEnd - byteStart + 1);
  if (byteLen === 0) return { start: s, end: e, sequence: '' };

  const fd = fs.openSync(fastaPath, 'r');
  try {
    const buf = Buffer.alloc(byteLen);
    fs.readSync(fd, buf, 0, byteLen, byteStart);
    const sequence = buf.toString('ascii').toUpperCase().replace(/[^ATGCNURYSWKMBDHV]/g, '');
    return { start: s, end: s + sequence.length - 1, sequence };
  } finally {
    fs.closeSync(fd);
  }
}

// ─── Phase 1: 15-mer Bloom-Accelerated Streaming Scanner ─────────────────────

const KMER_LEN = 15;
const KMER_MASK = (1 << 30) - 1; // 30 bits -> positive 32-bit V8 SMI!
// 16 MB bitset = 134,217,728 bits (2^27) -> extremely low false positive rate (<0.01%)
const BLOOM_BITS = 1 << 27;
const BLOOM_MASK = BLOOM_BITS - 1;
const BLOOM_WORDS = BLOOM_BITS >>> 5; // 4,194,304 Uint32 entries = 16 MB

function hashKmer27(kmer30: number): number {
  return (kmer30 ^ (kmer30 >>> 15)) & BLOOM_MASK;
}

function encode15mer(seq: string, offset: number): number {
  let v = 0;
  for (let i = 0; i < KMER_LEN; i++) {
    const c = BASE_TO_2BIT[seq.charCodeAt(offset + i)]!;
    if (c === 255) return -1;
    v = ((v << 2) | c) & KMER_MASK;
  }
  return v;
}

interface CandidateCluster {
  contig: string;
  geneIdx: number;
  strand: 1 | -1;
  minPos: number;
  maxPos: number;
  seedHits: number;
  exonMask: Set<number>;
}

interface SeedPosting {
  geneIdx: number;
  strand: 1 | -1;
  exonIdx: number;
}

/**
 * Extracts a MappingQueryGene from a LabFlow `bio_sequences` DB row
 * (supports Ensembl Genomic, Ensembl cDNA, GenBank multi-exon, or plain CDS/cDNA).
 */
export function buildQueryGeneFromBioSequence(row: {
  id: number;
  name: string;
  description?: string;
  sequence: string;
  annotations?: any[];
  metadata?: Record<string, any>;
}): MappingQueryGene | null {
  const cleanSeq = String(row.sequence || '').toUpperCase().replace(/[^ATGCN]/g, '');
  if (cleanSeq.length < 24) return null;

  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const anns: any[] = Array.isArray(row.annotations) ? row.annotations : [];

  const geneId = String(meta.ensembl_gene_id || `labflow_seq_${row.id}`);
  const geneSymbol = String(meta.gene_symbol || row.name || geneId).replace(/\s+—\s+.*$/, '').trim();
  const transcriptId = String(meta.ensembl_transcript_id || `${geneId}.1`);
  const proteinId = meta.ensembl_protein_id ? String(meta.ensembl_protein_id) : `${transcriptId}.p1`;
  const biotype = String(meta.biotype || 'protein_coding');
  const description = String(row.description || '');
  const source = meta.source === 'ensembl' ? (meta.server === 'ensemblgenomes' ? 'Ensembl_Plants' : 'Ensembl') : 'LabFlow';

  // Detect explicit Exon annotations
  const exonAnns = anns
    .filter(
      a =>
        a &&
        Number.isFinite(a.start) &&
        Number.isFinite(a.end) &&
        a.end >= a.start &&
        a.type !== 'translation' &&
        (/^ens_(?:cdna_)?exon_\d+$/i.test(String(a.id || '')) ||
          (a.type === 'misc' && /^exon\s*\d+/i.test(String(a.name || '').trim())))
    )
    .sort((a, b) => a.start - b.start);

  const cdsAnns = anns
    .filter(a => a && a.type === 'cds' && Number.isFinite(a.start) && Number.isFinite(a.end) && a.end >= a.start)
    .sort((a, b) => a.start - b.start);

  const exons: MappingQueryExon[] = [];

  if (exonAnns.length > 0) {
    exonAnns.forEach((ex, idx) => {
      const s = Math.max(1, Math.min(cleanSeq.length, Number(ex.start)));
      const e = Math.max(s, Math.min(cleanSeq.length, Number(ex.end)));
      const rawSub = cleanSeq.slice(s - 1, e);
      const sub = ex.strand === -1 ? reverseComplement(rawSub) : rawSub;
      if (sub.length < 3) return;

      // Find overlapping CDS annotation(s) inside this exon
      let cdsLocalStart: number | undefined;
      let cdsLocalEnd: number | undefined;
      for (const c of cdsAnns) {
        const ovS = Math.max(s, Number(c.start));
        const ovE = Math.min(e, Number(c.end));
        if (ovS <= ovE) {
          const ls = ex.strand === -1 ? e - ovE + 1 : ovS - s + 1;
          const le = ex.strand === -1 ? e - ovS + 1 : ovE - s + 1;
          cdsLocalStart = cdsLocalStart === undefined ? ls : Math.min(cdsLocalStart, ls);
          cdsLocalEnd = cdsLocalEnd === undefined ? le : Math.max(cdsLocalEnd, le);
        }
      }

      exons.push({
        rank: idx + 1,
        exonId: `${transcriptId}.exon${idx + 1}`,
        sequence: sub,
        cdsLocalStart,
        cdsLocalEnd,
      });
    });
  } else if (cdsAnns.length > 0) {
    // Sequence has CDS segments (e.g. GenBank join CDS or single CDS) but no separate Exon annotations
    const majorStrand: 1 | -1 =
      cdsAnns.filter(c => c.strand === -1).length > cdsAnns.filter(c => c.strand !== -1).length ? -1 : 1;
    const ordered = cdsAnns
      .filter(c => (majorStrand === -1 ? c.strand === -1 : c.strand !== -1))
      .sort((a, b) => (majorStrand === 1 ? a.start - b.start : b.end - a.end));
    ordered.forEach((c, idx) => {
      const s = Math.max(1, Math.min(cleanSeq.length, Number(c.start)));
      const e = Math.max(s, Math.min(cleanSeq.length, Number(c.end)));
      const rawSub = cleanSeq.slice(s - 1, e);
      const sub = majorStrand === -1 ? reverseComplement(rawSub) : rawSub;
      if (sub.length < 3) return;
      exons.push({
        rank: idx + 1,
        exonId: `${transcriptId}.exon${idx + 1}`,
        sequence: sub,
        cdsLocalStart: 1,
        cdsLocalEnd: sub.length,
      });
    });
  } else {
    // Plain unannotated DNA/CDS/cDNA sequence -> treat as single query exon
    exons.push({
      rank: 1,
      exonId: `${transcriptId}.exon1`,
      sequence: cleanSeq,
      cdsLocalStart: cleanSeq.startsWith('ATG') && cleanSeq.length % 3 === 0 ? 1 : undefined,
      cdsLocalEnd: cleanSeq.startsWith('ATG') && cleanSeq.length % 3 === 0 ? cleanSeq.length : undefined,
    });
  }

  if (exons.length === 0) return null;

  return {
    geneId,
    geneSymbol,
    transcriptId,
    proteinId,
    biotype,
    description,
    source,
    exons,
  };
}

// ─── Phase 2: Banded Semi-Global Exon Aligner (SNPs + Indels) ────────────────

interface SemiGlobalResult {
  targetStart: number; // 0-based inclusive in target window
  targetEnd: number;   // 0-based inclusive in target window
  matches: number;
  alignedLen: number;
  identityPct: number;
  /** Maps 1-based query position q (1..query.length) -> 0-based index in target window */
  queryToTarget: Int32Array;
}

/**
 * Aligns the full `query` exon end-to-end against a local `target` genomic window
 * (semi-global: free leading/trailing gaps in target, penalized gaps inside exon).
 * Uses banded DP around the estimated start offset `estOffset` for O(L * band) speed!
 */
function alignExonSemiGlobal(
  query: string,
  target: string,
  estOffset: number,
  bandHalfWidth: number
): SemiGlobalResult | null {
  const m = query.length;
  const n = target.length;
  if (m === 0 || n === 0) return null;

  // Clip target window around estimated position with generous margin
  const pad = Math.max(bandHalfWidth + 16, 40);
  const winStart = Math.max(0, Math.floor(estOffset) - pad);
  const winEnd = Math.min(n, Math.floor(estOffset) + m + pad);
  const win = target.slice(winStart, winEnd);
  const wn = win.length;
  if (wn === 0) return null;

  // For long exons (> 1500 bp), use tighter band to keep matrix small and fast
  const band = Math.min(wn, Math.max(bandHalfWidth, m <= 600 ? 48 : 32));
  const rowWidth = wn + 1;

  // If m * wn <= 2_500_000 (~5 MB Int16), run full semi-global DP on the clipped window (exact & ultra-clean!)
  // Otherwise use banded DP around the expected diagonal.
  const MATCH = 2;
  const MISMATCH = -3;
  const GAP = -4;
  const NEG_INF = -1000000000;

  if (m * wn <= 2_200_000) {
    const dp = new Int32Array((m + 1) * rowWidth);
    const trace = new Uint8Array((m + 1) * rowWidth); // 1=diag, 2=up(del in target/ins in query), 3=left(ins in target/del in query)

    // Semi-global: row 0 = 0 (free start in target)
    for (let i = 1; i <= m; i++) {
      dp[i * rowWidth] = i * GAP;
      trace[i * rowWidth] = 2;
    }

    for (let i = 1; i <= m; i++) {
      const qCh = query.charCodeAt(i - 1);
      const curRow = i * rowWidth;
      const prevRow = (i - 1) * rowWidth;
      for (let j = 1; j <= wn; j++) {
        const sub = qCh === win.charCodeAt(j - 1) ? MATCH : MISMATCH;
        const diag = dp[prevRow + j - 1]! + sub;
        const up = dp[prevRow + j]! + GAP;
        const left = dp[curRow + j - 1]! + GAP;

        let best = diag;
        let dir = 1;
        if (up > best) {
          best = up;
          dir = 2;
        }
        if (left > best) {
          best = left;
          dir = 3;
        }
        dp[curRow + j] = best;
        trace[curRow + j] = dir;
      }
    }

    // Semi-global end: pick max score in last row `m`
    let bestJ = 1;
    let bestScore = NEG_INF;
    const lastRow = m * rowWidth;
    for (let j = 1; j <= wn; j++) {
      if (dp[lastRow + j]! > bestScore) {
        bestScore = dp[lastRow + j]!;
        bestJ = j;
      }
    }

    // Traceback
    let i = m;
    let j = bestJ;
    const queryToTarget = new Int32Array(m + 1).fill(-1);
    let matches = 0;
    let alignedCols = 0;
    let tMin = wn;
    let tMax = -1;

    while (i > 0) {
      const dir = trace[i * rowWidth + j]!;
      if (dir === 1 && j > 0) {
        const tIdx = winStart + (j - 1);
        queryToTarget[i] = tIdx;
        if (j - 1 < tMin) tMin = j - 1;
        if (j - 1 > tMax) tMax = j - 1;
        if (query.charCodeAt(i - 1) === win.charCodeAt(j - 1)) matches++;
        alignedCols++;
        i--;
        j--;
      } else if (dir === 2 || j === 0) {
        queryToTarget[i] = winStart + Math.max(0, j - 1);
        alignedCols++;
        i--;
      } else {
        alignedCols++;
        j--;
      }
    }

    if (tMax < tMin) return null;
    const identityPct = alignedCols > 0 ? (matches / alignedCols) * 100 : 0;
    return {
      targetStart: winStart + tMin,
      targetEnd: winStart + tMax,
      matches,
      alignedLen: alignedCols,
      identityPct,
      queryToTarget,
    };
  }

  // Banded semi-global fallback for very large exons (> ~2 kb)
  const expectedStart = Math.max(0, Math.floor(estOffset) - winStart);
  const bandWidth = band * 2 + 1;
  const dp = new Int32Array((m + 1) * bandWidth).fill(NEG_INF);
  const trace = new Uint8Array((m + 1) * bandWidth);

  const jMinFor = (i: number) => Math.max(0, expectedStart + i - band);
  const jMaxFor = (i: number) => Math.min(wn, expectedStart + i + band);
  const colIdx = (i: number, j: number) => j - (expectedStart + i - band);

  for (let j = jMinFor(0); j <= jMaxFor(0); j++) {
    dp[colIdx(0, j)] = 0;
  }

  for (let i = 1; i <= m; i++) {
    const qCh = query.charCodeAt(i - 1);
    const jLo = jMinFor(i);
    const jHi = jMaxFor(i);
    const prevLo = jMinFor(i - 1);
    const prevHi = jMaxFor(i - 1);
    const rowOff = i * bandWidth;
    const prevOff = (i - 1) * bandWidth;

    for (let j = jLo; j <= jHi; j++) {
      const c = colIdx(i, j);
      let best = NEG_INF;
      let dir = 1;

      if (j > 0 && j - 1 >= prevLo && j - 1 <= prevHi) {
        const sub = qCh === win.charCodeAt(j - 1) ? MATCH : MISMATCH;
        const d = dp[prevOff + colIdx(i - 1, j - 1)]! + sub;
        if (d > best) {
          best = d;
          dir = 1;
        }
      }
      if (j >= prevLo && j <= prevHi) {
        const u = dp[prevOff + colIdx(i - 1, j)]! + GAP;
        if (u > best) {
          best = u;
          dir = 2;
        }
      }
      if (j - 1 >= jLo) {
        const l = dp[rowOff + colIdx(i, j - 1)]! + GAP;
        if (l > best) {
          best = l;
          dir = 3;
        }
      }

      dp[rowOff + c] = best;
      trace[rowOff + c] = dir;
    }
  }

  let bestJ = -1;
  let bestScore = NEG_INF;
  const lastLo = jMinFor(m);
  const lastHi = jMaxFor(m);
  for (let j = lastLo; j <= lastHi; j++) {
    const sc = dp[m * bandWidth + colIdx(m, j)]!;
    if (sc > bestScore) {
      bestScore = sc;
      bestJ = j;
    }
  }
  if (bestJ < 0 || bestScore <= NEG_INF / 2) return null;

  let i = m;
  let j = bestJ;
  const queryToTarget = new Int32Array(m + 1).fill(-1);
  let matches = 0;
  let alignedCols = 0;
  let tMin = wn;
  let tMax = -1;

  while (i > 0) {
    const c = colIdx(i, j);
    const dir = c >= 0 && c < bandWidth ? trace[i * bandWidth + c]! : 1;
    if (dir === 1 && j > 0) {
      const tIdx = winStart + (j - 1);
      queryToTarget[i] = tIdx;
      if (j - 1 < tMin) tMin = j - 1;
      if (j - 1 > tMax) tMax = j - 1;
      if (query.charCodeAt(i - 1) === win.charCodeAt(j - 1)) matches++;
      alignedCols++;
      i--;
      j--;
    } else if (dir === 2 || j === 0) {
      queryToTarget[i] = winStart + Math.max(0, j - 1);
      alignedCols++;
      i--;
    } else {
      alignedCols++;
      j--;
    }
  }

  if (tMax < tMin) return null;
  const identityPct = alignedCols > 0 ? (matches / alignedCols) * 100 : 0;
  return {
    targetStart: winStart + tMin,
    targetEnd: winStart + tMax,
    matches,
    alignedLen: alignedCols,
    identityPct,
    queryToTarget,
  };
}

/**
 * Finds the top candidate seed anchor offsets of `exonSeq` inside `sliceSeq[searchStart..searchEnd]`.
 */
function findLocalExonAnchors(
  exonSeq: string,
  sliceSeq: string,
  searchStart: number,
  searchEnd: number,
  maxAnchors = 3
): number[] {
  const m = exonSeq.length;
  const sLo = Math.max(0, searchStart);
  const sHi = Math.min(sliceSeq.length, searchEnd);
  if (sHi - sLo < Math.min(m, 10)) return [];

  const k = m >= 32 ? 11 : m >= 16 ? 8 : 6;
  const stride = m >= 120 ? 6 : m >= 40 ? 3 : 1;

  // Build seed map for this single exon (tiny, < 200 entries)
  const qSeeds = new Map<string, number[]>();
  for (let i = 0; i + k <= m; i += stride) {
    const mer = exonSeq.slice(i, i + k);
    if (mer.includes('N')) continue;
    let arr = qSeeds.get(mer);
    if (!arr) {
      arr = [];
      qSeeds.set(mer, arr);
    }
    if (arr.length < 4) arr.push(i);
  }
  if (qSeeds.size === 0) return [];

  // Vote on diagonal bins (16 bp bin width to tolerate small indels)
  const diagVotes = new Map<number, { count: number; sumDiag: number }>();
  for (let pos = sLo; pos + k <= sHi; pos++) {
    const mer = sliceSeq.slice(pos, pos + k);
    const offsets = qSeeds.get(mer);
    if (!offsets) continue;
    for (const qOff of offsets) {
      const diag = pos - qOff;
      const bin = diag >> 4;
      let entry = diagVotes.get(bin);
      if (!entry) {
        entry = { count: 0, sumDiag: 0 };
        diagVotes.set(bin, entry);
      }
      entry.count++;
      entry.sumDiag += diag;
    }
  }

  const scoredBins: Array<{ diag: number; votes: number }> = [];
  for (const [bin, entry] of diagVotes.entries()) {
    const left = diagVotes.get(bin - 1);
    const right = diagVotes.get(bin + 1);
    const total = entry.count + (left ? left.count : 0) + (right ? right.count : 0);
    const weightedSum =
      entry.sumDiag + (left ? left.sumDiag : 0) + (right ? right.sumDiag : 0);
    scoredBins.push({ diag: Math.round(weightedSum / total), votes: total });
  }
  scoredBins.sort((a, b) => b.votes - a.votes);

  const picked: number[] = [];
  for (const sb of scoredBins) {
    if (picked.length >= maxAnchors) break;
    if (picked.every(d => Math.abs(d - sb.diag) > Math.max(32, m >> 1))) {
      picked.push(sb.diag);
    }
  }
  return picked;
}

function spliceDinucleotideBonus(donor: string, acceptor: string): number {
  if (donor === 'GT' && acceptor === 'AG') return 6;
  if (donor === 'GC' && acceptor === 'AG') return 3;
  if (donor === 'AT' && acceptor === 'AC') return 2;
  return 0;
}

function escapeGff3Attr(raw: string): string {
  return String(raw || '')
    .replace(/%/g, '%25')
    .replace(/;/g, '%3B')
    .replace(/=/g, '%3D')
    .replace(/&/g, '%26')
    .replace(/,/g, '%2C')
    .replace(/\t/g, '%09')
    .replace(/\r/g, '')
    .replace(/\n/g, '%0A');
}

function sanitizeSeqId(raw: string): string {
  return String(raw || 'chr1')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9.:^*$@!+_?-|]/g, '_') || 'chr1';
}

/**
 * Main entry point: streams a local FASTA (even 600+ Mb wheat chromosomes) with low RAM,
 * maps all query genes' exons with SNP/indel tolerance & GT-AG splice refinement,
 * computes CDS phases & ORF integrity, and builds a standard GFF3 v3 string.
 */
export async function mapGenesToLocalFasta(
  opts: MapGenesToLocalFastaOptions
): Promise<MapGenesToLocalFastaResponse> {
  const t0 = Date.now();
  const minIdentityPct = opts.minIdentityPct ?? 75;
  const maxIntronBp = opts.maxIntronBp ?? 60_000;
  const maxHitsPerGene = Math.max(1, Math.min(3, opts.maxHitsPerGene ?? 1));
  const includeUtr = opts.includeUtr !== false;

  const faiMap = new Map<string, LocalFaiEntry>();
  for (const r of opts.faiEntries) {
    faiMap.set(r.name, r);
  }

  // 1. Index 15-mer seeds from all query genes (both + and - strands) into 16 MB Bloom + seedMap
  const bloom = new Uint32Array(BLOOM_WORDS);
  const seedMap = new Map<number, SeedPosting[]>();

  opts.genes.forEach((gene, geneIdx) => {
    gene.exons.forEach((ex, exonIdx) => {
      const fwd = ex.sequence.toUpperCase().replace(/[^ATGCN]/g, '');
      if (fwd.length < KMER_LEN) return;
      const rev = reverseComplement(fwd);
      const stride = fwd.length <= 45 ? 3 : fwd.length <= 150 ? 6 : 10;

      const addSeqSeeds = (seqStr: string, strand: 1 | -1) => {
        for (let i = 0; i + KMER_LEN <= seqStr.length; i += stride) {
          const code = encode15mer(seqStr, i);
          if (code < 0) continue;
          const h = hashKmer27(code);
          bloom[h >>> 5]! |= 1 << (h & 31);
          let arr = seedMap.get(code);
          if (!arr) {
            arr = [];
            seedMap.set(code, arr);
          }
          // Avoid duplicate postings of same (geneIdx, strand, exonIdx) for the same k-mer
          if (!arr.some(p => p.geneIdx === geneIdx && p.strand === strand && p.exonIdx === exonIdx)) {
            arr.push({ geneIdx, strand, exonIdx });
          }
        }
      };

      addSeqSeeds(fwd, 1);
      addSeqSeeds(rev, -1);
    });
  });

  // 2. Streaming single-pass scan over the local FASTA file (4 MB chunks)
  const clustersByKey = new Map<string, CandidateCluster[]>();
  const kmerHitCounts = new Map<number, number>();
  const REPEAT_CAP = 350;
  let scannedBases = 0;

  const targetContigLower = opts.targetContig?.trim().toLowerCase() || '';

  const recordSeedHit = (contig: string, pos1: number, kmer30: number) => {
    const prevHits = kmerHitCounts.get(kmer30) || 0;
    if (prevHits >= REPEAT_CAP) return;
    kmerHitCounts.set(kmer30, prevHits + 1);

    const postings = seedMap.get(kmer30);
    if (!postings) return;

    for (const p of postings) {
      const key = `${contig}\t${p.geneIdx}\t${p.strand}`;
      let list = clustersByKey.get(key);
      if (!list) {
        list = [];
        clustersByKey.set(key, list);
      }
      const last = list.length > 0 ? list[list.length - 1] : undefined;
      if (last && pos1 - last.maxPos <= maxIntronBp) {
        last.maxPos = pos1;
        last.seedHits++;
        last.exonMask.add(p.exonIdx);
      } else {
        // Keep cluster list bounded per contig/gene/strand by pruning weak old clusters if huge
        if (list.length > 60) {
          list.sort((a, b) => b.exonMask.size - a.exonMask.size || b.seedHits - a.seedHits);
          list.length = 25;
          list.sort((a, b) => a.minPos - b.minPos);
        }
        const s = new Set<number>();
        s.add(p.exonIdx);
        list.push({
          contig,
          geneIdx: p.geneIdx,
          strand: p.strand,
          minPos: pos1,
          maxPos: pos1,
          seedHits: 1,
          exonMask: s,
        });
      }
    }
  };

  if (seedMap.size > 0) {
    await new Promise<void>((resolve, reject) => {
      const stream = fs.createReadStream(opts.fastaPath, { highWaterMark: 4 * 1024 * 1024 });

      let inHeader = false;
      let headerBytes: number[] = [];
      let currentContig = '';
      let skipContig = false;
      let contigPos = 0; // 1-based base counter on currentContig
      let rollingKmer = 0;
      let validRun = 0;

      const finishHeader = () => {
        const hdr = Buffer.from(headerBytes).toString('utf-8').trim();
        currentContig = hdr.split(/\s+/)[0] || '';
        skipContig = Boolean(targetContigLower && currentContig.toLowerCase() !== targetContigLower);
        headerBytes = [];
        contigPos = 0;
        rollingKmer = 0;
        validRun = 0;
      };

      stream.on('data', (chunk: Buffer | string) => {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        const len = buf.length;
        for (let i = 0; i < len; i++) {
          const b = buf[i]!;
          if (inHeader) {
            if (b === 10) {
              inHeader = false;
              finishHeader();
            } else if (b !== 13) {
              headerBytes.push(b);
            }
            continue;
          }
          if (b === 62) {
            // '>' starts new contig header
            inHeader = true;
            headerBytes = [];
            continue;
          }
          if (b <= 32) continue; // skip \r, \n, spaces
          if (skipContig) continue;

          contigPos++;
          scannedBases++;
          const code = BASE_TO_2BIT[b]!;
          if (code === 255) {
            validRun = 0;
            rollingKmer = 0;
            continue;
          }
          rollingKmer = ((rollingKmer << 2) | code) & KMER_MASK;
          validRun++;
          if (validRun >= KMER_LEN) {
            const h = (rollingKmer ^ (rollingKmer >>> 15)) & BLOOM_MASK;
            if ((bloom[h >>> 5]! & (1 << (h & 31))) !== 0) {
              if (seedMap.has(rollingKmer)) {
                recordSeedHit(currentContig, contigPos - KMER_LEN + 1, rollingKmer);
              }
            }
          }
        }
      });

      stream.on('end', resolve);
      stream.on('error', reject);
    });
  }

  // 3. Collect top candidate clusters per gene
  const clustersPerGene: CandidateCluster[][] = opts.genes.map(() => []);
  for (const list of clustersByKey.values()) {
    for (const cl of list) {
      clustersPerGene[cl.geneIdx]!.push(cl);
    }
  }

  const allMappedResults: MappedGeneResult[] = [];

  for (let geneIdx = 0; geneIdx < opts.genes.length; geneIdx++) {
    const gene = opts.genes[geneIdx]!;
    const candidates = clustersPerGene[geneIdx]!;
    candidates.sort(
      (a, b) =>
        b.exonMask.size - a.exonMask.size ||
        b.seedHits - a.seedHits ||
        (a.maxPos - a.minPos) - (b.maxPos - b.minPos)
    );

    const topCandidates = candidates.slice(0, Math.max(maxHitsPerGene + 4, 6));
    const evaluatedForGene: MappedGeneResult[] = [];

    for (const cand of topCandidates) {
      const faiRec = faiMap.get(cand.contig);
      if (!faiRec) continue;

      // Expand local genomic window generously around seed cluster (to capture terminal/unseeded exons!)
      const totalExonBp = gene.exons.reduce((s, e) => s + e.sequence.length, 0);
      const flankPad = Math.min(35_000, Math.max(8_000, totalExonBp * 3));
      const sliceObj = readFastaSliceByFai(
        opts.fastaPath,
        faiRec,
        Math.max(1, cand.minPos - flankPad),
        Math.min(faiRec.length, cand.maxPos + flankPad)
      );
      if (!sliceObj.sequence) continue;

      const sliceLen = sliceObj.sequence.length;
      const senseSlice = cand.strand === 1 ? sliceObj.sequence : reverseComplement(sliceObj.sequence);

      // Convert 0-based inclusive senseSlice [s0..e0] to 1-based genomic [gStart..gEnd]
      const senseToGenomic = (s0: number, e0: number): [number, number] => {
        if (cand.strand === 1) {
          return [sliceObj.start + s0, sliceObj.start + e0];
        }
        return [sliceObj.end - e0, sliceObj.end - s0];
      };

      // Phase 2a: Anchor and semi-globally align each exon monotonically in 5' -> 3' order
      interface SenseAlignedExon {
        exon: MappingQueryExon;
        s0: number; // 0-based inclusive in senseSlice
        e0: number; // 0-based inclusive in senseSlice
        identityPct: number;
        matches: number;
        alignedLen: number;
        queryToTarget: Int32Array;
      }

      const alignedList: Array<SenseAlignedExon | null> = new Array(gene.exons.length).fill(null);

      // First pass: anchor exons monotonically left-to-right (testing top anchors to beat tandem repeats)
      let searchCursor = 0;
      for (let ei = 0; ei < gene.exons.length; ei++) {
        const ex = gene.exons[ei]!;
        const qSeq = ex.sequence.toUpperCase().replace(/[^ATGCN]/g, '');
        if (qSeq.length < 6) continue;

        const anchors = findLocalExonAnchors(qSeq, senseSlice, searchCursor, sliceLen, 3);
        if (anchors.length === 0) continue;

        const band = Math.min(64, Math.max(20, Math.ceil(qSeq.length * 0.15)));
        let bestAln: SemiGlobalResult | null = null;
        for (const anc of anchors) {
          const aln = alignExonSemiGlobal(qSeq, senseSlice, anc, band);
          if (aln && aln.targetStart >= searchCursor - 4 && aln.identityPct >= minIdentityPct) {
            if (!bestAln || aln.matches > bestAln.matches || (aln.matches === bestAln.matches && aln.identityPct > bestAln.identityPct)) {
              bestAln = aln;
            }
          }
        }
        if (bestAln) {
          alignedList[ei] = {
            exon: ex,
            s0: bestAln.targetStart,
            e0: bestAln.targetEnd,
            identityPct: bestAln.identityPct,
            matches: bestAln.matches,
            alignedLen: bestAln.alignedLen,
            queryToTarget: bestAln.queryToTarget,
          };
          searchCursor = Math.max(searchCursor, bestAln.targetEnd + 1);
        }
      }

      // Second pass: rescue any unaligned short exons tightly bounded between neighboring aligned exons
      for (let ei = 0; ei < gene.exons.length; ei++) {
        if (alignedList[ei]) continue;
        const ex = gene.exons[ei]!;
        const qSeq = ex.sequence.toUpperCase().replace(/[^ATGCN]/g, '');
        if (qSeq.length < 6) continue;

        let leftBound = 0;
        for (let k = ei - 1; k >= 0; k--) {
          if (alignedList[k]) {
            leftBound = alignedList[k]!.e0 + 1;
            break;
          }
        }
        let rightBound = sliceLen;
        for (let k = ei + 1; k < gene.exons.length; k++) {
          if (alignedList[k]) {
            rightBound = alignedList[k]!.s0;
            break;
          }
        }
        if (rightBound - leftBound < qSeq.length - 4 || rightBound - leftBound > 35_000) continue;

        const anchors = findLocalExonAnchors(qSeq, senseSlice, leftBound, rightBound, 2);
        for (const anchor of anchors) {
          const aln = alignExonSemiGlobal(qSeq, senseSlice, anchor, 24);
          if (aln && aln.targetStart >= leftBound - 4 && aln.targetEnd <= rightBound + 4 && aln.identityPct >= minIdentityPct) {
            alignedList[ei] = {
              exon: ex,
              s0: aln.targetStart,
              e0: aln.targetEnd,
              identityPct: aln.identityPct,
              matches: aln.matches,
              alignedLen: aln.alignedLen,
              queryToTarget: aln.queryToTarget,
            };
            break;
          }
        }
      }

      const validAligned = alignedList.filter((x): x is SenseAlignedExon => x !== null);
      if (validAligned.length === 0) continue;

      // Phase 2b: Canonical splice-site refinement (GT-AG / GC-AG / AT-AC) across internal introns
      for (let k = 0; k + 1 < validAligned.length; k++) {
        const leftEx = validAligned[k]!;
        const rightEx = validAligned[k + 1]!;
        // Only refine adjacent consecutive exons separated by an actual intron (>= 20 bp)
        if (rightEx.exon.rank !== leftEx.exon.rank + 1) continue;
        if (rightEx.s0 - leftEx.e0 - 1 < 20) continue;

        const qLeft = leftEx.exon.sequence;
        const qRight = rightEx.exon.sequence;
        let bestDelta = 0;
        let bestScore = -1e9;

        for (let d = -4; d <= 4; d++) {
          const newLeftEnd = leftEx.e0 + d;
          const newRightStart = rightEx.s0 + d;
          if (newLeftEnd <= leftEx.s0 + 3 || newRightStart >= rightEx.e0 - 3) continue;
          if (newRightStart - newLeftEnd - 1 < 15) continue;

          const donor = senseSlice.slice(newLeftEnd + 1, newLeftEnd + 3);
          const acceptor = senseSlice.slice(newRightStart - 2, newRightStart);
          const spliceBonus = spliceDinucleotideBonus(donor, acceptor);

          // Check nucleotide match consistency in a small window around the shifted junction
          let jMatch = 0;
          const checkN = Math.min(6, qLeft.length, qRight.length);
          for (let t = 0; t < checkN; t++) {
            const qPosL = qLeft.length - checkN + t;
            const gPosL = newLeftEnd - checkN + 1 + t;
            if (gPosL >= 0 && gPosL < sliceLen && qLeft[qPosL] === senseSlice[gPosL]) jMatch++;

            const gPosR = newRightStart + t;
            if (gPosR >= 0 && gPosR < sliceLen && qRight[t] === senseSlice[gPosR]) jMatch++;
          }
          const score = spliceBonus + jMatch * 1.5 - Math.abs(d) * 0.2;
          if (score > bestScore) {
            bestScore = score;
            bestDelta = d;
          }
        }

        if (bestDelta !== 0) {
          leftEx.e0 += bestDelta;
          rightEx.s0 += bestDelta;
        }
      }

      // Phase 2c: Build final genomic exon/CDS/UTR coordinates + exact GFF3 phase + ORF check
      const mappedExons: MappedExonCoord[] = [];
      let totalMatches = 0;
      let totalAligned = 0;
      let totalMappedQueryBp = 0;
      let cumCdsBp = 0;
      const splicedCdsPieces: string[] = [];

      for (const a of validAligned) {
        const [gStart, gEnd] = senseToGenomic(a.s0, a.e0);
        totalMatches += a.matches;
        totalAligned += a.alignedLen;
        totalMappedQueryBp += a.exon.sequence.length;

        const entry: MappedExonCoord = {
          rank: a.exon.rank,
          exonId: a.exon.exonId,
          genomicStart: gStart,
          genomicEnd: gEnd,
          identity: Number(a.identityPct.toFixed(2)),
          queryLen: a.exon.sequence.length,
          alignedLen: a.alignedLen,
        };

        if (a.exon.cdsLocalStart !== undefined && a.exon.cdsLocalEnd !== undefined) {
          const qCs = Math.max(1, Math.min(a.exon.sequence.length, a.exon.cdsLocalStart));
          const qCe = Math.max(qCs, Math.min(a.exon.sequence.length, a.exon.cdsLocalEnd));
          let tCs = a.queryToTarget[qCs]!;
          let tCe = a.queryToTarget[qCe]!;
          if (tCs < a.s0 || tCs > a.e0) tCs = Math.min(a.e0, a.s0 + (qCs - 1));
          if (tCe < a.s0 || tCe > a.e0) tCe = Math.max(tCs, Math.min(a.e0, a.e0 - (a.exon.sequence.length - qCe)));
          if (qCs === 1) tCs = a.s0;
          if (qCe === a.exon.sequence.length) tCe = a.e0;

          if (tCs <= tCe) {
            const [cGs, cGe] = senseToGenomic(tCs, tCe);
            entry.cdsStart = cGs;
            entry.cdsEnd = cGe;
            entry.cdsPhase = ((3 - (cumCdsBp % 3)) % 3) as 0 | 1 | 2;
            const cdsSlice = senseSlice.slice(tCs, tCe + 1);
            splicedCdsPieces.push(cdsSlice);
            cumCdsBp += cdsSlice.length;

            if (includeUtr) {
              if (tCs > a.s0) {
                const [u5s, u5e] = senseToGenomic(a.s0, tCs - 1);
                entry.utr5Start = u5s;
                entry.utr5End = u5e;
              }
              if (tCe < a.e0) {
                const [u3s, u3e] = senseToGenomic(tCe + 1, a.e0);
                entry.utr3Start = u3s;
                entry.utr3End = u3e;
              }
            }
          }
        } else if (includeUtr) {
          // Pure UTR exon (determine 5' vs 3' relative to CDS exons)
          const firstCdsRank = gene.exons.find(e => e.cdsLocalStart !== undefined)?.rank;
          const lastCdsRank = [...gene.exons].reverse().find(e => e.cdsLocalStart !== undefined)?.rank;
          if (firstCdsRank !== undefined && a.exon.rank < firstCdsRank) {
            entry.utr5Start = gStart;
            entry.utr5End = gEnd;
          } else if (lastCdsRank !== undefined && a.exon.rank > lastCdsRank) {
            entry.utr3Start = gStart;
            entry.utr3End = gEnd;
          }
        }

        mappedExons.push(entry);
      }

      const overallIdentity = totalAligned > 0 ? Number(((totalMatches / totalAligned) * 100).toFixed(2)) : 0;
      const overallCoverage = totalExonBp > 0 ? Number(((totalMappedQueryBp / totalExonBp) * 100).toFixed(1)) : 0;
      if (overallIdentity < minIdentityPct) continue;

      const geneStart = Math.min(...mappedExons.map(e => e.genomicStart));
      const geneEnd = Math.max(...mappedExons.map(e => e.genomicEnd));

      // ORF integrity evaluation on mapped local genome CDS
      let orfStatus: MappedGeneResult['orfStatus'] = 'non_coding';
      let proteinLengthAa: number | undefined;
      const fullCds = splicedCdsPieces.join('');
      if (fullCds.length >= 3) {
        const aa = translateCds(fullCds);
        proteinLengthAa = aa.replace(/\*$/, '').length;
        const internalStops = (aa.slice(0, -1).match(/\*/g) || []).length;
        if (fullCds.length % 3 !== 0) orfStatus = 'frameshift';
        else if (internalStops > 0) orfStatus = 'premature_stop';
        else if (!fullCds.startsWith('ATG')) orfStatus = 'no_start';
        else orfStatus = 'intact';
      }

      evaluatedForGene.push({
        geneId: gene.geneId,
        geneSymbol: gene.geneSymbol,
        transcriptId: gene.transcriptId,
        proteinId: gene.proteinId,
        biotype: gene.biotype,
        description: gene.description,
        source: gene.source,
        status: mappedExons.length === gene.exons.length ? 'mapped' : 'partial',
        contig: cand.contig,
        start: geneStart,
        end: geneEnd,
        strand: cand.strand === 1 ? '+' : '-',
        identityPct: overallIdentity,
        coveragePct: overallCoverage,
        mappedExons: mappedExons.length,
        totalExons: gene.exons.length,
        exons: mappedExons,
        orfStatus,
        proteinLengthAa,
      });
    }

    // Rank evaluated candidate loci by actual mapped exon count -> overall identity -> coverage
    evaluatedForGene.sort(
      (a, b) =>
        b.mappedExons - a.mappedExons ||
        b.identityPct - a.identityPct ||
        b.coveragePct - a.coveragePct
    );

    const acceptedForGene: MappedGeneResult[] = [];
    for (const hit of evaluatedForGene) {
      if (acceptedForGene.length >= maxHitsPerGene) break;
      const overlapsExisting = acceptedForGene.some(
        prev =>
          prev.contig === hit.contig &&
          prev.start !== undefined &&
          prev.end !== undefined &&
          hit.start !== undefined &&
          hit.end !== undefined &&
          Math.max(prev.start, hit.start) <= Math.min(prev.end, hit.end)
      );
      if (overlapsExisting) continue;
      const copySuffix = acceptedForGene.length > 0 ? `_copy${acceptedForGene.length + 1}` : '';
      acceptedForGene.push({
        ...hit,
        geneId: `${hit.geneId}${copySuffix}`,
        geneSymbol: `${hit.geneSymbol}${copySuffix}`,
        transcriptId: `${hit.transcriptId}${copySuffix}`,
        proteinId: hit.proteinId ? `${hit.proteinId}${copySuffix}` : undefined,
      });
    }

    if (acceptedForGene.length === 0) {
      allMappedResults.push({
        geneId: gene.geneId,
        geneSymbol: gene.geneSymbol,
        transcriptId: gene.transcriptId,
        proteinId: gene.proteinId,
        biotype: gene.biotype,
        description: gene.description,
        source: gene.source,
        status: 'unmapped',
        identityPct: 0,
        coveragePct: 0,
        mappedExons: 0,
        totalExons: gene.exons.length,
        exons: [],
        message: 'ローカル FASTA 上に条件を満たす相同領域が見つかりませんでした',
      });
    } else {
      allMappedResults.push(...acceptedForGene);
    }
  }

  // 4. Build standards-compliant GFF3 v3 document sorted by contig & coordinate
  const mappedOnly = allMappedResults
    .filter(r => r.status !== 'unmapped' && r.contig && r.start !== undefined && r.end !== undefined)
    .sort((a, b) => a.contig!.localeCompare(b.contig!) || a.start! - b.start!);

  const gffLines: string[] = [
    '##gff-version 3',
    `# Generated by LabFlow Local Exon-to-Genome Mapper (${mappedOnly.length} mapped locus/loci)`,
  ];

  // Emit ##sequence-region headers for contigs that received mapped genes
  const seenContigs = new Set<string>();
  for (const r of mappedOnly) {
    if (!seenContigs.has(r.contig!)) {
      seenContigs.add(r.contig!);
      const faiRec = faiMap.get(r.contig!);
      gffLines.push(`##sequence-region ${sanitizeSeqId(r.contig!)} 1 ${faiRec ? faiRec.length : r.end!}`);
    }
  }

  let totalExons = 0;
  let totalCds = 0;
  let totalUtrs = 0;

  for (const r of mappedOnly) {
    const seqId = sanitizeSeqId(r.contig!);
    const src = 'LabFlow_Liftoff';
    const strand = r.strand || '+';
    const hasCds = r.exons.some(e => e.cdsStart !== undefined);
    const txType = hasCds || r.biotype === 'protein_coding' ? 'mRNA' : 'transcript';

    const geneAttrs = [
      `ID=gene:${escapeGff3Attr(r.geneId)}`,
      `Name=${escapeGff3Attr(r.geneSymbol)}`,
      `source_gene=${escapeGff3Attr(r.geneId)}`,
      `biotype=${escapeGff3Attr(r.biotype)}`,
      `identity=${r.identityPct}`,
      `coverage=${r.coveragePct}`,
      `exons_mapped=${r.mappedExons}/${r.totalExons}`,
      r.orfStatus && r.orfStatus !== 'non_coding' ? `orf_status=${r.orfStatus}` : '',
      r.description ? `description=${escapeGff3Attr(r.description.slice(0, 220))}` : '',
    ]
      .filter(Boolean)
      .join(';');

    gffLines.push(
      [seqId, src, 'gene', String(r.start), String(r.end), String(r.identityPct), strand, '.', geneAttrs].join('\t')
    );

    const txAttrs = [
      `ID=transcript:${escapeGff3Attr(r.transcriptId)}`,
      `Parent=gene:${escapeGff3Attr(r.geneId)}`,
      `Name=${escapeGff3Attr(r.transcriptId)}`,
      `identity=${r.identityPct}`,
      `coverage=${r.coveragePct}`,
    ].join(';');

    gffLines.push(
      [seqId, src, txType, String(r.start), String(r.end), String(r.identityPct), strand, '.', txAttrs].join('\t')
    );

    interface ChildRow {
      start: number;
      end: number;
      order: number;
      line: string;
    }
    const childRows: ChildRow[] = [];
    const protId = r.proteinId || `${r.transcriptId}.p1`;
    let utr5Idx = 0;
    let utr3Idx = 0;

    for (const ex of r.exons) {
      totalExons++;
      const exAttrs = [
        `ID=exon:${escapeGff3Attr(ex.exonId)}`,
        `Parent=transcript:${escapeGff3Attr(r.transcriptId)}`,
        `rank=${ex.rank}`,
        `identity=${ex.identity}`,
      ].join(';');
      childRows.push({
        start: ex.genomicStart,
        end: ex.genomicEnd,
        order: 1,
        line: [seqId, src, 'exon', String(ex.genomicStart), String(ex.genomicEnd), String(ex.identity), strand, '.', exAttrs].join('\t'),
      });

      if (includeUtr && ex.utr5Start !== undefined && ex.utr5End !== undefined) {
        utr5Idx++;
        totalUtrs++;
        const u5Attrs = [
          `ID=utr5:${escapeGff3Attr(r.transcriptId)}:${utr5Idx}`,
          `Parent=transcript:${escapeGff3Attr(r.transcriptId)}`,
        ].join(';');
        childRows.push({
          start: ex.utr5Start,
          end: ex.utr5End,
          order: 2,
          line: [seqId, src, 'five_prime_UTR', String(ex.utr5Start), String(ex.utr5End), '.', strand, '.', u5Attrs].join('\t'),
        });
      }

      if (ex.cdsStart !== undefined && ex.cdsEnd !== undefined) {
        totalCds++;
        const cdsAttrs = [
          `ID=CDS:${escapeGff3Attr(protId)}`,
          `Parent=transcript:${escapeGff3Attr(r.transcriptId)}`,
          `protein_id=${escapeGff3Attr(protId)}`,
        ].join(';');
        childRows.push({
          start: ex.cdsStart,
          end: ex.cdsEnd,
          order: 3,
          line: [
            seqId,
            src,
            'CDS',
            String(ex.cdsStart),
            String(ex.cdsEnd),
            String(ex.identity),
            strand,
            String(ex.cdsPhase ?? 0),
            cdsAttrs,
          ].join('\t'),
        });
      }

      if (includeUtr && ex.utr3Start !== undefined && ex.utr3End !== undefined) {
        utr3Idx++;
        totalUtrs++;
        const u3Attrs = [
          `ID=utr3:${escapeGff3Attr(r.transcriptId)}:${utr3Idx}`,
          `Parent=transcript:${escapeGff3Attr(r.transcriptId)}`,
        ].join(';');
        childRows.push({
          start: ex.utr3Start,
          end: ex.utr3End,
          order: 4,
          line: [seqId, src, 'three_prime_UTR', String(ex.utr3Start), String(ex.utr3End), '.', strand, '.', u3Attrs].join('\t'),
        });
      }
    }

    childRows.sort((a, b) => a.start - b.start || a.order - b.order || a.end - b.end);
    for (const c of childRows) {
      gffLines.push(c.line);
    }
  }

  const mappedGenes = allMappedResults.filter(r => r.status === 'mapped').length;
  const partialGenes = allMappedResults.filter(r => r.status === 'partial').length;
  const unmappedGenes = allMappedResults.filter(r => r.status === 'unmapped').length;

  return {
    results: allMappedResults,
    gff3: gffLines.join('\n') + '\n',
    elapsedMs: Date.now() - t0,
    scannedBases,
    summary: {
      totalGenes: opts.genes.length,
      mappedGenes,
      partialGenes,
      unmappedGenes,
      totalExons,
      totalCds,
      totalUtrs,
    },
  };
}
