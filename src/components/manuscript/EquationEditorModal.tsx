import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import katex from 'katex';
import { X, Sigma, Check, Hash, Sparkles, AlertTriangle } from 'lucide-react';

export interface EquationEditorModalProps {
  isOpen: boolean;
  initialMode?: 'block' | 'inline';
  initialLatex?: string;
  initialNumbered?: boolean;
  isEditing?: boolean;
  onClose: () => void;
  onSubmit: (payload: { mode: 'block' | 'inline'; latex: string; numbered: boolean }) => void;
}

interface MathSnippet {
  label: string;
  latex: string;
  descJa?: string;
  descEn?: string;
}

const STRUCTURE_SNIPPETS: MathSnippet[] = [
  { label: 'a / b', latex: '\\frac{a}{b}', descJa: '分数', descEn: 'Fraction' },
  { label: '√x', latex: '\\sqrt{x}', descJa: '平方根', descEn: 'Square root' },
  { label: 'ⁿ√x', latex: '\\sqrt[n]{x}', descJa: 'n乗根', descEn: 'n-th root' },
  { label: 'xⁿ', latex: 'x^{n}', descJa: '上付き', descEn: 'Superscript' },
  { label: 'xᵢ', latex: 'x_{i}', descJa: '下付き', descEn: 'Subscript' },
  { label: 'xᵢⁿ', latex: 'x_{i}^{n}', descJa: '上下付き', descEn: 'Sub + Sup' },
  { label: '∑', latex: '\\sum_{i=1}^{n} x_i', descJa: '総和', descEn: 'Summation' },
  { label: '∫', latex: '\\int_{a}^{b} f(x)\\,dx', descJa: '定積分', descEn: 'Integral' },
  { label: 'lim', latex: '\\lim_{x \\to 0} ', descJa: '極限', descEn: 'Limit' },
  { label: '( )', latex: '\\left(  \\right)', descJa: '伸縮丸括弧', descEn: 'Parentheses' },
  { label: '[ ]', latex: '\\left[  \\right]', descJa: '伸縮角括弧', descEn: 'Brackets' },
  { label: 'x̄', latex: '\\bar{x}', descJa: '平均バー', descEn: 'Mean bar' },
  { label: 'Text', latex: '\\text{unit}', descJa: '立体テキスト', descEn: 'Upright text' },
];

const SYMBOL_SNIPPETS: MathSnippet[] = [
  { label: 'α', latex: '\\alpha' },
  { label: 'β', latex: '\\beta' },
  { label: 'γ', latex: '\\gamma' },
  { label: 'δ', latex: '\\delta' },
  { label: 'Δ', latex: '\\Delta' },
  { label: 'ε', latex: '\\varepsilon' },
  { label: 'θ', latex: '\\theta' },
  { label: 'λ', latex: '\\lambda' },
  { label: 'μ', latex: '\\mu' },
  { label: 'π', latex: '\\pi' },
  { label: 'ρ', latex: '\\rho' },
  { label: 'σ', latex: '\\sigma' },
  { label: 'Σ', latex: '\\Sigma' },
  { label: 'φ', latex: '\\varphi' },
  { label: 'ω', latex: '\\omega' },
  { label: '±', latex: '\\pm' },
  { label: '×', latex: '\\times' },
  { label: '·', latex: '\\cdot' },
  { label: '≈', latex: '\\approx' },
  { label: '≠', latex: '\\neq' },
  { label: '≤', latex: '\\leq' },
  { label: '≥', latex: '\\geq' },
  { label: '∝', latex: '\\propto' },
  { label: '∞', latex: '\\infty' },
  { label: '→', latex: '\\to' },
  { label: '⇌', latex: '\\rightleftharpoons' },
  { label: '∂', latex: '\\partial' },
  { label: '°', latex: '\\degree' },
];

