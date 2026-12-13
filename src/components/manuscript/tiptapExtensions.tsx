import React, { createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { Extension, Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { BookOpen, Image as ImageIcon, Trash2, Link2, ExternalLink, Maximize2 } from 'lucide-react';
import i18n from '../../i18n';
import type { LiteratureItem } from '../../types';
import {
  type CitationStyleId,
  formatInlineCitationLabel,
} from '../../utils/citationEngine';
import type { AnalyzedFigure, FigureKind } from './manuscriptUtils';

export interface ManuscriptEditorContextValue {
  idToSeqMap: Map<number, number>;
  literatureMap: Map<number, LiteratureItem>;
  citationStyle: CitationStyleId;
  figureMap: Map<string, AnalyzedFigure>;
  onClickCitation?: (litIds: number[], nodePos: number) => void;
  onOpenLitPdf?: (lit: LiteratureItem) => void;
  onInsertCrossRefForFigure?: (figId: string) => void;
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

  return (
    <NodeViewWrapper
      as="span"
      className={`ms-crossref-chip inline-flex items-center gap-0.5 cursor-pointer select-none rounded px-1 mx-[1px] font-medium transition-all ${
        !fig
          ? 'bg-red-100 text-red-700 border border-red-300'
          : selected
          ? 'bg-emerald-200 text-emerald-900 ring-2 ring-emerald-500'
          : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border-b border-emerald-300'
      }`}
      title={fig ? `${fig.fullLabel}: ${fig.caption}` : (isEn ? 'Referenced figure/table has been deleted' : '参照先の図表が削除されています')}
      contentEditable={false}
    >
      <span>{fig ? fig.shortLabel : '[Broken Ref]'}</span>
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

// ─── 4. Custom Section Start Marker Extension (independent of H1-H4) ────────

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
