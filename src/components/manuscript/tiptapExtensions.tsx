import React, { createContext, useContext, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Extension, Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import katex from 'katex';
import { BookOpen, Image as ImageIcon, Trash2, Link2, ExternalLink, Maximize2, Sigma, Edit3, Hash } from 'lucide-react';
import i18n from '../../i18n';
import type { LiteratureItem } from '../../types';
import {
  type CitationStyleId,
  formatInlineCitationLabel,
} from '../../utils/citationEngine';
import type { AnalyzedEquation, AnalyzedFigure, FigureKind } from './manuscriptUtils';

export interface ManuscriptEditorContextValue {
  idToSeqMap: Map<number, number>;
  literatureMap: Map<number, LiteratureItem>;
  citationStyle: CitationStyleId;
  figureMap: Map<string, AnalyzedFigure>;
  equationMap?: Map<string, AnalyzedEquation>;
  onClickCitation?: (litIds: number[], nodePos: number) => void;
  onOpenLitPdf?: (lit: LiteratureItem) => void;
  onInsertCrossRefForFigure?: (figId: string) => void;
  onInsertCrossRefForEquation?: (eqId: string) => void;
  onEditEquation?: (params: {
    mode: 'block' | 'inline';
    latex: string;
    numbered: boolean;
    eqId?: string;
    nodePos: number;
  }) => void;
}

export const ManuscriptEditorContext = createContext<ManuscriptEditorContextValue>({
  idToSeqMap: new Map(),
  literatureMap: new Map(),
  citationStyle: 'nature',
  figureMap: new Map(),
});

// ─── 1. Smart Citation Inline Node ──────────────────────────────────────────

const CitationNodeView: React.FC<NodeViewProps> = ({ node, selected, getPos }) => {
  const { i18n: i18nInst } = useTranslation();
  const isEn = i18nInst.language?.startsWith('en');
  const ctx = useContext(ManuscriptEditorContext);
  const rawIds: string = node.attrs.litIds || '';
  const litIds = rawIds
    .split(',')
    .map(s => parseInt(s.trim(), 10))
    .filter(n => !Number.isNaN(n) && n > 0);

  const formatted = formatInlineCitationLabel(
    litIds,
    ctx.idToSeqMap,
    ctx.literatureMap,
    ctx.citationStyle
  );

  const missingAny = litIds.some(id => !ctx.literatureMap.has(id));
  const tooltipLines = litIds.map(id => {
    const lit = ctx.literatureMap.get(id);
    if (!lit) return `#${id} (${isEn ? 'Not found in Literature' : '文献管理に見つかりません'})`;
    return `${lit.authors ? lit.authors.split(',')[0] : 'Unknown'} (${lit.year || 'n.d.'}) — ${lit.title}`;
  });

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = typeof getPos === 'function' ? getPos() : -1;
    if (ctx.onClickCitation && typeof pos === 'number' && pos >= 0) {
      ctx.onClickCitation(litIds, pos);
    }
  };

  return (
    <NodeViewWrapper
      as="span"
      className={`ms-citation-chip inline-flex items-baseline cursor-pointer select-none transition-all rounded px-0.5 mx-[1px] ${
        missingAny
          ? 'bg-red-100 text-red-700 border border-red-300'
          : selected
          ? 'bg-indigo-200 text-indigo-900 ring-2 ring-indigo-500'
          : 'bg-indigo-50/90 text-indigo-800 hover:bg-indigo-100 border-b border-indigo-300'
      }`}
      title={tooltipLines.join('\n') + (isEn ? '\n(Click to edit citation / view PDF)' : '\n(クリックで引用を編集・PDF確認)')}
      onClick={handleClick}
      contentEditable={false}
    >
      {formatted.isSuperscript ? (
        <sup className="font-semibold text-[0.75em] leading-none">{formatted.text}</sup>
      ) : formatted.isItalic ? (
        <em className="font-medium">{formatted.text}</em>
      ) : (
        <span className="font-medium">{formatted.text}</span>
      )}
    </NodeViewWrapper>
  );
};

export const CitationNode = Node.create({
  name: 'citation',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      litIds: {
        default: '',
        parseHTML: el => el.getAttribute('data-lit-ids') || '',
        renderHTML: attrs => ({ 'data-lit-ids': attrs.litIds || '' }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="citation"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-type': 'citation' }),
      `[@lit:${HTMLAttributes['data-lit-ids'] || ''}]`,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CitationNodeView);
  },
});

