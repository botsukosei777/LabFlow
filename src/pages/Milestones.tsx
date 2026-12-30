import React, { useState, useEffect, useContext, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Target, Plus, Trash2, Edit, ChevronDown, ChevronUp, CheckCircle2,
  MinusCircle, Share2, Download, RefreshCw, Unlink, Flame, Zap, Clock,
  Lightbulb, ArrowUp, ArrowDown, Layers, ListFilter, Search,
  ChevronRight, Tag, HelpCircle, BookOpen, ExternalLink, FileText, GripVertical
} from 'lucide-react';
import { api } from '../api/client';
import { supabasePost, supabaseDelete } from '../api/supabaseClient';
import { ToastContext } from '../App';
import type { Milestone, MilestoneItem, MilestoneSubItem, PriorityTier, LiteratureItem } from '../types';
import { ShareModal } from '../components/ShareModal';
import { ImportModal } from '../components/ImportModal';
import { LiteratureTaskModal } from '../components/milestones/LiteratureTaskModal';
import DateInput from '../components/DateInput';

export const PRIORITY_ORDER: PriorityTier[] = ['NOW', 'NEXT', 'LATER', 'IDEAS'];

export const PRIORITY_CONFIG: Record<PriorityTier, {
  label: string;
  subLabelKey: string;
  color: string;
  badgeClass: string;
  bgTint: string;
  borderColor: string;
  accent: string;
  icon: React.ComponentType<{ size?: number; className?: string; style?: React.CSSProperties }>;
  descriptionKey: string;
}> = {
  NOW: {
    label: 'NOW',
    subLabelKey: 'milestones.priorityNowDesc',
    color: '#EF4444',
    badgeClass: 'badge-danger',
    bgTint: 'rgba(239, 68, 68, 0.08)',
    borderColor: 'rgba(239, 68, 68, 0.35)',
    accent: '#EF4444',
    icon: Flame,
    descriptionKey: 'milestones.priorityNowDesc'
  },
  NEXT: {
    label: 'NEXT',
    subLabelKey: 'milestones.priorityNextDesc',
    color: '#F59E0B',
    badgeClass: 'badge-warning',
    bgTint: 'rgba(245, 158, 11, 0.08)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
    accent: '#F59E0B',
    icon: Zap,
    descriptionKey: 'milestones.priorityNextDesc'
  },
  LATER: {
    label: 'LATER',
    subLabelKey: 'milestones.priorityLaterDesc',
    color: '#3B82F6',
    badgeClass: 'badge-info',
    bgTint: 'rgba(59, 130, 246, 0.08)',
    borderColor: 'rgba(59, 130, 246, 0.35)',
    accent: '#3B82F6',
    icon: Clock,
    descriptionKey: 'milestones.priorityLaterDesc'
  },
  IDEAS: {
    label: 'IDEAS',
    subLabelKey: 'milestones.priorityIdeasDesc',
    color: '#8B5CF6',
    badgeClass: 'badge-primary',
    bgTint: 'rgba(139, 92, 246, 0.08)',
    borderColor: 'rgba(139, 92, 246, 0.35)',
    accent: '#8B5CF6',
    icon: Lightbulb,
    descriptionKey: 'milestones.priorityIdeasDesc'
  }
};

export function getPromotedTier(current: PriorityTier = 'NEXT'): PriorityTier {
  switch (current) {
    case 'IDEAS': return 'LATER';
    case 'LATER': return 'NEXT';
    case 'NEXT': return 'NOW';
    case 'NOW': return 'NOW';
    default: return 'NEXT';
  }
}

export function getDemotedTier(current: PriorityTier = 'NEXT'): PriorityTier {
  switch (current) {
    case 'NOW': return 'NEXT';
    case 'NEXT': return 'LATER';
    case 'LATER': return 'IDEAS';
    case 'IDEAS': return 'IDEAS';
    default: return 'NEXT';
  }
}

