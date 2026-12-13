import type {
  Ab1TraceData,
  AlignmentDiff,
  AlignmentResult,
  AnnotationType,
  CodonOrganismId,
  DigestFragment,
  OrfHit,
  PrimerBindingHit,
  PrimerQualityReport,
  ProteinProperties,
  RestrictionEnzyme,
  RestrictionSiteHit,
  SeqAnnotation,
  SeqPrimer,
} from './sequenceTypes';

// ─── 1. Basic DNA / Protein Sequence Utilities ──────────────────────────────

export function cleanDna(seq: string): string {
  return (seq || '').toUpperCase().replace(/[^ATGCNURYSWKMBDHV]/g, '');
}

export function cleanProtein(seq: string): string {
  return (seq || '').toUpperCase().replace(/[^ACDEFGHIKLMNPQRSTVWY*X]/g, '');
}

const COMPLEMENT_MAP: Record<string, string> = {
  A: 'T', T: 'A', U: 'A', G: 'C', C: 'G',
  R: 'Y', Y: 'R', S: 'S', W: 'W', K: 'M', M: 'K',
  B: 'V', V: 'B', D: 'H', H: 'D', N: 'N',
};

export function complementDna(seq: string): string {
  let out = '';
  const up = seq.toUpperCase();
  for (let i = 0; i < up.length; i++) {
    out += COMPLEMENT_MAP[up[i]!] || up[i]!;
  }
  return out;
}

export function reverseComplementDna(seq: string): string {
  const comp = complementDna(seq);
  return comp.split('').reverse().join('');
}

export function calcGcPercent(seq: string): number {
  const c = cleanDna(seq);
  if (!c.length) return 0;
  let gc = 0;
  for (let i = 0; i < c.length; i++) {
    if (c[i] === 'G' || c[i] === 'C' || c[i] === 'S') gc++;
  }
  return Number(((gc / c.length) * 100).toFixed(1));
}

export function calcDnaMolecularWeight(seq: string, doubleStranded = true): number {
  const c = cleanDna(seq);
  if (!c.length) return 0;
  // Average ssDNA base weights (anhydrous)
  const weights: Record<string, number> = { A: 313.21, T: 304.2, U: 290.17, G: 329.21, C: 289.18 };
  let sum = 0;
  for (let i = 0; i < c.length; i++) {
    sum += weights[c[i]!] || 308.95;
  }
  if (doubleStranded) {
    const comp = complementDna(c);
    for (let i = 0; i < comp.length; i++) {
      sum += weights[comp[i]!] || 308.95;
    }
    return Math.round(sum + 157.9);
  }
  return Math.round(sum + 79.0);
}

/**
 * Extracts 1-based inclusive [start, end] subsequence; handles circular wrap-around when start > end.
 */
export function extractSubsequence(
  seq: string,
  start: number,
  end: number,
  isCircular: boolean
): string {
  const n = seq.length;
  if (n === 0) return '';
  const s = Math.max(1, Math.min(n, start));
  const e = Math.max(1, Math.min(n, end));
  if (s <= e) {
    return seq.slice(s - 1, e);
  }
  if (isCircular) {
    return seq.slice(s - 1) + seq.slice(0, e);
  }
  return seq.slice(e - 1, s);
}

export type SequenceEditOperation = 'insert_before' | 'insert_after' | 'replace' | 'delete';

/**
 * Performs in-place sequence insertion, deletion, or replacement at a 1-based inclusive range
 * while automatically shifting / resizing existing feature annotations to preserve alignment.
 */
export function editSequenceWithAnnotations(params: {
  sequence: string;
  annotations: SeqAnnotation[];
  seqType: 'dna' | 'protein';
  operation: SequenceEditOperation;
  range: { start: number; end: number };
  inputText?: string;
}): {
  sequence: string;
  annotations: SeqAnnotation[];
  nextSelection: { start: number; end: number } | null;
  deltaLength: number;
} {
  const { sequence, annotations, seqType, operation, range } = params;
  const n = sequence.length;
  const s = Math.max(1, Math.min(n, Math.min(range.start, range.end)));
  const e = Math.max(1, Math.min(n, Math.max(range.start, range.end)));
  const cleanPayload =
    seqType === 'protein'
      ? cleanProtein(params.inputText || '')
      : cleanDna(params.inputText || '');

  if (operation === 'insert_before' || operation === 'insert_after') {
    const insertIdx0 = operation === 'insert_before' ? s - 1 : e; // 0-based splice point
    const insLen = cleanPayload.length;
    if (insLen === 0) {
      return { sequence, annotations, nextSelection: range, deltaLength: 0 };
    }
    const nextSeq = sequence.slice(0, insertIdx0) + cleanPayload + sequence.slice(insertIdx0);
    const nextAnns = annotations.map(a => {
      if (a.start <= a.end) {
        if (insertIdx0 <= a.start - 1) {
          return { ...a, start: a.start + insLen, end: a.end + insLen };
        }
        if (insertIdx0 < a.end) {
          return { ...a, end: a.end + insLen };
        }
      }
      return a;
    });
    return {
      sequence: nextSeq,
      annotations: nextAnns,
      nextSelection: { start: insertIdx0 + 1, end: insertIdx0 + insLen },
      deltaLength: insLen,
    };
  }

  if (operation === 'delete') {
    const delLen = e - s + 1;
    const nextSeq = sequence.slice(0, s - 1) + sequence.slice(e);
    const nextAnns: SeqAnnotation[] = [];
    for (const a of annotations) {
      if (a.start > a.end) {
        // Circular wrap-around annotation: clamp safely to new length
        if (nextSeq.length > 0) {
          nextAnns.push({
            ...a,
            start: Math.min(a.start, nextSeq.length),
            end: Math.min(a.end, nextSeq.length),
          });
        }
        continue;
      }
      if (a.end < s) {
        nextAnns.push(a);
      } else if (a.start > e) {
        nextAnns.push({ ...a, start: a.start - delLen, end: a.end - delLen });
      } else if (a.start >= s && a.end <= e) {
        // Completely deleted
        continue;
      } else {
        // Partially overlapping deletion
        const overlapStart = Math.max(a.start, s);
        const overlapEnd = Math.min(a.end, e);
        const overlapLen = overlapEnd - overlapStart + 1;
        const newStart = a.start < s ? a.start : s;
        const newEnd = a.end - overlapLen - (a.start > e ? delLen : 0);
        if (newEnd >= newStart && newStart <= nextSeq.length) {
          nextAnns.push({
            ...a,
            start: Math.max(1, newStart),
            end: Math.min(nextSeq.length, newEnd),
          });
        }
      }
    }
    const cursorPos = nextSeq.length > 0 ? Math.min(s, nextSeq.length) : null;
    return {
      sequence: nextSeq,
      annotations: nextAnns,
      nextSelection: cursorPos ? { start: cursorPos, end: cursorPos } : null,
      deltaLength: -delLen,
    };
  }

  // Replace [s, e] with cleanPayload
  const delLen = e - s + 1;
  const insLen = cleanPayload.length;
  const diff = insLen - delLen;
  const nextSeq = sequence.slice(0, s - 1) + cleanPayload + sequence.slice(e);

  const nextAnns: SeqAnnotation[] = [];
  for (const a of annotations) {
    if (a.start > a.end) {
      if (nextSeq.length > 0) {
        nextAnns.push({
          ...a,
          start: Math.min(a.start, nextSeq.length),
          end: Math.min(a.end, nextSeq.length),
        });
      }
      continue;
    }
    if (a.end < s) {
      nextAnns.push(a);
    } else if (a.start > e) {
      nextAnns.push({ ...a, start: a.start + diff, end: a.end + diff });
    } else if (a.start === s && a.end === e) {
      if (insLen > 0) {
        nextAnns.push({ ...a, start: s, end: s + insLen - 1 });
      }
    } else if (a.start <= s && a.end >= e) {
      const newEnd = a.end + diff;
      if (newEnd >= a.start) nextAnns.push({ ...a, end: newEnd });
    } else if (a.start >= s && a.end <= e) {
      // Inner feature replaced away
      continue;
    } else if (a.start < s && a.end <= e) {
      nextAnns.push({ ...a, end: Math.max(a.start, s - 1) });
    } else {
      // a.start >= s && a.end > e
      const newStart = s + insLen;
      const newEnd = a.end + diff;
      if (newEnd >= newStart) nextAnns.push({ ...a, start: newStart, end: newEnd });
    }
  }

  return {
    sequence: nextSeq,
    annotations: nextAnns,
    nextSelection: insLen > 0 ? { start: s, end: s + insLen - 1 } : null,
    deltaLength: diff,
  };
}

// ─── 2. Nearest-Neighbor Primer Tm & Secondary Structure Diagnostics ────────

// SantaLucia (1998) unified DNA/DNA nearest-neighbor parameters (kcal/mol and cal/(mol·K))
const NN_DH: Record<string, number> = {
  AA: -7.9, TT: -7.9, AT: -7.2, TA: -7.2,
  CA: -8.5, TG: -8.5, GT: -8.4, AC: -8.4,
  CT: -7.8, AG: -7.8, GA: -8.2, TC: -8.2,
  CG: -10.6, GC: -9.8, GG: -8.0, CC: -8.0,
};

const NN_DS: Record<string, number> = {
  AA: -22.2, TT: -22.2, AT: -20.4, TA: -21.3,
  CA: -22.7, TG: -22.7, GT: -22.4, AC: -22.4,
  CT: -21.0, AG: -21.0, GA: -22.2, TC: -22.2,
  CG: -27.2, GC: -24.4, GG: -19.9, CC: -19.9,
};

export function calcNearestNeighborTm(
  seq: string,
  naMm = 50,
  oligoNm = 250
): number {
  const s = cleanDna(seq).replace(/U/g, 'T');
  const len = s.length;
  if (len === 0) return 0;
  if (len < 10) {
    let at = 0;
    let gc = 0;
    for (const ch of s) {
      if (ch === 'A' || ch === 'T') at++;
      else if (ch === 'G' || ch === 'C') gc++;
    }
    return Number((at * 2 + gc * 4).toFixed(1));
  }

  let dH = 0;
  let dS = 0;
  // Terminal initiation parameters
  const first = s[0]!;
  const last = s[len - 1]!;
  if (first === 'G' || first === 'C') { dH += 0.1; dS += -2.8; } else { dH += 2.3; dS += 4.1; }
  if (last === 'G' || last === 'C') { dH += 0.1; dS += -2.8; } else { dH += 2.3; dS += 4.1; }

  for (let i = 0; i < len - 1; i++) {
    const pair = s.slice(i, i + 2);
    if (NN_DH[pair] !== undefined) {
      dH += NN_DH[pair]!;
      dS += NN_DS[pair]!;
    } else {
      dH += -8.2;
      dS += -22.0;
    }
  }

  // Salt correction (SantaLucia 1998)
  const naMol = Math.max(1e-4, naMm / 1000);
  dS += 0.368 * (len - 1) * Math.log(naMol);

  const R = 1.987; // cal/(K·mol)
  const ct = (oligoNm * 1e-9) / 4; // non-self-complementary assumption
  const tmKelvin = (dH * 1000) / (dS + R * Math.log(ct));
  const tmC = tmKelvin - 273.15;
  return Number(Math.max(0, Math.min(115, tmC)).toFixed(1));
}

