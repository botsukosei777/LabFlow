import katex from 'katex';
import type { LiteratureItem } from '../../types';
import {
  CITATION_STYLES,
  type CitationStyleId,
  formatBibliographyItem,
  formatInlineCitationLabel,
  parseAuthors,
} from '../../utils/citationEngine';

export interface ManuscriptTemplate {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  defaultLimits: { total?: number; sections?: Record<string, number> };
  html: string;
}

export const MANUSCRIPT_TEMPLATES: ManuscriptTemplate[] = [
  {
    id: 'imrad',
    name: '原著論文 (IMRaD)',
    nameEn: 'Original Article (IMRaD)',
    description: 'Abstract / Introduction / Results / Discussion / Methods / Acknowledgements の標準構成',
    defaultLimits: {
      total: 4500,
      sections: { Abstract: 250, Introduction: 800, Results: 1800, Discussion: 1200 },
    },
    html: `<h2>Abstract</h2><p>Summarize the background, key question, experimental approach, main findings, and broader significance here.</p><h2>Introduction</h2><p>Provide the scientific context, knowledge gap, and specific objectives of this study.</p><h2>Results</h2><h3>Section 1</h3><p>Describe the experimental results clearly and objectively, referring to figures and tables.</p><h2>Discussion</h2><p>Interpret the findings in the context of prior work, discuss limitations, and outline future directions.</p><h2>Methods</h2><h3>Experimental model and reagents</h3><p>Detail experimental procedures so that the study can be reproduced.</p><h3>Statistical analysis</h3><p>Describe statistical tests, sample sizes, and significance thresholds.</p><h2>Acknowledgements</h2><p>Funding sources, collaborators, and core facilities.</p>`,
  },
  {
    id: 'review',
    name: '総説論文 (Review)',
    nameEn: 'Review Article',
    description: 'Abstract / Introduction / Thematic Sections / Future Perspectives の総説構成',
    defaultLimits: {
      total: 6000,
      sections: { Abstract: 250, Introduction: 800 },
    },
    html: `<h2>Abstract</h2><p>Provide a concise overview of the topic and scope of this review.</p><h2>Introduction</h2><p>Introduce the biological or technical significance of the field.</p><h2>Historical Background and Core Mechanisms</h2><p>Synthesize foundational discoveries and current consensus.</p><h2>Recent Advances</h2><p>Highlight emerging technologies and recent breakthroughs.</p><h2>Open Questions and Future Perspectives</h2><p>Discuss unresolved challenges and promising research directions.</p>`,
  },
  {
    id: 'abstract',
    name: '学会要旨 (Conference Abstract)',
    nameEn: 'Conference Abstract',
    description: 'Background / Methods / Results / Conclusion のコンパクトな要旨構成',
    defaultLimits: {
      total: 300,
      sections: { Background: 80, Methods: 70, Results: 100, Conclusion: 50 },
    },
    html: `<h3>Background</h3><p>State the research background and objective concisely.</p><h3>Methods</h3><p>Briefly describe key experimental methods and sample conditions.</p><h3>Results</h3><p>Report primary quantitative and qualitative findings.</p><h3>Conclusion</h3><p>State the main takeaway and implications.</p>`,
  },
  {
    id: 'blank',
    name: '白紙のドキュメント',
    nameEn: 'Blank Document',
    description: '自由な構成で最初から執筆します',
    defaultLimits: {},
    html: `<p></p>`,
  },
];

export type FigureKind = 'figure' | 'table' | 'supp_figure' | 'supp_table';

export interface AnalyzedFigure {
  figId: string;
  kind: FigureKind;
  number: number;
  shortLabel: string; // e.g. "Fig. 1", "Table 1", "Supplementary Fig. 1"
  fullLabel: string;  // e.g. "Figure 1", "Table 1", "Supplementary Figure 1"
  caption: string;
  src: string;
}

export interface AnalyzedEquation {
  eqId: string;
  number: number; // 1-based for numbered equations, 0 for unnumbered
  latex: string;
  numbered: boolean;
  shortLabel: string; // e.g. "Eq. 1"
  fullLabel: string;  // e.g. "Equation (1)"
}

export interface OutlineHeading {
  id: string;
  index: number;
  level: number;
  text: string;
  source: 'section' | 'heading';
  blockIndex: number;
  customTitle?: string;
}

export interface SectionWordCount {
  heading: string;
  level: number;
  words: number;
  chars: number;
  limit?: number;
  source: 'section' | 'heading' | 'preamble';
  blockIndex: number;
}

