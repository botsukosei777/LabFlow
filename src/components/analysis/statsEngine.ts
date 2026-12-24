/**
 * statsEngine.ts
 * Pure TypeScript Statistical & RT-qPCR Engine for LabFlow Publication Graph Studio.
 * Zero external runtime dependencies.
 */

export type StatTestType =
  | 'welch_t'
  | 'student_t'
  | 'paired_t'
  | 'mann_whitney'
  | 'anova_tukey'
  | 'anova_dunnett_holm'
  | 'linear_regression';

export type ErrorBarType = 'sd' | 'sem' | 'ci95' | 'none';

export interface RawGroupInput {
  name: string;
  values: number[];
}

export interface GroupSummary {
  name: string;
  values: number[];
  n: number;
  mean: number;
  sd: number;
  sem: number;
  ci95: number;
  median: number;
  q1: number;
  q3: number;
  iqr: number;
  min: number;
  max: number;
  whiskerLow: number;
  whiskerHigh: number;
  outliers: number[];
  letter?: string;
}

export interface PairwiseComparison {
  groupA: string;
  groupB: string;
  indexA: number;
  indexB: number;
  meanA: number;
  meanB: number;
  diff: number; // meanA - meanB
  statName: 't' | 'U' | 'q';
  statValue: number;
  df?: number;
  pRaw: number;
  pAdj: number;
  stars: string; // '***' | '**' | '*' | 'n.s.'
  significant: boolean;
}

export interface StatTestResult {
  testType: StatTestType;
  valid: boolean;
  errorJa?: string;
  errorEn?: string;
  omnibusNameJa: string;
  omnibusNameEn: string;
  omnibusStatLabel: string; // e.g. "F(3, 20) = 28.42" or "t(10.8) = -4.92"
  omnibusP: number;
  omnibusStars: string;
  df1?: number;
  df2?: number;
  groups: GroupSummary[];
  comparisons: PairwiseComparison[];
  letters?: Record<string, string>;
  controlGroup?: string;
}

export interface XYPoint {
  x: number;
  y: number;
  label?: string;
}

export interface RegressionBandPoint {
  x: number;
  yHat: number;
  ciLow: number;
  ciHigh: number;
}

export interface LinearRegressionResult {
  valid: boolean;
  errorJa?: string;
  errorEn?: string;
  n: number;
  slope: number;
  intercept: number;
  r: number;
  rSquared: number;
  seSlope: number;
  seResidual: number;
  tStat: number;
  fStat: number;
  df: number;
  pValue: number;
  stars: string;
  equationText: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  band: RegressionBandPoint[];
}

export interface QpcrRowInput {
  id?: string;
  group: string;
  sample?: string;
  targetCt: number;
  refCt: number;
}

export interface QpcrEvaluatedRow extends QpcrRowInput {
  deltaCt: number;
  deltaDeltaCt: number;
  foldChange: number;
}

export interface QpcrResult {
  controlGroup: string;
  controlMeanDeltaCt: number;
  rows: QpcrEvaluatedRow[];
  groups: RawGroupInput[];
}

// ============================================================================
// 1. Special Mathematical Functions (Lanczos, Lentz Beta, Cody erfc, GL Quad)
// ============================================================================

const LANCZOS_COEFFS = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

const LOG_SQRT_2PI = 0.91893853320467274178;
const INV_SQRT_2PI = 0.39894228040143267794;

/**
 * Natural logarithm of the Gamma function ln(Gamma(z)) via Lanczos (g=7, n=9).
 */
export function logGamma(z: number): number {
  if (!Number.isFinite(z) || z <= 0) {
    if (z <= 0 && Math.floor(z) === z) return Infinity;
    if (!Number.isFinite(z)) return Infinity;
  }
  if (z < 0.5) {
    const sinPiZ = Math.abs(Math.sin(Math.PI * z));
    if (sinPiZ === 0) return Infinity;
    return Math.log(Math.PI) - Math.log(sinPiZ) - logGamma(1 - z);
  }
  const zm1 = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    x += LANCZOS_COEFFS[i] / (zm1 + i);
  }
  const t = zm1 + 7.5; // g + 0.5 with g = 7
  return LOG_SQRT_2PI + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

/**
 * Continued fraction evaluation for regularized incomplete beta via Modified Lentz method.
 */
function betacf(a: number, b: number, x: number): number {
  const MAXIT = 250;
  const EPS = 3e-14;
  const FPMIN = 1e-300;

  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1.0;
  let d = 1.0 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1.0 / d;
  let h = d;

  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1.0 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1.0 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1.0 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1.0 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1.0 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1.0 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1.0) <= EPS) break;
  }
  return h;
}

/**
 * Regularized incomplete beta function I_x(a, b).
 */
export function betainc(x: number, a: number, b: number): number {
  if (a <= 0 || b <= 0 || Number.isNaN(x)) return NaN;
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  const lnBt =
    logGamma(a + b) -
    logGamma(a) -
    logGamma(b) +
    a * Math.log(x) +
    b * Math.log1p(-x);
  const bt = lnBt < -740 ? 0 : Math.exp(lnBt);

  if (x < (a + 1.0) / (a + b + 2.0)) {
    return Math.min(1, Math.max(0, (bt * betacf(a, b, x)) / a));
  } else {
    return Math.min(1, Math.max(0, 1.0 - (bt * betacf(b, a, 1.0 - x)) / b));
  }
}

/**
 * Regularized lower incomplete gamma P(a, x) and upper Q(a, x) for erfc precision.
 */