export default function Milestones() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const { addToast } = useContext(ToastContext);

  const [searchParams] = useSearchParams();
  const targetIdParam = searchParams.get('id') || searchParams.get('milestoneId');
  const targetItemIdParam = searchParams.get('itemId') || searchParams.get('taskId');
  const targetSubItemIdParam = searchParams.get('subItemId') || searchParams.get('subtaskId');
  const [highlightedMsId, setHighlightedMsId] = useState<number | null>(null);
  const [highlightedItemId, setHighlightedItemId] = useState<number | null>(null);
  const [highlightedSubItemId, setHighlightedSubItemId] = useState<number | null>(null);

  // View state
  const [viewMode, setViewMode] = useState<'tree' | 'milestones'>('tree');
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);

  // Search & Filter state for Priority Tree
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMilestoneId, setFilterMilestoneId] = useState<number | 'all' | 'standalone'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'completed'>('all');

  // Milestone Modal
  const [showModal, setShowModal] = useState(false);
  const [editingMs, setEditingMs] = useState<Milestone | null>(null);
  const [msForm, setMsForm] = useState({ name: '', description: '', deadline: '' });

  // Item Modal
  const [showItemModal, setShowItemModal] = useState(false);
  const [currentMsId, setCurrentMsId] = useState<number | 'standalone' | null>(null);
  const [editingItem, setEditingItem] = useState<MilestoneItem | null>(null);
  const [itemForm, setItemForm] = useState({
    name: '',
    data_type: 'qualitative' as const,
    target_count: 3,
    current_count: 0,
    unit: '',
    priority: 'NEXT' as PriorityTier,
    milestone_id: 'standalone' as number | 'standalone',
    literature_id: null as number | null,
    literature_title: ''
  });

  // SubItem Modal
  const [showSubItemModal, setShowSubItemModal] = useState(false);
  const [currentParentItemId, setCurrentParentItemId] = useState<number | null>(null);
  const [editingSubItem, setEditingSubItem] = useState<MilestoneSubItem | null>(null);
  const [subItemForm, setSubItemForm] = useState({
    name: '',
    data_type: 'qualitative' as const,
    target_count: 1,
    current_count: 0,
    unit: '',
    priority: 'NEXT' as PriorityTier,
    literature_id: null as number | null,
    literature_title: ''
  });

  // Literature Task Modal
  const [showLiteratureModal, setShowLiteratureModal] = useState(false);
  const [litModalDefaultMilestoneId, setLitModalDefaultMilestoneId] = useState<number | 'standalone'>('standalone');
  const [litModalDefaultPriority, setLitModalDefaultPriority] = useState<PriorityTier>('NEXT');
  const [literaturesList, setLiteraturesList] = useState<LiteratureItem[]>([]);

  // UI state
  const [expandedMs, setExpandedMs] = useState<Set<number>>(new Set());
  const [shareTarget, setShareTarget] = useState<{ id: number; name: string } | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [activePriorityMenu, setActivePriorityMenu] = useState<{ id: string; type: 'item' | 'subitem' } | null>(null);

  // Priority Tree compact block expand & drag-and-drop state
  const [expandedTreeKeys, setExpandedTreeKeys] = useState<Set<string>>(new Set());
  const [draggedBlock, setDraggedBlock] = useState<{
    type: 'item' | 'subitem';
    id: number;
    sourceTier: PriorityTier;
    name: string;
  } | null>(null);
  const [dragOverTier, setDragOverTier] = useState<PriorityTier | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<{
    type: 'item' | 'subitem';
    id: number;
    position: 'before' | 'after';
  } | null>(null);
  const [justDroppedKey, setJustDroppedKey] = useState<string | null>(null);

  // Build an elevated, high-contrast custom HTML5 drag preview (padded so shadow & slight lift tilt aren't clipped)
  const attachElevatedDragGhost = (
    e: React.DragEvent<HTMLElement>,
    opts: { title: string; tierLabel: string; accent: string; isSubtask?: boolean }
  ) => {
    try {
      const sourceWidth = Math.max(210, Math.min(310, e.currentTarget.getBoundingClientRect().width || 250));
      const pad = 28;
      const wrapper = document.createElement('div');
      wrapper.style.position = 'fixed';
      wrapper.style.top = '-9999px';
      wrapper.style.left = '-9999px';
      wrapper.style.padding = `${pad}px`;
      wrapper.style.pointerEvents = 'none';
      wrapper.style.zIndex = '99999';

      const rootStyles = getComputedStyle(document.documentElement);
      const surfaceBg = rootStyles.getPropertyValue('--bg-surface').trim() || '#182235';
      const primaryText = rootStyles.getPropertyValue('--text-primary').trim() || '#F8FAFC';

      const card = document.createElement('div');
      card.style.width = `${sourceWidth}px`;
      card.style.display = 'flex';
      card.style.alignItems = 'center';
      card.style.gap = '8px';
      card.style.padding = '10px 12px';
      card.style.borderRadius = '10px';
      card.style.background = surfaceBg;
      card.style.color = primaryText;
      card.style.border = `1.5px solid ${opts.accent}`;
      card.style.borderLeft = `4px solid ${opts.accent}`;
      card.style.transform = 'rotate(-1.2deg) scale(1.03)';
      card.style.boxShadow = `0 22px 44px -8px rgba(0, 0, 0, 0.62), 0 8px 20px -4px ${opts.accent}66, 0 0 0 1px ${opts.accent}88`;
      card.style.fontFamily = 'inherit';

      const grip = document.createElement('span');
      grip.textContent = '⋮⋮';
      grip.style.color = opts.accent;
      grip.style.fontWeight = '700';
      grip.style.fontSize = '13px';
      grip.style.lineHeight = '1';
      grip.style.flexShrink = '0';

      const titleEl = document.createElement('span');
      titleEl.textContent = opts.title;
      titleEl.style.flex = '1';
      titleEl.style.minWidth = '0';
      titleEl.style.fontSize = '12.5px';
      titleEl.style.fontWeight = '600';
      titleEl.style.lineHeight = '1.35';
      titleEl.style.overflow = 'hidden';
      titleEl.style.display = '-webkit-box';
      titleEl.style.webkitLineClamp = '2';
      titleEl.style.webkitBoxOrient = 'vertical';

      const badge = document.createElement('span');
      badge.textContent = opts.isSubtask ? `SUB · ${opts.tierLabel}` : opts.tierLabel;
      badge.style.fontSize = '9.5px';
      badge.style.fontWeight = '700';
      badge.style.padding = '2px 6px';
      badge.style.borderRadius = '999px';
      badge.style.background = `${opts.accent}30`;
      badge.style.color = opts.accent;
      badge.style.border = `1px solid ${opts.accent}70`;
      badge.style.flexShrink = '0';
      badge.style.whiteSpace = 'nowrap';

      card.appendChild(grip);
      card.appendChild(titleEl);
      card.appendChild(badge);
      wrapper.appendChild(card);
      document.body.appendChild(wrapper);

      e.dataTransfer.setDragImage(wrapper, pad + 26, pad + 20);
      requestAnimationFrame(() => {
        if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
      });
    } catch {
      // Fallback safely to native browser drag preview
    }
  };

  const toggleTreeBlockExpand = (key: string) => {
    setExpandedTreeKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const fetchLiteratures = async () => {
    try {
      const data = await api.get<LiteratureItem[]>('/literature');
      setLiteraturesList(data || []);
    } catch (e) {
      // Non-critical background load
    }
  };

  const fetchMilestones = async () => {
    try {
      const status = showArchived ? 'archived' : 'active';
      const data = await api.get<Milestone[]>(`/milestones?status=${status}`);
      setMilestones(data);
      // Auto-expand all milestones
      setExpandedMs(new Set(data.map(m => m.id)));
    } catch (e) {
      addToast('error', t('common.errorOccurred'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMilestones();
    fetchLiteratures();
  }, [showArchived]);

  // Deep-link from notebook or other pages: ?id=123, ?itemId=456, ?subItemId=789
  useEffect(() => {
    if (milestones.length === 0) return;
    if (!targetIdParam && !targetItemIdParam && !targetSubItemIdParam) return;

    let targetMsId: number | null = targetIdParam ? parseInt(targetIdParam, 10) : null;
    const targetItemId = targetItemIdParam ? parseInt(targetItemIdParam, 10) : null;
    const targetSubItemId = targetSubItemIdParam ? parseInt(targetSubItemIdParam, 10) : null;

    // If milestone ID is missing, locate it through item or subitem
    if (!targetMsId && targetSubItemId) {
      for (const m of milestones) {
        for (const it of m.items || []) {
          if (it.sub_items?.some(s => s.id === targetSubItemId)) {
            targetMsId = m.id;
            break;
          }
        }
        if (targetMsId) break;
      }
    }
    if (!targetMsId && targetItemId) {
      for (const m of milestones) {
        if (m.items?.some(it => it.id === targetItemId)) {
          targetMsId = m.id;
          break;
        }
      }
    }

    setViewMode('milestones');
    if (targetMsId && !isNaN(targetMsId)) {
      setExpandedMs(prev => new Set([...prev, targetMsId!]));
      setFilterMilestoneId(targetMsId);
      if (!targetItemId && !targetSubItemId) {
        setHighlightedMsId(targetMsId);
      }
    }
    if (targetItemId && !isNaN(targetItemId) && !targetSubItemId) {
      setHighlightedItemId(targetItemId);
    }
    if (targetSubItemId && !isNaN(targetSubItemId)) {
      setHighlightedSubItemId(targetSubItemId);
    }

    setTimeout(() => {
      let targetEl: HTMLElement | null = null;
      if (targetSubItemId && !isNaN(targetSubItemId)) {
        targetEl = document.getElementById(`milestone-subitem-${targetSubItemId}`);
      }
      if (!targetEl && targetItemId && !isNaN(targetItemId)) {
        targetEl = document.getElementById(`milestone-item-${targetItemId}`);
      }
      if (!targetEl && targetMsId && !isNaN(targetMsId)) {
        targetEl = document.getElementById(`milestone-${targetMsId}`);
      }
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 280);

    const timer = setTimeout(() => {
      setHighlightedMsId(null);
      setHighlightedItemId(null);
      setHighlightedSubItemId(null);
    }, 5000);
    return () => clearTimeout(timer);
  }, [targetIdParam, targetItemIdParam, targetSubItemIdParam, milestones]);

  // Close popup menus on outside click
  useEffect(() => {
    const handleOutsideClick = () => setActivePriorityMenu(null);
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  // Standard Milestone Submit
  const handleMsSubmit = async () => {
    if (!msForm.name.trim()) return;
    try {
      if (editingMs) {
        await api.put(`/milestones/${editingMs.id}`, { ...msForm, status: editingMs.status });
      } else {
        await api.post('/milestones', msForm);
      }
      addToast('success', t('common.savedSuccessfully'));
      setShowModal(false);
      setEditingMs(null);
      setMsForm({ name: '', description: '', deadline: '' });
      fetchMilestones();
    } catch (e) {
      addToast('error', t('common.errorOccurred'));
    }
  };

  // Item Submit (handles both milestone items and independent standalone tasks)
  const handleItemSubmit = async () => {
    if (!itemForm.name.trim()) return;
    try {
      if (editingItem) {
        await api.put(`/milestones/items/${editingItem.id}`, {
          ...itemForm,
          milestone_id: itemForm.milestone_id === 'standalone' ? 'standalone' : Number(itemForm.milestone_id)
        });
      } else {
        const targetMs = itemForm.milestone_id;
        await api.post('/milestones/items', {
          ...itemForm,
          milestone_id: targetMs === 'standalone' ? 'standalone' : Number(targetMs)
        });
      }
      addToast('success', t('common.savedSuccessfully'));
      setShowItemModal(false);
      setEditingItem(null);
      setItemForm({
        name: '',
        data_type: 'qualitative',
        target_count: 3,
        current_count: 0,
        unit: '',
        priority: 'NEXT',
        milestone_id: 'standalone',
        literature_id: null,
        literature_title: ''
      });
      fetchMilestones();
    } catch (e) {
      addToast('error', t('common.errorOccurred'));
    }
  };

  // SubItem Submit
  const handleSubItemSubmit = async () => {
    if (!subItemForm.name.trim() || (!currentParentItemId && !editingSubItem)) return;
    try {
      if (editingSubItem) {
        await api.put(`/milestones/subitems/${editingSubItem.id}`, subItemForm);
      } else {
        await api.post(`/milestones/items/${currentParentItemId}/subitems`, subItemForm);
      }
      setShowSubItemModal(false);
      setEditingSubItem(null);
      setSubItemForm({
        name: '',
        data_type: 'qualitative',
        target_count: 1,
        current_count: 0,
        unit: '',
        priority: 'NEXT',
        literature_id: null,
        literature_title: ''
      });
      fetchMilestones();
    } catch (e) {
      addToast('error', t('common.errorOccurred'));
    }
  };

  // Priority Change Handlers with optimistic updates
  const getPriorityMoveToastKey = (fromTier: PriorityTier | undefined, toTier: PriorityTier) => {
    const fromIdx = PRIORITY_ORDER.indexOf(fromTier || 'NEXT');
    const toIdx = PRIORITY_ORDER.indexOf(toTier);
    return toIdx > fromIdx ? 'milestones.demotedTo' : 'milestones.promotedTo';
  };

  const handleItemPriorityChange = async (itemId: number, newPriority: PriorityTier, itemName?: string) => {
    let prevPriority: PriorityTier = 'NEXT';
    for (const ms of milestones) {
      const found = ms.items?.find(it => it.id === itemId);
      if (found) {
        prevPriority = (found.priority || 'NEXT') as PriorityTier;
        break;
      }
    }
    if (prevPriority === newPriority) return;

    setMilestones(prev => prev.map(ms => ({
      ...ms,
      items: ms.items?.map(it => it.id === itemId ? { ...it, priority: newPriority } : it)
    })));
    try {
      await api.put(`/milestones/items/${itemId}/priority`, { priority: newPriority });
      if (itemName) {
        addToast('info', t(getPriorityMoveToastKey(prevPriority, newPriority), { name: itemName, tier: newPriority }));
      }
    } catch (e) {
      addToast('error', t('common.errorOccurred'));
      fetchMilestones();
    }
  };

  const handleSubItemPriorityChange = async (subItemId: number, newPriority: PriorityTier, subItemName?: string) => {
    let prevPriority: PriorityTier = 'NEXT';
    outer: for (const ms of milestones) {
      for (const it of ms.items || []) {
        const found = it.sub_items?.find(sub => sub.id === subItemId);
        if (found) {
          prevPriority = (found.priority || 'NEXT') as PriorityTier;
          break outer;
        }
      }
    }
    if (prevPriority === newPriority) return;

    setMilestones(prev => prev.map(ms => ({
      ...ms,
      items: ms.items?.map(it => ({
        ...it,
        sub_items: it.sub_items?.map(sub => sub.id === subItemId ? { ...sub, priority: newPriority } : sub)
      }))
    })));
    try {
      await api.put(`/milestones/subitems/${subItemId}/priority`, { priority: newPriority });
      if (subItemName) {
        addToast('info', t(getPriorityMoveToastKey(prevPriority, newPriority), { name: subItemName, tier: newPriority }));
      }
    } catch (e) {
      addToast('error', t('common.errorOccurred'));
      fetchMilestones();
    }
  };

  // Completion toggles (Optimistic UI for < 400ms Doherty Threshold responsiveness)
  const toggleItemComplete = async (item: MilestoneItem) => {
    const nextCompleted = !item.is_completed;
    const nextCount =
      item.data_type === 'quantitative'
        ? (item.is_completed ? 0 : item.target_count)
        : item.current_count;

    setMilestones(prev =>
      prev.map(ms => ({
        ...ms,
        items: ms.items?.map(it =>
          it.id === item.id ? { ...it, is_completed: nextCompleted, current_count: nextCount } : it
        ),
      }))
    );

    try {
      await api.put(`/milestones/items/${item.id}`, {
        ...item,
        is_completed: nextCompleted,
        current_count: nextCount,
      });
    } catch (e) {
      addToast('error', t('common.errorOccurred'));
      fetchMilestones();
    }
  };

  const updateItemCount = async (item: MilestoneItem, newCount: number) => {
    const isCompleted = item.target_count > 0 ? newCount >= item.target_count : item.is_completed;

    setMilestones(prev =>
      prev.map(ms => ({
        ...ms,
        items: ms.items?.map(it =>
          it.id === item.id ? { ...it, current_count: newCount, is_completed: isCompleted } : it
        ),
      }))
    );

    try {
      await api.put(`/milestones/items/${item.id}`, { ...item, current_count: newCount, is_completed: isCompleted });
    } catch (e) {
      addToast('error', t('common.errorOccurred'));
      fetchMilestones();
    }
  };

  const toggleSubItemComplete = async (sub: MilestoneSubItem) => {
    const nextCompleted = !sub.is_completed;
    const nextCount =
      sub.data_type === 'quantitative'
        ? (sub.is_completed ? 0 : sub.target_count)
        : sub.current_count;

    setMilestones(prev =>
      prev.map(ms => ({
        ...ms,
        items: ms.items?.map(it => ({
          ...it,
          sub_items: it.sub_items?.map(s =>
            s.id === sub.id ? { ...s, is_completed: nextCompleted, current_count: nextCount } : s
          ),
        })),
      }))
    );

    try {
      await api.put(`/milestones/subitems/${sub.id}`, {
        name: sub.name,
        is_completed: nextCompleted,
        current_count: nextCount,
        priority: sub.priority,
      });
    } catch (e) {
      addToast('error', t('common.errorOccurred'));
      fetchMilestones();
    }
  };

  const updateSubItemCount = async (sub: MilestoneSubItem, newCount: number) => {
    const isCompleted = sub.target_count > 0 ? newCount >= sub.target_count : sub.is_completed;

    setMilestones(prev =>
      prev.map(ms => ({
        ...ms,
        items: ms.items?.map(it => ({
          ...it,
          sub_items: it.sub_items?.map(s =>
            s.id === sub.id ? { ...s, current_count: newCount, is_completed: isCompleted } : s
          ),
        })),
      }))
    );

    try {
      await api.put(`/milestones/subitems/${sub.id}`, { ...sub, current_count: newCount, is_completed: isCompleted });
    } catch (e) {
      addToast('error', t('common.errorOccurred'));
      fetchMilestones();
    }
  };

  const deleteSubItem = async (subItemId: number) => {
    if (window.confirm(t('common.confirmDelete'))) {
      setMilestones(prev =>
        prev.map(ms => ({
          ...ms,
          items: ms.items?.map(it => ({
            ...it,
            sub_items: it.sub_items?.filter(s => s.id !== subItemId),
          })),
        }))
      );
      try {
        await api.delete(`/milestones/subitems/${subItemId}`);
      } catch (e) {
        addToast('error', t('common.errorOccurred'));
        fetchMilestones();
      }
    }
  };

  // Sync & Share helpers
  const syncSharedMilestone = async (id: number) => {
    try {
      await supabasePost(`/shared/milestones/${id}/sync`, {});
      addToast('success', t('common.syncSuccess'));
    } catch (error: any) {
      addToast('error', error.message || t('common.errorOccurred'));
    }
  };

  const unshareSharedMilestone = async (id: number) => {
    if (!window.confirm(t('common.confirmUnshare'))) return;
    try {
      await supabaseDelete(`/shared/milestones/local/${id}`);
      addToast('success', t('common.unshareSuccess'));
    } catch (error: any) {
      addToast('error', error.message || t('common.errorOccurred'));
    }
  };

  // Progress Calculations
  const getItemProgressRate = (item: MilestoneItem): number => {
    if (item.sub_items && item.sub_items.length > 0) {
      const subRates = item.sub_items.map((sub: any) => {
        if (sub.data_type === 'quantitative') {
          const target = sub.target_count || 1;
          const current = sub.current_count || 0;
          return Math.min(1, Math.max(0, current / target));
        }
        return sub.is_completed ? 1 : 0;
      });
      return subRates.reduce((a: number, b: number) => a + b, 0) / subRates.length;
    }

    if (item.data_type === 'quantitative') {
      const target = item.target_count || 1;
      const current = item.current_count || 0;
      return Math.min(1, Math.max(0, current / target));
    }
    return item.is_completed ? 1 : 0;
  };

  const getProgress = (ms: Milestone) => {
    if (!ms.items || ms.items.length === 0) return 0;
    const totalRate = ms.items.reduce((sum, item) => sum + getItemProgressRate(item), 0);
    return Math.round((totalRate / ms.items.length) * 100);
  };

  const getDaysLeft = (d: string | null) => {
    if (!d) return null;
    return Math.ceil((new Date(d).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  };

  const toggleExpand = (id: number) => {
    const next = new Set(expandedMs);
    next.has(id) ? next.delete(id) : next.add(id);
    setExpandedMs(next);
  };

  // Flattened tasks & subtasks for Priority Tree analysis
  const flattenedData = useMemo(() => {
    const tasks: (MilestoneItem & { milestone_name: string; milestone_is_standalone: boolean })[] = [];
    const subtasks: (MilestoneSubItem & { parent_item_name: string; parent_item_priority: PriorityTier; milestone_name: string; milestone_id: number })[] = [];

    milestones.forEach(ms => {
      const isStandalone = !!ms.is_standalone || ms.name === '独立タスク';
      (ms.items || []).forEach(item => {
        const enrichedItem = {
          ...item,
          priority: (item.priority || 'NEXT') as PriorityTier,
          milestone_name: ms.name,
          milestone_is_standalone: isStandalone
        };
        tasks.push(enrichedItem);

        (item.sub_items || []).forEach(sub => {
          subtasks.push({
            ...sub,
            priority: (sub.priority || 'NEXT') as PriorityTier,
            parent_item_name: item.name,
            parent_item_priority: enrichedItem.priority,
            milestone_name: ms.name,
            milestone_id: ms.id
          });
        });
      });
    });

    return { tasks, subtasks };
  }, [milestones]);

  // Filtered tasks & subtasks for Priority Tree
  const filteredData = useMemo(() => {
    let tasks = flattenedData.tasks;
    let subtasks = flattenedData.subtasks;

    // Filter by Milestone
    if (filterMilestoneId === 'standalone') {
      tasks = tasks.filter(t => t.milestone_is_standalone);
      subtasks = subtasks.filter(s => tasks.some(t => t.id === s.milestone_item_id));
    } else if (filterMilestoneId !== 'all') {
      tasks = tasks.filter(t => t.milestone_id === filterMilestoneId);
      subtasks = subtasks.filter(s => s.milestone_id === filterMilestoneId);
    }

    // Filter by Status
    if (filterStatus === 'pending') {
      tasks = tasks.filter(t => !t.is_completed);
      subtasks = subtasks.filter(s => !s.is_completed);
    } else if (filterStatus === 'completed') {
      tasks = tasks.filter(t => t.is_completed);
      subtasks = subtasks.filter(s => s.is_completed);
    }

    // Filter by Search Query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      tasks = tasks.filter(t => t.name.toLowerCase().includes(q) || t.milestone_name.toLowerCase().includes(q));
      subtasks = subtasks.filter(s => s.name.toLowerCase().includes(q) || s.parent_item_name.toLowerCase().includes(q));
    }

    return { tasks, subtasks };
  }, [flattenedData, filterMilestoneId, filterStatus, searchQuery]);

  // Counts per tier
  const tierCounts = useMemo(() => {
    const counts: Record<PriorityTier, { tasks: number; subtasks: number; total: number }> = {
      NOW: { tasks: 0, subtasks: 0, total: 0 },
      NEXT: { tasks: 0, subtasks: 0, total: 0 },
      LATER: { tasks: 0, subtasks: 0, total: 0 },
      IDEAS: { tasks: 0, subtasks: 0, total: 0 }
    };

    filteredData.tasks.forEach(t => {
      const p = t.priority || 'NEXT';
      if (counts[p]) counts[p].tasks += 1;
    });

    filteredData.subtasks.forEach(s => {
      const p = s.priority || 'NEXT';
      if (counts[p]) counts[p].subtasks += 1;
    });

    PRIORITY_ORDER.forEach(p => {
      counts[p].total = counts[p].tasks + counts[p].subtasks;
    });

    return counts;
  }, [filteredData]);

  // Drag & Drop reorder / priority-tier transfer handler for Priority Tree
  const handleTreeDrop = async (
    targetTier: PriorityTier,
    targetBlock?: { type: 'item' | 'subitem'; id: number; position: 'before' | 'after' }
  ) => {
    const dragging = draggedBlock;
    setDraggedBlock(null);
    setDragOverTier(null);
    setDragOverTarget(null);

    if (!dragging) return;
    if (targetBlock && targetBlock.type === dragging.type && targetBlock.id === dragging.id) {
      return;
    }

    if (dragging.type === 'item') {
      const targetTierItems = flattenedData.tasks
        .filter(it => (it.priority || 'NEXT') === targetTier && it.id !== dragging.id)
        .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0) || a.id - b.id);

      let insertIdx = targetTierItems.length;
      if (targetBlock && targetBlock.type === 'item') {
        const foundIdx = targetTierItems.findIndex(it => it.id === targetBlock.id);
        if (foundIdx !== -1) {
          insertIdx = targetBlock.position === 'before' ? foundIdx : foundIdx + 1;
        }
      }

      const draggedItemObj = flattenedData.tasks.find(it => it.id === dragging.id);
      if (!draggedItemObj) return;

      const reordered = [...targetTierItems];
      reordered.splice(insertIdx, 0, { ...draggedItemObj, priority: targetTier });

      const updates = reordered.map((it, idx) => ({
        id: it.id,
        priority: targetTier,
        order_index: idx,
      }));
      const updateMap = new Map(updates.map(u => [u.id, u]));

      // Optimistic state update + landing settle feedback
      setMilestones(prev =>
        prev.map(ms => ({
          ...ms,
          items: ms.items?.map(it => {
            const u = updateMap.get(it.id);
            return u ? { ...it, priority: u.priority, order_index: u.order_index } : it;
          }),
        }))
      );
      setJustDroppedKey(`item-${dragging.id}`);
      window.setTimeout(() => setJustDroppedKey(prev => (prev === `item-${dragging.id}` ? null : prev)), 320);

      try {
        await api.put('/milestones/reorder', { items: updates });
        if (dragging.sourceTier !== targetTier) {
          addToast(
            'info',
            t(getPriorityMoveToastKey(dragging.sourceTier, targetTier), {
              name: dragging.name,
              tier: targetTier,
            })
          );
        }
      } catch (e) {
        addToast('error', t('common.errorOccurred'));
        fetchMilestones();
      }
    } else {
      const targetTierSubs = flattenedData.subtasks
        .filter(sub => (sub.priority || 'NEXT') === targetTier && sub.id !== dragging.id)
        .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0) || a.id - b.id);

      let insertIdx = targetTierSubs.length;
      if (targetBlock && targetBlock.type === 'subitem') {
        const foundIdx = targetTierSubs.findIndex(sub => sub.id === targetBlock.id);
        if (foundIdx !== -1) {
          insertIdx = targetBlock.position === 'before' ? foundIdx : foundIdx + 1;
        }
      }

      const draggedSubObj = flattenedData.subtasks.find(sub => sub.id === dragging.id);
      if (!draggedSubObj) return;

      const reordered = [...targetTierSubs];
      reordered.splice(insertIdx, 0, { ...draggedSubObj, priority: targetTier });

      const updates = reordered.map((sub, idx) => ({
        id: sub.id,
        priority: targetTier,
        order_index: idx,
      }));
      const updateMap = new Map(updates.map(u => [u.id, u]));

      // Optimistic state update + landing settle feedback
      setMilestones(prev =>
        prev.map(ms => ({
          ...ms,
          items: ms.items?.map(it => ({
            ...it,
            sub_items: it.sub_items?.map(sub => {
              const u = updateMap.get(sub.id);
              return u ? { ...sub, priority: u.priority, order_index: u.order_index } : sub;
            }),
          })),
        }))
      );
      setJustDroppedKey(`sub-${dragging.id}`);
      window.setTimeout(() => setJustDroppedKey(prev => (prev === `sub-${dragging.id}` ? null : prev)), 320);

      try {
        await api.put('/milestones/reorder', { subitems: updates });
        if (dragging.sourceTier !== targetTier) {
          addToast(
            'info',
            t(getPriorityMoveToastKey(dragging.sourceTier, targetTier), {
              name: dragging.name,
              tier: targetTier,
            })
          );
        }
      } catch (e) {
        addToast('error', t('common.errorOccurred'));
        fetchMilestones();
      }
    }
  };

  // Priority Control Component
  const renderPriorityControl = (
    currentPriority: PriorityTier = 'NEXT',
    name: string,
    onPromote: () => void,
    onDemote: () => void,
    onDirectChange: (tier: PriorityTier) => void,
    menuId: string,
    type: 'item' | 'subitem'
  ) => {
    const cfg = PRIORITY_CONFIG[currentPriority];
    const isNow = currentPriority === 'NOW';
    const isIdeas = currentPriority === 'IDEAS';
    const isMenuOpen = activePriorityMenu?.id === menuId;
    const IconComp = cfg.icon;

    return (
      <div className="flex items-center gap-1 relative" onClick={e => e.stopPropagation()}>
        {/* Promote Button */}
        <button
          type="button"
          disabled={isNow}
          onClick={onPromote}
          className={`p-1 rounded transition-colors ${
            isNow
              ? 'opacity-20 cursor-not-allowed text-gray-500'
              : 'text-gray-400 hover:text-emerald-400 hover:bg-white/10 active:scale-95'
          }`}
          title={
            isNow
              ? (isEn ? 'Already at highest priority' : 'すでに最高優先度です')
              : (isEn ? `${t('milestones.promote')}: move to ${getPromotedTier(currentPriority)}` : `${t('milestones.promote')}: ${getPromotedTier(currentPriority)} へ`)
          }
        >
          <ArrowUp size={13} strokeWidth={2.5} />
        </button>

        {/* Priority Badge / Dropdown Toggle */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setActivePriorityMenu(isMenuOpen ? null : { id: menuId, type });
          }}
          className={`px-2 py-0.5 rounded text-[11px] font-bold tracking-wider flex items-center gap-1 border transition-all ${
            isMenuOpen ? 'ring-2 ring-indigo-500/50 scale-105' : 'hover:scale-105'
          }`}
          style={{
            backgroundColor: cfg.bgTint,
            borderColor: cfg.borderColor,
            color: cfg.color
          }}
          title={t('milestones.changePriority')}
        >
          <IconComp size={12} style={{ color: cfg.color }} />
          <span>{cfg.label}</span>
          <ChevronDown size={10} className="opacity-60" />
        </button>

        {/* Demote Button */}
        <button
          type="button"
          disabled={isIdeas}
          onClick={onDemote}
          className={`p-1 rounded transition-colors ${
            isIdeas
              ? 'opacity-20 cursor-not-allowed text-gray-500'
              : 'text-gray-400 hover:text-rose-400 hover:bg-white/10 active:scale-95'
          }`}
          title={
            isIdeas
              ? (isEn ? 'Already at lowest priority' : 'すでに最低優先度です')
              : (isEn ? `${t('milestones.demote')}: move to ${getDemotedTier(currentPriority)}` : `${t('milestones.demote')}: ${getDemotedTier(currentPriority)} へ`)
          }
        >
          <ArrowDown size={13} strokeWidth={2.5} />
        </button>

        {/* Tier Selector Dropdown Popup */}
        {isMenuOpen && (
          <div
            className="absolute left-1/2 -translate-x-1/2 top-full mt-1 z-50 bg-[#161b22] border border-white/15 rounded-lg shadow-xl py-1 min-w-[150px] animate-scale-in"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-2 py-1 text-[10px] text-gray-400 font-semibold border-b border-white/10 uppercase">
              {t('milestones.changePriority')}
            </div>
            {PRIORITY_ORDER.map(tier => {
              const tierCfg = PRIORITY_CONFIG[tier];
              const TierIcon = tierCfg.icon;
              const isSelected = currentPriority === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => {
                    onDirectChange(tier);
                    setActivePriorityMenu(null);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 text-xs flex items-center justify-between transition-colors ${
                    isSelected ? 'bg-white/10 font-bold' : 'hover:bg-white/5'
                  }`}
                  style={{ color: tierCfg.color }}
                >
                  <span className="flex items-center gap-1.5">
                    <TierIcon size={13} />
                    <span>{tierCfg.label}</span>
                    <span className="text-[10px] opacity-70 font-normal">({t(tierCfg.subLabelKey)})</span>
                  </span>
                  {isSelected && <span className="text-emerald-400 text-xs">✓</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderLiteratureBadge = (item: {
    literature_id?: number | null;
    literature_title?: string;
    literature_authors?: string;
    literature_journal?: string;
    literature_year?: number | null;
    literature_read_abstract?: boolean | number;
    literature_read_body?: boolean | number;
    literature_pdf_filename?: string;
  }) => {
    if (!item.literature_id) return null;

    const isBodyRead = Boolean(item.literature_read_body);
    const isAbstractRead = Boolean(item.literature_read_abstract);

    let statusText = t('milestones.unread', isEn ? 'Unread' : '未読');
    let statusClass = 'bg-gray-500/15 text-gray-400 border-white/10';
    if (isBodyRead) {
      statusText = t('milestones.readBody', isEn ? 'Read Body' : '本文読了');
      statusClass = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
    } else if (isAbstractRead) {
      statusText = t('milestones.readAbstract', isEn ? 'Read Abstract' : '要旨読了');
      statusClass = 'bg-amber-500/20 text-amber-300 border-amber-500/30';
    }

    const titleTooltip = [
      item.literature_title,
      item.literature_authors,
      item.literature_journal ? `${item.literature_journal} ${item.literature_year ? `(${item.literature_year})` : ''}` : ''
    ].filter(Boolean).join('\n');

    return (
      <div
        className="flex items-center gap-1.5 flex-wrap mt-1"
        onClick={e => e.stopPropagation()}
      >
        <span
          className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 flex items-center gap-1 cursor-help max-w-full"
          title={titleTooltip}
        >
          <BookOpen size={11} className="text-indigo-400 flex-shrink-0" />
          <span className="truncate max-w-[130px] sm:max-w-[200px]">
            {item.literature_journal
              ? `${item.literature_journal}${item.literature_year ? ` (${item.literature_year})` : ''}`
              : (item.literature_title || t('milestones.linkedLiterature', isEn ? 'Literature' : '文献'))}
          </span>
        </span>

        {/* Read status tag */}
        <span className={`text-[9px] px-1.5 py-0.2 rounded font-semibold border ${statusClass}`}>
          {statusText}
        </span>

        {/* Open in Literature Management */}
        <a
          href={`/literature?id=${item.literature_id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-indigo-400 hover:text-indigo-200 p-0.5 rounded hover:bg-white/10 transition-colors inline-flex items-center"
          title={t('milestones.viewInLiterature', isEn ? 'View in Literature' : '文献管理で表示')}
        >
          <ExternalLink size={11} />
        </a>

        {/* PDF Link if present */}
        {item.literature_pdf_filename && (
          <a
            href={`/api/literature/pdf/${encodeURIComponent(item.literature_pdf_filename)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-rose-400 hover:text-rose-200 flex items-center gap-0.5 text-[9px] px-1 py-0.2 rounded bg-rose-500/15 border border-rose-500/30 transition-colors"
            title={t('milestones.pdfAvailable', isEn ? 'Open PDF' : 'PDFを開く')}
          >
            <FileText size={10} />
            <span>PDF</span>
          </a>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="animate-fade-in pb-12">
        {/* Page Header */}
        <div className="page-header">
          <div>
            <h1 className="page-title flex items-center gap-2">
              <Target className="w-7 h-7 text-indigo-400" />
              <span>{t('milestones.title')}</span>
            </h1>
            <p className="page-description">{t('milestones.subtitle')}</p>
          </div>

          <div className="page-actions flex-wrap gap-2">
            {/* View Mode Toggle */}
            <div className="bg-white/5 p-1 rounded-lg border border-white/10 flex items-center gap-1">
              <button
                type="button"
                onClick={() => setViewMode('tree')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-all ${
                  viewMode === 'tree'
                    ? 'bg-indigo-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <Layers size={14} />
                <span>{t('milestones.viewPriorityTree')}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('milestones')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-all ${
                  viewMode === 'milestones'
                    ? 'bg-indigo-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <Target size={14} />
                <span>{t('milestones.viewByMilestone')}</span>
              </button>
            </div>

            <button
              className={`btn ${showArchived ? 'btn-secondary' : 'btn-ghost'} btn-sm`}
              onClick={() => setShowArchived(!showArchived)}
            >
              {showArchived ? t('milestones.active') : t('milestones.archived')}
            </button>

            <button className="btn btn-secondary btn-sm" onClick={() => setShowImport(true)}>
              <Download size={14} />
              <span>{t('common.importFromTeam', 'Import from Team')}</span>
            </button>

            {/* Literature Task Add Button */}
            <button
              className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-indigo-500/30 text-indigo-300 hover:bg-indigo-500/20"
              onClick={() => {
                setLitModalDefaultMilestoneId('standalone');
                setLitModalDefaultPriority('NEXT');
                setShowLiteratureModal(true);
              }}
              title={t('milestones.addLiteratureTask')}
            >
              <BookOpen size={14} />
              <span>{t('milestones.addLiteratureTask')}</span>
            </button>

            {/* Quick Action: Add Independent Task or Milestone */}
            {viewMode === 'tree' ? (
              <button
                className="btn btn-primary btn-sm flex items-center gap-1.5"
                onClick={() => {
                  setEditingItem(null);
                  setItemForm({
                    name: '',
                    data_type: 'qualitative',
                    target_count: 3,
                    current_count: 0,
                    unit: '',
                    priority: 'NOW',
                    milestone_id: 'standalone'
                  });
                  setShowItemModal(true);
                }}
              >
                <Plus size={14} />
                <span>{t('milestones.addStandaloneTask')}</span>
              </button>
            ) : (
              <button
                className="btn btn-primary btn-sm flex items-center gap-1.5"
                onClick={() => {
                  setEditingMs(null);
                  setMsForm({ name: '', description: '', deadline: '' });
                  setShowModal(true);
                }}
              >
                <Plus size={14} />
                <span>{t('milestones.addMilestone')}</span>
              </button>
            )}
          </div>
        </div>

        {/* ========================================================================= */}
        {/* VIEW 1: PRIORITY TREE (NOW / NEXT / LATER / IDEAS)                         */}
        {/* ========================================================================= */}
        {viewMode === 'tree' && (
          <div className="space-y-6">
            {/* Filter & Search Toolbar */}
            <div className="card p-3 bg-white/5 border border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-wrap flex-1 min-w-[300px]">
                {/* Search */}
                <div className="relative flex-1 min-w-[200px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder={t('milestones.searchPlaceholder')}
                    className="form-input text-xs pl-8 py-1.5 w-full bg-black/20 border-white/10 rounded-lg"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white text-xs"
                    >
                      ×
                    </button>
                  )}
                </div>

                {/* Milestone Filter Dropdown */}
                <div className="flex items-center gap-1.5 text-xs text-gray-300">
                  <ListFilter size={14} className="text-indigo-400" />
                  <select
                    value={filterMilestoneId}
                    onChange={e => {
                      const v = e.target.value;
                      if (v === 'all' || v === 'standalone') {
                        setFilterMilestoneId(v);
                      } else {
                        setFilterMilestoneId(Number(v));
                      }
                    }}
                    className="form-select text-xs py-1.5 px-2 bg-black/20 border-white/10 rounded-lg text-gray-200"
                  >
                    <option value="all">{t('milestones.allMilestones')}</option>
                    <option value="standalone">📌 {t('milestones.standaloneTasks')}</option>
                    {milestones.filter(m => !m.is_standalone && m.name !== '独立タスク').map(m => (
                      <option key={m.id} value={m.id}>🎯 {m.name}</option>
                    ))}
                  </select>
                </div>

                {/* Status Filter */}
                <div className="flex items-center gap-1 text-xs bg-black/20 p-0.5 rounded-lg border border-white/10">
                  <button
                    type="button"
                    onClick={() => setFilterStatus('all')}
                    className={`px-2 py-1 rounded text-xs transition-colors ${filterStatus === 'all' ? 'bg-white/15 text-white font-medium' : 'text-gray-400 hover:text-white'}`}
                  >
                    {t('milestones.statusAll')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterStatus('pending')}
                    className={`px-2 py-1 rounded text-xs transition-colors ${filterStatus === 'pending' ? 'bg-white/15 text-white font-medium' : 'text-gray-400 hover:text-white'}`}
                  >
                    {t('milestones.statusPending')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterStatus('completed')}
                    className={`px-2 py-1 rounded text-xs transition-colors ${filterStatus === 'completed' ? 'bg-white/15 text-white font-medium' : 'text-gray-400 hover:text-white'}`}
                  >
                    {t('milestones.statusCompleted')}
                  </button>
                </div>
              </div>

              {/* Total Summary Pills */}
              <div className="flex items-center gap-2 flex-wrap text-xs">
                {PRIORITY_ORDER.map(tier => {
                  const cfg = PRIORITY_CONFIG[tier];
                  const count = tierCounts[tier];
                  return (
                    <span
                      key={tier}
                      className="px-2 py-1 rounded-md text-[11px] font-semibold border flex items-center gap-1"
                      style={{
                        backgroundColor: cfg.bgTint,
                        borderColor: cfg.borderColor,
                        color: cfg.color
                      }}
                    >
                      <span>{tier}:</span>
                      <span className="font-bold">{count.total}</span>
                    </span>
                  );
                })}
              </div>
            </div>

            {/* 4-Tier Matrix Grid */}
            {loading && milestones.length === 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start" aria-busy="true">
                {PRIORITY_ORDER.map(tier => {
                  const cfg = PRIORITY_CONFIG[tier];
                  return (
                    <div
                      key={`skeleton-${tier}`}
                      className="rounded-xl border overflow-hidden bg-[#111827]/70 p-3 space-y-2.5"
                      style={{ borderColor: cfg.borderColor, borderTop: `4px solid ${cfg.accent}` }}
                    >
                      <div className="skeleton h-8 w-36" />
                      <div className="skeleton h-10 w-full" />
                      <div className="skeleton h-10 w-full" />
                      <div className="skeleton h-10 w-5/6" />
                    </div>
                  );
                })}
              </div>
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
              {PRIORITY_ORDER.map(tier => {
                const cfg = PRIORITY_CONFIG[tier];
                const TierIcon = cfg.icon;
                const tierTasks = filteredData.tasks
                  .filter(t => (t.priority || 'NEXT') === tier)
                  .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0) || a.id - b.id);
                const tierSubtasks = filteredData.subtasks
                  .filter(s => (s.priority || 'NEXT') === tier && s.parent_item_priority !== tier)
                  .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0) || a.id - b.id);
                const totalInTier = tierTasks.length + tierSubtasks.length;
                const isColumnDragOver = dragOverTier === tier && draggedBlock !== null;

                return (
                  <div
                    key={tier}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverTier !== tier) setDragOverTier(tier);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setDragOverTier(prev => (prev === tier ? null : prev));
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleTreeDrop(tier);
                    }}
                    className={`flex flex-col rounded-xl border transition-all shadow-md overflow-hidden bg-[#111827]/70 backdrop-blur-md ${
                      isColumnDragOver ? 'priority-column-dragover ring-2' : ''
                    }`}
                    style={{
                      borderColor: isColumnDragOver ? cfg.accent : cfg.borderColor,
                      borderTop: `4px solid ${cfg.accent}`,
                      boxShadow: isColumnDragOver
                        ? `0 18px 36px -10px rgba(0, 0, 0, 0.55), 0 0 0 2px ${cfg.accent}80, 0 0 24px -4px ${cfg.accent}44`
                        : undefined,
                    }}
                  >
                    {/* Tier Column Header */}
                    <div
                      className="p-3.5 border-b flex items-center justify-between"
                      style={{
                        backgroundColor: cfg.bgTint,
                        borderColor: cfg.borderColor
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <div
                          className="w-7 h-7 rounded-lg flex items-center justify-center shadow-sm"
                          style={{ backgroundColor: `${cfg.accent}25`, color: cfg.color }}
                        >
                          <TierIcon size={16} />
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <h3 className="font-bold text-sm" style={{ color: cfg.color }}>{cfg.label}</h3>
                            <span className="text-[10px] px-1.5 py-0.2 rounded-full font-bold bg-white/10 text-gray-300">
                              {totalInTier}
                            </span>
                          </div>
                          <p className="text-[10px] text-gray-400">{t(cfg.subLabelKey)}</p>
                        </div>
                      </div>

                      {/* Quick Add into this Tier */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setLitModalDefaultMilestoneId('standalone');
                            setLitModalDefaultPriority(tier);
                            setShowLiteratureModal(true);
                          }}
                          className="p-1 rounded-md bg-white/10 hover:bg-indigo-500/20 text-indigo-300 transition-colors"
                          title={isEn ? `Add literature reading task to ${tier}` : `${tier} に文献読了タスクを追加`}
                        >
                          <BookOpen size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingItem(null);
                            setItemForm({
                              name: '',
                              data_type: 'qualitative',
                              target_count: 3,
                              current_count: 0,
                              unit: '',
                              priority: tier,
                              milestone_id: 'standalone',
                              literature_id: null,
                              literature_title: ''
                            });
                            setShowItemModal(true);
                          }}
                          className="p-1 rounded-md bg-white/10 hover:bg-white/20 text-gray-200 transition-colors"
                          title={isEn ? `Add task to ${tier}` : `${tier} にタスクを追加`}
                        >
                          <Plus size={15} />
                        </button>
                      </div>
                    </div>

                    {/* Column Body: Compact Draggable Task Blocks (title only; click to reveal details) */}
                    <div className="p-2.5 space-y-2 min-h-[260px] max-h-[calc(100vh-280px)] overflow-y-auto custom-scrollbar">
                      {totalInTier === 0 ? (
                        <div
                          className={`py-10 text-center border-2 border-dashed rounded-lg transition-colors ${
                            isColumnDragOver ? 'bg-white/[0.06]' : 'border-white/5'
                          }`}
                          style={isColumnDragOver ? { borderColor: cfg.accent } : undefined}
                        >
                          <TierIcon size={24} className="mx-auto mb-2 opacity-30" style={{ color: cfg.color }} />
                          <p className="text-xs text-gray-400 mb-2">
                            {isColumnDragOver
                              ? (isEn ? `Drop here to move to ${cfg.label}` : `ここにドロップして ${cfg.label} へ移動`)
                              : t('milestones.emptyTier')}
                          </p>
                          {!isColumnDragOver && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingItem(null);
                                setItemForm({
                                  name: '',
                                  data_type: 'qualitative',
                                  target_count: 3,
                                  current_count: 0,
                                  unit: '',
                                  priority: tier,
                                  milestone_id: 'standalone'
                                });
                                setShowItemModal(true);
                              }}
                              className="btn btn-secondary btn-sm text-[11px] py-1 px-2.5 mx-auto"
                            >
                              <Plus size={12} /> {t('common.add')}
                            </button>
                          )}
                        </div>
                      ) : (
                        <>
                          {/* Direct Tasks belonging to this tier */}
                          {tierTasks.map(item => {
                            const blockKey = `item-${item.id}`;
                            const isExpanded = expandedTreeKeys.has(blockKey);
                            const isDraggingThis = draggedBlock?.type === 'item' && draggedBlock.id === item.id;
                            const isLanded = justDroppedKey === blockKey;
                            const isTargetBefore =
                              dragOverTarget?.type === 'item' &&
                              dragOverTarget.id === item.id &&
                              dragOverTarget.position === 'before' &&
                              !isDraggingThis;
                            const isTargetAfter =
                              dragOverTarget?.type === 'item' &&
                              dragOverTarget.id === item.id &&
                              dragOverTarget.position === 'after' &&
                              !isDraggingThis;

                            return (
                              <div
                                key={`tree-item-${item.id}`}
                                draggable
                                onDragStart={(e) => {
                                  e.dataTransfer.effectAllowed = 'move';
                                  e.dataTransfer.setData('text/plain', `item:${item.id}`);
                                  attachElevatedDragGhost(e, {
                                    title: item.name,
                                    tierLabel: cfg.label,
                                    accent: cfg.accent,
                                  });
                                  setDraggedBlock({
                                    type: 'item',
                                    id: item.id,
                                    sourceTier: tier,
                                    name: item.name,
                                  });
                                }}
                                onDragOver={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  e.dataTransfer.dropEffect = 'move';
                                  if (dragOverTier !== tier) setDragOverTier(tier);
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const pos: 'before' | 'after' =
                                    e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                                  setDragOverTarget(prev =>
                                    prev &&
                                    prev.type === 'item' &&
                                    prev.id === item.id &&
                                    prev.position === pos
                                      ? prev
                                      : { type: 'item', id: item.id, position: pos }
                                  );
                                }}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const pos: 'before' | 'after' =
                                    e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                                  handleTreeDrop(tier, { type: 'item', id: item.id, position: pos });
                                }}
                                onDragEnd={() => {
                                  setDraggedBlock(null);
                                  setDragOverTier(null);
                                  setDragOverTarget(null);
                                }}
                                className={`group/block priority-block relative rounded-lg border ${
                                  isDraggingThis
                                    ? 'priority-block-dragging bg-white/[0.02]'
                                    : isExpanded
                                    ? 'bg-white/[0.07] border-white/25 shadow-lg'
                                    : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/12 hover:border-white/25'
                                } ${isLanded ? 'priority-block-landed' : ''} ${
                                  item.is_completed && !isExpanded ? 'opacity-60' : ''
                                }`}
                                style={{
                                  ['--block-accent' as any]: cfg.accent,
                                  ['--land-accent' as any]: cfg.accent,
                                  borderLeft: `3px solid ${isDraggingThis ? `${cfg.accent}88` : cfg.accent}`,
                                  borderColor: isDraggingThis ? `${cfg.accent}99` : undefined,
                                }}
                              >
                                {/* Glowing Drop Insertion Rail */}
                                {isTargetBefore && (
                                  <div
                                    className="priority-drop-rail -top-2"
                                    style={{
                                      backgroundColor: cfg.accent,
                                      boxShadow: `0 0 10px ${cfg.accent}, 0 0 3px #ffffff`,
                                    }}
                                  />
                                )}
                                {isTargetAfter && (
                                  <div
                                    className="priority-drop-rail -bottom-2"
                                    style={{
                                      backgroundColor: cfg.accent,
                                      boxShadow: `0 0 10px ${cfg.accent}, 0 0 3px #ffffff`,
                                    }}
                                  />
                                )}

                                {/* Compact Block Header: Title Only (+ tactile drag grip & expand chevron) */}
                                <div
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => toggleTreeBlockExpand(blockKey)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      toggleTreeBlockExpand(blockKey);
                                    }
                                  }}
                                  className="px-2.5 py-2 flex items-center gap-2 cursor-grab active:cursor-grabbing select-none"
                                  title={isEn ? 'Click to view details / Drag to reorder or change priority' : 'クリックで詳細を表示 / ドラッグで優先度を入れ替え'}
                                >
                                  <GripVertical
                                    size={14}
                                    className="text-gray-500 flex-shrink-0 opacity-60 group-hover/block:opacity-100 group-hover/block:text-white transition-all"
                                  />
                                  <span
                                    className={`flex-1 min-w-0 text-xs font-medium leading-snug break-words ${
                                      item.is_completed ? 'line-through text-gray-400' : 'text-gray-100'
                                    }`}
                                  >
                                    {item.name}
                                  </span>
                                  {isExpanded ? (
                                    <ChevronDown size={13} className="text-gray-400 flex-shrink-0" />
                                  ) : (
                                    <ChevronRight size={13} className="text-gray-500 flex-shrink-0" />
                                  )}
                                </div>

                                {/* Expanded Details Panel (shown only when clicked) */}
                                {isExpanded && (
                                  <div
                                    className="px-3 pb-3 pt-2 border-t border-white/10 space-y-2.5 cursor-default"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {/* Completion / Quantitative Counter + Attribution */}
                                    <div className="flex items-start justify-between gap-2 flex-wrap">
                                      <div className="flex items-center gap-2">
                                        {item.data_type === 'qualitative' || item.data_type === 'task' ? (
                                          <button
                                            type="button"
                                            className="flex items-center gap-1.5 text-xs text-gray-300 hover:text-white"
                                            onClick={() => toggleItemComplete(item)}
                                          >
                                            <span
                                              className="checklist-check"
                                              style={{ width: 17, height: 17, borderRadius: 4 }}
                                            >
                                              {item.is_completed && <CheckCircle2 size={11} style={{ color: 'white' }} />}
                                            </span>
                                            <span>{item.is_completed ? (isEn ? 'Completed' : '完了済み') : (isEn ? 'Incomplete' : '未完了')}</span>
                                          </button>
                                        ) : (
                                          <div className="flex items-center gap-1">
                                            <button
                                              type="button"
                                              className="btn btn-ghost btn-icon btn-sm p-0.5 text-gray-400 hover:text-white"
                                              onClick={() => updateItemCount(item, Math.max(0, item.current_count - 1))}
                                              disabled={item.current_count <= 0}
                                            >
                                              <MinusCircle size={14} />
                                            </button>
                                            <span className="text-xs font-bold font-mono">
                                              {item.current_count}/{item.target_count}
                                              {item.unit ? ` ${item.unit}` : ''}
                                            </span>
                                            <button
                                              type="button"
                                              className="btn btn-ghost btn-icon btn-sm p-0.5 text-gray-400 hover:text-white"
                                              onClick={() => updateItemCount(item, item.current_count + 1)}
                                            >
                                              <Plus size={14} />
                                            </button>
                                          </div>
                                        )}
                                      </div>

                                      <span
                                        className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                          item.milestone_is_standalone
                                            ? 'bg-purple-500/15 text-purple-300 border border-purple-500/30'
                                            : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                                        }`}
                                        title={item.milestone_name}
                                      >
                                        {item.milestone_is_standalone ? '📌 ' : '🎯 '}
                                        {item.milestone_is_standalone && isEn && item.milestone_name === '独立タスク'
                                          ? t('milestones.standaloneTasks', 'Standalone Tasks')
                                          : item.milestone_name}
                                      </span>
                                    </div>

                                    {/* Quantitative progress bar */}
                                    {item.data_type === 'quantitative' && (
                                      <div className="progress-bar h-1.5 bg-white/10 rounded-full overflow-hidden">
                                        <div
                                          className="progress-bar-fill h-full transition-all"
                                          style={{
                                            width: `${Math.min(100, (item.current_count / item.target_count) * 100)}%`,
                                            backgroundColor: cfg.color
                                          }}
                                        />
                                      </div>
                                    )}

                                    {/* Literature details badge */}
                                    {renderLiteratureBadge(item)}

                                    {/* Task Footer: Priority Control & Actions */}
                                    <div className="flex items-center justify-between pt-2 border-t border-white/10">
                                      {renderPriorityControl(
                                        item.priority || 'NEXT',
                                        item.name,
                                        () => handleItemPriorityChange(item.id, getPromotedTier(item.priority), item.name),
                                        () => handleItemPriorityChange(item.id, getDemotedTier(item.priority), item.name),
                                        (newTier) => handleItemPriorityChange(item.id, newTier, item.name),
                                        `tree-item-${item.id}`,
                                        'item'
                                      )}

                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          className="p-1 rounded text-gray-400 hover:text-indigo-300 hover:bg-white/10"
                                          onClick={() => {
                                            setCurrentParentItemId(item.id);
                                            setEditingSubItem(null);
                                            setSubItemForm({
                                              name: '',
                                              data_type: 'qualitative',
                                              target_count: 1,
                                              current_count: 0,
                                              unit: '',
                                              priority: item.priority || 'NEXT',
                                              literature_id: null,
                                              literature_title: ''
                                            });
                                            setShowSubItemModal(true);
                                          }}
                                          title={t('milestones.addSubItem')}
                                        >
                                          <Plus size={13} />
                                        </button>
                                        <button
                                          type="button"
                                          className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10"
                                          onClick={() => {
                                            setEditingItem(item);
                                            setItemForm({
                                              name: item.name,
                                              data_type: item.data_type,
                                              target_count: item.target_count || 1,
                                              current_count: item.current_count || 0,
                                              unit: item.unit || '',
                                              priority: item.priority || 'NEXT',
                                              milestone_id: item.milestone_is_standalone ? 'standalone' : item.milestone_id,
                                              literature_id: item.literature_id || null,
                                              literature_title: item.literature_title || ''
                                            });
                                            setShowItemModal(true);
                                          }}
                                          title={t('common.edit')}
                                        >
                                          <Edit size={13} />
                                        </button>
                                        <button
                                          type="button"
                                          className="p-1 rounded text-gray-400 hover:text-rose-400 hover:bg-white/10"
                                          onClick={async () => {
                                            if (window.confirm(t('common.confirmDelete'))) {
                                              await api.delete(`/milestones/items/${item.id}`);
                                              fetchMilestones();
                                            }
                                          }}
                                          title={t('common.delete')}
                                        >
                                          <Trash2 size={13} />
                                        </button>
                                      </div>
                                    </div>

                                    {/* Nested Subtasks inside Expanded Detail */}
                                    {item.sub_items && item.sub_items.length > 0 && (
                                      <div className="pt-1 space-y-1.5">
                                        <div className="text-[10px] font-semibold text-gray-400">
                                          {isEn ? `Subtasks (${item.sub_items.length})` : `サブタスク (${item.sub_items.length})`}
                                        </div>
                                        {item.sub_items.map(sub => {
                                          const subPriority = (sub.priority || 'NEXT') as PriorityTier;
                                          return (
                                            <div
                                              key={`sub-${sub.id}`}
                                              className={`p-1.5 rounded border border-white/10 bg-black/25 flex flex-col gap-1 text-[11px] ${
                                                sub.is_completed ? 'opacity-55' : ''
                                              }`}
                                            >
                                              <div className="flex items-center justify-between gap-1">
                                                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                                  <button
                                                    type="button"
                                                    className="checklist-check flex-shrink-0"
                                                    onClick={() => toggleSubItemComplete(sub)}
                                                    style={{ width: 14, height: 14, borderRadius: 3 }}
                                                  >
                                                    {sub.is_completed && <CheckCircle2 size={9} style={{ color: 'white' }} />}
                                                  </button>
                                                  <span className={`truncate ${sub.is_completed ? 'line-through text-gray-400' : 'text-gray-200'}`}>
                                                    {sub.name}
                                                  </span>
                                                </div>

                                                <div className="flex items-center gap-1 flex-shrink-0">
                                                  {renderPriorityControl(
                                                    subPriority,
                                                    sub.name,
                                                    () => handleSubItemPriorityChange(sub.id, getPromotedTier(subPriority), sub.name),
                                                    () => handleSubItemPriorityChange(sub.id, getDemotedTier(subPriority), sub.name),
                                                    (newTier) => handleSubItemPriorityChange(sub.id, newTier, sub.name),
                                                    `tree-sub-${sub.id}`,
                                                    'subitem'
                                                  )}

                                                  <button
                                                    type="button"
                                                    className="p-0.5 rounded text-gray-400 hover:text-white"
                                                    onClick={() => {
                                                      setEditingSubItem(sub);
                                                      setSubItemForm({
                                                        name: sub.name,
                                                        data_type: sub.data_type,
                                                        target_count: sub.target_count || 1,
                                                        current_count: sub.current_count || 0,
                                                        unit: sub.unit || '',
                                                        priority: subPriority,
                                                        literature_id: sub.literature_id || null,
                                                        literature_title: sub.literature_title || ''
                                                      });
                                                      setCurrentParentItemId(item.id);
                                                      setShowSubItemModal(true);
                                                    }}
                                                  >
                                                    <Edit size={11} />
                                                  </button>
                                                  <button
                                                    type="button"
                                                    className="p-0.5 rounded text-gray-400 hover:text-rose-400"
                                                    onClick={() => deleteSubItem(sub.id)}
                                                  >
                                                    <Trash2 size={11} />
                                                  </button>
                                                </div>
                                              </div>
                                              {renderLiteratureBadge(sub)}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          {/* Subtasks whose parent is in another tier (also compact draggable title blocks) */}
                          {tierSubtasks.length > 0 && (
                            <div className="mt-3 pt-2.5 border-t border-white/10 space-y-2">
                              <div className="text-[10px] font-semibold text-gray-400 flex items-center gap-1 uppercase tracking-wider">
                                <Zap size={11} className="text-amber-400" />
                                <span>{t('milestones.treeSubtasksFromOtherTier')}</span>
                              </div>
                              {tierSubtasks.map(sub => {
                                const subKey = `sub-${sub.id}`;
                                const isSubExpanded = expandedTreeKeys.has(subKey);
                                const isDraggingSub = draggedBlock?.type === 'subitem' && draggedBlock.id === sub.id;
                                const isSubLanded = justDroppedKey === subKey;
                                const isSubTargetBefore =
                                  dragOverTarget?.type === 'subitem' &&
                                  dragOverTarget.id === sub.id &&
                                  dragOverTarget.position === 'before' &&
                                  !isDraggingSub;
                                const isSubTargetAfter =
                                  dragOverTarget?.type === 'subitem' &&
                                  dragOverTarget.id === sub.id &&
                                  dragOverTarget.position === 'after' &&
                                  !isDraggingSub;

                                return (
                                  <div
                                    key={`detached-sub-${sub.id}`}
                                    draggable
                                    onDragStart={(e) => {
                                      e.dataTransfer.effectAllowed = 'move';
                                      e.dataTransfer.setData('text/plain', `subitem:${sub.id}`);
                                      attachElevatedDragGhost(e, {
                                        title: sub.name,
                                        tierLabel: cfg.label,
                                        accent: '#F59E0B',
                                        isSubtask: true,
                                      });
                                      setDraggedBlock({
                                        type: 'subitem',
                                        id: sub.id,
                                        sourceTier: tier,
                                        name: sub.name,
                                      });
                                    }}
                                    onDragOver={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      e.dataTransfer.dropEffect = 'move';
                                      if (dragOverTier !== tier) setDragOverTier(tier);
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const pos: 'before' | 'after' =
                                        e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                                      setDragOverTarget(prev =>
                                        prev &&
                                        prev.type === 'subitem' &&
                                        prev.id === sub.id &&
                                        prev.position === pos
                                          ? prev
                                          : { type: 'subitem', id: sub.id, position: pos }
                                      );
                                    }}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const pos: 'before' | 'after' =
                                        e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                                      handleTreeDrop(tier, { type: 'subitem', id: sub.id, position: pos });
                                    }}
                                    onDragEnd={() => {
                                      setDraggedBlock(null);
                                      setDragOverTier(null);
                                      setDragOverTarget(null);
                                    }}
                                    className={`group/block priority-block relative rounded-lg border ${
                                      isDraggingSub
                                        ? 'priority-block-dragging border-amber-400/60 bg-amber-500/5'
                                        : isSubExpanded
                                        ? 'border-amber-500/45 bg-amber-500/12 shadow-lg'
                                        : 'border-amber-500/25 bg-amber-500/[0.07] hover:bg-amber-500/12 hover:border-amber-400/45'
                                    } ${isSubLanded ? 'priority-block-landed' : ''} ${
                                      sub.is_completed && !isSubExpanded ? 'opacity-60' : ''
                                    }`}
                                    style={{
                                      ['--block-accent' as any]: '#F59E0B',
                                      ['--land-accent' as any]: '#F59E0B',
                                      borderLeft: '3px solid #F59E0B',
                                    }}
                                  >
                                    {isSubTargetBefore && (
                                      <div
                                        className="priority-drop-rail -top-2"
                                        style={{
                                          backgroundColor: cfg.accent,
                                          boxShadow: `0 0 10px ${cfg.accent}, 0 0 3px #ffffff`,
                                        }}
                                      />
                                    )}
                                    {isSubTargetAfter && (
                                      <div
                                        className="priority-drop-rail -bottom-2"
                                        style={{
                                          backgroundColor: cfg.accent,
                                          boxShadow: `0 0 10px ${cfg.accent}, 0 0 3px #ffffff`,
                                        }}
                                      />
                                    )}

                                    <div
                                      role="button"
                                      tabIndex={0}
                                      onClick={() => toggleTreeBlockExpand(subKey)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault();
                                          toggleTreeBlockExpand(subKey);
                                        }
                                      }}
                                      className="px-2.5 py-2 flex items-center gap-2 cursor-grab active:cursor-grabbing select-none"
                                      title={isEn ? 'Click to view details / Drag to reorder or change priority' : 'クリックで詳細を表示 / ドラッグで優先度を入れ替え'}
                                    >
                                      <GripVertical
                                        size={14}
                                        className="text-amber-400/75 group-hover/block:text-amber-300 flex-shrink-0 transition-colors"
                                      />
                                      <span
                                        className={`flex-1 min-w-0 text-xs font-medium leading-snug break-words ${
                                          sub.is_completed ? 'line-through text-gray-400' : 'text-gray-100'
                                        }`}
                                      >
                                        {sub.name}
                                      </span>
                                      {isSubExpanded ? (
                                        <ChevronDown size={13} className="text-gray-400 flex-shrink-0" />
                                      ) : (
                                        <ChevronRight size={13} className="text-gray-500 flex-shrink-0" />
                                      )}
                                    </div>

                                    {isSubExpanded && (
                                      <div
                                        className="px-2.5 pb-2.5 pt-2 border-t border-amber-500/20 space-y-2 cursor-default"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <button
                                            type="button"
                                            className="flex items-center gap-1.5 text-xs text-gray-300 hover:text-white"
                                            onClick={() => toggleSubItemComplete(sub)}
                                          >
                                            <span
                                              className="checklist-check flex-shrink-0"
                                              style={{ width: 15, height: 15, borderRadius: 3 }}
                                            >
                                              {sub.is_completed && <CheckCircle2 size={10} style={{ color: 'white' }} />}
                                            </span>
                                            <span>{sub.is_completed ? (isEn ? 'Completed' : '完了済み') : (isEn ? 'Incomplete' : '未完了')}</span>
                                          </button>
                                          <span className="text-[10px] text-gray-400 truncate">
                                            ↳ {sub.parent_item_name} ({sub.milestone_name})
                                          </span>
                                        </div>

                                        {renderLiteratureBadge(sub)}

                                        <div className="flex items-center justify-between pt-1.5 border-t border-white/10">
                                          {renderPriorityControl(
                                            sub.priority || 'NEXT',
                                            sub.name,
                                            () => handleSubItemPriorityChange(sub.id, getPromotedTier(sub.priority), sub.name),
                                            () => handleSubItemPriorityChange(sub.id, getDemotedTier(sub.priority), sub.name),
                                            (newTier) => handleSubItemPriorityChange(sub.id, newTier, sub.name),
                                            `detached-sub-${sub.id}`,
                                            'subitem'
                                          )}

                                          <div className="flex items-center gap-1">
                                            <button
                                              type="button"
                                              className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10"
                                              onClick={() => {
                                                setEditingSubItem(sub);
                                                setSubItemForm({
                                                  name: sub.name,
                                                  data_type: sub.data_type,
                                                  target_count: sub.target_count || 1,
                                                  current_count: sub.current_count || 0,
                                                  unit: sub.unit || '',
                                                  priority: (sub.priority || 'NEXT') as PriorityTier,
                                                  literature_id: sub.literature_id || null,
                                                  literature_title: sub.literature_title || ''
                                                });
                                                setCurrentParentItemId(sub.milestone_item_id);
                                                setShowSubItemModal(true);
                                              }}
                                              title={t('common.edit')}
                                            >
                                              <Edit size={12} />
                                            </button>
                                            <button
                                              type="button"
                                              className="p-1 rounded text-gray-400 hover:text-rose-400 hover:bg-white/10"
                                              onClick={() => deleteSubItem(sub.id)}
                                              title={t('common.delete')}
                                            >
                                              <Trash2 size={12} />
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* VIEW 2: BY MILESTONE (CLASSIC VIEW WITH PROMOTED PRIORITIES)               */}
        {/* ========================================================================= */}
        {viewMode === 'milestones' && (
          <div>
            {milestones.length === 0 ? (
              <div className="empty-state">
                <Target size={64} />
                <h3 className="empty-state-title">{t('milestones.noMilestones')}</h3>
                <p className="empty-state-description">{t('milestones.noMilestonesDesc')}</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
                {milestones.map(ms => {
                  const progress = getProgress(ms);
                  const daysLeft = getDaysLeft(ms.deadline);
                  const isExpanded = expandedMs.has(ms.id);
                  const isStandalone = !!ms.is_standalone || ms.name === '独立タスク';

                  return (
                    <div
                      key={ms.id}
                      id={`milestone-${ms.id}`}
                      className={`card animate-slide-up transition-all duration-500 ${
                        highlightedMsId === ms.id ? 'ring-2 ring-purple-500 ring-offset-2 ring-offset-[#0f172a] shadow-xl shadow-purple-500/20' : ''
                      }`}
                      style={isStandalone ? { borderLeft: '4px solid #8B5CF6' } : undefined}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 'var(--space-md)' }}>
                        <div style={{ flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)', marginBottom: 4, flexWrap: 'wrap' }}>
                            <h3 className="card-title flex items-center gap-1.5">
                              {isStandalone && <span>📌</span>}
                              <span>{isStandalone && isEn && ms.name === '独立タスク' ? t('milestones.standaloneTasks', 'Standalone Tasks') : ms.name}</span>
                            </h3>
                            {isStandalone && (
                              <span className="badge badge-primary text-[10px]">
                                {t('milestones.standaloneTag')}
                              </span>
                            )}
                            {!isStandalone && daysLeft !== null && (
                              <span className={`badge ${daysLeft < 0 ? 'badge-danger' : daysLeft < 7 ? 'badge-warning' : 'badge-info'}`}>
                                {daysLeft < 0 ? t('milestones.overdue') : t('milestones.daysRemaining', { count: daysLeft })}
                              </span>
                            )}
                            {!isStandalone && ms.deadline && (
                              <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-secondary)' }}>
                                {t('milestones.deadlineDate', {
                                  date: new Date(ms.deadline + 'T00:00:00').toLocaleDateString(
                                    isEn ? 'en-US' : 'ja-JP',
                                    { year: 'numeric', month: 'short', day: 'numeric' }
                                  )
                                })}
                              </span>
                            )}
                          </div>
                          {ms.description && (
                            <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--text-secondary)' }}>
                              {ms.description}
                            </p>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: 'var(--space-xs)', alignItems: 'center' }}>
                          {/* Progress ring */}
                          <svg width="48" height="48" className="progress-ring">
                            <circle className="progress-ring-bg" cx="24" cy="24" r="20" strokeWidth="4" />
                            <circle
                              className="progress-ring-fill"
                              cx="24"
                              cy="24"
                              r="20"
                              strokeWidth="4"
                              strokeDasharray={`${2 * Math.PI * 20}`}
                              strokeDashoffset={`${2 * Math.PI * 20 * (1 - progress / 100)}`}
                              style={{ stroke: progress === 100 ? 'var(--color-secondary)' : 'var(--color-primary)' }}
                            />
                            <text
                              x="24"
                              y="24"
                              textAnchor="middle"
                              dominantBaseline="central"
                              style={{
                                fill: 'var(--text-primary)',
                                fontSize: '11px',
                                fontWeight: 600,
                                transform: 'rotate(90deg)',
                                transformOrigin: 'center'
                              }}
                            >
                              {progress}%
                            </text>
                          </svg>

                          {!isStandalone && (
                            <>
                              {!showArchived ? (
                                <button
                                  className="btn btn-secondary btn-sm"
                                  style={{ padding: '4px 8px', fontSize: '12px' }}
                                  onClick={async () => {
                                    if (window.confirm(t('milestones.confirmArchive'))) {
                                      try {
                                        await api.put(`/milestones/${ms.id}`, { ...ms, status: 'archived' });
                                        addToast('success', t('milestones.archiveSuccess'));
                                        fetchMilestones();
                                      } catch (e) {
                                        addToast('error', t('common.errorOccurred'));
                                      }
                                    }
                                  }}
                                >
                                  <CheckCircle2 size={14} style={{ marginRight: 4 }} />
                                  {t('milestones.archive')}
                                </button>
                              ) : (
                                <button
                                  className="btn btn-warning btn-sm"
                                  style={{ padding: '4px 8px', fontSize: '12px' }}
                                  onClick={async () => {
                                    try {
                                      await api.put(`/milestones/${ms.id}`, { ...ms, status: 'active' });
                                      addToast('success', t('milestones.unarchiveSuccess'));
                                      fetchMilestones();
                                    } catch (e) {
                                      addToast('error', t('common.errorOccurred'));
                                    }
                                  }}
                                >
                                  {t('milestones.unarchive')}
                                </button>
                              )}

                              <button
                                className="btn btn-ghost btn-icon btn-sm"
                                style={{ color: 'var(--color-primary)' }}
                                onClick={() => syncSharedMilestone(ms.id)}
                                title={t('milestones.syncToTeam')}
                              >
                                <RefreshCw size={14} />
                              </button>
                              <button
                                className="btn btn-ghost btn-icon btn-sm"
                                style={{ color: 'var(--color-warning)' }}
                                onClick={() => unshareSharedMilestone(ms.id)}
                                title={t('common.unshare')}
                              >
                                <Unlink size={14} />
                              </button>
                              <button
                                className="btn btn-ghost btn-icon btn-sm"
                                style={{ color: 'var(--color-info)' }}
                                onClick={() => setShareTarget({ id: ms.id, name: ms.name })}
                                title={t('common.share', 'Share')}
                              >
                                <Share2 size={14} />
                              </button>
                              <button
                                className="btn btn-ghost btn-icon btn-sm"
                                onClick={() => {
                                  setEditingMs(ms);
                                  setMsForm({ name: ms.name, description: ms.description, deadline: ms.deadline || '' });
                                  setShowModal(true);
                                }}
                              >
                                <Edit size={14} />
                              </button>
                              <button
                                className="btn btn-ghost btn-icon btn-sm"
                                style={{ color: 'var(--color-danger)' }}
                                onClick={async () => {
                                  if (window.confirm(t('common.confirmDelete'))) {
                                    try {
                                      await api.delete(`/milestones/${ms.id}`);
                                      addToast('success', t('common.deletedSuccessfully'));
                                      fetchMilestones();
                                    } catch (e) {
                                      addToast('error', t('common.errorOccurred'));
                                    }
                                  }
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            </>
                          )}

                          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => toggleExpand(ms.id)}>
                            {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </button>
                        </div>
                      </div>

                      <div className="progress-bar" style={{ marginBottom: 'var(--space-md)' }}>
                        <div
                          className="progress-bar-fill"
                          style={{
                            width: `${progress}%`,
                            background: progress === 100 ? 'var(--color-secondary)' : undefined
                          }}
                        />
                      </div>

                      {isExpanded && (
                        <div>
                          {(!ms.items || ms.items.length === 0) ? (
                            <p style={{ color: 'var(--text-tertiary)', fontSize: 'var(--font-size-sm)', textAlign: 'center', padding: 'var(--space-md)' }}>
                              {t('milestones.noItems')}
                            </p>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
                              {ms.items.map(item => {
                                const itemPriority = (item.priority || 'NEXT') as PriorityTier;
                                return (
                                  <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 'var(--space-sm)' }}>
                                    <div
                                      id={`milestone-item-${item.id}`}
                                      className={`transition-all duration-500 rounded-lg ${
                                        highlightedItemId === item.id
                                          ? 'ring-2 ring-purple-500 bg-purple-500/15 shadow-lg shadow-purple-500/25 border-purple-400'
                                          : ''
                                      }`}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 'var(--space-md)',
                                        padding: 'var(--space-sm) var(--space-md)',
                                        borderRadius: 'var(--border-radius-md)',
                                        border: highlightedItemId === item.id ? '1px solid #a855f7' : '1px solid var(--border-default)',
                                        opacity: item.is_completed ? 0.6 : 1
                                      }}
                                    >
                                      {item.data_type === 'qualitative' || item.data_type === 'task' ? (
                                        <button
                                          className="checklist-check"
                                          onClick={() => toggleItemComplete(item)}
                                          style={{ width: 22, height: 22 }}
                                        >
                                          {item.is_completed && <CheckCircle2 size={14} style={{ color: 'white', opacity: 1 }} />}
                                        </button>
                                      ) : (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                          <button
                                            className="btn btn-ghost btn-icon btn-sm"
                                            onClick={() => updateItemCount(item, Math.max(0, item.current_count - 1))}
                                            disabled={item.current_count <= 0}
                                          >
                                            <MinusCircle size={16} />
                                          </button>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: 2, fontWeight: 600 }}>
                                            <input
                                              type="number"
                                              min={0}
                                              className="form-input"
                                              style={{
                                                width: 52,
                                                height: 28,
                                                padding: '2px 4px',
                                                textAlign: 'center',
                                                fontSize: 'var(--font-size-sm)',
                                                fontWeight: 'bold',
                                                borderRadius: 'var(--border-radius-sm)'
                                              }}
                                              defaultValue={item.current_count}
                                              key={`item-count-${item.id}-${item.current_count}`}
                                              onBlur={(e) => {
                                                const val = parseInt(e.target.value, 10);
                                                if (!isNaN(val) && val >= 0 && val !== item.current_count) {
                                                  updateItemCount(item, val);
                                                } else {
                                                  e.target.value = String(item.current_count);
                                                }
                                              }}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                  (e.target as HTMLInputElement).blur();
                                                }
                                              }}
                                            />
                                            <span style={{ color: 'var(--text-secondary)' }}>/{item.target_count}</span>
                                            {item.unit && (
                                              <span style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'normal', color: 'var(--text-secondary)', marginLeft: 2 }}>
                                                {item.unit}
                                              </span>
                                            )}
                                          </div>
                                          <button
                                            className="btn btn-ghost btn-icon btn-sm"
                                            onClick={() => updateItemCount(item, item.current_count + 1)}
                                          >
                                            <Plus size={16} />
                                          </button>
                                        </div>
                                      )}

                                      <div style={{ flex: 1 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)', flexWrap: 'wrap' }}>
                                          <span style={{ fontSize: 'var(--font-size-sm)', textDecoration: item.is_completed ? 'line-through' : 'none' }}>
                                            {item.name}
                                          </span>
                                          <span className={`badge ${item.data_type === 'qualitative' ? 'badge-primary' : item.data_type === 'quantitative' ? 'badge-info' : 'badge-warning'}`}>
                                            {item.data_type === 'task' ? t('milestones.task') : t(`milestones.${item.data_type}`)}
                                          </span>
                                        </div>
                                        {renderLiteratureBadge(item)}
                                        {item.data_type === 'quantitative' && (
                                          <div className="progress-bar" style={{ width: 80, marginTop: 4 }}>
                                            <div
                                              className="progress-bar-fill"
                                              style={{ width: `${Math.min(100, (item.current_count / item.target_count) * 100)}%` }}
                                            />
                                          </div>
                                        )}
                                      </div>

                                      {/* Priority Badge with Promote / Demote */}
                                      {renderPriorityControl(
                                        itemPriority,
                                        item.name,
                                        () => handleItemPriorityChange(item.id, getPromotedTier(itemPriority), item.name),
                                        () => handleItemPriorityChange(item.id, getDemotedTier(itemPriority), item.name),
                                        (newTier) => handleItemPriorityChange(item.id, newTier, item.name),
                                        `ms-item-${item.id}`,
                                        'item'
                                      )}

                                      <div style={{ display: 'flex', gap: 4 }}>
                                        <button
                                          className="btn btn-ghost btn-icon btn-sm"
                                          onClick={() => {
                                            setEditingItem(item);
                                            setItemForm({
                                              name: item.name,
                                              data_type: item.data_type,
                                              target_count: item.target_count || 1,
                                              current_count: item.current_count || 0,
                                              unit: item.unit || '',
                                              priority: itemPriority,
                                              milestone_id: ms.id
                                            });
                                            setCurrentMsId(item.milestone_id);
                                            setShowItemModal(true);
                                          }}
                                        >
                                          <Edit size={14} />
                                        </button>
                                        <button
                                          className="btn btn-ghost btn-icon btn-sm"
                                          style={{ color: 'var(--color-danger)' }}
                                          onClick={async () => {
                                            if (window.confirm(t('common.confirmDelete'))) {
                                              await api.delete(`/milestones/items/${item.id}`);
                                              fetchMilestones();
                                            }
                                          }}
                                        >
                                          <Trash2 size={14} />
                                        </button>
                                      </div>
                                    </div>

                                    {/* Sub Items */}
                                    <div style={{ marginLeft: 'var(--space-xl)', borderLeft: '2px solid var(--border-default)', paddingLeft: 'var(--space-md)' }}>
                                      {item.sub_items && item.sub_items.map((sub: any) => {
                                        const subPriority = (sub.priority || 'NEXT') as PriorityTier;
                                        return (
                                          <div
                                            key={sub.id}
                                            id={`milestone-subitem-${sub.id}`}
                                            className={`transition-all duration-500 rounded-md px-1 py-0.5 ${
                                              highlightedSubItemId === sub.id
                                                ? 'ring-2 ring-indigo-400 bg-indigo-500/20 shadow-md shadow-indigo-500/25 border border-indigo-400/50'
                                                : ''
                                            }`}
                                            style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 'var(--space-xs)' }}
                                          >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)', padding: '4px 0', opacity: sub.is_completed ? 0.6 : 1 }}>
                                              {sub.data_type === 'qualitative' || sub.data_type === 'task' ? (
                                                <button
                                                  className="checklist-check"
                                                  onClick={() => toggleSubItemComplete(sub)}
                                                  style={{ width: 16, height: 16 }}
                                                >
                                                  {sub.is_completed && <CheckCircle2 size={10} style={{ color: 'white', opacity: 1 }} />}
                                                </button>
                                              ) : (
                                                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                                  <button
                                                    className="btn btn-ghost btn-icon btn-sm"
                                                    onClick={() => updateSubItemCount(sub, Math.max(0, sub.current_count - 1))}
                                                    disabled={sub.current_count <= 0}
                                                  >
                                                    <MinusCircle size={14} />
                                                  </button>
                                                  <div style={{ display: 'flex', alignItems: 'center', gap: 2, fontWeight: 600, fontSize: 'var(--font-size-xs)' }}>
                                                    <input
                                                      type="number"
                                                      min={0}
                                                      className="form-input"
                                                      style={{
                                                        width: 46,
                                                        height: 24,
                                                        padding: '1px 3px',
                                                        textAlign: 'center',
                                                        fontSize: 'var(--font-size-xs)',
                                                        fontWeight: 'bold',
                                                        borderRadius: 'var(--border-radius-sm)'
                                                      }}
                                                      defaultValue={sub.current_count}
                                                      key={`subitem-count-${sub.id}-${sub.current_count}`}
                                                      onBlur={(e) => {
                                                        const val = parseInt(e.target.value, 10);
                                                        if (!isNaN(val) && val >= 0 && val !== sub.current_count) {
                                                          updateSubItemCount(sub, val);
                                                        } else {
                                                          e.target.value = String(sub.current_count);
                                                        }
                                                      }}
                                                      onKeyDown={(e) => {
                                                        if (e.key === 'Enter') {
                                                          (e.target as HTMLInputElement).blur();
                                                        }
                                                      }}
                                                    />
                                                    <span style={{ color: 'var(--text-secondary)' }}>/{sub.target_count}</span>
                                                    {sub.unit && (
                                                      <span style={{ fontWeight: 'normal', color: 'var(--text-secondary)', marginLeft: 2 }}>
                                                        {sub.unit}
                                                      </span>
                                                    )}
                                                  </div>
                                                  <button
                                                    className="btn btn-ghost btn-icon btn-sm"
                                                    onClick={() => updateSubItemCount(sub, sub.current_count + 1)}
                                                  >
                                                    <Plus size={14} />
                                                  </button>
                                                </div>
                                              )}

                                              <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
                                                <span style={{ fontSize: 'var(--font-size-xs)', textDecoration: sub.is_completed ? 'line-through' : 'none' }}>
                                                  {sub.name}
                                                </span>
                                                <span
                                                  className={`badge ${sub.data_type === 'qualitative' ? 'badge-primary' : sub.data_type === 'quantitative' ? 'badge-info' : 'badge-warning'}`}
                                                  style={{ transform: 'scale(0.8)', transformOrigin: 'left' }}
                                                >
                                                  {sub.data_type === 'task' ? t('milestones.task') : t(`milestones.${sub.data_type}`)}
                                                </span>
                                              </div>
                                              {renderLiteratureBadge(sub)}

                                              {/* Subitem Priority Control */}
                                              {renderPriorityControl(
                                                subPriority,
                                                sub.name,
                                                () => handleSubItemPriorityChange(sub.id, getPromotedTier(subPriority), sub.name),
                                                () => handleSubItemPriorityChange(sub.id, getDemotedTier(subPriority), sub.name),
                                                (newTier) => handleSubItemPriorityChange(sub.id, newTier, sub.name),
                                                `ms-sub-${sub.id}`,
                                                'subitem'
                                              )}

                                              <button
                                                className="btn btn-ghost btn-icon btn-sm"
                                                onClick={() => {
                                                  setEditingSubItem(sub);
                                                  setSubItemForm({
                                                    name: sub.name,
                                                    data_type: sub.data_type,
                                                    target_count: sub.target_count || 1,
                                                    current_count: sub.current_count || 0,
                                                    unit: sub.unit || '',
                                                    priority: subPriority
                                                  });
                                                  setCurrentParentItemId(item.id);
                                                  setShowSubItemModal(true);
                                                }}
                                              >
                                                <Edit size={14} />
                                              </button>
                                              <button
                                                className="btn btn-ghost btn-icon btn-sm"
                                                style={{ color: 'var(--color-danger)', padding: 2 }}
                                                onClick={() => deleteSubItem(sub.id)}
                                              >
                                                <Trash2 size={12} />
                                              </button>
                                            </div>

                                            {sub.data_type === 'quantitative' && (
                                              <div className="progress-bar" style={{ width: 60, marginTop: 2, height: 4 }}>
                                                <div
                                                  className="progress-bar-fill"
                                                  style={{ width: `${Math.min(100, (sub.current_count / sub.target_count) * 100)}%` }}
                                                />
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })}

                                      <div style={{ display: 'flex', gap: 'var(--space-xs)', marginTop: 4 }}>
                                        <button
                                          className="btn btn-ghost btn-sm"
                                          style={{ fontSize: 'var(--font-size-xs)' }}
                                          onClick={() => {
                                            setCurrentParentItemId(item.id);
                                            setEditingSubItem(null);
                                            setSubItemForm({
                                              name: '',
                                              data_type: 'qualitative',
                                              target_count: 1,
                                              current_count: 0,
                                              unit: '',
                                              priority: itemPriority
                                            });
                                            setShowSubItemModal(true);
                                          }}
                                        >
                                          <Plus size={12} /> {t('milestones.addSubItem')}
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                        <div style={{ display: 'flex', gap: 'var(--space-sm)', marginTop: 'var(--space-md)' }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setCurrentMsId(ms.id);
                              setEditingItem(null);
                              setItemForm({
                                name: '',
                                data_type: 'qualitative',
                                target_count: 3,
                                current_count: 0,
                                unit: '',
                                priority: 'NEXT',
                                milestone_id: ms.id,
                                literature_id: null,
                                literature_title: ''
                              });
                              setShowItemModal(true);
                            }}
                          >
                            <Plus size={14} /> {t('milestones.addItem')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm text-indigo-400 hover:bg-indigo-500/10 border border-indigo-500/30 flex items-center gap-1"
                            onClick={() => {
                              setLitModalDefaultMilestoneId(ms.id);
                              setLitModalDefaultPriority('NEXT');
                              setShowLiteratureModal(true);
                            }}
                          >
                            <BookOpen size={14} /> {t('milestones.addLiteratureTask')}
                          </button>
                        </div>
                      </div>
                    )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Milestone Modal */}
        {showModal && (
          <div className="modal-overlay" onClick={() => setShowModal(false)}>
            <div className="modal" onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h3 className="modal-title">{editingMs ? t('milestones.editMilestone') : t('milestones.addMilestone')}</h3>
                <button className="btn btn-ghost btn-icon" onClick={() => setShowModal(false)}>×</button>
              </div>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">{t('milestones.milestoneName')} *</label>
                  <input
                    className="form-input"
                    value={msForm.name}
                    onChange={e => setMsForm({ ...msForm, name: e.target.value })}
                    placeholder={t('milestones.milestoneNamePlaceholder')}
                    autoFocus
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('common.description')}</label>
                  <textarea
                    className="form-textarea"
                    value={msForm.description}
                    onChange={e => setMsForm({ ...msForm, description: e.target.value })}
                    rows={2}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('milestones.deadline')}</label>
                  <DateInput value={msForm.deadline} onChange={val => setMsForm({ ...msForm, deadline: val })} />
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-secondary" onClick={() => setShowModal(false)}>{t('common.cancel')}</button>
                <button className="btn btn-primary" onClick={handleMsSubmit} disabled={!msForm.name.trim()}>
                  {editingMs ? t('common.save') : t('common.create')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Item Modal (Task / Standalone Task) */}
        {showItemModal && (
          <div className="modal-overlay" onClick={() => setShowItemModal(false)}>
            <div className="modal" onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h3 className="modal-title">
                  {editingItem ? t('milestones.editItem') : t('milestones.addItem')}
                </h3>
                <button className="btn btn-ghost btn-icon" onClick={() => setShowItemModal(false)}>×</button>
              </div>
              <div className="modal-body">
                {/* Target Milestone Selection */}
                <div className="form-group">
                  <label className="form-label font-bold text-gray-200">
                    {t('milestones.targetMilestone')}
                  </label>
                  <select
                    className="form-select text-sm"
                    value={itemForm.milestone_id}
                    onChange={e => {
                      const v = e.target.value;
                      setItemForm({
                        ...itemForm,
                        milestone_id: v === 'standalone' ? 'standalone' : Number(v)
                      });
                    }}
                  >
                    <option value="standalone">📌 {t('milestones.noMilestone')}</option>
                    {milestones.filter(m => !m.is_standalone && m.name !== '独立タスク').map(m => (
                      <option key={m.id} value={m.id}>🎯 {m.name}</option>
                    ))}
                  </select>
                </div>

                {/* Priority Selection */}
                <div className="form-group">
                  <label className="form-label font-bold text-gray-200">
                    {t('milestones.priority')}
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {PRIORITY_ORDER.map(tier => {
                      const cfg = PRIORITY_CONFIG[tier];
                      const TierIcon = cfg.icon;
                      const isSelected = itemForm.priority === tier;
                      return (
                        <button
                          key={tier}
                          type="button"
                          onClick={() => setItemForm({ ...itemForm, priority: tier })}
                          className={`p-2 rounded-lg border text-center transition-all flex flex-col items-center gap-1 ${
                            isSelected ? 'ring-2 ring-indigo-500 font-bold scale-[1.02]' : 'opacity-70 hover:opacity-100'
                          }`}
                          style={{
                            backgroundColor: isSelected ? `${cfg.accent}20` : 'rgba(255,255,255,0.03)',
                            borderColor: isSelected ? cfg.accent : 'rgba(255,255,255,0.1)',
                            color: cfg.color
                          }}
                        >
                          <TierIcon size={16} />
                          <span className="text-xs">{cfg.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="form-group">
                {/* Literature Link Section */}
                <div className="form-group p-3 bg-white/5 rounded-xl border border-white/10">
                  <label className="text-xs font-semibold text-gray-300 block mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
                      {t('milestones.linkedLiterature', isEn ? 'Link with Literature' : '文献管理との連携')}
                    </span>
                    {itemForm.literature_id && (
                      <button
                        type="button"
                        onClick={() => setItemForm({ ...itemForm, literature_id: null, literature_title: '' })}
                        className="text-[11px] text-rose-400 hover:text-rose-300 transition-colors"
                      >
                        {t('milestones.removeLiteratureLink', isEn ? 'Unlink' : '連携解除')}
                      </button>
                    )}
                  </label>

                  <select
                    className="form-select text-xs w-full bg-black/40 border border-white/10 text-white rounded-lg px-3 py-2 outline-none focus:border-indigo-500"
                    value={itemForm.literature_id || ''}
                    onChange={e => {
                      const val = e.target.value ? Number(e.target.value) : null;
                      const selected = literaturesList.find(l => l.id === val);
                      setItemForm({
                        ...itemForm,
                        literature_id: val,
                        literature_title: selected ? selected.title : '',
                        name: (!itemForm.name.trim() && selected)
                          ? `${isEn ? '[Paper] ' : '【論文読了】'}${selected.authors ? selected.authors.split(',')[0] + ' et al.' : ''} (${selected.year || ''}) ${selected.title}`
                          : itemForm.name
                      });
                    }}
                  >
                    <option value="">{t('common.none', isEn ? 'None (no link)' : 'なし（連携しない）')}</option>
                    {literaturesList.map(lit => (
                      <option key={lit.id} value={lit.id}>
                        {lit.year ? `[${lit.year}] ` : ''}{lit.title} {lit.authors ? `- ${lit.authors.split(',')[0]}` : ''}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-gray-400 block mt-1">
                    {t('milestones.linkLiteratureHelp', isEn ? 'Completing this task will automatically update the paper reading status in Literature.' : 'このタスクを完了すると、文献管理の読了ステータスも自動で更新されます。')}
                  </span>
                </div>

                  <label className="form-label font-bold text-gray-200">{t('milestones.itemName')} *</label>
                  <input
                    className="form-input"
                    value={itemForm.name}
                    onChange={e => setItemForm({ ...itemForm, name: e.target.value })}
                    placeholder={t('milestones.itemNamePlaceholder')}
                    autoFocus
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">{t('milestones.itemType')}</label>
                  <select
                    className="form-input"
                    value={itemForm.data_type}
                    onChange={e => setItemForm({ ...itemForm, data_type: e.target.value as any })}
                  >
                    <option value="qualitative">{t('milestones.qualitative')}</option>
                    <option value="quantitative">{t('milestones.quantitative')}</option>
                    <option value="task">{t('milestones.task')}</option>
                  </select>
                </div>

                {itemForm.data_type === 'quantitative' && (
                  <div style={{ display: 'flex', gap: 'var(--space-md)' }}>
                    <div className="form-group" style={{ flex: 1 }}>
                      <label className="form-label">{t('milestones.targetCount')}</label>
                      <input
                        className="form-input"
                        type="number"
                        min="1"
                        value={itemForm.target_count}
                        onChange={e => setItemForm({ ...itemForm, target_count: parseInt(e.target.value) || 1 })}
                      />
                    </div>
                    <div className="form-group" style={{ flex: 1 }}>
                      <label className="form-label">{t('milestones.unitLabel')}</label>
                      <input
                        className="form-input"
                        value={itemForm.unit}
                        onChange={e => setItemForm({ ...itemForm, unit: e.target.value })}
                        placeholder={t('milestones.unitPlaceholder')}
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button className="btn btn-secondary" onClick={() => setShowItemModal(false)}>{t('common.cancel')}</button>
                <button className="btn btn-primary" onClick={handleItemSubmit} disabled={!itemForm.name.trim()}>
                  {editingItem ? t('common.save') : t('common.create')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SubItem Modal */}
        {showSubItemModal && (
          <div className="modal-overlay" onClick={() => setShowSubItemModal(false)}>
            <div className="modal" onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h3 className="modal-title">
                  {editingSubItem ? t('milestones.editSubItem') : t('milestones.addSubItem')}
                </h3>
                <button
                  className="btn btn-ghost btn-icon"
                  onClick={() => { setShowSubItemModal(false); setEditingSubItem(null); }}
                >
                  ×
                </button>
              </div>
              <div className="modal-body">
                {/* Priority Selection for Subtask */}
                <div className="form-group">
                  <label className="form-label font-bold text-gray-200">
                    {t('milestones.priority')}
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {PRIORITY_ORDER.map(tier => {
                      const cfg = PRIORITY_CONFIG[tier];
                      const TierIcon = cfg.icon;
                      const isSelected = subItemForm.priority === tier;
                      return (
                        <button
                          key={tier}
                          type="button"
                          onClick={() => setSubItemForm({ ...subItemForm, priority: tier })}
                          className={`p-2 rounded-lg border text-center transition-all flex flex-col items-center gap-1 ${
                            isSelected ? 'ring-2 ring-indigo-500 font-bold scale-[1.02]' : 'opacity-70 hover:opacity-100'
                          }`}
                          style={{
                            backgroundColor: isSelected ? `${cfg.accent}20` : 'rgba(255,255,255,0.03)',
                            borderColor: isSelected ? cfg.accent : 'rgba(255,255,255,0.1)',
                            color: cfg.color
                          }}
                        >
                          <TierIcon size={16} />
                          <span className="text-xs">{cfg.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="form-group">
                {/* Subtask Literature Link Section */}
                <div className="form-group p-3 bg-white/5 rounded-xl border border-white/10">
                  <label className="text-xs font-semibold text-gray-300 block mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
                      {t('milestones.linkedLiterature', isEn ? 'Link with Literature' : '文献管理との連携')}
                    </span>
                    {subItemForm.literature_id && (
                      <button
                        type="button"
                        onClick={() => setSubItemForm({ ...subItemForm, literature_id: null, literature_title: '' })}
                        className="text-[11px] text-rose-400 hover:text-rose-300 transition-colors"
                      >
                        {t('milestones.removeLiteratureLink', isEn ? 'Unlink' : '連携解除')}
                      </button>
                    )}
                  </label>

                  <select
                    className="form-select text-xs w-full bg-black/40 border border-white/10 text-white rounded-lg px-3 py-2 outline-none focus:border-indigo-500"
                    value={subItemForm.literature_id || ''}
                    onChange={e => {
                      const val = e.target.value ? Number(e.target.value) : null;
                      const selected = literaturesList.find(l => l.id === val);
                      setSubItemForm({
                        ...subItemForm,
                        literature_id: val,
                        literature_title: selected ? selected.title : '',
                        name: (!subItemForm.name.trim() && selected)
                          ? `${isEn ? '[Paper] ' : '【論文読了】'}${selected.authors ? selected.authors.split(',')[0] + ' et al.' : ''} (${selected.year || ''}) ${selected.title}`
                          : subItemForm.name
                      });
                    }}
                  >
                    <option value="">{t('common.none', isEn ? 'None (no link)' : 'なし（連携しない）')}</option>
                    {literaturesList.map(lit => (
                      <option key={lit.id} value={lit.id}>
                        {lit.year ? `[${lit.year}] ` : ''}{lit.title} {lit.authors ? `- ${lit.authors.split(',')[0]}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                  <label className="form-label font-bold text-gray-200">{t('milestones.itemName')} *</label>
                  <input
                    className="form-input"
                    value={subItemForm.name}
                    onChange={e => setSubItemForm({ ...subItemForm, name: e.target.value })}
                    placeholder={t('milestones.subItemNamePlaceholder')}
                    autoFocus
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">{t('milestones.itemType')}</label>
                  <select
                    className="form-input"
                    value={subItemForm.data_type}
                    onChange={e => setSubItemForm({ ...subItemForm, data_type: e.target.value as any })}
                  >
                    <option value="qualitative">{t('milestones.qualitative')}</option>
                    <option value="quantitative">{t('milestones.quantitative')}</option>
                    <option value="task">{t('milestones.task')}</option>
                  </select>
                </div>

                {subItemForm.data_type === 'quantitative' && (
                  <div style={{ display: 'flex', gap: 'var(--space-md)' }}>
                    <div className="form-group" style={{ flex: 1 }}>
                      <label className="form-label">{t('milestones.targetCount')}</label>
                      <input
                        className="form-input"
                        type="number"
                        min="1"
                        value={subItemForm.target_count}
                        onChange={e => setSubItemForm({ ...subItemForm, target_count: parseInt(e.target.value) || 1 })}
                      />
                    </div>
                    <div className="form-group" style={{ flex: 1 }}>
                      <label className="form-label">{t('milestones.unitLabel')}</label>
                      <input
                        className="form-input"
                        value={subItemForm.unit}
                        onChange={e => setSubItemForm({ ...subItemForm, unit: e.target.value })}
                        placeholder={t('milestones.unitPlaceholder')}
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button className="btn btn-secondary" onClick={() => setShowSubItemModal(false)}>{t('common.cancel')}</button>
                <button className="btn btn-primary" onClick={handleSubItemSubmit} disabled={!subItemForm.name.trim()}>
                  {editingSubItem ? t('common.save') : t('common.create')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Share Modal */}
      {shareTarget && (
        <ShareModal
          isOpen={true}
          onClose={() => setShareTarget(null)}
          itemType="milestones"
          localItemId={shareTarget.id}
          itemName={shareTarget.name}
          onSuccess={() => setShareTarget(null)}
        />
      )}

      {/* Import Modal */}
      <ImportModal
        isOpen={showImport}
        onClose={() => setShowImport(false)}
        itemType="milestones"
        onSuccess={() => { setShowImport(false); fetchMilestones(); }}
      />

      {/* Literature Task Modal */}
      <LiteratureTaskModal
        isOpen={showLiteratureModal}
        onClose={() => setShowLiteratureModal(false)}
        milestones={milestones}
        defaultMilestoneId={litModalDefaultMilestoneId}
        defaultPriority={litModalDefaultPriority}
        onSuccess={(msg) => {
          if (msg) addToast('success', msg);
          fetchMilestones();
        }}
      />
    </>
  );
}
