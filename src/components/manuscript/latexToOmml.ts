import {
  AlignmentType,
  BorderStyle,
  Math as DocxMath,
  MathAngledBrackets,
  MathCurlyBrackets,
  MathFraction,
  MathFunction,
  MathIntegral,
  MathLimitLower,
  MathLimitUpper,
  MathRadical,
  MathRoundBrackets,
  MathRun,
  MathSquareBrackets,
  MathSubScript,
  MathSubSuperScript,
  MathSum,
  MathSuperScript,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type MathComponent,
} from 'docx';

// ─── Symbol & Operator Mapping (LaTeX -> Unicode Math) ───────────────────────

const LATEX_SYMBOLS: Record<string, string> = {
  // Lowercase Greek
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ',
  rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ',
  phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',

  // Uppercase Greek
  Alpha: 'Α', Beta: 'Β', Gamma: 'Γ', Delta: 'Δ', Epsilon: 'Ε', Zeta: 'Ζ',
  Eta: 'Η', Theta: 'Θ', Iota: 'Ι', Kappa: 'Κ', Lambda: 'Λ', Mu: 'Μ',
  Nu: 'Ν', Xi: 'Ξ', Pi: 'Π', Rho: 'Ρ', Sigma: 'Σ', Tau: 'Τ',
  Upsilon: 'Υ', Phi: 'Φ', Chi: 'Χ', Psi: 'Ψ', Omega: 'Ω',

  // Arithmetic & Binary Operators
  pm: '±', mp: '∓', times: '×', cdot: '⋅', div: '÷', ast: '∗', star: '⋆',
  circ: '∘', bullet: '•', oplus: '⊕', ominus: '⊖', otimes: '⊗', odot: '⊙',
  dagger: '†', ddagger: '‡', cap: '∩', cup: '∪', wedge: '∧', vee: '∨',

  // Relations
  neq: '≠', ne: '≠', approx: '≈', sim: '∼', simeq: '≃', cong: '≅',
  equiv: '≡', propto: '∝', le: '≤', leq: '≤', ge: '≥', geq: '≥',
  ll: '≪', gg: '≫', prec: '≺', succ: '≻', subset: '⊂', subseteq: '⊆',
  supset: '⊃', supseteq: '⊇', in: '∈', notin: '∉', ni: '∋',
  perp: '⊥', parallel: '∥', mid: '∣',

  // Arrows & Chemistry
  to: '→', rightarrow: '→', gets: '←', leftarrow: '←', leftrightarrow: '↔',
  Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', mapsto: '↦',
  longrightarrow: '⟶', longleftarrow: '⟵', longleftrightarrow: '⟷',
  uparrow: '↑', downarrow: '↓', updownarrow: '↕',
  rightleftharpoons: '⇌', leftrightharpoons: '⇋',

  // Calculus, Logic & Miscellaneous
  infty: '∞', partial: '∂', nabla: '∇', forall: '∀', exists: '∃', nexists: '∄',
  neg: '¬', lnot: '¬', emptyset: '∅', varnothing: '∅',
  dots: '…', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
  hbar: 'ℏ', ell: 'ℓ', wp: '℘', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ',
  prime: '′', degree: '°', angstrom: 'Å', angle: '∠', triangle: '△',
  therefore: '∴', because: '∵', prod: '∏', coprod: '∐',
  iint: '∬', iiint: '∭', oint: '∮',

  // Delimiters & Escaped Characters
  '{': '{', '}': '}', '%': '%', '_': '_', '&': '&', '#': '#', '$': '$',
  langle: '⟨', rangle: '⟩', lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋',
  Vert: '‖', '|': '‖', backslash: '\\',

  // Spacing commands
  ',': ' ', ';': ' ', ':': ' ', ' ': ' ', quad: '  ', qquad: '    ', '!': '',
};

const NAMED_FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'coth',
  'log', 'ln', 'lg', 'exp', 'max', 'min', 'sup', 'inf',
  'arg', 'deg', 'det', 'dim', 'gcd', 'hom', 'ker', 'Pr', 'mod', 'pH',
]);