const LIFE_SCIENCE_TEMPLATES: Array<{ nameJa: string; nameEn: string; latex: string }> = [
  {
    nameJa: 'Michaelis–Menten 式（酵素反応速度）',
    nameEn: 'Michaelis–Menten Kinetics',
    latex: 'v = \\frac{V_{\\max}[S]}{K_m + [S]}',
  },
  {
    nameJa: 'RT-qPCR 相対発現量（2^-ΔΔCt 法）',
    nameEn: 'RT-qPCR Fold Change (2^-ΔΔCt)',
    latex: 'R = 2^{-\\Delta\\Delta C_t}',
  },
  {
    nameJa: 'Hill 式（協同結合）',
    nameEn: 'Hill Equation (Cooperative Binding)',
    latex: '\\theta = \\frac{[L]^n}{K_d + [L]^n}',
  },
  {
    nameJa: 'Henderson–Hasselbalch 式（pH 緩衝液）',
    nameEn: 'Henderson–Hasselbalch Equation',
    latex: '\\text{pH} = \\text{p}K_a + \\log_{10}\\left(\\frac{[\\text{A}^-]}{[\\text{HA}]}\\right)',
  },
  {
    nameJa: 'Lambert–Beer 則（吸光度）',
    nameEn: 'Beer–Lambert Law',
    latex: 'A = \\varepsilon \\cdot c \\cdot l',
  },
  {
    nameJa: '標本標準偏差（SD）',
    nameEn: 'Sample Standard Deviation (SD)',
    latex: 's = \\sqrt{\\frac{1}{N-1}\\sum_{i=1}^{N}(x_i - \\bar{x})^2}',
  },
  {
    nameJa: '化学平衡（可逆反応）',
    nameEn: 'Chemical Equilibrium',
    latex: 'E + S \\rightleftharpoons ES \\to E + P',
  },
  {
    nameJa: '正規分布（確率密度関数）',
    nameEn: 'Normal Distribution PDF',
    latex: 'f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}}\\exp\\left(-\\frac{(x - \\mu)^2}{2\\sigma^2}\\right)',
  },
];

