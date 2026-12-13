import React, { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Sparkles, Loader2, Check, Copy, MessageSquarePlus, RefreshCw,
  BookOpen, NotebookPen, Scissors, Languages, Wand2, ShieldAlert
} from 'lucide-react';
import { api } from '../../api/client';
import type { LiteratureItem } from '../../types';

interface NotebookSummary {
  id: number;
  title: string;
  content: string;
  date: string;
}

export interface AiReviewComment {
  section: string;
  quote: string;
  severity: 'major' | 'minor' | 'suggestion';
  comment: string;
}

interface ManuscriptAiPanelProps {
  selectedText: string;
  fullPlainText: string;
  currentSectionName: string;
  targetJournalName: string;
  literatures: LiteratureItem[];
  notebooks: NotebookSummary[];
  onReplaceSelection: (newText: string) => void;
  onInsertAtCursor: (newText: string) => void;
  onAddReviewComment: (item: AiReviewComment) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', msg: string) => void;
}

type AiActionId = 'polish' | 'jp_to_en' | 'compress' | 'review' | 'draft_with_context' | 'custom';

export const ManuscriptAiPanel: React.FC<ManuscriptAiPanelProps> = ({
  selectedText,
  fullPlainText,
  currentSectionName,
  targetJournalName,
  literatures,
  notebooks,
  onReplaceSelection,
  onInsertAtCursor,
  onAddReviewComment,
  onNotify,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const [action, setAction] = useState<AiActionId>('polish');
  const [instruction, setInstruction] = useState('');
  const [targetWordLimit, setTargetWordLimit] = useState('250');
  const [selectedNoteIds, setSelectedNoteIds] = useState<number[]>([]);
  const [selectedLitIds, setSelectedLitIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);
  const [resultText, setResultText] = useState('');
  const [usedModel, setUsedModel] = useState('');
  const [reviewResult, setReviewResult] = useState<{
    summary: string;
    comments: AiReviewComment[];
  } | null>(null);
  const [addedCommentIdx, setAddedCommentIdx] = useState<Set<number>>(new Set());

  const sourcePreview = useMemo(() => {
    if (selectedText.trim()) return { mode: isEn ? 'Selected Text' : '選択テキスト', text: selectedText.trim() };
    return { mode: isEn ? 'Full Manuscript' : '原稿全体', text: fullPlainText.trim() };
  }, [selectedText, fullPlainText, isEn]);

  const handleRun = async () => {
    const targetText = sourcePreview.text;
    if (action !== 'draft_with_context' && !targetText) {
      onNotify('warning', isEn ? 'No target text found. Please enter text or select a passage.' : '対象テキストがありません。本文を入力または範囲選択してください。');
      return;
    }
    setLoading(true);
    setResultText('');
    setReviewResult(null);
    setAddedCommentIdx(new Set());

    try {
      const ctxNotes =
        action === 'draft_with_context'
          ? notebooks.filter(n => selectedNoteIds.includes(n.id)).map(n => ({ title: n.title, content: n.content }))
          : [];
      const ctxLits =
        action === 'draft_with_context'
          ? literatures
              .filter(l => selectedLitIds.includes(l.id))
              .map(l => ({ title: l.title, authors: l.authors, year: l.year, abstract: l.abstract, notes: l.notes }))
          : [];

      const res = await api.post<any>('/ai/manuscript', {
        action,
        text: targetText,
        instruction: instruction.trim(),
        journal: targetJournalName,
        wordLimit: action === 'compress' ? parseInt(targetWordLimit, 10) || undefined : undefined,
        sectionName: currentSectionName,
        contextNotes: ctxNotes,
        contextLiteratures: ctxLits,
      });

      setUsedModel(res.model || '');
      if (action === 'review' && res.review) {
        setReviewResult(res.review);
        onNotify('success', isEn ? `Peer review completed (${res.review.comments?.length || 0} comments)` : `査読者レビュー完了 (${res.review.comments?.length || 0}件の指摘)`);
      } else {
        setResultText(res.text || '');
        onNotify('success', isEn ? 'Gemini generation completed' : 'Gemini による生成が完了しました');
      }
    } catch (err: any) {
      onNotify('error', err.message || (isEn ? 'Failed to call Gemini API' : 'Gemini API の呼び出しに失敗しました'));
    } finally {
      setLoading(false);
    }
  };

  const handleImportAllReviewComments = async () => {
    if (!reviewResult?.comments?.length) return;
    let added = 0;
    for (let i = 0; i < reviewResult.comments.length; i++) {
      if (addedCommentIdx.has(i)) continue;
      await onAddReviewComment(reviewResult.comments[i]!);
      setAddedCommentIdx(prev => new Set(prev).add(i));
      added++;
    }
    if (added > 0) {
      onNotify('success', isEn ? `Added ${added} review comment(s) to the Notes tab` : `${added}件の査読指摘を「メモ」タブへ登録しました`);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-3 text-xs">
      <div className="p-2.5 rounded-xl bg-teal-950/35 border border-teal-500/30 space-y-1">
        <div className="flex items-center justify-between">
          <span className="font-bold text-teal-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-teal-400" />
            {isEn ? 'Gemini Manuscript Assistant' : 'Gemini 論文執筆アシスタント'}
          </span>
          <span className="text-[10px] font-mono text-teal-300/80">{targetJournalName}</span>
        </div>
        <div className="text-[10.5px] text-gray-300">
          {isEn ? 'Target:' : '対象:'} <strong className="text-white">{sourcePreview.mode}</strong> ({sourcePreview.text.length.toLocaleString()} {isEn ? 'chars' : '文字'})
          {currentSectionName && <span className="text-gray-400 ml-1">/ {currentSectionName}</span>}
        </div>
      </div>

      {/* Action Selector Grid */}
      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        {(
          [
            { id: 'polish', label: isEn ? 'Academic Polish' : '学術英語校正', icon: Wand2 },
            { id: 'jp_to_en', label: isEn ? 'JP → Academic EN' : '日→学術英語', icon: Languages },
            { id: 'compress', label: isEn ? 'Trim / Summarize' : '語数圧縮・要約', icon: Scissors },
            { id: 'review', label: isEn ? 'Peer Review' : '査読者レビュー', icon: ShieldAlert },
            { id: 'draft_with_context', label: isEn ? 'Draft from Notes/Lit' : 'ノート/文献から起草', icon: BookOpen },
            { id: 'custom', label: isEn ? 'Custom Prompt' : '自由指示', icon: Sparkles },
          ] as const
        ).map(item => {
          const Icon = item.icon;
          const active = action === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setAction(item.id)}
              className={`py-1.5 px-2 rounded-lg border font-semibold flex items-center gap-1.5 transition-colors ${
                active
                  ? 'bg-teal-600 border-teal-400 text-white'
                  : 'bg-white/[0.04] border-white/10 text-gray-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Action-specific options */}
      {action === 'compress' && (
        <div className="flex items-center gap-2 text-[11px]">
          <span className="text-gray-400">{isEn ? 'Target word limit:' : '目標ワード上限:'}</span>
          <input
            type="number"
            min={30}
            max={5000}
            value={targetWordLimit}
            onChange={e => setTargetWordLimit(e.target.value)}
            className="w-24 bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-white font-mono outline-none focus:border-teal-400"
          />
          <span className="text-gray-400">words</span>
        </div>
      )}

      {action === 'draft_with_context' && (
        <div className="space-y-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/10">
          <div>
            <div className="text-[10.5px] font-semibold text-gray-300 flex items-center gap-1 mb-1">
              <NotebookPen className="w-3 h-3 text-teal-400" />
              {isEn ? `Reference Lab Notes (${selectedNoteIds.length} selected)` : `参照する実験ノート (${selectedNoteIds.length}件選択)`}
            </div>
            <div className="max-h-24 overflow-y-auto custom-scrollbar space-y-1">
              {notebooks.length === 0 ? (
                <p className="text-[10px] text-gray-500">{isEn ? 'No lab notes available' : '実験ノートがありません'}</p>
              ) : (
                notebooks.slice(0, 20).map(n => (
                  <label key={n.id} className="flex items-center gap-1.5 text-[10.5px] text-gray-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedNoteIds.includes(n.id)}
                      onChange={e =>
                        setSelectedNoteIds(prev =>
                          e.target.checked ? [...prev, n.id] : prev.filter(id => id !== n.id)
                        )
                      }
                      className="accent-teal-500"
                    />
                    <span className="truncate">{n.title || (isEn ? '(Untitled)' : '(無題)')}</span>
                  </label>
                ))
              )}
            </div>
          </div>
          <div className="pt-1.5 border-t border-white/10">
            <div className="text-[10.5px] font-semibold text-gray-300 flex items-center gap-1 mb-1">
              <BookOpen className="w-3 h-3 text-sky-400" />
              {isEn ? `Reference Literature (${selectedLitIds.length} selected)` : `参照する文献 (${selectedLitIds.length}件選択)`}
            </div>
            <div className="max-h-24 overflow-y-auto custom-scrollbar space-y-1">
              {literatures.length === 0 ? (
                <p className="text-[10px] text-gray-500">{isEn ? 'No registered literature' : '登録文献がありません'}</p>
              ) : (
                literatures.slice(0, 25).map(l => (
                  <label key={l.id} className="flex items-center gap-1.5 text-[10.5px] text-gray-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedLitIds.includes(l.id)}
                      onChange={e =>
                        setSelectedLitIds(prev =>
                          e.target.checked ? [...prev, l.id] : prev.filter(id => id !== l.id)
                        )
                      }
                      className="accent-sky-500"
                    />
                    <span className="truncate">
                      {l.title} {l.year ? `(${l.year})` : ''}
                    </span>
                  </label>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Custom instruction input */}
      <textarea
        rows={2}
        value={instruction}
        onChange={e => setInstruction(e.target.value)}
        placeholder={
          action === 'custom'
            ? isEn
              ? 'Enter instructions for Gemini (e.g., Write a paragraph discussing study limitations for the Discussion section)'
              : 'Gemini への指示を入力（例: Discussion の限界点パラグラフを1段落書いて）'
            : isEn
            ? 'Additional instructions (optional: e.g., "Make more concise", "Prefer active voice")'
            : '追加の指示（任意：例「より簡潔に」「受動態を避けて能動態で」）'
        }
        className="w-full bg-black/35 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-gray-500 outline-none focus:border-teal-400 resize-none"
      />

      <button
        type="button"
        disabled={loading}
        onClick={handleRun}
        className="w-full py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-1.5 shadow"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
        <span>{loading ? (isEn ? 'Gemini is generating...' : 'Gemini が生成中...') : (isEn ? 'Run Gemini' : 'Gemini を実行')}</span>
      </button>

      {/* Text Generation Result */}
      {resultText && (
        <div className="p-2.5 rounded-xl bg-black/40 border border-teal-500/35 space-y-2">
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="font-bold text-teal-300">{isEn ? 'Generated Output' : '生成結果'}</span>
            {usedModel && <span className="font-mono text-gray-500">{usedModel}</span>}
          </div>
          <div className="max-h-64 overflow-y-auto custom-scrollbar whitespace-pre-wrap text-[11.5px] text-gray-100 leading-relaxed bg-white/[0.03] p-2 rounded-lg border border-white/5">
            {resultText}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {selectedText.trim() && (
              <button
                type="button"
                onClick={() => onReplaceSelection(resultText)}
                className="flex-1 py-1.5 px-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold text-[11px] flex items-center justify-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isEn ? 'Replace Selection' : '選択箇所を置換'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onInsertAtCursor(resultText)}
              className="flex-1 py-1.5 px-2 rounded-lg bg-sky-600/30 hover:bg-sky-600/45 border border-sky-400/40 text-sky-200 font-semibold text-[11px]"
            >
              {isEn ? 'Insert at Cursor' : 'カーソル位置へ挿入'}
            </button>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(resultText);
                onNotify('info', isEn ? 'Copied generated text' : '生成テキストをコピーしました');
              }}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-gray-300"
              title={isEn ? 'Copy' : 'コピー'}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Peer Review Structured Comments */}
      {reviewResult && (
        <div className="p-2.5 rounded-xl bg-black/40 border border-amber-500/35 space-y-2.5">
          <div className="flex items-center justify-between gap-1">
            <span className="font-bold text-amber-300">{isEn ? 'Peer Review Results' : '査読者レビュー結果'}</span>
            {reviewResult.comments.length > 0 && (
              <button
                type="button"
                onClick={handleImportAllReviewComments}
                className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[10px] font-semibold flex items-center gap-1"
              >
                <MessageSquarePlus className="w-3 h-3" />
                <span>{isEn ? 'Add All to Notes' : '全てメモ登録'}</span>
              </button>
            )}
          </div>
          <p className="text-[11px] text-gray-200 leading-relaxed bg-white/[0.03] p-2 rounded-lg">
            {reviewResult.summary}
          </p>
          <div className="space-y-2">
            {reviewResult.comments.map((c, idx) => {
              const added = addedCommentIdx.has(idx);
              return (
                <div
                  key={idx}
                  className="p-2 rounded-lg bg-white/[0.03] border border-white/10 space-y-1"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded ${
                        c.severity === 'major'
                          ? 'bg-rose-500/20 text-rose-300'
                          : c.severity === 'minor'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {c.severity}
                    </span>
                    <span className="text-[10px] text-gray-400 truncate flex-1">{c.section}</span>
                    <button
                      type="button"
                      disabled={added}
                      onClick={async () => {
                        await onAddReviewComment(c);
                        setAddedCommentIdx(prev => new Set(prev).add(idx));
                        onNotify('success', isEn ? 'Added to Notes tab' : 'メモ欄へ登録しました');
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        added
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-white/10 hover:bg-teal-500/30 text-gray-200'
                      }`}
                    >
                      {added ? (isEn ? 'Added' : '登録済') : (isEn ? '+ Note' : '+ メモへ')}
                    </button>
                  </div>
                  {c.quote && (
                    <div className="text-[10px] italic text-gray-400 bg-black/30 px-1.5 py-1 rounded">
                      &ldquo;{c.quote}&rdquo;
                    </div>
                  )}
                  <div className="text-[11px] text-gray-200 leading-snug">{c.comment}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="text-[10px] text-gray-500 flex items-center justify-between pt-1 border-t border-white/5">
        <span>{isEn ? 'Configure API key in Settings → Gemini AI' : '未設定の場合は「設定 → Gemini AI」へ'}</span>
        <button
          type="button"
          onClick={() => {
            setResultText('');
            setReviewResult(null);
          }}
          className="text-gray-400 hover:text-white inline-flex items-center gap-0.5"
        >
          <RefreshCw className="w-2.5 h-2.5" /> {isEn ? 'Clear' : 'クリア'}
        </button>
      </div>
    </div>
  );
};
