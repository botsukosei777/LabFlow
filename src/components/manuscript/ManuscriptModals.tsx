import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  X, Upload, FileText, GitCommit, GitCompare, RotateCcw,
  Download, Printer, Image as ImageIcon, Sparkles, Check,
  Search, BookOpen, AlertTriangle, FolderOpen, Layers,
  HardDrive, Cloud, RefreshCw, ExternalLink
} from 'lucide-react';
import { diffWordsWithSpace } from 'diff';
import { api } from '../../api/client';
import type { LiteratureItem, ManuscriptVersion, ManuscriptStorageType } from '../../types';
import {
  getSavedGoogleClientId,
  saveGoogleClientId,
  hasValidGoogleDriveToken,
  requestGoogleDriveAccessToken,
  clearGoogleDriveToken,
} from './googleDriveSync';
import { CITATION_STYLES, type CitationStyleId } from '../../utils/citationEngine';
import { isTiffFile, convertTiffToPngBlob } from '../../utils/tiffConverter';
import { uploadImageFile } from '../../utils/markdownConfig';
import {
  MANUSCRIPT_TEMPLATES,
  type FigureKind,
  type DetectedRawCitation,
  extractResolvedPlainText,
} from './manuscriptUtils';
import {
  exportManuscriptToDocx,
  exportMarkedUpDiffToDocx,
  exportLightweightPdf,
  type ManuscriptExportOptions,
} from './manuscriptExporters';

// ─── 1. New Manuscript / Upload .docx Modal ─────────────────────────────────

interface NewManuscriptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (data: {
    title: string;
    authors: string;
    subtitle: string;
    target_journal: CitationStyleId;
    template_type: string;
    content_html: string;
    word_limit_config: { total?: number; sections?: Record<string, number> };
    initial_version_label: string;
    initial_commit_message: string;
  }) => Promise<void>;
}