export interface AnalyzedManuscript {
  idToSeqMap: Map<number, number>;
  citedItems: Array<{ seqNumber: number; litId: number; lit?: LiteratureItem }>;
  bibliographyItems: Array<{
    displayNum: number;
    litId: number;
    lit?: LiteratureItem;
    html: string;
    markdown: string;
  }>;
  figures: AnalyzedFigure[];
  figureMap: Map<string, AnalyzedFigure>;
  equations: AnalyzedEquation[];
  equationMap: Map<string, AnalyzedEquation>;
  headings: OutlineHeading[];
  sectionWordCounts: SectionWordCount[];
  totalWords: number;
  totalChars: number;
  missingLitIds: number[];
}

export function countTextWords(text: string): number {
  if (!text || !text.trim()) return 0;
  const cjk = (text.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g) || []).length;
  const nonCjk = text.replace(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g, ' ').trim();
  const latin = nonCjk ? nonCjk.split(/\s+/).filter(Boolean).length : 0;
  return latin + cjk;
}

export function getFigureLabels(kind: FigureKind, num: number): { shortLabel: string; fullLabel: string } {
  switch (kind) {
    case 'table':
      return { shortLabel: `Table ${num}`, fullLabel: `Table ${num}` };
    case 'supp_figure':
      return { shortLabel: `Supplementary Fig. ${num}`, fullLabel: `Supplementary Figure ${num}` };
    case 'supp_table':
      return { shortLabel: `Supplementary Table ${num}`, fullLabel: `Supplementary Table ${num}` };
    case 'figure':
    default:
      return { shortLabel: `Fig. ${num}`, fullLabel: `Figure ${num}` };
  }
}

/**
 * Analyzes Tiptap manuscript HTML in a single DOM pass:
 * - Citation appearance order & bibliography generation
 * - Figure / Table / Supplementary auto-numbering
 * - Outline headings
 * - Section-by-section & total word/character counts
 */