function longestComplementaryStem(a: string, b: string): number {
  const rcB = reverseComplementDna(b);
  let best = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < rcB.length; j++) {
      let run = 0;
      while (i + run < a.length && j + run < rcB.length && a[i + run] === rcB[j + run]) {
        run++;
      }
      if (run > best) best = run;
    }
  }
  return best;
}

export function detectHairpinMaxStem(seq: string): number {
  const s = cleanDna(seq);
  if (s.length < 11) return 0;
  let best = 0;
  // Require minimum 3 bp loop between stems
  for (let i = 0; i < s.length - 8; i++) {
    for (let j = i + 7; j < s.length; j++) {
      let run = 0;
      while (
        i + run < j - 3 &&
        j - run >= 0 &&
        COMPLEMENT_MAP[s[i + run]!] === s[j - run]
      ) {
        run++;
      }
      if (run > best) best = run;
    }
  }
  return best;
}

export function analyzePrimerQuality(
  fullSeq: string,
  overhangSeq = ''
): PrimerQualityReport {
  const full = cleanDna(fullSeq);
  const ov = cleanDna(overhangSeq);
  const binding = ov && full.startsWith(ov) ? full.slice(ov.length) : full;
  const gcPercent = calcGcPercent(binding || full);
  const bindingTm = calcNearestNeighborTm(binding || full);
  const fullTm = calcNearestNeighborTm(full);

  const tail5 = (binding || full).slice(-5);
  let gcClampCount = 0;
  for (const ch of tail5) {
    if (ch === 'G' || ch === 'C') gcClampCount++;
  }
  const lastBase = (binding || full).slice(-1);
  const hasGcClamp = lastBase === 'G' || lastBase === 'C';

  const hairpinMaxStem = detectHairpinMaxStem(full);
  const homodimerMaxMatch = longestComplementaryStem(full, full);

  const warnings: string[] = [];
  if (binding.length < 16) warnings.push(`結合領域が短め (${binding.length} bp; 推奨 18–26 bp)`);
  if (binding.length > 35) warnings.push(`結合領域が長め (${binding.length} bp)`);
  if (gcPercent < 35 || gcPercent > 65) warnings.push(`GC含量が偏っています (${gcPercent}%; 推奨 40–60%)`);
  if (gcClampCount >= 4) warnings.push(`3'末端5bpにGCが多すぎます (${gcClampCount}/5)`);
  if (hairpinMaxStem >= 5) warnings.push(`ヘアピン構造リスク (連続${hairpinMaxStem}bp相補)`);
  if (homodimerMaxMatch >= 7) warnings.push(`ホモダイマー形成リスク (連続${homodimerMaxMatch}bp相補)`);
  if (/(AAAAA|TTTTT|GGGGG|CCCCC)/.test(full)) warnings.push('5連続以上のホモポリマーを含みます');

  return {
    length: full.length,
    bindingLength: binding.length,
    gcPercent,
    bindingTm,
    fullTm,
    hasGcClamp,
    gcClampCount,
    hairpinMaxStem,
    homodimerMaxMatch,
    warnings,
  };
}

export function checkHeterodimerRisk(primerA: string, primerB: string): {
  maxMatch: number;
  threePrimeMatch: number;
  risk: 'low' | 'medium' | 'high';
} {
  const a = cleanDna(primerA);
  const b = cleanDna(primerB);
  if (!a || !b) return { maxMatch: 0, threePrimeMatch: 0, risk: 'low' };
  const maxMatch = longestComplementaryStem(a, b);
  const threePrimeMatch = Math.max(
    longestComplementaryStem(a.slice(-8), b),
    longestComplementaryStem(b.slice(-8), a)
  );
  const risk = threePrimeMatch >= 5 || maxMatch >= 8 ? 'high' : threePrimeMatch >= 4 || maxMatch >= 6 ? 'medium' : 'low';
  return { maxMatch, threePrimeMatch, risk };
}

// ─── 3. Restriction Enzymes (Built-in + Custom Persistent Storage) ──────────

export const BUILTIN_RESTRICTION_ENZYMES: RestrictionEnzyme[] = [
  // Essential Type IIS Enzymes (Golden Gate / MoClo / CRISPR)
  { name: 'BsaI', site: 'GGTCTC', topCut: 7, bottomCut: 11, isTypeIIS: true },
  { name: 'BbsI', site: 'GAAGAC', topCut: 8, bottomCut: 12, isTypeIIS: true },
  { name: 'BsmBI', site: 'CGTCTC', topCut: 7, bottomCut: 11, isTypeIIS: true },
  { name: 'SapI', site: 'GCTCTTC', topCut: 8, bottomCut: 11, isTypeIIS: true },
  { name: 'AarI', site: 'CACCTGC', topCut: 11, bottomCut: 15, isTypeIIS: true },
  { name: 'PaqCI', site: 'CACCTGC', topCut: 11, bottomCut: 15, isTypeIIS: true },
  { name: 'BtgZI', site: 'GCGATG', topCut: 16, bottomCut: 20, isTypeIIS: true },
  { name: 'EarI', site: 'CTCTTC', topCut: 7, bottomCut: 10, isTypeIIS: true },
  { name: 'FokI', site: 'GGATG', topCut: 14, bottomCut: 18, isTypeIIS: true },
  { name: 'BseRI', site: 'GAGGAG', topCut: 16, bottomCut: 14, isTypeIIS: true },
  { name: 'BspQI', site: 'GCTCTTC', topCut: 8, bottomCut: 11, isTypeIIS: true },

  // Classic Type II 6-cutters & 8-cutters (Cloning & Diagnostics)
  { name: 'EcoRI', site: 'GAATTC', topCut: 1, bottomCut: 5 },
  { name: 'BamHI', site: 'GGATCC', topCut: 1, bottomCut: 5 },
  { name: 'HindIII', site: 'AAGCTT', topCut: 1, bottomCut: 5 },
  { name: 'XhoI', site: 'CTCGAG', topCut: 1, bottomCut: 5 },
  { name: 'XbaI', site: 'TCTAGA', topCut: 1, bottomCut: 5 },
  { name: 'SpeI', site: 'ACTAGT', topCut: 1, bottomCut: 5 },
  { name: 'PstI', site: 'CTGCAG', topCut: 5, bottomCut: 1 },
  { name: 'SalI', site: 'GTCGAC', topCut: 1, bottomCut: 5 },
  { name: 'KpnI', site: 'GGTACC', topCut: 5, bottomCut: 1 },
  { name: 'SacI', site: 'GAGCTC', topCut: 5, bottomCut: 1 },
  { name: 'SmaI', site: 'CCCGGG', topCut: 3, bottomCut: 3 },
  { name: 'NotI', site: 'GCGGCCGC', topCut: 2, bottomCut: 6 },
  { name: 'NcoI', site: 'CCATGG', topCut: 1, bottomCut: 5 },
  { name: 'NdeI', site: 'CATATG', topCut: 2, bottomCut: 4 },
  { name: 'BglII', site: 'AGATCT', topCut: 1, bottomCut: 5 },
  { name: 'EcoRV', site: 'GATATC', topCut: 3, bottomCut: 3 },
  { name: 'ApaI', site: 'GGGCCC', topCut: 5, bottomCut: 1 },
  { name: 'ClaI', site: 'ATCGAT', topCut: 2, bottomCut: 4 },
  { name: 'NheI', site: 'GCTAGC', topCut: 1, bottomCut: 5 },
  { name: 'AgeI', site: 'ACCGGT', topCut: 1, bottomCut: 5 },
  { name: 'MluI', site: 'ACGCGT', topCut: 1, bottomCut: 5 },
  { name: 'AvrII', site: 'CCTAGG', topCut: 1, bottomCut: 5 },
  { name: 'BsiWI', site: 'CGTACG', topCut: 1, bottomCut: 5 },
  { name: 'BsrGI', site: 'TGTACA', topCut: 1, bottomCut: 5 },
  { name: 'AflII', site: 'CTTAAG', topCut: 1, bottomCut: 5 },
  { name: 'AscI', site: 'GGCGCGCC', topCut: 2, bottomCut: 6 },
  { name: 'PacI', site: 'TTAATTAA', topCut: 5, bottomCut: 3 },
  { name: 'PmeI', site: 'GTTTAAAC', topCut: 4, bottomCut: 4 },
  { name: 'SbfI', site: 'CCTGCAGG', topCut: 6, bottomCut: 2 },
  { name: 'SwaI', site: 'ATTTAAAT', topCut: 4, bottomCut: 4 },
  { name: 'FseI', site: 'GGCCGGCC', topCut: 6, bottomCut: 2 },
  { name: 'SphI', site: 'GCATGC', topCut: 5, bottomCut: 1 },
  { name: 'StuI', site: 'AGGCCT', topCut: 3, bottomCut: 3 },
  { name: 'ScaI', site: 'AGTACT', topCut: 3, bottomCut: 3 },
  { name: 'PvuI', site: 'CGATCG', topCut: 4, bottomCut: 2 },
  { name: 'PvuII', site: 'CAGCTG', topCut: 3, bottomCut: 3 },
  { name: 'DraI', site: 'TTTAAA', topCut: 3, bottomCut: 3 },
  { name: 'BstBI', site: 'TTCGAA', topCut: 2, bottomCut: 4 },
  { name: 'BstEII', site: 'GGTNACC', topCut: 1, bottomCut: 6 },
  { name: 'EagI', site: 'CGGCCG', topCut: 1, bottomCut: 5 },
  { name: 'HpaI', site: 'GTTAAC', topCut: 3, bottomCut: 3 },
  { name: 'KasI', site: 'GGCGCC', topCut: 1, bottomCut: 5 },
  { name: 'MfeI', site: 'CAATTG', topCut: 1, bottomCut: 5 },
  { name: 'MscI', site: 'TGGCCA', topCut: 3, bottomCut: 3 },
  { name: 'NarI', site: 'GGCGCC', topCut: 2, bottomCut: 4 },
  { name: 'NruI', site: 'TCGCGA', topCut: 3, bottomCut: 3 },
  { name: 'NsiI', site: 'ATGCAT', topCut: 5, bottomCut: 1 },
  { name: 'PciI', site: 'ACATGT', topCut: 1, bottomCut: 5 },
  { name: 'PmlI', site: 'CACGTG', topCut: 3, bottomCut: 3 },
  { name: 'SacII', site: 'CCGCGG', topCut: 4, bottomCut: 2 },
  { name: 'SnaBI', site: 'TACGTA', topCut: 3, bottomCut: 3 },
  { name: 'SspI', site: 'AATATT', topCut: 3, bottomCut: 3 },
  { name: 'XmaI', site: 'CCCGGG', topCut: 1, bottomCut: 5 },
  { name: 'BglI', site: 'GCCNNNNNGGC', topCut: 7, bottomCut: 4 },
  { name: 'SfiI', site: 'GGCCNNNNNGGCC', topCut: 8, bottomCut: 5 },
  { name: 'DpnI', site: 'GATC', topCut: 2, bottomCut: 2 },
];

const CUSTOM_ENZYME_STORAGE_KEY = 'labflow-custom-restriction-enzymes';