export const NewManuscriptModal: React.FC<NewManuscriptModalProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const [mode, setMode] = useState<'template' | 'docx'>('template');
  const [selectedTemplateId, setSelectedTemplateId] = useState('imrad');
  const [title, setTitle] = useState('');
  const [authors, setAuthors] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [journal, setJournal] = useState<CitationStyleId>('nature');
  const [uploading, setUploading] = useState(false);
  const [importedHtml, setImportedHtml] = useState<string | null>(null);
  const [importStats, setImportStats] = useState<{ words: number; images: number; warnings: string[] } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const templateDescEn: Record<string, string> = {
    imrad: 'Standard Abstract / Introduction / Results / Discussion / Methods / Acknowledgements structure',
    review: 'Review structure with Abstract / Introduction / Thematic Sections / Future Perspectives',
    abstract: 'Compact Background / Methods / Results / Conclusion abstract structure',
    blank: 'Start writing from scratch with a free-form structure',
  };

  useEffect(() => {
    if (isOpen) {
      setMode('template');
      setSelectedTemplateId('imrad');
      setTitle('');
      setAuthors('');
      setSubtitle('');
      setImportedHtml(null);
      setImportStats(null);
      setError('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDocxFile = async (file: File) => {
    setError('');
    if (!file.name.toLowerCase().endsWith('.docx')) {
      setError(isEn ? 'Please select a Word (.docx) file' : '.docx 形式のWordファイルを選択してください');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.upload<{
        title: string;
        content_html: string;
        word_count: number;
        extracted_images_count: number;
        warnings: string[];
      }>('/manuscripts/import-docx', fd);

      setTitle(prev => prev.trim() || res.title);
      setImportedHtml(res.content_html);
      setImportStats({
        words: res.word_count,
        images: res.extracted_images_count,
        warnings: res.warnings || [],
      });
    } catch (err: any) {
      setError(err.message || (isEn ? 'Failed to load .docx file' : '.docx の読み込みに失敗しました'));
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError(isEn ? 'Please enter a manuscript title' : '論文タイトルを入力してください');
      return;
    }
    if (mode === 'docx' && !importedHtml) {
      setError(isEn ? 'Please upload a .docx file' : '.docx ファイルをアップロードしてください');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const tpl = MANUSCRIPT_TEMPLATES.find(t => t.id === selectedTemplateId) || MANUSCRIPT_TEMPLATES[0]!;
      await onCreated({
        title: title.trim(),
        authors: authors.trim(),
        subtitle: subtitle.trim(),
        target_journal: journal,
        template_type: mode === 'docx' ? 'docx_import' : tpl.id,
        content_html: mode === 'docx' ? importedHtml! : tpl.html,
        word_limit_config: mode === 'docx' ? { total: 4500, sections: { Abstract: 250 } } : tpl.defaultLimits,
        initial_version_label: mode === 'docx' ? 'v1.0 (DOCX Import)' : 'v0.1 (Draft)',
        initial_commit_message: mode === 'docx'
          ? (isEn ? 'Imported from .docx file' : '.docxファイルからインポート')
          : (isEn ? `Created from ${tpl.nameEn} template` : `${tpl.name} テンプレートから作成`),
      });
      onClose();
    } catch (err: any) {
      setError(err.message || (isEn ? 'Failed to create manuscript' : '作成に失敗しました'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-[#161b22] border border-white/10 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-gray-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-white/10 flex items-center justify-between bg-white/[0.03]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-400">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">{isEn ? 'New Manuscript / Paper' : '新規論文 / マニュスクリプト作成'}</h3>
              <p className="text-xs text-gray-400">
                {isEn
                  ? 'Start from a template or upload an existing .docx manuscript'
                  : 'テンプレートから始めるか、既存の .docx 原稿をアップロードできます'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto custom-scrollbar space-y-4">
          {/* Mode Switch */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-black/30 border border-white/10">
            <button
              type="button"
              onClick={() => setMode('template')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                mode === 'template' ? 'bg-indigo-600 text-white shadow' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isEn ? 'Create from Template' : 'テンプレートから新規作成'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('docx')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                mode === 'docx' ? 'bg-indigo-600 text-white shadow' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{isEn ? 'Upload Word (.docx)' : 'Word (.docx) をアップロード'}</span>
            </button>
          </div>

          {mode === 'docx' ? (
            <div
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) handleDocxFile(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-indigo-500/40 hover:border-indigo-400 rounded-xl p-6 text-center cursor-pointer bg-indigo-500/5 transition-colors"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleDocxFile(file);
                }}
              />
              {uploading ? (
                <p className="text-sm text-indigo-300 animate-pulse">
                  {isEn ? 'Parsing .docx and extracting images...' : '.docx ファイルを解析・画像抽出中...'}
                </p>
              ) : importStats ? (
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-semibold">
                    <Check className="w-4 h-4" /> {isEn ? '.docx loaded successfully' : '.docx の読み込みが完了しました'}
                  </div>
                  <p className="text-xs text-gray-300">
                    {isEn ? (
                      <>Estimated: <strong>{importStats.words.toLocaleString()}</strong> words / Extracted images: <strong>{importStats.images}</strong></>
                    ) : (
                      <>推定語数: <strong>{importStats.words.toLocaleString()}</strong> words / 抽出画像: <strong>{importStats.images}</strong> 枚</>
                    )}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    {isEn ? 'Click here to select a different file' : '別のファイルを選ぶにはここをクリック'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <Upload className="w-8 h-8 mx-auto text-indigo-400 opacity-80" />
                  <p className="text-sm font-medium text-gray-200">
                    {isEn
                      ? 'Drag & drop a .docx file here, or click to browse'
                      : 'ここに .docx ファイルをドラッグ＆ドロップ、またはクリックして選択'}
                  </p>
                  <p className="text-xs text-gray-400">
                    {isEn
                      ? 'Automatically preserves headings, bold, italics, super/subscripts, tables, and embedded images'
                      : '見出し・太字・斜体・上付き/下付き・表・埋め込み画像を自動で保持して取り込みます'}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {MANUSCRIPT_TEMPLATES.map(tpl => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelectedTemplateId(tpl.id)}
                  className={`text-left p-3 rounded-xl border transition-all ${
                    selectedTemplateId === tpl.id
                      ? 'bg-indigo-500/15 border-indigo-500 text-white'
                      : 'bg-white/[0.03] border-white/10 text-gray-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="font-semibold text-xs">{isEn ? tpl.nameEn : tpl.name}</div>
                  <div className="text-[11px] text-gray-400 mt-1 line-clamp-2">
                    {isEn ? (templateDescEn[tpl.id] || tpl.description) : tpl.description}
                  </div>
                </button>
              ))}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-xs text-gray-400 mb-1">{isEn ? 'Manuscript Title *' : '論文タイトル *'}</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isEn ? 'e.g., High-resolution imaging of chromatin dynamics...' : '例: High-resolution imaging of chromatin dynamics...'}
                className="w-full bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-400 mb-1">{isEn ? 'Authors (optional)' : '著者リスト (任意)'}</label>
                <input
                  type="text"
                  value={authors}
                  onChange={(e) => setAuthors(e.target.value)}
                  placeholder={isEn ? 'e.g., Taro Yamada, Hanako Sato*' : '例: Taro Yamada, Hanako Sato*'}
                  className="w-full bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">{isEn ? 'Target Journal / Citation Style' : 'ターゲット誌 / 引用スタイル'}</label>
                <select
                  value={journal}
                  onChange={(e) => setJournal(e.target.value as CitationStyleId)}
                  className="w-full bg-[#0d1117] border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
                >
                  {CITATION_STYLES.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.category === 'numbered' ? (isEn ? 'Numbered' : '番号順') : (isEn ? 'Author-Year' : '著者-年')})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">{isEn ? 'Affiliation / Subtitle / Notes (optional)' : '所属 / サブタイトル / メモ (任意)'}</label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder={isEn ? 'e.g., Department of Molecular Biology, University of ...' : '例: Department of Molecular Biology, University of ...'}
                className="w-full bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/30 text-red-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
            <button type="button" onClick={onClose} className="btn-secondary px-4 py-2 text-xs">
              {isEn ? 'Cancel' : 'キャンセル'}
            </button>
            <button
              type="submit"
              disabled={submitting || uploading}
              className="btn-primary px-5 py-2 text-xs font-semibold flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>{submitting ? (isEn ? 'Creating...' : '作成中...') : (isEn ? 'Open in Editor' : 'エディタで開く')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ─── 2. Save Named Version (Snapshot) Modal ─────────────────────────────────

interface SaveVersionModalProps {
  isOpen: boolean;
  onClose: () => void;
  suggestedLabel: string;
  onSave: (label: string, message: string) => Promise<void>;
}

export const SaveVersionModal: React.FC<SaveVersionModalProps> = ({
  isOpen,
  onClose,
  suggestedLabel,
  onSave,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const [label, setLabel] = useState(suggestedLabel);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLabel(suggestedLabel);
      setMessage('');
    }
  }, [isOpen, suggestedLabel]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setSaving(true);
    try {
      await onSave(label.trim(), message.trim());
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-[#161b22] border border-white/10 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden text-gray-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-white/10 flex items-center justify-between bg-white/[0.03]">
          <div className="flex items-center gap-2">
            <GitCommit className="w-5 h-5 text-emerald-400" />
            <h3 className="font-bold text-sm">{isEn ? 'Save Version Snapshot' : 'バージョンを保存 (スナップショット)'}</h3>
          </div>
          <button onClick={onClose} className="p-1 rounded text-gray-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          <div>
            <label className="block text-xs text-gray-400 mb-1">{isEn ? 'Version Label *' : 'バージョン名 *'}</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={isEn ? 'e.g., v1.0 First Draft / v1.2 Advisor Edits / v2.0 Submission' : '例: v1.0 初稿 / v1.2 指導教員添削反映 / v2.0 投稿版'}
              className="w-full bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
              autoFocus
              required
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">{isEn ? 'Change Notes (Commit Message)' : '変更メモ (コミットメッセージ)'}</label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              placeholder={isEn ? 'Key revisions (e.g., Expanded Discussion, addressed Reviewer 2 comments)' : '今回の改訂ポイント（例: Discussionの考察を補強、Reviewer 2の指摘を反映）'}
              className="w-full bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-emerald-500 resize-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
            <button type="button" onClick={onClose} className="btn-secondary px-3 py-1.5 text-xs">
              {isEn ? 'Cancel' : 'キャンセル'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <GitCommit className="w-3.5 h-3.5" />
              <span>{saving ? (isEn ? 'Saving...' : '保存中...') : (isEn ? 'Save Snapshot' : 'このバージョンを記録')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ─── 3. Version Diff & Marked-up Export Modal ───────────────────────────────

interface VersionDiffModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  authors: string;
  currentHtml: string;
  currentLabel: string;
  versions: ManuscriptVersion[];
  initialBaseVersionId?: number | null;
  literatureMap: Map<number, LiteratureItem>;
  citationStyle: CitationStyleId;
  onRestoreVersion: (versionId: number) => Promise<void>;
}

export const VersionDiffModal: React.FC<VersionDiffModalProps> = ({
  isOpen,
  onClose,
  title,
  authors,
  currentHtml,
  currentLabel,
  versions,
  initialBaseVersionId,
  literatureMap,
  citationStyle,
  onRestoreVersion,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const [baseId, setBaseId] = useState<string>('');
  const [compareId, setCompareId] = useState<string>('current');
  const [showDeletions, setShowDeletions] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (initialBaseVersionId) {
        setBaseId(String(initialBaseVersionId));
      } else if (versions.length > 0) {
        setBaseId(String(versions[0]!.id));
      }
      setCompareId('current');
    }
  }, [isOpen, initialBaseVersionId, versions]);

  const baseObj = useMemo(() => {
    if (baseId === 'current') return { label: isEn ? `Current (${currentLabel})` : `現在 (${currentLabel})`, html: currentHtml };
    const found = versions.find(v => String(v.id) === baseId);
    return found ? { label: found.version_label, html: found.content_html, version: found } : null;
  }, [baseId, versions, currentHtml, currentLabel, isEn]);

  const compareObj = useMemo(() => {
    if (compareId === 'current') return { label: isEn ? `Current (${currentLabel})` : `現在 (${currentLabel})`, html: currentHtml };
    const found = versions.find(v => String(v.id) === compareId);
    return found ? { label: found.version_label, html: found.content_html, version: found } : null;
  }, [compareId, versions, currentHtml, currentLabel, isEn]);

  const diffResult = useMemo(() => {
    if (!baseObj || !compareObj) return { parts: [], addedWords: 0, removedWords: 0 };
    const oldText = extractResolvedPlainText(baseObj.html, literatureMap, citationStyle);
    const newText = extractResolvedPlainText(compareObj.html, literatureMap, citationStyle);
    const parts = diffWordsWithSpace(oldText, newText);
    let addedWords = 0;
    let removedWords = 0;
    parts.forEach(p => {
      const cnt = p.value.trim().split(/\s+/).filter(Boolean).length;
      if (p.added) addedWords += cnt;
      if (p.removed) removedWords += cnt;
    });
    return { parts, addedWords, removedWords };
  }, [baseObj, compareObj, literatureMap, citationStyle]);

  if (!isOpen) return null;

  const handleExportMarkedUpDocx = async () => {
    if (!baseObj || !compareObj) return;
    setExporting(true);
    try {
      await exportMarkedUpDiffToDocx({
        title,
        authors,
        oldLabel: baseObj.label,
        newLabel: compareObj.label,
        oldHtml: baseObj.html,
        newHtml: compareObj.html,
        literatureMap,
        citationStyle,
        lineSpacing: 2.0,
        fontFamily: 'Times New Roman',
        fontSizePt: 11,
        showLineNumbers: true,
        showPageNumbers: true,
        includeReferences: true,
        lightweightImages: true,
        showDeletions,
      });
    } finally {
      setExporting(false);
    }
  };

  const handleExportMarkedUpPdf = async () => {
    if (!baseObj || !compareObj) return;
    setExporting(true);
    try {
      await exportLightweightPdf({
        title,
        authors,
        html: compareObj.html,
        literatureMap,
        citationStyle,
        lineSpacing: 1.5,
        fontFamily: 'Times New Roman',
        fontSizePt: 11,
        showLineNumbers: true,
        showPageNumbers: true,
        includeReferences: true,
        lightweightImages: true,
        markedUp: {
          oldLabel: baseObj.label,
          newLabel: compareObj.label,
          oldHtml: baseObj.html,
          showDeletions,
        },
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-[#161b22] border border-white/10 rounded-2xl w-full max-w-5xl h-[88vh] flex flex-col shadow-2xl overflow-hidden text-gray-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 bg-white/[0.03]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400">
              <GitCompare className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">
                {isEn ? 'Version Diff & Marked-up Revision Export' : 'バージョン差分比較 & Marked-up リバイズ版出力'}
              </h3>
              <p className="text-xs text-gray-400">
                {isEn
                  ? 'Additions are underlined in green/red and deletions struck through in red. Export directly as a marked-up manuscript for peer review revision.'
                  : '追加箇所は緑/赤下線、削除箇所は赤取り消し線で表示。そのまま査読リバイズ用の比較原稿を出力できます。'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Version selectors & controls */}
        <div className="px-4 py-3 border-b border-white/10 bg-[#0d1117] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-gray-400">{isEn ? 'Base (Old):' : '比較元 (旧):'}</span>
            <select
              value={baseId}
              onChange={(e) => setBaseId(e.target.value)}
              className="bg-[#161b22] border border-white/15 rounded-lg px-2.5 py-1.5 text-white outline-none"
            >
              {versions.map(v => (
                <option key={v.id} value={String(v.id)}>
                  {v.version_label} ({v.created_at?.substring(0, 16)})
                </option>
              ))}
              <option value="current">{isEn ? `Current Draft (${currentLabel})` : `現在の編集内容 (${currentLabel})`}</option>
            </select>

            <span className="text-gray-500 font-bold">→</span>

            <span className="text-gray-400">{isEn ? 'Compare (New):' : '比較先 (新):'}</span>
            <select
              value={compareId}
              onChange={(e) => setCompareId(e.target.value)}
              className="bg-[#161b22] border border-white/15 rounded-lg px-2.5 py-1.5 text-white outline-none"
            >
              <option value="current">{isEn ? `Current Draft (${currentLabel})` : `現在の編集内容 (${currentLabel})`}</option>
              {versions.map(v => (
                <option key={v.id} value={String(v.id)}>
                  {v.version_label} ({v.created_at?.substring(0, 16)})
                </option>
              ))}
            </select>

            <label className="flex items-center gap-1.5 ml-2 cursor-pointer text-gray-300">
              <input
                type="checkbox"
                checked={showDeletions}
                onChange={(e) => setShowDeletions(e.target.checked)}
                className="accent-indigo-500"
              />
              <span>{isEn ? 'Show deletions' : '削除箇所も表示'}</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">
              +{diffResult.addedWords} words
            </span>
            <span className="px-2 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30 font-mono">
              -{diffResult.removedWords} words
            </span>
          </div>
        </div>

        {/* Diff paper body */}
        <div className="flex-1 overflow-y-auto p-6 bg-[#0b0f17] custom-scrollbar">
          <div className="max-w-3xl mx-auto bg-white text-slate-900 rounded-xl shadow-xl p-8 leading-relaxed text-[14px] whitespace-pre-wrap font-serif">
            {diffResult.parts.length === 0 ? (
              <p className="text-slate-400 italic text-center py-8">
                {isEn ? 'No text available to compare.' : '比較対象のテキストがありません。'}
              </p>
            ) : (
              diffResult.parts.map((part, idx) => {
                if (part.removed && !showDeletions) return null;
                if (part.added) {
                  return (
                    <ins
                      key={idx}
                      className="bg-emerald-100 text-emerald-900 underline decoration-emerald-600 px-0.5 rounded-sm"
                    >
                      {part.value}
                    </ins>
                  );
                }
                if (part.removed) {
                  return (
                    <del
                      key={idx}
                      className="bg-red-100 text-red-800 line-through decoration-red-600 px-0.5 rounded-sm"
                    >
                      {part.value}
                    </del>
                  );
                }
                return <span key={idx}>{part.value}</span>;
              })
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="p-3.5 border-t border-white/10 bg-[#161b22] flex flex-wrap items-center justify-between gap-2">
          <div>
            {baseObj && 'version' in baseObj && baseObj.version && (
              <button
                type="button"
                onClick={async () => {
                  if (
                    window.confirm(
                      isEn
                        ? `Restore to "${baseObj.label}"? (Your current draft will be automatically backed up safely.)`
                        : `「${baseObj.label}」へ復元しますか？（現在の編集内容は自動バックアップされるため安全です）`
                    )
                  ) {
                    await onRestoreVersion(baseObj.version!.id);
                    onClose();
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isEn ? `Restore Base (${baseObj.label})` : `比較元 (${baseObj.label}) に復元`}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportMarkedUpDocx}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isEn ? 'Export Marked-up .docx' : 'Marked-up .docx 出力'}</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportMarkedUpPdf}
              className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{isEn ? 'Export Marked-up Lite PDF' : 'Marked-up 軽量PDF出力'}</span>
            </button>
            <button type="button" onClick={onClose} className="btn-secondary px-3.5 py-1.5 text-xs">
              {isEn ? 'Close' : '閉じる'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── 4. Figure / Table Insert Modal (PC upload w/ TIFF + LabFlow Gallery) ───

interface FigureInsertModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (attrs: { figId: string; kind: FigureKind; src: string; caption: string; width: number }) => void;
}

export const FigureInsertModal: React.FC<FigureInsertModalProps> = ({ isOpen, onClose, onInsert }) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const [sourceTab, setSourceTab] = useState<'upload' | 'gallery'>('upload');
  const [kind, setKind] = useState<FigureKind>('figure');
  const [caption, setCaption] = useState('');
  const [src, setSrc] = useState('');
  const [width, setWidth] = useState(85);
  const [uploading, setUploading] = useState(false);
  const [labImages, setLabImages] = useState<Array<{ filename: string; url: string; size: number }>>([]);
  const [loadingGallery, setLoadingGallery] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setKind('figure');
      setCaption('');
      setSrc('');
      setWidth(85);
      setError('');
      setLoadingGallery(true);
      api
        .get<Array<{ filename: string; url: string; size: number }>>('/manuscripts/lab-images')
        .then(res => setLabImages(res || []))
        .catch(() => setLabImages([]))
        .finally(() => setLoadingGallery(false));
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleFileChange = async (file: File) => {
    setError('');
    setUploading(true);
    try {
      let uploadTarget: File | Blob = file;
      let targetName = file.name;
      if (isTiffFile(file)) {
        const converted = await convertTiffToPngBlob(file);
        uploadTarget = converted.blob;
        targetName = file.name.replace(/\.(tiff?|tif)$/i, '.png');
      }
      const data = await uploadImageFile(uploadTarget, targetName);
      setSrc(data.url);
    } catch (err: any) {
      setError(err.message || (isEn ? 'Failed to upload image' : '画像のアップロードに失敗しました'));
    } finally {
      setUploading(false);
    }
  };

  const handleConfirm = () => {
    const figId = `fig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    onInsert({ figId, kind, src, caption: caption.trim(), width });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-[#161b22] border border-white/10 rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden text-gray-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-white/10 flex items-center justify-between bg-white/[0.03]">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="font-bold text-sm">
                {isEn ? 'Insert Figure / Table Block (Auto-Numbered & Cross-Ref)' : '図表ブロックの挿入 (自動連番・相互参照対応)'}
              </h3>
              <p className="text-[11px] text-gray-400">
                {isEn
                  ? 'Upload from PC (auto-converts fluorescence TIFF) or pick an image from LabFlow Lab Notes'
                  : 'PCからアップロード（蛍光TIFF自動変換対応）またはLabFlow実験ノート画像を選択'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded text-gray-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto custom-scrollbar space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-400 mb-1">{isEn ? 'Figure / Table Type' : '図表タイプ'}</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as FigureKind)}
                className="w-full bg-[#0d1117] border border-white/15 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
              >
                <option value="figure">Figure (Fig. 1, 2, ...)</option>
                <option value="table">Table (Table 1, 2, ...)</option>
                <option value="supp_figure">Supplementary Figure</option>
                <option value="supp_table">Supplementary Table</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">{isEn ? `Display Width (${width}%)` : `表示幅 (${width}%)`}</label>
              <input
                type="range"
                min={30}
                max={100}
                step={5}
                value={width}
                onChange={(e) => setWidth(Number(e.target.value))}
                className="w-full mt-2 accent-emerald-500"
              />
            </div>
          </div>

          {/* Image source tabs */}
          <div className="flex gap-2 border-b border-white/10 pb-2">
            <button
              type="button"
              onClick={() => setSourceTab('upload')}
              className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                sourceTab === 'upload' ? 'bg-indigo-600 text-white' : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              <Upload className="w-3.5 h-3.5" /> {isEn ? 'Upload from PC' : 'PCからアップロード'}
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('gallery')}
              className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                sourceTab === 'gallery' ? 'bg-indigo-600 text-white' : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" /> {isEn ? `LabFlow Note Images (${labImages.length})` : `LabFlow ノート画像から選ぶ (${labImages.length})`}
            </button>
          </div>

          {sourceTab === 'upload' ? (
            <div
              onClick={() => fileRef.current?.click()}
              className="border-2 border-dashed border-white/15 hover:border-emerald-400/60 rounded-xl p-5 text-center cursor-pointer bg-black/20"
            >
              <input
                ref={fileRef}
                type="file"
                accept="image/*,.tif,.tiff"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileChange(file);
                }}
              />
              {uploading ? (
                <p className="text-xs text-emerald-300 animate-pulse">
                  {isEn ? 'Converting & uploading image...' : '画像を変換・アップロード中...'}
                </p>
              ) : src ? (
                <div className="space-y-2">
                  <img src={src} alt="preview" className="max-h-44 mx-auto rounded border border-white/15 bg-white" />
                  <p className="text-[11px] text-gray-400">
                    {isEn ? 'Click to choose a different image' : 'クリックで別の画像に変更'}
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <Upload className="w-6 h-6 mx-auto text-gray-400" />
                  <p className="text-xs text-gray-300">
                    {isEn ? 'Click to select an image file (PNG / JPG / TIFF)' : 'クリックして画像ファイルを選択 (PNG / JPG / TIFF対応)'}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    {isEn
                      ? 'You can also create a caption-only block without an image (e.g., for table legends)'
                      : '画像なしのキャプション専用ブロック（表キャプション等）も作成できます'}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="max-h-56 overflow-y-auto custom-scrollbar grid grid-cols-3 sm:grid-cols-4 gap-2 p-1 bg-black/20 rounded-xl border border-white/5">
              {loadingGallery ? (
                <p className="col-span-full text-center text-xs text-gray-400 py-8">{isEn ? 'Loading...' : '読み込み中...'}</p>
              ) : labImages.length === 0 ? (
                <p className="col-span-full text-center text-xs text-gray-500 py-8">
                  {isEn ? 'No images uploaded in Lab Notes yet' : '実験ノートにアップロード済みの画像がまだありません'}
                </p>
              ) : (
                labImages.map(img => (
                  <button
                    key={img.filename}
                    type="button"
                    onClick={() => setSrc(img.url)}
                    className={`relative rounded-lg overflow-hidden border p-1 bg-white/5 transition-all ${
                      src === img.url ? 'border-emerald-400 ring-2 ring-emerald-400/50' : 'border-white/10 hover:border-white/30'
                    }`}
                  >
                    <img src={img.url} alt={img.filename} className="w-full h-20 object-contain bg-black/40 rounded" />
                    <div className="text-[10px] text-gray-400 truncate mt-1">{img.filename}</div>
                  </button>
                ))
              )}
            </div>
          )}

          <div>
            <label className="block text-xs text-gray-400 mb-1">{isEn ? 'Caption / Legend' : 'キャプション (Legend)'}</label>
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={3}
              placeholder={isEn ? 'e.g., Representative fluorescence microscopy images showing...' : '例: Representative fluorescence microscopy images showing...'}
              className="w-full bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
            />
          </div>

          {error && <p className="text-xs text-red-400">{error}</p>}
        </div>

        <div className="p-3.5 border-t border-white/10 flex justify-end gap-2 bg-white/[0.02]">
          <button type="button" onClick={onClose} className="btn-secondary px-4 py-1.5 text-xs">
            {isEn ? 'Cancel' : 'キャンセル'}
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={handleConfirm}
            className="btn-primary px-4 py-1.5 text-xs font-semibold flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{isEn ? 'Insert Figure Block' : '図表ブロックを挿入'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

// ─── 5. Unlinked Raw Citation Detector & Linker Assistant Modal ─────────────

interface CitationAssistModalProps {
  isOpen: boolean;
  onClose: () => void;
  detected: DetectedRawCitation[];
  literatures: LiteratureItem[];
  onReplaceRawCitation: (rawMatch: string, litIds: number[]) => void;
}

export const CitationAssistModal: React.FC<CitationAssistModalProps> = ({
  isOpen,
  onClose,
  detected,
  literatures,
  onReplaceRawCitation,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const [manualSelections, setManualSelections] = useState<Record<string, number[]>>({});
  const [searchByRaw, setSearchByRaw] = useState<Record<string, string>>({});

  useEffect(() => {
    if (isOpen) {
      const init: Record<string, number[]> = {};
      detected.forEach(d => {
        init[d.rawMatch] = [...d.suggestedLitIds];
      });
      setManualSelections(init);
      setSearchByRaw({});
    }
  }, [isOpen, detected]);

  if (!isOpen) return null;

  const litMap = new Map(literatures.map(l => [l.id, l]));

  const handleLinkAllMatched = () => {
    detected.forEach(d => {
      const ids = manualSelections[d.rawMatch] || [];
      if (ids.length > 0) {
        onReplaceRawCitation(d.rawMatch, ids);
      }
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-[#161b22] border border-white/10 rounded-2xl w-full max-w-3xl max-h-[86vh] flex flex-col shadow-2xl overflow-hidden text-gray-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-white/10 flex items-center justify-between bg-white/[0.03]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-purple-500/20 text-purple-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm">
                {isEn ? 'Auto-Detect Unlinked Citations & Link to Literature' : '未リンク引用の自動検出＆文献管理へ紐づけ'}
              </h3>
              <p className="text-[11px] text-gray-400">
                {isEn
                  ? 'Batch-convert plain-text citations left after .docx import (e.g., Smith et al., 2023) into smart citations'
                  : '.docx 取り込み後などに残った生テキスト引用 (例: Smith et al., 2023) をスマート引用へ一括変換します'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded text-gray-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
          {detected.length === 0 ? (
            <div className="text-center py-12 text-gray-400 space-y-2">
              <Check className="w-10 h-10 mx-auto text-emerald-400 opacity-70" />
              <p className="text-sm font-medium">
                {isEn ? 'No unlinked plain-text citations found!' : '未リンクの生テキスト引用は見つかりませんでした！'}
              </p>
              <p className="text-xs text-gray-500">
                {isEn
                  ? 'All citations are smart-linked, or no author-year citations are present yet.'
                  : 'すべての引用がスマート管理されているか、まだ著者-年形式の記載がありません。'}
              </p>
            </div>
          ) : (
            detected.map(item => {
              const selectedIds = manualSelections[item.rawMatch] || [];
              const q = (searchByRaw[item.rawMatch] || '').toLowerCase();
              const filteredLits = q
                ? literatures
                    .filter(
                      l =>
                        (l.title || '').toLowerCase().includes(q) ||
                        (l.authors || '').toLowerCase().includes(q) ||
                        String(l.year || '').includes(q)
                    )
                    .slice(0, 6)
                : [];

              return (
                <div key={item.rawMatch} className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-block px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-xs font-semibold">
                        {item.rawMatch}
                      </span>
                      <p className="text-[11px] text-gray-400 mt-1">{item.contextSnippet}</p>
                    </div>
                    <button
                      type="button"
                      disabled={selectedIds.length === 0}
                      onClick={() => onReplaceRawCitation(item.rawMatch, selectedIds)}
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap"
                    >
                      {isEn ? 'Convert to Smart Citation' : 'スマート引用に置換'}
                    </button>
                  </div>

                  {/* Selected / suggested items */}
                  <div className="flex flex-wrap gap-1.5">
                    {selectedIds.map(id => {
                      const lit = litMap.get(id);
                      return (
                        <span
                          key={id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px]"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>
                            {lit ? `${lit.authors?.split(',')[0] || 'Unknown'} (${lit.year}) ${lit.title.slice(0, 35)}…` : `#${id}`}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setManualSelections(prev => ({
                                ...prev,
                                [item.rawMatch]: (prev[item.rawMatch] || []).filter(x => x !== id),
                              }))
                            }
                            className="hover:text-white"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      );
                    })}
                    {selectedIds.length === 0 && (
                      <span className="text-[11px] text-gray-500 italic">
                        {isEn
                          ? 'No automatic match — search Literature below to link manually'
                          : '自動一致なし — 下の検索欄から文献を選んで紐づけできます'}
                      </span>
                    )}
                  </div>

                  {/* Manual search */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={searchByRaw[item.rawMatch] || ''}
                      onChange={(e) =>
                        setSearchByRaw(prev => ({ ...prev, [item.rawMatch]: e.target.value }))
                      }
                      placeholder={isEn ? 'Search Literature by author, year, or title to add...' : '文献管理から著者名・年・タイトルで検索して追加...'}
                      className="w-full bg-black/30 border border-white/10 rounded-lg pl-8 pr-3 py-1 text-xs text-white outline-none focus:border-indigo-500"
                    />
                    {filteredLits.length > 0 && (
                      <div className="mt-1 bg-[#0d1117] border border-white/15 rounded-lg divide-y divide-white/5 max-h-36 overflow-y-auto">
                        {filteredLits.map(lit => (
                          <button
                            key={lit.id}
                            type="button"
                            onClick={() => {
                              setManualSelections(prev => ({
                                ...prev,
                                [item.rawMatch]: Array.from(new Set([...(prev[item.rawMatch] || []), lit.id])),
                              }));
                              setSearchByRaw(prev => ({ ...prev, [item.rawMatch]: '' }));
                            }}
                            className="w-full text-left px-2.5 py-1.5 hover:bg-indigo-500/20 text-xs flex justify-between gap-2"
                          >
                            <span className="truncate text-gray-200">{lit.title}</span>
                            <span className="text-gray-400 whitespace-nowrap text-[11px]">
                              {lit.authors?.split(',')[0]} ({lit.year})
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="p-3.5 border-t border-white/10 flex justify-between items-center bg-white/[0.02]">
          <span className="text-xs text-gray-400">
            {isEn ? `Detected: ${detected.length}` : `検出数: ${detected.length} 件`}
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-secondary px-3.5 py-1.5 text-xs">
              {isEn ? 'Close' : '閉じる'}
            </button>
            {detected.length > 0 && (
              <button
                type="button"
                onClick={handleLinkAllMatched}
                className="btn-primary px-4 py-1.5 text-xs font-semibold flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isEn ? 'Convert All Matched' : '紐づけ済みを一括変換'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── 6. Export (.docx & Lightweight Vector PDF) Modal ───────────────────────

interface ExportManuscriptModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  authors: string;
  subtitle: string;
  html: string;
  literatureMap: Map<number, LiteratureItem>;
  citationStyle: CitationStyleId;
}

export const ExportManuscriptModal: React.FC<ExportManuscriptModalProps> = ({
  isOpen,
  onClose,
  title,
  authors,
  subtitle,
  html,
  literatureMap,
  citationStyle,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const [lineSpacing, setLineSpacing] = useState<1.15 | 1.5 | 2.0>(2.0);
  const [fontFamily, setFontFamily] = useState<'Times New Roman' | 'Arial' | 'Calibri' | 'Yu Mincho'>('Times New Roman');
  const [fontSizePt, setFontSizePt] = useState<10.5 | 11 | 12>(11);
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [showPageNumbers, setShowPageNumbers] = useState(true);
  const [includeReferences, setIncludeReferences] = useState(true);
  const [lightweightImages, setLightweightImages] = useState(true);
  const [busy, setBusy] = useState<'docx' | 'pdf' | null>(null);

  if (!isOpen) return null;

  const baseOpts: ManuscriptExportOptions = {
    title,
    authors,
    subtitle,
    html,
    literatureMap,
    citationStyle,
    lineSpacing,
    fontFamily,
    fontSizePt,
    showLineNumbers,
    showPageNumbers,
    includeReferences,
    lightweightImages,
  };

  const applyPreset = (preset: 'submission' | 'compact' | 'japanese') => {
    if (preset === 'submission') {
      setLineSpacing(2.0);
      setFontFamily('Times New Roman');
      setFontSizePt(12);
      setShowLineNumbers(true);
      setShowPageNumbers(true);
      setIncludeReferences(true);
      setLightweightImages(true);
    } else if (preset === 'compact') {
      setLineSpacing(1.15);
      setFontFamily('Arial');
      setFontSizePt(10.5);
      setShowLineNumbers(false);
      setShowPageNumbers(true);
      setIncludeReferences(true);
      setLightweightImages(true);
    } else {
      setLineSpacing(1.5);
      setFontFamily('Yu Mincho');
      setFontSizePt(10.5);
      setShowLineNumbers(false);
      setShowPageNumbers(true);
      setIncludeReferences(true);
      setLightweightImages(true);
    }
  };

  const handleDocx = async () => {
    setBusy('docx');
    try {
      await exportManuscriptToDocx(baseOpts);
    } finally {
      setBusy(null);
    }
  };

  const handlePdf = async () => {
    setBusy('pdf');
    try {
      await exportLightweightPdf(baseOpts);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-[#161b22] border border-white/10 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden text-gray-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-white/10 flex items-center justify-between bg-white/[0.03]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm">
                {isEn ? 'Export Manuscript (.docx / Lightweight Vector PDF)' : '論文エクスポート (.docx / 超軽量ベクターPDF)'}
              </h3>
              <p className="text-[11px] text-gray-400">
                {isEn
                  ? 'Automatically resolves citation numbers, figure/table numbers, and References'
                  : '引用番号・図表番号・Referencesを自動解決して書き出します'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded text-gray-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Quick Presets */}
          <div>
            <label className="block text-gray-400 mb-1.5">{isEn ? 'Presets' : 'プリセット'}</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => applyPreset('submission')}
                className="p-2 rounded-lg bg-white/5 hover:bg-indigo-500/20 border border-white/10 text-left"
              >
                <div className="font-semibold text-gray-200">{isEn ? 'Submission Standard' : '投稿標準 (英語)'}</div>
                <div className="text-[10px] text-gray-400">{isEn ? 'Double-spaced · Line numbers' : '2.0行間・行番号あり'}</div>
              </button>
              <button
                type="button"
                onClick={() => applyPreset('compact')}
                className="p-2 rounded-lg bg-white/5 hover:bg-indigo-500/20 border border-white/10 text-left"
              >
                <div className="font-semibold text-gray-200">{isEn ? 'Compact Review' : '省スペース確認用'}</div>
                <div className="text-[10px] text-gray-400">{isEn ? '1.15 spacing · Best for Lite PDF' : '1.15行間・軽量PDF最適'}</div>
              </button>
              <button
                type="button"
                onClick={() => applyPreset('japanese')}
                className="p-2 rounded-lg bg-white/5 hover:bg-indigo-500/20 border border-white/10 text-left"
              >
                <div className="font-semibold text-gray-200">{isEn ? 'Japanese Report / Paper' : '日本語レポート/論文'}</div>
                <div className="text-[10px] text-gray-400">{isEn ? 'Yu Mincho · 1.5 spacing' : '游明朝・1.5行間'}</div>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-gray-400 mb-1">{isEn ? 'Font' : 'フォント'}</label>
              <select
                value={fontFamily}
                onChange={(e) => setFontFamily(e.target.value as any)}
                className="w-full bg-[#0d1117] border border-white/15 rounded-lg px-2.5 py-1.5 text-white outline-none"
              >
                <option value="Times New Roman">Times New Roman</option>
                <option value="Arial">Arial</option>
                <option value="Calibri">Calibri</option>
                <option value="Yu Mincho">{isEn ? 'Yu Mincho (JP Serif)' : '游明朝 (Yu Mincho)'}</option>
              </select>
            </div>
            <div>
              <label className="block text-gray-400 mb-1">{isEn ? 'Font Size' : '文字サイズ'}</label>
              <select
                value={fontSizePt}
                onChange={(e) => setFontSizePt(Number(e.target.value) as any)}
                className="w-full bg-[#0d1117] border border-white/15 rounded-lg px-2.5 py-1.5 text-white outline-none"
              >
                <option value={10.5}>10.5 pt</option>
                <option value={11}>11 pt</option>
                <option value={12}>12 pt</option>
              </select>
            </div>
            <div>
              <label className="block text-gray-400 mb-1">{isEn ? 'Line Spacing' : '行間'}</label>
              <select
                value={lineSpacing}
                onChange={(e) => setLineSpacing(Number(e.target.value) as any)}
                className="w-full bg-[#0d1117] border border-white/15 rounded-lg px-2.5 py-1.5 text-white outline-none"
              >
                <option value={1.15}>{isEn ? '1.15 (Compact)' : '1.15 (コンパクト)'}</option>
                <option value={1.5}>{isEn ? '1.5 (Standard)' : '1.5 (標準)'}</option>
                <option value={2.0}>{isEn ? '2.0 (Double-spaced)' : '2.0 (ダブルスペース)'}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl bg-black/25 border border-white/10">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showLineNumbers}
                onChange={(e) => setShowLineNumbers(e.target.checked)}
                className="accent-indigo-500"
              />
              <span>{isEn ? 'Line numbers (for peer review)' : '行番号を付与 (投稿査読用)'}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showPageNumbers}
                onChange={(e) => setShowPageNumbers(e.target.checked)}
                className="accent-indigo-500"
              />
              <span>{isEn ? 'Show page numbers in footer' : 'ページ番号をフッターに表示'}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeReferences}
                onChange={(e) => setIncludeReferences(e.target.checked)}
                className="accent-indigo-500"
              />
              <span>{isEn ? 'Auto-append References section' : '末尾に References を自動生成'}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={lightweightImages}
                onChange={(e) => setLightweightImages(e.target.checked)}
                className="accent-emerald-500"
              />
              <span className="text-emerald-300 font-medium">
                {isEn ? 'Optimize images (Ultra-light PDF/DOCX)' : '画像軽量圧縮 (超軽量PDF/DOCX)'}
              </span>
            </label>
          </div>

          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-200 leading-relaxed">
            {isEn ? (
              <>
                <strong>How Lightweight Vector PDF works:</strong> Text is rendered natively as searchable, copyable vectors while embedded images are optimized to ideal resolution, keeping file sizes tiny (tens to hundreds of KB). Choose &ldquo;Save as PDF&rdquo; in the print dialog.
              </>
            ) : (
              <>
                <strong>超軽量ベクターPDFの仕組み:</strong> テキストを画像化せずネイティブベクターとして出力し、埋め込み画像のみ適正解像度へ自動最適化するため、数十KB〜数百KBの軽量サイズでテキスト検索・コピーも可能な美しいPDFを保存できます（印刷ダイアログで「PDFに保存」を選択してください）。
              </>
            )}
          </div>
        </div>

        <div className="p-4 border-t border-white/10 flex flex-wrap items-center justify-end gap-2 bg-white/[0.02]">
          <button type="button" onClick={onClose} className="btn-secondary px-3.5 py-2 text-xs">
            {isEn ? 'Close' : '閉じる'}
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={handleDocx}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span>{busy === 'docx' ? (isEn ? 'Generating...' : '生成中...') : (isEn ? 'Download Word (.docx)' : 'Word (.docx) ダウンロード')}</span>
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={handlePdf}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            <span>{busy === 'pdf' ? (isEn ? 'Preparing...' : '準備中...') : (isEn ? 'Export Lite PDF' : '軽量PDF出力')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

// ─── 7. Storage Destination Modal (Local vs Google Drive) ───────────────────

interface StorageDestinationModalProps {
  isOpen: boolean;
  onClose: () => void;
  storageType: ManuscriptStorageType;
  storagePath: string;
  googleDriveFileId: string;
  lastSyncedAt: string;
  onApply: (config: {
    storage_type: ManuscriptStorageType;
    storage_path: string;
    syncNow?: boolean;
  }) => Promise<void>;
}

export const StorageDestinationModal: React.FC<StorageDestinationModalProps> = ({
  isOpen,
  onClose,
  storageType,
  storagePath,
  googleDriveFileId,
  lastSyncedAt,
  onApply,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const [group, setGroup] = useState<'local' | 'gdrive'>(
    storageType === 'google_drive_desktop' || storageType === 'google_drive_api' ? 'gdrive' : 'local'
  );
  const [selectedType, setSelectedType] = useState<ManuscriptStorageType>(storageType || 'local');
  const [pathInput, setPathInput] = useState(storagePath || '');
  const [gdriveFolderName, setGdriveFolderName] = useState(
    storageType === 'google_drive_api' && storagePath ? storagePath : 'LabFlow_Manuscripts'
  );
  const [clientId, setClientId] = useState(() => getSavedGoogleClientId());
  const [gdriveConnected, setGdriveConnected] = useState(() => hasValidGoogleDriveToken());

  const [detected, setDetected] = useState<{
    defaultLocalPath: string;
    localCandidates: Array<{ label: string; path: string; exists: boolean }>;
    googleDriveCandidates: Array<{ label: string; path: string; root: string }>;
  } | null>(null);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [connectingOAuth, setConnectingOAuth] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      const isGdrive = storageType === 'google_drive_desktop' || storageType === 'google_drive_api';
      setGroup(isGdrive ? 'gdrive' : 'local');
      setSelectedType(storageType || 'local');
      setPathInput(storagePath || '');
      if (storageType === 'google_drive_api' && storagePath) {
        setGdriveFolderName(storagePath);
      }
      setClientId(getSavedGoogleClientId());
      setGdriveConnected(hasValidGoogleDriveToken());
      setError('');

      api
        .get<any>('/manuscripts/storage-detect')
        .then(res => setDetected(res))
        .catch(() => setDetected(null));
    }
  }, [isOpen, storageType, storagePath]);

  if (!isOpen) return null;

  const handlePickFolder = async (targetType: 'local_folder' | 'google_drive_desktop') => {
    setError('');
    setPickingFolder(true);
    try {
      const res = await api.post<{ cancelled: boolean; path: string }>('/manuscripts/pick-folder');
      if (!res.cancelled && res.path) {
        setSelectedType(targetType);
        setPathInput(res.path);
      }
    } catch (err: any) {
      setError(err.message || (isEn ? 'Failed to pick folder. Please enter the path manually below.' : 'フォルダ選択に失敗しました。下の入力欄にパスを直接入力してください。'));
    } finally {
      setPickingFolder(false);
    }
  };

  const handleTestGoogleAuth = async () => {
    setError('');
    if (!clientId.trim()) {
      setError(isEn ? 'Please enter your Google OAuth Client ID' : 'Google OAuth Client ID を入力してください');
      return;
    }
    saveGoogleClientId(clientId.trim());
    setConnectingOAuth(true);
    try {
      await requestGoogleDriveAccessToken(clientId.trim(), true);
      setGdriveConnected(true);
    } catch (err: any) {
      setError(err.message || (isEn ? 'Google authentication failed' : 'Google認証に失敗しました'));
    } finally {
      setConnectingOAuth(false);
    }
  };

  const handleConfirm = async (syncNow: boolean) => {
    setError('');
    let finalType = selectedType;
    let finalPath = pathInput.trim();

    if (group === 'local') {
      if (finalType !== 'local' && finalType !== 'local_folder') {
        finalType = 'local';
      }
      if (finalType === 'local_folder' && !finalPath) {
        finalPath = detected?.defaultLocalPath || '';
      }
    } else {
      if (finalType !== 'google_drive_desktop' && finalType !== 'google_drive_api') {
        finalType =
          detected && detected.googleDriveCandidates.length > 0
            ? 'google_drive_desktop'
            : 'google_drive_api';
      }
      if (finalType === 'google_drive_desktop' && !finalPath) {
        if (detected && detected.googleDriveCandidates.length > 0) {
          finalPath = detected.googleDriveCandidates[0]!.path;
        } else {
          setError(
            isEn
              ? 'Please specify a Google Drive for Desktop folder or choose Google Drive API Direct Sync'
              : 'Google Drive デスクトップの保存先フォルダを指定するか、Google Drive API 直接連携を選択してください'
          );
          return;
        }
      }
      if (finalType === 'google_drive_api') {
        if (!clientId.trim()) {
          setError(
            isEn
              ? 'An OAuth Client ID is required for Google Drive API Direct Sync'
              : 'Google Drive API 直接連携には OAuth Client ID の入力が必要です'
          );
          return;
        }
        saveGoogleClientId(clientId.trim());
        finalPath = gdriveFolderName.trim() || 'LabFlow_Manuscripts';
      }
    }

    setSaving(true);
    try {
      await onApply({
        storage_type: finalType,
        storage_path: finalPath,
        syncNow,
      });
      onClose();
    } catch (err: any) {
      setError(err.message || (isEn ? 'Failed to save storage settings or sync' : '保存先の設定・同期に失敗しました'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-[#161b22] border border-white/10 rounded-2xl w-full max-w-xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-gray-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-white/10 flex items-center justify-between bg-white/[0.03]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-400">
              {group === 'gdrive' ? <Cloud className="w-5 h-5" /> : <HardDrive className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="font-bold text-sm">
                {isEn ? 'Select Draft Storage Destination (Local / Google Drive)' : 'ドラフト保存先の選択 (ローカル / Google Drive)'}
              </h3>
              <p className="text-[11px] text-gray-400">
                {isEn
                  ? 'Automatically syncs the latest draft and .docx to your chosen destination on every Save (Ctrl+S)'
                  : '保存（Ctrl+S）のたびに指定先へ最新ドラフトと .docx を自動同期します'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded text-gray-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto custom-scrollbar space-y-4 text-xs">
          {/* Primary Destination Switch: Local vs Google Drive */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setGroup('local');
                if (selectedType !== 'local' && selectedType !== 'local_folder') {
                  setSelectedType('local_folder');
                }
              }}
              className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                group === 'local'
                  ? 'bg-indigo-500/15 border-indigo-400 text-white shadow'
                  : 'bg-white/[0.03] border-white/10 text-gray-400 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <HardDrive className={`w-5 h-5 flex-shrink-0 ${group === 'local' ? 'text-indigo-400' : 'text-gray-500'}`} />
              <div>
                <div className="font-bold text-sm">{isEn ? 'Local Storage' : 'ローカル保存'}</div>
                <div className="text-[10px] text-gray-400">{isEn ? 'LabFlow DB / PC Folder' : 'LabFlow DB / PCフォルダ'}</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setGroup('gdrive');
                if (selectedType !== 'google_drive_desktop' && selectedType !== 'google_drive_api') {
                  if (detected && detected.googleDriveCandidates.length > 0) {
                    setSelectedType('google_drive_desktop');
                    if (!pathInput) setPathInput(detected.googleDriveCandidates[0]!.path);
                  } else {
                    setSelectedType('google_drive_desktop');
                  }
                }
              }}
              className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                group === 'gdrive'
                  ? 'bg-emerald-500/15 border-emerald-400 text-white shadow'
                  : 'bg-white/[0.03] border-white/10 text-gray-400 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Cloud className={`w-5 h-5 flex-shrink-0 ${group === 'gdrive' ? 'text-emerald-400' : 'text-gray-500'}`} />
              <div>
                <div className="font-bold text-sm">Google Drive</div>
                <div className="text-[10px] text-gray-400">{isEn ? 'Drive Folder / Cloud API' : 'Driveフォルダ / クラウドAPI'}</div>
              </div>
            </button>
          </div>

          {group === 'local' ? (
            <div className="space-y-3">
              <label
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer ${
                  selectedType === 'local'
                    ? 'bg-indigo-500/10 border-indigo-400/60'
                    : 'bg-white/[0.02] border-white/10 hover:bg-white/[0.05]'
                }`}
              >
                <input
                  type="radio"
                  checked={selectedType === 'local'}
                  onChange={() => setSelectedType('local')}
                  className="mt-0.5 accent-indigo-500"
                />
                <div>
                  <div className="font-semibold text-gray-100">
                    {isEn ? 'LabFlow Internal Database Only (Default)' : 'LabFlow 内部データベースのみ (標準)'}
                  </div>
                  <div className="text-[11px] text-gray-400 mt-0.5">
                    {isEn
                      ? 'Fast local storage inside the app SQLite database (including version history).'
                      : 'アプリ内の SQLite データベース（バージョン履歴含む）に高速保存します。'}
                  </div>
                </div>
              </label>

              <div
                className={`p-3 rounded-xl border space-y-2.5 ${
                  selectedType === 'local_folder'
                    ? 'bg-indigo-500/10 border-indigo-400/60'
                    : 'bg-white/[0.02] border-white/10'
                }`}
              >
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={selectedType === 'local_folder'}
                    onChange={() => {
                      setSelectedType('local_folder');
                      if (!pathInput && detected?.defaultLocalPath) {
                        setPathInput(detected.defaultLocalPath);
                      }
                    }}
                    className="mt-0.5 accent-indigo-500"
                  />
                  <div>
                    <div className="font-semibold text-gray-100">
                      {isEn ? 'Auto-save .docx + Draft to Local Folder' : '指定ローカルフォルダへ .docx + ドラフトを自動保存'}
                    </div>
                    <div className="text-[11px] text-gray-400 mt-0.5">
                      {isEn
                        ? 'Exports the latest Word (.docx) and editable backup (.labflow.json) to the chosen folder on every save.'
                        : '保存するたびに指定フォルダへ最新の Word (.docx) と編集バックアップ (.labflow.json) を書き出します。'}
                    </div>
                  </div>
                </label>

                {selectedType === 'local_folder' && (
                  <div className="pl-6 space-y-2">
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={pathInput}
                        onChange={(e) => setPathInput(e.target.value)}
                        placeholder={isEn ? 'e.g., C:\\Users\\...\\Documents\\LabFlow_Manuscripts' : '例: C:\\Users\\...\\Documents\\LabFlow_Manuscripts'}
                        className="flex-1 bg-black/40 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        disabled={pickingFolder}
                        onClick={() => handlePickFolder('local_folder')}
                        className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-gray-200 flex items-center gap-1 whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>{pickingFolder ? (isEn ? 'Picking...' : '選択中...') : (isEn ? 'Browse' : 'フォルダ参照')}</span>
                      </button>
                    </div>

                    {detected?.localCandidates && detected.localCandidates.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {detected.localCandidates.map((c, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setPathInput(c.path)}
                            className="px-2 py-0.5 rounded bg-white/5 hover:bg-indigo-500/20 border border-white/10 text-[10px] text-gray-300"
                          >
                            📁 {c.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Option A: Google Drive Desktop Folder */}
              <div
                className={`p-3 rounded-xl border space-y-2.5 ${
                  selectedType === 'google_drive_desktop'
                    ? 'bg-emerald-500/10 border-emerald-400/60'
                    : 'bg-white/[0.02] border-white/10'
                }`}
              >
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={selectedType === 'google_drive_desktop'}
                    onChange={() => setSelectedType('google_drive_desktop')}
                    className="mt-0.5 accent-emerald-500"
                  />
                  <div>
                    <div className="font-semibold text-gray-100 flex items-center gap-1.5">
                      <span>
                        {isEn
                          ? 'Google Drive Desktop Folder Sync (Easy · No Setup)'
                          : 'Google Drive デスクトップフォルダ同期 (かんたん・設定不要)'}
                      </span>
                    </div>
                    <div className="text-[11px] text-gray-400 mt-0.5">
                      {isEn ? (
                        <>Automatically exports and syncs to your local Google Drive folder (e.g., <code className="text-emerald-300">G:\My Drive\LabFlow_Manuscripts</code>).</>
                      ) : (
                        <>PC上の Google Drive フォルダ（例: <code className="text-emerald-300">G:\マイドライブ\LabFlow_Manuscripts</code>）へ自動書き出しして同期します。</>
                      )}
                    </div>
                  </div>
                </label>

                {selectedType === 'google_drive_desktop' && (
                  <div className="pl-6 space-y-2">
                    {detected && detected.googleDriveCandidates.length > 0 ? (
                      <div className="space-y-1">
                        <div className="text-[10px] text-emerald-300 font-semibold">
                          {isEn ? '✓ Detected Google Drive folder(s) on this PC:' : '✓ このPCで Google Drive フォルダを検出しました:'}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {detected.googleDriveCandidates.map((c, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setPathInput(c.path)}
                              className={`px-2.5 py-1 rounded-lg border text-[11px] transition-all ${
                                pathInput === c.path
                                  ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200 font-semibold'
                                  : 'bg-white/5 border-white/10 text-gray-300 hover:bg-emerald-500/15'
                              }`}
                            >
                              ☁️ {c.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2">
                        {isEn
                          ? 'Google Drive for Desktop mount was not auto-detected. Use "Browse" to select a folder or choose "Google Drive API Direct Cloud Sync" below.'
                          : 'Google Drive for Desktop のマウント先が自動検出されませんでした。「フォルダ参照」から指定するか、下の「Google Drive API 直接連携」をご利用ください。'}
                      </div>
                    )}

                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={pathInput}
                        onChange={(e) => setPathInput(e.target.value)}
                        placeholder={isEn ? 'e.g., G:\\My Drive\\LabFlow_Manuscripts' : '例: G:\\マイドライブ\\LabFlow_Manuscripts'}
                        className="flex-1 bg-black/40 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        disabled={pickingFolder}
                        onClick={() => handlePickFolder('google_drive_desktop')}
                        className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-gray-200 flex items-center gap-1 whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Browse' : 'フォルダ参照'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Option B: Google Drive API Direct OAuth */}
              <div
                className={`p-3 rounded-xl border space-y-2.5 ${
                  selectedType === 'google_drive_api'
                    ? 'bg-emerald-500/10 border-emerald-400/60'
                    : 'bg-white/[0.02] border-white/10'
                }`}
              >
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={selectedType === 'google_drive_api'}
                    onChange={() => setSelectedType('google_drive_api')}
                    className="mt-0.5 accent-emerald-500"
                  />
                  <div>
                    <div className="font-semibold text-gray-100">
                      {isEn ? 'Google Drive API Direct Cloud Sync (OAuth)' : 'Google Drive API 直接クラウド保存 (OAuth)'}
                    </div>
                    <div className="text-[11px] text-gray-400 mt-0.5">
                      {isEn
                        ? 'No desktop app needed. Sign in to Google in your browser to upload and update .docx directly in a Drive folder.'
                        : 'Google Driveアプリ不要。ブラウザからGoogleアカウントへログインし、Drive上のフォルダへ直接 .docx を保存・上書き更新します。'}
                    </div>
                  </div>
                </label>

                {selectedType === 'google_drive_api' && (
                  <div className="pl-6 space-y-2.5">
                    <div>
                      <label className="block text-[11px] text-gray-400 mb-1">Google OAuth Client ID</label>
                      <input
                        type="text"
                        value={clientId}
                        onChange={(e) => setClientId(e.target.value)}
                        placeholder="xxxx-xxxx.apps.googleusercontent.com"
                        className="w-full bg-black/40 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-gray-400 mb-1">
                        {isEn ? 'Google Drive Target Folder Name' : 'Google Drive 保存先フォルダ名'}
                      </label>
                      <input
                        type="text"
                        value={gdriveFolderName}
                        onChange={(e) => setGdriveFolderName(e.target.value)}
                        placeholder="LabFlow_Manuscripts"
                        className="w-full bg-black/40 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={connectingOAuth}
                        onClick={handleTestGoogleAuth}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Cloud className="w-3.5 h-3.5" />
                        <span>
                          {connectingOAuth
                            ? (isEn ? 'Authenticating...' : '認証中...')
                            : gdriveConnected
                            ? (isEn ? 'Re-authenticate Google' : 'Googleアカウント再認証')
                            : (isEn ? 'Sign in with Google' : 'Googleでログイン')}
                        </span>
                      </button>
                      {gdriveConnected && (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-emerald-300 font-semibold">
                            {isEn ? '✓ Connected' : '✓ 認証済み'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              clearGoogleDriveToken();
                              setGdriveConnected(false);
                            }}
                            className="text-[10px] text-gray-400 hover:text-red-300 underline"
                          >
                            {isEn ? 'Disconnect' : '解除'}
                          </button>
                        </div>
                      )}
                    </div>
                    {googleDriveFileId && (
                      <a
                        href={`https://drive.google.com/file/d/${googleDriveFileId}/view`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" /> {isEn ? 'Open saved file on Google Drive' : 'Google Drive 上の保存ファイルを開く'}
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {lastSyncedAt && (
            <div className="text-[11px] text-gray-400 flex items-center justify-between px-1">
              <span>{isEn ? 'Last synced:' : '最終同期:'} {lastSyncedAt.replace('T', ' ').substring(0, 19)}</span>
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/30 text-red-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-white/10 flex flex-wrap items-center justify-end gap-2 bg-white/[0.02]">
          <button type="button" onClick={onClose} className="btn-secondary px-3.5 py-1.5 text-xs">
            {isEn ? 'Cancel' : 'キャンセル'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleConfirm(false)}
            className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-gray-200 text-xs font-medium"
          >
            {isEn ? 'Save Settings Only' : '設定のみ保存'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleConfirm(true)}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${saving ? 'animate-spin' : ''}`} />
            <span>{saving ? (isEn ? 'Syncing...' : '同期中...') : (isEn ? 'Save & Sync Now' : '設定して今すぐ保存・同期')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
