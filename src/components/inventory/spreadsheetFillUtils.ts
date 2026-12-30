import type { ColumnDef } from './customDbTypes';

export interface NumericToken {
  index: number;
  start: number;
  end: number;
  raw: string;
  value: number;
  hasLeadingZero: boolean;
  padWidth: number;
  prefix: string;
  suffix: string;
}

export type FillMode =
  | { kind: 'copy' }
  | { kind: 'increment_token'; tokenIndex: number; step: number; keepZeroPad: boolean }
  | { kind: 'date_series'; unit: 'day' | 'week' | 'month' | 'year'; step: number };

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDateString(raw: string): boolean {
  const m = raw.trim().match(ISO_DATE_RE);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function stepIsoDate(
  isoDate: string,
  unit: 'day' | 'week' | 'month' | 'year',
  delta: number
): string {
  const m = isoDate.trim().match(ISO_DATE_RE);
  if (!m) return isoDate;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);

  let next: Date;
  if (unit === 'day') {
    next = new Date(Date.UTC(y, mo, d + delta));
  } else if (unit === 'week') {
    next = new Date(Date.UTC(y, mo, d + delta * 7));
  } else if (unit === 'month') {
    const targetMonthDate = new Date(Date.UTC(y, mo + delta, 1));
    const maxDay = new Date(
      Date.UTC(targetMonthDate.getUTCFullYear(), targetMonthDate.getUTCMonth() + 1, 0)
    ).getUTCDate();
    next = new Date(
      Date.UTC(targetMonthDate.getUTCFullYear(), targetMonthDate.getUTCMonth(), Math.min(d, maxDay))
    );
  } else {
    const maxDay = new Date(Date.UTC(y + delta, mo + 1, 0)).getUTCDate();
    next = new Date(Date.UTC(y + delta, mo, Math.min(d, maxDay)));
  }

  const yy = String(next.getUTCFullYear()).padStart(4, '0');
  const mm = String(next.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(next.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Extracts all numeric segments from a cell's string representation.
 * - Standalone signed integer (e.g. "-12", "42") is parsed as a single signed token.
 * - Mixed text (e.g. "P-2026-001", "Box2_A01") extracts each unsigned digit run so
 *   hyphens like "-" in "P-2026-001" stay separators rather than minus signs.
 */
export function extractNumericTokens(text: string): NumericToken[] {
  if (!text) return [];

  const signedIntMatch = text.match(/^(\s*)(-?\d+)(\s*)$/);
  if (signedIntMatch) {
    const leadingWs = signedIntMatch[1] || '';
    const numStr = signedIntMatch[2]!;
    const start = leadingWs.length;
    const end = start + numStr.length;
    const isNeg = numStr.startsWith('-');
    const digitsOnly = isNeg ? numStr.slice(1) : numStr;
    return [
      {
        index: 0,
        start,
        end,
        raw: numStr,
        value: parseInt(numStr, 10),
        hasLeadingZero: !isNeg && digitsOnly.length > 1 && digitsOnly.startsWith('0'),
        padWidth: digitsOnly.length,
        prefix: text.slice(0, start),
        suffix: text.slice(end),
      },
    ];
  }

  const tokens: NumericToken[] = [];
  const re = /\d+/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const raw = match[0];
    const start = match.index;
    const end = start + raw.length;
    tokens.push({
      index: tokens.length,
      start,
      end,
      raw,
      value: parseInt(raw, 10),
      hasLeadingZero: raw.length > 1 && raw.startsWith('0'),
      padWidth: raw.length,
      prefix: text.slice(0, start),
      suffix: text.slice(end),
    });
  }
  return tokens;
}

/**
 * Generates the k-th (1-based) filled string value from a source string and FillMode.
 */
export function generateFilledString(
  sourceText: string,
  tokens: NumericToken[],
  mode: FillMode,
  offsetIndex: number // 1, 2, 3, ...
): string {
  if (mode.kind === 'copy') {
    return sourceText;
  }

  if (mode.kind === 'date_series') {
    return stepIsoDate(sourceText, mode.unit, mode.step * offsetIndex);
  }

  const token = tokens[mode.tokenIndex];
  if (!token) return sourceText;

  const nextVal = token.value + mode.step * offsetIndex;
  let formatted: string;
  if (mode.keepZeroPad && token.hasLeadingZero) {
    if (nextVal < 0) {
      formatted = `-${String(Math.abs(nextVal)).padStart(token.padWidth, '0')}`;
    } else {
      formatted = String(nextVal).padStart(token.padWidth, '0');
    }
  } else {
    formatted = String(nextVal);
  }

  return `${token.prefix}${formatted}${token.suffix}`;
}

/**
 * Converts a generated fill string or raw source value into the appropriate typed value
 * for the target column without ever doing unwanted auto-date conversions.
 */
export function coerceFilledValueForColumn(
  rawSourceValue: any,
  generatedText: string,
  mode: FillMode,
  targetCol: ColumnDef
): any {
  if (mode.kind === 'copy') {
    if (Array.isArray(rawSourceValue)) {
      return [...rawSourceValue];
    }
    if (targetCol.type === 'checkbox') {
      return Boolean(rawSourceValue);
    }
    if (targetCol.type === 'counter') {
      return rawSourceValue === '' || rawSourceValue === undefined || rawSourceValue === null
        ? ''
        : Number(rawSourceValue) || 0;
    }
    if (targetCol.type === 'tags') {
      if (Array.isArray(rawSourceValue)) return [...rawSourceValue];
      return generatedText
        .split(/[,、;]/)
        .map(s => s.trim())
        .filter(Boolean);
    }
    return rawSourceValue === undefined || rawSourceValue === null ? '' : rawSourceValue;
  }

  // Series mode (numeric increment or date series)
  if (targetCol.type === 'counter') {
    const n = Number(generatedText);
    return Number.isNaN(n) ? generatedText : n;
  }
  if (targetCol.type === 'tags') {
    return generatedText
      .split(/[,、;]/)
      .map(s => s.trim())
      .filter(Boolean);
  }
  return generatedText;
}

/**
 * Builds short preview examples (up to maxCount values) for displaying in the Auto-Fill menu.
 */
export function buildFillPreviewSamples(
  sourceText: string,
  tokens: NumericToken[],
  mode: FillMode,
  totalTargets: number,
  maxCount = 3
): string {
  const count = Math.min(totalTargets, maxCount);
  const samples: string[] = [];
  for (let i = 1; i <= count; i++) {
    samples.push(generateFilledString(sourceText, tokens, mode, i));
  }
  const suffix = totalTargets > maxCount ? ', …' : '';
  return `${samples.join(', ')}${suffix}`;
}