function gammaQHalf(x2: number): number {
  // erfc(|x|) = Q(1/2, x^2). Uses series for x^2 < 1.5, continued fraction for x^2 >= 1.5.
  if (x2 <= 0) return 1;
  const a = 0.5;
  const gln = 0.57236494292470008707; // ln(Gamma(0.5)) = ln(sqrt(pi))
  if (x2 < 1.5) {
    let ap = a;
    let sum = 1.0 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1.0;
      del *= x2 / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-15) break;
    }
    const p = sum * Math.exp(-x2 + a * Math.log(x2) - gln);
    return Math.max(0, 1.0 - p);
  } else {
    const FPMIN = 1e-300;
    let b = x2 + 1.0 - a;
    let c = 1.0 / FPMIN;
    let d = 1.0 / b;
    let h = d;
    for (let i = 1; i <= 200; i++) {
      const an = -i * (i - a);
      b += 2.0;
      d = an * d + b;
      if (Math.abs(d) < FPMIN) d = FPMIN;
      c = b + an / c;
      if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1.0 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1.0) <= 1e-15) break;
    }
    const lnPref = -x2 + a * Math.log(x2) - gln;
    if (lnPref < -745) return 0;
    return Math.max(0, Math.min(1, Math.exp(lnPref) * h));
  }
}

/**
 * Complementary error function erfc(x) accurate to ~15 significant digits.
 */
export function erfc(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x === 0) return 1;
  if (!Number.isFinite(x)) return x > 0 ? 0 : 2;
  const q = gammaQHalf(x * x);
  return x >= 0 ? q : 2.0 - q;
}

/**
 * Standard normal PDF phi(z) and CDF Phi(z).
 */
export function normPdf(z: number): number {
  const az = Math.abs(z);
  if (az > 38) return 0;
  return INV_SQRT_2PI * Math.exp(-0.5 * z * z);
}

export function normCdf(z: number): number {
  if (Number.isNaN(z)) return NaN;
  if (z === 0) return 0.5;
  return 0.5 * erfc(-z * Math.SQRT1_2);
}

/**
 * Exact two-tailed Student's t-distribution p-value P(|T_df| >= |t|).
 */
export function studentTTwoTailedP(t: number, df: number): number {
  if (!Number.isFinite(df) || df <= 0 || Number.isNaN(t)) return NaN;
  if (!Number.isFinite(t)) return 0;
  if (t === 0) return 1;
  const x = df / (df + t * t);
  return betainc(x, 0.5 * df, 0.5);
}

/**
 * Student's t-distribution CDF P(T_df <= t).
 */
export function studentTCdf(t: number, df: number): number {
  const twoTail = studentTTwoTailedP(t, df);
  if (Number.isNaN(twoTail)) return NaN;
  return t >= 0 ? 1 - 0.5 * twoTail : 0.5 * twoTail;
}

/**
 * Inverse two-tailed Student's t critical value t_{1 - alpha/2, df} > 0
 * such that studentTTwoTailedP(tCrit, df) === alpha.
 */
export function studentTCritTwoTailed(alpha: number, df: number): number {
  if (!(alpha > 0 && alpha < 1) || !(df > 0)) return NaN;
  let lo = 0;
  let hi = 4.0;
  while (studentTTwoTailedP(hi, df) > alpha && hi < 1e9) {
    lo = hi;
    hi *= 2.0;
  }
  for (let iter = 0; iter < 64; iter++) {
    const mid = 0.5 * (lo + hi);
    const p = studentTTwoTailedP(mid, df);
    if (p > alpha) {
      lo = mid;
    } else {
      hi = mid;
    }
    if (hi - lo <= 1e-12 * Math.max(1, mid)) break;
  }
  return 0.5 * (lo + hi);
}

/**
 * Exact upper-tail Snedecor's F-distribution p-value P(F_{df1, df2} >= f).
 */
export function fDistUpperTailP(f: number, df1: number, df2: number): number {
  if (!(df1 > 0 && df2 > 0) || Number.isNaN(f)) return NaN;
  if (f <= 0) return 1;
  if (!Number.isFinite(f)) return 0;
  const x = df2 / (df2 + df1 * f);
  return betainc(x, 0.5 * df2, 0.5 * df1);
}

// ----------------------------------------------------------------------------
// Gauss-Legendre Quadrature for Studentized Range Distribution (ptukey)
// ----------------------------------------------------------------------------

interface GLNodesWeights {
  nodes: Float64Array;
  weights: Float64Array;
}

function buildGaussLegendre(n: number): GLNodesWeights {
  const nodes = new Float64Array(n);
  const weights = new Float64Array(n);
  const m = Math.floor((n + 1) / 2);
  for (let i = 0; i < m; i++) {
    let z = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let pp = 0;
    for (let iter = 0; iter < 30; iter++) {
      let p1 = 1.0;
      let p2 = 0.0;
      for (let j = 1; j <= n; j++) {
        const p3 = p2;
        p2 = p1;
        p1 = ((2 * j - 1) * z * p2 - (j - 1) * p3) / j;
      }
      pp = (n * (z * p1 - p2)) / (z * z - 1.0);
      const dz = p1 / pp;
      z -= dz;
      if (Math.abs(dz) < 1e-15) break;
    }
    const w = 2.0 / ((1.0 - z * z) * pp * pp);
    nodes[i] = -z;
    nodes[n - 1 - i] = z;
    weights[i] = w;
    weights[n - 1 - i] = w;
  }
  return { nodes, weights };
}

const GL_24 = buildGaussLegendre(24);

function integrateGL24(fn: (x: number) => number, a: number, b: number): number {
  if (b <= a) return 0;
  const half = 0.5 * (b - a);
  const mid = 0.5 * (a + b);
  let sum = 0;
  const { nodes, weights } = GL_24;
  for (let i = 0; i < 24; i++) {
    sum += weights[i] * fn(mid + half * nodes[i]);
  }
  return half * sum;
}

/**
 * Distribution of the range R = max(Z_1..Z_k) - min(Z_1..Z_k) of k i.i.d. N(0,1) variables:
 * W_k(w) = P(R <= w).
 */