const COMBINING_ACCENTS: Record<string, string> = {
  bar: '\u0304',
  overline: '\u0304',
  hat: '\u0302',
  widehat: '\u0302',
  tilde: '\u0303',
  widetilde: '\u0303',
  vec: '\u20D7',
  dot: '\u0307',
  ddot: '\u0308',
  acute: '\u0301',
  grave: '\u0300',
  breve: '\u0306',
  check: '\u030C',
};

// ─── Tokenizer ───────────────────────────────────────────────────────────────

type Token =
  | { type: 'cmd'; value: string }
  | { type: 'lbrace' }
  | { type: 'rbrace' }
  | { type: 'lbracket' }
  | { type: 'rbracket' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'sup' }
  | { type: 'sub' }
  | { type: 'amp' }
  | { type: 'newline' }
  | { type: 'text'; value: string };

function tokenizeLatex(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = src.length;

  while (i < n) {
    const ch = src[i]!;

    // Skip comments
    if (ch === '%') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }

    // Skip whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '\\') {
      if (i + 1 < n && src[i + 1] === '\\') {
        tokens.push({ type: 'newline' });
        i += 2;
        continue;
      }
      if (i + 1 < n && /[a-zA-Z]/.test(src[i + 1]!)) {
        let j = i + 1;
        while (j < n && /[a-zA-Z]/.test(src[j]!)) j++;
        tokens.push({ type: 'cmd', value: src.slice(i + 1, j) });
        i = j;
        continue;
      }
      if (i + 1 < n) {
        tokens.push({ type: 'cmd', value: src[i + 1]! });
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    if (ch === '{') { tokens.push({ type: 'lbrace' }); i++; continue; }
    if (ch === '}') { tokens.push({ type: 'rbrace' }); i++; continue; }
    if (ch === '[') { tokens.push({ type: 'lbracket' }); i++; continue; }
    if (ch === ']') { tokens.push({ type: 'rbracket' }); i++; continue; }
    if (ch === '(') { tokens.push({ type: 'lparen' }); i++; continue; }
    if (ch === ')') { tokens.push({ type: 'rparen' }); i++; continue; }
    if (ch === '^') { tokens.push({ type: 'sup' }); i++; continue; }
    if (ch === '_') { tokens.push({ type: 'sub' }); i++; continue; }
    if (ch === '&') { tokens.push({ type: 'amp' }); i++; continue; }

    // Numbers (keep digits & decimal point together)
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[0-9.]/.test(src[j]!)) j++;
      tokens.push({ type: 'text', value: src.slice(i, j) });
      i = j;
      continue;
    }

    // Single character (variable or operator so x^2 attaches ^2 to x cleanly)
    tokens.push({ type: 'text', value: ch });
    i++;
  }

  return tokens;
}

// ─── Recursive Descent Parser -> docx OMML MathComponent[] ───────────────────

