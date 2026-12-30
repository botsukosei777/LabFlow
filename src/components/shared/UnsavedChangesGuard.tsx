import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useBlocker, type Location } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Save, Loader2, LogOut, X } from 'lucide-react';

export interface UseUnsavedChangesGuardOptions {
  /** Whether there are currently unsaved changes */
  isDirty: boolean;
  /** Called when user chooses "Save & Leave". Return false to abort leaving if saving failed. */
  onSave: () => Promise<boolean | void>;
  /** Display name of the document/sheet being edited */
  itemName?: string;
  /** Optional predicate to decide whether a route change should be blocked (defaults to pathname or search change) */
  shouldBlockRoute?: (args: { currentLocation: Location; nextLocation: Location }) => boolean;
}

export interface UnsavedChangesGuardState {
  /** True while the confirmation modal is currently displayed */
  isOpen: boolean;
  /** True while saving before proceeding */
  saving: boolean;
  /** Wrap an in-page switch action (e.g. switching manuscript or DB tab) so it prompts when dirty */
  confirmAction: (action: () => void) => void;
  /** Modal component element ready to render inside JSX */
  modal: React.ReactNode;
}

export function useUnsavedChangesGuard({
  isDirty,
  onSave,
  itemName,
  shouldBlockRoute,
}: UseUnsavedChangesGuardOptions): UnsavedChangesGuardState {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');

  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [saving, setSaving] = useState(false);

  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  // 1. Intercept React Router navigations (Sidebar, tabs, Ctrl+K, browser back/forward)
  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }: { currentLocation: Location; nextLocation: Location }) => {
        if (!isDirtyRef.current) return false;
        if (shouldBlockRoute) {
          return shouldBlockRoute({ currentLocation, nextLocation });
        }
        return (
          currentLocation.pathname !== nextLocation.pathname ||
          currentLocation.search !== nextLocation.search
        );
      },
      [shouldBlockRoute]
    )
  );

  // 2. Intercept browser tab close / reload
  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const isRouteBlocked = blocker.state === 'blocked';
  const isOpen = isRouteBlocked || pendingAction !== null;

  // 3. Wrap in-page switches (switching active manuscript or database tab)
  const confirmAction = useCallback((action: () => void) => {
    if (!isDirtyRef.current) {
      action();
      return;
    }
    setPendingAction(() => action);
  }, []);

  const handleCancel = useCallback(() => {
    if (saving) return;
    if (blocker.state === 'blocked') {
      blocker.reset();
    }
    setPendingAction(null);
  }, [blocker, saving]);

  const handleDiscardAndLeave = useCallback(() => {
    if (saving) return;
    const nextAct = pendingAction;
    setPendingAction(null);
    if (blocker.state === 'blocked') {
      blocker.proceed();
    } else if (nextAct) {
      nextAct();
    }
  }, [blocker, pendingAction, saving]);

  const handleSaveAndLeave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const result = await onSave();
      if (result === false) {
        return;
      }
      const nextAct = pendingAction;
      setPendingAction(null);
      if (blocker.state === 'blocked') {
        blocker.proceed();
      } else if (nextAct) {
        nextAct();
      }
    } catch (err) {
      console.error('[UnsavedChangesGuard] save failed:', err);
    } finally {
      setSaving(false);
    }
  }, [blocker, onSave, pendingAction, saving]);

  // Close with Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleCancel]);

  const modal = isOpen ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Unsaved changes' : '未保存の変更'}
      className="fixed inset-0 z-[2000] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={handleCancel}
    >
      <div
        className="bg-[#161b22] border border-white/15 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl text-gray-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-300 flex-shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">
                {isEn ? 'Unsaved Changes' : '未保存の変更があります'}
              </h3>
              <p className="text-[11px] text-gray-400">
                {isEn ? 'Do you want to save before leaving?' : 'ページを離れる前に保存しますか？'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleCancel}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-gray-300 leading-relaxed bg-black/25 border border-white/10 rounded-xl px-3.5 py-2.5">
          {itemName
            ? isEn
              ? `"${itemName}" has unsaved edits. If you leave without saving, your recent changes will be lost.`
              : `「${itemName}」に保存されていない変更があります。保存せずに移動すると変更内容が失われます。`
            : isEn
            ? 'You have unsaved edits. If you leave without saving, your recent changes will be lost.'
            : '保存されていない変更があります。保存せずに移動すると変更内容が失われます。'}
        </p>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={handleCancel}
            className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-gray-300 disabled:opacity-40"
          >
            {isEn ? 'Cancel' : 'キャンセル'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleDiscardAndLeave}
            className="px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-xs font-semibold text-red-300 flex items-center gap-1.5 disabled:opacity-40"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{isEn ? 'Leave without saving' : '保存せずに移動'}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAndLeave}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center gap-1.5 shadow disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>
              {saving
                ? isEn
                  ? 'Saving...'
                  : '保存中...'
                : isEn
                ? 'Save & leave'
                : '保存して移動'}
            </span>
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return {
    isOpen,
    saving,
    confirmAction,
    modal,
  };
}