export function loadCustomRestrictionEnzymes(): RestrictionEnzyme[] {
  try {
    const raw = localStorage.getItem(CUSTOM_ENZYME_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e: any) => e && typeof e.name === 'string' && typeof e.site === 'string')
      .map((e: any) => ({
        name: e.name.trim(),
        site: cleanDna(e.site),
        topCut: Number.isFinite(Number(e.topCut)) ? Number(e.topCut) : Math.floor(e.site.length / 2),
        bottomCut: Number.isFinite(Number(e.bottomCut)) ? Number(e.bottomCut) : Math.floor(e.site.length / 2),
        isTypeIIS: Boolean(e.isTypeIIS || Number(e.topCut) > e.site.length || Number(e.bottomCut) > e.site.length),
        isCustom: true,
      }));
  } catch {
    return [];
  }
}

export function saveCustomRestrictionEnzymes(enzymes: RestrictionEnzyme[]): void {
  try {
    localStorage.setItem(CUSTOM_ENZYME_STORAGE_KEY, JSON.stringify(enzymes));
  } catch {
    // Ignore quota errors
  }
}

const IUPAC_REGEX_MAP: Record<string, string> = {
  A: 'A', T: 'T', U: 'T', G: 'G', C: 'C',
  R: '[AG]', Y: '[CT]', S: '[GC]', W: '[AT]', K: '[GT]', M: '[AC]',
  B: '[CGT]', D: '[AGT]', H: '[ACT]', V: '[ACG]', N: '[ATGC]',
};

export function iupacToRegexPattern(pattern: string): string {
  return cleanDna(pattern)
    .split('')
    .map(ch => IUPAC_REGEX_MAP[ch] || ch)
    .join('');
}

export function findRestrictionSites(
  dnaSeq: string,
  isCircular: boolean,
  customEnzymes: RestrictionEnzyme[] = []
): RestrictionSiteHit[] {
  const seq = cleanDna(dnaSeq);
  const n = seq.length;
  if (n < 4) return [];

  const allEnzymes = [...BUILTIN_RESTRICTION_ENZYMES, ...customEnzymes];
  const rawHits: Omit<RestrictionSiteHit, 'cutCount'>[] = [];

  for (const enz of allEnzymes) {
    const siteLen = enz.site.length;
    if (siteLen < 3 || siteLen > n) continue;

    const searchSeq = isCircular ? seq + seq.slice(0, siteLen - 1) : seq;
    const isPalindromic = reverseComplementDna(enz.site) === enz.site;

    const overhangType: RestrictionSiteHit['overhangType'] =
      enz.topCut < enz.bottomCut
        ? "5' overhang"
        : enz.topCut > enz.bottomCut
        ? "3' overhang"
        : 'blunt';

    // Forward strand scan (advance lastIndex on zero-width lookahead to prevent infinite loops)
    const fwdRegex = new RegExp(`(?=(${iupacToRegexPattern(enz.site)}))`, 'g');
    let m: RegExpExecArray | null;
    while ((m = fwdRegex.exec(searchSeq)) !== null) {
      fwdRegex.lastIndex = m.index + 1;
      if (m.index >= n) break;
      const pos = m.index + 1; // 1-based
      const wrapCoord = (c: number) => (isCircular ? ((((c - 1) % n) + n) % n) + 1 : Math.max(1, Math.min(n, c)));
      rawHits.push({
        enzyme: enz,
        position: pos,
        cutTop: wrapCoord(pos + enz.topCut),
        cutBottom: wrapCoord(pos + enz.bottomCut),
        strand: 1,
        overhangType,
      });
    }

    // Reverse strand scan for non-palindromic enzymes (e.g. BsaI, BbsI, BsmBI, SapI, AarI)
    if (!isPalindromic) {
      const rcSite = reverseComplementDna(enz.site);
      const revRegex = new RegExp(`(?=(${iupacToRegexPattern(rcSite)}))`, 'g');
      while ((m = revRegex.exec(searchSeq)) !== null) {
        revRegex.lastIndex = m.index + 1;
        if (m.index >= n) break;
        const pos = m.index + 1;
        const wrapCoord = (c: number) => (isCircular ? ((((c - 1) % n) + n) % n) + 1 : Math.max(1, Math.min(n, c)));
        // On reverse strand, cut occurs upstream of recognition site
        const cutTop = wrapCoord(pos + siteLen - enz.bottomCut);
        const cutBottom = wrapCoord(pos + siteLen - enz.topCut);
        rawHits.push({
          enzyme: enz,
          position: pos,
          cutTop,
          cutBottom,
          strand: -1,
          overhangType,
        });
      }
    }
  }

  // Count hits per enzyme
  const counts = new Map<string, number>();
  for (const h of rawHits) {
    counts.set(h.enzyme.name, (counts.get(h.enzyme.name) || 0) + 1);
  }

  return rawHits
    .map(h => ({ ...h, cutCount: counts.get(h.enzyme.name) || 1 }))
    .sort((a, b) => a.position - b.position || a.enzyme.name.localeCompare(b.enzyme.name));
}

export function simulateRestrictionDigest(
  dnaSeq: string,
  isCircular: boolean,
  selectedEnzymeNames: string[],
  allHits: RestrictionSiteHit[]
): DigestFragment[] {
  const seq = cleanDna(dnaSeq);
  const n = seq.length;
  if (n === 0) return [];

  const chosen = allHits
    .filter(h => selectedEnzymeNames.includes(h.enzyme.name))
    .sort((a, b) => a.cutTop - b.cutTop);

  if (chosen.length === 0) {
    return [
      {
        index: 1,
        start: 1,
        end: n,
        length: n,
        leftEnzyme: isCircular ? 'Uncut (Circular)' : "5' End",
        rightEnzyme: isCircular ? 'Uncut (Circular)' : "3' End",
        sequence: seq,
      },
    ];
  }

  // Deduplicate identical cut coordinates
  const uniqueCuts: Array<{ pos: number; name: string }> = [];
  for (const h of chosen) {
    if (!uniqueCuts.length || uniqueCuts[uniqueCuts.length - 1]!.pos !== h.cutTop) {
      uniqueCuts.push({ pos: h.cutTop, name: h.enzyme.name });
    }
  }

  const fragments: DigestFragment[] = [];
  if (isCircular) {
    for (let i = 0; i < uniqueCuts.length; i++) {
      const cur = uniqueCuts[i]!;
      const next = uniqueCuts[(i + 1) % uniqueCuts.length]!;
      const start = cur.pos;
      const end = next.pos === 1 ? n : next.pos - 1;
      const fragSeq =
        cur.pos < next.pos
          ? seq.slice(cur.pos - 1, next.pos - 1)
          : seq.slice(cur.pos - 1) + seq.slice(0, next.pos - 1);
      fragments.push({
        index: i + 1,
        start,
        end,
        length: fragSeq.length,
        leftEnzyme: cur.name,
        rightEnzyme: next.name,
        sequence: fragSeq,
      });
    }
  } else {
    let prevPos = 1;
    let prevName = "5' End";
    for (let i = 0; i < uniqueCuts.length; i++) {
      const cut = uniqueCuts[i]!;
      if (cut.pos > prevPos) {
        const fragSeq = seq.slice(prevPos - 1, cut.pos - 1);
        fragments.push({
          index: fragments.length + 1,
          start: prevPos,
          end: cut.pos - 1,
          length: fragSeq.length,
          leftEnzyme: prevName,
          rightEnzyme: cut.name,
          sequence: fragSeq,
        });
        prevPos = cut.pos;
        prevName = cut.name;
      }
    }
    if (prevPos <= n) {
      const fragSeq = seq.slice(prevPos - 1);
      fragments.push({
        index: fragments.length + 1,
        start: prevPos,
        end: n,
        length: fragSeq.length,
        leftEnzyme: prevName,
        rightEnzyme: "3' End",
        sequence: fragSeq,
      });
    }
  }

  return fragments.sort((a, b) => b.length - a.length).map((f, idx) => ({ ...f, index: idx + 1 }));
}

// ─── 4. Translation, 6-Frame ORF Finder & Sequence Search ───────────────────

export const CODON_TABLE: Record<string, string> = {
  TTT: 'F', TTC: 'F', TTA: 'L', TTG: 'L',
  CTT: 'L', CTC: 'L', CTA: 'L', CTG: 'L',
  ATT: 'I', ATC: 'I', ATA: 'I', ATG: 'M',
  GTT: 'V', GTC: 'V', GTA: 'V', GTG: 'V',
  TCT: 'S', TCC: 'S', TCA: 'S', TCG: 'S',
  CCT: 'P', CCC: 'P', CCA: 'P', CCG: 'P',
  ACT: 'T', ACC: 'T', ACA: 'T', ACG: 'T',
  GCT: 'A', GCC: 'A', GCA: 'A', GCG: 'A',
  TAT: 'Y', TAC: 'Y', TAA: '*', TAG: '*',
  CAT: 'H', CAC: 'H', CAA: 'Q', CAG: 'Q',
  AAT: 'N', AAC: 'N', AAA: 'K', AAG: 'K',
  GAT: 'D', GAC: 'D', GAA: 'E', GAG: 'E',
  TGT: 'C', TGC: 'C', TGA: '*', TGG: 'W',
  CGT: 'R', CGC: 'R', CGA: 'R', CGG: 'R',
  AGT: 'S', AGC: 'S', AGA: 'R', AGG: 'R',
  GGT: 'G', GGC: 'G', GGA: 'G', GGG: 'G',
};

export function translateDna(dnaSeq: string, frame: 1 | 2 | 3 = 1): string {
  const s = cleanDna(dnaSeq).replace(/U/g, 'T');
  const offset = frame - 1;
  let aa = '';
  for (let i = offset; i + 3 <= s.length; i += 3) {
    const codon = s.slice(i, i + 3);
    aa += CODON_TABLE[codon] || 'X';
  }
  return aa;
}

export function findOrfs(
  dnaSeq: string,
  minAaLength = 50,
  isCircular = false
): OrfHit[] {
  const seq = cleanDna(dnaSeq).replace(/U/g, 'T');
  const n = seq.length;
  if (n < minAaLength * 3) return [];

  const orfs: OrfHit[] = [];

  const scanStrand = (strandSeq: string, strand: 1 | -1) => {
    const work = isCircular ? strandSeq + strandSeq.slice(0, Math.min(n, 3000)) : strandSeq;
    for (let frameIdx = 0; frameIdx < 3; frameIdx++) {
      let openStart: number | null = null;
      let protein = '';
      for (let i = frameIdx; i + 3 <= work.length; i += 3) {
        if (openStart === null && i >= n) break;
        const codon = work.slice(i, i + 3);
        const aa = CODON_TABLE[codon] || 'X';
        if (openStart === null) {
          if (codon === 'ATG') {
            openStart = i;
            protein = 'M';
          }
        } else {
          if (aa === '*') {
            const bpLen = i + 3 - openStart;
            if (protein.length >= minAaLength && bpLen <= n) {
              const start1 = strand === 1 ? (openStart % n) + 1 : n - ((i + 2) % n);
              const end1 = strand === 1 ? ((i + 2) % n) + 1 : n - (openStart % n);
              orfs.push({
                id: `orf_${strand}_${frameIdx + 1}_${start1}_${end1}`,
                frame: (strand * (frameIdx + 1)) as OrfHit['frame'],
                start: start1,
                end: end1,
                lengthBp: bpLen,
                lengthAa: protein.length,
                protein,
                strand,
              });
            }
            openStart = null;
            protein = '';
          } else {
            protein += aa;
          }
        }
      }
    }
  };

  scanStrand(seq, 1);
  scanStrand(reverseComplementDna(seq), -1);

  return orfs.sort((a, b) => b.lengthAa - a.lengthAa).slice(0, 60);
}