function normalRangeCdf(w: number, k: number): number {
  if (w <= 0) return 0;
  if (k === 2) {
    return Math.max(0, Math.min(1, 1 - erfc(w * 0.5)));
  }
  const halfW = 0.5 * w;
  const left = Math.max(0, halfW - 9.5);
  const mid = halfW;
  const right = halfW + 9.5;

  const integrand = (t: number): number => {
    const diffPhi = normCdf(t + halfW) - normCdf(t - halfW);
    if (diffPhi <= 0) return 0;
    const pdfSum = normPdf(t - halfW) + normPdf(t + halfW);
    if (pdfSum === 0) return 0;
    return pdfSum * Math.pow(diffPhi, k - 1);
  };

  const part1 = mid > left ? integrateGL24(integrand, left, mid) : 0;
  const part2 = integrateGL24(integrand, mid, right);
  return Math.max(0, Math.min(1, k * (part1 + part2)));
}

/**
 * Studentized Range upper-tail probability P(Q_{k, df} >= q) for Tukey-Kramer HSD.
 * Works accurately for any number of groups k >= 2 and degrees of freedom df > 0.
 */
export function ptukeyUpperTail(q: number, k: number, df: number): number {
  if (Number.isNaN(q) || !(k >= 2) || !(df > 0)) return NaN;
  if (q <= 0) return 1;
  if (!Number.isFinite(q)) return 0;
  if (k === 2) {
    return studentTTwoTailedP(q * Math.SQRT1_2, df);
  }
  if (df > 25000) {
    return Math.max(0, Math.min(1, 1 - normalRangeCdf(q, k)));
  }

  const halfDf = 0.5 * df;
  const logConst = Math.LN2 + halfDf * Math.log(halfDf) - logGamma(halfDf);
  const uMode = df > 1 ? Math.sqrt((df - 1) / df) : 0;
  const sigmaU = 1.0 / Math.sqrt(2.0 * df);
  const uLow = Math.max(1e-9, uMode - 10.5 * sigmaU);
  const uMid = Math.max(uLow + 1e-7, uMode > 0 ? uMode : 0.7);
  const uHigh = Math.max(uMid + 1e-7, uMode + 10.5 * sigmaU);

  const outerIntegrand = (u: number): number => {
    if (u <= 0) return 0;
    const logFu = logConst + (df - 1) * Math.log(u) - halfDf * u * u;
    if (logFu < -740) return 0;
    const tailRange = 1.0 - normalRangeCdf(q * u, k);
    if (tailRange <= 0) return 0;
    return tailRange * Math.exp(logFu);
  };

  const p1 = integrateGL24(outerIntegrand, uLow, uMid);
  const p2 = integrateGL24(outerIntegrand, uMid, uHigh);
  return Math.max(0, Math.min(1, p1 + p2));
}

/**
 * Standard significance stars notation in life-science journals.
 */
export function pToStars(p: number): string {
  if (!Number.isFinite(p)) return 'n.s.';
  if (p < 0.001) return '***';
  if (p < 0.01) return '**';
  if (p < 0.05) return '*';
  return 'n.s.';
}

export function formatPValue(p: number): string {
  if (!Number.isFinite(p)) return 'N/A';
  if (p < 1e-15) return '< 1e-15';
  if (p < 0.0001) return p.toExponential(2);
  return p.toFixed(4);
}

// ============================================================================
// 2. Descriptive Statistics
// ============================================================================

