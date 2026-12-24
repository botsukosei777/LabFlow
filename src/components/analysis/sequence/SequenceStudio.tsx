import React, { useState, useEffect, useMemo, useCallback, useContext, useRef, useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import {
  Dna, Plus, Search, Upload, Download, Save, Trash2, Copy, Edit3,
  Circle, Minus, PanelLeft, PanelRight, ChevronLeft, ChevronRight,
  ChevronDown, Folder, FolderOpen, FolderPlus, FolderInput, Sparkles, X,
  Globe, ExternalLink, FileUp, Loader2, Undo2, Database, GitBranch
} from 'lucide-react';
import { api } from '../../../api/client';
import { ToastContext } from '../../../App';
import type { CustomDb, CustomDbItem } from '../../inventory/customDbTypes';
import {
  SAMPLE_SEQUENCES,
  type BioSequence,
  type BioSequenceFolder,
  type RestrictionEnzyme,
  type SelectionRange,
  type SeqAnnotation,
  type SeqPrimer,
  type SequenceTopology,
  type SequenceType,
} from './sequenceTypes';
import {
  calcGcPercent,
  calcNearestNeighborTm,
  cleanDna,
  cleanProtein,
  editSequenceWithAnnotations,
  exportToFasta,
  exportToGenBank,
  extractFullExonTranslation,
  extractSubsequence,
  findRestrictionSites,
  loadCustomRestrictionEnzymes,
  mapPrimersToDna,
  parseSequenceFileMulti,
  parseSequenceFileText,
  saveCustomRestrictionEnzymes,
  searchInSequence,
  translateDna,
  type ParsedSequenceRecord,
  type SequenceEditOperation,
} from './bioinformaticsEngine';
import { PlasmidMapSvg } from './PlasmidMapSvg';
import { SequenceGridView } from './SequenceGridView';
import { SequenceToolTabs, type SequenceToolTabId } from './SequenceToolTabs';
import { GeminiAssistModal } from '../../shared/GeminiAssistModal';
import { EnsemblImportPanel } from './EnsemblImportPanel';
import { NcbiBlastModal } from './NcbiBlastModal';
import { Gff3ExportModal } from './Gff3ExportModal';

export default function SequenceStudio() {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const location = useLocation();
  const { addToast } = useContext(ToastContext);

  // Library & Project Folders state
  const [sequences, setSequences] = useState<BioSequence[]>([]);
  const [folders, setFolders] = useState<BioSequenceFolder[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set(['__uncategorized__']));
  const [activeFolderName, setActiveFolderName] = useState<string>('');
  const [draggingSeqId, setDraggingSeqId] = useState<number | null>(null);
  const [showGff3Modal, setShowGff3Modal] = useState(false);
  const [blastModal, setBlastModal] = useState<{
    open: boolean;
    sequence: string;
    seqType: 'dna' | 'protein';
    program: 'blastn' | 'blastp' | 'blastx';
    label: string;
  }>({
    open: false,
    sequence: '',
    seqType: 'dna',
    program: 'blastn',
    label: '',
  });
  const [dragOverFolderKey, setDragOverFolderKey] = useState<string | null>(null);
  const [movingSeqId, setMovingSeqId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'dna' | 'protein'>('all');

  // Folder Create/Edit modal
  const [showFolderModal, setShowFolderModal] = useState(false);
  const [editingFolder, setEditingFolder] = useState<BioSequenceFolder | null>(null);
  const [folderForm, setFolderForm] = useState({ name: '', color: '#14B8A6', description: '' });
  const FOLDER_COLORS = ['#14B8A6', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6', '#EF4444', '#64748B'];

  // Unified Import Modal (Addgene URL + Ensembl / Plants + .gb/.gbk/.fasta Upload / Drag-and-Drop)
  const [showImportModal, setShowImportModal] = useState(false);
  const [importTab, setImportTab] = useState<'addgene' | 'ensembl' | 'file'>('addgene');
  const [importTargetFolder, setImportTargetFolder] = useState('');
  const [addgeneInput, setAddgeneInput] = useState('');
  const [addgeneLoading, setAddgeneLoading] = useState(false);
  const [addgeneError, setAddgeneError] = useState<{ message: string; url?: string } | null>(null);
  const [addgenePreview, setAddgenePreview] = useState<{
    plasmidId: string;
    addgeneUrl: string;
    plasmidName: string;
    description: string;
    format: 'genbank' | 'fasta';
    sourceFileUrl: string;
    candidates: Array<{ url: string; format: 'genbank' | 'fasta'; label: string }>;
    parsed: ParsedSequenceRecord;
  } | null>(null);
  const [pasteImportText, setPasteImportText] = useState('');
  const [fileDropHover, setFileDropHover] = useState(false);
  const [globalFileDropHover, setGlobalFileDropHover] = useState(false);
  const [showSeqAiModal, setShowSeqAiModal] = useState(false);
  const [undoStack, setUndoStack] = useState<
    Array<{
      sequenceId: number;
      sequence: string;
      annotations: SeqAnnotation[];
      selection: SelectionRange | null;
    }>
  >([]);

  // Layout & View toggles
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState<SequenceToolTabId>('annotations');
  const [centerLayout, setCenterLayout] = useState<'split' | 'map' | 'seq'>('split');
  const [showComplement, setShowComplement] = useState(true);
  const [showRestrictionSites, setShowRestrictionSites] = useState(true);
  const [uniqueCuttersOnly, setUniqueCuttersOnly] = useState(true);
  const [showPrimers, setShowPrimers] = useState(true);
  const [translationFrame, setTranslationFrame] = useState<0 | 1 | 2 | 3>(0);

  // Selection & In-sequence Search
  const [selection, setSelection] = useState<SelectionRange | null>(null);
  const [seqSearchQuery, setSeqSearchQuery] = useState('');
  const [seqSearchTranslated, setSeqSearchTranslated] = useState(false);
  const [seqSearchIdx, setSeqSearchIdx] = useState(0);

  // Triggers to hand selection to right-side tool tabs
  const [pendingAnnotationOpen, setPendingAnnotationOpen] = useState(0);
  const [pendingPrimerRequest, setPendingPrimerRequest] = useState<{
    strand: 1 | -1;
    nonce: number;
  } | null>(null);

  // Custom restriction enzymes (localStorage persisted)
  const [customEnzymes, setCustomEnzymes] = useState<RestrictionEnzyme[]>(() =>
    loadCustomRestrictionEnzymes()
  );

  // Inventory Primer DB two-way sync state
  const [inventoryDbs, setInventoryDbs] = useState<CustomDb[]>([]);
  const [selectedPrimerDbId, setSelectedPrimerDbId] = useState<number | null>(null);
  const [inventoryPrimers, setInventoryPrimers] = useState<SeqPrimer[]>([]);

  // Modals (New sequence / Edit raw sequence)
  const [showNewModal, setShowNewModal] = useState(false);
  const [newForm, setNewForm] = useState({
    name: '',
    description: '',
    seq_type: 'dna' as SequenceType,
    topology: 'circular' as SequenceTopology,
    folder: '',
    sequence: '',
  });
  const [showEditSeqModal, setShowEditSeqModal] = useState(false);
  const [editSeqDraft, setEditSeqDraft] = useState('');
  const [editNameDraft, setEditNameDraft] = useState('');
  const [editDescDraft, setEditDescDraft] = useState('');
  const [editFolderDraft, setEditFolderDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [ensemblSeed, setEnsemblSeed] = useState<{
    query: string;
    species: string;
    autoOpenHomologs: boolean;
  } | null>(null);

  const importInputRef = useRef<HTMLInputElement>(null);

  const activeSeq = useMemo(
    () => sequences.find(s => s.id === activeId) || null,
    [sequences, activeId]
  );

  // ─── Load Sequences & Project Folders ─────────────────────────────────────
  const loadFolders = useCallback(async () => {
    try {
      const fList = await api.get<BioSequenceFolder[]>('/sequences/folders');
      setFolders(fList || []);
      setExpandedFolders(prev => {
        const next = new Set(prev);
        (fList || []).forEach(f => next.add(f.name));
        next.add('__uncategorized__');
        return next;
      });
    } catch (err) {
      console.warn('[SequenceStudio] load folders error:', err);
    }
  }, []);

  const loadSequences = useCallback(async (selectId?: number) => {
    setLoading(true);
    try {
      const [list] = await Promise.all([
        api.get<BioSequence[]>('/sequences'),
        loadFolders(),
      ]);
      setSequences(list || []);
      if (selectId) {
        setActiveId(selectId);
      } else if (list && list.length > 0) {
        setActiveId(prev => (prev && list.some(s => s.id === prev) ? prev : list[0]!.id));
      } else {
        setActiveId(null);
      }
    } catch (err: any) {
      console.error('[SequenceStudio] load error:', err);
      addToast('error', isEn ? 'Failed to load sequence library' : '配列ライブラリの読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  }, [addToast, loadFolders, isEn]);

  // ─── Load Inventory Primer DBs ────────────────────────────────────────────
  const loadInventoryPrimers = useCallback(
    async (dbId?: number, dbsOverride?: CustomDb[]) => {
      const targetId = dbId ?? selectedPrimerDbId;
      if (!targetId) {
        setInventoryPrimers([]);
        return;
      }
      try {
        const dbs = dbsOverride || inventoryDbs;
        const dbDef = dbs.find(d => d.id === targetId);
        const items = await api.get<CustomDbItem[]>(`/custom-databases/${targetId}/items`);
        const cols = dbDef?.columns || [];
        const seqCol = cols.find(
          c => c.type === 'sequence' || c.key.toLowerCase().includes('seq')
        );
        const nameCol = cols.find(
          c =>
            c.key === 'primer_code' ||
            c.name.includes('コード') ||
            c.name.includes('ID') ||
            c.type === 'text'
        );

        const mapped: SeqPrimer[] = [];
        for (const item of items || []) {
          const d = item.data || {};
          const rawSeq = seqCol ? String(d[seqCol.key] || '') : String(d.sequence || '');
          const cleaned = cleanDna(rawSeq);
          if (cleaned.length < 12) continue;
          const label =
            (nameCol && d[nameCol.key] ? String(d[nameCol.key]) : '') ||
            String(d.primer_code || d.name || `Oligo #${item.id}`);
          mapped.push({
            id: `inv_pr_${item.id}`,
            name: label,
            sequence: cleaned,
            bindingSequence: cleaned,
            strand: 1,
            tm: calcNearestNeighborTm(cleaned),
            gc: calcGcPercent(cleaned),
            dbSynced: true,
            dbItemId: item.id,
            source: 'inventory_db',
          });
        }
        setInventoryPrimers(mapped);
      } catch (err) {
        console.warn('[SequenceStudio] Failed to load inventory primers:', err);
      }
    },
    [selectedPrimerDbId, inventoryDbs]
  );

  const refreshInventoryDbs = useCallback(async () => {
    try {
      const allDbs = await api.get<CustomDb[]>('/custom-databases');
      const primerCapable = (allDbs || []).filter(
        d =>
          d.category === 'oligo' ||
          (d.columns || []).some(c => c.type === 'sequence' || c.key.toLowerCase().includes('seq'))
      );
      setInventoryDbs(primerCapable);
      if (primerCapable.length > 0) {
        const preferred =
          primerCapable.find(d => d.category === 'oligo') || primerCapable[0]!;
        setSelectedPrimerDbId(prev => prev ?? preferred.id);
        await loadInventoryPrimers(preferred.id, primerCapable);
      }
      return primerCapable;
    } catch {
      return [];
    }
  }, [loadInventoryPrimers]);

  useEffect(() => {
    loadSequences();
    refreshInventoryDbs();
  }, []);

  // Reset transient selection when switching sequences (unless applying a deep-link highlight)
  const pendingDeepLinkSelRef = useRef<SelectionRange | null>(null);
  useEffect(() => {
    if (pendingDeepLinkSelRef.current) {
      setSelection(pendingDeepLinkSelRef.current);
      pendingDeepLinkSelRef.current = null;
    } else {
      setSelection(null);
    }
    setSeqSearchIdx(0);
  }, [activeId]);

  // Support Ctrl+K Command Palette deep-links (?seqId=...&start=...&end=...)
  useEffect(() => {
    if (!sequences.length) return;
    const params = new URLSearchParams(location.search);
    const rawSeqId = params.get('seqId');
    if (!rawSeqId) return;
    const targetId = parseInt(rawSeqId, 10);
    if (Number.isNaN(targetId)) return;
    const found = sequences.find(s => s.id === targetId);
    if (!found) return;
    const startNum = parseInt(params.get('start') || '', 10);
    const endNum = parseInt(params.get('end') || '', 10);
    const nextSel =
      !Number.isNaN(startNum) && startNum > 0
        ? {
            start: Math.min(startNum, found.sequence.length || startNum),
            end: !Number.isNaN(endNum) && endNum > 0 ? Math.min(endNum, found.sequence.length || endNum) : startNum,
          }
        : null;
    if (activeId === found.id) {
      if (nextSel) setSelection(nextSel);
    } else {
      pendingDeepLinkSelRef.current = nextSel;
      setActiveId(found.id);
    }
  }, [location.search, sequences]);

  // ─── Computed Bioinformatics Analysis for Active Sequence ─────────────────
  const isDna = activeSeq?.seq_type === 'dna';
  const isCircular = Boolean(isDna && activeSeq?.topology === 'circular');

  const fullExonTranslation = useMemo(
    () =>
      activeSeq && isDna
        ? extractFullExonTranslation(activeSeq.sequence, activeSeq.annotations, isCircular)
        : null,
    [activeSeq, isDna, isCircular]
  );

  const deferredSeqSearchQuery = useDeferredValue(seqSearchQuery);

  const needsRestrictionSites =
    showRestrictionSites || rightTab === 'enzymes' || rightTab === 'cloning';

  const restrictionSites = useMemo(() => {
    if (!activeSeq || activeSeq.seq_type !== 'dna' || !needsRestrictionSites) return [];
    return findRestrictionSites(activeSeq.sequence, isCircular, customEnzymes);
  }, [activeSeq?.sequence, activeSeq?.seq_type, isCircular, customEnzymes, needsRestrictionSites]);

  const combinedPrimers = useMemo(() => {
    if (!activeSeq || activeSeq.seq_type !== 'dna') return [];
    // Avoid duplicating primers already saved locally and synced from DB
    const localIds = new Set(activeSeq.primers.map(p => p.dbItemId).filter(Boolean));
    const uniqueInv = inventoryPrimers.filter(p => !p.dbItemId || !localIds.has(p.dbItemId));
    return [...activeSeq.primers, ...uniqueInv];
  }, [activeSeq?.primers, activeSeq?.seq_type, inventoryPrimers]);

  const primerHits = useMemo(() => {
    if (!activeSeq || activeSeq.seq_type !== 'dna') return [];
    if (!showPrimers && rightTab !== 'primers' && rightTab !== 'cloning') return [];
    return mapPrimersToDna(activeSeq.sequence, isCircular, combinedPrimers, 2);
  }, [activeSeq?.sequence, activeSeq?.seq_type, isCircular, combinedPrimers, showPrimers, rightTab]);

  const searchMatches = useMemo(() => {
    if (!activeSeq || !deferredSeqSearchQuery.trim()) return [];
    return searchInSequence(
      activeSeq.sequence,
      deferredSeqSearchQuery,
      activeSeq.seq_type,
      isCircular,
      seqSearchTranslated
    );
  }, [activeSeq?.sequence, activeSeq?.seq_type, isCircular, deferredSeqSearchQuery, seqSearchTranslated]);

  // ─── CRUD Helpers ─────────────────────────────────────────────────────────
  const persistActiveUpdate = useCallback(
    async (patch: Partial<BioSequence>, toastMsg?: string) => {
      if (!activeSeq) return;
      setSaving(true);
      try {
        const updated = await api.put<BioSequence>(`/sequences/${activeSeq.id}`, patch);
        setSequences(prev => prev.map(s => (s.id === updated.id ? updated : s)));
        if (toastMsg) addToast('success', toastMsg);
      } catch (err: any) {
        addToast('error', err.message || (isEn ? 'Failed to save sequence' : '配列の保存に失敗しました'));
      } finally {
        setSaving(false);
      }
    },
    [activeSeq, addToast, isEn]
  );

  const handleCreateSequence = useCallback(
    async (payload: Omit<BioSequence, 'id'>) => {
      try {
        const created = await api.post<BioSequence>('/sequences', payload);
        setSequences(prev => [created, ...prev]);
        setActiveId(created.id);
        if (created.folder) {
          await loadFolders();
          setExpandedFolders(prev => new Set(prev).add(created.folder));
        }
        addToast(
          'success',
          isEn ? `Created sequence "${created.name}"` : `配列「${created.name}」を作成しました`
        );
      } catch (err: any) {
        addToast('error', err.message || (isEn ? 'Failed to create sequence' : '配列の作成に失敗しました'));
      }
    },
    [addToast, loadFolders, isEn]
  );

  const handleSaveFolderModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = folderForm.name.trim();
    if (!trimmed) {
      addToast(
        'warning',
        isEn ? 'Please enter a project folder name' : 'プロジェクトフォルダ名を入力してください'
      );
      return;
    }
    try {
      if (editingFolder) {
        const updated = await api.put<BioSequenceFolder>(`/sequences/folders/${editingFolder.id}`, {
          name: trimmed,
          color: folderForm.color,
          description: folderForm.description,
        });
        setFolders(prev => prev.map(f => (f.id === updated.id ? updated : f)));
        if (editingFolder.name !== updated.name) {
          setSequences(prev =>
            prev.map(s => (s.folder === editingFolder.name ? { ...s, folder: updated.name } : s))
          );
          setExpandedFolders(prev => {
            const next = new Set(prev);
            next.delete(editingFolder.name);
            next.add(updated.name);
            return next;
          });
          if (activeFolderName === editingFolder.name) setActiveFolderName(updated.name);
        }
        addToast(
          'success',
          isEn ? `Updated folder "${updated.name}"` : `フォルダ「${updated.name}」を更新しました`
        );
      } else {
        const created = await api.post<BioSequenceFolder>('/sequences/folders', {
          name: trimmed,
          color: folderForm.color,
          description: folderForm.description,
        });
        setFolders(prev => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
        setExpandedFolders(prev => new Set(prev).add(created.name));
        setActiveFolderName(created.name);
        addToast(
          'success',
          isEn
            ? `Created project folder "${created.name}"`
            : `プロジェクトフォルダ「${created.name}」を作成しました`
        );
      }
      setShowFolderModal(false);
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to save folder' : 'フォルダの保存に失敗しました'));
    }
  };

  const handleDeleteFolder = async (folder: BioSequenceFolder) => {
    if (
      !window.confirm(
        isEn
          ? `Delete project folder "${folder.name}"?\n(Sequences inside will not be deleted and will move to "Uncategorized")`
          : `プロジェクトフォルダ「${folder.name}」を削除しますか？\n（中の配列は削除されず「未分類」へ移動します）`
      )
    ) {
      return;
    }
    try {
      await api.delete(`/sequences/folders/${folder.id}`);
      setFolders(prev => prev.filter(f => f.id !== folder.id));
      setSequences(prev =>
        prev.map(s => (s.folder === folder.name ? { ...s, folder: '' } : s))
      );
      if (activeFolderName === folder.name) setActiveFolderName('');
      addToast(
        'info',
        isEn
          ? `Deleted folder "${folder.name}" (sequences moved to Uncategorized)`
          : `フォルダ「${folder.name}」を削除しました（中の配列は未分類へ移動）`
      );
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to delete folder' : 'フォルダの削除に失敗しました'));
    }
  };

  const handleMoveSequenceToFolder = async (seqId: number, targetFolderName: string) => {
    const seq = sequences.find(s => s.id === seqId);
    if (!seq) return;
    if ((seq.folder || '') === targetFolderName) {
      setMovingSeqId(null);
      return;
    }
    // Optimistic update
    setSequences(prev => prev.map(s => (s.id === seqId ? { ...s, folder: targetFolderName } : s)));
    setMovingSeqId(null);
    if (targetFolderName) {
      setExpandedFolders(prev => new Set(prev).add(targetFolderName));
    }
    try {
      const updated = await api.put<BioSequence>(`/sequences/${seqId}`, { folder: targetFolderName });
      setSequences(prev => prev.map(s => (s.id === updated.id ? updated : s)));
      addToast(
        'info',
        targetFolderName
          ? isEn
            ? `Moved "${seq.name}" to folder "${targetFolderName}"`
            : `「${seq.name}」をフォルダ「${targetFolderName}」へ移動しました`
          : isEn
          ? `Moved "${seq.name}" to Uncategorized`
          : `「${seq.name}」を未分類へ移動しました`
      );
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to move sequence' : 'フォルダ移動に失敗しました'));
      loadSequences(activeId ?? undefined);
    }
  };

  const toggleFolderExpand = (key: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleLoadSamples = async () => {
    try {
      let lastId: number | undefined;
      for (const sample of SAMPLE_SEQUENCES) {
        const created = await api.post<BioSequence>('/sequences', sample);
        lastId = created.id;
      }
      await loadSequences(lastId);
      addToast(
        'success',
        isEn
          ? 'Added sample sequences (Circular Plasmid & EGFP Protein)'
          : 'サンプル配列（環状プラスミド・EGFPタンパク質）を追加しました'
      );
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to add sample sequences' : 'サンプルの追加に失敗しました'));
    }
  };

  const handleImportFiles = async (files: FileList | File[], targetFolderOverride?: string) => {
    const fileArr = Array.from(files);
    if (fileArr.length === 0) return;
    const destFolder =
      targetFolderOverride !== undefined
        ? targetFolderOverride.trim()
        : activeFolderName || 'Imported';

    let importedCount = 0;
    let lastCreatedId: number | undefined;
    try {
      for (const file of fileArr) {
        const text = await file.text();
        const records = parseSequenceFileMulti(text, file.name);
        if (records.length === 0) {
          addToast(
            'warning',
            isEn
              ? `No valid sequence detected in "${file.name}"`
              : `「${file.name}」から有効な配列を検出できませんでした`
          );
          continue;
        }
        for (const rec of records) {
          if (!rec.sequence.length) continue;
          const created = await api.post<BioSequence>('/sequences', {
            name: rec.name,
            description: rec.description,
            seq_type: rec.seq_type,
            topology: rec.topology,
            sequence: rec.sequence,
            folder: destFolder,
            tags: ['Imported'],
            annotations: rec.annotations,
            primers: [],
            metadata: { importedFrom: file.name },
          });
          importedCount++;
          lastCreatedId = created.id;
        }
      }
      if (importedCount > 0) {
        await loadSequences(lastCreatedId);
        if (destFolder) setExpandedFolders(prev => new Set(prev).add(destFolder));
        addToast(
          'success',
          isEn
            ? `Imported ${importedCount} sequence(s)`
            : `${importedCount} 件の配列をインポートしました`
        );
        setShowImportModal(false);
      }
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to import files' : 'ファイルのインポートに失敗しました'));
    }
  };

  const handleImportPastedText = async () => {
    const trimmed = pasteImportText.trim();
    if (!trimmed) {
      addToast(
        'warning',
        isEn ? 'Please paste GenBank or FASTA text' : 'GenBank または FASTA テキストを貼り付けてください'
      );
      return;
    }
    const records = parseSequenceFileMulti(trimmed, 'Pasted_Sequence');
    if (records.length === 0) {
      addToast('error', isEn ? 'No valid sequence data found' : '有効な配列データが見つかりませんでした');
      return;
    }
    const destFolder = importTargetFolder.trim();
    try {
      let lastId: number | undefined;
      for (const rec of records) {
        const created = await api.post<BioSequence>('/sequences', {
          name: rec.name,
          description: rec.description,
          seq_type: rec.seq_type,
          topology: rec.topology,
          sequence: rec.sequence,
          folder: destFolder,
          tags: ['Imported'],
          annotations: rec.annotations,
          primers: [],
          metadata: {},
        });
        lastId = created.id;
      }
      await loadSequences(lastId);
      if (destFolder) setExpandedFolders(prev => new Set(prev).add(destFolder));
      setPasteImportText('');
      setShowImportModal(false);
      addToast(
        'success',
        isEn
          ? `Imported ${records.length} sequence(s)`
          : `${records.length} 件の配列をインポートしました`
      );
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to import sequence' : 'インポートに失敗しました'));
    }
  };

  const handleFetchAddgene = async (specificSequenceUrl?: string) => {
    const input = addgeneInput.trim();
    if (!input && !specificSequenceUrl) {
      addToast(
        'warning',
        isEn ? 'Enter an Addgene URL or plasmid ID' : 'Addgene の URL またはプラスミド ID を入力してください'
      );
      return;
    }
    setAddgeneLoading(true);
    setAddgeneError(null);
    try {
      const resp = await api.post<{
        plasmidId: string;
        addgeneUrl: string;
        plasmidName: string;
        description: string;
        format: 'genbank' | 'fasta';
        sourceFileUrl: string;
        rawContent: string;
        candidates: Array<{ url: string; format: 'genbank' | 'fasta'; label: string }>;
      }>('/sequences/fetch-addgene', {
        urlOrId: input,
        specificSequenceUrl: specificSequenceUrl || undefined,
      });

      const parsed = parseSequenceFileText(resp.rawContent, resp.plasmidName || `Addgene_${resp.plasmidId}`);
      if (!parsed.sequence.length) {
        throw new Error(
          isEn
            ? 'Could not read a nucleotide sequence from the fetched file'
            : '取得したファイルから塩基配列を読み取れませんでした'
        );
      }

      // Prefer Addgene page's plasmid name when LOCUS name is generic
      const finalName =
        resp.plasmidName &&
        resp.plasmidName !== `Addgene_${resp.plasmidId}` &&
        (!parsed.name || parsed.name === 'Exported' || parsed.name.startsWith('addgene-plasmid'))
          ? resp.plasmidName
          : parsed.name || resp.plasmidName;

      // Addgene plasmids are typically circular unless explicitly marked linear in GenBank
      const topology: SequenceTopology =
        resp.format === 'genbank' ? parsed.topology : 'circular';

      setAddgenePreview({
        plasmidId: resp.plasmidId,
        addgeneUrl: resp.addgeneUrl,
        plasmidName: finalName,
        description: parsed.description || resp.description,
        format: resp.format,
        sourceFileUrl: resp.sourceFileUrl,
        candidates: resp.candidates?.length
          ? resp.candidates
          : addgenePreview?.candidates || [],
        parsed: {
          ...parsed,
          name: finalName,
          topology,
          description: parsed.description || resp.description,
        },
      });
    } catch (err: any) {
      const msg = err?.message || (isEn ? 'Failed to fetch from Addgene' : 'Addgene からの取得に失敗しました');
      const fallbackId = input.match(/(\d{2,8})/)?.[1];
      setAddgeneError({
        message: msg,
        url: fallbackId ? `https://www.addgene.org/${fallbackId}/sequences/` : undefined,
      });
      setAddgenePreview(null);
    } finally {
      setAddgeneLoading(false);
    }
  };

  const handleConfirmImportAddgene = async () => {
    if (!addgenePreview) return;
    const destFolder = importTargetFolder.trim();
    try {
      const { parsed, plasmidId, addgeneUrl, sourceFileUrl } = addgenePreview;
      await handleCreateSequence({
        name: parsed.name,
        description: parsed.description,
        seq_type: 'dna',
        topology: parsed.topology,
        sequence: parsed.sequence,
        folder: destFolder,
        tags: ['Addgene', ...(plasmidId ? [`#${plasmidId}`] : [])],
        annotations: parsed.annotations,
        primers: [],
        metadata: {
          source: 'addgene',
          addgeneId: plasmidId,
          addgeneUrl,
          sourceFileUrl,
        },
      });
      setShowImportModal(false);
      setAddgenePreview(null);
      setAddgeneInput('');
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to save sequence' : '保存に失敗しました'));
    }
  };

  const handleDeleteSequence = async (seq: BioSequence) => {
    if (
      !window.confirm(
        isEn ? `Delete sequence "${seq.name}"?` : `配列「${seq.name}」を削除しますか？`
      )
    )
      return;
    try {
      await api.delete(`/sequences/${seq.id}`);
      const remaining = sequences.filter(s => s.id !== seq.id);
      setSequences(remaining);
      if (activeId === seq.id) {
        setActiveId(remaining[0]?.id ?? null);
      }
      addToast('info', isEn ? `Deleted "${seq.name}"` : `「${seq.name}」を削除しました`);
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to delete' : '削除に失敗しました'));
    }
  };

  const handleDuplicateSequence = async (seq: BioSequence) => {
    try {
      const created = await api.post<BioSequence>(`/sequences/${seq.id}/duplicate`, {});
      setSequences(prev => [created, ...prev]);
      setActiveId(created.id);
      addToast('success', isEn ? `Duplicated "${created.name}"` : `「${created.name}」を複製しました`);
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to duplicate' : '複製に失敗しました'));
    }
  };

  const handleExportSequence = (format: 'genbank' | 'fasta') => {
    if (!activeSeq) return;
    const text =
      format === 'genbank' && activeSeq.seq_type === 'dna'
        ? exportToGenBank(activeSeq)
        : exportToFasta(activeSeq.name, activeSeq.description, activeSeq.sequence);
    const ext = format === 'genbank' && activeSeq.seq_type === 'dna' ? 'gb' : 'fasta';
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSeq.name.replace(/\s+/g, '_')}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 800);
  };

  const handleAddCustomEnzyme = (enz: RestrictionEnzyme) => {
    setCustomEnzymes(prev => {
      const next = [...prev.filter(e => e.name.toLowerCase() !== enz.name.toLowerCase()), enz];
      saveCustomRestrictionEnzymes(next);
      return next;
    });
  };

  const handleDeleteCustomEnzyme = (name: string) => {
    setCustomEnzymes(prev => {
      const next = prev.filter(e => e.name !== name);
      saveCustomRestrictionEnzymes(next);
      return next;
    });
    addToast(
      'info',
      isEn ? `Deleted custom enzyme "${name}"` : `カスタム酵素「${name}」を削除しました`
    );
  };

  const handleEditSelection = useCallback(
    async (operation: SequenceEditOperation, inputText?: string) => {
      if (!activeSeq || !selection) return;
      // Push undo snapshot before mutating
      setUndoStack(prev => [
        ...prev.slice(-19),
        {
          sequenceId: activeSeq.id,
          sequence: activeSeq.sequence,
          annotations: activeSeq.annotations,
          selection,
        },
      ]);

      const edited = editSequenceWithAnnotations({
        sequence: activeSeq.sequence,
        annotations: activeSeq.annotations,
        seqType: activeSeq.seq_type,
        operation,
        range: selection,
        inputText,
      });

      const unit = activeSeq.seq_type === 'protein' ? 'aa' : 'bp';
      const msg =
        operation === 'delete'
          ? isEn
            ? `Deleted ${Math.abs(edited.deltaLength).toLocaleString()} ${unit} (annotation coordinates auto-adjusted)`
            : `${Math.abs(edited.deltaLength).toLocaleString()} ${unit} を削除しました（アノテーション座標を自動更新）`
          : operation === 'replace'
          ? isEn
            ? `Replaced selection (${edited.deltaLength >= 0 ? '+' : ''}${edited.deltaLength} ${unit})`
            : `選択範囲を置換しました (${edited.deltaLength >= 0 ? '+' : ''}${edited.deltaLength} ${unit})`
          : isEn
          ? `Inserted ${edited.deltaLength.toLocaleString()} ${unit} (annotation coordinates auto-adjusted)`
          : `${edited.deltaLength.toLocaleString()} ${unit} を挿入しました（アノテーション座標を自動更新）`;

      setSelection(edited.nextSelection);
      await persistActiveUpdate(
        { sequence: edited.sequence, annotations: edited.annotations },
        msg
      );
    },
    [activeSeq, selection, persistActiveUpdate, isEn]
  );

  const canUndoActive = useMemo(
    () => Boolean(activeSeq && undoStack.length > 0 && undoStack[undoStack.length - 1]?.sequenceId === activeSeq.id),
    [activeSeq, undoStack]
  );

  const handleUndoSequenceEdit = useCallback(async () => {
    if (!activeSeq || undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1]!;
    if (last.sequenceId !== activeSeq.id) return;
    setUndoStack(prev => prev.slice(0, -1));
    setSelection(last.selection);
    await persistActiveUpdate(
      { sequence: last.sequence, annotations: last.annotations },
      isEn ? 'Undid last sequence edit' : '直前の配列編集を元に戻しました'
    );
  }, [activeSeq, undoStack, persistActiveUpdate, isEn]);

  const filteredLibrary = useMemo(() => {
    return sequences.filter(s => {
      if (libraryFilter !== 'all' && s.seq_type !== libraryFilter) return false;
      if (librarySearch.trim()) {
        const q = librarySearch.trim().toLowerCase();
        if (
          !s.name.toLowerCase().includes(q) &&
          !(s.description || '').toLowerCase().includes(q) &&
          !(s.folder || '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [sequences, libraryFilter, librarySearch]);

  const handleJumpSearch = (delta: number) => {
    if (searchMatches.length === 0) return;
    const nextIdx = (seqSearchIdx + delta + searchMatches.length) % searchMatches.length;
    setSeqSearchIdx(nextIdx);
    const m = searchMatches[nextIdx]!;
    setSelection({ start: m.start, end: m.end });
  };

  return (
    <div
      className="relative flex flex-col h-[calc(100vh-195px)] min-h-[680px] bg-[#0f141e] border border-white/10 rounded-2xl overflow-hidden shadow-2xl text-gray-100"
      onDragOver={e => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setGlobalFileDropHover(true);
        }
      }}
      onDragLeave={e => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setGlobalFileDropHover(false);
        }
      }}
      onDrop={e => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setGlobalFileDropHover(false);
          handleImportFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Global File Drag-and-Drop Overlay */}
      {globalFileDropHover && (
        <div className="absolute inset-0 z-40 bg-teal-950/80 backdrop-blur-sm border-2 border-dashed border-teal-400 rounded-2xl flex flex-col items-center justify-center gap-2 pointer-events-none">
          <FileUp className="w-10 h-10 text-teal-300" />
          <p className="text-sm font-bold text-white">
            {isEn
              ? 'Drop .gb / .gbk / .fasta files here to import'
              : 'ここに .gb / .gbk / .fasta ファイルをドロップしてインポート'}
          </p>
          <p className="text-xs text-teal-200">
            {isEn
              ? `Destination: ${activeFolderName ? `Project "${activeFolderName}"` : 'Imported folder'} (multi-file & multi-FASTA supported)`
              : `保存先: ${activeFolderName ? `プロジェクト「${activeFolderName}」` : 'Imported フォルダ'}（複数ファイル・マルチFASTA対応）`}
          </p>
        </div>
      )}
      {/* ─── TOP TOOLBAR ──────────────────────────────────────────────────── */}
      <div className="px-3.5 py-2.5 bg-[#161c28] border-b border-white/10 flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setLeftOpen(v => !v)}
            className={`p-1.5 rounded-lg border text-xs ${
              leftOpen
                ? 'bg-teal-500/20 border-teal-500/40 text-teal-300'
                : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
            }`}
            title={isEn ? 'Toggle sequence library' : '配列ライブラリ開閉'}
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <span className="p-1.5 rounded-lg bg-teal-500/20 border border-teal-400/30 text-teal-300">
            <Dna className="w-4 h-4" />
          </span>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-white truncate max-w-[260px]">
                {activeSeq ? activeSeq.name : 'DNA / Protein Viewer'}
              </span>
              {activeSeq && (
                <>
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full border ${
                      activeSeq.seq_type === 'dna'
                        ? 'bg-sky-500/15 text-sky-300 border-sky-400/30'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                    }`}
                  >
                    {activeSeq.seq_type === 'dna'
                      ? `${activeSeq.sequence.length.toLocaleString()} bp • ${
                          activeSeq.topology === 'circular' ? 'Circular' : 'Linear'
                        }`
                      : `${activeSeq.sequence.length.toLocaleString()} aa • Protein`}
                  </span>
                  {activeSeq.seq_type === 'dna' && (
                    <span className="text-[10px] font-mono text-gray-400">
                      GC {calcGcPercent(activeSeq.sequence)}%
                    </span>
                  )}
                  {activeSeq.metadata?.addgeneUrl && (
                    <a
                      href={String(activeSeq.metadata.addgeneUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-300 inline-flex items-center gap-0.5"
                      title={isEn ? 'Open original page on Addgene' : 'Addgene の元ページを開く'}
                    >
                      <span>Addgene{activeSeq.metadata.addgeneId ? ` #${activeSeq.metadata.addgeneId}` : ''}</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  )}
                </>
              )}
            </div>
            {activeSeq?.description && (
              <div className="text-[10.5px] text-gray-400 truncate max-w-[420px]">
                {activeSeq.description}
              </div>
            )}
          </div>
        </div>

        {/* Right Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setNewForm({
                name: '',
                description: '',
                seq_type: 'dna',
                topology: 'circular',
                folder: activeFolderName,
                sequence: '',
              });
              setShowNewModal(true);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isEn ? 'New Sequence' : '新規配列'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setImportTargetFolder(activeFolderName);
              setAddgeneError(null);
              setEnsemblSeed(null);
              setImportTab('addgene');
              setShowImportModal(true);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-sky-600/25 hover:bg-sky-600/35 border border-sky-400/40 text-xs text-sky-200 font-semibold flex items-center gap-1"
            title={
              isEn
                ? 'Import from Addgene URL, Ensembl / Ensembl Plants, or upload .gb / .gbk / .fasta files'
                : 'Addgene URL・Ensembl / Ensembl Plants から取得、または .gb / .gbk / .fasta ファイルをアップロード'
            }
          >
            <Upload className="w-3.5 h-3.5 text-sky-300" />
            <span>{isEn ? 'Addgene / Ensembl / File' : 'Addgene / Ensembl / 読込'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setImportTargetFolder(activeSeq?.folder || activeFolderName || '');
              setAddgeneError(null);
              setImportTab('ensembl');
              setEnsemblSeed({
                query: activeSeq?.metadata?.ensembl_gene_id ? String(activeSeq.metadata.ensembl_gene_id) : '',
                species: activeSeq?.metadata?.species ? String(activeSeq.metadata.species) : 'auto',
                autoOpenHomologs: true,
              });
              setShowImportModal(true);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/45 text-xs text-indigo-200 font-semibold flex items-center gap-1"
            title={
              isEn
                ? 'Search & batch-add orthologs, paralogs, and polyploid homoeologs via Ensembl Compara'
                : 'Ensembl Compara からオルソログ・パラログ・同祖遺伝子を検索して一括追加'
            }
          >
            <GitBranch className="w-3.5 h-3.5 text-indigo-300" />
            <span>{isEn ? 'Add Homologs' : 'ホモログ追加'}</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            multiple
            accept=".gb,.gbk,.genbank,.fa,.fasta,.fna,.faa,.seq,.txt"
            className="hidden"
            onChange={e => {
              if (e.target.files && e.target.files.length > 0) {
                handleImportFiles(e.target.files, importTargetFolder);
              }
              e.target.value = '';
            }}
          />

          {activeSeq && (
            <>
              <button
                type="button"
                onClick={() => {
                  const sub = selection
                    ? extractSubsequence(activeSeq.sequence, selection.start, selection.end, isCircular)
                    : activeSeq.sequence;
                  const lbl = selection
                    ? `${activeSeq.name} (${selection.start}..${selection.end})`
                    : activeSeq.name;
                  setBlastModal({
                    open: true,
                    sequence: sub,
                    seqType: activeSeq.seq_type,
                    program: activeSeq.seq_type === 'protein' ? 'blastp' : 'blastn',
                    label: lbl,
                  });
                }}
                className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/45 text-xs text-sky-200 font-semibold flex items-center gap-1"
                title={
                  isEn
                    ? 'Run NCBI BLAST (blastn / blastp / blastx) on selection or active sequence'
                    : '選択範囲（未選択時は配列全体）を NCBI BLAST (blastn / 翻訳blastp / blastx) で検索'
                }
              >
                <Search className="w-3.5 h-3.5 text-sky-300" />
                <span>NCBI BLAST</span>
              </button>

              {isDna && fullExonTranslation && (
                <button
                  type="button"
                  onClick={() =>
                    setBlastModal({
                      open: true,
                      sequence: fullExonTranslation.protein,
                      seqType: 'protein',
                      program: 'blastp',
                      label: `${activeSeq.name} · ${fullExonTranslation.summary}`,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/45 text-xs text-emerald-100 font-semibold flex items-center gap-1"
                  title={
                    isEn
                      ? `Send concatenated Exon/CDS translation (${fullExonTranslation.summary}) directly to NCBI BLASTp`
                      : `Exon/CDS の翻訳結果 (${fullExonTranslation.summary}) を連結してそのまま NCBI BLASTp へ送る`
                  }
                >
                  <Search className="w-3.5 h-3.5 text-emerald-300" />
                  <span>{isEn ? 'Exon→BLASTp' : 'Exon翻訳→BLASTp'}</span>
                </button>
              )}

              {isDna && (
                <button
                  type="button"
                  onClick={() =>
                    persistActiveUpdate(
                      { topology: isCircular ? 'linear' : 'circular' },
                      isCircular
                        ? isEn
                          ? 'Switched to linear DNA'
                          : '直鎖DNAへ切り替えました'
                        : isEn
                        ? 'Switched to circular plasmid'
                        : '環状プラスミドへ切り替えました'
                    )
                  }
                  className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-200 flex items-center gap-1"
                  title={isEn ? 'Toggle Linear / Circular topology' : '直鎖 / 環状プラスミド 切替'}
                >
                  {isCircular ? (
                    <Circle className="w-3.5 h-3.5 text-teal-400" />
                  ) : (
                    <Minus className="w-3.5 h-3.5 text-sky-400" />
                  )}
                  <span>
                    {isCircular ? (isEn ? 'Circular' : '環状') : isEn ? 'Linear' : '直鎖'}
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={!canUndoActive}
                onClick={handleUndoSequenceEdit}
                className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-35 border border-white/10 text-xs text-gray-200 flex items-center gap-1"
                title={isEn ? 'Undo last insert / replace / delete edit' : '直前の挿入・置換・削除を元に戻す'}
              >
                <Undo2 className="w-3.5 h-3.5 text-amber-300" />
                <span>{isEn ? 'Undo' : '元に戻す'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditNameDraft(activeSeq.name);
                  setEditDescDraft(activeSeq.description);
                  setEditFolderDraft(activeSeq.folder || '');
                  setEditSeqDraft(activeSeq.sequence);
                  setShowEditSeqModal(true);
                }}
                className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-200 flex items-center gap-1"
              >
                <Edit3 className="w-3.5 h-3.5 text-amber-300" />
                <span>{isEn ? 'Edit Full' : '全文編集'}</span>
              </button>

              {isDna && (
                <button
                  type="button"
                  onClick={() => handleExportSequence('genbank')}
                  className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-200 flex items-center gap-1"
                  title={isEn ? 'Download GenBank (.gb)' : 'GenBank (.gb) 形式でダウンロード'}
                >
                  <Download className="w-3.5 h-3.5 text-teal-400" />
                  <span>.gb</span>
                </button>
              )}
              {(isDna || Boolean(activeSeq.metadata?.ensembl_gene_id)) && (
                <button
                  type="button"
                  onClick={() => setShowGff3Modal(true)}
                  className="px-2 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-xs text-amber-200 font-semibold flex items-center gap-1"
                  title={
                    isEn
                      ? 'Create & save GFF3 gene annotation file (Genomic / Ensembl / Local coordinates)'
                      : 'GFF3 アノテーションファイルを作成・保存（ゲノム座標 / Ensembl公式 / ローカル座標対応）'
                  }
                >
                  <Download className="w-3.5 h-3.5 text-amber-400" />
                  <span>.gff3</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleExportSequence('fasta')}
                className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-200 flex items-center gap-1"
                title={isEn ? 'Download FASTA (.fasta)' : 'FASTA (.fasta) 形式でダウンロード'}
              >
                <Download className="w-3.5 h-3.5 text-sky-400" />
                <span>.fasta</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSeqAiModal(true)}
                className="px-2.5 py-1.5 rounded-lg bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/40 text-xs text-teal-200 font-semibold flex items-center gap-1"
                title={
                  isEn
                    ? 'Ask Gemini AI about primer optimization, cloning strategy, or construct design'
                    : 'Gemini AI にプライマー改善・クローニング戦略・コンストラクト構成を相談'
                }
              >
                <Sparkles className="w-3.5 h-3.5 text-teal-300" />
                <span>{isEn ? 'Ask Gemini' : 'Gemini相談'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setRightOpen(v => !v)}
            className={`p-1.5 rounded-lg border text-xs ${
              rightOpen
                ? 'bg-teal-500/20 border-teal-500/40 text-teal-300'
                : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
            }`}
            title={isEn ? 'Toggle tools panel' : 'ツールパネル開閉'}
          >
            <PanelRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* ─── MAIN 3-PANE WORKSPACE ────────────────────────────────────────── */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* LEFT PANE: Project Folder Explorer & Sequence Library */}
        {leftOpen && (
          <div className="w-[265px] flex-shrink-0 bg-[#121722] border-r border-white/10 flex flex-col min-h-0 p-2.5 gap-2">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={librarySearch}
                  onChange={e => setLibrarySearch(e.target.value)}
                  placeholder={isEn ? 'Search sequences & folders...' : '配列・フォルダを検索...'}
                  className="w-full bg-black/35 border border-white/10 rounded-lg pl-8 pr-2 py-1.5 text-xs text-white outline-none focus:border-teal-400"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingFolder(null);
                  setFolderForm({ name: '', color: '#14B8A6', description: '' });
                  setShowFolderModal(true);
                }}
                className="p-1.5 rounded-lg bg-teal-600/25 hover:bg-teal-600/40 border border-teal-400/40 text-teal-200 flex-shrink-0"
                title={isEn ? 'Create new project folder' : 'プロジェクトフォルダを新規作成'}
              >
                <FolderPlus className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 text-[10.5px]">
              {(['all', 'dna', 'protein'] as const).map(f => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setLibraryFilter(f)}
                  className={`py-1 rounded font-semibold ${
                    libraryFilter === f
                      ? 'bg-teal-600 text-white'
                      : 'bg-white/5 text-gray-400 hover:text-white'
                  }`}
                >
                  {f === 'all' ? (isEn ? 'All' : 'すべて') : f === 'dna' ? 'DNA' : 'Protein'}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-2 pr-0.5">
              {loading ? (
                <div className="text-center py-8 text-xs text-gray-500">
                  {isEn ? 'Loading...' : '読み込み中...'}
                </div>
              ) : sequences.length === 0 && folders.length === 0 ? (
                <div className="text-center py-8 px-2 text-xs text-gray-400 space-y-2.5">
                  <p>
                    {isEn
                      ? 'No project folders or sequences yet'
                      : 'プロジェクトフォルダや配列がまだありません'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFolder(null);
                      setFolderForm({ name: '', color: '#14B8A6', description: '' });
                      setShowFolderModal(true);
                    }}
                    className="w-full py-1.5 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-gray-100 font-semibold flex items-center justify-center gap-1"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-teal-300" />
                    <span>{isEn ? 'Create Project Folder' : 'プロジェクトフォルダを作成'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSamples}
                    className="w-full py-1.5 px-2.5 rounded-lg bg-teal-600/25 hover:bg-teal-600/35 border border-teal-400/40 text-teal-200 font-semibold flex items-center justify-center gap-1"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Add Sample Sequences' : 'サンプル配列を追加'}</span>
                  </button>
                </div>
              ) : (
                (() => {
                  const renderSeqCard = (seq: BioSequence) => (
                    <div
                      key={seq.id}
                      draggable
                      onDragStart={e => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(seq.id));
                        setDraggingSeqId(seq.id);
                      }}
                      onDragEnd={() => {
                        setDraggingSeqId(null);
                        setDragOverFolderKey(null);
                      }}
                      onClick={() => setActiveId(seq.id)}
                      className={`relative p-2 rounded-lg border cursor-pointer transition-all group ${
                        draggingSeqId === seq.id
                          ? 'opacity-40 border-dashed border-teal-400'
                          : activeId === seq.id
                          ? 'bg-teal-500/15 border-teal-400/50'
                          : 'bg-white/[0.03] border-white/5 hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span className="text-xs font-semibold text-gray-100 line-clamp-2 leading-snug">
                          {seq.name}
                        </span>
                        <div className="hidden group-hover:flex items-center gap-0.5 flex-shrink-0">
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setMovingSeqId(prev => (prev === seq.id ? null : seq.id));
                            }}
                            className="p-1 rounded hover:bg-teal-500/20 text-gray-400 hover:text-teal-300"
                            title={isEn ? 'Move to folder' : 'フォルダを移動'}
                          >
                            <FolderInput className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              handleDuplicateSequence(seq);
                            }}
                            className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white"
                            title={isEn ? 'Duplicate' : '複製'}
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              handleDeleteSequence(seq);
                            }}
                            className="p-1 rounded hover:bg-rose-500/20 text-gray-400 hover:text-rose-400"
                            title={isEn ? 'Delete' : '削除'}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 text-[10px] font-mono text-gray-400">
                        <span
                          className={`px-1 rounded ${
                            seq.seq_type === 'dna'
                              ? seq.topology === 'circular'
                                ? 'bg-teal-500/20 text-teal-300'
                                : 'bg-sky-500/20 text-sky-300'
                              : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {seq.seq_type === 'dna'
                            ? seq.topology === 'circular'
                              ? 'Plasmid'
                              : 'DNA'
                            : 'Protein'}
                        </span>
                        <span>
                          {seq.sequence.length.toLocaleString()}{' '}
                          {seq.seq_type === 'dna' ? 'bp' : 'aa'}
                        </span>
                        {seq.annotations.length > 0 && (
                          <span>• {seq.annotations.length} feat</span>
                        )}
                      </div>

                      {/* Quick Folder Move Popover */}
                      {movingSeqId === seq.id && (
                        <div
                          className="mt-1.5 p-1.5 rounded-lg bg-[#0d1320] border border-teal-400/40 space-y-1 text-[11px]"
                          onClick={e => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-between text-[10px] text-teal-300 px-1">
                            <span>{isEn ? 'Select destination folder' : '移動先フォルダを選択'}</span>
                            <button
                              type="button"
                              onClick={() => setMovingSeqId(null)}
                              className="text-gray-400 hover:text-white"
                            >
                              ×
                            </button>
                          </div>
                          {folders.map(fl => (
                            <button
                              key={fl.id}
                              type="button"
                              onClick={() => handleMoveSequenceToFolder(seq.id, fl.name)}
                              className={`w-full text-left px-2 py-1 rounded flex items-center gap-1.5 hover:bg-white/10 ${
                                seq.folder === fl.name ? 'bg-teal-500/20 text-teal-200 font-semibold' : 'text-gray-200'
                              }`}
                            >
                              <Folder className="w-3 h-3 flex-shrink-0" style={{ color: fl.color }} />
                              <span className="truncate">{fl.name}</span>
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => handleMoveSequenceToFolder(seq.id, '')}
                            className={`w-full text-left px-2 py-1 rounded hover:bg-white/10 ${
                              !seq.folder ? 'bg-white/10 text-white font-semibold' : 'text-gray-400'
                            }`}
                          >
                            {isEn ? 'Uncategorized (No folder)' : '未分類（フォルダなし）'}
                          </button>
                        </div>
                      )}
                    </div>
                  );

                  const folderNameSet = new Set(folders.map(f => f.name));
                  const uncategorizedSeqs = filteredLibrary.filter(
                    s => !s.folder || !folderNameSet.has(s.folder)
                  );
                  const isUncatOpen = expandedFolders.has('__uncategorized__');
                  const isUncatDragOver = dragOverFolderKey === '__uncategorized__';

                  return (
                    <>
                      {/* Project Folders */}
                      {folders.map(folder => {
                        const seqsInFolder = filteredLibrary.filter(s => s.folder === folder.name);
                        const isOpen = expandedFolders.has(folder.name);
                        const isDragOver = dragOverFolderKey === folder.name;
                        const isSelectedFolder = activeFolderName === folder.name;

                        // Hide empty non-matching folders during active text search
                        if (
                          librarySearch.trim() &&
                          seqsInFolder.length === 0 &&
                          !folder.name.toLowerCase().includes(librarySearch.trim().toLowerCase())
                        ) {
                          return null;
                        }

                        return (
                          <div
                            key={folder.id}
                            onDragOver={e => {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (dragOverFolderKey !== folder.name) setDragOverFolderKey(folder.name);
                            }}
                            onDragLeave={e => {
                              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                setDragOverFolderKey(prev => (prev === folder.name ? null : prev));
                              }
                            }}
                            onDrop={e => {
                              e.preventDefault();
                              setDragOverFolderKey(null);
                              const droppedId = draggingSeqId || Number(e.dataTransfer.getData('text/plain'));
                              if (droppedId) handleMoveSequenceToFolder(droppedId, folder.name);
                              setDraggingSeqId(null);
                            }}
                            className={`rounded-xl border transition-colors ${
                              isDragOver
                                ? 'bg-teal-500/20 border-teal-400 ring-1 ring-teal-400/50'
                                : isSelectedFolder
                                ? 'bg-white/[0.04] border-white/15'
                                : 'bg-white/[0.02] border-white/5'
                            }`}
                          >
                            {/* Folder Header */}
                            <div
                              onClick={() => {
                                toggleFolderExpand(folder.name);
                                setActiveFolderName(folder.name);
                              }}
                              className="px-2 py-1.5 flex items-center justify-between gap-1 cursor-pointer group select-none"
                              title={
                                folder.description ||
                                (isEn
                                  ? `Project folder: ${folder.name} (drag sequences here to move)`
                                  : `プロジェクトフォルダ: ${folder.name}（配列をドラッグして移動可）`)
                              }
                            >
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                {isOpen ? (
                                  <ChevronDown className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                                )}
                                {isOpen ? (
                                  <FolderOpen className="w-3.5 h-3.5 flex-shrink-0" style={{ color: folder.color }} />
                                ) : (
                                  <Folder className="w-3.5 h-3.5 flex-shrink-0" style={{ color: folder.color }} />
                                )}
                                <span className="text-xs font-bold text-gray-100 truncate">
                                  {folder.name}
                                </span>
                                <span className="text-[10px] font-mono text-gray-500 flex-shrink-0">
                                  ({seqsInFolder.length})
                                </span>
                              </div>

                              <div className="hidden group-hover:flex items-center gap-0.5 flex-shrink-0">
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    setActiveFolderName(folder.name);
                                    setNewForm({
                                      name: '',
                                      description: '',
                                      seq_type: 'dna',
                                      topology: 'circular',
                                      folder: folder.name,
                                      sequence: '',
                                    });
                                    setShowNewModal(true);
                                  }}
                                  className="p-0.5 rounded hover:bg-teal-500/25 text-gray-400 hover:text-teal-300"
                                  title={
                                    isEn
                                      ? `Create new sequence in "${folder.name}"`
                                      : `「${folder.name}」に新規配列を作成`
                                  }
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    setEditingFolder(folder);
                                    setFolderForm({
                                      name: folder.name,
                                      color: folder.color || '#14B8A6',
                                      description: folder.description || '',
                                    });
                                    setShowFolderModal(true);
                                  }}
                                  className="p-0.5 rounded hover:bg-white/10 text-gray-400 hover:text-white"
                                  title={isEn ? 'Rename / change color' : 'フォルダ名・色を変更'}
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    handleDeleteFolder(folder);
                                  }}
                                  className="p-0.5 rounded hover:bg-rose-500/20 text-gray-400 hover:text-rose-400"
                                  title={isEn ? 'Delete folder' : 'フォルダを削除'}
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            {/* Folder Contents */}
                            {isOpen && (
                              <div className="px-1.5 pb-1.5 space-y-1">
                                {seqsInFolder.length === 0 ? (
                                  <div className="py-2 px-2 text-center text-[10px] text-gray-500 border border-dashed border-white/10 rounded-lg">
                                    {isEn ? 'Drag sequences here to add' : '配列をドラッグして追加'}
                                  </div>
                                ) : (
                                  seqsInFolder.map(renderSeqCard)
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {/* Uncategorized Section */}
                      {(uncategorizedSeqs.length > 0 || draggingSeqId !== null) && (
                        <div
                          onDragOver={e => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (dragOverFolderKey !== '__uncategorized__') {
                              setDragOverFolderKey('__uncategorized__');
                            }
                          }}
                          onDragLeave={e => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                              setDragOverFolderKey(prev =>
                                prev === '__uncategorized__' ? null : prev
                              );
                            }
                          }}
                          onDrop={e => {
                            e.preventDefault();
                            setDragOverFolderKey(null);
                            const droppedId = draggingSeqId || Number(e.dataTransfer.getData('text/plain'));
                            if (droppedId) handleMoveSequenceToFolder(droppedId, '');
                            setDraggingSeqId(null);
                          }}
                          className={`rounded-xl border transition-colors ${
                            isUncatDragOver
                              ? 'bg-amber-500/15 border-amber-400/60'
                              : 'bg-white/[0.015] border-white/5'
                          }`}
                        >
                          <div
                            onClick={() => {
                              toggleFolderExpand('__uncategorized__');
                              setActiveFolderName('');
                            }}
                            className="px-2 py-1.5 flex items-center gap-1.5 cursor-pointer select-none text-gray-400 hover:text-gray-200"
                          >
                            {isUncatOpen ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                            <span className="text-[11px] font-semibold">
                              {isEn ? 'Uncategorized' : '未分類'}
                            </span>
                            <span className="text-[10px] font-mono text-gray-500">
                              ({uncategorizedSeqs.length})
                            </span>
                          </div>
                          {isUncatOpen && (
                            <div className="px-1.5 pb-1.5 space-y-1">
                              {uncategorizedSeqs.length === 0 ? (
                                <div className="py-1.5 text-center text-[10px] text-gray-500">
                                  {isEn
                                    ? 'Drop here to remove from folder'
                                    : 'ここにドロップしてフォルダから外す'}
                                </div>
                              ) : (
                                uncategorizedSeqs.map(renderSeqCard)
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  );
                })()
              )}
            </div>

            {sequences.length > 0 && (
              <button
                type="button"
                onClick={handleLoadSamples}
                className="py-1 px-2 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-[10.5px] text-gray-300 flex items-center justify-center gap-1"
              >
                <Sparkles className="w-3 h-3 text-amber-300" />
                <span>{isEn ? 'Add Sample Sequences' : 'サンプル配列を追加'}</span>
              </button>
            )}
          </div>
        )}

        {/* CENTER PANE: Map + Sequence Viewer */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0d1320]">
          {!activeSeq ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-teal-500/15 border border-teal-400/30 flex items-center justify-center text-teal-300">
                <Dna className="w-8 h-8" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h3 className="text-lg font-bold text-white">LabFlow DNA / Protein Viewer</h3>
                <p className="text-xs text-gray-400 leading-relaxed">
                  {isEn
                    ? 'Visualize linear DNA, circular plasmids, and protein sequences with annotations, primer design (two-way Inventory DB sync), BsaI/BbsI & custom restriction enzymes with virtual gel, Arabidopsis/Wheat codon optimization, and .ab1 Sanger trace alignment.'
                    : '直鎖DNA・環状プラスミド・タンパク質配列のマップ表示、アノテーション、プライマー設計（在庫DB双方向連携）、BsaI/BbsI・カスタム制限酵素＆バーチャルゲル、シロイヌナズナ・コムギ対応コドン最適化、.ab1サンガー波形照合まで一元管理できます。'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleLoadSamples}
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{isEn ? 'Try Sample Sequences' : 'サンプル配列で試す'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewModal(true)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isEn ? 'Create New Sequence' : '新規配列を作成'}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Center View Controls & In-Sequence Search */}
              <div className="px-3 py-1.5 bg-[#131a28] border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] flex-shrink-0">
                {/* Layout & Track Toggles */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex items-center bg-black/30 rounded-lg p-0.5 border border-white/10">
                    {(
                      [
                        { id: 'split', label: isEn ? 'Map + Seq' : 'マップ＋配列' },
                        { id: 'map', label: isEn ? 'Map' : 'マップ' },
                        { id: 'seq', label: isEn ? 'Seq' : '配列' },
                      ] as const
                    ).map(l => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => setCenterLayout(l.id)}
                        className={`px-2 py-0.5 rounded text-[10.5px] font-semibold ${
                          centerLayout === l.id
                            ? 'bg-teal-600 text-white'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>

                  {isDna && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowComplement(v => !v)}
                        className={`px-2 py-0.5 rounded border text-[10.5px] ${
                          showComplement
                            ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                            : 'bg-white/5 border-white/10 text-gray-400'
                        }`}
                      >
                        {isEn ? 'dsDNA' : '二本鎖'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowRestrictionSites(v => !v)}
                        className={`px-2 py-0.5 rounded border text-[10.5px] ${
                          showRestrictionSites
                            ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                            : 'bg-white/5 border-white/10 text-gray-400'
                        }`}
                      >
                        {isEn ? 'Enzymes' : '制限酵素'}
                      </button>
                      {showRestrictionSites && (
                        <button
                          type="button"
                          onClick={() => setUniqueCuttersOnly(v => !v)}
                          className={`px-2 py-0.5 rounded border text-[10.5px] ${
                            uniqueCuttersOnly
                              ? 'bg-teal-500/20 border-teal-400/40 text-teal-200'
                              : 'bg-white/5 border-white/10 text-gray-400'
                          }`}
                        >
                          {isEn ? 'Unique Only' : '1回切断のみ'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowPrimers(v => !v)}
                        className={`px-2 py-0.5 rounded border text-[10.5px] ${
                          showPrimers
                            ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                            : 'bg-white/5 border-white/10 text-gray-400'
                        }`}
                      >
                        {isEn ? 'Primers' : 'プライマー'}
                      </button>
                      <select
                        value={translationFrame}
                        onChange={e => setTranslationFrame(Number(e.target.value) as 0 | 1 | 2 | 3)}
                        className="bg-black/35 border border-white/10 rounded px-1.5 py-0.5 text-[10.5px] text-gray-200 outline-none"
                        title={isEn ? 'Amino acid translation track' : 'アミノ酸翻訳トラック表示'}
                      >
                        <option value={0} className="bg-[#161b22]">{isEn ? 'Trans: OFF' : '翻訳: OFF'}</option>
                        <option value={1} className="bg-[#161b22]">{isEn ? 'Trans: +1' : '翻訳: +1'}</option>
                        <option value={2} className="bg-[#161b22]">{isEn ? 'Trans: +2' : '翻訳: +2'}</option>
                        <option value={3} className="bg-[#161b22]">{isEn ? 'Trans: +3' : '翻訳: +3'}</option>
                      </select>
                    </>
                  )}
                </div>

                {/* In-sequence Search */}
                <div className="flex items-center gap-1">
                  <div className="relative">
                    <Search className="w-3 h-3 text-gray-500 absolute left-2 top-1.5" />
                    <input
                      type="text"
                      value={seqSearchQuery}
                      onChange={e => {
                        setSeqSearchQuery(e.target.value);
                        setSeqSearchIdx(0);
                      }}
                      placeholder={
                        seqSearchTranslated
                          ? isEn
                            ? 'Search translated AA (e.g., MVSKG)'
                            : '翻訳アミノ酸検索 (例: MVSKG)'
                          : isDna
                          ? isEn
                            ? 'Search seq/IUPAC (e.g., GGTCTC)'
                            : '配列/IUPAC検索 (例: GGTCTC)'
                          : isEn
                          ? 'Search motif...'
                          : 'モチーフ検索...'
                      }
                      className="w-44 bg-black/35 border border-white/10 rounded-lg pl-6 pr-2 py-1 text-[10.5px] font-mono text-white outline-none focus:border-teal-400"
                    />
                  </div>
                  {isDna && (
                    <button
                      type="button"
                      onClick={() => setSeqSearchTranslated(v => !v)}
                      className={`px-1.5 py-1 rounded border text-[10px] ${
                        seqSearchTranslated
                          ? 'bg-amber-500/25 border-amber-400/40 text-amber-200 font-bold'
                          : 'bg-white/5 border-white/10 text-gray-400'
                      }`}
                      title={isEn ? 'Search across 6-frame translated amino acids' : '6フレーム翻訳アミノ酸で検索'}
                    >
                      AA
                    </button>
                  )}
                  {seqSearchQuery.trim() && (
                    <div className="flex items-center gap-0.5 text-[10px] font-mono text-gray-300">
                      <span>
                        {searchMatches.length > 0
                          ? `${seqSearchIdx + 1}/${searchMatches.length}`
                          : isEn
                          ? '0 hits'
                          : '0件'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleJumpSearch(-1)}
                        className="p-0.5 rounded hover:bg-white/10"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleJumpSearch(1)}
                        className="p-0.5 rounded hover:bg-white/10"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Map + Sequence Canvas */}
              <div className="flex-1 flex flex-col min-h-0 p-2.5 gap-2.5 overflow-hidden">
                {(centerLayout === 'split' || centerLayout === 'map') && (
                  <div
                    className={
                      centerLayout === 'map'
                        ? 'flex-1 min-h-0'
                        : isCircular
                        ? 'h-[47%] min-h-[260px] flex-shrink-0'
                        : 'h-[36%] min-h-[200px] flex-shrink-0'
                    }
                  >
                    <PlasmidMapSvg
                      name={activeSeq.name}
                      length={activeSeq.sequence.length}
                      seqType={activeSeq.seq_type}
                      topology={activeSeq.topology}
                      annotations={activeSeq.annotations}
                      restrictionSites={restrictionSites}
                      primerHits={primerHits}
                      selection={selection}
                      showRestrictionSites={showRestrictionSites}
                      uniqueCuttersOnly={uniqueCuttersOnly}
                      showPrimers={showPrimers}
                      onSelectRange={range => setSelection(range)}
                    />
                  </div>
                )}

                {(centerLayout === 'split' || centerLayout === 'seq') && (
                  <div className="flex-1 min-h-0">
                    <SequenceGridView
                      sequence={activeSeq.sequence}
                      seqType={activeSeq.seq_type}
                      topology={activeSeq.topology}
                      annotations={activeSeq.annotations}
                      restrictionSites={restrictionSites}
                      primerHits={primerHits}
                      searchMatches={searchMatches}
                      selection={selection}
                      showComplement={showComplement}
                      translationFrame={translationFrame}
                      showRestrictionSites={showRestrictionSites}
                      uniqueCuttersOnly={uniqueCuttersOnly}
                      onSelectRange={setSelection}
                      onCreateAnnotationFromSelection={() => {
                        setRightOpen(true);
                        setPendingAnnotationOpen(n => n + 1);
                      }}
                      onCreateTranslationAnnotation={payload => {
                        if (!activeSeq || activeSeq.seq_type !== 'dna') return;
                        const nextAnn: SeqAnnotation = {
                          id: `ann_tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                          name:
                            payload.name.trim() ||
                            `Translation (${payload.strand === 1 ? 'Fwd' : 'Rev'} ${payload.start}..${payload.end})`,
                          type: 'translation',
                          start: Math.min(payload.start, payload.end),
                          end: Math.max(payload.start, payload.end),
                          strand: payload.strand,
                          color: payload.strand === 1 ? '#22C55E' : '#A855F7',
                          translationFrames: payload.frames.length > 0 ? payload.frames : [1, 2, 3],
                        };
                        persistActiveUpdate({ annotations: [...activeSeq.annotations, nextAnn] });
                        addToast(
                          'success',
                          isEn
                            ? `Added 3-frame translation annotation "${nextAnn.name}" (${payload.strand === 1 ? "5'→3'" : "3'→5'"} / Frames ${nextAnn.translationFrames?.join(',')})`
                            : `3枠翻訳アノテーション「${nextAnn.name}」を追加しました (${payload.strand === 1 ? "5'→3'" : "3'→5'"} / 枠 ${nextAnn.translationFrames?.join(',')})`
                        );
                      }}
                      onCreatePrimerFromSelection={strand => {
                        setRightOpen(true);
                        setPendingPrimerRequest({ strand, nonce: Date.now() });
                      }}
                      onEditSelection={handleEditSelection}
                      onTranslateSelectionToProtein={dnaSubseq => {
                        const prot = translateDna(dnaSubseq, 1).replace(/\*$/, '');
                        if (!prot) return;
                        handleCreateSequence({
                          name: `${activeSeq.name}_Protein_${selection?.start || 1}`,
                          description: `Translated from ${activeSeq.name} (${selection?.start}..${selection?.end})`,
                          seq_type: 'protein',
                          topology: 'linear',
                          sequence: prot,
                          folder: 'Proteins',
                          tags: ['Translated'],
                          annotations: [],
                          primers: [],
                          metadata: {},
                        });
                      }}
                      onRunBlast={payload =>
                        setBlastModal({
                          open: true,
                          sequence: payload.sequence,
                          seqType: payload.seqType,
                          program: payload.program,
                          label: `${activeSeq.name} ${payload.label}`,
                        })
                      }
                      onCopyText={(text, label) => {
                        navigator.clipboard?.writeText(text);
                        addToast(
                          'info',
                          isEn
                            ? `Copied ${label} (${text.length} chars)`
                            : `${label} (${text.length}文字) をコピーしました`
                        );
                      }}
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* RIGHT PANE: Tool Tabs */}
        {rightOpen && activeSeq && (
          <div className="w-[335px] xl:w-[360px] flex-shrink-0 min-h-0">
            <SequenceToolTabs
              activeTab={rightTab}
              onChangeTab={setRightTab}
              activeSeq={activeSeq}
              allSequences={sequences}
              selection={selection}
              restrictionSites={restrictionSites}
              customEnzymes={customEnzymes}
              onAddCustomEnzyme={handleAddCustomEnzyme}
              onDeleteCustomEnzyme={handleDeleteCustomEnzyme}
              primerHits={primerHits}
              inventoryPrimers={inventoryPrimers}
              inventoryDbs={inventoryDbs}
              selectedPrimerDbId={selectedPrimerDbId}
              onSelectPrimerDbId={setSelectedPrimerDbId}
              onReloadInventoryPrimers={id => loadInventoryPrimers(id)}
              onRefreshInventoryDbs={refreshInventoryDbs}
              onUpdateAnnotations={anns => persistActiveUpdate({ annotations: anns })}
              onUpdatePrimers={primers => persistActiveUpdate({ primers })}
              onCreateNewSequence={handleCreateSequence}
              onSelectRange={range => setSelection(range)}
              onRunBlast={payload =>
                setBlastModal({
                  open: true,
                  sequence: payload.sequence,
                  seqType: payload.seqType,
                  program: payload.program,
                  label: `${activeSeq.name} · ${payload.label}`,
                })
              }
              onNotify={(type, msg) => addToast(type, msg)}
              pendingAnnotationOpen={pendingAnnotationOpen}
              pendingPrimerRequest={pendingPrimerRequest}
            />
          </div>
        )}
      </div>

      {/* ─── MODAL: NEW SEQUENCE ──────────────────────────────────────────── */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowNewModal(false)}
        >
          <div
            className="w-full max-w-xl bg-[#161d2b] border border-white/15 rounded-2xl shadow-2xl overflow-hidden text-gray-100"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Dna className="w-4 h-4 text-teal-400" />
                {isEn ? 'Create New DNA / Protein Sequence' : '新規 DNA / タンパク質配列を作成'}
              </h3>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="p-1 rounded hover:bg-white/10 text-gray-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async e => {
                e.preventDefault();
                if (!newForm.name.trim()) {
                  addToast('warning', isEn ? 'Please enter a sequence name' : '配列名を入力してください');
                  return;
                }
                const cleaned =
                  newForm.seq_type === 'protein'
                    ? cleanProtein(newForm.sequence)
                    : cleanDna(newForm.sequence);
                if (!cleaned) {
                  addToast('warning', isEn ? 'Please enter a sequence' : '配列を入力してください');
                  return;
                }
                await handleCreateSequence({
                  name: newForm.name.trim(),
                  description: newForm.description.trim(),
                  seq_type: newForm.seq_type,
                  topology: newForm.seq_type === 'dna' ? newForm.topology : 'linear',
                  sequence: cleaned,
                  folder: newForm.folder.trim(),
                  tags: [],
                  annotations: [],
                  primers: [],
                  metadata: {},
                });
                setShowNewModal(false);
              }}
              className="p-5 space-y-3 text-xs"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-gray-400 block mb-1">{isEn ? 'Sequence Name *' : '配列名 *'}</label>
                  <input
                    type="text"
                    required
                    value={newForm.name}
                    onChange={e => setNewForm(prev => ({ ...prev, name: e.target.value }))}
                    placeholder={isEn ? 'e.g., pCAMBIA1300-AtACT2' : '例: pCAMBIA1300-AtACT2'}
                    className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-2 text-white outline-none focus:border-teal-400"
                  />
                </div>
                <div>
                  <label className="text-gray-400 block mb-1">{isEn ? 'Project Folder' : 'プロジェクトフォルダ'}</label>
                  <input
                    type="text"
                    list="seq-project-folder-list"
                    value={newForm.folder}
                    onChange={e => setNewForm(prev => ({ ...prev, folder: e.target.value }))}
                    placeholder={isEn ? 'Select existing or enter new project' : '既存選択または新規プロジェクト名'}
                    className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-2 text-white outline-none focus:border-teal-400"
                  />
                  <datalist id="seq-project-folder-list">
                    {folders.map(f => (
                      <option key={f.id} value={f.name} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-gray-400 block mb-1">{isEn ? 'Type' : '種別'}</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['dna', 'protein'] as const).map(st => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setNewForm(prev => ({ ...prev, seq_type: st }))}
                        className={`py-1.5 rounded-lg border font-semibold ${
                          newForm.seq_type === st
                            ? 'bg-teal-600 border-teal-400 text-white'
                            : 'bg-white/5 border-white/10 text-gray-300'
                        }`}
                      >
                        {st === 'dna' ? 'DNA' : 'Protein'}
                      </button>
                    ))}
                  </div>
                </div>
                {newForm.seq_type === 'dna' && (
                  <div>
                    <label className="text-gray-400 block mb-1">{isEn ? 'Topology' : '形状 (トポロジー)'}</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['circular', 'linear'] as const).map(tp => (
                        <button
                          key={tp}
                          type="button"
                          onClick={() => setNewForm(prev => ({ ...prev, topology: tp }))}
                          className={`py-1.5 rounded-lg border font-semibold ${
                            newForm.topology === tp
                              ? 'bg-sky-600 border-sky-400 text-white'
                              : 'bg-white/5 border-white/10 text-gray-300'
                          }`}
                        >
                          {tp === 'circular'
                            ? isEn
                              ? 'Circular (Plasmid)'
                              : '環状 (Plasmid)'
                            : isEn
                            ? 'Linear'
                            : '直鎖 (Linear)'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="text-gray-400 block mb-1">{isEn ? 'Description / Notes' : '説明・メモ'}</label>
                <input
                  type="text"
                  value={newForm.description}
                  onChange={e => setNewForm(prev => ({ ...prev, description: e.target.value }))}
                  placeholder={isEn ? 'Purpose, source, selection marker, etc.' : '用途・由来・選抜マーカー等'}
                  className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-1.5 text-white outline-none focus:border-teal-400"
                />
              </div>

              <div>
                <label className="text-gray-400 block mb-1">
                  {isEn
                    ? 'Sequence Data (spaces, line breaks, and numbers are stripped automatically) *'
                    : '配列データ（空白・改行・数字は自動除去されます）*'}
                </label>
                <textarea
                  rows={6}
                  required
                  value={newForm.sequence}
                  onChange={e => setNewForm(prev => ({ ...prev, sequence: e.target.value }))}
                  placeholder={
                    newForm.seq_type === 'dna'
                      ? 'ATGGTGAGCAAGGGCGAGGAG...'
                      : 'MVSKGEELFTGVVPILVELD...'
                  }
                  className="w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 font-mono text-xs text-teal-100 outline-none focus:border-teal-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-3.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300"
                >
                  {isEn ? 'Cancel' : 'キャンセル'}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold"
                >
                  {isEn ? 'Create & Open' : '作成して開く'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── MODAL: EDIT RAW SEQUENCE ─────────────────────────────────────── */}
      {showEditSeqModal && activeSeq && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowEditSeqModal(false)}
        >
          <div
            className="w-full max-w-2xl bg-[#161d2b] border border-white/15 rounded-2xl shadow-2xl overflow-hidden text-gray-100"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-bold text-sm">
                {isEn ? 'Edit Sequence & Details' : '配列・基本情報を編集'}
              </h3>
              <button
                type="button"
                onClick={() => setShowEditSeqModal(false)}
                className="p-1 rounded hover:bg-white/10 text-gray-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-gray-400 block mb-1">{isEn ? 'Sequence Name' : '配列名'}</label>
                  <input
                    type="text"
                    value={editNameDraft}
                    onChange={e => setEditNameDraft(e.target.value)}
                    className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-2 text-white outline-none focus:border-teal-400"
                  />
                </div>
                <div>
                  <label className="text-gray-400 block mb-1">{isEn ? 'Project Folder' : 'プロジェクトフォルダ'}</label>
                  <input
                    type="text"
                    list="seq-project-folder-list-edit"
                    value={editFolderDraft}
                    onChange={e => setEditFolderDraft(e.target.value)}
                    placeholder={isEn ? 'Leave empty for Uncategorized or enter folder name' : '未分類（空欄）またはフォルダ名'}
                    className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-2 text-white outline-none focus:border-teal-400"
                  />
                  <datalist id="seq-project-folder-list-edit">
                    {folders.map(f => (
                      <option key={f.id} value={f.name} />
                    ))}
                  </datalist>
                </div>
              </div>
              <div>
                <label className="text-gray-400 block mb-1">{isEn ? 'Description' : '説明'}</label>
                <input
                  type="text"
                  value={editDescDraft}
                  onChange={e => setEditDescDraft(e.target.value)}
                  className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-1.5 text-white outline-none focus:border-teal-400"
                />
              </div>
              <div>
                <label className="text-gray-400 block mb-1">
                  {isEn ? 'Sequence' : '配列'} ({activeSeq.seq_type === 'dna' ? 'DNA' : 'Protein'})
                </label>
                <textarea
                  rows={10}
                  value={editSeqDraft}
                  onChange={e => setEditSeqDraft(e.target.value)}
                  className="w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 font-mono text-xs text-teal-100 outline-none focus:border-teal-400"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditSeqModal(false)}
                  className="px-3.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300"
                >
                  {isEn ? 'Cancel' : 'キャンセル'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    const cleaned =
                      activeSeq.seq_type === 'protein'
                        ? cleanProtein(editSeqDraft)
                        : cleanDna(editSeqDraft);
                    await persistActiveUpdate(
                      {
                        name: editNameDraft.trim() || activeSeq.name,
                        description: editDescDraft,
                        folder: editFolderDraft.trim(),
                        sequence: cleaned,
                      },
                      isEn ? 'Sequence saved' : '配列を保存しました'
                    );
                    if (editFolderDraft.trim()) await loadFolders();
                    setShowEditSeqModal(false);
                  }}
                  className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold flex items-center gap-1"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? (isEn ? 'Saving...' : '保存中...') : isEn ? 'Save' : '保存'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* ─── MODAL: IMPORT (ADDGENE URL & .GB / .FASTA FILE UPLOAD) ──────── */}
      {showImportModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            setShowImportModal(false);
            setEnsemblSeed(null);
          }}
        >
          <div
            className={`w-full ${importTab === 'ensembl' ? 'max-w-2xl' : 'max-w-xl'} bg-[#161d2b] border border-white/15 rounded-2xl shadow-2xl overflow-hidden text-gray-100`}
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Upload className="w-4 h-4 text-sky-400" />
                {isEn ? 'Import Plasmid / Sequence' : 'プラスミド・配列インポート'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowImportModal(false);
                  setEnsemblSeed(null);
                }}
                className="p-1 rounded hover:bg-white/10 text-gray-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="grid grid-cols-3 p-2 gap-1.5 bg-black/25 border-b border-white/10 text-xs">
              <button
                type="button"
                onClick={() => setImportTab('addgene')}
                className={`py-2 px-1.5 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  importTab === 'addgene'
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/5 text-gray-400 hover:text-white'
                }`}
              >
                <Globe className="w-3.5 h-3.5 flex-shrink-0" />
                <span className="truncate">{isEn ? 'Addgene URL / ID' : 'Addgene URL / ID'}</span>
              </button>
              <button
                type="button"
                onClick={() => setImportTab('ensembl')}
                className={`py-2 px-1.5 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  importTab === 'ensembl'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white/5 text-gray-400 hover:text-white'
                }`}
              >
                <Database className="w-3.5 h-3.5 flex-shrink-0" />
                <span className="truncate">{isEn ? 'Ensembl / Plants' : 'Ensembl / 植物DB'}</span>
              </button>
              <button
                type="button"
                onClick={() => setImportTab('file')}
                className={`py-2 px-1.5 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  importTab === 'file'
                    ? 'bg-teal-600 text-white'
                    : 'bg-white/5 text-gray-400 hover:text-white'
                }`}
              >
                <FileUp className="w-3.5 h-3.5 flex-shrink-0" />
                <span className="truncate">{isEn ? '.gb / .fasta File' : '.gb / .fasta読込'}</span>
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto custom-scrollbar">
              {/* Target Project Folder Selector (shared) */}
              <div>
                <label className="text-gray-400 block mb-1">
                  {isEn ? 'Destination Project Folder' : '保存先プロジェクトフォルダ'}
                </label>
                <input
                  type="text"
                  list="import-project-folder-list"
                  value={importTargetFolder}
                  onChange={e => setImportTargetFolder(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Leave blank for Uncategorized, or enter existing/new project name'
                      : '空欄で未分類、または既存／新規プロジェクト名を入力'
                  }
                  className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-1.5 text-white outline-none focus:border-teal-400"
                />
                <datalist id="import-project-folder-list">
                  {folders.map(f => (
                    <option key={f.id} value={f.name} />
                  ))}
                </datalist>
              </div>

              {importTab === 'ensembl' ? (
                <EnsemblImportPanel
                  targetFolder={importTargetFolder.trim()}
                  initialQuery={ensemblSeed?.query}
                  initialSpecies={ensemblSeed?.species}
                  autoOpenHomologs={ensemblSeed?.autoOpenHomologs}
                  onImportSequence={async (payload, options) => {
                    await handleCreateSequence(payload);
                    if (!options?.keepOpen) {
                      setShowImportModal(false);
                      setEnsemblSeed(null);
                    }
                  }}
                  onNotify={(type, msg) => addToast(type, msg)}
                />
              ) : importTab === 'addgene' ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-gray-400 block mb-1">
                      {isEn
                        ? 'Addgene Plasmid URL or ID (e.g., https://www.addgene.org/50005/ or 50005)'
                        : 'Addgene プラスミド URL または ID（例: https://www.addgene.org/50005/ や 50005）'}
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={addgeneInput}
                        onChange={e => setAddgeneInput(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleFetchAddgene();
                          }
                        }}
                        placeholder={
                          isEn
                            ? 'https://www.addgene.org/50005/ or 50005'
                            : 'https://www.addgene.org/50005/ または 50005'
                        }
                        className="flex-1 bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-white font-mono text-xs outline-none focus:border-sky-400"
                      />
                      <button
                        type="button"
                        disabled={addgeneLoading}
                        onClick={() => handleFetchAddgene()}
                        className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {addgeneLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Globe className="w-3.5 h-3.5" />
                        )}
                        <span>{addgeneLoading ? (isEn ? 'Fetching...' : '取得中...') : isEn ? 'Fetch' : '取得'}</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-2 mt-1.5 text-[10.5px] text-gray-400">
                      <span>{isEn ? 'Examples:' : 'クイック例:'}</span>
                      {[
                        { id: '50005', label: 'pUC19 (#50005)' },
                        { id: '52961', label: 'lentiCRISPR v2 (#52961)' },
                        { id: '48138', label: 'pSpCas9(BB)-2A-GFP (#48138)' },
                      ].map(ex => (
                        <button
                          key={ex.id}
                          type="button"
                          onClick={() => setAddgeneInput(`https://www.addgene.org/${ex.id}/`)}
                          className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-sky-500/20 border border-white/10 text-sky-300"
                        >
                          {ex.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Error / Manual Fallback Notice */}
                  {addgeneError && (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/35 text-amber-200 space-y-2">
                      <p className="leading-relaxed">{addgeneError.message}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        {addgeneError.url && (
                          <a
                            href={addgeneError.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <span>{isEn ? 'Open Addgene Page' : 'Addgene ページを開く'}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setImportTab('file')}
                          className="px-2.5 py-1 rounded-lg bg-teal-600/30 hover:bg-teal-600/50 border border-teal-400/40 text-teal-100 text-[11px] font-semibold"
                        >
                          {isEn ? 'Switch to .gb / .fasta Upload →' : '.gb / .fasta アップロードへ切替 →'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Fetched Plasmid Preview */}
                  {addgenePreview && (
                    <div className="p-3.5 rounded-xl bg-teal-950/40 border border-teal-400/40 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm text-white">
                            {addgenePreview.parsed.name}
                          </div>
                          <div className="text-[11px] text-gray-300 mt-0.5">
                            {addgenePreview.parsed.description}
                          </div>
                        </div>
                        <a
                          href={addgenePreview.addgeneUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[10.5px] text-sky-300 hover:underline flex items-center gap-0.5 flex-shrink-0"
                        >
                          Addgene ↗
                        </a>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                        <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-200 border border-sky-400/30">
                          {addgenePreview.parsed.sequence.length.toLocaleString()} bp
                        </span>
                        <span className="px-2 py-0.5 rounded bg-teal-500/20 text-teal-200 border border-teal-400/30">
                          {addgenePreview.parsed.topology === 'circular' ? 'Circular Plasmid' : 'Linear DNA'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/30">
                          {isEn
                            ? `${addgenePreview.parsed.annotations.length} annotations`
                            : `アノテーション ${addgenePreview.parsed.annotations.length} 件`}
                        </span>
                        <span className="text-gray-400 uppercase">{addgenePreview.format}</span>
                      </div>

                      {/* Switch between multiple available sequences on Addgene */}
                      {addgenePreview.candidates.length > 1 && (
                        <div>
                          <label className="text-[10.5px] text-gray-400 block mb-1">
                            {isEn
                              ? `Detected sequence versions (${addgenePreview.candidates.length}):`
                              : `検出された配列バージョン (${addgenePreview.candidates.length}件):`}
                          </label>
                          <select
                            value={addgenePreview.sourceFileUrl}
                            onChange={e => handleFetchAddgene(e.target.value)}
                            className="w-full bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white outline-none"
                          >
                            {addgenePreview.candidates.map(c => (
                              <option key={c.url} value={c.url} className="bg-[#161b22]">
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setAddgenePreview(null)}
                          className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300"
                        >
                          {isEn ? 'Reset' : 'やり直す'}
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmImportAddgene}
                          className="px-4 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold"
                        >
                          {isEn ? 'Import to Library & Open' : 'ライブラリへインポートして開く'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Drag & Drop File Upload Zone */}
                  <div
                    onDragOver={e => {
                      e.preventDefault();
                      setFileDropHover(true);
                    }}
                    onDragLeave={() => setFileDropHover(false)}
                    onDrop={e => {
                      e.preventDefault();
                      setFileDropHover(false);
                      if (e.dataTransfer.files?.length) {
                        handleImportFiles(e.dataTransfer.files, importTargetFolder);
                      }
                    }}
                    onClick={() => importInputRef.current?.click()}
                    className={`p-6 rounded-xl border-2 border-dashed cursor-pointer text-center transition-colors space-y-2 ${
                      fileDropHover
                        ? 'bg-teal-500/20 border-teal-400'
                        : 'bg-black/25 border-white/15 hover:border-teal-400/60 hover:bg-white/[0.04]'
                    }`}
                  >
                    <FileUp className="w-8 h-8 text-teal-400 mx-auto" />
                    <div className="font-semibold text-gray-100">
                      {isEn
                        ? 'Drag & drop .gb / .gbk / .fasta / .fa files, or click to select'
                        : '.gb / .gbk / .fasta / .fa ファイルをドラッグ＆ドロップ、またはクリックして選択'}
                    </div>
                    <div className="text-[10.5px] text-gray-400">
                      {isEn
                        ? 'Supports batch multi-file upload, multi-FASTA, and Addgene/SnapGene GenBank (auto-imports annotations)'
                        : '複数ファイル一括アップロード・マルチFASTA・Addgene/SnapGene GenBank（アノテーション自動読込）対応'}
                    </div>
                  </div>

                  {/* Direct Paste Area */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] text-gray-400 block">
                      {isEn
                        ? 'Or paste GenBank / FASTA text directly:'
                        : 'または GenBank / FASTA テキストを直接貼り付け:'}
                    </label>
                    <textarea
                      rows={5}
                      value={pasteImportText}
                      onChange={e => setPasteImportText(e.target.value)}
                      placeholder={
                        isEn
                          ? `LOCUS ... or\n>Plasmid_1\nATGGTGAGCAAGGGCGAGGAG...`
                          : `LOCUS ... または\n>Plasmid_1\nATGGTGAGCAAGGGCGAGGAG...`
                      }
                      className="w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 font-mono text-[11px] text-teal-100 outline-none focus:border-teal-400"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={!pasteImportText.trim()}
                        onClick={handleImportPastedText}
                        className="px-4 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white font-semibold"
                      >
                        {isEn ? 'Import Pasted Text' : '貼り付けテキストをインポート'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ─── MODAL: GEMINI AI SEQUENCE ADVISOR ────────────────────────────── */}
      {activeSeq && (
        <GeminiAssistModal
          isOpen={showSeqAiModal}
          onClose={() => setShowSeqAiModal(false)}
          mode="sequence"
          sequenceName={activeSeq.name}
          sequenceContext={{
            name: activeSeq.name,
            description: activeSeq.description,
            seq_type: activeSeq.seq_type,
            topology: activeSeq.topology,
            length: activeSeq.sequence.length,
            gc_percent: activeSeq.seq_type === 'dna' ? calcGcPercent(activeSeq.sequence) : undefined,
            annotations: activeSeq.annotations.slice(0, 40).map(a => ({
              name: a.name,
              type: a.type,
              start: a.start,
              end: a.end,
              strand: a.strand,
            })),
            primers: activeSeq.primers.slice(0, 20).map(p => ({
              name: p.name,
              strand: p.strand,
              sequence: p.sequence,
              tm: p.tm,
              gc: p.gc,
            })),
            key_restriction_sites: restrictionSites
              .filter(s => s.enzyme.isTypeIIS || s.cutCount === 1)
              .slice(0, 35)
              .map(s => `${s.enzyme.name}@${s.position}(cuts:${s.cutCount})`),
            selected_range: selection || undefined,
          }}
          onNotify={(type, msg) => addToast(type, msg)}
        />
      )}

      {/* ─── MODAL: CREATE / EDIT PROJECT FOLDER ──────────────────────────── */}
      {showFolderModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowFolderModal(false)}
        >
          <div
            className="w-full max-w-md bg-[#161d2b] border border-white/15 rounded-2xl shadow-2xl overflow-hidden text-gray-100"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <FolderPlus className="w-4 h-4 text-teal-400" />
                {editingFolder
                  ? isEn
                    ? 'Edit Project Folder'
                    : 'プロジェクトフォルダを編集'
                  : isEn
                  ? 'New Project Folder'
                  : '新規プロジェクトフォルダ'}
              </h3>
              <button
                type="button"
                onClick={() => setShowFolderModal(false)}
                className="p-1 rounded hover:bg-white/10 text-gray-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveFolderModal} className="p-5 space-y-3 text-xs">
              <div>
                <label className="text-gray-400 block mb-1">
                  {isEn ? 'Project Name *' : 'プロジェクト名 *'}
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={folderForm.name}
                  onChange={e => setFolderForm(prev => ({ ...prev, name: e.target.value }))}
                  placeholder={
                    isEn
                      ? 'e.g., Wheat_CRISPR / Arabidopsis_FT / RNAi_Vectors'
                      : '例: Wheat_CRISPR / Arabidopsis_FT / RNAi_Vectors'
                  }
                  className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-2 text-white outline-none focus:border-teal-400"
                />
              </div>
              <div>
                <label className="text-gray-400 block mb-1">
                  {isEn ? 'Folder Color' : 'フォルダカラー'}
                </label>
                <div className="flex items-center gap-2">
                  {FOLDER_COLORS.map(hex => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setFolderForm(prev => ({ ...prev, color: hex }))}
                      className={`w-6 h-6 rounded-full border-2 transition-transform ${
                        folderForm.color === hex ? 'border-white scale-110' : 'border-transparent opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
              <div>
                <label className="text-gray-400 block mb-1">
                  {isEn ? 'Notes / Description (optional)' : 'メモ / 説明（任意）'}
                </label>
                <input
                  type="text"
                  value={folderForm.description}
                  onChange={e => setFolderForm(prev => ({ ...prev, description: e.target.value }))}
                  placeholder={
                    isEn ? 'Project summary, target gene, etc.' : 'プロジェクト概要・対象遺伝子など'
                  }
                  className="w-full bg-black/35 border border-white/15 rounded-lg px-3 py-1.5 text-white outline-none focus:border-teal-400"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFolderModal(false)}
                  className="px-3.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300"
                >
                  {isEn ? 'Cancel' : 'キャンセル'}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold"
                >
                  {editingFolder ? (isEn ? 'Update' : '更新') : isEn ? 'Create' : '作成'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── MODAL: NCBI BLAST (blastn / blastp / blastx) ─────────────────── */}
      <NcbiBlastModal
        isOpen={blastModal.open}
        onClose={() => setBlastModal(prev => ({ ...prev, open: false }))}
        initialSequence={blastModal.sequence}
        initialSeqType={blastModal.seqType}
        initialProgram={blastModal.program}
        initialLabel={blastModal.label}
        onNotify={(type, msg) => addToast(type, msg)}
      />

      {/* ─── MODAL: GFF3 Annotation Export ────────────────────────────────── */}
      <Gff3ExportModal
        open={showGff3Modal}
        onClose={() => setShowGff3Modal(false)}
        sequence={activeSeq}
        onNotify={(type, msg) => addToast(type, msg)}
      />
    </div>
  );
}