export interface SequenceSearchMatch {
  start: number; // 1-based
  end: number;   // 1-based
  strand: 1 | -1;
  matchedText: string;
  mode: 'nucleotide' | 'protein' | 'translated';
}

export function searchInSequence(
  seq: string,
  query: string,
  seqType: 'dna' | 'protein',
  isCircular: boolean,
  searchTranslated = false
): SequenceSearchMatch[] {
  const qRaw = (query || '').trim().toUpperCase();
  if (qRaw.length < 2 || !seq.length) return [];

  const matches: SequenceSearchMatch[] = [];
  const n = seq.length;

  if (seqType === 'protein') {
    const cleanQ = cleanProtein(qRaw);
    if (!cleanQ) return [];
    let idx = seq.indexOf(cleanQ);
    while (idx !== -1 && matches.length < 200) {
      matches.push({ start: idx + 1, end: idx + cleanQ.length, strand: 1, matchedText: cleanQ, mode: 'protein' });
      idx = seq.indexOf(cleanQ, idx + 1);
    }
    return matches;
  }

  if (searchTranslated) {
    const aaQ = cleanProtein(qRaw);
    if (!aaQ) return [];
    const scanTr = (s: string, strand: 1 | -1) => {
      for (const frame of [1, 2, 3] as const) {
        const tr = translateDna(s, frame);
        let idx = tr.indexOf(aaQ);
        while (idx !== -1 && matches.length < 100) {
          const bpStart = idx * 3 + (frame - 1);
          const bpEnd = bpStart + aaQ.length * 3 - 1;
          const start1 = strand === 1 ? bpStart + 1 : n - bpEnd;
          const end1 = strand === 1 ? bpEnd + 1 : n - bpStart;
          matches.push({ start: start1, end: end1, strand, matchedText: aaQ, mode: 'translated' });
          idx = tr.indexOf(aaQ, idx + 1);
        }
      }
    };
    scanTr(seq, 1);
    scanTr(reverseComplementDna(seq), -1);
    return matches;
  }

  const cleanQ = cleanDna(qRaw);
  if (!cleanQ || cleanQ.length > n) return [];

  const searchStr = isCircular ? seq + seq.slice(0, cleanQ.length - 1) : seq;
  const fwdRe = new RegExp(`(?=(${iupacToRegexPattern(cleanQ)}))`, 'g');
  let m: RegExpExecArray | null;
  while ((m = fwdRe.exec(searchStr)) !== null && matches.length < 200) {
    fwdRe.lastIndex = m.index + 1;
    if (m.index >= n) break;
    const start = m.index + 1;
    const end = isCircular ? (((m.index + cleanQ.length - 1) % n) + 1) : m.index + cleanQ.length;
    matches.push({ start, end, strand: 1, matchedText: m[1] || cleanQ, mode: 'nucleotide' });
  }

  const rcQ = reverseComplementDna(cleanQ);
  if (rcQ !== cleanQ) {
    const revRe = new RegExp(`(?=(${iupacToRegexPattern(rcQ)}))`, 'g');
    while ((m = revRe.exec(searchStr)) !== null && matches.length < 200) {
      revRe.lastIndex = m.index + 1;
      if (m.index >= n) break;
      const start = m.index + 1;
      const end = isCircular ? (((m.index + rcQ.length - 1) % n) + 1) : m.index + rcQ.length;
      matches.push({ start, end, strand: -1, matchedText: m[1] || rcQ, mode: 'nucleotide' });
    }
  }

  return matches.sort((a, b) => a.start - b.start);
}

// ─── 5. Common Parts Auto-Annotation ────────────────────────────────────────

const COMMON_DNA_PARTS: Array<{
  name: string;
  type: AnnotationType;
  color: string;
  motif: string;
  notes: string;
}> = [
  { name: 'T7 promoter', type: 'promoter', color: '#F59E0B', motif: 'TAATACGACTCACTATAGG', notes: 'Bacteriophage T7 RNA polymerase promoter' },
  { name: 'SP6 promoter', type: 'promoter', color: '#F59E0B', motif: 'ATTTAGGTGACACTATAG', notes: 'SP6 RNA polymerase promoter' },
  { name: 'T3 promoter', type: 'promoter', color: '#F59E0B', motif: 'AATTAACCCTCACTAAAGG', notes: 'T3 RNA polymerase promoter' },
  { name: 'lac operator', type: 'promoter', color: '#D97706', motif: 'AATTGTGAGCGGATAACAATT', notes: 'lac repressor binding site' },
  { name: 'M13 Forward (-20)', type: 'primer', color: '#06B6D4', motif: 'GTAAAACGACGGCCAGT', notes: 'Universal M13 sequencing primer site' },
  { name: 'M13 Reverse', type: 'primer', color: '#06B6D4', motif: 'CAGGAAACAGCTATGAC', notes: 'Universal M13 reverse sequencing primer site' },
  { name: 'Kozak consensus', type: 'utr', color: '#6366F1', motif: 'GCCACCATGG', notes: 'Eukaryotic translation initiation Kozak sequence' },
  { name: 'His6-tag', type: 'tag', color: '#EC4899', motif: 'CATCACCATCACCATCAC', notes: '6xHistidine affinity purification tag' },
  { name: 'His6-tag (alt)', type: 'tag', color: '#EC4899', motif: 'CACCACCACCACCACCAC', notes: '6xHistidine affinity purification tag' },
  { name: 'FLAG-tag', type: 'tag', color: '#EC4899', motif: 'GATTACAAGGATGACGACGATAAG', notes: 'DYKDDDDK epitope tag' },
  { name: 'HA-tag', type: 'tag', color: '#EC4899', motif: 'TACCCATACGATGTTCCAGATTACGCT', notes: 'YPYDVPDYA hemagglutinin epitope tag' },
  { name: 'Myc-tag', type: 'tag', color: '#EC4899', motif: 'GAACAAAAACTCATCTCAGAAGAGGATCTG', notes: 'EQKLISEEDL c-Myc tag' },
  { name: 'TEV cleavage site', type: 'tag', color: '#F472B6', motif: 'GAAAACCTGTATTTTCAGAGC', notes: 'ENLYFQS TEV protease recognition site' },
  { name: 'SV40 NLS', type: 'tag', color: '#A855F7', motif: 'CCAAAGAAGAAGCGTAAGGTT', notes: 'PKKKRKV nuclear localization signal' },
  { name: 'NOS terminator core', type: 'terminator', color: '#EF4444', motif: 'GATCGTTCAAACATTTGGCAATAAAGTTTCTTAAG', notes: 'Agrobacterium NOS terminator 5′ region' },
  { name: 'ColE1 / pUC ori core', type: 'ori', color: '#8B5CF6', motif: 'TTGAGATCCTTTTTTTCTGCGCGTAATCTGCTGCTTGCAAAC', notes: 'Bacterial high-copy origin region' },
  { name: 'AmpR (bla) core', type: 'resistance', color: '#10B981', motif: 'ATGAGTATTCAACATTTCCGTGTCGCCCTTATTCCC', notes: 'Beta-lactamase N-terminal region' },
  { name: 'KanR (nptII) core', type: 'resistance', color: '#10B981', motif: 'ATGATTGAACAAGATGGATTGCACGCAGGTTCTCCG', notes: 'Neomycin/Kanamycin phosphotransferase' },
  { name: 'HygR (hptII) core', type: 'resistance', color: '#10B981', motif: 'ATGAAAAAGCCTGAACTCACCGCGACGTCTGTCGAG', notes: 'Hygromycin B phosphotransferase' },
  { name: 'EGFP start', type: 'cds', color: '#10B981', motif: 'ATGGTGAGCAAGGGCGAGGAGCTGTTCACC', notes: 'EGFP N-terminal coding region' },
  { name: 'mCherry start', type: 'cds', color: '#F43F5E', motif: 'ATGGTGAGCAAGGGCGAGGAGGATAACATG', notes: 'mCherry N-terminal coding region' },
];