class LatexToOmmlParser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private consume(): Token | undefined {
    return this.tokens[this.pos++];
  }

  public parseExpression(stopPred?: (tok: Token) => boolean): MathComponent[] {
    const out: MathComponent[] = [];

    while (this.pos < this.tokens.length) {
      const tok = this.peek()!;
      if (stopPred && stopPred(tok)) break;
      if (tok.type === 'rbrace') break;

      const comp = this.parseTerm(stopPred);
      if (comp) {
        if (Array.isArray(comp)) out.push(...comp);
        else out.push(comp);
      }
    }

    return out;
  }

  private readRequiredGroup(): MathComponent[] {
    const tok = this.peek();
    if (!tok) return [new MathRun('')];
    if (tok.type === 'lbrace') {
      this.consume();
      const inner = this.parseExpression(t => t.type === 'rbrace');
      if (this.peek()?.type === 'rbrace') this.consume();
      return inner.length > 0 ? inner : [new MathRun('')];
    }
    const atom = this.parseAtom();
    if (!atom) return [new MathRun('')];
    return Array.isArray(atom) ? atom : [atom];
  }

  private readRawTextGroup(): string {
    const tok = this.peek();
    if (!tok) return '';
    if (tok.type === 'lbrace') {
      this.consume();
      let depth = 1;
      const parts: string[] = [];
      while (this.pos < this.tokens.length && depth > 0) {
        const t = this.consume()!;
        if (t.type === 'lbrace') {
          depth++;
          parts.push('{');
        } else if (t.type === 'rbrace') {
          depth--;
          if (depth > 0) parts.push('}');
        } else if (t.type === 'text') {
          parts.push(t.value);
        } else if (t.type === 'cmd') {
          parts.push(LATEX_SYMBOLS[t.value] ?? t.value);
        } else if (t.type === 'lparen') {
          parts.push('(');
        } else if (t.type === 'rparen') {
          parts.push(')');
        } else if (t.type === 'lbracket') {
          parts.push('[');
        } else if (t.type === 'rbracket') {
          parts.push(']');
        } else if (t.type === 'sub') {
          parts.push('_');
        } else if (t.type === 'sup') {
          parts.push('^');
        }
      }
      return parts.join('');
    }
    const t = this.consume();
    if (!t) return '';
    if (t.type === 'text') return t.value;
    if (t.type === 'cmd') return LATEX_SYMBOLS[t.value] ?? t.value;
    return '';
  }

  private readOptionalBracketGroup(): MathComponent[] | undefined {
    if (this.peek()?.type !== 'lbracket') return undefined;
    this.consume();
    const inner = this.parseExpression(t => t.type === 'rbracket');
    if (this.peek()?.type === 'rbracket') this.consume();
    return inner.length > 0 ? inner : undefined;
  }

  private readScripts(): { sub?: MathComponent[]; sup?: MathComponent[] } {
    let sub: MathComponent[] | undefined;
    let sup: MathComponent[] | undefined;

    while (this.peek()?.type === 'sub' || this.peek()?.type === 'sup') {
      const t = this.consume()!;
      if (t.type === 'sub') {
        sub = this.readRequiredGroup();
      } else {
        sup = this.readRequiredGroup();
      }
    }
    return { sub, sup };
  }

  private parseTerm(stopPred?: (tok: Token) => boolean): MathComponent | MathComponent[] | null {
    const tok = this.peek();
    if (!tok) return null;

    // N-ary operators (\sum, \int) with optional limits + operand
    if (tok.type === 'cmd' && (tok.value === 'sum' || tok.value === 'int')) {
      this.consume();
      const { sub, sup } = this.readScripts();
      // Read the integrand / summand until a top-level + / - / = / stop or end of group
      const operand = this.parseOperandForNAry(stopPred);
      const children = operand.length > 0 ? operand : [new MathRun('')];
      if (tok.value === 'sum') {
        return new MathSum({ children, subScript: sub, superScript: sup });
      }
      return new MathIntegral({ children, subScript: sub, superScript: sup });
    }

    // \lim_{x \to 0}
    if (tok.type === 'cmd' && tok.value === 'lim') {
      this.consume();
      const { sub, sup } = this.readScripts();
      const base: MathComponent[] = [new MathRun({ text: 'lim', style: 'plain' })];
      if (sub) {
        return new MathLimitLower({ children: base, limit: sub });
      }
      if (sup) {
        return new MathLimitUpper({ children: base, limit: sup });
      }
      return base[0]!;
    }

    const base = this.parseAtom();
    if (!base) return null;

    // Attach trailing _ and/or ^ scripts
    if (this.peek()?.type === 'sub' || this.peek()?.type === 'sup') {
      const { sub, sup } = this.readScripts();
      const baseArr = Array.isArray(base) ? base : [base];
      if (sub && sup) {
        return new MathSubSuperScript({
          children: baseArr,
          subScript: sub,
          superScript: sup,
        });
      }
      if (sup) {
        return new MathSuperScript({
          children: baseArr,
          superScript: sup,
        });
      }
      if (sub) {
        return new MathSubScript({
          children: baseArr,
          subScript: sub,
        });
      }
    }

    return base;
  }

  private parseOperandForNAry(stopPred?: (tok: Token) => boolean): MathComponent[] {
    const items: MathComponent[] = [];
    while (this.pos < this.tokens.length) {
      const t = this.peek()!;
      if (stopPred && stopPred(t)) break;
      if (t.type === 'rbrace' || t.type === 'rparen' || t.type === 'rbracket' || t.type === 'amp' || t.type === 'newline') break;
      if (t.type === 'cmd' && (t.value === 'right' || t.value === 'end')) break;
      // Stop on low-precedence binary relation or top-level +/- if we already captured at least one term
      if (items.length > 0 && t.type === 'text' && (t.value === '=' || t.value === '+' || t.value === '-' || t.value === ',')) {
        break;
      }
      const next = this.parseTerm(stopPred);
      if (!next) break;
      if (Array.isArray(next)) items.push(...next);
      else items.push(next);
    }
    return items;
  }

  private parseAtom(): MathComponent | MathComponent[] | null {
    const tok = this.consume();
    if (!tok) return null;

    if (tok.type === 'lbrace') {
      const inner = this.parseExpression(t => t.type === 'rbrace');
      if (this.peek()?.type === 'rbrace') this.consume();
      return inner;
    }

    if (tok.type === 'lparen') {
      // Check if matching ')' exists before any unmatched closing delimiter
      const saved = this.pos;
      const inner = this.parseExpression(t => t.type === 'rparen' || t.type === 'rbrace');
      if (this.peek()?.type === 'rparen') {
        this.consume();
        return new MathRoundBrackets({ children: inner.length > 0 ? inner : [new MathRun('')] });
      }
      this.pos = saved;
      return new MathRun('(');
    }

    if (tok.type === 'lbracket') {
      const saved = this.pos;
      const inner = this.parseExpression(t => t.type === 'rbracket' || t.type === 'rbrace');
      if (this.peek()?.type === 'rbracket') {
        this.consume();
        return new MathSquareBrackets({ children: inner.length > 0 ? inner : [new MathRun('')] });
      }
      this.pos = saved;
      return new MathRun('[');
    }

    if (tok.type === 'rparen') return new MathRun(')');
    if (tok.type === 'rbracket') return new MathRun(']');
    if (tok.type === 'amp') return new MathRun('  ');
    if (tok.type === 'newline') return new MathRun(';  ');

    if (tok.type === 'text') {
      // Map ASCII minus '-' to true mathematical minus sign '−' when standalone
      const val = tok.value === '-' ? '−' : tok.value;
      return new MathRun(val);
    }

    if (tok.type === 'cmd') {
      const cmd = tok.value;

      // Ignore display/style hints
      if (
        cmd === 'displaystyle' ||
        cmd === 'textstyle' ||
        cmd === 'scriptstyle' ||
        cmd === 'limits' ||
        cmd === 'nolimits' ||
        cmd === 'big' ||
        cmd === 'Big' ||
        cmd === 'bigg' ||
        cmd === 'Bigg' ||
        cmd === 'bigl' ||
        cmd === 'bigr' ||
        cmd === 'Bigl' ||
        cmd === 'Bigr'
      ) {
        return null;
      }

      // Fractions & Binomials
      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
        const numerator = this.readRequiredGroup();
        const denominator = this.readRequiredGroup();
        return new MathFraction({ numerator, denominator });
      }
      if (cmd === 'binom' || cmd === 'dbinom' || cmd === 'tbinom') {
        const numerator = this.readRequiredGroup();
        const denominator = this.readRequiredGroup();
        return new MathRoundBrackets({
          children: [new MathFraction({ numerator, denominator, type: 'noBar' })],
        });
      }

      // Radicals (\sqrt{x} or \sqrt[n]{x})
      if (cmd === 'sqrt') {
        const degree = this.readOptionalBracketGroup();
        const children = this.readRequiredGroup();
        return new MathRadical({ children, degree });
      }

      // \left ... \right delimiters
      if (cmd === 'left') {
        const openTok = this.consume();
        const openChar = this.delimiterTokenToChar(openTok);
        const inner = this.parseExpression(t => t.type === 'cmd' && t.value === 'right');
        let closeChar = '';
        if (this.peek()?.type === 'cmd' && (this.peek() as any).value === 'right') {
          this.consume();
          closeChar = this.delimiterTokenToChar(this.consume());
        }
        const safeInner = inner.length > 0 ? inner : [new MathRun('')];
        if (openChar === '(' && closeChar === ')') return new MathRoundBrackets({ children: safeInner });
        if (openChar === '[' && closeChar === ']') return new MathSquareBrackets({ children: safeInner });
        if (openChar === '{' && closeChar === '}') return new MathCurlyBrackets({ children: safeInner });
        if (openChar === '⟨' && closeChar === '⟩') return new MathAngledBrackets({ children: safeInner });
        const out: MathComponent[] = [];
        if (openChar && openChar !== '.') out.push(new MathRun(openChar));
        out.push(...safeInner);
        if (closeChar && closeChar !== '.') out.push(new MathRun(closeChar));
        return out;
      }

      // Text & Font style commands
      if (cmd === 'text' || cmd === 'textrm' || cmd === 'mbox' || cmd === 'operatorname') {
        const txt = this.readRawTextGroup();
        return new MathRun({ text: txt, normalText: true });
      }
      if (cmd === 'mathrm' || cmd === 'rm') {
        const txt = this.readRawTextGroup();
        return new MathRun({ text: txt, style: 'plain' });
      }
      if (cmd === 'mathbf' || cmd === 'bf' || cmd === 'bm' || cmd === 'boldsymbol') {
        const txt = this.readRawTextGroup();
        return new MathRun({ text: txt, style: 'bold' });
      }
      if (cmd === 'mathit' || cmd === 'it') {
        const txt = this.readRawTextGroup();
        return new MathRun({ text: txt, style: 'italic' });
      }
      if (cmd === 'mathbb') {
        const txt = this.readRawTextGroup();
        return new MathRun({ text: txt, script: 'doubleStruck' });
      }
      if (cmd === 'mathcal') {
        const txt = this.readRawTextGroup();
        return new MathRun({ text: txt, script: 'script' });
      }
      if (cmd === 'mathfrak') {
        const txt = this.readRawTextGroup();
        return new MathRun({ text: txt, script: 'fraktur' });
      }
      if (cmd === 'mathsf') {
        const txt = this.readRawTextGroup();
        return new MathRun({ text: txt, script: 'sansSerif' });
      }
      if (cmd === 'mathtt') {
        const txt = this.readRawTextGroup();
        return new MathRun({ text: txt, script: 'monospace' });
      }

      // Accents (\bar{x}, \hat{y}, \vec{v}, \tilde{z}, \dot{x})
      if (cmd in COMBINING_ACCENTS) {
        const combining = COMBINING_ACCENTS[cmd]!;
        const txt = this.readRawTextGroup();
        if (txt.length === 1) {
          return new MathRun(txt + combining);
        }
        // Apply combining accent to each character for multi-char or attach to first
        const accented = txt
          ? txt.split('').map(c => (/\s/.test(c) ? c : c + combining)).join('')
          : combining;
        return new MathRun(accented);
      }

      // \overset{top}{base} and \underset{bot}{base}
      if (cmd === 'overset') {
        const top = this.readRequiredGroup();
        const base = this.readRequiredGroup();
        return new MathLimitUpper({ children: base, limit: top });
      }
      if (cmd === 'underset') {
        const bot = this.readRequiredGroup();
        const base = this.readRequiredGroup();
        return new MathLimitLower({ children: base, limit: bot });
      }

      // Named math functions (\sin, \log, \ln, \exp, etc.)
      if (NAMED_FUNCTIONS.has(cmd)) {
        const fnName = [new MathRun({ text: cmd, style: 'plain' })];
        // If immediately followed by _ or ^ (e.g. \log_{10}), let parseTerm attach scripts to MathRun
        if (this.peek()?.type === 'sub' || this.peek()?.type === 'sup') {
          return fnName[0]!;
        }
        // If immediately followed by '(' or '\left', wrap as MathFunction
        if (
          this.peek()?.type === 'lparen' ||
          (this.peek()?.type === 'cmd' && (this.peek() as any).value === 'left')
        ) {
          const arg = this.parseAtom();
          const argArr = arg ? (Array.isArray(arg) ? arg : [arg]) : [new MathRun('')];
          return new MathFunction({ name: fnName, children: argArr });
        }
        return new MathRun({ text: cmd, style: 'plain' });
      }

      // Environments: \begin{...} ... \end{...}
      if (cmd === 'begin') {
        const envName = this.readRawTextGroup().trim();
        const inner = this.parseExpression(t => t.type === 'cmd' && t.value === 'end');
        if (this.peek()?.type === 'cmd' && (this.peek() as any).value === 'end') {
          this.consume();
          this.readRawTextGroup();
        }
        const safeInner = inner.length > 0 ? inner : [new MathRun('')];
        if (envName === 'pmatrix') return new MathRoundBrackets({ children: safeInner });
        if (envName === 'bmatrix') return new MathSquareBrackets({ children: safeInner });
        if (envName === 'Bmatrix' || envName === 'cases') return new MathCurlyBrackets({ children: safeInner });
        return safeInner;
      }

      // Known LaTeX symbol
      if (cmd in LATEX_SYMBOLS) {
        const sym = LATEX_SYMBOLS[cmd]!;
        return sym ? new MathRun(sym) : null;
      }

      // Fallback: emit command name as upright text so nothing is silently lost
      return new MathRun({ text: cmd, style: 'plain' });
    }

    return null;
  }

  private delimiterTokenToChar(tok: Token | undefined): string {
    if (!tok) return '';
    if (tok.type === 'lparen') return '(';
    if (tok.type === 'rparen') return ')';
    if (tok.type === 'lbracket') return '[';
    if (tok.type === 'rbracket') return ']';
    if (tok.type === 'lbrace') return '{';
    if (tok.type === 'rbrace') return '}';
    if (tok.type === 'text') return tok.value;
    if (tok.type === 'cmd') return LATEX_SYMBOLS[tok.value] ?? tok.value;
    return '';
  }
}