function quantileSorted(sorted: number[], q: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  if (n === 1) return sorted[0];
  const pos = (n - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (base + 1 < n) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function computeGroupSummary(name: string, rawValues: number[]): GroupSummary {
  const values = rawValues.filter((v) => typeof v === 'number' && Number.isFinite(v));
  const n = values.length;
  if (n === 0) {
    return {
      name,
      values: [],
      n: 0,
      mean: 0,
      sd: 0,
      sem: 0,
      ci95: 0,
      median: 0,
      q1: 0,
      q3: 0,
      iqr: 0,
      min: 0,
      max: 0,
      whiskerLow: 0,
      whiskerHigh: 0,
      outliers: [],
    };
  }

  let sum = 0;
  for (const v of values) sum += v;
  const mean = sum / n;

  let ss = 0;
  for (const v of values) {
    const d = v - mean;
    ss += d * d;
  }
  const sd = n > 1 ? Math.sqrt(ss / (n - 1)) : 0;
  const sem = sd / Math.sqrt(n);
  const tCrit = n > 1 ? studentTCritTwoTailed(0.05, n - 1) : 0;
  const ci95 = Number.isFinite(tCrit) ? tCrit * sem : 0;

  const sorted = [...values].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[n - 1];
  const q1 = quantileSorted(sorted, 0.25);
  const median = quantileSorted(sorted, 0.5);
  const q3 = quantileSorted(sorted, 0.75);
  const iqr = q3 - q1;

  const lowFence = q1 - 1.5 * iqr;
  const highFence = q3 + 1.5 * iqr;
  const inliers = sorted.filter((v) => v >= lowFence && v <= highFence);
  const whiskerLow = inliers.length > 0 ? inliers[0] : min;
  const whiskerHigh = inliers.length > 0 ? inliers[inliers.length - 1] : max;
  const outliers = sorted.filter((v) => v < lowFence || v > highFence);

  return {
    name,
    values,
    n,
    mean,
    sd,
    sem,
    ci95,
    median,
    q1,
    q3,
    iqr,
    min,
    max,
    whiskerLow,
    whiskerHigh,
    outliers,
  };
}

// ============================================================================
// 3. Compact Letter Display (Piepho 2004 Insert-and-Absorb Algorithm)
// ============================================================================

function isSubset(sub: Set<number>, sup: Set<number>): boolean {
  if (sub.size > sup.size) return false;
  for (const elem of sub) {
    if (!sup.has(elem)) return false;
  }
  return true;
}

function addWithAbsorption(cols: Set<number>[], candidate: Set<number>): Set<number>[] {
  if (candidate.size === 0) return cols;
  for (const existing of cols) {
    if (isSubset(candidate, existing)) {
      return cols; // candidate is absorbed by an existing superset
    }
  }
  // Remove any existing column that is a subset of candidate
  const filtered = cols.filter((existing) => !isSubset(existing, candidate));
  filtered.push(candidate);
  return filtered;
}

function indexToLetterLabel(idx: number): string {
  // 0 -> 'a', ..., 25 -> 'z', 26 -> 'aa', ...
  let n = idx;
  let label = '';
  do {
    label = String.fromCharCode(97 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

/**
 * Computes Compact Letter Display (a, b, ab, c) ordered from HIGHEST mean to LOWEST mean
 * using Piepho's (2004) exact insert-and-absorb + sweeping algorithm.
 * Groups that are NOT significantly different (pAdj >= alpha) share at least one letter.
 */
export function computeCompactLetterDisplay(
  groups: GroupSummary[],
  comparisons: PairwiseComparison[],
  alpha = 0.05
): Record<string, string> {
  const k = groups.length;
  const result: Record<string, string> = {};
  if (k === 0) return result;
  if (k === 1) {
    result[groups[0].name] = 'a';
    return result;
  }

  // Order groups from highest mean to lowest mean (standard plant/life-science convention)
  const order = groups
    .map((g, origIdx) => ({ origIdx, mean: g.mean, name: g.name }))
    .sort((a, b) => (b.mean !== a.mean ? b.mean - a.mean : a.origIdx - b.origIdx));

  const origToRank = new Map<number, number>();
  order.forEach((item, rank) => origToRank.set(item.origIdx, rank));

  // Build significance lookup on ranked indices (0..k-1)
  const sigPairs: Array<[number, number]> = [];
  for (const comp of comparisons) {
    if (comp.pAdj < alpha) {
      const rA = origToRank.get(comp.indexA);
      const rB = origToRank.get(comp.indexB);
      if (rA !== undefined && rB !== undefined && rA !== rB) {
        sigPairs.push(rA < rB ? [rA, rB] : [rB, rA]);
      }
    }
  }

  // Initial single column containing all ranked groups {0, 1, ..., k-1}
  const allRanks = new Set<number>();
  for (let r = 0; r < k; r++) allRanks.add(r);
  let columns: Set<number>[] = [allRanks];

  // Insert-and-absorb step for each significantly different pair
  for (const [u, v] of sigPairs) {
    const nextCols: Set<number>[] = [];
    const toSplit: Set<number>[] = [];

    for (const col of columns) {
      if (col.has(u) && col.has(v)) {
        toSplit.push(col);
      } else {
        nextCols.push(col);
      }
    }

    let updated = nextCols;
    for (const col of toSplit) {
      const s1 = new Set(col);
      s1.delete(u);
      const s2 = new Set(col);
      s2.delete(v);
      updated = addWithAbsorption(updated, s1);
      updated = addWithAbsorption(updated, s2);
    }
    columns = updated;
  }

  // Sweeping step: remove any redundant column whose non-significant pairs (and singletons)
  // are completely covered by other remaining columns.
  for (let idx = columns.length - 1; idx >= 0; idx--) {
    const col = columns[idx];
    const members = Array.from(col);
    let redundant = true;
    for (let i = 0; i < members.length && redundant; i++) {
      for (let j = i; j < members.length && redundant; j++) {
        const a = members[i];
        const b = members[j];
        let coveredElsewhere = false;
        for (let otherIdx = 0; otherIdx < columns.length; otherIdx++) {
          if (otherIdx === idx) continue;
          if (columns[otherIdx].has(a) && columns[otherIdx].has(b)) {
            coveredElsewhere = true;
            break;
          }
        }
        if (!coveredElsewhere) {
          redundant = false;
        }
      }
    }
    if (redundant && columns.length > 1) {
      columns.splice(idx, 1);
    }
  }

  // Order columns lexicographically by sorted member ranks so highest mean gets 'a'
  const sortedCols = columns
    .map((col) => Array.from(col).sort((a, b) => a - b))
    .sort((a, b) => {
      const len = Math.min(a.length, b.length);
      for (let i = 0; i < len; i++) {
        if (a[i] !== b[i]) return a[i] - b[i];
      }
      return b.length - a.length;
    });

  const lettersByRank: string[][] = Array.from({ length: k }, () => []);
  sortedCols.forEach((colMembers, colIdx) => {
    const letter = indexToLetterLabel(colIdx);
    for (const r of colMembers) {
      lettersByRank[r].push(letter);
    }
  });

  for (let r = 0; r < k; r++) {
    const groupName = order[r].name;
    result[groupName] = lettersByRank[r].join('') || 'a';
  }

  return result;
}

// ============================================================================
// 4. Statistical Hypothesis Tests
// ============================================================================

export function runStatisticalTest(
  rawGroups: RawGroupInput[],
  testType: StatTestType,
  options?: {
    controlGroup?: string;
    pairGroups?: [string, string];
    alpha?: number;
  }
): StatTestResult {
  const alpha = options?.alpha ?? 0.05;
  const groups = rawGroups
    .map((g) => computeGroupSummary(g.name, g.values))
    .filter((g) => g.n > 0);

  if (groups.length < 2) {
    return {
      testType,
      valid: false,
      errorJa: '統計検定にはデータが入力された2つ以上のグループが必要です。',
      errorEn: 'At least 2 groups with numeric data are required for statistical testing.',
      omnibusNameJa: 'データ不足',
      omnibusNameEn: 'Insufficient Data',
      omnibusStatLabel: '—',
      omnibusP: NaN,
      omnibusStars: 'n.s.',
      groups,
      comparisons: [],
    };
  }

  // Helper to pick 2 target groups for two-group tests
  const resolveTwoGroups = (): { gA: GroupSummary; gB: GroupSummary; idxA: number; idxB: number } => {
    if (options?.pairGroups) {
      const iA = groups.findIndex((g) => g.name === options.pairGroups![0]);
      const iB = groups.findIndex((g) => g.name === options.pairGroups![1]);
      if (iA >= 0 && iB >= 0 && iA !== iB) {
        return { gA: groups[iA], gB: groups[iB], idxA: iA, idxB: iB };
      }
    }
    return { gA: groups[0], gB: groups[1], idxA: 0, idxB: 1 };
  };

  // --------------------------------------------------------------------------
  // A. Welch's Unpaired t-test
  // --------------------------------------------------------------------------
  if (testType === 'welch_t') {
    const { gA, gB, idxA, idxB } = resolveTwoGroups();
    if (gA.n < 2 || gB.n < 2) {
      return {
        testType,
        valid: false,
        errorJa: 'Welchのt検定には各群 n ≥ 2 のサンプルが必要です。',
        errorEn: "Welch's t-test requires n ≥ 2 replicates in each group.",
        omnibusNameJa: "Welch's t検定",
        omnibusNameEn: "Welch's t-test",
        omnibusStatLabel: '—',
        omnibusP: NaN,
        omnibusStars: 'n.s.',
        groups,
        comparisons: [],
      };
    }
    const vA = (gA.sd * gA.sd) / gA.n;
    const vB = (gB.sd * gB.sd) / gB.n;
    const se = Math.sqrt(vA + vB);
    const diff = gA.mean - gB.mean;
    let tVal = 0;
    let df = gA.n + gB.n - 2;
    let pVal = 1;

    if (se === 0) {
      tVal = diff === 0 ? 0 : diff > 0 ? Infinity : -Infinity;
      pVal = diff === 0 ? 1 : 0;
    } else {
      tVal = diff / se;
      const denom = (vA * vA) / (gA.n - 1) + (vB * vB) / (gB.n - 1);
      df = denom > 0 ? ((vA + vB) * (vA + vB)) / denom : gA.n + gB.n - 2;
      pVal = studentTTwoTailedP(Math.abs(tVal), df);
    }
    const stars = pToStars(pVal);
    const comp: PairwiseComparison = {
      groupA: gA.name,
      groupB: gB.name,
      indexA: idxA,
      indexB: idxB,
      meanA: gA.mean,
      meanB: gB.mean,
      diff,
      statName: 't',
      statValue: tVal,
      df,
      pRaw: pVal,
      pAdj: pVal,
      stars,
      significant: pVal < alpha,
    };
    return {
      testType,
      valid: true,
      omnibusNameJa: "Welch's t検定 (両側・不等分散)",
      omnibusNameEn: "Welch's Unpaired t-test (two-tailed)",
      omnibusStatLabel: `t(${df.toFixed(2)}) = ${Number.isFinite(tVal) ? tVal.toFixed(3) : '∞'}`,
      omnibusP: pVal,
      omnibusStars: stars,
      df1: df,
      groups,
      comparisons: [comp],
    };
  }

  // --------------------------------------------------------------------------
  // B. Student's Unpaired t-test (Pooled Variance)
  // --------------------------------------------------------------------------
  if (testType === 'student_t') {
    const { gA, gB, idxA, idxB } = resolveTwoGroups();
    if (gA.n + gB.n < 3) {
      return {
        testType,
        valid: false,
        errorJa: 'Studentのt検定には合計3サンプル以上が必要です。',
        errorEn: "Student's t-test requires at least 3 total observations.",
        omnibusNameJa: "Student's t検定",
        omnibusNameEn: "Student's t-test",
        omnibusStatLabel: '—',
        omnibusP: NaN,
        omnibusStars: 'n.s.',
        groups,
        comparisons: [],
      };
    }
    const df = gA.n + gB.n - 2;
    const sp2 = ((gA.n - 1) * gA.sd * gA.sd + (gB.n - 1) * gB.sd * gB.sd) / df;
    const se = Math.sqrt(sp2 * (1 / gA.n + 1 / gB.n));
    const diff = gA.mean - gB.mean;
    const tVal = se === 0 ? (diff === 0 ? 0 : diff > 0 ? Infinity : -Infinity) : diff / se;
    const pVal = se === 0 ? (diff === 0 ? 1 : 0) : studentTTwoTailedP(Math.abs(tVal), df);
    const stars = pToStars(pVal);
    return {
      testType,
      valid: true,
      omnibusNameJa: "Student's t検定 (両側・等分散)",
      omnibusNameEn: "Student's Unpaired t-test (two-tailed)",
      omnibusStatLabel: `t(${df}) = ${Number.isFinite(tVal) ? tVal.toFixed(3) : '∞'}`,
      omnibusP: pVal,
      omnibusStars: stars,
      df1: df,
      groups,
      comparisons: [
        {
          groupA: gA.name,
          groupB: gB.name,
          indexA: idxA,
          indexB: idxB,
          meanA: gA.mean,
          meanB: gB.mean,
          diff,
          statName: 't',
          statValue: tVal,
          df,
          pRaw: pVal,
          pAdj: pVal,
          stars,
          significant: pVal < alpha,
        },
      ],
    };
  }

  // --------------------------------------------------------------------------
  // C. Paired t-test
  // --------------------------------------------------------------------------
  if (testType === 'paired_t') {
    const { gA, gB, idxA, idxB } = resolveTwoGroups();
    if (gA.n !== gB.n || gA.n < 2) {
      return {
        testType,
        valid: false,
        errorJa: `対応のあるt検定には両群のサンプル数が同一 (n ≥ 2) である必要があります（現在: ${gA.name} n=${gA.n}, ${gB.name} n=${gB.n}）。`,
        errorEn: `Paired t-test requires equal sample sizes (n ≥ 2) in both groups (currently ${gA.name} n=${gA.n}, ${gB.name} n=${gB.n}).`,
        omnibusNameJa: '対応のあるt検定',
        omnibusNameEn: 'Paired t-test',
        omnibusStatLabel: '—',
        omnibusP: NaN,
        omnibusStars: 'n.s.',
        groups,
        comparisons: [],
      };
    }
    const n = gA.n;
    const diffs = gA.values.map((v, i) => v - gB.values[i]);
    const dSummary = computeGroupSummary('diff', diffs);
    const df = n - 1;
    const tVal =
      dSummary.sem === 0
        ? dSummary.mean === 0
          ? 0
          : dSummary.mean > 0
          ? Infinity
          : -Infinity
        : dSummary.mean / dSummary.sem;
    const pVal = dSummary.sem === 0 ? (dSummary.mean === 0 ? 1 : 0) : studentTTwoTailedP(Math.abs(tVal), df);
    const stars = pToStars(pVal);
    return {
      testType,
      valid: true,
      omnibusNameJa: '対応のあるt検定 (両側)',
      omnibusNameEn: 'Paired t-test (two-tailed)',
      omnibusStatLabel: `t(${df}) = ${Number.isFinite(tVal) ? tVal.toFixed(3) : '∞'}`,
      omnibusP: pVal,
      omnibusStars: stars,
      df1: df,
      groups,
      comparisons: [
        {
          groupA: gA.name,
          groupB: gB.name,
          indexA: idxA,
          indexB: idxB,
          meanA: gA.mean,
          meanB: gB.mean,
          diff: dSummary.mean,
          statName: 't',
          statValue: tVal,
          df,
          pRaw: pVal,
          pAdj: pVal,
          stars,
          significant: pVal < alpha,
        },
      ],
    };
  }

  // --------------------------------------------------------------------------
  // D. Mann-Whitney U test (with tie correction & continuity correction)
  // --------------------------------------------------------------------------
  if (testType === 'mann_whitney') {
    const { gA, gB, idxA, idxB } = resolveTwoGroups();
    if (gA.n < 1 || gB.n < 1 || gA.n + gB.n < 3) {
      return {
        testType,
        valid: false,
        errorJa: 'Mann-Whitney U検定には十分なサンプル数が必要です。',
        errorEn: 'Mann-Whitney U test requires at least 3 total observations.',
        omnibusNameJa: 'Mann-Whitney U検定',
        omnibusNameEn: 'Mann-Whitney U test',
        omnibusStatLabel: '—',
        omnibusP: NaN,
        omnibusStars: 'n.s.',
        groups,
        comparisons: [],
      };
    }
    const n1 = gA.n;
    const n2 = gB.n;
    const N = n1 + n2;
    const combined = [
      ...gA.values.map((v) => ({ v, grp: 0 })),
      ...gB.values.map((v) => ({ v, grp: 1 })),
    ].sort((a, b) => a.v - b.v);

    const ranks = new Float64Array(N);
    let tieCorrectionSum = 0;
    let i = 0;
    while (i < N) {
      let j = i + 1;
      while (j < N && combined[j].v === combined[i].v) j++;
      const avgRank = 0.5 * (i + 1 + j); // 1-based average rank
      const tieCount = j - i;
      if (tieCount > 1) {
        tieCorrectionSum += tieCount * tieCount * tieCount - tieCount;
      }
      for (let m = i; m < j; m++) ranks[m] = avgRank;
      i = j;
    }

    let r1 = 0;
    for (let m = 0; m < N; m++) {
      if (combined[m].grp === 0) r1 += ranks[m];
    }
    const u1 = r1 - (n1 * (n1 + 1)) / 2;
    const u2 = n1 * n2 - u1;
    const uStat = Math.min(u1, u2);
    const muU = 0.5 * n1 * n2;
    const varU =
      ((n1 * n2) / 12) * (N + 1 - tieCorrectionSum / (N * (N - 1)));
    const sigmaU = varU > 0 ? Math.sqrt(varU) : 0;
    const zAbs = sigmaU > 0 ? Math.max(0, Math.abs(u1 - muU) - 0.5) / sigmaU : 0;
    const pVal = sigmaU === 0 ? 1 : erfc(zAbs * Math.SQRT1_2);
    const stars = pToStars(pVal);

    return {
      testType,
      valid: true,
      omnibusNameJa: 'Mann-Whitney U検定 (ノンパラメトリック・両側)',
      omnibusNameEn: 'Mann-Whitney U test (non-parametric, two-tailed)',
      omnibusStatLabel: `U = ${uStat.toFixed(1)}, z = ${zAbs.toFixed(3)}`,
      omnibusP: pVal,
      omnibusStars: stars,
      groups,
      comparisons: [
        {
          groupA: gA.name,
          groupB: gB.name,
          indexA: idxA,
          indexB: idxB,
          meanA: gA.mean,
          meanB: gB.mean,
          diff: gA.mean - gB.mean,
          statName: 'U',
          statValue: uStat,
          pRaw: pVal,
          pAdj: pVal,
          stars,
          significant: pVal < alpha,
        },
      ],
    };
  }

  // --------------------------------------------------------------------------
  // E & F. One-Way ANOVA + Post-hoc (Tukey-Kramer HSD OR Holm-Sidak vs Control)
  // --------------------------------------------------------------------------
  const k = groups.length;
  const totalN = groups.reduce((acc, g) => acc + g.n, 0);
  if (totalN <= k) {
    return {
      testType,
      valid: false,
      errorJa: '分散分析 (ANOVA) にはグループ数より多い総サンプル数 (N > k) が必要です。',
      errorEn: 'One-way ANOVA requires total sample size greater than group count (N > k).',
      omnibusNameJa: '一元配置分散分析 (One-way ANOVA)',
      omnibusNameEn: 'One-way ANOVA',
      omnibusStatLabel: '—',
      omnibusP: NaN,
      omnibusStars: 'n.s.',
      groups,
      comparisons: [],
    };
  }

  const grandSum = groups.reduce((acc, g) => acc + g.mean * g.n, 0);
  const grandMean = grandSum / totalN;

  let ssBetween = 0;
  let ssWithin = 0;
  for (const g of groups) {
    const dm = g.mean - grandMean;
    ssBetween += g.n * dm * dm;
    ssWithin += (g.n - 1) * g.sd * g.sd;
  }

  const df1 = k - 1;
  const df2 = totalN - k;
  const msBetween = ssBetween / df1;
  const msWithin = ssWithin / df2;
  const fVal = msWithin === 0 ? (msBetween === 0 ? 0 : Infinity) : msBetween / msWithin;
  const anovaP = msWithin === 0 ? (msBetween === 0 ? 1 : 0) : fDistUpperTailP(fVal, df1, df2);
  const anovaStars = pToStars(anovaP);

  if (testType === 'anova_tukey') {
    const comparisons: PairwiseComparison[] = [];
    for (let i = 0; i < k; i++) {
      for (let j = i + 1; j < k; j++) {
        const gA = groups[i];
        const gB = groups[j];
        const diff = gA.mean - gB.mean;
        const seQ = Math.sqrt(0.5 * msWithin * (1 / gA.n + 1 / gB.n));
        const qVal = seQ === 0 ? (diff === 0 ? 0 : Infinity) : Math.abs(diff) / seQ;
        const pAdj = seQ === 0 ? (diff === 0 ? 1 : 0) : ptukeyUpperTail(qVal, k, df2);
        comparisons.push({
          groupA: gA.name,
          groupB: gB.name,
          indexA: i,
          indexB: j,
          meanA: gA.mean,
          meanB: gB.mean,
          diff,
          statName: 'q',
          statValue: qVal,
          df: df2,
          pRaw: pAdj,
          pAdj,
          stars: pToStars(pAdj),
          significant: pAdj < alpha,
        });
      }
    }

    const letters = computeCompactLetterDisplay(groups, comparisons, alpha);
    const enrichedGroups = groups.map((g) => ({
      ...g,
      letter: letters[g.name] || 'a',
    }));

    return {
      testType,
      valid: true,
      omnibusNameJa: '一元配置分散分析 (One-way ANOVA) + Tukey-Kramer HSD',
      omnibusNameEn: 'One-way ANOVA + Tukey-Kramer HSD',
      omnibusStatLabel: `F(${df1}, ${df2}) = ${Number.isFinite(fVal) ? fVal.toFixed(2) : '∞'}`,
      omnibusP: anovaP,
      omnibusStars: anovaStars,
      df1,
      df2,
      groups: enrichedGroups,
      comparisons,
      letters,
    };
  }

  // anova_dunnett_holm: Control vs Treatments with Holm-Sidak step-down adjustment
  const ctrlIdx = Math.max(
    0,
    options?.controlGroup ? groups.findIndex((g) => g.name === options.controlGroup) : 0
  );
  const gCtrl = groups[ctrlIdx];

  const rawComps: PairwiseComparison[] = [];
  for (let i = 0; i < k; i++) {
    if (i === ctrlIdx) continue;
    const gTrt = groups[i];
    const diff = gTrt.mean - gCtrl.mean;
    const seT = Math.sqrt(msWithin * (1 / gTrt.n + 1 / gCtrl.n));
    const tVal = seT === 0 ? (diff === 0 ? 0 : diff > 0 ? Infinity : -Infinity) : diff / seT;
    const pRaw = seT === 0 ? (diff === 0 ? 1 : 0) : studentTTwoTailedP(Math.abs(tVal), df2);
    rawComps.push({
      groupA: gCtrl.name,
      groupB: gTrt.name,
      indexA: ctrlIdx,
      indexB: i,
      meanA: gCtrl.mean,
      meanB: gTrt.mean,
      diff,
      statName: 't',
      statValue: tVal,
      df: df2,
      pRaw,
      pAdj: pRaw,
      stars: 'n.s.',
      significant: false,
    });
  }

  // Holm-Sidak step-down adjustment across m = k - 1 comparisons vs Control
  const m = rawComps.length;
  const sortedIndices = rawComps
    .map((_, idx) => idx)
    .sort((a, b) => rawComps[a].pRaw - rawComps[b].pRaw);

  let runningMax = 0;
  for (let rank = 0; rank < m; rank++) {
    const origCompIdx = sortedIndices[rank];
    const p = rawComps[origCompIdx].pRaw;
    const exponent = m - rank;
    const sidakP =
      p >= 1
        ? 1
        : p <= 0
        ? 0
        : -Math.expm1(exponent * Math.log1p(-p));
    runningMax = Math.min(1, Math.max(runningMax, sidakP));
    rawComps[origCompIdx].pAdj = runningMax;
    rawComps[origCompIdx].stars = pToStars(runningMax);
    rawComps[origCompIdx].significant = runningMax < alpha;
  }

  return {
    testType: 'anova_dunnett_holm',
    valid: true,
    omnibusNameJa: `一元配置分散分析 + Holm-Šidák 多重比較 (対照群: ${gCtrl.name})`,
    omnibusNameEn: `One-way ANOVA + Holm-Šidák vs Control (${gCtrl.name})`,
    omnibusStatLabel: `F(${df1}, ${df2}) = ${Number.isFinite(fVal) ? fVal.toFixed(2) : '∞'}`,
    omnibusP: anovaP,
    omnibusStars: anovaStars,
    df1,
    df2,
    groups,
    comparisons: rawComps,
    controlGroup: gCtrl.name,
  };
}

// ============================================================================
// 5. Linear Regression & Pearson Correlation (with 95% Confidence Band)
// ============================================================================

export function computeLinearRegression(points: XYPoint[]): LinearRegressionResult {
  const validPts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const n = validPts.length;
  if (n < 2) {
    return {
      valid: false,
      errorJa: '線形回帰には2点以上の有効な (X, Y) データが必要です。',
      errorEn: 'At least 2 valid (X, Y) points are required for linear regression.',
      n,
      slope: 0,
      intercept: 0,
      r: 0,
      rSquared: 0,
      seSlope: 0,
      seResidual: 0,
      tStat: 0,
      fStat: 0,
      df: 0,
      pValue: NaN,
      stars: 'n.s.',
      equationText: '',
      minX: 0,
      maxX: 1,
      minY: 0,
      maxY: 1,
      band: [],
    };
  }

  let sumX = 0;
  let sumY = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const pt of validPts) {
    sumX += pt.x;
    sumY += pt.y;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  const meanX = sumX / n;
  const meanY = sumY / n;

  let ssXX = 0;
  let ssYY = 0;
  let ssXY = 0;
  for (const pt of validPts) {
    const dx = pt.x - meanX;
    const dy = pt.y - meanY;
    ssXX += dx * dx;
    ssYY += dy * dy;
    ssXY += dx * dy;
  }

  if (ssXX === 0) {
    return {
      valid: false,
      errorJa: 'すべてのX値が同一のため回帰直線を算出できません。',
      errorEn: 'Cannot fit linear regression because all X values are identical.',
      n,
      slope: 0,
      intercept: meanY,
      r: 0,
      rSquared: 0,
      seSlope: 0,
      seResidual: 0,
      tStat: 0,
      fStat: 0,
      df: Math.max(0, n - 2),
      pValue: NaN,
      stars: 'n.s.',
      equationText: '',
      minX,
      maxX,
      minY,
      maxY,
      band: [],
    };
  }

  const slope = ssXY / ssXX;
  const intercept = meanY - slope * meanX;
  const r = ssYY > 0 ? Math.max(-1, Math.min(1, ssXY / Math.sqrt(ssXX * ssYY))) : 0;
  const rSquared = r * r;

  const df = n - 2;
  let ssRes = 0;
  for (const pt of validPts) {
    const err = pt.y - (intercept + slope * pt.x);
    ssRes += err * err;
  }
  const mse = df > 0 ? ssRes / df : 0;
  const seResidual = Math.sqrt(mse);
  const seSlope = df > 0 ? Math.sqrt(mse / ssXX) : 0;
  const tStat =
    df > 0
      ? seSlope === 0
        ? slope === 0
          ? 0
          : slope > 0
          ? Infinity
          : -Infinity
        : slope / seSlope
      : NaN;
  const fStat = Number.isFinite(tStat) ? tStat * tStat : Infinity;
  const pValue = df > 0 ? (seSlope === 0 ? (slope === 0 ? 1 : 0) : studentTTwoTailedP(Math.abs(tStat), df)) : NaN;

  const tCrit = df > 0 ? studentTCritTwoTailed(0.05, df) : 0;
  const bandSteps = 48;
  const band: RegressionBandPoint[] = [];
  for (let s = 0; s <= bandSteps; s++) {
    const xg = minX + ((maxX - minX) * s) / bandSteps;
    const yHat = intercept + slope * xg;
    const seMean =
      df > 0 ? Math.sqrt(mse * (1 / n + ((xg - meanX) * (xg - meanX)) / ssXX)) : 0;
    const halfBand = tCrit * seMean;
    band.push({
      x: xg,
      yHat,
      ciLow: yHat - halfBand,
      ciHigh: yHat + halfBand,
    });
  }

  const signStr = intercept >= 0 ? `+ ${intercept.toPrecision(3)}` : `- ${Math.abs(intercept).toPrecision(3)}`;
  const equationText = `y = ${slope.toPrecision(3)}x ${signStr}`;

  return {
    valid: true,
    n,
    slope,
    intercept,
    r,
    rSquared,
    seSlope,
    seResidual,
    tStat,
    fStat,
    df,
    pValue,
    stars: pToStars(pValue),
    equationText,
    minX,
    maxX,
    minY,
    maxY,
    band,
  };
}

// ============================================================================
// 6. RT-qPCR Delta-Delta Ct Calculator (2^-ddCt Relative Expression)
// ============================================================================

export function computeQpcrDdCt(
  rawRows: QpcrRowInput[],
  requestedControlGroup?: string
): QpcrResult {
  const cleanRows = rawRows
    .map((r) => ({
      ...r,
      group: (r.group || '').trim(),
    }))
    .filter((r) => r.group.length > 0 && Number.isFinite(r.targetCt) && Number.isFinite(r.refCt));

  if (cleanRows.length === 0) {
    return {
      controlGroup: requestedControlGroup || '',
      controlMeanDeltaCt: 0,
      rows: [],
      groups: [],
    };
  }

  const distinctGroups: string[] = [];
  for (const r of cleanRows) {
    if (!distinctGroups.includes(r.group)) distinctGroups.push(r.group);
  }

  const controlGroup =
    requestedControlGroup && distinctGroups.includes(requestedControlGroup)
      ? requestedControlGroup
      : distinctGroups[0];

  const ctrlRows = cleanRows.filter((r) => r.group === controlGroup);
  const controlMeanDeltaCt =
    ctrlRows.reduce((sum, r) => sum + (r.targetCt - r.refCt), 0) / ctrlRows.length;

  const evaluatedRows: QpcrEvaluatedRow[] = cleanRows.map((r) => {
    const deltaCt = r.targetCt - r.refCt;
    const deltaDeltaCt = deltaCt - controlMeanDeltaCt;
    const foldChange = Math.pow(2, -deltaDeltaCt);
    return {
      ...r,
      deltaCt,
      deltaDeltaCt,
      foldChange,
    };
  });

  // Order groups with control group first, followed by remaining groups in input order
  const orderedGroupNames = [
    controlGroup,
    ...distinctGroups.filter((g) => g !== controlGroup),
  ];

  const groups: RawGroupInput[] = orderedGroupNames.map((gName) => ({
    name: gName,
    values: evaluatedRows.filter((r) => r.group === gName).map((r) => r.foldChange),
  }));

  return {
    controlGroup,
    controlMeanDeltaCt,
    rows: evaluatedRows,
    groups,
  };
}