export function autoAnnotateDna(
  dnaSeq: string,
  isCircular: boolean,
  existingAnnotations: SeqAnnotation[]
): SeqAnnotation[] {
  const seq = cleanDna(dnaSeq);
  const found: SeqAnnotation[] = [];
  const existsKey = new Set(existingAnnotations.map(a => `${a.name}:${a.start}:${a.end}`));

  for (const part of COMMON_DNA_PARTS) {
    const hits = searchInSequence(seq, part.motif, 'dna', isCircular, false);
    for (const h of hits) {
      const key = `${part.name}:${h.start}:${h.end}`;
      if (existsKey.has(key)) continue;
      existsKey.add(key);
      found.push({
        id: `auto_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: part.name,
        type: part.type,
        start: h.start,
        end: h.end,
        strand: h.strand,
        color: part.color,
        notes: part.notes,
      });
    }
  }
  return found;
}

// ─── 6. Primer Binding Mapper & Virtual PCR ─────────────────────────────────

export function mapPrimersToDna(
  dnaSeq: string,
  isCircular: boolean,
  primers: SeqPrimer[],
  maxMismatches = 2
): PrimerBindingHit[] {
  const seq = cleanDna(dnaSeq);
  const n = seq.length;
  if (n < 12 || primers.length === 0) return [];

  const hits: PrimerBindingHit[] = [];

  for (const primer of primers) {
    const raw = cleanDna(primer.bindingSequence || primer.sequence);
    if (raw.length < 12) continue;

    // Anchor on the 3' binding region (at least 15bp, up to full length)
    const bindCandidate = raw.length > 26 ? raw.slice(-22) : raw;
    const mLen = bindCandidate.length;
    if (mLen > n) continue;

    const searchSeq = isCircular ? seq + seq.slice(0, mLen - 1) : seq;

    const scanTemplate = (target: string, strand: 1 | -1) => {
      for (let i = 0; i <= searchSeq.length - mLen; i++) {
        if (i >= n) break;
        let mm = 0;
        // Require 3' terminal 3 bases to match for productive extension
        let terminalFail = false;
        for (let j = 0; j < mLen; j++) {
          if (searchSeq[i + j] !== target[j]) {
            mm++;
            const distFrom3Prime = strand === 1 ? mLen - 1 - j : j;
            if (distFrom3Prime < 2) {
              terminalFail = true;
              break;
            }
            if (mm > maxMismatches) break;
          }
        }
        if (!terminalFail && mm <= maxMismatches) {
          const start = i + 1;
          const end = isCircular ? (((i + mLen - 1) % n) + 1) : i + mLen;
          hits.push({
            primer,
            start,
            end,
            strand,
            matchedLength: mLen,
            mismatches: mm,
            bindingTm: calcNearestNeighborTm(bindCandidate),
          });
        }
      }
    };

    scanTemplate(bindCandidate, 1);
    scanTemplate(reverseComplementDna(bindCandidate), -1);
  }

  return hits.sort((a, b) => a.start - b.start);
}

export interface VirtualPcrProduct {
  forward: PrimerBindingHit;
  reverse: PrimerBindingHit;
  ampliconSequence: string;
  length: number;
  recommendedTa: number;
  heterodimer: ReturnType<typeof checkHeterodimerRisk>;
}

export function simulateVirtualPcr(
  dnaSeq: string,
  isCircular: boolean,
  fwdHit: PrimerBindingHit,
  revHit: PrimerBindingHit
): VirtualPcrProduct | null {
  const seq = cleanDna(dnaSeq);
  const n = seq.length;
  if (!n) return null;

  // Forward binds 5'->3' on top strand, Reverse binds 3'<-5' on bottom strand
  const start = fwdHit.start;
  const end = revHit.end;
  if (!isCircular && start >= end) return null;

  const coreTemplate = extractSubsequence(seq, start, end, isCircular);
  const fwdOverhang = cleanDna(fwdHit.primer.overhang || '');
  const revOverhang = cleanDna(revHit.primer.overhang || '');
  const ampliconSequence =
    fwdOverhang +
    coreTemplate +
    (revOverhang ? reverseComplementDna(revOverhang) : '');

  const minTm = Math.min(fwdHit.bindingTm, revHit.bindingTm);
  const recommendedTa = Number(Math.max(45, minTm - 3).toFixed(1));
  const heterodimer = checkHeterodimerRisk(fwdHit.primer.sequence, revHit.primer.sequence);

  return {
    forward: fwdHit,
    reverse: revHit,
    ampliconSequence,
    length: ampliconSequence.length,
    recommendedTa,
    heterodimer,
  };
}

// ─── 7. in silico Cloning (Restriction / Gibson / Golden Gate BsaI & BbsI) ──

export interface CloningSimulationResult {
  sequence: string;
  length: number;
  annotations: SeqAnnotation[];
  summary: string;
}

export function simulateCloning(params: {
  method: 'restriction' | 'gibson' | 'golden_gate_bsai' | 'golden_gate_bbsi' | 'golden_gate_bsmbi';
  vectorSeq: string;
  vectorAnnotations: SeqAnnotation[];
  vectorCircular: boolean;
  insertSeq: string;
  insertAnnotations: SeqAnnotation[];
  enzyme1?: string;
  enzyme2?: string;
  customEnzymes?: RestrictionEnzyme[];
}): { ok: true; result: CloningSimulationResult } | { ok: false; error: string } {
  const vSeq = cleanDna(params.vectorSeq);
  const iSeq = cleanDna(params.insertSeq);
  if (vSeq.length < 20 || iSeq.length < 10) {
    return { ok: false, error: 'ベクターとインサートの塩基配列が短すぎます' };
  }

  const shiftAnnotations = (
    anns: SeqAnnotation[],
    sliceStart: number,
    sliceLen: number,
    destOffset: number
  ): SeqAnnotation[] => {
    const out: SeqAnnotation[] = [];
    for (const a of anns) {
      if (a.start >= sliceStart && a.end < sliceStart + sliceLen && a.start <= a.end) {
        out.push({
          ...a,
          id: `cln_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          start: a.start - sliceStart + 1 + destOffset,
          end: a.end - sliceStart + 1 + destOffset,
        });
      }
    }
    return out;
  };

  if (params.method === 'gibson') {
    // Search for >= 15bp homologous overlap at 5' and 3' ends of insert against vector
    const armLen = Math.min(25, Math.floor(iSeq.length / 4));
    const leftArm = iSeq.slice(0, armLen);
    const rightArm = iSeq.slice(-armLen);
    const leftIdx = vSeq.indexOf(leftArm);
    const rightIdx = vSeq.indexOf(rightArm);

    if (leftIdx !== -1 && rightIdx !== -1 && leftIdx !== rightIdx) {
      let backbone = '';
      if (rightIdx > leftIdx) {
        backbone = vSeq.slice(rightIdx + armLen) + vSeq.slice(0, leftIdx);
      } else {
        backbone = vSeq.slice(rightIdx + armLen, leftIdx);
      }
      const assembled = backbone + iSeq;
      const insAnns = shiftAnnotations(params.insertAnnotations, 1, iSeq.length, backbone.length);
      return {
        ok: true,
        result: {
          sequence: assembled,
          length: assembled.length,
          annotations: [
            ...insAnns,
            {
              id: `cln_ins_${Date.now()}`,
              name: 'Cloned Insert (Gibson)',
              type: 'cds',
              start: backbone.length + 1,
              end: assembled.length,
              strand: 1,
              color: '#10B981',
              notes: `Gibson Assembly (${armLen}bp homology arms matched)`,
            },
          ],
          summary: `Gibson Assembly 成功: ${armLen} bp の両端ホモロジーアームを検出し、計 ${assembled.length.toLocaleString()} bp の環状プラスミドを構築しました。`,
        },
      };
    }

    // Fallback: direct seamless assembly at vector linearization end
    const assembled = vSeq + iSeq;
    const vecAnns = shiftAnnotations(params.vectorAnnotations, 1, vSeq.length, 0);
    const insAnns = shiftAnnotations(params.insertAnnotations, 1, iSeq.length, vSeq.length);
    return {
      ok: true,
      result: {
        sequence: assembled,
        length: assembled.length,
        annotations: [
          ...vecAnns,
          ...insAnns,
          {
            id: `cln_ins_${Date.now()}`,
            name: 'Inserted Fragment (Gibson)',
            type: 'cds',
            start: vSeq.length + 1,
            end: assembled.length,
            strand: 1,
            color: '#10B981',
            notes: 'Seamless end-to-end Gibson assembly (no internal overlap found; joined at linearized ends)',
          },
        ],
        summary: `ホモロジー重複なしのため直鎖末端連結として Gibson Assembly をシミュレートしました（全長 ${assembled.length.toLocaleString()} bp）。`,
      },
    };
  }

  // Restriction or Golden Gate (BsaI / BbsI / BsmBI)
  const targetEnz1 =
    params.method === 'golden_gate_bsai'
      ? 'BsaI'
      : params.method === 'golden_gate_bbsi'
      ? 'BbsI'
      : params.method === 'golden_gate_bsmbi'
      ? 'BsmBI'
      : params.enzyme1 || 'EcoRI';
  const targetEnz2 =
    params.method.startsWith('golden_gate') ? targetEnz1 : params.enzyme2 || targetEnz1;

  const vHits = findRestrictionSites(vSeq, params.vectorCircular, params.customEnzymes || []);
  const iHits = findRestrictionSites(iSeq, false, params.customEnzymes || []);

  const vCuts = vHits
    .filter(h => h.enzyme.name === targetEnz1 || h.enzyme.name === targetEnz2)
    .sort((a, b) => a.cutTop - b.cutTop);

  if (vCuts.length === 0) {
    return { ok: false, error: `ベクターに指定酵素 (${targetEnz1}${targetEnz2 !== targetEnz1 ? ` / ${targetEnz2}` : ''}) の切断サイトが見つかりません` };
  }

  // Extract vector backbone (largest fragment when 2+ cuts, or linearized vector when 1 cut)
  const vFrags = simulateRestrictionDigest(vSeq, params.vectorCircular, [targetEnz1, targetEnz2], vHits);
  const backboneFrag = vFrags[0]!; // largest fragment

  // For insert: if insert contains matching sites, excise internal fragment; otherwise use full insert
  const iCuts = iHits
    .filter(h => h.enzyme.name === targetEnz1 || h.enzyme.name === targetEnz2)
    .sort((a, b) => a.cutTop - b.cutTop);

  let insertCore = iSeq;
  let insertStartOffset = 1;
  if (iCuts.length >= 2) {
    const firstCut = iCuts[0]!.cutTop;
    const lastCut = iCuts[iCuts.length - 1]!.cutTop;
    if (lastCut > firstCut) {
      insertCore = iSeq.slice(firstCut - 1, lastCut - 1);
      insertStartOffset = firstCut;
    }
  }

  const assembled = backboneFrag.sequence + insertCore;
  const vecAnns = shiftAnnotations(params.vectorAnnotations, backboneFrag.start, backboneFrag.length, 0);
  const insAnns = shiftAnnotations(params.insertAnnotations, insertStartOffset, insertCore.length, backboneFrag.length);

  return {
    ok: true,
    result: {
      sequence: assembled,
      length: assembled.length,
      annotations: [
        ...vecAnns,
        ...insAnns,
        {
          id: `cln_ins_${Date.now()}`,
          name: `Cloned Insert (${targetEnz1}${targetEnz2 !== targetEnz1 ? '/' + targetEnz2 : ''})`,
          type: 'cds',
          start: backboneFrag.length + 1,
          end: assembled.length,
          strand: 1,
          color: '#0EA5E9',
          notes: `Vector backbone ${backboneFrag.length} bp + Insert ${insertCore.length} bp`,
        },
      ],
      summary: `${
        params.method.startsWith('golden_gate') ? `Golden Gate (${targetEnz1})` : `制限酵素ライゲーション (${targetEnz1}${targetEnz2 !== targetEnz1 ? ` + ${targetEnz2}` : ''})`
      } 完了: ベクター主鎖 ${backboneFrag.length.toLocaleString()} bp + インサート ${insertCore.length.toLocaleString()} bp → 計 ${assembled.length.toLocaleString()} bp`,
    },
  };
}

// ─── 8. GenBank / FASTA Import & Export ─────────────────────────────────────

export interface ParsedSequenceRecord {
  name: string;
  description: string;
  seq_type: 'dna' | 'protein';
  topology: 'linear' | 'circular';
  sequence: string;
  annotations: SeqAnnotation[];
}

