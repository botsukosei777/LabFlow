import React, { useState, useEffect, useMemo, useCallback, useContext, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import 'katex/dist/katex.min.css';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Superscript from '@tiptap/extension-superscript';
import Subscript from '@tiptap/extension-subscript';
import TextAlign from '@tiptap/extension-text-align';
import { Table, TableRow, TableCell, TableHeader } from '@tiptap/extension-table';
import ImageExtension from '@tiptap/extension-image';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import { TextStyleKit } from '@tiptap/extension-text-style';
import {
  FileText, Plus, Search, Trash2, Save, GitCommit, GitCompare, History,
  MessageSquare, BookOpen, Download, Upload, Bold, Italic, Underline as UnderlineIcon,
  Strikethrough, Superscript as SupIcon, Subscript as SubIcon, AlignLeft,
  AlignCenter, AlignRight, AlignJustify, List, ListOrdered, Quote, Table as TableIcon,
  Image as ImageIcon, Link2, Highlighter, Undo2, Redo2, PanelLeft, PanelRight,
  CheckCircle2, Circle, Sparkles, AlertTriangle, RotateCcw, Columns, Eye,
  ListTree, Hash, FileDown, Minus, PlusSquare, MinusSquare, NotebookPen, X, Edit3,
  HardDrive, Cloud, Database, Bookmark, Sigma
} from 'lucide-react';
import { api } from '../../api/client';
import i18nGlobal from '../../i18n';
import { ToastContext } from '../../App';
import type { LiteratureItem, Manuscript, ManuscriptVersion, ManuscriptComment, ManuscriptStorageType, ManuscriptWordLimitConfig } from '../../types';
import { CITATION_STYLES, type CitationStyleId } from '../../utils/citationEngine';
import { CitationPickerModal } from '../notebook/CitationPickerModal';
import {
  analyzeManuscriptHtml,
  detectRawCitationsInHtml,
  type FigureKind,
} from './manuscriptUtils';
import {
  ManuscriptEditorContext,
  CitationNode,
  CrossRefNode,
  FigureBlockNode,
  MathBlockNode,
  MathInlineNode,
  SectionMarkerExtension,
} from './tiptapExtensions';
import { EquationEditorModal } from './EquationEditorModal';
import {
  NewManuscriptModal,
  SaveVersionModal,
  VersionDiffModal,
  FigureInsertModal,
  CitationAssistModal,
  ExportManuscriptModal,
  StorageDestinationModal,
} from './ManuscriptModals';
import { generateManuscriptDocxBlob } from './manuscriptExporters';
import { getSavedGoogleClientId, uploadDocxToGoogleDrive } from './googleDriveSync';
import { DbTableInsertModal } from '../shared/DbTableInsertModal';
import { ManuscriptAiPanel, type AiReviewComment } from './ManuscriptAiPanel';
import { useUnsavedChangesGuard } from '../shared/UnsavedChangesGuard';

interface NotebookSummary {
  id: number;
  title: string;
  content: string;
  date: string;
}

interface ManuscriptStudioProps {
  literatures: LiteratureItem[];
  notebooks?: NotebookSummary[];
}

export const ManuscriptStudio: React.FC<ManuscriptStudioProps> = ({
  literatures,
  notebooks = [],
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const { addToast } = useContext(ToastContext);

  // Manuscripts list & active manuscript
  const [manuscripts, setManuscripts] = useState<Manuscript[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [searchListQuery, setSearchListQuery] = useState('');
  const [activeId, setActiveId] = useState<number | null>(null);
  const [activeMs, setActiveMs] = useState<Manuscript | null>(null);

  // Editable metadata & HTML
  const [title, setTitle] = useState('');
  const [authors, setAuthors] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [citationStyle, setCitationStyle] = useState<CitationStyleId>('nature');
  const [contentHtml, setContentHtml] = useState('<p></p>');
  const [wordLimitConfig, setWordLimitConfig] = useState<ManuscriptWordLimitConfig>({});
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [paperLineHeight, setPaperLineHeight] = useState<1.4 | 1.7 | 2.0>(1.7);

  // Storage destination state (Local vs Google Drive)
  const [storageType, setStorageType] = useState<ManuscriptStorageType>('local');
  const [storagePath, setStoragePath] = useState('');
  const [googleDriveFileId, setGoogleDriveFileId] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState('');
  const [storageModalOpen, setStorageModalOpen] = useState(false);
  const [dbTableModalOpen, setDbTableModalOpen] = useState(false);
  const [equationModal, setEquationModal] = useState<{
    isOpen: boolean;
    mode: 'block' | 'inline';
    latex: string;
    numbered: boolean;
    eqId?: string;
    nodePos: number | null;
  }>({
    isOpen: false,
    mode: 'block',
    latex: '',
    numbered: true,
    nodePos: null,
  });

  // Versions & Comments
  const [versions, setVersions] = useState<ManuscriptVersion[]>([]);
  const [showAutoVersions, setShowAutoVersions] = useState(false);
  const [comments, setComments] = useState<ManuscriptComment[]>([]);
  const [commentFilter, setCommentFilter] = useState<'all' | 'open' | 'resolved'>('open');
  const [newCommentText, setNewCommentText] = useState('');
  const [newCommentQuote, setNewCommentQuote] = useState('');
  const [newCommentSection, setNewCommentSection] = useState('');

  // Side panels state
  const [leftOpen, setLeftOpen] = useState(true);
  const [leftTab, setLeftTab] = useState<'files' | 'outline'>('files');
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState<'versions' | 'comments' | 'citations' | 'split' | 'ai'>('versions');

  // Split Reference View state (PDF or Notebook)
  const [splitSource, setSplitSource] = useState<'pdf' | 'notebook'>('pdf');
  const [selectedPdfLitId, setSelectedPdfLitId] = useState<number | null>(null);
  const [selectedNotebookId, setSelectedNotebookId] = useState<number | null>(null);
  const [splitSearch, setSplitSearch] = useState('');

  // Modals
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [saveVersionModalOpen, setSaveVersionModalOpen] = useState(false);
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [diffBaseVersionId, setDiffBaseVersionId] = useState<number | null>(null);
  const [figureModalOpen, setFigureModalOpen] = useState(false);
  const [citationPickerOpen, setCitationPickerOpen] = useState(false);
  const [editingCitationPos, setEditingCitationPos] = useState<number | null>(null);
  const [editingCitationLitIds, setEditingCitationLitIds] = useState<number[]>([]);
  const [citationAssistOpen, setCitationAssistOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [showCrossRefMenu, setShowCrossRefMenu] = useState(false);
  const [showTableMenu, setShowTableMenu] = useState(false);
  const [showSectionMenu, setShowSectionMenu] = useState(false);
  const [selectionTick, setSelectionTick] = useState(0);
  const [sectionTitleDraft, setSectionTitleDraft] = useState('');
  const [editingLimitKey, setEditingLimitKey] = useState<string | null>(null);
  const [editingLimitVal, setEditingLimitVal] = useState('');

  const SECTION_PRESETS = ['Abstract', 'Introduction', 'Results', 'Discussion', 'Methods', 'Conclusion', 'Acknowledgements'];

  const docxOverwriteRef = useRef<HTMLInputElement>(null);
  const paperScrollRef = useRef<HTMLDivElement>(null);
  const isHydratingRef = useRef(false);

  const literatureMap = useMemo(() => {
    const map = new Map<number, LiteratureItem>();
    literatures.forEach(l => map.set(l.id, l));
    return map;
  }, [literatures]);

  const pdfLiteratures = useMemo(
    () => literatures.filter(l => Boolean(l.pdf_filename || l.pdf_path)),
    [literatures]
  );

  const autoHeadingSections = wordLimitConfig.autoHeadingSections ?? true;

  // Real-time document analysis (citations, figures, outline, section word counts)
  const analysis = useMemo(
    () =>
      analyzeManuscriptHtml(contentHtml, literatureMap, citationStyle, wordLimitConfig.sections, {
        autoHeadingSections,
      }),
    [contentHtml, literatureMap, citationStyle, wordLimitConfig.sections, autoHeadingSections]
  );

  const detectedRawCitations = useMemo(
    () => detectRawCitationsInHtml(contentHtml, literatures),
    [contentHtml, literatures]
  );

  // ─── Tiptap Editor Instance ───────────────────────────────────────────────
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        link: { openOnClick: false },
      }),
      TextStyleKit,
      Superscript,
      Subscript,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      ImageExtension.configure({ allowBase64: true }),
      Placeholder.configure({
        placeholder: () =>
          i18nGlobal.language?.startsWith('en')
            ? 'Start writing your manuscript here... Use the toolbar to insert headings, tables, figures, and citations.'
            : 'ここから論文の執筆を開始できます... ツールバーから見出し・表・図表・文献引用を挿入できます。',
      }),
      CitationNode,
      CrossRefNode,
      FigureBlockNode,
      MathBlockNode,
      MathInlineNode,
      SectionMarkerExtension,
    ],
    content: '<p></p>',
    editorProps: {
      attributes: {
        class: 'ms-tiptap-content outline-none min-h-[760px]',
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (isHydratingRef.current) return;
      const html = ed.getHTML();
      setContentHtml(html);
      setIsDirty(true);
      setSelectionTick(t => t + 1);
    },
    onSelectionUpdate: () => {
      setSelectionTick(t => t + 1);
    },
  });

  // Track the top-level block currently containing the editor cursor
  const activeBlockInfo = useMemo(() => {
    if (!editor) return null;
    try {
      const { $from } = editor.state.selection;
      if ($from.depth < 1) return null;
      const blockIndex = $from.index(0);
      const topNode = editor.state.doc.child(blockIndex);
      const topPos = $from.before(1);
      const nodeType = topNode.type.name;
      const supportsSection = nodeType === 'paragraph' || nodeType === 'heading' || nodeType === 'blockquote';
      const sectionLevel: 0 | 1 | 2 | 3 | 4 | null =
        topNode.attrs?.sectionLevel === 0 ||
        topNode.attrs?.sectionLevel === 1 ||
        topNode.attrs?.sectionLevel === 2 ||
        topNode.attrs?.sectionLevel === 3 ||
        topNode.attrs?.sectionLevel === 4
          ? topNode.attrs.sectionLevel
          : null;
      const sectionTitle: string = typeof topNode.attrs?.sectionTitle === 'string' ? topNode.attrs.sectionTitle : '';
      const headingLevel: number | null = nodeType === 'heading' ? Number(topNode.attrs?.level) || null : null;
      const text = (topNode.textContent || '').replace(/\s+/g, ' ').trim();
      return {
        blockIndex,
        topPos,
        nodeType,
        supportsSection,
        sectionLevel,
        sectionTitle,
        headingLevel,
        text,
      };
    } catch {
      return null;
    }
  }, [editor, selectionTick, contentHtml]);

  // Sync section title draft input whenever the user moves cursor to a different line
  useEffect(() => {
    setSectionTitleDraft(activeBlockInfo?.sectionTitle || '');
  }, [activeBlockInfo?.blockIndex, activeBlockInfo?.sectionTitle]);

  // ─── Load Manuscripts List ────────────────────────────────────────────────
  const loadManuscripts = useCallback(async (selectId?: number) => {
    setLoadingList(true);
    try {
      const list = await api.get<Manuscript[]>('/manuscripts');
      setManuscripts(list || []);
      if (selectId) {
        setActiveId(selectId);
      } else if (!activeId && list && list.length > 0) {
        setActiveId(list[0]!.id);
      }
    } catch (err: any) {
      console.error('[ManuscriptStudio] load list error:', err);
      addToast('error', isEn ? 'Failed to load manuscript list' : '論文一覧の読み込みに失敗しました');
    } finally {
      setLoadingList(false);
    }
  }, [activeId, addToast, isEn]);

  useEffect(() => {
    loadManuscripts();
  }, []);

  // ─── Load Active Manuscript Details, Versions & Comments ──────────────────
  const loadActiveManuscript = useCallback(async (id: number) => {
    try {
      const [ms, vers, comms] = await Promise.all([
        api.get<Manuscript>(`/manuscripts/${id}`),
        api.get<ManuscriptVersion[]>(`/manuscripts/${id}/versions`),
        api.get<ManuscriptComment[]>(`/manuscripts/${id}/comments`),
      ]);
      setActiveMs(ms);
      setTitle(ms.title || '');
      setAuthors(ms.authors || '');
      setSubtitle(ms.subtitle || '');
      setCitationStyle((ms.target_journal as CitationStyleId) || 'nature');
      setWordLimitConfig(ms.word_limit_config || {});
      setStorageType((ms.storage_type as ManuscriptStorageType) || 'local');
      setStoragePath(ms.storage_path || '');
      setGoogleDriveFileId(ms.google_drive_file_id || '');
      setLastSyncedAt(ms.last_synced_at || '');
      setVersions(vers || []);
      setComments(comms || []);

      const html = ms.content_html || '<p></p>';
      setContentHtml(html);
      if (editor) {
        isHydratingRef.current = true;
        editor.commands.setContent(html, { emitUpdate: false });
        setTimeout(() => {
          isHydratingRef.current = false;
        }, 30);
      }
      setIsDirty(false);
      setLastSavedAt(ms.updated_at || null);
    } catch (err: any) {
      console.error('[ManuscriptStudio] load detail error:', err);
      addToast('error', isEn ? 'Failed to load manuscript' : '論文の読み込みに失敗しました');
    }
  }, [editor, addToast, isEn]);

  useEffect(() => {
    if (activeId && editor) {
      loadActiveManuscript(activeId);
    }
  }, [activeId, editor]);

  // Helper: sync draft & .docx to external destination (Local Folder / Google Drive)
  const syncToStorageDestination = useCallback(async (opts: {
    msId: number;
    msTitle: string;
    msAuthors: string;
    msSubtitle: string;
    html: string;
    sType: ManuscriptStorageType;
    sPath: string;
    driveFileId: string;
    silent?: boolean;
  }) => {
    if (opts.sType === 'local') return;

    const docxBlob = await generateManuscriptDocxBlob({
      title: opts.msTitle,
      authors: opts.msAuthors,
      subtitle: opts.msSubtitle,
      html: opts.html,
      literatureMap,
      citationStyle,
      lineSpacing: 1.5,
      fontFamily: 'Times New Roman',
      fontSizePt: 11,
      showLineNumbers: false,
      showPageNumbers: true,
      includeReferences: true,
      lightweightImages: true,
    });

    if (opts.sType === 'local_folder' || opts.sType === 'google_drive_desktop') {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error(isEn ? 'Failed to convert DOCX' : 'DOCX変換に失敗しました'));
        reader.readAsDataURL(docxBlob);
      });
      const syncRes = await api.post<{ last_synced_at: string; storage_path: string }>(
        `/manuscripts/${opts.msId}/sync-local`,
        {
          target_dir: opts.sPath,
          storage_type: opts.sType,
          docx_base64: base64,
          filename_base: opts.msTitle,
        }
      );
      setLastSyncedAt(syncRes.last_synced_at);
      setStoragePath(syncRes.storage_path);
      if (!opts.silent) {
        addToast(
          'success',
          opts.sType === 'google_drive_desktop'
            ? (isEn ? 'Synced .docx to Google Drive folder' : 'Google Drive フォルダへ .docx を同期しました')
            : (isEn ? 'Saved .docx to local folder' : 'ローカルフォルダへ .docx を保存しました')
        );
      }
    } else if (opts.sType === 'google_drive_api') {
      const clientId = getSavedGoogleClientId();
      if (!clientId) {
        throw new Error(
          isEn
            ? 'Google OAuth Client ID is not configured. Please enter it in Storage Settings.'
            : 'Google OAuth Client ID が未設定です。保存先設定から入力してください。'
        );
      }
      const uploadRes = await uploadDocxToGoogleDrive({
        clientId,
        folderName: opts.sPath || 'LabFlow_Manuscripts',
        fileName: `${opts.msTitle || 'manuscript'}.docx`,
        docxBlob,
        existingFileId: opts.driveFileId || undefined,
      });
      const nowIso = new Date().toISOString();
      setGoogleDriveFileId(uploadRes.fileId);
      setLastSyncedAt(nowIso);
      await api.put(`/manuscripts/${opts.msId}`, {
        storage_type: 'google_drive_api',
        storage_path: opts.sPath || 'LabFlow_Manuscripts',
        google_drive_file_id: uploadRes.fileId,
        last_synced_at: nowIso,
      });
      if (!opts.silent) {
        addToast('success', isEn ? 'Uploaded & synced .docx to Google Drive' : 'Google Drive へ .docx をアップロード・同期しました');
      }
    }
  }, [literatureMap, citationStyle, addToast, isEn]);

  // ─── Save Handler (Ctrl+S & Manual Save) ──────────────────────────────────
  const handleSave = useCallback(async (createAutoSnapshot = false, silent = false): Promise<boolean> => {
    if (!activeId || !editor) return true;
    setSaving(true);
    try {
      const latestHtml = editor.getHTML();
      const citedIds = analysis.citedItems.map(c => c.litId);
      const updated = await api.put<Manuscript>(`/manuscripts/${activeId}`, {
        title: title.trim() || 'Untitled Manuscript',
        authors,
        subtitle,
        target_journal: citationStyle,
        content_html: latestHtml,
        word_limit_config: wordLimitConfig,
        linked_literature_ids: citedIds,
        storage_type: storageType,
        storage_path: storagePath,
        google_drive_file_id: googleDriveFileId,
        create_auto_snapshot: createAutoSnapshot,
      });
      setActiveMs(updated);
      setIsDirty(false);
      setLastSavedAt(updated.updated_at || new Date().toISOString());

      // Sync to configured external destination (Local folder or Google Drive)
      if (storageType !== 'local' && (!silent || storageType !== 'google_drive_api')) {
        try {
          await syncToStorageDestination({
            msId: activeId,
            msTitle: title.trim() || 'Untitled Manuscript',
            msAuthors: authors,
            msSubtitle: subtitle,
            html: latestHtml,
            sType: storageType,
            sPath: storagePath,
            driveFileId: googleDriveFileId,
            silent: true,
          });
          if (!silent) {
            addToast(
              'success',
              storageType === 'local_folder'
                ? (isEn ? 'Saved & synced to local folder' : '保存＆ローカルフォルダへ同期しました')
                : (isEn ? 'Saved & synced to Google Drive' : '保存＆Google Driveへ同期しました')
            );
          }
        } catch (syncErr: any) {
          console.error('[ManuscriptStudio] storage sync error:', syncErr);
          if (!silent) {
            addToast(
              'warning',
              isEn
                ? `Saved in app, but external sync failed: ${syncErr.message}`
                : `アプリ内には保存しましたが、外部同期に失敗しました: ${syncErr.message}`
            );
          }
        }
      } else if (!silent) {
        addToast(
          'success',
          createAutoSnapshot
            ? (isEn ? 'Saved & auto-backup recorded' : '保存＆自動バックアップを記録しました')
            : (isEn ? 'Manuscript saved' : '論文を保存しました')
        );
      }

      // Refresh list metadata & versions if auto snapshot created
      const list = await api.get<Manuscript[]>('/manuscripts');
      setManuscripts(list || []);
      if (createAutoSnapshot) {
        const vers = await api.get<ManuscriptVersion[]>(`/manuscripts/${activeId}/versions`);
        setVersions(vers || []);
      }
      return true;
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to save' : '保存に失敗しました'));
      return false;
    } finally {
      setSaving(false);
    }
  }, [activeId, editor, title, authors, subtitle, citationStyle, wordLimitConfig, storageType, storagePath, googleDriveFileId, analysis.citedItems, syncToStorageDestination, addToast, isEn]);

  // Warn before leaving page, switching tabs, switching manuscripts, or closing browser tab when unsaved
  const unsavedGuard = useUnsavedChangesGuard({
    isDirty: Boolean(activeId && isDirty),
    onSave: () => handleSave(false, false),
    itemName: title.trim() || activeMs?.title || (isEn ? 'Manuscript' : '論文原稿'),
    shouldBlockRoute: useCallback(
      ({ currentLocation, nextLocation }: { currentLocation: { pathname: string }; nextLocation: { pathname: string } }) =>
        currentLocation.pathname !== nextLocation.pathname,
      []
    ),
  });

  const handleApplyStorageSettings = async (config: {
    storage_type: ManuscriptStorageType;
    storage_path: string;
    syncNow?: boolean;
  }) => {
    if (!activeId || !editor) return;
    setStorageType(config.storage_type);
    setStoragePath(config.storage_path);
    const latestHtml = editor.getHTML();

    const updated = await api.put<Manuscript>(`/manuscripts/${activeId}`, {
      title: title.trim() || 'Untitled Manuscript',
      authors,
      subtitle,
      target_journal: citationStyle,
      content_html: latestHtml,
      word_limit_config: wordLimitConfig,
      storage_type: config.storage_type,
      storage_path: config.storage_path,
      google_drive_file_id: config.storage_type === 'google_drive_api' ? googleDriveFileId : '',
    });
    setActiveMs(updated);
    setIsDirty(false);

    if (config.syncNow && config.storage_type !== 'local') {
      await syncToStorageDestination({
        msId: activeId,
        msTitle: title.trim() || 'Untitled Manuscript',
        msAuthors: authors,
        msSubtitle: subtitle,
        html: latestHtml,
        sType: config.storage_type,
        sPath: config.storage_path,
        driveFileId: config.storage_type === 'google_drive_api' ? googleDriveFileId : '',
        silent: false,
      });
    } else {
      addToast(
        'success',
        config.storage_type === 'local'
          ? (isEn ? 'Storage set to "Local (LabFlow Default)"' : '保存先を「ローカル (LabFlow標準)」に設定しました')
          : config.storage_type === 'local_folder'
          ? (isEn ? 'Storage set to "Local Folder"' : '保存先を「ローカルフォルダ」に設定しました')
          : (isEn ? 'Storage set to "Google Drive"' : '保存先を「Google Drive」に設定しました')
      );
    }

    const list = await api.get<Manuscript[]>('/manuscripts');
    setManuscripts(list || []);
  };

  // Keyboard shortcut Ctrl+S
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (activeId) {
          e.preventDefault();
          handleSave(false, false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeId, handleSave]);

  // Periodic auto-save backup every 2 minutes when dirty
  useEffect(() => {
    if (!activeId || !isDirty || unsavedGuard.isOpen) return;
    const timer = setTimeout(() => {
      handleSave(true, true);
    }, 120000);
    return () => clearTimeout(timer);
  }, [activeId, isDirty, unsavedGuard.isOpen, handleSave]);

  // ─── CRUD: Create / Delete Manuscript ─────────────────────────────────────
  const handleCreateManuscript = async (payload: {
    title: string;
    authors: string;
    subtitle: string;
    target_journal: CitationStyleId;
    template_type: string;
    content_html: string;
    word_limit_config: { total?: number; sections?: Record<string, number> };
    initial_version_label: string;
    initial_commit_message: string;
  }) => {
    const created = await api.post<Manuscript>('/manuscripts', payload);
    addToast('success', isEn ? `Created "${created.title}"` : `「${created.title}」を作成しました`);
    await loadManuscripts(created.id);
    setLeftTab('outline');
  };

  const handleDeleteManuscript = async (id: number, msTitle: string) => {
    if (
      !window.confirm(
        isEn
          ? `Delete manuscript "${msTitle}" and all its version history?`
          : `論文「${msTitle}」とすべてのバージョン履歴を削除してもよろしいですか？`
      )
    )
      return;
    try {
      await api.delete(`/manuscripts/${id}`);
      addToast('success', isEn ? 'Manuscript deleted' : '論文を削除しました');
      const remaining = manuscripts.filter(m => m.id !== id);
      setManuscripts(remaining);
      if (activeId === id) {
        if (remaining.length > 0) {
          setActiveId(remaining[0]!.id);
        } else {
          setActiveId(null);
          setActiveMs(null);
        }
      }
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to delete' : '削除に失敗しました'));
    }
  };

  // ─── Overwrite/Append .docx directly into active manuscript ───────────────
  const handleOverwriteDocx = async (file: File) => {
    if (!activeId || !editor) return;
    try {
      // Save safety auto-snapshot before replacing content
      await handleSave(true, true);
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.upload<{
        title: string;
        content_html: string;
        word_count: number;
        extracted_images_count: number;
      }>('/manuscripts/import-docx', fd);

      editor.commands.setContent(res.content_html || '<p></p>');
      setContentHtml(res.content_html || '<p></p>');
      setIsDirty(true);
      addToast(
        'success',
        isEn
          ? `Imported .docx (${res.word_count.toLocaleString()} words / ${res.extracted_images_count} images). Previous content was auto-backed up.`
          : `.docx を取り込みました (${res.word_count.toLocaleString()} words / 画像 ${res.extracted_images_count} 枚)。元の内容は自動バックアップ済みです。`
      );
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to load .docx file' : '.docx の読み込みに失敗しました'));
    }
  };

  // ─── Version Snapshot & Restore ───────────────────────────────────────────
  const handleSaveNamedVersion = async (label: string, message: string) => {
    if (!activeId || !editor) return;
    const latestHtml = editor.getHTML();
    const createdVer = await api.post<ManuscriptVersion>(`/manuscripts/${activeId}/versions`, {
      version_label: label,
      commit_message: message,
      title: title.trim() || 'Untitled Manuscript',
      content_html: latestHtml,
      target_journal: citationStyle,
    });
    setVersions(prev => [createdVer, ...prev]);
    setActiveMs(prev => (prev ? { ...prev, current_version_label: label } : prev));
    setIsDirty(false);
    addToast('success', isEn ? `Saved version "${label}"` : `バージョン「${label}」を保存しました`);
    const list = await api.get<Manuscript[]>('/manuscripts');
    setManuscripts(list || []);
  };

  const handleRestoreVersion = async (versionId: number) => {
    if (!activeId) return;
    await api.post<Manuscript>(`/manuscripts/${activeId}/versions/${versionId}/restore`);
    await loadActiveManuscript(activeId);
    addToast(
      'success',
      isEn
        ? 'Restored to the selected version (previous content was auto-saved)'
        : '選択したバージョンへ復元しました（復元前の内容は自動退避されています）'
    );
  };

  const handleDeleteVersion = async (versionId: number) => {
    if (!activeId) return;
    if (!window.confirm(isEn ? 'Delete this version snapshot?' : 'このバージョンスナップショットを削除しますか？')) return;
    await api.delete(`/manuscripts/${activeId}/versions/${versionId}`);
    setVersions(prev => prev.filter(v => v.id !== versionId));
    addToast('info', isEn ? 'Version deleted' : 'バージョンを削除しました');
  };

  // ─── Comments ─────────────────────────────────────────────────────────────
  const handlePrepareCommentFromSelection = () => {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    const selectedText = from !== to ? editor.state.doc.textBetween(from, to, ' ').trim().slice(0, 180) : '';
    setNewCommentQuote(selectedText);
    // Find nearest preceding manual section or heading for context
    let nearestHeading = '';
    editor.state.doc.nodesBetween(0, from, (node) => {
      const secLvl = node.attrs?.sectionLevel;
      if (secLvl === 1 || secLvl === 2 || secLvl === 3 || secLvl === 4) {
        const customTitle = typeof node.attrs?.sectionTitle === 'string' ? node.attrs.sectionTitle.trim() : '';
        nearestHeading = customTitle || node.textContent.trim();
      } else if (autoHeadingSections && node.type.name === 'heading' && secLvl !== 0) {
        nearestHeading = node.textContent.trim();
      }
    });
    setNewCommentSection(nearestHeading);
    setRightOpen(true);
    setRightTab('comments');
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeId || !newCommentText.trim()) return;
    try {
      const created = await api.post<ManuscriptComment>(`/manuscripts/${activeId}/comments`, {
        quote_text: newCommentQuote,
        section_heading: newCommentSection,
        comment_text: newCommentText.trim(),
      });
      setComments(prev => [created, ...prev]);
      setNewCommentText('');
      setNewCommentQuote('');
      addToast('success', isEn ? 'Comment added' : 'コメントを追加しました');
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to add comment' : 'コメントの追加に失敗しました'));
    }
  };

  const handleToggleCommentStatus = async (comment: ManuscriptComment) => {
    if (!activeId) return;
    const nextStatus = comment.status === 'open' ? 'resolved' : 'open';
    const updated = await api.put<ManuscriptComment>(`/manuscripts/${activeId}/comments/${comment.id}`, {
      status: nextStatus,
    });
    setComments(prev => prev.map(c => (c.id === comment.id ? updated : c)));
  };

  const handleDeleteComment = async (commentId: number) => {
    if (!activeId) return;
    await api.delete(`/manuscripts/${activeId}/comments/${commentId}`);
    setComments(prev => prev.filter(c => c.id !== commentId));
  };

  // ─── Smart Citation Insert / Edit ─────────────────────────────────────────
  const handleInsertCitations = (litIds: number[]) => {
    if (!editor || litIds.length === 0) return;
    const litIdsStr = litIds.join(',');
    if (editingCitationPos !== null) {
      // Update existing citation node
      const tr = editor.state.tr.setNodeMarkup(editingCitationPos, undefined, { litIds: litIdsStr });
      editor.view.dispatch(tr);
      setEditingCitationPos(null);
      setEditingCitationLitIds([]);
      setIsDirty(true);
      addToast('info', isEn ? 'Citation updated' : '引用文献を更新しました');
    } else {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'citation',
          attrs: { litIds: litIdsStr },
        })
        .run();
      addToast('info', isEn ? `Inserted ${litIds.length} citation(s)` : `${litIds.length}件の文献引用を挿入しました`);
    }
  };

  const handleReplaceRawCitation = (rawMatch: string, litIds: number[]) => {
    if (!editor || litIds.length === 0) return;
    const current = editor.getHTML();
    const escaped = rawMatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const replacement = `<span data-type="citation" data-lit-ids="${litIds.join(',')}">[@lit:${litIds.join(',')}]</span>`;
    const nextHtml = current.replace(new RegExp(escaped, 'g'), replacement);
    if (nextHtml !== current) {
      editor.commands.setContent(nextHtml);
      setContentHtml(nextHtml);
      setIsDirty(true);
      addToast('success', isEn ? `Converted ${rawMatch} to a smart citation` : `${rawMatch} をスマート引用に変換しました`);
    }
  };

  // ─── Figure & Cross-Ref Insert ────────────────────────────────────────────
  const handleInsertFigure = (attrs: {
    figId: string;
    kind: FigureKind;
    src: string;
    caption: string;
    width: number;
  }) => {
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContent([
        { type: 'figureBlock', attrs },
        { type: 'paragraph' },
      ])
      .run();
    addToast('success', isEn ? 'Figure/table block inserted (auto-numbered)' : '図表ブロックを挿入しました（番号は自動連番されます）');
  };

  const handleInsertCrossRef = useCallback((figId: string) => {
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContent({
        type: 'crossRef',
        attrs: { targetFigId: figId },
      })
      .run();
    setShowCrossRefMenu(false);
  }, [editor]);

  const handleOpenNewEquation = useCallback((mode: 'block' | 'inline' = 'block') => {
    setEquationModal({
      isOpen: true,
      mode,
      latex: '',
      numbered: mode === 'block',
      nodePos: null,
    });
  }, []);

  const handleEditEquationNode = useCallback(
    (params: { mode: 'block' | 'inline'; latex: string; numbered: boolean; eqId?: string; nodePos: number }) => {
      setEquationModal({
        isOpen: true,
        mode: params.mode,
        latex: params.latex,
        numbered: params.numbered,
        eqId: params.eqId,
        nodePos: params.nodePos,
      });
    },
    []
  );

  const handleSubmitEquation = useCallback(
    (payload: { mode: 'block' | 'inline'; latex: string; numbered: boolean }) => {
      if (!editor) return;
      if (equationModal.nodePos !== null) {
        const node = editor.state.doc.nodeAt(equationModal.nodePos);
        if (node) {
          const tr = editor.state.tr.setNodeMarkup(equationModal.nodePos, undefined, {
            ...node.attrs,
            latex: payload.latex,
            ...(payload.mode === 'block' ? { numbered: payload.numbered } : {}),
          });
          editor.view.dispatch(tr);
          setIsDirty(true);
          addToast('success', isEn ? 'Equation updated' : '数式を更新しました');
          return;
        }
      }
      if (payload.mode === 'block') {
        const eqId = `eq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        editor
          .chain()
          .focus()
          .insertContent([
            {
              type: 'mathBlock',
              attrs: { eqId, latex: payload.latex, numbered: payload.numbered },
            },
            { type: 'paragraph' },
          ])
          .run();
        addToast(
          'success',
          isEn
            ? 'Equation block inserted (exports as native editable Word equation)'
            : '数式ブロックを挿入しました（Word出力時は編集可能なネイティブ数式になります）'
        );
      } else {
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'mathInline',
            attrs: { latex: payload.latex },
          })
          .run();
        addToast(
          'success',
          isEn ? 'Inline equation inserted' : 'インライン数式を挿入しました'
        );
      }
    },
    [editor, equationModal.nodePos, addToast, isEn]
  );

  // ─── Section Start Point Controls ─────────────────────────────────────────
  const applySectionAtPos = useCallback(
    (blockPos: number, level: 0 | 1 | 2 | 3 | 4 | null, customTitle?: string | null) => {
      if (!editor) return false;
      const node = editor.state.doc.nodeAt(blockPos);
      if (!node) return false;
      if (node.type.name !== 'paragraph' && node.type.name !== 'heading' && node.type.name !== 'blockquote') {
        addToast(
          'info',
          isEn
            ? 'Please select a paragraph, heading, or quote line before setting a section start point'
            : '段落・見出し・引用行を選択してからセクション開始点を指定してください'
        );
        return false;
      }
      const nextTitle =
        level && level >= 1 && typeof customTitle === 'string' && customTitle.trim()
          ? customTitle.trim()
          : null;
      const tr = editor.state.tr.setNodeMarkup(blockPos, undefined, {
        ...node.attrs,
        sectionLevel: level,
        sectionTitle: nextTitle,
      });
      editor.view.dispatch(tr);
      setSelectionTick(t => t + 1);
      return true;
    },
    [editor, addToast, isEn]
  );

  const handleApplySectionToCurrentLine = useCallback(
    (level: 0 | 1 | 2 | 3 | 4 | null, explicitTitle?: string) => {
      if (!editor || !activeBlockInfo) {
        addToast('info', isEn ? 'Please click a line in the manuscript body first' : '本文内の行をクリックして選択してください');
        return;
      }
      if (!activeBlockInfo.supportsSection) {
        addToast(
          'info',
          isEn
            ? 'Please select a paragraph, heading, or quote line before setting a section start point'
            : '段落・見出し・引用行を選択してからセクション開始点を指定してください'
        );
        return;
      }
      const titleToUse = explicitTitle !== undefined ? explicitTitle : sectionTitleDraft;
      const ok = applySectionAtPos(activeBlockInfo.topPos, level, titleToUse);
      if (!ok) return;
      if (level === null) {
        setSectionTitleDraft('');
        addToast('info', isEn ? 'Cleared section marker on selected line' : '選択行のセクション指定を解除しました');
      } else if (level === 0) {
        setSectionTitleDraft('');
        addToast('info', isEn ? 'Excluded this heading from section breaks' : 'この見出しをセクション区切りから除外しました');
      } else {
        const displayName = titleToUse.trim() || activeBlockInfo.text.slice(0, 36) || `Section L${level}`;
        addToast(
          'success',
          isEn
            ? `Set section start point (L${level}: ${displayName})`
            : `セクション開始点 (L${level}: ${displayName}) を設定しました`
        );
      }
    },
    [editor, activeBlockInfo, sectionTitleDraft, applySectionAtPos, addToast, isEn]
  );

  const handleApplySectionAtBlockIndex = useCallback(
    (blockIndex: number, level: 0 | 1 | 2 | 3 | 4 | null, customTitle?: string | null) => {
      if (!editor) return;
      let targetPos = -1;
      let currentTitle: string | null = null;
      editor.state.doc.forEach((node, offset, idx) => {
        if (idx === blockIndex) {
          targetPos = offset;
          currentTitle = typeof node.attrs?.sectionTitle === 'string' ? node.attrs.sectionTitle : null;
        }
      });
      if (targetPos < 0) return;
      const titleToUse = customTitle !== undefined ? customTitle : currentTitle;
      applySectionAtPos(targetPos, level, titleToUse);
    },
    [editor, applySectionAtPos]
  );

  // Jump to any section/heading block in paper by top-level blockIndex
  const handleJumpToBlock = (blockIndex: number) => {
    const container = paperScrollRef.current;
    if (!container) return;
    const editorRoot = container.querySelector('.ms-tiptap-content');
    const target = editorRoot?.children[blockIndex] as HTMLElement | undefined;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.remove('ms-section-flash');
      void target.offsetWidth;
      target.classList.add('ms-section-flash');
      setTimeout(() => target.classList.remove('ms-section-flash'), 1200);
    }
    if (editor) {
      let targetPos = -1;
      editor.state.doc.forEach((_node, offset, idx) => {
        if (idx === blockIndex) targetPos = offset + 1;
      });
      if (targetPos >= 0) {
        editor.chain().focus().setTextSelection(Math.min(targetPos, editor.state.doc.content.size)).run();
      }
    }
  };

  // Open a literature's PDF directly in right Split View
  const handleOpenLitPdfInSplit = useCallback((lit: LiteratureItem) => {
    setSelectedPdfLitId(lit.id);
    setSplitSource('pdf');
    setRightOpen(true);
    setRightTab('split');
  }, []);

  // Context value passed down to Tiptap React NodeViews
  const editorContextValue = useMemo(
    () => ({
      idToSeqMap: analysis.idToSeqMap,
      literatureMap,
      citationStyle,
      figureMap: analysis.figureMap,
      equationMap: analysis.equationMap,
      onClickCitation: (litIds: number[], pos: number) => {
        setEditingCitationPos(pos);
        setEditingCitationLitIds(litIds);
        setCitationPickerOpen(true);
      },
      onOpenLitPdf: handleOpenLitPdfInSplit,
      onInsertCrossRefForFigure: handleInsertCrossRef,
      onInsertCrossRefForEquation: handleInsertCrossRef,
      onEditEquation: handleEditEquationNode,
    }),
    [
      analysis.idToSeqMap,
      analysis.figureMap,
      analysis.equationMap,
      literatureMap,
      citationStyle,
      handleOpenLitPdfInSplit,
      handleInsertCrossRef,
      handleEditEquationNode,
    ]
  );

  // Filtered lists
  const filteredManuscripts = useMemo(() => {
    if (!searchListQuery.trim()) return manuscripts;
    const q = searchListQuery.toLowerCase();
    return manuscripts.filter(
      m =>
        (m.title || '').toLowerCase().includes(q) ||
        (m.authors || '').toLowerCase().includes(q) ||
        (m.content_text || '').toLowerCase().includes(q)
    );
  }, [manuscripts, searchListQuery]);

  const visibleVersions = useMemo(
    () => (showAutoVersions ? versions : versions.filter(v => !v.is_auto)),
    [versions, showAutoVersions]
  );

  const visibleComments = useMemo(() => {
    if (commentFilter === 'all') return comments;
    return comments.filter(c => c.status === commentFilter);
  }, [comments, commentFilter]);

  const openCommentsCount = useMemo(
    () => comments.filter(c => c.status === 'open').length,
    [comments]
  );

  const suggestedNextVersion = useMemo(() => {
    const manualCount = versions.filter(v => !v.is_auto).length;
    return `v1.${manualCount}`;
  }, [versions]);

  const activePdfLit = useMemo(
    () => pdfLiteratures.find(l => l.id === selectedPdfLitId) || pdfLiteratures[0] || null,
    [pdfLiteratures, selectedPdfLitId]
  );

  const activeSplitNotebook = useMemo(
    () => notebooks.find(n => n.id === selectedNotebookId) || notebooks[0] || null,
    [notebooks, selectedNotebookId]
  );

  const handleSaveSectionLimit = (heading: string) => {
    const parsed = parseInt(editingLimitVal, 10);
    setWordLimitConfig(prev => {
      const nextSections = { ...(prev.sections || {}) };
      if (!Number.isNaN(parsed) && parsed > 0) {
        nextSections[heading] = parsed;
      } else {
        delete nextSections[heading];
      }
      return { ...prev, sections: nextSections };
    });
    setEditingLimitKey(null);
    setIsDirty(true);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-130px)] min-h-[720px] bg-[#0f141e] border border-white/10 rounded-2xl overflow-hidden shadow-2xl text-gray-100">
      {/* Scoped Word-like Paper CSS */}
      <style>{`
        .ms-tiptap-content {
          color: #111827;
          font-family: "Times New Roman", "Yu Mincho", "Hiragino Mincho ProN", Georgia, serif;
          font-size: 11.5pt;
          line-height: ${paperLineHeight};
        }
        .ms-tiptap-content h1 { font-size: 1.55em; font-weight: 700; margin: 1.1em 0 0.45em; color: #0f172a; line-height: 1.25; }
        .ms-tiptap-content h2 { font-size: 1.3em; font-weight: 700; margin: 1.0em 0 0.4em; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 3px; line-height: 1.3; }
        .ms-tiptap-content h3 { font-size: 1.12em; font-weight: 700; margin: 0.85em 0 0.3em; color: #1e293b; line-height: 1.35; }
        .ms-tiptap-content h4 { font-size: 1.02em; font-weight: 700; margin: 0.7em 0 0.25em; color: #334155; }
        .ms-tiptap-content p { margin: 0 0 0.65em; }
        .ms-tiptap-content ul { list-style-type: disc; padding-left: 1.5em; margin: 0.4em 0 0.7em; }
        .ms-tiptap-content ol { list-style-type: decimal; padding-left: 1.5em; margin: 0.4em 0 0.7em; }
        .ms-tiptap-content li { margin-bottom: 0.25em; }
        .ms-tiptap-content blockquote {
          border-left: 3px solid #6366f1;
          padding: 4px 14px;
          margin: 0.8em 0;
          color: #475569;
          background: #f8fafc;
          font-style: italic;
        }
        .ms-tiptap-content table {
          border-collapse: collapse;
          width: 100%;
          margin: 12px 0;
          table-layout: fixed;
          font-size: 0.92em;
          line-height: 1.35;
        }
        .ms-tiptap-content th, .ms-tiptap-content td {
          border: 1px solid #cbd5e1;
          padding: 6px 8px;
          vertical-align: top;
          position: relative;
        }
        .ms-tiptap-content th {
          background: #f1f5f9;
          font-weight: 700;
          text-align: left;
        }
        .ms-tiptap-content .selectedCell::after {
          content: "";
          position: absolute;
          inset: 0;
          background: rgba(99, 102, 241, 0.14);
          pointer-events: none;
        }
        .ms-tiptap-content img {
          max-width: 100%;
          height: auto;
          border-radius: 4px;
        }
        .ms-tiptap-content hr {
          border: none;
          border-top: 1px solid #cbd5e1;
          margin: 16px 0;
        }
        .ms-tiptap-content p.is-editor-empty:first-child::before {
          content: attr(data-placeholder);
          float: left;
          color: #94a3b8;
          pointer-events: none;
          height: 0;
        }
        .ms-ref-preview-item a {
          color: #4f46e5;
          text-decoration: none;
        }
        .ms-ref-preview-item a:hover {
          text-decoration: underline;
        }
        /* Editor-only visual guides for manual section start points */
        .ms-tiptap-content [data-section-level="1"],
        .ms-tiptap-content [data-section-level="2"],
        .ms-tiptap-content [data-section-level="3"],
        .ms-tiptap-content [data-section-level="4"] {
          position: relative;
          margin-top: 1.5em;
          padding-top: 14px;
          border-top: 1px dashed rgba(15, 118, 110, 0.45);
        }
        .ms-tiptap-content [data-section-level="1"] {
          border-top: 1.5px dashed rgba(15, 118, 110, 0.72);
        }
        .ms-tiptap-content [data-section-level="2"] {
          border-top-color: rgba(37, 99, 235, 0.55);
        }
        .ms-tiptap-content [data-section-level="3"] {
          border-top-color: rgba(5, 150, 105, 0.5);
        }
        .ms-tiptap-content [data-section-level="4"] {
          border-top-color: rgba(100, 116, 139, 0.5);
        }
        .ms-tiptap-content [data-section-level="1"]::before,
        .ms-tiptap-content [data-section-level="2"]::before,
        .ms-tiptap-content [data-section-level="3"]::before,
        .ms-tiptap-content [data-section-level="4"]::before,
        .ms-tiptap-content [data-section-level="none"]::before {
          content: attr(data-section-badge);
          position: absolute;
          top: -9px;
          left: 0;
          font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
          font-size: 9.5px;
          font-weight: 700;
          line-height: 1;
          letter-spacing: 0.02em;
          padding: 3px 7px;
          border-radius: 9999px;
          white-space: nowrap;
          max-width: 75%;
          overflow: hidden;
          text-overflow: ellipsis;
          pointer-events: none;
          user-select: none;
        }
        .ms-tiptap-content [data-section-level="1"]::before {
          background: #0f766e;
          color: #ffffff;
        }
        .ms-tiptap-content [data-section-level="2"]::before {
          background: #2563eb;
          color: #ffffff;
        }
        .ms-tiptap-content [data-section-level="3"]::before {
          background: #059669;
          color: #ffffff;
        }
        .ms-tiptap-content [data-section-level="4"]::before {
          background: #475569;
          color: #ffffff;
        }
        .ms-tiptap-content [data-section-level="none"] {
          position: relative;
          padding-top: 12px;
        }
        .ms-tiptap-content [data-section-level="none"]::before {
          background: #e2e8f0;
          color: #64748b;
          border: 1px solid #cbd5e1;
        }
        @keyframes msSectionFlash {
          0% { background-color: rgba(20, 184, 166, 0.24); }
          100% { background-color: transparent; }
        }
        .ms-tiptap-content .ms-section-flash {
          animation: msSectionFlash 1.1s ease-out;
          border-radius: 4px;
        }
      `}</style>

      {/* ─── TOP APPLICATION BAR ─────────────────────────────────────────── */}
      <div className="px-3.5 py-2.5 bg-[#161c28] border-b border-white/10 flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setLeftOpen(v => !v)}
            className={`p-1.5 rounded-lg border text-xs transition-colors ${
              leftOpen ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300' : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
            }`}
            title={isEn ? 'Toggle left sidebar (Manuscripts & Outline)' : '左サイドバー (論文一覧・アウトライン) 切替'}
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <span className="p-1.5 rounded-lg bg-gradient-to-br from-indigo-500/30 to-emerald-500/20 border border-indigo-400/30 text-indigo-300">
              <FileText className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm text-white truncate max-w-[260px]">
                  {activeMs ? title || 'Untitled' : 'Manuscript Studio'}
                </span>
                {activeMs && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
                    {activeMs.current_version_label || 'v0.1'}
                  </span>
                )}
                {isDirty && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 whitespace-nowrap">
                    {isEn ? 'Unsaved' : '未保存'}
                  </span>
                )}
              </div>
              {lastSavedAt && activeMs && (
                <div className="text-[10px] text-gray-500">
                  {isEn ? 'Last saved:' : '最終保存:'} {lastSavedAt.replace('T', ' ').substring(0, 16)} ・ {analysis.totalWords.toLocaleString()} words / {analysis.citedItems.length} refs
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Top Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Citation style quick switcher */}
          {activeMs && (
            <div className="flex items-center gap-1 bg-black/30 border border-white/10 rounded-lg px-2 py-1 text-xs">
              <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
              <select
                value={citationStyle}
                onChange={(e) => {
                  setCitationStyle(e.target.value as CitationStyleId);
                  setIsDirty(true);
                }}
                className="bg-transparent text-indigo-200 font-semibold outline-none cursor-pointer text-xs"
                title={isEn ? 'Switch journal citation style' : 'ジャーナル引用スタイルを一括変更'}
              >
                {CITATION_STYLES.map(s => (
                  <option key={s.id} value={s.id} className="bg-[#161b22] text-white">
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => setNewModalOpen(true)}
            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1 shadow"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isEn ? 'New / Import .docx' : '新規 / .docx読込'}</span>
          </button>

          {activeMs && (
            <>
              {/* Storage Destination Selector Pill (Local vs Google Drive) */}
              <button
                type="button"
                onClick={() => setStorageModalOpen(true)}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  storageType === 'google_drive_desktop' || storageType === 'google_drive_api'
                    ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/40 text-emerald-200'
                    : 'bg-white/5 hover:bg-white/10 border-white/15 text-gray-200'
                }`}
                title={
                  storagePath
                    ? (isEn ? `Storage: ${storagePath} (Click to change)` : `保存先: ${storagePath} (クリックで変更)`)
                    : (isEn ? 'Choose draft storage destination (Local / Google Drive)' : 'ドラフトの保存先をローカル / Google Driveから選択')
                }
              >
                {storageType === 'google_drive_desktop' || storageType === 'google_drive_api' ? (
                  <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <HardDrive className="w-3.5 h-3.5 text-indigo-400" />
                )}
                <span>
                  {storageType === 'google_drive_desktop' || storageType === 'google_drive_api'
                    ? 'Google Drive'
                    : storageType === 'local_folder'
                    ? (isEn ? 'Local Sync' : 'ローカル同期')
                    : (isEn ? 'Local' : 'ローカル')}
                </span>
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(false, false)}
                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium flex items-center gap-1 text-gray-200"
                title={isEn ? 'Save (Ctrl+S)' : '保存 (Ctrl+S)'}
              >
                <Save className="w-3.5 h-3.5 text-indigo-400" />
                <span>{saving ? (isEn ? 'Saving' : '保存中') : (isEn ? 'Save' : '保存')}</span>
              </button>

              <button
                type="button"
                onClick={() => setSaveVersionModalOpen(true)}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-1"
                title={isEn ? 'Save named version snapshot' : '名前付きバージョン（スナップショット）を保存'}
              >
                <GitCommit className="w-3.5 h-3.5" />
                <span>{isEn ? 'Save Version' : '版を保存'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDiffBaseVersionId(versions[0]?.id ?? null);
                  setDiffModalOpen(true);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-medium flex items-center gap-1"
                title={isEn ? 'Compare diff with past versions & export Marked-up revision' : '過去バージョンとの差分比較・Marked-up出力'}
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span>{isEn ? 'Diff / Compare' : '差分/比較'}</span>
              </button>

              <button
                type="button"
                onClick={() => setExportModalOpen(true)}
                className="px-2.5 py-1.5 rounded-lg bg-blue-600/25 hover:bg-blue-600/35 border border-blue-400/40 text-blue-200 text-xs font-semibold flex items-center gap-1"
                title={isEn ? 'Export .docx / Lightweight Vector PDF' : '.docx 書き出し / 超軽量ベクターPDF出力'}
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>{isEn ? '.docx / Lite PDF' : '.docx / 軽量PDF'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setRightOpen(v => !v)}
            className={`p-1.5 rounded-lg border text-xs transition-colors ${
              rightOpen ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300' : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
            }`}
            title={isEn ? 'Toggle right sidebar (History, Notes, Citations, Split PDF, AI)' : '右サイドバー (履歴・コメント・引用・2画面PDF) 切替'}
          >
            <PanelRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* ─── MAIN 3-PANE WORKSPACE ───────────────────────────────────────── */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* ─── LEFT PANE: Files & Outline/Word Count ─── */}
        {leftOpen && (
          <div className="w-[265px] flex-shrink-0 bg-[#121722] border-r border-white/10 flex flex-col min-h-0">
            <div className="grid grid-cols-2 p-1.5 gap-1 border-b border-white/10 bg-black/20">
              <button
                type="button"
                onClick={() => setLeftTab('files')}
                className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 ${
                  leftTab === 'files' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{isEn ? `Papers (${manuscripts.length})` : `論文 (${manuscripts.length})`}</span>
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('outline')}
                className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 ${
                  leftTab === 'outline' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                <ListTree className="w-3.5 h-3.5" />
                <span>{isEn ? 'Outline / Words' : '目次・語数'}</span>
              </button>
            </div>

            {leftTab === 'files' ? (
              <div className="flex-1 flex flex-col min-h-0 p-2.5 gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={searchListQuery}
                    onChange={(e) => setSearchListQuery(e.target.value)}
                    placeholder={isEn ? 'Search manuscripts...' : '論文を検索...'}
                    className="w-full bg-black/30 border border-white/10 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1.5">
                  {loadingList ? (
                    <div className="text-center py-8 text-xs text-gray-500">{isEn ? 'Loading...' : '読み込み中...'}</div>
                  ) : filteredManuscripts.length === 0 ? (
                    <div className="text-center py-8 px-2 text-xs text-gray-500 space-y-2">
                      <p>{isEn ? 'No manuscripts yet' : 'まだ論文がありません'}</p>
                      <button
                        type="button"
                        onClick={() => setNewModalOpen(true)}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-600/30"
                      >
                        {isEn ? '+ New / Import .docx' : '+ 新規作成 / .docx読込'}
                      </button>
                    </div>
                  ) : (
                    filteredManuscripts.map(ms => (
                      <div
                        key={ms.id}
                        onClick={() => {
                          if (ms.id === activeId) return;
                          unsavedGuard.confirmAction(() => setActiveId(ms.id));
                        }}
                        className={`p-2.5 rounded-xl border cursor-pointer transition-all group ${
                          activeId === ms.id
                            ? 'bg-indigo-500/15 border-indigo-500/50 shadow-sm'
                            : 'bg-white/[0.03] border-white/5 hover:bg-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <h4 className="text-xs font-semibold text-gray-100 line-clamp-2 leading-snug">
                            {ms.title}
                          </h4>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteManuscript(ms.id, ms.title);
                            }}
                            className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-500/20 text-gray-400 hover:text-red-400 transition-opacity"
                            title={isEn ? 'Delete' : '削除'}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[10px] text-gray-400">
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono">
                            {ms.current_version_label || 'v0.1'}
                          </span>
                          <span>{(ms.word_count || 0).toLocaleString()} w</span>
                          {(ms.version_count || 0) > 0 && (
                            <span>• {isEn ? `${ms.version_count}v` : `${ms.version_count}版`}</span>
                          )}
                          {(ms.open_comment_count || 0) > 0 && (
                            <span className="text-amber-300">• 💬{ms.open_comment_count}</span>
                          )}
                        </div>
                        <div className="text-[10px] text-gray-500 mt-1">
                          {isEn ? 'Updated:' : '更新:'} {ms.updated_at?.substring(0, 10)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              /* Outline & Section Word Count Tab */
              <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-4">
                {/* Total Word Count Card */}
                <div className="p-3 rounded-xl bg-teal-500/10 border border-teal-500/25 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-teal-200 font-semibold">
                    <span>{isEn ? 'Total Word Count' : '合計ワード数'}</span>
                    <Hash className="w-3.5 h-3.5" />
                  </div>
                  <div className="text-xl font-bold text-white font-mono">
                    {analysis.totalWords.toLocaleString()} <span className="text-xs font-normal text-gray-400">words</span>
                  </div>
                  <div className="text-[11px] text-gray-400">
                    {isEn
                      ? `Chars: ${analysis.totalChars.toLocaleString()} / Refs: ${analysis.citedItems.length} / Figs: ${analysis.figures.length}`
                      : `文字数: ${analysis.totalChars.toLocaleString()} / 引用: ${analysis.citedItems.length} / 図表: ${analysis.figures.length}`}
                  </div>
                  {wordLimitConfig.total && (
                    <div className="pt-1">
                      <div className="flex justify-between text-[10px] mb-0.5">
                        <span className="text-gray-400">
                          {isEn ? `Target limit: ${wordLimitConfig.total.toLocaleString()}w` : `目標上限: ${wordLimitConfig.total.toLocaleString()}w`}
                        </span>
                        <span className={analysis.totalWords > wordLimitConfig.total ? 'text-red-400 font-bold' : 'text-emerald-400'}>
                          {Math.round((analysis.totalWords / wordLimitConfig.total) * 100)}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-black/40 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            analysis.totalWords > wordLimitConfig.total ? 'bg-red-500' : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.min(100, (analysis.totalWords / wordLimitConfig.total) * 100)}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Quick Section Start Point Control for Selected Line */}
                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-teal-300 flex items-center gap-1">
                      <Bookmark className="w-3 h-3" />
                      <span>{isEn ? 'Mark Selected Line as Section' : '選択行をセクション開始点に'}</span>
                    </span>
                    {activeBlockInfo?.sectionLevel && activeBlockInfo.sectionLevel >= 1 && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-200 border border-teal-400/40">
                        §L{activeBlockInfo.sectionLevel}
                      </span>
                    )}
                  </div>

                  <div className="text-[10px] text-gray-400 bg-black/30 rounded px-2 py-1 truncate" title={activeBlockInfo?.text || ''}>
                    {activeBlockInfo
                      ? activeBlockInfo.text
                        ? (isEn ? `Selected: "${activeBlockInfo.text}"` : `選択行: 「${activeBlockInfo.text}」`)
                        : (isEn
                            ? `Selected: (empty ${activeBlockInfo.nodeType === 'heading' ? 'heading' : 'paragraph'})`
                            : `選択行: (空の${activeBlockInfo.nodeType === 'heading' ? '見出し' : '段落'})`)
                      : (isEn ? 'Click a line in the body to select' : '本文の行をクリックして選択')}
                  </div>

                  <input
                    type="text"
                    value={sectionTitleDraft}
                    onChange={(e) => setSectionTitleDraft(e.target.value)}
                    placeholder={isEn ? 'Section name (blank = use line text)' : 'セクション名 (空欄=行テキストを使用)'}
                    disabled={!activeBlockInfo?.supportsSection}
                    className="w-full bg-black/35 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white placeholder:text-gray-500 outline-none focus:border-teal-400 disabled:opacity-40"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && activeBlockInfo?.supportsSection) {
                        e.preventDefault();
                        const lvl =
                          activeBlockInfo.sectionLevel && activeBlockInfo.sectionLevel >= 1
                            ? activeBlockInfo.sectionLevel
                            : 1;
                        handleApplySectionToCurrentLine(lvl);
                      }
                    }}
                  />

                  <div className="grid grid-cols-5 gap-1">
                    {([1, 2, 3, 4] as const).map(lvl => {
                      const isCur = activeBlockInfo?.sectionLevel === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          disabled={!activeBlockInfo?.supportsSection}
                          onClick={() => handleApplySectionToCurrentLine(lvl)}
                          className={`py-1 rounded text-[10px] font-bold transition-colors disabled:opacity-35 ${
                            isCur
                              ? 'bg-teal-600 text-white border border-teal-300'
                              : 'bg-white/5 hover:bg-teal-500/25 text-gray-200 border border-white/10'
                          }`}
                          title={isEn ? `Set selected line as Level ${lvl} section start` : `選択行をレベル ${lvl} のセクション開始点に設定`}
                        >
                          L{lvl}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      disabled={!activeBlockInfo?.supportsSection || activeBlockInfo?.sectionLevel === null}
                      onClick={() => handleApplySectionToCurrentLine(null)}
                      className="py-1 rounded text-[10px] font-medium bg-white/5 hover:bg-red-500/25 text-gray-300 hover:text-red-300 border border-white/10 disabled:opacity-30"
                      title={isEn ? 'Clear section start marker on selected line' : '選択行のセクション開始点指定を解除'}
                    >
                      {isEn ? 'Clear' : '解除'}
                    </button>
                  </div>

                  {activeBlockInfo?.headingLevel && (
                    <button
                      type="button"
                      onClick={() =>
                        handleApplySectionToCurrentLine(activeBlockInfo.sectionLevel === 0 ? null : 0)
                      }
                      className={`w-full py-1 rounded text-[10px] border transition-colors ${
                        activeBlockInfo.sectionLevel === 0
                          ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                          : 'bg-white/[0.03] hover:bg-white/10 border-white/10 text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      {activeBlockInfo.sectionLevel === 0
                        ? (isEn ? `Include H${activeBlockInfo.headingLevel} in sections again` : `H${activeBlockInfo.headingLevel} のセクション除外を解除`)
                        : (isEn ? `Exclude this heading (H${activeBlockInfo.headingLevel}) from sections` : `この見出し (H${activeBlockInfo.headingLevel}) をセクションから除外`)}
                    </button>
                  )}

                  <label className="flex items-center justify-between gap-2 pt-1 border-t border-white/10 text-[10px] text-gray-400 cursor-pointer select-none">
                    <span>{isEn ? 'Auto-detect headings (H1–H4)' : '見出し (H1〜H4) を自動認識'}</span>
                    <input
                      type="checkbox"
                      checked={autoHeadingSections}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setWordLimitConfig(prev => ({ ...prev, autoHeadingSections: checked }));
                        setIsDirty(true);
                      }}
                      className="accent-teal-500 rounded"
                    />
                  </label>
                </div>

                {/* Outline Navigation */}
                <div>
                  <div className="text-[11px] font-semibold text-gray-400 mb-1.5 flex items-center justify-between">
                    <span>{isEn ? 'Section Outline (Click to jump)' : 'セクション目次 (クリック移動)'}</span>
                    <span className="text-[10px] text-gray-500 font-mono">
                      {isEn ? `${analysis.headings.length}` : `${analysis.headings.length}件`}
                    </span>
                  </div>
                  {analysis.headings.length === 0 ? (
                    <p className="text-[11px] text-gray-500 italic leading-relaxed">
                      {isEn
                        ? 'Select any line in the manuscript and use the L1–L4 buttons above (or "§ Section" in the toolbar) to mark a section start point.'
                        : '本文の任意の行を選択し、上の L1〜L4 ボタン（またはツールバーの「§ セクション」）から開始点を指定できます。'}
                    </p>
                  ) : (
                    <div className="space-y-0.5">
                      {analysis.headings.map(h => (
                        <div
                          key={h.id}
                          className="group flex items-center gap-1 rounded hover:bg-white/10 transition-colors pr-1"
                        >
                          <button
                            type="button"
                            onClick={() => handleJumpToBlock(h.blockIndex)}
                            className="flex-1 min-w-0 text-left py-1 px-2 text-xs text-gray-300 group-hover:text-white truncate"
                            style={{ paddingLeft: `${(h.level - 1) * 10 + 6}px` }}
                            title={`${h.text} (${
                              h.source === 'section'
                                ? (isEn ? `Manual §L${h.level}` : `手動指定 §L${h.level}`)
                                : (isEn ? `Heading H${h.level}` : `見出し H${h.level}`)
                            })`}
                          >
                            <span
                              className={`mr-1.5 text-[10px] font-mono ${
                                h.source === 'section' ? 'text-teal-300 font-bold' : 'text-indigo-400/70'
                              }`}
                            >
                              {h.source === 'section' ? `§${h.level}` : `H${h.level}`}
                            </span>
                            {h.text}
                          </button>
                          <div className="hidden group-hover:flex items-center gap-0.5 flex-shrink-0">
                            {([1, 2, 3, 4] as const).map(lvl => (
                              <button
                                key={lvl}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleApplySectionAtBlockIndex(h.blockIndex, lvl);
                                }}
                                className={`w-4 h-4 rounded text-[9px] font-mono ${
                                  h.level === lvl
                                    ? 'bg-teal-600 text-white'
                                    : 'bg-white/10 text-gray-300 hover:bg-teal-500/40'
                                }`}
                                title={isEn ? `Change to Level ${lvl}` : `レベル ${lvl} に変更`}
                              >
                                {lvl}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleApplySectionAtBlockIndex(
                                  h.blockIndex,
                                  h.source === 'section' ? null : 0,
                                  null
                                );
                              }}
                              className="w-4 h-4 rounded text-[10px] bg-white/10 text-gray-300 hover:bg-red-500/40 hover:text-red-200 flex items-center justify-center"
                              title={
                                h.source === 'section'
                                  ? (isEn ? 'Clear section marker' : 'セクション指定を解除')
                                  : (isEn ? 'Exclude this heading from sections' : 'この見出しをセクションから除外')
                              }
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Section-by-Section Word Count */}
                <div>
                  <div className="text-[11px] font-semibold text-gray-400 mb-1.5">
                    {isEn ? 'Words by Section (Click limit to edit)' : 'セクション別語数 (上限クリック編集)'}
                  </div>
                  <div className="space-y-2">
                    {analysis.sectionWordCounts.map((sec, idx) => {
                      const isOver = sec.limit ? sec.words > sec.limit : false;
                      const pct = sec.limit ? Math.min(100, (sec.words / sec.limit) * 100) : 0;
                      return (
                        <div
                          key={idx}
                          className="p-2 rounded-lg bg-white/[0.03] border border-white/5 text-xs"
                          style={{ marginLeft: sec.level > 1 ? `${(sec.level - 1) * 8}px` : undefined }}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => handleJumpToBlock(sec.blockIndex)}
                              className="font-medium text-gray-200 hover:text-teal-300 truncate text-left flex items-center gap-1 min-w-0"
                              title={isEn ? `Jump to ${sec.heading}` : `${sec.heading} へ移動`}
                            >
                              {sec.level > 0 && (
                                <span
                                  className={`text-[9px] font-mono px-1 rounded flex-shrink-0 ${
                                    sec.source === 'section'
                                      ? 'bg-teal-500/20 text-teal-300'
                                      : 'bg-indigo-500/20 text-indigo-300'
                                  }`}
                                >
                                  {sec.source === 'section' ? `§${sec.level}` : `H${sec.level}`}
                                </span>
                              )}
                              <span className="truncate">{sec.heading}</span>
                            </button>
                            <span className={`font-mono text-[11px] whitespace-nowrap ${isOver ? 'text-red-400 font-bold' : 'text-indigo-300'}`}>
                              {sec.words.toLocaleString()}w
                            </span>
                          </div>
                          {editingLimitKey === sec.heading ? (
                            <div className="flex items-center gap-1 mt-1">
                              <input
                                type="number"
                                value={editingLimitVal}
                                onChange={(e) => setEditingLimitVal(e.target.value)}
                                placeholder={isEn ? 'Word limit' : '上限語数'}
                                className="w-20 bg-black/40 border border-indigo-500 rounded px-1.5 py-0.5 text-[10px] text-white outline-none"
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveSectionLimit(sec.heading);
                                  if (e.key === 'Escape') setEditingLimitKey(null);
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveSectionLimit(sec.heading)}
                                className="px-1.5 py-0.5 rounded bg-indigo-600 text-[10px] text-white"
                              >
                                OK
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between mt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingLimitKey(sec.heading);
                                  setEditingLimitVal(sec.limit ? String(sec.limit) : '');
                                }}
                                className="text-[10px] text-gray-500 hover:text-indigo-300 flex items-center gap-0.5"
                              >
                                <Edit3 className="w-2.5 h-2.5" />
                                <span>
                                  {sec.limit
                                    ? (isEn ? `Limit ${sec.limit}w` : `上限 ${sec.limit}w`)
                                    : (isEn ? 'Set limit' : '上限を設定')}
                                </span>
                              </button>
                              {isOver && <span className="text-[10px] text-red-400">{isEn ? 'Over!' : '超過!'}</span>}
                            </div>
                          )}
                          {sec.limit && (
                            <div className="h-1 rounded-full bg-black/40 overflow-hidden mt-1">
                              <div
                                className={`h-full ${isOver ? 'bg-red-500' : 'bg-indigo-500'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ─── CENTER PANE: Word-like Ribbon + A4 Paper Canvas ─── */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#1c2331]">
          {!activeMs ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                <FileText className="w-8 h-8" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h3 className="text-lg font-bold text-white">LabFlow Manuscript Studio</h3>
                <p className="text-xs text-gray-400 leading-relaxed">
                  {isEn
                    ? 'Draft papers in a Word-like editor with version control, Marked-up diff export, smart auto-numbered citations synced with Literature Management, .docx import/export, and lightweight vector PDF output.'
                    : 'Wordライクな編集画面で論文を執筆し、バージョン管理・差分比較（Marked-up版出力）・文献管理と連動した自動引用採番・.docx入出力・超軽量ベクターPDF出力をすべて一元管理できます。'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewModalOpen(true)}
                className="btn-primary px-5 py-2.5 text-sm font-semibold flex items-center gap-2 shadow-lg"
              >
                <Plus className="w-4 h-4" />
                <span>{isEn ? 'New Manuscript / Upload .docx' : '新規論文を作成 / .docx をアップロード'}</span>
              </button>
            </div>
          ) : (
            <>
              {/* ─── WORD-LIKE RIBBON TOOLBAR ─── */}
              {editor && (
                <div className="px-2.5 py-1.5 bg-[#151b26] border-b border-white/10 flex flex-wrap items-center gap-1 text-xs flex-shrink-0">
                  {/* Undo / Redo */}
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().undo().run()}
                    disabled={!editor.can().undo()}
                    className="p-1.5 rounded hover:bg-white/10 disabled:opacity-30 text-gray-300"
                    title={isEn ? 'Undo (Ctrl+Z)' : '元に戻す (Ctrl+Z)'}
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().redo().run()}
                    disabled={!editor.can().redo()}
                    className="p-1.5 rounded hover:bg-white/10 disabled:opacity-30 text-gray-300"
                    title={isEn ? 'Redo (Ctrl+Y)' : 'やり直す (Ctrl+Y)'}
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>

                  <div className="h-4 w-px bg-white/15 mx-0.5" />

                  {/* Heading / Paragraph Selector */}
                  <select
                    value={
                      editor.isActive('heading', { level: 1 })
                        ? 'h1'
                        : editor.isActive('heading', { level: 2 })
                        ? 'h2'
                        : editor.isActive('heading', { level: 3 })
                        ? 'h3'
                        : editor.isActive('heading', { level: 4 })
                        ? 'h4'
                        : 'p'
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'p') editor.chain().focus().setParagraph().run();
                      else {
                        const lvl = parseInt(val[1]!, 10) as 1 | 2 | 3 | 4;
                        editor.chain().focus().toggleHeading({ level: lvl }).run();
                      }
                    }}
                    className="bg-black/30 border border-white/10 rounded px-1.5 py-1 text-[11px] text-gray-200 outline-none"
                    title={isEn ? 'Paragraph Style' : '段落スタイル'}
                  >
                    <option value="p" className="bg-[#161b22]">{isEn ? 'Normal' : '本文 (Normal)'}</option>
                    <option value="h1" className="bg-[#161b22]">{isEn ? 'Heading 1 (H1)' : '見出し 1 (H1)'}</option>
                    <option value="h2" className="bg-[#161b22]">{isEn ? 'Heading 2 (H2)' : '見出し 2 (H2)'}</option>
                    <option value="h3" className="bg-[#161b22]">{isEn ? 'Heading 3 (H3)' : '見出し 3 (H3)'}</option>
                    <option value="h4" className="bg-[#161b22]">{isEn ? 'Heading 4 (H4)' : '見出し 4 (H4)'}</option>
                  </select>

                  {/* Custom Section Start Point Popover */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowSectionMenu(v => !v)}
                      className={`px-2 py-1 rounded border flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                        activeBlockInfo?.sectionLevel && activeBlockInfo.sectionLevel >= 1
                          ? 'bg-teal-600/30 border-teal-400/60 text-teal-200'
                          : activeBlockInfo?.sectionLevel === 0
                          ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                          : 'bg-white/5 hover:bg-white/10 border-white/10 text-gray-200'
                      }`}
                      title={
                        isEn
                          ? 'Mark the currently selected line as a section start point & level (no heading style required)'
                          : '現在選択中の行をセクション＆レベルの開始点として設定（見出しスタイル不要）'
                      }
                    >
                      <Bookmark className="w-3.5 h-3.5 text-teal-300" />
                      <span>
                        {activeBlockInfo?.sectionLevel && activeBlockInfo.sectionLevel >= 1
                          ? `§ L${activeBlockInfo.sectionLevel}`
                          : activeBlockInfo?.sectionLevel === 0
                          ? (isEn ? '§ Excluded' : '§ 除外')
                          : (isEn ? '§ Section' : '§ セクション')}
                      </span>
                    </button>

                    {showSectionMenu && (
                      <div className="absolute left-0 top-full mt-1.5 w-72 bg-[#18202e] border border-white/15 rounded-xl shadow-2xl p-3 z-50 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-teal-300 flex items-center gap-1.5">
                            <Bookmark className="w-3.5 h-3.5" />
                            {isEn ? 'Section Start Point' : 'セクション開始点の設定'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowSectionMenu(false)}
                            className="p-0.5 rounded hover:bg-white/10 text-gray-400 hover:text-white"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="text-[11px] text-gray-400 bg-black/30 rounded-lg px-2.5 py-1.5 truncate">
                          {activeBlockInfo
                            ? activeBlockInfo.text
                              ? (isEn ? `Target line: "${activeBlockInfo.text}"` : `対象行: 「${activeBlockInfo.text}」`)
                              : (isEn ? 'Target line: (empty line)' : '対象行: (空の行)')
                            : (isEn ? 'Click a line in the body to select' : '本文の行をクリックして選択してください')}
                        </div>

                        {/* Section Name Input + Presets */}
                        <div className="space-y-1.5">
                          <label className="text-[10px] text-gray-400 block">
                            {isEn ? 'Section name (blank = use line text)' : 'セクション名（空欄なら行テキストをそのまま使用）'}
                          </label>
                          <input
                            type="text"
                            value={sectionTitleDraft}
                            onChange={(e) => setSectionTitleDraft(e.target.value)}
                            placeholder={isEn ? 'e.g., Introduction / 2.1 Methods' : '例: Introduction / 2.1 Methods'}
                            className="w-full bg-black/40 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-gray-500 outline-none focus:border-teal-400"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const lvl =
                                  activeBlockInfo?.sectionLevel && activeBlockInfo.sectionLevel >= 1
                                    ? activeBlockInfo.sectionLevel
                                    : 1;
                                handleApplySectionToCurrentLine(lvl);
                                setShowSectionMenu(false);
                              }
                            }}
                          />
                          <div className="flex flex-wrap gap-1">
                            {SECTION_PRESETS.map(preset => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setSectionTitleDraft(preset)}
                                className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-teal-500/25 border border-white/10 text-[10px] text-gray-300 hover:text-teal-200 transition-colors"
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Section Level Picker */}
                        <div className="space-y-1.5">
                          <span className="text-[10px] text-gray-400 block">
                            {isEn ? 'Choose a level to mark section start (preserves formatting)' : 'レベルを選んで開始点を設定（書式は変わりません）'}
                          </span>
                          <div className="grid grid-cols-4 gap-1.5">
                            {([1, 2, 3, 4] as const).map(lvl => {
                              const isCur = activeBlockInfo?.sectionLevel === lvl;
                              return (
                                <button
                                  key={lvl}
                                  type="button"
                                  disabled={!activeBlockInfo?.supportsSection}
                                  onClick={() => {
                                    handleApplySectionToCurrentLine(lvl);
                                    setShowSectionMenu(false);
                                  }}
                                  className={`py-1.5 rounded-lg text-[11px] font-bold border transition-colors disabled:opacity-35 ${
                                    isCur
                                      ? 'bg-teal-600 border-teal-300 text-white'
                                      : 'bg-white/5 hover:bg-teal-600/30 border-white/10 text-gray-100'
                                  }`}
                                >
                                  L{lvl}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Clear / Exclude Actions */}
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                          <button
                            type="button"
                            disabled={!activeBlockInfo?.supportsSection || activeBlockInfo?.sectionLevel === null}
                            onClick={() => {
                              handleApplySectionToCurrentLine(null);
                              setShowSectionMenu(false);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-red-500/25 text-[11px] text-gray-300 hover:text-red-300 border border-white/10 disabled:opacity-30"
                          >
                            {isEn ? 'Clear Marker' : '開始点を解除'}
                          </button>
                          {activeBlockInfo?.headingLevel && (
                            <button
                              type="button"
                              onClick={() => {
                                handleApplySectionToCurrentLine(activeBlockInfo.sectionLevel === 0 ? null : 0);
                                setShowSectionMenu(false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-[11px] text-amber-200 border border-amber-400/30"
                            >
                              {activeBlockInfo.sectionLevel === 0
                                ? (isEn ? 'Re-include' : '除外を解除')
                                : (isEn ? 'Exclude H' : 'H見出しを除外')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setLeftOpen(true);
                              setLeftTab('outline');
                              setShowSectionMenu(false);
                            }}
                            className="ml-auto text-[10px] text-teal-300 hover:underline"
                          >
                            {isEn ? 'Open Outline →' : '目次を開く →'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Font Family */}
                  <select
                    onChange={(e) => {
                      if (!e.target.value) editor.chain().focus().unsetFontFamily().run();
                      else editor.chain().focus().setFontFamily(e.target.value).run();
                    }}
                    defaultValue=""
                    className="bg-black/30 border border-white/10 rounded px-1.5 py-1 text-[11px] text-gray-200 outline-none max-w-[110px]"
                    title={isEn ? 'Font' : 'フォント'}
                  >
                    <option value="" className="bg-[#161b22]">{isEn ? 'Default Font' : '標準フォント'}</option>
                    <option value="Times New Roman, serif" className="bg-[#161b22]">Times New Roman</option>
                    <option value="Arial, sans-serif" className="bg-[#161b22]">Arial</option>
                    <option value="Calibri, sans-serif" className="bg-[#161b22]">Calibri</option>
                    <option value="Yu Mincho, serif" className="bg-[#161b22]">{isEn ? 'Yu Mincho' : '游明朝'}</option>
                    <option value="Yu Gothic, sans-serif" className="bg-[#161b22]">{isEn ? 'Yu Gothic' : '游ゴシック'}</option>
                  </select>

                  <div className="h-4 w-px bg-white/15 mx-0.5" />

                  {/* Basic Character Formatting */}
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleBold().run()}
                    className={`p-1.5 rounded ${editor.isActive('bold') ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Bold (Ctrl+B)' : '太字 (Ctrl+B)'}
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleItalic().run()}
                    className={`p-1.5 rounded ${editor.isActive('italic') ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Italic (Ctrl+I)' : '斜体 (Ctrl+I)'}
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleUnderline().run()}
                    className={`p-1.5 rounded ${editor.isActive('underline') ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Underline (Ctrl+U)' : '下線 (Ctrl+U)'}
                  >
                    <UnderlineIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleStrike().run()}
                    className={`p-1.5 rounded ${editor.isActive('strike') ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Strikethrough' : '取り消し線'}
                  >
                    <Strikethrough className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleSuperscript().run()}
                    className={`p-1.5 rounded ${editor.isActive('superscript') ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Superscript (x²)' : '上付き文字 (x²)'}
                  >
                    <SupIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleSubscript().run()}
                    className={`p-1.5 rounded ${editor.isActive('subscript') ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Subscript (H₂O)' : '下付き文字 (H₂O)'}
                  >
                    <SubIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleHighlight({ color: '#fef08a' }).run()}
                    className={`p-1.5 rounded ${editor.isActive('highlight') ? 'bg-amber-500/30 text-amber-200' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Highlight' : '蛍光ペンハイライト'}
                  >
                    <Highlighter className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="color"
                    onChange={(e) => editor.chain().focus().setColor(e.target.value).run()}
                    defaultValue="#111827"
                    className="w-5 h-5 rounded cursor-pointer bg-transparent border border-white/20 p-0"
                    title={isEn ? 'Text Color' : '文字色'}
                  />

                  <div className="h-4 w-px bg-white/15 mx-0.5" />

                  {/* Alignment */}
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().setTextAlign('left').run()}
                    className={`p-1.5 rounded ${editor.isActive({ textAlign: 'left' }) ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Align Left' : '左揃え'}
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().setTextAlign('center').run()}
                    className={`p-1.5 rounded ${editor.isActive({ textAlign: 'center' }) ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Align Center' : '中央揃え'}
                  >
                    <AlignCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().setTextAlign('right').run()}
                    className={`p-1.5 rounded ${editor.isActive({ textAlign: 'right' }) ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Align Right' : '右揃え'}
                  >
                    <AlignRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().setTextAlign('justify').run()}
                    className={`p-1.5 rounded ${editor.isActive({ textAlign: 'justify' }) ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Justify' : '両端揃え'}
                  >
                    <AlignJustify className="w-3.5 h-3.5" />
                  </button>

                  <div className="h-4 w-px bg-white/15 mx-0.5" />

                  {/* Lists & Quote */}
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleBulletList().run()}
                    className={`p-1.5 rounded ${editor.isActive('bulletList') ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Bullet List' : '箇条書き'}
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleOrderedList().run()}
                    className={`p-1.5 rounded ${editor.isActive('orderedList') ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Numbered List' : '番号付きリスト'}
                  >
                    <ListOrdered className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleBlockquote().run()}
                    className={`p-1.5 rounded ${editor.isActive('blockquote') ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'}`}
                    title={isEn ? 'Blockquote' : '引用ブロック'}
                  >
                    <Quote className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().setHorizontalRule().run()}
                    className="p-1.5 rounded hover:bg-white/10 text-gray-300"
                    title={isEn ? 'Horizontal Rule' : '区切り線'}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>

                  {/* Table dropdown */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowTableMenu(v => !v)}
                      className={`px-2 py-1 rounded flex items-center gap-1 ${
                        editor.isActive('table') ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-gray-300'
                      }`}
                      title={isEn ? 'Insert & edit table' : '表の挿入・編集'}
                    >
                      <TableIcon className="w-3.5 h-3.5" />
                      <span className="text-[11px]">{isEn ? 'Table' : '表'}</span>
                    </button>
                    {showTableMenu && (
                      <div
                        className="absolute left-0 top-full mt-1 w-44 bg-[#1c2331] border border-white/15 rounded-xl shadow-2xl py-1 z-50 text-xs"
                        onMouseLeave={() => setShowTableMenu(false)}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
                            setShowTableMenu(false);
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-white/10 flex items-center gap-2"
                        >
                          <PlusSquare className="w-3.5 h-3.5 text-emerald-400" /> {isEn ? 'Insert 3×3 Table' : '3×3 表を挿入'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().addRowAfter().run();
                            setShowTableMenu(false);
                          }}
                          disabled={!editor.isActive('table')}
                          className="w-full text-left px-3 py-1.5 hover:bg-white/10 disabled:opacity-40"
                        >
                          {isEn ? 'Add Row Below' : '下に行を追加'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().addColumnAfter().run();
                            setShowTableMenu(false);
                          }}
                          disabled={!editor.isActive('table')}
                          className="w-full text-left px-3 py-1.5 hover:bg-white/10 disabled:opacity-40"
                        >
                          {isEn ? 'Add Column Right' : '右に列を追加'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().deleteRow().run();
                            setShowTableMenu(false);
                          }}
                          disabled={!editor.isActive('table')}
                          className="w-full text-left px-3 py-1.5 hover:bg-white/10 disabled:opacity-40 text-amber-300"
                        >
                          {isEn ? 'Delete Row' : '現在の行を削除'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().deleteColumn().run();
                            setShowTableMenu(false);
                          }}
                          disabled={!editor.isActive('table')}
                          className="w-full text-left px-3 py-1.5 hover:bg-white/10 disabled:opacity-40 text-amber-300"
                        >
                          {isEn ? 'Delete Column' : '現在の列を削除'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().deleteTable().run();
                            setShowTableMenu(false);
                          }}
                          disabled={!editor.isActive('table')}
                          className="w-full text-left px-3 py-1.5 hover:bg-red-500/20 disabled:opacity-40 text-red-400 flex items-center gap-2"
                        >
                          <MinusSquare className="w-3.5 h-3.5" /> {isEn ? 'Delete Table' : '表を削除'}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="h-4 w-px bg-white/15 mx-0.5" />

                  {/* Smart Academic Tools */}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCitationPos(null);
                      setEditingCitationLitIds([]);
                      setCitationPickerOpen(true);
                    }}
                    className="px-2 py-1 rounded bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 font-semibold flex items-center gap-1"
                    title={isEn ? 'Insert smart citation from Literature Management' : '文献管理からスマート引用を挿入'}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span className="text-[11px]">{isEn ? 'Cite' : '引用挿入'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFigureModalOpen(true)}
                    className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 font-semibold flex items-center gap-1"
                    title={isEn ? 'Insert Figure/Table block (auto-numbered, TIFF & Lab Note images supported)' : '図表ブロックを挿入 (自動連番・TIFF/ノート画像対応)'}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span className="text-[11px]">{isEn ? 'Figure' : '図表'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenNewEquation('block')}
                    className="px-2 py-1 rounded bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 font-semibold flex items-center gap-1"
                    title={
                      isEn
                        ? 'Insert Word-editable LaTeX equation block or inline equation (native OMML)'
                        : 'Word上で編集可能な LaTeX 数式ブロック／インライン数式を挿入 (ネイティブOMML出力対応)'
                    }
                  >
                    <Sigma className="w-3.5 h-3.5" />
                    <span className="text-[11px]">{isEn ? 'Equation' : '数式'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDbTableModalOpen(true)}
                    className="px-2 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-semibold flex items-center gap-1"
                    title={isEn ? 'Filter & insert a table from Inventory Custom Databases' : '在庫管理のカスタムデータベースから多段抽出して表を挿入'}
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span className="text-[11px]">{isEn ? 'DB Table' : 'DB表挿入'}</span>
                  </button>

                  {/* Cross-Ref dropdown */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowCrossRefMenu(v => !v)}
                      className="px-2 py-1 rounded bg-teal-500/15 hover:bg-teal-500/25 border border-teal-400/30 text-teal-200 font-medium flex items-center gap-1"
                      title={isEn ? 'Insert auto-numbered cross-reference (e.g., Fig. 1)' : '図表への自動連番・相互参照 (Fig. 1 等) を挿入'}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span className="text-[11px]">{isEn ? 'Cross-Ref' : '図表参照'}</span>
                    </button>
                    {showCrossRefMenu && (
                      <div
                        className="absolute left-0 top-full mt-1 w-64 bg-[#1c2331] border border-white/15 rounded-xl shadow-2xl py-1 z-50 max-h-60 overflow-y-auto"
                        onMouseLeave={() => setShowCrossRefMenu(false)}
                      >
                        {analysis.figures.length === 0 &&
                        analysis.equations.filter(eq => eq.numbered).length === 0 ? (
                          <div className="px-3 py-2 text-[11px] text-gray-400">
                            {isEn
                              ? 'Insert a Figure/Table or numbered Equation block first'
                              : '先に「図表」または番号付き「数式」ブロックを挿入してください'}
                          </div>
                        ) : (
                          <>
                            {analysis.figures.map(fig => (
                              <button
                                key={fig.figId}
                                type="button"
                                onClick={() => handleInsertCrossRef(fig.figId)}
                                className="w-full text-left px-3 py-1.5 hover:bg-white/10 text-xs flex flex-col"
                              >
                                <span className="font-bold text-emerald-300">{fig.shortLabel}</span>
                                <span className="text-[10px] text-gray-400 truncate">
                                  {fig.caption || (isEn ? '(No caption)' : '(キャプションなし)')}
                                </span>
                              </button>
                            ))}
                            {analysis.equations
                              .filter(eq => eq.numbered)
                              .map(eq => (
                                <button
                                  key={eq.eqId}
                                  type="button"
                                  onClick={() => handleInsertCrossRef(eq.eqId)}
                                  className="w-full text-left px-3 py-1.5 hover:bg-white/10 text-xs flex flex-col border-t border-white/5"
                                >
                                  <span className="font-bold text-violet-300">{eq.shortLabel}</span>
                                  <span className="text-[10px] text-gray-400 font-mono truncate">
                                    {eq.latex}
                                  </span>
                                </button>
                              ))}
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handlePrepareCommentFromSelection}
                    className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-200 font-medium flex items-center gap-1"
                    title={isEn ? 'Attach a review comment / memo to selected text' : '選択テキストにコメント（添削メモ）を付与'}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span className="text-[11px]">{isEn ? 'Comment' : 'コメント'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRightOpen(true);
                      setRightTab('ai');
                    }}
                    className={`px-2 py-1 rounded border font-semibold flex items-center gap-1 transition-colors ${
                      rightOpen && rightTab === 'ai'
                        ? 'bg-teal-600 border-teal-300 text-white'
                        : 'bg-teal-500/20 hover:bg-teal-500/30 border-teal-400/40 text-teal-200'
                    }`}
                    title={isEn ? 'Open Gemini AI panel for academic proofreading, peer review, and drafting' : 'Gemini AI による学術英語校正・査読レビュー・下書き起草パネルを開く'}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span className="text-[11px]">Gemini AI</span>
                  </button>

                  {/* Replace with .docx upload */}
                  <button
                    type="button"
                    onClick={() => docxOverwriteRef.current?.click()}
                    className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 flex items-center gap-1"
                    title={isEn ? 'Import another .docx into this manuscript (current draft is auto-backed up)' : '現在の論文に別の .docx を読み込む（元原稿は自動バックアップされます）'}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span className="text-[11px]">{isEn ? 'Import .docx' : '.docx読込'}</span>
                  </button>
                  <input
                    ref={docxOverwriteRef}
                    type="file"
                    accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleOverwriteDocx(f);
                      e.target.value = '';
                    }}
                  />

                  {/* Paper Line Height toggle */}
                  <div className="ml-auto flex items-center gap-1 text-[10px] text-gray-400">
                    <span>{isEn ? 'Spacing:' : '行間:'}</span>
                    {([1.4, 1.7, 2.0] as const).map(lh => (
                      <button
                        key={lh}
                        type="button"
                        onClick={() => setPaperLineHeight(lh)}
                        className={`px-1.5 py-0.5 rounded ${
                          paperLineHeight === lh ? 'bg-indigo-600 text-white' : 'bg-white/5 hover:bg-white/10'
                        }`}
                      >
                        {lh}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* ─── A4 PAPER SCROLL CANVAS ─── */}
              <div
                ref={paperScrollRef}
                className="flex-1 overflow-y-auto custom-scrollbar py-6 px-4 sm:px-8 bg-[#1e2636]"
              >
                <div className="max-w-[820px] mx-auto bg-white rounded-sm shadow-[0_12px_40px_rgba(0,0,0,0.45)] px-10 sm:px-14 py-10 sm:py-12 min-h-[1040px]">
                  {/* Editable Paper Title / Authors / Affiliation Block */}
                  <div className="border-b border-slate-200 pb-5 mb-6 space-y-2">
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        setIsDirty(true);
                      }}
                      placeholder="Manuscript Title..."
                      className="w-full text-2xl font-bold text-slate-900 bg-transparent outline-none placeholder:text-slate-300 font-serif leading-tight"
                    />
                    <input
                      type="text"
                      value={authors}
                      onChange={(e) => {
                        setAuthors(e.target.value);
                        setIsDirty(true);
                      }}
                      placeholder="Authors (e.g., Taro Yamada¹, Hanako Sato¹*)"
                      className="w-full text-sm text-slate-700 bg-transparent outline-none placeholder:text-slate-300 font-serif"
                    />
                    <input
                      type="text"
                      value={subtitle}
                      onChange={(e) => {
                        setSubtitle(e.target.value);
                        setIsDirty(true);
                      }}
                      placeholder="Affiliations / Running title / Target journal notes..."
                      className="w-full text-xs italic text-slate-500 bg-transparent outline-none placeholder:text-slate-300 font-serif"
                    />
                  </div>

                  {/* Tiptap Rich Document Body */}
                  <ManuscriptEditorContext.Provider value={editorContextValue}>
                    <EditorContent editor={editor} />
                  </ManuscriptEditorContext.Provider>

                  {/* Auto-Generated Live References Section */}
                  {analysis.bibliographyItems.length > 0 && (
                    <div className="mt-10 pt-6 border-t-2 border-slate-200 text-slate-900 font-serif">
                      <div className="flex items-center justify-between mb-3">
                        <h2 className="text-lg font-bold text-slate-900">
                          References
                          <span className="ml-2 text-xs font-sans font-normal px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                            {CITATION_STYLES.find(s => s.id === citationStyle)?.name} — {isEn ? 'Auto-synced' : '自動同期'} ({analysis.bibliographyItems.length})
                          </span>
                        </h2>
                      </div>
                      <div className="space-y-2 text-[10.5pt] leading-snug">
                        {analysis.bibliographyItems.map(item => (
                          <div
                            key={`${item.litId}-${item.displayNum}`}
                            className="ms-ref-preview-item pl-5 -indent-5 text-slate-800 hover:bg-indigo-50/50 rounded px-1 py-0.5 transition-colors"
                            dangerouslySetInnerHTML={{ __html: item.html }}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* ─── RIGHT PANE: Versions / Comments / Citations / Split PDF & Notebook / Gemini AI ─── */}
        {rightOpen && activeMs && (
          <div
            className={`flex-shrink-0 bg-[#121722] border-l border-white/10 flex flex-col min-h-0 transition-all ${
              rightTab === 'split' ? 'w-[420px] xl:w-[500px]' : rightTab === 'ai' ? 'w-[345px]' : 'w-[300px]'
            }`}
          >
            {/* Right Tabs */}
            <div className="grid grid-cols-5 p-1.5 gap-1 border-b border-white/10 bg-black/20 text-[10.5px]">
              <button
                type="button"
                onClick={() => setRightTab('versions')}
                className={`py-1.5 rounded-lg font-semibold flex flex-col items-center gap-0.5 ${
                  rightTab === 'versions' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>{isEn ? 'History' : '履歴'}</span>
              </button>
              <button
                type="button"
                onClick={() => setRightTab('comments')}
                className={`py-1.5 rounded-lg font-semibold flex flex-col items-center gap-0.5 relative ${
                  rightTab === 'comments' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>{isEn ? 'Notes' : 'メモ'}{openCommentsCount > 0 ? `(${openCommentsCount})` : ''}</span>
              </button>
              <button
                type="button"
                onClick={() => setRightTab('citations')}
                className={`py-1.5 rounded-lg font-semibold flex flex-col items-center gap-0.5 ${
                  rightTab === 'citations' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>{isEn ? `Refs(${analysis.citedItems.length})` : `引用(${analysis.citedItems.length})`}</span>
              </button>
              <button
                type="button"
                onClick={() => setRightTab('split')}
                className={`py-1.5 rounded-lg font-semibold flex flex-col items-center gap-0.5 ${
                  rightTab === 'split' ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                <Columns className="w-3.5 h-3.5" />
                <span>{isEn ? 'Split' : '2画面'}</span>
              </button>
              <button
                type="button"
                onClick={() => setRightTab('ai')}
                className={`py-1.5 rounded-lg font-semibold flex flex-col items-center gap-0.5 ${
                  rightTab === 'ai' ? 'bg-teal-600 text-white' : 'text-teal-300/80 hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI</span>
              </button>
            </div>

            {/* ── TAB 1: VERSIONS ── */}
            {rightTab === 'versions' && (
              <div className="flex-1 flex flex-col min-h-0 p-3 gap-2.5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setSaveVersionModalOpen(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <GitCommit className="w-3.5 h-3.5" /> {isEn ? 'Save New Version' : '新しい版を保存'}
                  </button>
                  <label className="flex items-center gap-1 text-[11px] text-gray-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showAutoVersions}
                      onChange={(e) => setShowAutoVersions(e.target.checked)}
                      className="accent-indigo-500"
                    />
                    <span>{isEn ? 'Show auto-saves' : '自動保存も表示'}</span>
                  </label>
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar space-y-2">
                  {visibleVersions.length === 0 ? (
                    <p className="text-center py-8 text-xs text-gray-500">
                      {isEn ? 'No saved versions yet' : 'まだ保存されたバージョンがありません'}
                    </p>
                  ) : (
                    visibleVersions.map(ver => (
                      <div
                        key={ver.id}
                        className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 hover:border-indigo-500/40 transition-all space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold text-xs text-emerald-300 font-mono truncate">
                            {ver.version_label}
                          </span>
                          <span className="text-[10px] text-gray-500 whitespace-nowrap">
                            {ver.word_count.toLocaleString()}w
                          </span>
                        </div>
                        {ver.commit_message && (
                          <p className="text-[11px] text-gray-300 leading-snug">{ver.commit_message}</p>
                        )}
                        <div className="text-[10px] text-gray-500">
                          {ver.created_at?.replace('T', ' ').substring(0, 16)}
                        </div>
                        <div className="flex items-center gap-1.5 pt-1 border-t border-white/5">
                          <button
                            type="button"
                            onClick={() => {
                              setDiffBaseVersionId(ver.id);
                              setDiffModalOpen(true);
                            }}
                            className="flex-1 py-1 rounded bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 text-[11px] font-medium flex items-center justify-center gap-1"
                          >
                            <GitCompare className="w-3 h-3" /> {isEn ? 'Diff' : '差分比較'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (
                                window.confirm(
                                  isEn ? `Restore to "${ver.version_label}"?` : `「${ver.version_label}」へ復元しますか？`
                                )
                              ) {
                                handleRestoreVersion(ver.id);
                              }
                            }}
                            className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-[11px] flex items-center gap-1"
                            title={isEn ? 'Restore this version' : 'このバージョンに復元'}
                          >
                            <RotateCcw className="w-3 h-3" /> {isEn ? 'Restore' : '復元'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteVersion(ver.id)}
                            className="p-1 rounded hover:bg-red-500/20 text-gray-500 hover:text-red-400"
                            title={isEn ? 'Delete' : '削除'}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ── TAB 2: COMMENTS (Review / Sticky Notes) ── */}
            {rightTab === 'comments' && (
              <div className="flex-1 flex flex-col min-h-0 p-3 gap-2.5">
                <form onSubmit={handleAddComment} className="p-2.5 rounded-xl bg-black/30 border border-white/10 space-y-2">
                  {newCommentQuote && (
                    <div className="text-[11px] bg-amber-500/10 border-l-2 border-amber-400 px-2 py-1 text-amber-200/90 flex justify-between items-start gap-1">
                      <span className="line-clamp-2 italic">“{newCommentQuote}”</span>
                      <button
                        type="button"
                        onClick={() => setNewCommentQuote('')}
                        className="text-gray-400 hover:text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  <textarea
                    value={newCommentText}
                    onChange={(e) => setNewCommentText(e.target.value)}
                    rows={2}
                    placeholder={isEn ? 'Review memo, revision items, English check notes...' : '添削メモ・要修正事項・ネイティブチェック箇所など...'}
                    className="w-full bg-transparent text-xs text-white outline-none resize-none placeholder:text-gray-500"
                  />
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] text-gray-500 truncate max-w-[140px]">
                      {newCommentSection
                        ? `§ ${newCommentSection}`
                        : (isEn ? 'Select text → Comment to quote' : '本文選択→コメントで引用')}
                    </span>
                    <button
                      type="submit"
                      disabled={!newCommentText.trim()}
                      className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-[11px] font-semibold"
                    >
                      {isEn ? 'Add' : '追加'}
                    </button>
                  </div>
                </form>

                <div className="flex gap-1 text-[11px]">
                  {(['open', 'resolved', 'all'] as const).map(f => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setCommentFilter(f)}
                      className={`px-2 py-0.5 rounded-full ${
                        commentFilter === f ? 'bg-indigo-500/25 text-indigo-300 border border-indigo-500/40' : 'bg-white/5 text-gray-400'
                      }`}
                    >
                      {f === 'open'
                        ? (isEn ? `Open (${openCommentsCount})` : `未解決 (${openCommentsCount})`)
                        : f === 'resolved'
                        ? (isEn ? 'Resolved' : '解決済')
                        : (isEn ? 'All' : 'すべて')}
                    </button>
                  ))}
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar space-y-2">
                  {visibleComments.length === 0 ? (
                    <p className="text-center py-8 text-xs text-gray-500">
                      {isEn ? 'No matching comments' : '該当するコメントはありません'}
                    </p>
                  ) : (
                    visibleComments.map(c => (
                      <div
                        key={c.id}
                        className={`p-2.5 rounded-xl border text-xs space-y-1.5 ${
                          c.status === 'resolved'
                            ? 'bg-white/[0.02] border-white/5 opacity-65'
                            : 'bg-amber-500/5 border-amber-500/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-[11px] text-gray-300">
                            {c.author_name || 'Author'}
                            {c.section_heading && (
                              <span className="ml-1.5 text-[10px] text-indigo-400">§ {c.section_heading}</span>
                            )}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleToggleCommentStatus(c)}
                              className={`p-0.5 rounded ${
                                c.status === 'resolved' ? 'text-emerald-400' : 'text-gray-400 hover:text-emerald-400'
                              }`}
                              title={
                                c.status === 'resolved'
                                  ? (isEn ? 'Reopen comment' : '未解決に戻す')
                                  : (isEn ? 'Mark as resolved' : '解決済みにする')
                              }
                            >
                              {c.status === 'resolved' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Circle className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteComment(c.id)}
                              className="p-0.5 rounded text-gray-500 hover:text-red-400"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        {c.quote_text && (
                          <div className="text-[10px] text-amber-200/80 bg-black/25 px-2 py-1 rounded italic line-clamp-2">
                            “{c.quote_text}”
                          </div>
                        )}
                        <p className="text-xs text-gray-200 whitespace-pre-wrap leading-relaxed">{c.comment_text}</p>
                        <div className="text-[10px] text-gray-500">{c.created_at?.substring(0, 16)}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ── TAB 3: CITATIONS & CONSISTENCY CHECK ── */}
            {rightTab === 'citations' && (
              <div className="flex-1 flex flex-col min-h-0 p-3 gap-2.5">
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCitationPos(null);
                      setEditingCitationLitIds([]);
                      setCitationPickerOpen(true);
                    }}
                    className="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" /> {isEn ? 'Insert Citation from Literature' : '文献管理から引用を挿入'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setCitationAssistOpen(true)}
                    className={`w-full py-1.5 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 ${
                      detectedRawCitations.length > 0
                        ? 'bg-purple-500/20 border-purple-400/50 text-purple-200 hover:bg-purple-500/30'
                        : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {isEn
                        ? `Detect Unlinked Citations${detectedRawCitations.length > 0 ? ` (${detectedRawCitations.length})` : ''}`
                        : `未リンク引用を検出 ${detectedRawCitations.length > 0 ? `(${detectedRawCitations.length}件)` : ''}`}
                    </span>
                  </button>
                </div>

                {analysis.missingLitIds.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/30 text-red-300 text-[11px] flex items-start gap-1.5">
                    <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <div>
                      {isEn ? (
                        <><strong>Consistency Warning:</strong> Literature ID(s) {analysis.missingLitIds.join(', ')} were deleted or not found in Literature Management.</>
                      ) : (
                        <><strong>整合性警告:</strong> 文献ID {analysis.missingLitIds.join(', ')} が文献管理から削除されているか見つかりません。</>
                      )}
                    </div>
                  </div>
                )}

                <div className="text-[11px] font-semibold text-gray-400">
                  {isEn ? `Cited in Manuscript (${analysis.citedItems.length})` : `本文で引用中の文献 (${analysis.citedItems.length}件)`}
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar space-y-2">
                  {analysis.citedItems.length === 0 ? (
                    <p className="text-center py-8 text-xs text-gray-500">
                      {isEn ? 'No citations inserted yet' : 'まだ引用が挿入されていません'}
                    </p>
                  ) : (
                    analysis.citedItems.map(item => (
                      <div key={item.litId} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 text-xs space-y-1">
                        <div className="flex items-start justify-between gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-mono text-[10px] font-bold">
                            #{item.seqNumber}
                          </span>
                          <span className="flex-1 font-medium text-gray-100 line-clamp-2 leading-snug">
                            {item.lit?.title || `[Missing Literature #${item.litId}]`}
                          </span>
                        </div>
                        {item.lit && (
                          <div className="text-[10px] text-gray-400">
                            {item.lit.authors?.split(',')[0]} et al. ({item.lit.year}) • <em>{item.lit.journal}</em>
                          </div>
                        )}
                        {item.lit && (item.lit.pdf_filename || item.lit.pdf_path) && (
                          <button
                            type="button"
                            onClick={() => handleOpenLitPdfInSplit(item.lit!)}
                            className="mt-1 text-[10px] text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" /> {isEn ? 'Open PDF in Split View' : '2画面ビューでPDFを開く'}
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ── TAB 4: 2-PANE SPLIT REFERENCE VIEW (PDF / Notebook) ── */}
            {rightTab === 'split' && (
              <div className="flex-1 flex flex-col min-h-0 p-2.5 gap-2">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-black/30 border border-white/10 text-xs">
                  <button
                    type="button"
                    onClick={() => setSplitSource('pdf')}
                    className={`py-1 rounded font-semibold flex items-center justify-center gap-1 ${
                      splitSource === 'pdf' ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" /> {isEn ? `PDF (${pdfLiteratures.length})` : `文献PDF (${pdfLiteratures.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitSource('notebook')}
                    className={`py-1 rounded font-semibold flex items-center justify-center gap-1 ${
                      splitSource === 'notebook' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    <NotebookPen className="w-3.5 h-3.5" /> {isEn ? `Lab Notes (${notebooks.length})` : `実験ノート (${notebooks.length})`}
                  </button>
                </div>

                {splitSource === 'pdf' ? (
                  <>
                    <select
                      value={activePdfLit?.id || ''}
                      onChange={(e) => setSelectedPdfLitId(Number(e.target.value))}
                      className="w-full bg-[#0d1117] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                    >
                      {pdfLiteratures.length === 0 ? (
                        <option value="">{isEn ? 'No literature with attached PDF' : 'PDFが登録された文献がありません'}</option>
                      ) : (
                        pdfLiteratures.map(l => (
                          <option key={l.id} value={l.id}>
                            [{l.year || 'n.d.'}] {l.title.slice(0, 60)}
                          </option>
                        ))
                      )}
                    </select>
                    {activePdfLit ? (
                      <div className="flex-1 flex flex-col min-h-0 gap-1.5">
                        <div className="flex items-center justify-between text-[10px] text-gray-400 px-1">
                          <span className="truncate">{activePdfLit.title}</span>
                          <button
                            type="button"
                            onClick={() => handleInsertCitations([activePdfLit.id])}
                            className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30 whitespace-nowrap ml-2"
                          >
                            {isEn ? '+ Cite This Paper' : '+ この論文を引用'}
                          </button>
                        </div>
                        <iframe
                          src={`/api/literature/files/${activePdfLit.pdf_path}`}
                          title={activePdfLit.title}
                          className="flex-1 w-full rounded-lg border border-white/10 bg-white"
                        />
                      </div>
                    ) : (
                      <div className="flex-1 flex items-center justify-center text-xs text-gray-500 text-center p-4">
                        {isEn
                          ? 'Attach PDFs in the Literature page to view them side-by-side while writing your manuscript.'
                          : '文献管理ページでPDFを添付すると、ここに並べて参照しながら論文を執筆できます。'}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-2" />
                      <input
                        type="text"
                        value={splitSearch}
                        onChange={(e) => setSplitSearch(e.target.value)}
                        placeholder={isEn ? 'Filter lab notes...' : '実験ノートを絞り込み...'}
                        className="w-full bg-black/30 border border-white/10 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white outline-none"
                      />
                    </div>
                    <select
                      value={activeSplitNotebook?.id || ''}
                      onChange={(e) => setSelectedNotebookId(Number(e.target.value))}
                      className="w-full bg-[#0d1117] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                    >
                      {notebooks
                        .filter(
                          n =>
                            !splitSearch.trim() ||
                            n.title.toLowerCase().includes(splitSearch.toLowerCase()) ||
                            n.content.toLowerCase().includes(splitSearch.toLowerCase())
                        )
                        .map(nb => (
                          <option key={nb.id} value={nb.id}>
                            {nb.date} | {nb.title}
                          </option>
                        ))}
                    </select>
                    {activeSplitNotebook ? (
                      <div className="flex-1 overflow-y-auto custom-scrollbar p-3 rounded-xl bg-[#0d1117] border border-white/10 text-xs text-gray-200 whitespace-pre-wrap leading-relaxed font-mono">
                        <div className="font-sans font-bold text-sm text-indigo-300 mb-2 pb-1.5 border-b border-white/10">
                          {activeSplitNotebook.title} ({activeSplitNotebook.date})
                        </div>
                        {activeSplitNotebook.content}
                      </div>
                    ) : (
                      <div className="flex-1 flex items-center justify-center text-xs text-gray-500">
                        {isEn ? 'No lab notes available' : '表示できる実験ノートがありません'}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ── TAB 5: GEMINI AI ASSISTANT ── */}
            {rightTab === 'ai' && editor && (
              <ManuscriptAiPanel
                selectedText={(() => {
                  const { from, to } = editor.state.selection;
                  return from !== to ? editor.state.doc.textBetween(from, to, '\n') : '';
                })()}
                fullPlainText={editor.getText()}
                currentSectionName={activeBlockInfo?.sectionTitle || activeBlockInfo?.text.slice(0, 50) || ''}
                targetJournalName={CITATION_STYLES.find(s => s.id === citationStyle)?.name || citationStyle}
                literatures={literatures}
                notebooks={notebooks}
                onReplaceSelection={(newText) => {
                  const { from, to } = editor.state.selection;
                  if (from !== to) {
                    editor.chain().focus().insertContentAt({ from, to }, newText).run();
                    addToast('success', isEn ? 'Replaced selection with Gemini suggestion' : '選択箇所を Gemini の提案で置換しました');
                  } else {
                    editor.chain().focus().insertContent(newText).run();
                    addToast('success', isEn ? 'Inserted at cursor position' : 'カーソル位置に挿入しました');
                  }
                }}
                onInsertAtCursor={(newText) => {
                  editor.chain().focus().insertContent(newText).run();
                  addToast('success', isEn ? 'Inserted Gemini output at cursor' : 'Gemini の文章をカーソル位置へ挿入しました');
                }}
                onAddReviewComment={async (item: AiReviewComment) => {
                  if (!activeId) return;
                  const created = await api.post<ManuscriptComment>(`/manuscripts/${activeId}/comments`, {
                    quote_text: item.quote || '',
                    section_heading: item.section || '',
                    comment_text: `[AI ${item.severity.toUpperCase()}] ${item.comment}`,
                  });
                  setComments(prev => [created, ...prev]);
                }}
                onNotify={(type, msg) => addToast(type, msg)}
              />
            )}
          </div>
        )}
      </div>

      {/* ─── MODALS ──────────────────────────────────────────────────────── */}
      <NewManuscriptModal
        isOpen={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        onCreated={handleCreateManuscript}
      />

      <SaveVersionModal
        isOpen={saveVersionModalOpen}
        onClose={() => setSaveVersionModalOpen(false)}
        suggestedLabel={suggestedNextVersion}
        onSave={handleSaveNamedVersion}
      />

      <VersionDiffModal
        isOpen={diffModalOpen}
        onClose={() => setDiffModalOpen(false)}
        title={title}
        authors={authors}
        currentHtml={contentHtml}
        currentLabel={activeMs?.current_version_label || 'Current'}
        versions={versions}
        initialBaseVersionId={diffBaseVersionId}
        literatureMap={literatureMap}
        citationStyle={citationStyle}
        onRestoreVersion={handleRestoreVersion}
      />

      <FigureInsertModal
        isOpen={figureModalOpen}
        onClose={() => setFigureModalOpen(false)}
        onInsert={handleInsertFigure}
      />

      <EquationEditorModal
        isOpen={equationModal.isOpen}
        initialMode={equationModal.mode}
        initialLatex={equationModal.latex}
        initialNumbered={equationModal.numbered}
        isEditing={equationModal.nodePos !== null}
        onClose={() => setEquationModal(prev => ({ ...prev, isOpen: false }))}
        onSubmit={handleSubmitEquation}
      />

      <CitationAssistModal
        isOpen={citationAssistOpen}
        onClose={() => setCitationAssistOpen(false)}
        detected={detectedRawCitations}
        literatures={literatures}
        onReplaceRawCitation={handleReplaceRawCitation}
      />

      <ExportManuscriptModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title={title}
        authors={authors}
        subtitle={subtitle}
        html={contentHtml}
        literatureMap={literatureMap}
        citationStyle={citationStyle}
      />

      <StorageDestinationModal
        isOpen={storageModalOpen}
        onClose={() => setStorageModalOpen(false)}
        storageType={storageType}
        storagePath={storagePath}
        googleDriveFileId={googleDriveFileId}
        lastSyncedAt={lastSyncedAt}
        onApply={handleApplyStorageSettings}
      />

      <DbTableInsertModal
        isOpen={dbTableModalOpen}
        onClose={() => setDbTableModalOpen(false)}
        onInsert={(res) => {
          if (!editor) return;
          editor.chain().focus().insertContent(`${res.html}<p></p>`).run();
          setIsDirty(true);
          addToast(
            'success',
            isEn
              ? `Inserted ${res.rowCount}×${res.colCount} table from "${res.dbName}"`
              : `「${res.dbName}」から ${res.rowCount}行 × ${res.colCount}列の表を挿入しました`
          );
        }}
      />

      <CitationPickerModal
        isOpen={citationPickerOpen}
        onClose={() => {
          setCitationPickerOpen(false);
          setEditingCitationPos(null);
          setEditingCitationLitIds([]);
        }}
        onInsertCitation={handleInsertCitations}
        selectedStyle={citationStyle}
        onStyleChange={(style) => {
          setCitationStyle(style);
          setIsDirty(true);
        }}
        literatures={literatures}
        initialSelectedIds={editingCitationLitIds}
        isEditingExisting={editingCitationPos !== null}
      />

      {unsavedGuard.modal}
    </div>
  );
};