export const EquationEditorModal: React.FC<EquationEditorModalProps> = ({
  isOpen,
  initialMode = 'block',
  initialLatex = '',
  initialNumbered = true,
  isEditing = false,
  onClose,
  onSubmit,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');

  const [mode, setMode] = useState<'block' | 'inline'>(initialMode);
  const [latex, setLatex] = useState(initialLatex);
  const [numbered, setNumbered] = useState(initialNumbered);
  const [paletteTab, setPaletteTab] = useState<'structures' | 'symbols' | 'templates'>('structures');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setLatex(initialLatex);
      setNumbered(initialNumbered);
      setTimeout(() => textareaRef.current?.focus(), 40);
    }
  }, [isOpen, initialMode, initialLatex, initialNumbered]);

  const preview = useMemo(() => {
    const trimmed = latex.trim();
    if (!trimmed) return { html: '', error: null as string | null };
    try {
      return {
        html: katex.renderToString(trimmed, {
          displayMode: mode === 'block',
          throwOnError: true,
        }),
        error: null,
      };
    } catch (err: any) {
      return {
        html: katex.renderToString(trimmed, {
          displayMode: mode === 'block',
          throwOnError: false,
        }),
        error: err?.message || (isEn ? 'Invalid LaTeX syntax' : 'LaTeX構文エラー'),
      };
    }
  }, [latex, mode, isEn]);

  if (!isOpen) return null;

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      setLatex(prev => prev + snippet);
      return;
    }
    const start = el.selectionStart ?? latex.length;
    const end = el.selectionEnd ?? latex.length;
    const next = latex.slice(0, start) + snippet + latex.slice(end);
    setLatex(next);
    setTimeout(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    }, 10);
  };

  const handleApply = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!latex.trim()) return;
    onSubmit({ mode, latex: latex.trim(), numbered: mode === 'block' ? numbered : false });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        style={{
          background: 'var(--bg-surface, #161b22)',
          borderColor: 'var(--border-default, rgba(255,255,255,0.14))',
          color: 'var(--text-primary, #f1f5f9)',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--border-default, rgba(255,255,255,0.1))' }}
        >
          <div className="flex items-center gap-2">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center"
              style={{ background: 'var(--color-primary-dim, rgba(20,184,166,0.16))', color: 'var(--color-primary, #14b8a6)' }}
            >
              <Sigma className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold leading-tight">
                {isEditing
                  ? isEn
                    ? 'Edit Word-Editable Equation (LaTeX)'
                    : '数式を編集（LaTeX / Word編集対応）'
                  : isEn
                  ? 'Insert Word-Editable Equation (LaTeX)'
                  : '数式ブロックを挿入（LaTeX / Word編集対応）'}
              </h3>
              <p className="text-[11px]" style={{ color: 'var(--text-secondary, #94a3b8)' }}>
                {isEn
                  ? 'Exports as native Microsoft Word OMML (<m:oMath>) — double-click to edit directly in Word.'
                  : 'Word (.docx) 出力時はネイティブ数式（OMML）に変換され、Word 上でそのまま再編集できます。'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleApply} className="p-4 space-y-3 overflow-y-auto custom-scrollbar">
          {/* Mode & Equation Number Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isEditing}
                onClick={() => setMode('block')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                  mode === 'block'
                    ? 'bg-teal-600 text-white border-teal-500'
                    : 'border-transparent hover:opacity-90'
                }`}
                style={
                  mode !== 'block'
                    ? { background: 'var(--bg-canvas, rgba(128,128,128,0.12))', color: 'var(--text-secondary)' }
                    : undefined
                }
              >
                {isEn ? 'Display Block (Centered)' : 'ブロック数式（中央揃え）'}
              </button>
              <button
                type="button"
                disabled={isEditing}
                onClick={() => setMode('inline')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                  mode === 'inline'
                    ? 'bg-teal-600 text-white border-teal-500'
                    : 'border-transparent hover:opacity-90'
                }`}
                style={
                  mode !== 'inline'
                    ? { background: 'var(--bg-canvas, rgba(128,128,128,0.12))', color: 'var(--text-secondary)' }
                    : undefined
                }
              >
                {isEn ? 'Inline Equation (In Text)' : 'インライン数式（文章中）'}
              </button>
            </div>

            {mode === 'block' && (
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={numbered}
                  onChange={e => setNumbered(e.target.checked)}
                  className="accent-teal-600 rounded"
                />
                <Hash className="w-3.5 h-3.5 text-teal-500" />
                <span>{isEn ? 'Right-aligned equation number (1)' : '右端に自動数式番号 (1) を表示'}</span>
              </label>
            )}
          </div>

          {/* Live KaTeX Preview Box (always white paper background for publication accuracy) */}
          <div className="rounded-lg border border-slate-200 bg-white text-slate-900 px-4 py-4 min-h-[78px] flex items-center justify-between gap-2">
            <div className="w-8 flex-shrink-0" />
            <div className="flex-1 text-center overflow-x-auto">
              {latex.trim() ? (
                <div dangerouslySetInnerHTML={{ __html: preview.html }} />
              ) : (
                <span className="text-xs text-slate-400 italic">
                  {isEn
                    ? 'Live preview appears here (e.g. v = \\frac{V_{\\max}[S]}{K_m + [S]})'
                    : 'ここにリアルタイムプレビューが表示されます（例: v = \\frac{V_{\\max}[S]}{K_m + [S]}）'}
                </span>
              )}
            </div>
            <div className="w-8 flex-shrink-0 text-right text-sm font-serif text-slate-500">
              {mode === 'block' && numbered ? '(1)' : ''}
            </div>
          </div>

          {preview.error && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-300 text-[11px] font-mono">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="truncate">{preview.error}</span>
            </div>
          )}

          {/* LaTeX Input */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                LaTeX
              </label>
              <span className="text-[10.5px]" style={{ color: 'var(--text-tertiary, #64748b)' }}>
                {isEn ? 'Ctrl + Enter to insert' : 'Ctrl + Enter で即挿入'}
              </span>
            </div>
            <textarea
              ref={textareaRef}
              value={latex}
              onChange={e => setLatex(e.target.value)}
              onKeyDown={e => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleApply();
                }
              }}
              rows={3}
              placeholder={
                isEn
                  ? 'Enter LaTeX without $...$, e.g.  v = \\frac{V_{\\max}[S]}{K_m + [S]}'
                  : '$...$ なしで LaTeX を入力（例: v = \\frac{V_{\\max}[S]}{K_m + [S]}）'
              }
              className="w-full rounded-lg border px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-teal-500/50 resize-y"
              style={{
                background: 'var(--bg-canvas, rgba(0,0,0,0.2))',
                borderColor: 'var(--border-default, rgba(255,255,255,0.16))',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {/* Quick MathType-style Palette */}
          <div
            className="rounded-lg border p-2.5 space-y-2"
            style={{
              background: 'var(--bg-canvas, rgba(0,0,0,0.12))',
              borderColor: 'var(--border-default, rgba(255,255,255,0.1))',
            }}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setPaletteTab('structures')}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  paletteTab === 'structures' ? 'bg-teal-600 text-white' : 'hover:opacity-80'
                }`}
                style={paletteTab !== 'structures' ? { color: 'var(--text-secondary)' } : undefined}
              >
                {isEn ? 'Structures' : 'よく使う構造'}
              </button>
              <button
                type="button"
                onClick={() => setPaletteTab('symbols')}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  paletteTab === 'symbols' ? 'bg-teal-600 text-white' : 'hover:opacity-80'
                }`}
                style={paletteTab !== 'symbols' ? { color: 'var(--text-secondary)' } : undefined}
              >
                {isEn ? 'Greek & Symbols' : 'ギリシャ文字・記号'}
              </button>
              <button
                type="button"
                onClick={() => setPaletteTab('templates')}
                className={`px-2.5 py-1 rounded-md flex items-center gap-1 transition-colors ${
                  paletteTab === 'templates' ? 'bg-teal-600 text-white' : 'hover:opacity-80'
                }`}
                style={paletteTab !== 'templates' ? { color: 'var(--text-secondary)' } : undefined}
              >
                <Sparkles className="w-3 h-3" />
                <span>{isEn ? 'Life-Science Presets' : '生命科学テンプレート'}</span>
              </button>
            </div>

            {paletteTab === 'structures' && (
              <div className="flex flex-wrap gap-1.5">
                {STRUCTURE_SNIPPETS.map(s => (
                  <button
                    key={s.latex}
                    type="button"
                    onClick={() => insertAtCursor(s.latex)}
                    title={`${isEn ? s.descEn : s.descJa}: ${s.latex}`}
                    className="px-2.5 py-1 rounded-md border text-xs font-mono hover:border-teal-500 transition-colors"
                    style={{
                      background: 'var(--bg-surface)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            {paletteTab === 'symbols' && (
              <div className="flex flex-wrap gap-1">
                {SYMBOL_SNIPPETS.map(s => (
                  <button
                    key={s.latex}
                    type="button"
                    onClick={() => insertAtCursor(`${s.latex} `)}
                    title={s.latex}
                    className="w-8 h-7 rounded-md border text-xs font-serif flex items-center justify-center hover:border-teal-500 transition-colors"
                    style={{
                      background: 'var(--bg-surface)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            {paletteTab === 'templates' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                {LIFE_SCIENCE_TEMPLATES.map(tpl => (
                  <button
                    key={tpl.latex}
                    type="button"
                    onClick={() => setLatex(tpl.latex)}
                    className="text-left p-2 rounded-lg border hover:border-teal-500 transition-colors"
                    style={{
                      background: 'var(--bg-surface)',
                      borderColor: 'var(--border-default)',
                    }}
                  >
                    <div className="text-[11px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                      {isEn ? tpl.nameEn : tpl.nameJa}
                    </div>
                    <div className="text-[10px] font-mono truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {tpl.latex}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Footer actions */}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border text-xs font-semibold hover:opacity-85 transition-opacity"
              style={{
                borderColor: 'var(--border-default)',
                color: 'var(--text-secondary)',
              }}
            >
              {isEn ? 'Cancel' : 'キャンセル'}
            </button>
            <button
              type="submit"
              disabled={!latex.trim()}
              className="px-4 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                {isEditing
                  ? isEn
                    ? 'Update Equation'
                    : '数式を更新'
                  : isEn
                  ? 'Insert Equation'
                  : '数式を挿入'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