function parseSingleGenBankRecord(recordText: string, fallbackName: string): ParsedSequenceRecord | null {
  const trimmed = recordText.trim();
  if (!/^LOCUS\s+/m.test(trimmed)) return null;

  const locusLine = trimmed.match(/^LOCUS\s+.+$/m)?.[0] || '';
  const locusNameMatch = locusLine.match(/^LOCUS\s+(\S+)/i);
  const rawName = locusNameMatch?.[1] || fallbackName;
  const name = rawName === 'Exported' || rawName === 'Synthetic' ? fallbackName : rawName;
  const topology: 'linear' | 'circular' = /\bcircular\b/i.test(locusLine) ? 'circular' : 'linear';

  const defMatch = trimmed.match(/^DEFINITION\s+([\s\S]*?)(?=^\S|\n[A-Z]{2,})/m);
  const description = defMatch?.[1]?.replace(/\s+/g, ' ').trim() || '';

  const originMatch = trimmed.match(/ORIGIN([\s\S]*?)(\/\/|$)/);
  const seq = cleanDna(originMatch?.[1] || '');
  if (!seq.length) return null;

  // Parse FEATURES table (supports SnapGene / Addgene / Benchling / NCBI GenBank formats)
  const annotations: SeqAnnotation[] = [];
  const featuresMatch = trimmed.match(/FEATURES\s+Location\/Qualifiers([\s\S]*?)ORIGIN/);
  if (featuresMatch?.[1]) {
    const lines = featuresMatch[1].split(/\r?\n/);
    let curType = '';
    let curLoc = '';
    let curLabel = '';
    let curNote = '';
    let curColor = '';
    let readingLocation = false;

    const mapGbType = (gbType: string, label: string): { type: AnnotationType; color: string } => {
      const lower = gbType.toLowerCase();
      const lName = label.toLowerCase();
      if (lower.includes('promoter') || lName.includes('promoter')) return { type: 'promoter', color: '#F59E0B' };
      if (lName.includes('ampr') || lName.includes('kanr') || lName.includes('hygr') || lName.includes('cmr') || lName.includes('puror') || lName.includes('specr') || lName.includes('resistance')) {
        return { type: 'resistance', color: '#10B981' };
      }
      if (lower === 'cds' || lower === 'gene') return { type: 'cds', color: '#0EA5E9' };
      if (lower.includes('terminator') || lower.includes('polya')) return { type: 'terminator', color: '#EF4444' };
      if (lower.includes('rep_origin') || lower.includes('ori')) return { type: 'ori', color: '#8B5CF6' };
      if (lower.includes('primer')) return { type: 'primer', color: '#06B6D4' };
      if (lower.includes('utr') || lower.includes('regulatory') || lower.includes('enhancer') || lower.includes('ltr')) {
        return { type: 'utr', color: '#6366F1' };
      }
      if (lName.includes('tag') || lName.includes('his') || lName.includes('flag') || lName.includes('nls') || lName.includes('linker')) {
        return { type: 'tag', color: '#EC4899' };
      }
      return { type: 'misc', color: '#14B8A6' };
    };

    const flushFeat = () => {
      if (!curType || curType === 'source' || !curLoc) return;
      const strand: 1 | -1 = curLoc.includes('complement(') ? -1 : 1;
      // Extract all coordinate ranges (handles join(), complement(join()), <, >, circular wrap)
      const pairs: Array<{ s: number; e: number }> = [];
      const rangeRe = /<?(\d+)\.\.>?(\d+)/g;
      let rm: RegExpExecArray | null;
      while ((rm = rangeRe.exec(curLoc)) !== null) {
        pairs.push({ s: parseInt(rm[1]!, 10), e: parseInt(rm[2]!, 10) });
      }
      if (pairs.length === 0) {
        const single = curLoc.match(/(\d+)/);
        if (!single) return;
        const p = parseInt(single[1]!, 10);
        pairs.push({ s: p, e: p });
      }
      const start = pairs[0]!.s;
      const end = pairs[pairs.length - 1]!.e;
      const label = curLabel || curType;
      const mapped = mapGbType(curType, label);
      const validHex = /^#[0-9a-fA-F]{6}$/.test(curColor) ? curColor : mapped.color;
      annotations.push({
        id: `gb_${annotations.length + 1}_${start}_${end}`,
        name: label,
        type: mapped.type,
        start: Math.max(1, Math.min(seq.length, start)),
        end: Math.max(1, Math.min(seq.length, end)),
        strand,
        color: validHex,
        notes: curNote || undefined,
      });
    };

    for (const line of lines) {
      const featHeader = line.match(/^\s{5}(\S+)\s+(\S.*)$/);
      if (featHeader) {
        flushFeat();
        curType = featHeader[1]!;
        curLoc = featHeader[2]!.trim();
        curLabel = '';
        curNote = '';
        curColor = '';
        readingLocation = curLoc.includes('(') && !curLoc.endsWith(')');
      } else if (curType) {
        const trimmedLine = line.trim();
        if (readingLocation && !trimmedLine.startsWith('/')) {
          curLoc += trimmedLine;
          if (trimmedLine.includes(')')) readingLocation = false;
          continue;
        }
        readingLocation = false;
        const labelQuoted = trimmedLine.match(/^\/(?:label|gene|product)="([^"]+)"/);
        const labelUnquoted = trimmedLine.match(/^\/(?:label|gene|product)=([^"\s][^"]*)$/);
        if (labelQuoted && !curLabel) curLabel = labelQuoted[1]!.trim();
        else if (labelUnquoted && !curLabel) curLabel = labelUnquoted[1]!.trim();

        const noteMatch = trimmedLine.match(/^\/note="([^"]+)"/);
        if (noteMatch && !curNote) curNote = noteMatch[1]!.trim();

        const colorMatch = trimmedLine.match(/^\/(?:ApEinfo_fwdcolor|color)="?(#[0-9a-fA-F]{6})"?/);
        if (colorMatch && !curColor) curColor = colorMatch[1]!;
      }
    }
    flushFeat();
  }

  return { name, description, seq_type: 'dna', topology, sequence: seq, annotations };
}

/**
 * Parses GenBank (.gb/.gbk, single or multi-record) or FASTA (.fa/.fasta, single or multi-entry)
 * or plain DNA/protein text into one or more sequence records.
 */
export function parseSequenceFileMulti(
  content: string,
  fileName = 'Imported Sequence'
): ParsedSequenceRecord[] {
  const trimmed = (content || '').trim();
  if (!trimmed) return [];
  const baseName = fileName.replace(/\.(gb|gbk|genbank|fa|fasta|fna|faa|txt|seq)$/i, '');

  // 1. GenBank format (supports multiple records separated by //)
  if (/^LOCUS\s+/m.test(trimmed)) {
    const rawRecords = trimmed
      .split(/\n\/\/(?:\s*\n|$)/)
      .map(r => r.trim())
      .filter(r => /^LOCUS\s+/m.test(r));
    const results: ParsedSequenceRecord[] = [];
    rawRecords.forEach((rec, idx) => {
      const parsed = parseSingleGenBankRecord(
        rec,
        rawRecords.length > 1 ? `${baseName}_${idx + 1}` : baseName
      );
      if (parsed) results.push(parsed);
    });
    return results;
  }

  // 2. FASTA format (supports multi-FASTA files)
  if (trimmed.startsWith('>')) {
    const entries = trimmed.split(/(?=^>)/m).filter(e => e.trim().startsWith('>'));
    const results: ParsedSequenceRecord[] = [];
    for (const entry of entries) {
      const firstNewline = entry.indexOf('\n');
      const header = (firstNewline === -1 ? entry.slice(1) : entry.slice(1, firstNewline)).trim();
      const parts = header.split(/\s+/);
      const name = parts[0] || baseName;
      const description = parts.slice(1).join(' ');
      const rawSeq = firstNewline === -1 ? '' : entry.slice(firstNewline + 1);
      const lettersOnly = rawSeq.toUpperCase().replace(/[^A-Z*]/g, '');
      if (!lettersOnly) continue;
      const dnaChars = lettersOnly.replace(/[^ATGCNU]/g, '').length;
      const isProtein = dnaChars / lettersOnly.length < 0.82;
      results.push({
        name,
        description,
        seq_type: isProtein ? 'protein' : 'dna',
        topology: 'linear',
        sequence: isProtein ? cleanProtein(lettersOnly) : cleanDna(lettersOnly),
        annotations: [],
      });
    }
    return results;
  }

  // 3. Plain sequence text
  const lettersOnly = trimmed.toUpperCase().replace(/[^A-Z*]/g, '');
  if (!lettersOnly) return [];
  const dnaChars = lettersOnly.replace(/[^ATGCNU]/g, '').length;
  const isProtein = dnaChars / lettersOnly.length < 0.82;
  return [
    {
      name: baseName,
      description: '',
      seq_type: isProtein ? 'protein' : 'dna',
      topology: 'linear',
      sequence: isProtein ? cleanProtein(lettersOnly) : cleanDna(lettersOnly),
      annotations: [],
    },
  ];
}

export function parseSequenceFileText(
  content: string,
  fileName = 'Imported Sequence'
): ParsedSequenceRecord {
  const list = parseSequenceFileMulti(content, fileName);
  if (list.length > 0) return list[0]!;
  return {
    name: fileName.replace(/\.(gb|gbk|genbank|fa|fasta|fna|faa|txt|seq)$/i, ''),
    description: '',
    seq_type: 'dna',
    topology: 'linear',
    sequence: '',
    annotations: [],
  };
}

export function exportToFasta(name: string, description: string, sequence: string): string {
  const header = `>${name.replace(/\s+/g, '_')}${description ? ' ' + description : ''}`;
  const lines: string[] = [header];
  for (let i = 0; i < sequence.length; i += 70) {
    lines.push(sequence.slice(i, i + 70));
  }
  return lines.join('\n') + '\n';
}

export function exportToGenBank(seqObj: {
  name: string;
  description: string;
  topology: 'linear' | 'circular';
  sequence: string;
  annotations: SeqAnnotation[];
}): string {
  const seq = cleanDna(seqObj.sequence).toLowerCase();
  const locusName = (seqObj.name || 'LabFlow_Seq').replace(/\s+/g, '_').slice(0, 24);
  const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-').toUpperCase();

  const lines: string[] = [
    `LOCUS       ${locusName.padEnd(24)} ${String(seq.length).padStart(7)} bp    DNA     ${seqObj.topology.padEnd(8)} UNA ${dateStr}`,
    `DEFINITION  ${seqObj.description || seqObj.name}`,
    `ACCESSION   ${locusName}`,
    `FEATURES             Location/Qualifiers`,
    `     source          1..${seq.length}`,
    `                     /label="source"`,
  ];

  for (const ann of seqObj.annotations) {
    const gbType =
      ann.type === 'cds'
        ? 'CDS'
        : ann.type === 'promoter'
        ? 'promoter'
        : ann.type === 'terminator'
        ? 'terminator'
        : ann.type === 'ori'
        ? 'rep_origin'
        : ann.type === 'primer'
        ? 'primer_bind'
        : 'misc_feature';
    const locCore = `${ann.start}..${ann.end}`;
    const loc = ann.strand === -1 ? `complement(${locCore})` : locCore;
    lines.push(`     ${gbType.padEnd(15)} ${loc}`);
    lines.push(`                     /label="${ann.name.replace(/"/g, "'")}"`);
    if (ann.notes) {
      lines.push(`                     /note="${ann.notes.replace(/"/g, "'")}"`);
    }
  }

  lines.push('ORIGIN');
  for (let i = 0; i < seq.length; i += 60) {
    const chunk = seq.slice(i, i + 60);
    const groups: string[] = [];
    for (let j = 0; j < chunk.length; j += 10) {
      groups.push(chunk.slice(j, j + 10));
    }
    lines.push(`${String(i + 1).padStart(9)} ${groups.join(' ')}`);
  }
  lines.push('//');
  return lines.join('\n') + '\n';
}

// ─── 9. Sanger Sequencing ABIF (.ab1) Binary Parser ─────────────────────────

