import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Sparkles, X, Loader2, Copy, Plus, Replace, Check } from 'lucide-react';
import { api } from '../../api/client';

export type GeminiModalProps =
  | {
      isOpen: boolean;
      onClose: () => void;
      mode: 'notebook';
      title: string;
      content: string;
      onAppend: (text: string) => void;
      onReplace: (text: string) => void;
      onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
    }
  | {
      isOpen: boolean;
      onClose: () => void;
      mode: 'literature';
      literature: {
        id: number;
        title: string;
        authors?: string;
        journal?: string;
        year?: number | null;
        doi?: string;
        abstract?: string;
        notes?: string;
      };
      onSaveToNotes: (summaryText: string) => Promise<void>;
      onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
    }
  | {
      isOpen: boolean;
      onClose: () => void;
      mode: 'sequence';
      sequenceName: string;
      sequenceContext: Record<string, any>;
      onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
    };

export const GeminiAssistModal: React.FC<GeminiModalProps> = (props) => {
  const { isOpen, onClose, mode, onNotify } = props;
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');

  const [notebookAction, setNotebookAction] = useState<'organize' | 'summarize' | 'protocol_checklist' | 'custom'>('organize');
  const [seqAction, setSeqAction] = useState<'cloning_strategy' | 'primer_troubleshoot' | 'construct_review' | 'custom'>('cloning_strategy');
  const [instruction, setInstruction] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [resultText, setResultText] = useState('');
  const [usedModel, setUsedModel] = useState('');

  useEffect(() => {
    if (isOpen) {
      setResultText('');
      setUsedModel('');
    }
  }, [isOpen, mode]);

  if (!isOpen) return null;

  const handleRun = async () => {
    setLoading(true);
    setResultText('');
    try {
      if (mode === 'notebook') {
        if (!props.content.trim() && notebookAction !== 'custom') {
          onNotify(
            'warning',
            isEn
              ? 'Notebook content is empty. Please enter some content before running.'
              : 'ノート本文が空です。内容を入力してから実行してください。'
          );
          setLoading(false);
          return;
        }
        const res = await api.post<{ text: string; model: string }>('/ai/notebook', {
          action: notebookAction,
          title: props.title,
          content: props.content,
          instruction: instruction.trim(),
        });
        setResultText(res.text || '');
        setUsedModel(res.model || '');
      } else if (mode === 'literature') {
        const lit = props.literature;
        const res = await api.post<{ text: string; model: string }>('/ai/literature', {
          title: lit.title,
          authors: lit.authors || '',
          journal: lit.journal || '',
          year: lit.year || '',
          doi: lit.doi || '',
          abstract: lit.abstract || '',
          notes: lit.notes || '',
          researchFocus: instruction.trim(),
        });
        setResultText(res.text || '');
        setUsedModel(res.model || '');
      } else {
        const res = await api.post<{ text: string; model: string }>('/ai/sequence', {
          mode: seqAction,
          question: instruction.trim(),
          sequenceContext: props.sequenceContext,
        });
        setResultText(res.text || '');
        setUsedModel(res.model || '');
      }
      onNotify('success', isEn ? 'Gemini response generated' : 'Gemini の応答を生成しました');
    } catch (err: any) {
      onNotify('error', err.message || (isEn ? 'Failed to call Gemini API' : 'Gemini API の呼び出しに失敗しました'));
    } finally {
      setLoading(false);
    }
  };

  const headerTitle =
    mode === 'notebook'
      ? (isEn ? 'Gemini AI — Lab Notebook & Document Assistant' : 'Gemini AI — 実験ノート・ドキュメント支援')
      : mode === 'literature'
      ? (isEn ? 'Gemini AI — Structured Literature Summary' : 'Gemini AI — 文献の構造化要約')
      : (isEn
          ? `Gemini AI — Molecular Biology & Cloning Advisor (${props.sequenceName})`
          : `Gemini AI — 分子生物学・クローニング相談 (${props.sequenceName})`);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#161d2b] border border-white/15 rounded-2xl shadow-2xl overflow-hidden text-gray-100 flex flex-col max-h-[86vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between flex-shrink-0">
          <h3 className="font-bold text-sm flex items-center gap-2 truncate">
            <Sparkles className="w-4 h-4 text-teal-400 flex-shrink-0" />
            <span className="truncate">{headerTitle}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-3.5 overflow-y-auto custom-scrollbar text-xs flex-1">
          {mode === 'notebook' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'organize', label: isEn ? 'Structure Log' : 'ログ構造化整形' },
                    { id: 'summarize', label: isEn ? 'Summary & Next Steps' : '要約＆次回行動' },
                    { id: 'protocol_checklist', label: isEn ? 'Protocol → Checklist' : '手順→チェックリスト' },
                    { id: 'custom', label: isEn ? 'Custom Prompt' : '自由指示' },
                  ] as const
                ).map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setNotebookAction(item.id)}
                    className={`py-2 px-2 rounded-lg border font-semibold transition-colors ${
                      notebookAction === item.id
                        ? 'bg-teal-600 border-teal-400 text-white'
                        : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                value={instruction}
                onChange={e => setInstruction(e.target.value)}
                placeholder={
                  notebookAction === 'custom'
                    ? (isEn
                        ? 'Enter instructions for Gemini (e.g., Write a discussion and troubleshooting plan based on these experimental results)'
                        : 'Gemini への指示を入力（例: この実験データから考察とトラブルシューティング案を書いて）')
                    : (isEn
                        ? 'Additional instructions (optional, e.g. "Output in English", "Summarize PCR conditions in a table")'
                        : '追加の指示（任意：例「英語で出力して」「PCR条件を表にまとめて」）')
                }
                className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-2 text-white placeholder:text-gray-500 outline-none focus:border-teal-400 resize-none"
              />
            </>
          )}

          {mode === 'literature' && (
            <>
              <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-1">
                <div className="font-bold text-gray-100">{props.literature.title}</div>
                <div className="text-[11px] text-gray-400">
                  {props.literature.authors} {props.literature.journal ? `• ${props.literature.journal}` : ''}{' '}
                  {props.literature.year ? `(${props.literature.year})` : ''}
                </div>
                {!props.literature.abstract && (
                  <div className="text-[10.5px] text-amber-300">
                    {isEn
                      ? '* Abstract is empty — summarizing from title, metadata, and existing notes.'
                      : '※アブストラクトが未入力のため、タイトル・メタデータ・既存メモから要約します'}
                  </div>
                )}
              </div>
              <input
                type="text"
                value={instruction}
                onChange={e => setInstruction(e.target.value)}
                placeholder={
                  isEn
                    ? 'Your research focus / angle (optional, e.g. "Focus on wheat transformation & CRISPR efficiency")'
                    : '自分の研究テーマ・注目視点（任意：例「コムギ形質転換・CRISPR効率の観点で」）'
                }
                className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-2 text-white placeholder:text-gray-500 outline-none focus:border-teal-400"
              />
            </>
          )}

          {mode === 'sequence' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'cloning_strategy', label: isEn ? 'Cloning Strategy' : 'クローニング戦略' },
                    { id: 'primer_troubleshoot', label: isEn ? 'Primer Troubleshoot' : 'プライマー改善' },
                    { id: 'construct_review', label: isEn ? 'Construct Review' : 'コンストラクト診断' },
                    { id: 'custom', label: isEn ? 'Custom Question' : '自由相談' },
                  ] as const
                ).map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSeqAction(item.id)}
                    className={`py-2 px-2 rounded-lg border font-semibold transition-colors ${
                      seqAction === item.id
                        ? 'bg-teal-600 border-teal-400 text-white'
                        : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                value={instruction}
                onChange={e => setInstruction(e.target.value)}
                placeholder={
                  isEn
                    ? 'Describe your goal or question (e.g., Golden Gate cloning with BsaI into a wheat expression vector / How to prevent primer dimers?)'
                    : '相談内容・目的を入力（例: BsaI Golden Gate でコムギ発現用ベクターに組み込みたい / プライマーのダイマー対策は？）'
                }
                className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-2 text-white placeholder:text-gray-500 outline-none focus:border-teal-400 resize-none"
              />
            </>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleRun}
            className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2 shadow"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{loading ? (isEn ? 'Gemini is analyzing & generating...' : 'Gemini が分析・生成中...') : (isEn ? 'Run Gemini' : 'Gemini を実行')}</span>
          </button>

          {/* Output Area */}
          {resultText && (
            <div className="p-3 rounded-xl bg-black/40 border border-teal-500/35 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-teal-300">{isEn ? 'Generated Result' : '生成結果'}</span>
                {usedModel && <span className="font-mono text-gray-500">{usedModel}</span>}
              </div>
              <div className="max-h-72 overflow-y-auto custom-scrollbar whitespace-pre-wrap text-xs text-gray-100 leading-relaxed bg-white/[0.03] p-3 rounded-lg border border-white/5">
                {resultText}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(resultText);
                    onNotify('info', isEn ? 'Result copied to clipboard' : '結果をクリップボードにコピーしました');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200 flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Copy' : 'コピー'}</span>
                </button>

                {mode === 'notebook' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        props.onAppend(resultText);
                        onClose();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Append to End' : '末尾に追記'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(isEn ? "Replace the current content with Gemini's output?" : '現在の本文を Gemini の整形結果で置き換えますか？')) {
                          props.onReplace(resultText);
                          onClose();
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold flex items-center gap-1"
                    >
                      <Replace className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Replace Content' : '本文を置換'}</span>
                    </button>
                  </>
                )}

                {mode === 'literature' && (
                  <button
                    type="button"
                    disabled={savingNotes}
                    onClick={async () => {
                      setSavingNotes(true);
                      try {
                        await props.onSaveToNotes(resultText);
                        onClose();
                      } finally {
                        setSavingNotes(false);
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{savingNotes ? (isEn ? 'Saving...' : '保存中...') : (isEn ? 'Save to Paper Notes' : '論文メモへ追記保存')}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