/**
 * Converts a LaTeX math expression into a native Microsoft Word OMML `Math` node (`<m:oMath>`).
 * The resulting equation is natively editable in Microsoft Word's built-in Equation Editor.
 */
export function latexToDocxMath(latex: string): DocxMath {
  const cleaned = (latex || '').trim();
  if (!cleaned) {
    return new DocxMath({ children: [new MathRun('')] });
  }
  try {
    const tokens = tokenizeLatex(cleaned);
    const parser = new LatexToOmmlParser(tokens);
    const children = parser.parseExpression();
    return new DocxMath({
      children: children.length > 0 ? children : [new MathRun(cleaned)],
    });
  } catch (err) {
    console.warn('[latexToOmml] Falling back to literal MathRun:', err);
    return new DocxMath({ children: [new MathRun(cleaned)] });
  }
}

/**
 * Builds a publication-standard display equation block for Word (.docx):
 * - When numbered: a borderless 3-column layout table [12% spacer | 76% centered native OMML | 12% right-aligned (1)]
 *   matching the exact MathType / IEEE / Nature Word convention.
 * - When unnumbered: a centered Paragraph containing the native OMML equation.
 */
export function buildWordDisplayEquation(options: {
  latex: string;
  eqNumber?: number | null;
  fontFamily: string;
  halfPtSize: number;
}): Paragraph | Table {
  const { latex, eqNumber, fontFamily, halfPtSize } = options;
  const mathNode = latexToDocxMath(latex);

  if (typeof eqNumber === 'number' && eqNumber > 0) {
    const noBorders = {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    };

    const noCellBorder = {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    };

    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: noBorders,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 12, type: WidthType.PERCENTAGE },
              borders: noCellBorder,
              verticalAlign: VerticalAlign.CENTER,
              children: [new Paragraph({ children: [] })],
            }),
            new TableCell({
              width: { size: 76, type: WidthType.PERCENTAGE },
              borders: noCellBorder,
              verticalAlign: VerticalAlign.CENTER,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 120, after: 120 },
                  children: [mathNode],
                }),
              ],
            }),
            new TableCell({
              width: { size: 12, type: WidthType.PERCENTAGE },
              borders: noCellBorder,
              verticalAlign: VerticalAlign.CENTER,
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 120, after: 120 },
                  children: [
                    new TextRun({
                      text: `(${eqNumber})`,
                      font: fontFamily,
                      size: halfPtSize,
                      color: '111827',
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    });
  }

  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 140, after: 140 },
    children: [mathNode],
  });
}