export function parseAb1ArrayBuffer(buffer: ArrayBuffer, fileName: string): Ab1TraceData {
  const view = new DataView(buffer);
  if (buffer.byteLength < 128) {
    throw new Error('有効な .ab1 (ABIF) ファイルではありません');
  }
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  );
  if (magic !== 'ABIF') {
    throw new Error(`ABIFヘッダが見つかりません (検出: "${magic}")`);
  }

  // Root directory record starts at offset 6
  const numElements = view.getInt32(18, false);
  const dataOffset = view.getInt32(26, false);

  interface DirEntry {
    tag: string;
    num: number;
    elemType: number;
    elemSize: number;
    numElems: number;
    dataSize: number;
    dataOffset: number;
  }

  const entries: DirEntry[] = [];
  for (let i = 0; i < numElements; i++) {
    const off = dataOffset + i * 28;
    if (off + 28 > buffer.byteLength) break;
    const tag = String.fromCharCode(
      view.getUint8(off),
      view.getUint8(off + 1),
      view.getUint8(off + 2),
      view.getUint8(off + 3)
    );
    const num = view.getInt32(off + 4, false);
    const elemType = view.getInt16(off + 8, false);
    const elemSize = view.getInt16(off + 10, false);
    const numElems = view.getInt32(off + 12, false);
    const dataSize = view.getInt32(off + 16, false);
    const dOff = dataSize <= 4 ? off + 20 : view.getInt32(off + 20, false);
    entries.push({ tag, num, elemType, elemSize, numElems, dataSize, dataOffset: dOff });
  }

  const findEntry = (tag: string, num: number) =>
    entries.find(e => e.tag === tag && e.num === num);

  const readUint8Array = (entry?: DirEntry): number[] => {
    if (!entry) return [];
    const arr: number[] = [];
    for (let i = 0; i < entry.numElems && entry.dataOffset + i < buffer.byteLength; i++) {
      arr.push(view.getUint8(entry.dataOffset + i));
    }
    return arr;
  };

  const readInt16Array = (entry?: DirEntry): number[] => {
    if (!entry) return [];
    const arr: number[] = [];
    for (let i = 0; i < entry.numElems && entry.dataOffset + i * 2 + 1 < buffer.byteLength; i++) {
      arr.push(view.getInt16(entry.dataOffset + i * 2, false));
    }
    return arr;
  };

  // Base calls (PBAS 2 = user-edited, PBAS 1 = machine-called)
  const pbasEntry = findEntry('PBAS', 2) || findEntry('PBAS', 1);
  const pbasBytes = readUint8Array(pbasEntry);
  const sequence = pbasBytes.map(b => String.fromCharCode(b)).join('').toUpperCase().replace(/[^ATGCN]/g, 'N');

  // Phred quality values (PCON 2 or PCON 1)
  const pconEntry = findEntry('PCON', 2) || findEntry('PCON', 1);
  const qualities = readUint8Array(pconEntry);

  // Peak locations (PLOC 2 or PLOC 1)
  const plocEntry = findEntry('PLOC', 2) || findEntry('PLOC', 1);
  const peakLocations = readInt16Array(plocEntry);

  // Filter wheel order (FWO_ 1), defaults to GATC
  const fwoEntry = findEntry('FWO_', 1);
  const fwoOrder = fwoEntry
    ? readUint8Array(fwoEntry).map(b => String.fromCharCode(b)).join('')
    : 'GATC';

  // Analyzed trace channels are DATA 9, 10, 11, 12
  const channels: Ab1TraceData['channels'] = { A: [], C: [], G: [], T: [] };
  for (let i = 0; i < 4; i++) {
    const base = (fwoOrder[i] || 'GATC'[i]!) as 'A' | 'C' | 'G' | 'T';
    const trace = readInt16Array(findEntry('DATA', 9 + i));
    if (base in channels) {
      channels[base] = trace;
    }
  }

  const averageQuality =
    qualities.length > 0
      ? Number((qualities.reduce((acc, q) => acc + q, 0) / qualities.length).toFixed(1))
      : 0;

  return {
    fileName,
    sequence,
    qualities,
    peakLocations,
    channels,
    averageQuality,
  };
}

// ─── 10. Pairwise Sequence Alignment (Local Smith-Waterman for Sanger/DNA/Protein) ──

function runLocalAlignment(ref: string, query: string): {
  alignedRef: string;
  alignedQuery: string;
  midline: string;
  score: number;
  refStart: number;
  refEnd: number;
  matches: number;
  mismatches: number;
  gaps: number;
  diffs: AlignmentDiff[];
} {
  // Cap lengths to keep browser instantaneous
  const r = ref.slice(0, 6000);
  const q = query.slice(0, 2200);
  const m = r.length;
  const n = q.length;

  const MATCH = 2;
  const MISMATCH = -1;
  const GAP = -2;

  // Use flat Int16Array for high speed & low memory
  const width = n + 1;
  const H = new Int16Array((m + 1) * width);
  const trace = new Uint8Array((m + 1) * width); // 0=stop, 1=diag, 2=up(del), 3=left(ins)

  let maxScore = 0;
  let maxI = 0;
  let maxJ = 0;

  for (let i = 1; i <= m; i++) {
    const rChar = r[i - 1]!;
    const rowOff = i * width;
    const prevOff = (i - 1) * width;
    for (let j = 1; j <= n; j++) {
      const diag = H[prevOff + j - 1]! + (rChar === q[j - 1]! ? MATCH : MISMATCH);
      const up = H[prevOff + j]! + GAP;
      const left = H[rowOff + j - 1]! + GAP;

      let best = 0;
      let dir = 0;
      if (diag > best) { best = diag; dir = 1; }
      if (up > best) { best = up; dir = 2; }
      if (left > best) { best = left; dir = 3; }

      H[rowOff + j] = best;
      trace[rowOff + j] = dir;

      if (best > maxScore) {
        maxScore = best;
        maxI = i;
        maxJ = j;
      }
    }
  }

  let i = maxI;
  let j = maxJ;
  const aRef: string[] = [];
  const aQuery: string[] = [];
  const mid: string[] = [];
  const rawDiffs: AlignmentDiff[] = [];
  let matches = 0;
  let mismatches = 0;
  let gaps = 0;

  while (i > 0 && j > 0) {
    const dir = trace[i * width + j]!;
    if (dir === 0) break;
    if (dir === 1) {
      const rc = r[i - 1]!;
      const qc = q[j - 1]!;
      aRef.push(rc);
      aQuery.push(qc);
      if (rc === qc) {
        mid.push('|');
        matches++;
      } else {
        mid.push('.');
        mismatches++;
        rawDiffs.push({ type: 'mismatch', refPos: i, queryPos: j, refBase: rc, queryBase: qc });
      }
      i--;
      j--;
    } else if (dir === 2) {
      const rc = r[i - 1]!;
      aRef.push(rc);
      aQuery.push('-');
      mid.push(' ');
      gaps++;
      rawDiffs.push({ type: 'deletion', refPos: i, queryPos: j, refBase: rc, queryBase: '-' });
      i--;
    } else {
      const qc = q[j - 1]!;
      aRef.push('-');
      aQuery.push(qc);
      mid.push(' ');
      gaps++;
      rawDiffs.push({ type: 'insertion', refPos: i, queryPos: j, refBase: '-', queryBase: qc });
      j--;
    }
  }

  aRef.reverse();
  aQuery.reverse();
  mid.reverse();
  rawDiffs.reverse();

  return {
    alignedRef: aRef.join(''),
    alignedQuery: aQuery.join(''),
    midline: mid.join(''),
    score: maxScore,
    refStart: i + 1,
    refEnd: maxI,
    matches,
    mismatches,
    gaps,
    diffs: rawDiffs,
  };
}

export function alignPairwise(
  refSeq: string,
  querySeq: string,
  seqType: 'dna' | 'protein'
): AlignmentResult {
  const cleanRef = seqType === 'protein' ? cleanProtein(refSeq) : cleanDna(refSeq);
  const cleanQuery = seqType === 'protein' ? cleanProtein(querySeq) : cleanDna(querySeq);

  if (!cleanRef || !cleanQuery) {
    return {
      alignedRef: '',
      alignedQuery: '',
      midline: '',
      identityPercent: 0,
      matches: 0,
      mismatches: 0,
      gaps: 0,
      length: 0,
      refStart: 0,
      refEnd: 0,
      usedReverseComplement: false,
      diffs: [],
    };
  }

  const fwd = runLocalAlignment(cleanRef, cleanQuery);
  let best = fwd;
  let usedRC = false;

  if (seqType === 'dna') {
    const rev = runLocalAlignment(cleanRef, reverseComplementDna(cleanQuery));
    if (rev.score > fwd.score) {
      best = rev;
      usedRC = true;
    }
  }

  const length = best.alignedRef.length;
  const identityPercent = length > 0 ? Number(((best.matches / length) * 100).toFixed(1)) : 0;

  return {
    alignedRef: best.alignedRef,
    alignedQuery: best.alignedQuery,
    midline: best.midline,
    identityPercent,
    matches: best.matches,
    mismatches: best.mismatches,
    gaps: best.gaps,
    length,
    refStart: best.refStart,
    refEnd: best.refEnd,
    usedReverseComplement: usedRC,
    diffs: best.diffs,
  };
}

// ─── 11. Protein Physicochemical Properties & Hydropathy ────────────────────

const AA_MW: Record<string, number> = {
  A: 89.094, R: 174.203, N: 132.119, D: 133.104, C: 121.154,
  E: 147.131, Q: 146.146, G: 75.067, H: 155.156, I: 131.175,
  L: 131.175, K: 146.189, M: 149.208, F: 165.192, P: 115.132,
  S: 105.093, T: 119.120, W: 204.228, Y: 181.191, V: 117.148,
};

// Kyte-Doolittle hydropathy scale
const KD_SCALE: Record<string, number> = {
  I: 4.5, V: 4.2, L: 3.8, F: 2.8, C: 2.5, M: 1.9, A: 1.8,
  G: -0.4, T: -0.7, S: -0.8, W: -0.9, Y: -1.3, P: -1.6,
  H: -3.2, E: -3.5, Q: -3.5, D: -3.5, N: -3.5, K: -3.9, R: -4.5,
};

function calcNetCharge(counts: Record<string, number>, ph: number): number {
  const pos = (pKa: number) => Math.pow(10, pKa) / (Math.pow(10, ph) + Math.pow(10, pKa));
  const neg = (pKa: number) => Math.pow(10, ph) / (Math.pow(10, ph) + Math.pow(10, pKa));

  const positive =
    pos(8.0) + // N-terminus
    (counts.K || 0) * pos(10.0) +
    (counts.R || 0) * pos(12.0) +
    (counts.H || 0) * pos(6.0);

  const negative =
    neg(3.1) + // C-terminus
    (counts.D || 0) * neg(4.05) +
    (counts.E || 0) * neg(4.45) +
    (counts.C || 0) * neg(9.0) +
    (counts.Y || 0) * neg(10.0);

  return positive - negative;
}

export function analyzeProteinProperties(proteinSeq: string, windowSize = 9): ProteinProperties {
  const seq = cleanProtein(proteinSeq).replace(/[*X]/g, '');
  const n = seq.length;
  const composition: Record<string, number> = {};
  for (const ch of seq) {
    composition[ch] = (composition[ch] || 0) + 1;
  }

  if (n === 0) {
    return {
      length: 0,
      molecularWeightDa: 0,
      molecularWeightKda: 0,
      isoelectricPoint: 0,
      extinctionReduced: 0,
      extinctionOxidized: 0,
      abs01Reduced: 0,
      abs01Oxidized: 0,
      gravy: 0,
      netChargeAt74: 0,
      composition,
      hydropathyProfile: [],
    };
  }

  let mw = 18.01528; // H2O for termini
  let kdSum = 0;
  for (const ch of seq) {
    mw += (AA_MW[ch] || 110.0) - 18.01528;
    kdSum += KD_SCALE[ch] || 0;
  }

  // Isoelectric point by binary search
  let lo = 0;
  let hi = 14;
  for (let iter = 0; iter < 40; iter++) {
    const mid = (lo + hi) / 2;
    if (calcNetCharge(composition, mid) > 0) lo = mid;
    else hi = mid;
  }
  const pI = Number(((lo + hi) / 2).toFixed(2));

  // Pace et al. (1995) molar extinction coefficients at 280 nm
  const nW = composition.W || 0;
  const nY = composition.Y || 0;
  const nC = composition.C || 0;
  const extinctionReduced = nW * 5500 + nY * 1490;
  const extinctionOxidized = extinctionReduced + Math.floor(nC / 2) * 125;

  const abs01Reduced = mw > 0 ? Number((extinctionReduced / mw).toFixed(3)) : 0;
  const abs01Oxidized = mw > 0 ? Number((extinctionOxidized / mw).toFixed(3)) : 0;
  const gravy = Number((kdSum / n).toFixed(3));
  const netChargeAt74 = Number(calcNetCharge(composition, 7.4).toFixed(2));

  // Kyte-Doolittle sliding window hydropathy
  const half = Math.floor(windowSize / 2);
  const hydropathyProfile: ProteinProperties['hydropathyProfile'] = [];
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - half);
    const end = Math.min(n - 1, i + half);
    let s = 0;
    for (let k = start; k <= end; k++) {
      s += KD_SCALE[seq[k]!] || 0;
    }
    hydropathyProfile.push({
      pos: i + 1,
      aa: seq[i]!,
      score: Number((s / (end - start + 1)).toFixed(2)),
    });
  }

  return {
    length: n,
    molecularWeightDa: Math.round(mw),
    molecularWeightKda: Number((mw / 1000).toFixed(2)),
    isoelectricPoint: pI,
    extinctionReduced,
    extinctionOxidized,
    abs01Reduced,
    abs01Oxidized,
    gravy,
    netChargeAt74,
    composition,
    hydropathyProfile,
  };
}