export function analyzeManuscriptHtml(
  html: string,
  literatureMap: Map<number, LiteratureItem>,
  styleId: CitationStyleId,
  sectionLimits?: Record<string, number>,
  options?: { autoHeadingSections?: boolean }
): AnalyzedManuscript {
  const autoHeadingSections = options?.autoHeadingSections ?? true;
  const idToSeqMap = new Map<number, number>();
  const orderedLitIds: number[] = [];
  const figures: AnalyzedFigure[] = [];
  const figureMap = new Map<string, AnalyzedFigure>();
  const equations: AnalyzedEquation[] = [];
  const equationMap = new Map<string, AnalyzedEquation>();
  const headings: OutlineHeading[] = [];
  const sectionWordCounts: SectionWordCount[] = [];

  if (typeof DOMParser === 'undefined' || !html) {
    return {
      idToSeqMap,
      citedItems: [],
      bibliographyItems: [],
      figures,
      figureMap,
      equations,
      equationMap,
      headings,
      sectionWordCounts,
      totalWords: 0,
      totalChars: 0,
      missingLitIds: [],
    };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement | null;

  if (!root) {
    return {
      idToSeqMap,
      citedItems: [],
      bibliographyItems: [],
      figures,
      figureMap,
      equations,
      equationMap,
      headings,
      sectionWordCounts,
      totalWords: 0,
      totalChars: 0,
      missingLitIds: [],
    };
  }

  // 1. Scan citations in document order
  const citationEls = root.querySelectorAll('span[data-type="citation"]');
  citationEls.forEach(el => {
    const raw = el.getAttribute('data-lit-ids') || '';
    const ids = raw
      .split(',')
      .map(s => parseInt(s.trim(), 10))
      .filter(n => !Number.isNaN(n) && n > 0);
    for (const id of ids) {
      if (!idToSeqMap.has(id)) {
        const seq = orderedLitIds.length + 1;
        idToSeqMap.set(id, seq);
        orderedLitIds.push(id);
      }
    }
  });

  // 2. Scan figure blocks in document order
  const kindCounters: Record<FigureKind, number> = {
    figure: 0,
    table: 0,
    supp_figure: 0,
    supp_table: 0,
  };
  const figureEls = root.querySelectorAll('figure[data-type="figure-block"]');
  figureEls.forEach((el, idx) => {
    const figId = el.getAttribute('data-fig-id') || `fig-${idx + 1}`;
    const rawKind = (el.getAttribute('data-kind') || 'figure') as FigureKind;
    const kind: FigureKind = ['figure', 'table', 'supp_figure', 'supp_table'].includes(rawKind) ? rawKind : 'figure';
    kindCounters[kind]++;
    const num = kindCounters[kind];
    const { shortLabel, fullLabel } = getFigureLabels(kind, num);
    const caption = el.getAttribute('data-caption') || '';
    const src = el.getAttribute('data-src') || '';
    const fig: AnalyzedFigure = { figId, kind, number: num, shortLabel, fullLabel, caption, src };
    figures.push(fig);
    figureMap.set(figId, fig);
  });

  // 2b. Scan math equation blocks in document order
  let eqCounter = 0;
  const eqEls = root.querySelectorAll('div[data-type="math-block"]');
  eqEls.forEach((el, idx) => {
    const eqId = el.getAttribute('data-eq-id') || `eq-${idx + 1}`;
    const latex = el.getAttribute('data-latex') || '';
    const numbered = el.getAttribute('data-numbered') !== 'false';
    const num = numbered ? ++eqCounter : 0;
    const eq: AnalyzedEquation = {
      eqId,
      number: num,
      latex,
      numbered,
      shortLabel: numbered ? `Eq. ${num}` : 'Eq.',
      fullLabel: numbered ? `Equation (${num})` : 'Equation',
    };
    equations.push(eq);
    equationMap.set(eqId, eq);
  });

  // 3. Scan manual section markers & headings for outline + section word counts
  let currentSectionName = 'Opening / Preamble';
  let currentSectionLevel = 0;
  let currentSectionSource: 'section' | 'heading' | 'preamble' = 'preamble';
  let currentSectionBlockIndex = 0;
  let currentTextParts: string[] = [];
  let headingCounter = 0;

  const extractCleanBlockText = (el: Element): string => {
    const clone = el.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('span[data-type="citation"]').forEach(c => {
      c.textContent = '';
    });
    return (clone.textContent || '').replace(/\s+/g, ' ').trim();
  };

  const flushSection = () => {
    const joined = currentTextParts.join(' ').trim();
    const words = countTextWords(joined);
    const chars = joined.replace(/\s+/g, '').length;
    if (currentSectionLevel > 0 || words > 0) {
      // Match section limit case-insensitively
      let matchedLimit: number | undefined;
      if (sectionLimits) {
        const key = Object.keys(sectionLimits).find(
          k => k.toLowerCase() === currentSectionName.toLowerCase()
        );
        if (key) matchedLimit = sectionLimits[key];
      }
      sectionWordCounts.push({
        heading: currentSectionName,
        level: currentSectionLevel,
        words,
        chars,
        limit: matchedLimit,
        source: currentSectionSource,
        blockIndex: currentSectionBlockIndex,
      });
    }
    currentTextParts = [];
  };

  Array.from(root.children).forEach((child, blockIndex) => {
    const tag = child.tagName.toUpperCase();
    const rawSecLevel = child.getAttribute('data-section-level');
    const rawSecTitle = (child.getAttribute('data-section-title') || '').trim();
    const isExcludedHeading = rawSecLevel === 'none' || rawSecLevel === '0';
    const isManualSection =
      rawSecLevel === '1' || rawSecLevel === '2' || rawSecLevel === '3' || rawSecLevel === '4';
    const isAutoHeading = autoHeadingSections && !isExcludedHeading && /^H[1-4]$/.test(tag);

    if (isManualSection) {
      flushSection();
      const level = parseInt(rawSecLevel!, 10);
      const rawLineText = (child.textContent || '').replace(/\s+/g, ' ').trim();
      const fallbackTitle =
        rawLineText.length > 60 ? `${rawLineText.slice(0, 60)}…` : rawLineText;
      const text = rawSecTitle || fallbackTitle || `Section L${level}`;
      headings.push({
        id: `section-${headingCounter}`,
        index: headingCounter,
        level,
        text,
        source: 'section',
        blockIndex,
        customTitle: rawSecTitle || undefined,
      });
      headingCounter++;
      currentSectionName = text;
      currentSectionLevel = level;
      currentSectionSource = 'section';
      currentSectionBlockIndex = blockIndex;

      // If a custom section title was assigned to a body paragraph (different from the line text itself),
      // include this paragraph's words in the new section's body word count.
      if (
        rawSecTitle &&
        !/^H[1-4]$/.test(tag) &&
        rawSecTitle.toLowerCase() !== rawLineText.toLowerCase()
      ) {
        const txt = extractCleanBlockText(child);
        if (txt) currentTextParts.push(txt);
      }
    } else if (isAutoHeading) {
      flushSection();
      const level = parseInt(tag[1]!, 10);
      const text = (child.textContent || '').replace(/\s+/g, ' ').trim() || `(Heading ${level})`;
      headings.push({
        id: `heading-${headingCounter}`,
        index: headingCounter,
        level,
        text,
        source: 'heading',
        blockIndex,
      });
      headingCounter++;
      currentSectionName = text;
      currentSectionLevel = level;
      currentSectionSource = 'heading';
      currentSectionBlockIndex = blockIndex;
    } else {
      const txt = extractCleanBlockText(child);
      if (txt) currentTextParts.push(txt);
    }
  });
  flushSection();

  const totalWords = sectionWordCounts.reduce((acc, s) => acc + s.words, 0);
  const totalChars = sectionWordCounts.reduce((acc, s) => acc + s.chars, 0);

  // Roll up descendant subsection counts into parent sections
  // (e.g. L1 includes all following L2-L4 until the next L1; L2 includes L3-L4 until the next L1/L2)
  const ownCounts = sectionWordCounts.map(s => ({ words: s.words, chars: s.chars }));
  for (let i = 0; i < sectionWordCounts.length; i++) {
    const parent = sectionWordCounts[i]!;
    if (parent.level <= 0) continue; // Preamble is not a parent container
    let sumWords = ownCounts[i]!.words;
    let sumChars = ownCounts[i]!.chars;
    for (let j = i + 1; j < sectionWordCounts.length; j++) {
      const child = sectionWordCounts[j]!;
      if (child.level <= parent.level) break;
      sumWords += ownCounts[j]!.words;
      sumChars += ownCounts[j]!.chars;
    }
    parent.words = sumWords;
    parent.chars = sumChars;
  }

  // 4. Build bibliography
  const styleDef = CITATION_STYLES.find(s => s.id === styleId) || CITATION_STYLES[0]!;
  const citedItems = orderedLitIds.map(id => ({
    seqNumber: idToSeqMap.get(id)!,
    litId: id,
    lit: literatureMap.get(id),
  }));

  const missingLitIds = citedItems.filter(c => !c.lit).map(c => c.litId);

  const bibSource = [...citedItems];
  if (styleDef.category === 'author_date') {
    bibSource.sort((a, b) => {
      const aAuth = (a.lit?.authors || '').toLowerCase();
      const bAuth = (b.lit?.authors || '').toLowerCase();
      if (aAuth !== bAuth) return aAuth.localeCompare(bAuth);
      return (Number(a.lit?.year) || 0) - (Number(b.lit?.year) || 0);
    });
  }

  const bibliographyItems = bibSource.map((item, idx) => {
    const displayNum = styleDef.category === 'author_date' ? idx + 1 : item.seqNumber;
    if (item.lit) {
      const formatted = formatBibliographyItem(displayNum, item.lit, styleId);
      return {
        displayNum,
        litId: item.litId,
        lit: item.lit,
        html: formatted.html,
        markdown: formatted.markdown,
      };
    }
    const missingText = `${displayNum}. [Literature #${item.litId} not found in library]`;
    return {
      displayNum,
      litId: item.litId,
      html: `<span style="color:#b91c1c;font-style:italic;">${missingText}</span>`,
      markdown: missingText,
    };
  });

  return {
    idToSeqMap,
    citedItems,
    bibliographyItems,
    figures,
    figureMap,
    equations,
    equationMap,
    headings,
    sectionWordCounts,
    totalWords,
    totalChars,
    missingLitIds,
  };
}

/**
 * Resolves citation and cross-reference nodes inside HTML to their final rendered strings
 * (used for PDF printing and plain-text diff comparison).
 */
export function resolveManuscriptHtmlForOutput(
  html: string,
  literatureMap: Map<number, LiteratureItem>,
  styleId: CitationStyleId
): { resolvedHtml: string; analysis: AnalyzedManuscript } {
  const analysis = analyzeManuscriptHtml(html, literatureMap, styleId);
  if (typeof DOMParser === 'undefined' || !html) {
    return { resolvedHtml: html, analysis };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement;

  // Replace citation nodes with formatted inline citations
  root.querySelectorAll('span[data-type="citation"]').forEach(el => {
    const raw = el.getAttribute('data-lit-ids') || '';
    const ids = raw
      .split(',')
      .map(s => parseInt(s.trim(), 10))
      .filter(n => !Number.isNaN(n) && n > 0);
    const fmt = formatInlineCitationLabel(ids, analysis.idToSeqMap, literatureMap, styleId);
    const span = doc.createElement(fmt.isSuperscript ? 'sup' : 'span');
    span.className = 'resolved-citation';
    if (fmt.isItalic) {
      const em = doc.createElement('em');
      em.textContent = fmt.text;
      span.appendChild(em);
    } else {
      span.textContent = fmt.text;
    }
    el.replaceWith(span);
  });

  // Replace cross-ref nodes with resolved labels (supports both Figures/Tables and Equations)
  root.querySelectorAll('span[data-type="cross-ref"]').forEach(el => {
    const targetId = el.getAttribute('data-target-fig-id') || '';
    const fig = analysis.figureMap.get(targetId);
    const eq = analysis.equationMap.get(targetId);
    const span = doc.createElement('span');
    span.className = 'resolved-cross-ref';
    span.textContent = fig ? fig.shortLabel : eq ? eq.shortLabel : '[Ref?]';
    el.replaceWith(span);
  });

  // Render display equation blocks via KaTeX for crisp vector PDF output
  root.querySelectorAll('div[data-type="math-block"]').forEach(el => {
    const eqId = el.getAttribute('data-eq-id') || '';
    const latex = el.getAttribute('data-latex') || '';
    const eq = analysis.equationMap.get(eqId);
    const wrapper = doc.createElement('div');
    wrapper.className = 'ms-print-equation';

    const expr = doc.createElement('div');
    expr.className = 'ms-print-equation-body';
    try {
      expr.innerHTML = katex.renderToString(latex || '\\text{ }', {
        displayMode: true,
        throwOnError: false,
      });
    } catch {
      expr.textContent = latex;
    }
    wrapper.appendChild(expr);

    if (eq?.numbered && eq.number > 0) {
      const numEl = doc.createElement('div');
      numEl.className = 'ms-print-equation-num';
      numEl.textContent = `(${eq.number})`;
      wrapper.appendChild(numEl);
    }

    el.replaceWith(wrapper);
  });

  // Render inline equation nodes via KaTeX for crisp vector PDF output
  root.querySelectorAll('span[data-type="math-inline"]').forEach(el => {
    const latex = el.getAttribute('data-latex') || '';
    const span = doc.createElement('span');
    span.className = 'ms-print-math-inline';
    try {
      span.innerHTML = katex.renderToString(latex || '\\text{ }', {
        displayMode: false,
        throwOnError: false,
      });
    } catch {
      span.textContent = latex;
    }
    el.replaceWith(span);
  });

  // Render figure blocks cleanly
  root.querySelectorAll('figure[data-type="figure-block"]').forEach(el => {
    const figId = el.getAttribute('data-fig-id') || '';
    const fig = analysis.figureMap.get(figId);
    const src = el.getAttribute('data-src') || '';
    const caption = el.getAttribute('data-caption') || '';
    const widthPct = el.getAttribute('data-width') || '85';

    const figure = doc.createElement('figure');
    figure.className = 'ms-print-figure';
    figure.style.textAlign = 'center';
    figure.style.margin = '14px auto';
    figure.style.pageBreakInside = 'avoid';

    if (src) {
      const img = doc.createElement('img');
      img.src = src;
      img.alt = caption || fig?.fullLabel || 'Figure';
      img.style.maxWidth = `${widthPct}%`;
      img.style.height = 'auto';
      img.style.display = 'block';
      img.style.margin = '0 auto 6px auto';
      figure.appendChild(img);
    }

    const figcaption = doc.createElement('figcaption');
    figcaption.style.fontSize = '0.9em';
    figcaption.style.color = '#1f2937';
    figcaption.style.textAlign = 'left';
    figcaption.style.marginTop = '6px';
    const strong = doc.createElement('strong');
    strong.textContent = `${fig?.fullLabel || 'Figure'}. `;
    figcaption.appendChild(strong);
    figcaption.appendChild(doc.createTextNode(caption));
    figure.appendChild(figcaption);

    el.replaceWith(figure);
  });

  // Strip editor-only section marker attributes from export/print output
  root.querySelectorAll('[data-section-level], [data-section-title], [data-section-badge]').forEach(el => {
    el.removeAttribute('data-section-level');
    el.removeAttribute('data-section-title');
    el.removeAttribute('data-section-badge');
  });

  return { resolvedHtml: root.innerHTML, analysis };
}

/**
 * Extracts structured paragraphs with resolved citations/cross-refs for clean diffing.
 */
export function extractResolvedPlainText(
  html: string,
  literatureMap: Map<number, LiteratureItem>,
  styleId: CitationStyleId
): string {
  const { resolvedHtml } = resolveManuscriptHtmlForOutput(html, literatureMap, styleId);
  if (typeof DOMParser === 'undefined') return resolvedHtml.replace(/<[^>]+>/g, ' ');
  const doc = new DOMParser().parseFromString(`<div>${resolvedHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement;
  const blocks: string[] = [];
  Array.from(root.children).forEach(el => {
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (txt) blocks.push(txt);
  });
  return blocks.join('\n\n');
}

export interface DetectedRawCitation {
  rawMatch: string;
  contextSnippet: string;
  suggestedLitIds: number[];
  confidence: 'high' | 'medium' | 'none';
}

/**
 * Scans HTML plain text for unlinked raw citations (e.g. "(Smith et al., 2023)" or "(Tanaka & Sato, 2021)")
 * typically left over from imported .docx manuscripts, and proposes matches from LabFlow's literature library.
 */
export function detectRawCitationsInHtml(
  html: string,
  literatures: LiteratureItem[]
): DetectedRawCitation[] {
  if (typeof DOMParser === 'undefined' || !html) return [];
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement;
  // Remove already-linked smart citations so we don't re-detect them
  root.querySelectorAll('span[data-type="citation"]').forEach(el => el.remove());
  const text = root.textContent || '';

  // Match parenthetical author-year citations like (Smith et al., 2023) or (Smith and Jones, 2021; Doe, 2020)
  const regex = /\(([A-Z][A-Za-z\u00C0-\u024F\-']+(?:\s+(?:et\s+al\.?|and\s+[A-Z][A-Za-z\-']+|&\s+[A-Z][A-Za-z\-']+))?,?\s*(?:19|20)\d{2}[a-z]?(?:\s*;\s*[A-Z][A-Za-z\u00C0-\u024F\-']+(?:\s+(?:et\s+al\.?|and\s+[A-Z][A-Za-z\-']+|&\s+[A-Z][A-Za-z\-']+))?,?\s*(?:19|20)\d{2}[a-z]?)*)\)/g;

  const seen = new Set<string>();
  const results: DetectedRawCitation[] = [];
  let match: RegExpExecArray | null;

  // Pre-parse literature authors for fast matching
  const indexedLits = literatures.map(lit => ({
    lit,
    parsedAuthors: parseAuthors(lit.authors),
    yearStr: lit.year ? String(lit.year) : '',
  }));

  while ((match = regex.exec(text)) !== null) {
    const rawMatch = match[0]!;
    if (seen.has(rawMatch)) continue;
    seen.add(rawMatch);

    const inner = match[1]!;
    const subParts = inner.split(';').map(s => s.trim()).filter(Boolean);
    const matchedIds: number[] = [];

    for (const part of subParts) {
      const yearMatch = part.match(/(19|20)\d{2}/);
      const surnameMatch = part.match(/^([A-Z][A-Za-z\u00C0-\u024F\-']+)/);
      const yr = yearMatch ? yearMatch[0] : '';
      const surname = surnameMatch ? surnameMatch[1]!.toLowerCase() : '';

      if (surname && yr) {
        const hit = indexedLits.find(
          item =>
            item.yearStr === yr &&
            item.parsedAuthors.some(a => a.lastName.toLowerCase() === surname)
        );
        if (hit && !matchedIds.includes(hit.lit.id)) {
          matchedIds.push(hit.lit.id);
        }
      }
    }

    const startIdx = Math.max(0, match.index - 40);
    const endIdx = Math.min(text.length, match.index + rawMatch.length + 40);
    const contextSnippet =
      (startIdx > 0 ? '…' : '') +
      text.slice(startIdx, endIdx).replace(/\s+/g, ' ') +
      (endIdx < text.length ? '…' : '');

    results.push({
      rawMatch,
      contextSnippet,
      suggestedLitIds: matchedIds,
      confidence:
        matchedIds.length === subParts.length && matchedIds.length > 0
          ? 'high'
          : matchedIds.length > 0
          ? 'medium'
          : 'none',
    });
  }

  return results;
}