// ─── 2. Cross-Reference Inline Node (Fig. 1 / Table 1) ──────────────────────

const CrossRefNodeView: React.FC<NodeViewProps> = ({ node, selected }) => {
  const { i18n: i18nInst } = useTranslation();
  const isEn = i18nInst.language?.startsWith('en');
  const ctx = useContext(ManuscriptEditorContext);
  const targetFigId: string = node.attrs.targetFigId || '';
  const fig = ctx.figureMap.get(targetFigId);
  const eq = ctx.equationMap?.get(targetFigId);
  const resolved = fig || eq;

  return (
    <NodeViewWrapper
      as="span"
      className={`ms-crossref-chip inline-flex items-center gap-0.5 cursor-pointer select-none rounded px-1 mx-[1px] font-medium transition-all ${
        !resolved
          ? 'bg-red-100 text-red-700 border border-red-300'
          : selected
          ? 'bg-emerald-200 text-emerald-900 ring-2 ring-emerald-500'
          : eq
          ? 'bg-violet-50 text-violet-800 hover:bg-violet-100 border-b border-violet-300'
          : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border-b border-emerald-300'
      }`}
      title={
        fig
          ? `${fig.fullLabel}: ${fig.caption}`
          : eq
          ? `${eq.fullLabel}: ${eq.latex}`
          : isEn
          ? 'Referenced figure/table/equation has been deleted'
          : '参照先の図表・数式が削除されています'
      }
      contentEditable={false}
    >
      <span>{fig ? fig.shortLabel : eq ? eq.shortLabel : '[Broken Ref]'}</span>
    </NodeViewWrapper>
  );
};

export const CrossRefNode = Node.create({
  name: 'crossRef',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      targetFigId: {
        default: '',
        parseHTML: el => el.getAttribute('data-target-fig-id') || '',
        renderHTML: attrs => ({ 'data-target-fig-id': attrs.targetFigId || '' }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="cross-ref"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-type': 'cross-ref' }),
      '[Ref]',
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CrossRefNodeView);
  },
});

// ─── 3. Auto-Numbered Figure / Table Block Node ─────────────────────────────

const FigureBlockNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, deleteNode, selected }) => {
  const { i18n: i18nInst } = useTranslation();
  const isEn = i18nInst.language?.startsWith('en');
  const ctx = useContext(ManuscriptEditorContext);
  const figId: string = node.attrs.figId || '';
  const kind: FigureKind = node.attrs.kind || 'figure';
  const src: string = node.attrs.src || '';
  const caption: string = node.attrs.caption || '';
  const width: number = Number(node.attrs.width) || 85;

  const analyzed = ctx.figureMap.get(figId);
  const label = analyzed?.fullLabel || (kind === 'table' ? 'Table' : 'Figure');

  return (
    <NodeViewWrapper
      as="figure"
      className={`ms-figure-block my-4 p-3 rounded-lg border transition-all bg-slate-50/70 ${
        selected ? 'border-indigo-500 ring-2 ring-indigo-300/60' : 'border-slate-200 hover:border-slate-300'
      }`}
      contentEditable={false}
    >
      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-200 text-[11px] text-slate-600 no-print">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
            <ImageIcon className="w-3 h-3" />
            {label}
          </span>
          <select
            value={kind}
            onChange={(e) => updateAttributes({ kind: e.target.value })}
            className="bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[11px] text-slate-700 outline-none"
          >
            <option value="figure">Figure</option>
            <option value="table">Table</option>
            <option value="supp_figure">Supplementary Fig.</option>
            <option value="supp_table">Supplementary Table</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          {src && (
            <label className="flex items-center gap-1 text-[11px] text-slate-500">
              <Maximize2 className="w-3 h-3" />
              <input
                type="range"
                min={30}
                max={100}
                step={5}
                value={width}
                onChange={(e) => updateAttributes({ width: Number(e.target.value) })}
                className="w-16 accent-indigo-600"
              />
              <span>{width}%</span>
            </label>
          )}
          {ctx.onInsertCrossRefForFigure && (
            <button
              type="button"
              onClick={() => ctx.onInsertCrossRefForFigure?.(figId)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors"
              title={isEn ? 'Insert cross-reference to this figure/table at cursor' : '本文カーソル位置にこの図表の相互参照を挿入'}
            >
              <Link2 className="w-3 h-3" />
              <span>{isEn ? 'Insert Ref' : '参照を挿入'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => deleteNode()}
            className="p-1 rounded hover:bg-red-100 text-slate-400 hover:text-red-600 transition-colors"
            title={isEn ? 'Delete figure/table block' : '図表ブロックを削除'}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Image preview */}
      {src && (
        <div className="flex justify-center my-2">
          <img
            src={src}
            alt={caption || label}
            style={{ width: `${width}%`, maxWidth: '100%' }}
            className="rounded border border-slate-200 object-contain bg-white"
          />
        </div>
      )}

      {/* Editable Caption */}
      <figcaption className="mt-2 flex items-start gap-1.5 text-sm text-slate-800">
        <span className="font-bold whitespace-nowrap pt-1">{label}.</span>
        <textarea
          value={caption}
          onChange={(e) => updateAttributes({ caption: e.target.value })}
          rows={Math.max(1, Math.min(4, Math.ceil((caption.length || 1) / 70)))}
          placeholder={isEn ? 'Enter figure/table caption (title, description, statistics, etc.)...' : '図表キャプション（タイトル・説明・統計情報など）を入力...'}
          className="flex-1 bg-white/80 focus:bg-white border border-transparent focus:border-indigo-300 rounded px-2 py-1 text-sm text-slate-800 outline-none resize-y leading-snug"
        />
      </figcaption>
    </NodeViewWrapper>
  );
};

export const FigureBlockNode = Node.create({
  name: 'figureBlock',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      figId: {
        default: () => `fig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        parseHTML: el => el.getAttribute('data-fig-id') || `fig_${Date.now()}`,
        renderHTML: attrs => ({ 'data-fig-id': attrs.figId }),
      },
      kind: {
        default: 'figure',
        parseHTML: el => el.getAttribute('data-kind') || 'figure',
        renderHTML: attrs => ({ 'data-kind': attrs.kind || 'figure' }),
      },
      src: {
        default: '',
        parseHTML: el => el.getAttribute('data-src') || '',
        renderHTML: attrs => ({ 'data-src': attrs.src || '' }),
      },
      caption: {
        default: '',
        parseHTML: el => el.getAttribute('data-caption') || '',
        renderHTML: attrs => ({ 'data-caption': attrs.caption || '' }),
      },
      width: {
        default: 85,
        parseHTML: el => Number(el.getAttribute('data-width')) || 85,
        renderHTML: attrs => ({ 'data-width': String(attrs.width || 85) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'figure[data-type="figure-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['figure', mergeAttributes(HTMLAttributes, { 'data-type': 'figure-block' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FigureBlockNodeView);
  },
});

// ─── 4. Word-Editable Math Equation Block Node (LaTeX -> KaTeX + Word OMML) ─

const MathBlockNodeView: React.FC<NodeViewProps> = ({
  node,
  selected,
  updateAttributes,
  deleteNode,
  getPos,
}) => {
  const { i18n: i18nInst } = useTranslation();
  const isEn = i18nInst.language?.startsWith('en');
  const ctx = useContext(ManuscriptEditorContext);

  const eqId: string = node.attrs.eqId || '';
  const latex: string = node.attrs.latex || '';
  const numbered: boolean = node.attrs.numbered !== false;
  const analyzed = ctx.equationMap?.get(eqId);

  const rendered = useMemo(() => {
    if (!latex.trim()) return { html: '', error: null as string | null };
    try {
      return {
        html: katex.renderToString(latex, { displayMode: true, throwOnError: true }),
        error: null,
      };
    } catch (err: any) {
      return {
        html: katex.renderToString(latex, { displayMode: true, throwOnError: false }),
        error: err?.message || 'LaTeX syntax warning',
      };
    }
  }, [latex]);

  const handleOpenEdit = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = typeof getPos === 'function' ? getPos() : -1;
    if (ctx.onEditEquation && typeof pos === 'number' && pos >= 0) {
      ctx.onEditEquation({ mode: 'block', latex, numbered, eqId, nodePos: pos });
    }
  };

  return (
    <NodeViewWrapper
      as="div"
      className={`ms-math-block group relative my-4 px-4 py-3 rounded-lg border transition-all select-none ${
        selected
          ? 'border-teal-500 ring-2 ring-teal-200 bg-teal-50/35'
          : 'border-slate-200 hover:border-teal-300 bg-slate-50/50'
      }`}
      contentEditable={false}
    >
      {/* Top hover toolbar */}
      <div className="flex items-center justify-between gap-2 mb-1 opacity-75 group-hover:opacity-100 transition-opacity text-[11px]">
        <div className="flex items-center gap-1.5 text-slate-600">
          <Sigma className="w-3.5 h-3.5 text-teal-600" />
          <span className="font-semibold">
            {numbered && analyzed?.number ? `Eq. (${analyzed.number})` : isEn ? 'Equation' : '数式ブロック'}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-700 text-[10px] font-medium">
            {isEn ? 'Word Editable (OMML)' : 'Word編集可 (OMML)'}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleOpenEdit}
            className="px-2 py-0.5 rounded bg-teal-600 hover:bg-teal-700 text-white text-[10.5px] font-semibold flex items-center gap-1 transition-colors"
            title={isEn ? 'Edit LaTeX equation' : 'LaTeX数式を編集'}
          >
            <Edit3 className="w-3 h-3" />
            <span>{isEn ? 'Edit' : '編集'}</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              updateAttributes({ numbered: !numbered });
            }}
            className={`px-1.5 py-0.5 rounded border text-[10.5px] font-medium flex items-center gap-0.5 transition-colors ${
              numbered
                ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                : 'bg-slate-100 border-slate-200 text-slate-400 hover:text-slate-600'
            }`}
            title={isEn ? 'Toggle right-aligned equation number (1)' : '数式番号 (1) の表示 ON/OFF'}
          >
            <Hash className="w-3 h-3" />
            <span>{numbered ? (isEn ? 'Num ON' : '番号ON') : (isEn ? 'Num OFF' : '番号OFF')}</span>
          </button>
          {numbered && ctx.onInsertCrossRefForEquation && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                ctx.onInsertCrossRefForEquation!(eqId);
              }}
              className="px-1.5 py-0.5 rounded bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-700 text-[10.5px] font-medium flex items-center gap-0.5 transition-colors"
              title={isEn ? 'Insert cross-reference to this equation' : 'この数式への相互参照 (Eq. N) を本文に挿入'}
            >
              <Link2 className="w-3 h-3" />
              <span>{isEn ? 'Ref' : '参照'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteNode();
            }}
            className="p-1 rounded hover:bg-red-100 text-slate-400 hover:text-red-600 transition-colors"
            title={isEn ? 'Delete equation block' : '数式ブロックを削除'}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Rendered equation + right-aligned number */}
      <div
        onClick={handleOpenEdit}
        className="flex items-center cursor-pointer py-1.5 px-2 rounded hover:bg-white/80 transition-colors"
        title={isEn ? 'Click to edit LaTeX equation' : 'クリックして LaTeX 数式を編集'}
      >
        <div className="w-10 flex-shrink-0" />
        <div className="flex-1 text-center overflow-x-auto text-slate-900">
          {latex.trim() ? (
            <div dangerouslySetInnerHTML={{ __html: rendered.html }} />
          ) : (
            <span className="text-xs text-slate-400 italic">
              {isEn ? 'Click to enter LaTeX equation...' : 'クリックして LaTeX 数式を入力...'}
            </span>
          )}
        </div>
        <div className="w-10 flex-shrink-0 text-right text-sm font-serif text-slate-700">
          {numbered && analyzed?.number ? `(${analyzed.number})` : ''}
        </div>
      </div>

      {rendered.error && (
        <div className="mt-1 text-[10.5px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-0.5 font-mono truncate">
          {rendered.error}
        </div>
      )}
    </NodeViewWrapper>
  );
};

export const MathBlockNode = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      eqId: {
        default: () => `eq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        parseHTML: el => el.getAttribute('data-eq-id') || `eq_${Date.now()}`,
        renderHTML: attrs => ({ 'data-eq-id': attrs.eqId }),
      },
      latex: {
        default: '',
        parseHTML: el => el.getAttribute('data-latex') || el.textContent || '',
        renderHTML: attrs => ({ 'data-latex': attrs.latex || '' }),
      },
      numbered: {
        default: true,
        parseHTML: el => el.getAttribute('data-numbered') !== 'false',
        renderHTML: attrs => ({ 'data-numbered': attrs.numbered === false ? 'false' : 'true' }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="math-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'math-block' }), HTMLAttributes['data-latex'] || ''];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathBlockNodeView);
  },
});

// ─── 5. Word-Editable Inline Math Node (LaTeX -> KaTeX + Inline Word OMML) ──

const MathInlineNodeView: React.FC<NodeViewProps> = ({ node, selected, getPos }) => {
  const { i18n: i18nInst } = useTranslation();
  const isEn = i18nInst.language?.startsWith('en');
  const ctx = useContext(ManuscriptEditorContext);
  const latex: string = node.attrs.latex || '';

  const html = useMemo(() => {
    try {
      return katex.renderToString(latex || 'x', { displayMode: false, throwOnError: false });
    } catch {
      return latex;
    }
  }, [latex]);

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = typeof getPos === 'function' ? getPos() : -1;
    if (ctx.onEditEquation && typeof pos === 'number' && pos >= 0) {
      ctx.onEditEquation({ mode: 'inline', latex, numbered: false, nodePos: pos });
    }
  };

  return (
    <NodeViewWrapper
      as="span"
      onClick={handleClick}
      contentEditable={false}
      title={`${latex}\n${isEn ? '(Click to edit inline equation — exports as editable Word OMML)' : '(クリックでインライン数式を編集 — Word 上で編集可能な OMML として出力)'}`}
      className={`ms-math-inline inline-flex items-baseline cursor-pointer rounded px-1 mx-[1px] transition-all text-slate-900 ${
        selected
          ? 'bg-teal-100 ring-2 ring-teal-500'
          : 'bg-teal-50/70 hover:bg-teal-100/80 border-b border-teal-300/80'
      }`}
    >
      <span dangerouslySetInnerHTML={{ __html: html }} />
    </NodeViewWrapper>
  );
};

export const MathInlineNode = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: el => el.getAttribute('data-latex') || el.textContent || '',
        renderHTML: attrs => ({ 'data-latex': attrs.latex || '' }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="math-inline"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'math-inline' }), HTMLAttributes['data-latex'] || ''];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathInlineNodeView);
  },
});