// ─── 12. Codon Optimization (Arabidopsis, Wheat, E. coli, Yeast, Human) ─────

export interface CodonOrganismDef {
  id: CodonOrganismId;
  nameJa: string;
  nameEn: string;
  scientificName: string;
  // Ordered list of preferred codons (most frequent first) for each AA
  rankedCodons: Record<string, string[]>;
}

// Kazusa Codon Usage Database-derived ranked high-frequency codons
export const CODON_ORGANISMS: Record<CodonOrganismId, CodonOrganismDef> = {
  arabidopsis: {
    id: 'arabidopsis',
    nameJa: 'シロイヌナズナ',
    nameEn: 'Arabidopsis',
    scientificName: 'Arabidopsis thaliana',
    rankedCodons: {
      A: ['GCT', 'GCA', 'GCC', 'GCG'],
      C: ['TGT', 'TGC'],
      D: ['GAT', 'GAC'],
      E: ['GAA', 'GAG'],
      F: ['TTT', 'TTC'],
      G: ['GGA', 'GGT', 'GGC', 'GGG'],
      H: ['CAT', 'CAC'],
      I: ['ATT', 'ATC', 'ATA'],
      K: ['AAG', 'AAA'],
      L: ['CTT', 'TTG', 'CTC', 'TTA', 'CTG', 'CTA'],
      M: ['ATG'],
      N: ['AAC', 'AAT'],
      P: ['CCA', 'CCT', 'CCG', 'CCC'],
      Q: ['CAA', 'CAG'],
      R: ['AGA', 'AGG', 'CGT', 'CGC', 'CGA', 'CGG'],
      S: ['TCT', 'TCC', 'TCA', 'AGT', 'AGC', 'TCG'],
      T: ['ACT', 'ACC', 'ACA', 'ACG'],
      V: ['GTT', 'GTG', 'GTC', 'GTA'],
      W: ['TGG'],
      Y: ['TAC', 'TAT'],
      '*': ['TGA', 'TAA', 'TAG'],
    },
  },
  wheat: {
    id: 'wheat',
    nameJa: 'コムギ',
    nameEn: 'Wheat',
    scientificName: 'Triticum aestivum',
    rankedCodons: {
      A: ['GCC', 'GCG', 'GCT', 'GCA'],
      C: ['TGC', 'TGT'],
      D: ['GAC', 'GAT'],
      E: ['GAG', 'GAA'],
      F: ['TTC', 'TTT'],
      G: ['GGC', 'GGG', 'GGT', 'GGA'],
      H: ['CAC', 'CAT'],
      I: ['ATC', 'ATT', 'ATA'],
      K: ['AAG', 'AAA'],
      L: ['CTC', 'CTG', 'CTT', 'TTG', 'CTA', 'TTA'],
      M: ['ATG'],
      N: ['AAC', 'AAT'],
      P: ['CCG', 'CCC', 'CCA', 'CCT'],
      Q: ['CAG', 'CAA'],
      R: ['CGC', 'CGG', 'AGG', 'AGA', 'CGT', 'CGA'],
      S: ['TCC', 'AGC', 'TCG', 'TCT', 'TCA', 'AGT'],
      T: ['ACC', 'ACG', 'ACT', 'ACA'],
      V: ['GTC', 'GTG', 'GTT', 'GTA'],
      W: ['TGG'],
      Y: ['TAC', 'TAT'],
      '*': ['TGA', 'TAG', 'TAA'],
    },
  },
  ecoli: {
    id: 'ecoli',
    nameJa: '大腸菌',
    nameEn: 'E. coli',
    scientificName: 'Escherichia coli',
    rankedCodons: {
      A: ['GCG', 'GCC', 'GCA', 'GCT'],
      C: ['TGC', 'TGT'],
      D: ['GAT', 'GAC'],
      E: ['GAA', 'GAG'],
      F: ['TTT', 'TTC'],
      G: ['GGC', 'GGT', 'GGG', 'GGA'],
      H: ['CAT', 'CAC'],
      I: ['ATT', 'ATC', 'ATA'],
      K: ['AAA', 'AAG'],
      L: ['CTG', 'TTA', 'TTG', 'CTT', 'CTC', 'CTA'],
      M: ['ATG'],
      N: ['AAC', 'AAT'],
      P: ['CCG', 'CCA', 'CCT', 'CCC'],
      Q: ['CAG', 'CAA'],
      R: ['CGT', 'CGC', 'CGG', 'CGA', 'AGA', 'AGG'],
      S: ['AGC', 'TCT', 'TCC', 'TCG', 'AGT', 'TCA'],
      T: ['ACC', 'ACG', 'ACT', 'ACA'],
      V: ['GTG', 'GTT', 'GTC', 'GTA'],
      W: ['TGG'],
      Y: ['TAT', 'TAC'],
      '*': ['TAA', 'TGA', 'TAG'],
    },
  },
  yeast: {
    id: 'yeast',
    nameJa: '出芽酵母',
    nameEn: 'Yeast',
    scientificName: 'Saccharomyces cerevisiae',
    rankedCodons: {
      A: ['GCT', 'GCC', 'GCA', 'GCG'],
      C: ['TGT', 'TGC'],
      D: ['GAT', 'GAC'],
      E: ['GAA', 'GAG'],
      F: ['TTT', 'TTC'],
      G: ['GGT', 'GGA', 'GGC', 'GGG'],
      H: ['CAT', 'CAC'],
      I: ['ATT', 'ATC', 'ATA'],
      K: ['AAA', 'AAG'],
      L: ['TTG', 'TTA', 'CTA', 'CTT', 'CTG', 'CTC'],
      M: ['ATG'],
      N: ['AAT', 'AAC'],
      P: ['CCA', 'CCT', 'CCC', 'CCG'],
      Q: ['CAA', 'CAG'],
      R: ['AGA', 'AGG', 'CGT', 'CGA', 'CGC', 'CGG'],
      S: ['TCT', 'TCA', 'AGT', 'TCC', 'AGC', 'TCG'],
      T: ['ACT', 'ACA', 'ACC', 'ACG'],
      V: ['GTT', 'GTC', 'GTA', 'GTG'],
      W: ['TGG'],
      Y: ['TAT', 'TAC'],
      '*': ['TAA', 'TAG', 'TGA'],
    },
  },
  human: {
    id: 'human',
    nameJa: 'ヒト',
    nameEn: 'Human',
    scientificName: 'Homo sapiens',
    rankedCodons: {
      A: ['GCC', 'GCT', 'GCA', 'GCG'],
      C: ['TGC', 'TGT'],
      D: ['GAC', 'GAT'],
      E: ['GAG', 'GAA'],
      F: ['TTC', 'TTT'],
      G: ['GGC', 'GGG', 'GGA', 'GGT'],
      H: ['CAC', 'CAT'],
      I: ['ATC', 'ATT', 'ATA'],
      K: ['AAG', 'AAA'],
      L: ['CTG', 'CTC', 'CTT', 'TTG', 'CTA', 'TTA'],
      M: ['ATG'],
      N: ['AAC', 'AAT'],
      P: ['CCC', 'CCT', 'CCA', 'CCG'],
      Q: ['CAG', 'CAA'],
      R: ['CGG', 'AGA', 'AGG', 'CGC', 'CGA', 'CGT'],
      S: ['AGC', 'TCC', 'TCT', 'AGT', 'TCA', 'TCG'],
      T: ['ACC', 'ACA', 'ACT', 'ACG'],
      V: ['GTG', 'GTC', 'GTT', 'GTA'],
      W: ['TGG'],
      Y: ['TAC', 'TAT'],
      '*': ['TGA', 'TAA', 'TAG'],
    },
  },
};

export function optimizeCodonsForOrganism(
  proteinSeq: string,
  organism: CodonOrganismId,
  avoidEnzymeNames: string[] = ['BsaI', 'BbsI'],
  customEnzymes: RestrictionEnzyme[] = []
): {
  dnaSequence: string;
  gcPercent: number;
  removedSitesCount: number;
  remainingForbiddenSites: string[];
} {
  const prot = cleanProtein(proteinSeq).replace(/X/g, '');
  const orgDef = CODON_ORGANISMS[organism];
  const codons: string[] = [];

  // Step 1: initial selection with top-ranked codons (alternate 1st/2nd slightly on repeats to prevent homopolymers)
  for (let i = 0; i < prot.length; i++) {
    const aa = prot[i]!;
    const choices = orgDef.rankedCodons[aa] || ['NNN'];
    if (i > 0 && prot[i - 1] === aa && choices.length > 1) {
      codons.push(choices[1]!);
    } else {
      codons.push(choices[0]!);
    }
  }

  // Step 2: iteratively remove forbidden restriction sites via synonymous codon substitution
  const allEnz = [...BUILTIN_RESTRICTION_ENZYMES, ...customEnzymes];
  const forbidden = allEnz.filter(e => avoidEnzymeNames.includes(e.name));
  let removedSitesCount = 0;

  if (forbidden.length > 0 && codons.length > 0) {
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      const curDna = codons.join('');
      for (const enz of forbidden) {
        const hits = findRestrictionSites(curDna, false, customEnzymes).filter(
          h => h.enzyme.name === enz.name
        );
        for (const hit of hits) {
          const startCodon = Math.floor((hit.position - 1) / 3);
          const endCodon = Math.min(codons.length - 1, Math.floor((hit.position - 1 + enz.site.length) / 3));
          let fixed = false;
          for (let ci = startCodon; ci <= endCodon && !fixed; ci++) {
            const aa = prot[ci]!;
            const alternatives = orgDef.rankedCodons[aa] || [];
            for (const alt of alternatives) {
              if (alt === codons[ci]) continue;
              const prev = codons[ci]!;
              codons[ci] = alt;
              const localStart = Math.max(0, ci - 3);
              const localEnd = Math.min(codons.length, ci + 4);
              const localWindow = codons.slice(localStart, localEnd).join('');
              const stillBad = forbidden.some(
                fe => findRestrictionSites(localWindow, false, customEnzymes).some(hh => hh.enzyme.name === fe.name)
              );
              if (!stillBad) {
                fixed = true;
                changed = true;
                removedSitesCount++;
                break;
              } else {
                codons[ci] = prev;
              }
            }
          }
        }
      }
      if (!changed) break;
    }
  }

  const dnaSequence = codons.join('');
  const remainingForbiddenSites = forbidden
    .filter(fe => findRestrictionSites(dnaSequence, false, customEnzymes).some(h => h.enzyme.name === fe.name))
    .map(fe => fe.name);

  return {
    dnaSequence,
    gcPercent: calcGcPercent(dnaSequence),
    removedSitesCount,
    remainingForbiddenSites,
  };
}