// ─── 6. Custom Section Start Marker Extension (independent of H1-H4) ────────

export const SectionMarkerExtension = Extension.create({
  name: 'sectionMarker',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'blockquote'],
        attributes: {
          sectionLevel: {
            default: null,
            keepOnSplit: false,
            parseHTML: el => {
              const raw = el.getAttribute('data-section-level');
              if (raw === 'none' || raw === '0') return 0;
              if (raw === '1' || raw === '2' || raw === '3' || raw === '4') {
                return parseInt(raw, 10);
              }
              return null;
            },
            renderHTML: attrs => {
              const lvl = attrs.sectionLevel;
              if (lvl === 0) {
                return {
                  'data-section-level': 'none',
                  'data-section-badge': i18n.language?.startsWith('en') ? '§ Excluded' : '§ 見出し除外',
                };
              }
              if (lvl === 1 || lvl === 2 || lvl === 3 || lvl === 4) {
                const titleStr =
                  typeof attrs.sectionTitle === 'string' && attrs.sectionTitle.trim()
                    ? attrs.sectionTitle.trim()
                    : '';
                return {
                  'data-section-level': String(lvl),
                  'data-section-badge': titleStr ? `§ L${lvl} · ${titleStr}` : `§ L${lvl}`,
                };
              }
              return {};
            },
          },
          sectionTitle: {
            default: null,
            keepOnSplit: false,
            parseHTML: el => {
              const raw = el.getAttribute('data-section-title');
              return raw && raw.trim() ? raw.trim() : null;
            },
            renderHTML: attrs => {
              const lvl = attrs.sectionLevel;
              if (
                (lvl === 1 || lvl === 2 || lvl === 3 || lvl === 4) &&
                typeof attrs.sectionTitle === 'string' &&
                attrs.sectionTitle.trim()
              ) {
                return { 'data-section-title': attrs.sectionTitle.trim() };
              }
              return {};
            },
          },
        },
      },
    ];
  },
});

// Re-export icons used for quick reference popovers
export { BookOpen, ExternalLink };
