import { useState, useEffect, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Mail, Globe, Download, Monitor, Moon, Sun, User, Calendar, RefreshCw, Cloud, CloudOff, Link as LinkIcon, Unlink, Lock, Users, Trees, Sparkles, Cpu, Pizza, Gem, Check, Key, ExternalLink, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../contexts/AuthContext';
import { ToastContext } from '../App';
import { type AppTheme, THEME_OPTIONS, applyTheme, getStoredTheme } from '../utils/theme';
import {
  SEASONAL_EVENTS,
  SEASONAL_EVENT_ORDER,
  detectDateSeasonalEvent,
  getSeasonalIconMode,
  setSeasonalIconMode,
  type SeasonalIconMode,
} from '../utils/seasonalEvent';
import { LabFlowLogoSvg } from '../components/shared/LabFlowLogo';

const SEASONAL_PERIOD_EN: Record<string, string> = {
  new_year: 'Jan 1 – Jan 7',
  valentine: 'Feb 12 – Feb 14',
  sakura: 'Mar 25 – Apr 10',
  tsuyu: 'Jun 10 – Jun 30',
  tanabata: 'Jul 1 – Jul 7',
  tsukimi: 'Sep 15 – Sep 25',
  nobel: 'Oct 1 – Oct 14',
  halloween: 'Oct 20 – Oct 31',
  autumn: 'Nov 15 – Dec 5',
  christmas: 'Dec 10 – Dec 25',
};

const AI_MODEL_LABEL_EN: Record<string, string> = {
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen (Recommended · Standard)',
  'gemini-4-neon': 'Gemini 4 Neon (High Accuracy · Polishing)',
  'gemini-4-carbon': 'Gemini 4 Carbon (Advanced Reasoning)',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite (Ultra-Fast · Low Cost)',
};

export default function Settings() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const { addToast } = useContext(ToastContext);
  const navigate = useNavigate();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [theme, setTheme] = useState<AppTheme>(() => getStoredTheme());
  const [seasonalIconMode, setSeasonalIconModeState] = useState<SeasonalIconMode>(() => getSeasonalIconMode());

  const { setSupabaseSession } = useAuth();
  const [supabaseStatus, setSupabaseStatus] = useState<{ linked: boolean; email?: string; userId?: string } | null>(null);
  const [supabaseForm, setSupabaseForm] = useState({ email: '', password: '', username: '' });
  const [supabaseLoading, setSupabaseLoading] = useState(false);
  const [supabaseMode, setSupabaseMode] = useState<'login' | 'signup'>('login');

  const [profileForm, setProfileForm] = useState({
    currentPassword: '',
    newUsername: '',
    newPassword: ''
  });
  const [savingProfile, setSavingProfile] = useState(false);

  // Gemini AI settings state
  const [aiStatus, setAiStatus] = useState<{
    configured: boolean;
    source: string;
    maskedKey: string;
    model: string;
    models: Array<{ id: string; label: string; description: string }>;
  } | null>(null);
  const [aiKeyInput, setAiKeyInput] = useState('');
  const [aiModel, setAiModel] = useState('gemini-4-hydrogen');
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    loadData();
    checkSupabaseStatus();
    loadAiStatus();
    setTheme(getStoredTheme());
  }, []);

  const loadAiStatus = async () => {
    try {
      const st = await api.get<any>('/ai/status');
      setAiStatus(st);
      if (st?.model) setAiModel(st.model);
    } catch {
      // Ignore if backend not ready
    }
  };

  const handleSaveAiSettings = async () => {
    setSavingAi(true);
    setAiTestResult(null);
    try {
      const updated = await api.post<any>('/ai/settings', {
        apiKey: aiKeyInput.trim() || undefined,
        model: aiModel,
      });
      setAiStatus(updated);
      setAiKeyInput('');
      addToast('success', isEn ? 'Gemini AI settings saved' : 'Gemini AI 設定を保存しました');
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to save AI settings' : 'AI設定の保存に失敗しました'));
    } finally {
      setSavingAi(false);
    }
  };

  const handleClearAiKey = async () => {
    if (!window.confirm(isEn ? 'Delete the saved Gemini API key?' : '保存済みの Gemini API キーを削除しますか？')) return;
    setSavingAi(true);
    try {
      const updated = await api.post<any>('/ai/settings', { clearApiKey: true, model: aiModel });
      setAiStatus(updated);
      setAiKeyInput('');
      setAiTestResult(null);
      addToast('info', isEn ? 'Gemini API key deleted' : 'Gemini API キーを削除しました');
    } catch (err: any) {
      addToast('error', err.message || (isEn ? 'Failed to delete API key' : '削除に失敗しました'));
    } finally {
      setSavingAi(false);
    }
  };

  const handleTestAiConnection = async () => {
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await api.post<{ ok: boolean; reply?: string; model?: string; message?: string }>('/ai/test', {
        apiKey: aiKeyInput.trim() || undefined,
        model: aiModel,
      });
      setAiTestResult({
        ok: true,
        message: isEn ? `Connected (${res.model}): ${res.reply || 'OK'}` : `接続成功 (${res.model}): ${res.reply || 'OK'}`,
      });
      addToast('success', isEn ? 'Successfully connected to Gemini API' : 'Gemini API との接続に成功しました');
    } catch (err: any) {
      setAiTestResult({
        ok: false,
        message: err.message || (isEn ? 'Connection test failed' : '接続テストに失敗しました'),
      });
      addToast('error', err.message || (isEn ? 'Gemini API connection test failed' : 'Gemini API 接続テストに失敗しました'));
    } finally {
      setTestingAi(false);
    }
  };

  const loadData = async () => {
    try {
      const s = await api.get<Record<string, string>>('/settings');
      setSettings(s);
    } catch (e) { console.error(e); }
  };

  const checkSupabaseStatus = async () => {
    try {
      const res = await api.get<{ linked: boolean; email?: string; userId?: string }>('/supabase-auth/status');
      setSupabaseStatus(res);
    } catch (e) {
      console.error('Failed to get Supabase status:', e);
    }
  };

  const handleSupabaseAuth = async () => {
    setSupabaseLoading(true);
    try {
      if (supabaseMode === 'signup') {
        await api.post<any>('/supabase-auth/signup', supabaseForm);
        // After signup, log in to get session
        const loginRes = await api.post<any>('/supabase-auth/login', { email: supabaseForm.email, password: supabaseForm.password });
        const sessionObj = {
          access_token: loginRes.access_token,
          refresh_token: loginRes.refresh_token,
          expires_at: Math.floor(Date.now() / 1000) + loginRes.expires_in
        };
        setSupabaseSession?.(sessionObj);
        addToast('success', isEn ? 'Created and linked Supabase account' : 'Supabaseアカウントを作成し、連携しました');
      } else {
        const loginRes = await api.post<any>('/supabase-auth/login', { email: supabaseForm.email, password: supabaseForm.password });
        await api.post('/supabase-auth/link', { supabase_access_token: loginRes.access_token });
        const sessionObj = {
          access_token: loginRes.access_token,
          refresh_token: loginRes.refresh_token,
          expires_at: Math.floor(Date.now() / 1000) + loginRes.expires_in
        };
        setSupabaseSession?.(sessionObj);
        addToast('success', isEn ? 'Linked existing Supabase account' : '既存のSupabaseアカウントと連携しました');
      }
      checkSupabaseStatus();
      setSupabaseForm({ email: '', password: '', username: '' });
    } catch (e: any) {
      addToast('error', e.message || t('settings.authFailed', isEn ? 'Authentication failed' : '認証に失敗しました'));
    } finally {
      setSupabaseLoading(false);
    }
  };

  const handleSupabaseUnlink = async () => {
    if (!window.confirm(t('settings.confirmUnlinkSupabase', isEn ? 'Are you sure you want to unlink your Supabase account?' : '本当にSupabaseアカウントとの連携を解除しますか？'))) return;
    setSupabaseLoading(true);
    try {
      await api.post('/supabase-auth/unlink', {});
      addToast('success', t('settings.unlinkedSuccess', isEn ? 'Account unlinked' : '連携を解除しました'));
    } catch (e: any) {
      addToast('error', e.message || t('settings.unlinkFailed', isEn ? 'Failed to unlink account' : '解除に失敗しました'));
    } finally {
      setSupabaseLoading(false);
      checkSupabaseStatus();
    }
  };

  const saveSettings = async () => {
    setSaving(true);
    try {
      await api.put('/settings', settings);
      
      // Save theme
      applyTheme(theme, true);

      addToast('success', t('settings.saved', { defaultValue: isEn ? 'Settings saved' : '設定を保存しました' }));
      if (settings['language']) i18n.changeLanguage(settings['language']);
    } catch (e) { addToast('error', t('common.errorOccurred')); }
    finally { setSaving(false); }
  };

  const saveProfile = async () => {
    if (!profileForm.currentPassword) {
      addToast('error', isEn ? 'Please enter your current password' : '現在のパスワードを入力してください');
      return;
    }
    setSavingProfile(true);
    try {
      await api.put('/auth/profile', profileForm);
      addToast('success', isEn ? 'Account information updated' : 'アカウント情報を更新しました');
      setProfileForm({ currentPassword: '', newUsername: '', newPassword: '' });
      // Reload page to reflect new username in UI context if needed, or rely on AuthContext if we update it.
      // Easiest is to force a reload after a short delay
      setTimeout(() => window.location.reload(), 1500);
    } catch (e: any) {
      addToast('error', e.message || (isEn ? 'Update failed' : '更新に失敗しました'));
    } finally {
      setSavingProfile(false);
    }
  };

  const [downloadingBackup, setDownloadingBackup] = useState(false);

  const downloadBackup = async () => {
    try {
      setDownloadingBackup(true);
      const token = localStorage.getItem('labflow-auth-token');
      
      if ('showSaveFilePicker' in window) {
        try {
          const handle = await (window as any).showSaveFilePicker({
            suggestedName: `labflow-backup-${new Date().toISOString().split('T')[0]}.db`,
            types: [{
              description: 'SQLite Database',
              accept: { 'application/x-sqlite3': ['.db', '.sqlite'] },
            }],
          });
          
          const response = await fetch('/api/backup', {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          
          if (!response.ok) throw new Error('Download failed');
          const blob = await response.blob();
          
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          addToast('success', t('common.savedSuccessfully', isEn ? 'Saved' : '保存しました'));
        } catch (err: any) {
          if (err.name !== 'AbortError') {
            throw err;
          }
        }
      } else {
        // Navigate to the download URL. The browser will handle the attachment without leaving the page.
        window.location.href = `/api/backup?token=${token}`;
      }
    } catch (e: any) {
      addToast('error', t('settings.backupFailed', { defaultValue: isEn ? 'Failed to download backup' : 'バックアップのダウンロードに失敗しました' }));
    } finally {
      setDownloadingBackup(false);
    }
  };

  const [restoringBackup, setRestoringBackup] = useState(false);
  
  const restoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    if (!window.confirm(t('settings.confirmRestore', isEn ? 'All current data will be overwritten and cannot be undone. Are you sure you want to restore this backup?' : '現在のデータはすべて上書きされ、元に戻せなくなります。本当にバックアップを復元しますか？'))) {
      e.target.value = '';
      return;
    }
    
    setRestoringBackup(true);
    const formData = new FormData();
    formData.append('backupFile', file);
    
    try {
      const token = localStorage.getItem('labflow-auth-token');
      const response = await fetch('/api/restore', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });
      
      if (!response.ok) {
        throw new Error('Restore failed');
      }
      
      addToast('success', t('settings.restoreSuccess', { defaultValue: isEn ? 'Backup restored successfully.' : 'バックアップを復元しました。' }));
      setTimeout(() => {
        window.location.reload();
      }, 1500);
    } catch (err: any) {
      addToast('error', t('settings.restoreFailed', { defaultValue: isEn ? 'Failed to restore backup.' : 'バックアップの復元に失敗しました。' }));
      setRestoringBackup(false);
      e.target.value = '';
    }
  };

  const [updateInfo, setUpdateInfo] = useState<{
    update_available: boolean;
    latest_version: string;
    download_url: string;
  } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);

  const checkUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const data = await api.get<any>('/settings/update/check');
      setUpdateInfo(data);
      if (data.update_available) {
        addToast('success', t('settings.updateFound', { defaultValue: isEn ? 'A new version is available!' : '新しいバージョンが見つかりました！' }));
      } else {
        addToast('success', t('settings.updateUpToDate', { defaultValue: isEn ? 'You are using the latest version.' : 'お使いのバージョンは最新です。' }));
      }
    } catch (e) {
      addToast('error', t('settings.updateCheckFailed', { defaultValue: isEn ? 'Failed to check for updates.' : 'アップデートの確認に失敗しました。' }));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const applyUpdate = async () => {
    if (!updateInfo || !updateInfo.download_url) return;
    if (!window.confirm(t('settings.updateConfirm', { defaultValue: isEn ? 'Starting the update will restart the server. Continue?' : 'アップデートを開始すると、サーバーが再起動します。よろしいですか？' }))) return;
    setApplyingUpdate(true);
    try {
      await api.post('/settings/update/apply', { download_url: updateInfo.download_url });
      addToast('success', t('settings.updateStarted', { defaultValue: isEn ? 'Update started. Waiting for server to restart...' : 'アップデートを開始しました。サーバーの再起動を待っています...' }));
      
      // Poll until the server comes back online, then reload
      const pollInterval = setInterval(async () => {
        try {
          const resp = await fetch('/api/settings/update/check', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token') || ''}` }
          });
          if (resp.ok) {
            clearInterval(pollInterval);
            addToast('success', t('settings.updateComplete', { defaultValue: isEn ? 'Update complete! Reloading page...' : 'アップデート完了！ページを再読み込みします...' }));
            setTimeout(() => window.location.reload(), 2000);
          }
        } catch {
          // Server still down, keep polling
        }
      }, 3000);
      
      // Give up after 5 minutes
      setTimeout(() => {
        clearInterval(pollInterval);
        setApplyingUpdate(false);
        addToast('error', t('settings.updateTimeout', { defaultValue: isEn ? 'Server restart timed out. Please restart start.bat manually.' : 'サーバーの再起動がタイムアウトしました。手動でstart.batを再起動してください。' }));
      }, 300000);
    } catch (e) {
      // The server may have already shut down — treat this as expected
      addToast('success', t('settings.updateStarted', { defaultValue: isEn ? 'Update started. Waiting for server to restart...' : 'アップデートを開始しました。サーバーの再起動を待っています...' }));
      
      // Poll until the server comes back online, then reload
      const pollInterval = setInterval(async () => {
        try {
          const resp = await fetch('/api/settings/update/check', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token') || ''}` }
          });
          if (resp.ok) {
            clearInterval(pollInterval);
            addToast('success', t('settings.updateComplete', { defaultValue: isEn ? 'Update complete! Reloading page...' : 'アップデート完了！ページを再読み込みします...' }));
            setTimeout(() => window.location.reload(), 2000);
          }
        } catch {
          // Server still down, keep polling
        }
      }, 3000);
      
      setTimeout(() => {
        clearInterval(pollInterval);
        setApplyingUpdate(false);
        addToast('error', t('settings.updateTimeout', { defaultValue: isEn ? 'Server restart timed out. Please restart start.bat manually.' : 'サーバーの再起動がタイムアウトしました。手動でstart.batを再起動してください。' }));
      }, 300000);
    }
  };

  const updateSetting = (key: string, value: string) => {
    setSettings(prev => ({ ...prev, [key]: value }));
  };

  const presetChanged = (preset: string) => {
    const presets: Record<string, { host: string; port: string }> = {
      gmail: { host: 'smtp.gmail.com', port: '587' },
      outlook: { host: 'smtp-mail.outlook.com', port: '587' },
      university: { host: '', port: '587' },
      custom: { host: '', port: '587' },
    };
    const p = presets[preset];
    if (p) {
      setSettings(prev => ({ ...prev, smtp_preset: preset, smtp_host: p.host, smtp_port: p.port }));
    }
  };

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)' }}>
          <button className="btn btn-ghost btn-icon" onClick={() => navigate('/')}>
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="page-title">{t('settings.title')}</h1>
            <p className="page-description">{t('settings.subtitle', { defaultValue: isEn ? 'Manage system settings' : 'システム設定の管理' })}</p>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xl)' }}>
        {/* Appearance & Language */}
        <div className="card">
          <div className="card-header"><h3 className="card-title"><Monitor size={18} style={{ marginRight: 8 }} />{t('settings.appearance', { defaultValue: isEn ? 'Appearance & Display' : '外観と表示' })}</h3></div>
          <div style={{ marginTop: 'var(--space-md)', display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
            
            {/* Theme */}
            <div>
              <label className="form-label" style={{ marginBottom: 'var(--space-sm)', display: 'block' }}>
                {t('settings.theme', { defaultValue: isEn ? 'Theme (click to preview & apply immediately)' : 'テーマ (クリックで即時プレビュー・適用)' })}
              </label>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))',
                  gap: '12px',
                }}
              >
                {THEME_OPTIONS.map(opt => {
                  const isActive = theme === opt.id;
                  const ThemeIcon =
                    opt.id === 'light'
                      ? Sun
                      : opt.id === 'dark'
                      ? Moon
                      : opt.id === 'forest'
                      ? Trees
                      : opt.id === 'dreamy'
                      ? Sparkles
                      : opt.id === 'metallic'
                      ? Cpu
                      : opt.id === 'cheddar'
                      ? Pizza
                      : opt.id === 'precious-purple'
                      ? Gem
                      : Monitor;
                  const label = isEn ? opt.labelEn : opt.labelJa;
                  const desc = isEn ? opt.descEn : opt.descJa;

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setTheme(opt.id);
                        applyTheme(opt.id, true);
                      }}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: '8px',
                        padding: '12px 14px',
                        borderRadius: 'var(--border-radius-lg)',
                        border: isActive
                          ? '1.5px solid var(--color-primary)'
                          : '1px solid var(--border-default)',
                        background: isActive ? 'var(--color-primary-dim)' : 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'border-color 150ms cubic-bezier(0.16, 1, 0.3, 1), background-color 150ms cubic-bezier(0.16, 1, 0.3, 1)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontWeight: 600, fontSize: '0.875rem' }}>
                          <ThemeIcon size={15} style={{ color: isActive ? 'var(--color-primary)' : 'var(--text-secondary)' }} />
                          <span>{label}</span>
                        </span>
                        {isActive && <Check size={15} style={{ color: 'var(--color-primary)' }} />}
                      </div>

                      {/* 3-Color Palette Swatch Preview */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', width: '100%' }}>
                        {opt.swatches.map((hex, idx) => (
                          <span
                            key={idx}
                            style={{
                              height: '14px',
                              flex: idx === 2 ? 0.8 : 1,
                              borderRadius: '4px',
                              backgroundColor: hex,
                              border: '1px solid rgba(128, 128, 128, 0.25)',
                            }}
                          />
                        ))}
                      </div>

                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                        {desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Seasonal Event Icons */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 'var(--space-sm)' }}>
                <label className="form-label" style={{ margin: 0 }}>
                  {isEn
                    ? 'Seasonal Event Icons (New Year, Sakura, Rainy Season, Tanabata, Harvest Moon, Nobel Week, Halloween, Autumn Leaves, Christmas, etc.)'
                    : '季節イベントアイコン（お正月・桜・梅雨・七夕・お月見・ノーベル賞週間・ハロウィン・紅葉・クリスマス等）'}
                </label>
                <div style={{ display: 'inline-flex', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => {
                      setSeasonalIconModeState('auto');
                      setSeasonalIconMode('auto');
                    }}
                    className={`btn btn-sm ${seasonalIconMode === 'auto' ? 'btn-primary' : 'btn-secondary'}`}
                  >
                    {isEn ? 'Auto (By Date)' : '自動（日付連動）'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSeasonalIconModeState('off');
                      setSeasonalIconMode('off');
                    }}
                    className={`btn btn-sm ${seasonalIconMode === 'off' ? 'btn-primary' : 'btn-secondary'}`}
                  >
                    {isEn ? 'OFF (Always Default)' : 'OFF（通常固定）'}
                  </button>
                </div>
              </div>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '0 0 10px 0' }}>
                {isEn
                  ? 'In Auto mode, the sidebar and browser tab icons automatically switch during seasonal events. Click any event below to preview or pin it now.'
                  : '通常は「自動」でイベント期間にサイドバー＆タブのアイコンが自動で切り替わります。下のイベントをクリックすると今すぐプレビュー／固定表示できます。'}
              </p>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
                  gap: '8px',
                }}
              >
                {SEASONAL_EVENT_ORDER.map(evId => {
                  const info = SEASONAL_EVENTS[evId];
                  const isForced = seasonalIconMode === evId;
                  const isAutoMatched = seasonalIconMode === 'auto' && detectDateSeasonalEvent() === evId;
                  const isHighlighted = isForced || isAutoMatched;

                  return (
                    <button
                      key={evId}
                      type="button"
                      onClick={() => {
                        const next: SeasonalIconMode = isForced ? 'auto' : evId;
                        setSeasonalIconModeState(next);
                        setSeasonalIconMode(next);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '8px 10px',
                        borderRadius: 'var(--border-radius-md)',
                        border: isHighlighted
                          ? '1.5px solid var(--color-primary)'
                          : '1px solid var(--border-default)',
                        background: isHighlighted ? 'var(--color-primary-dim)' : 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                      title={isEn ? info.greetingEn : info.greetingJa}
                    >
                      <span
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          color: '#FFFFFF',
                          background: info.badgeBackground || 'var(--color-primary)',
                          boxShadow: info.badgeRing,
                        }}
                      >
                        <LabFlowLogoSvg eventId={evId} size={22} />
                      </span>
                      <span style={{ minWidth: 0, flex: 1 }}>
                        <span style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600 }}>
                          {isEn ? info.labelEn : info.labelJa}
                        </span>
                        <span style={{ display: 'block', fontSize: '0.68rem', color: 'var(--text-tertiary)' }}>
                          {isEn ? (SEASONAL_PERIOD_EN[evId] || info.periodJa) : info.periodJa}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Language */}
            <div>
              <label className="form-label" style={{ marginBottom: 'var(--space-sm)' }}>{t('settings.language')} <Globe size={14} style={{ display: 'inline', marginLeft: 4, opacity: 0.5 }} /></label>
              <div className="lang-switcher" style={{ display: 'inline-flex' }}>
                <button className={!isEn ? 'active' : ''} onClick={() => { i18n.changeLanguage('ja'); updateSetting('language', 'ja'); }}>日本語</button>
                <button className={isEn ? 'active' : ''} onClick={() => { i18n.changeLanguage('en'); updateSetting('language', 'en'); }}>English</button>
              </div>
            </div>

            <div>
              <button className="btn btn-primary" onClick={saveSettings} disabled={saving}>{saving ? t('common.loading') : t('common.save')}</button>
            </div>
          </div>
        </div>

        {/* Gemini AI Settings & API Key Guide */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={18} style={{ color: 'var(--color-primary)' }} />
              <span>{isEn ? 'Gemini AI Assistant Settings' : 'Gemini AI アシスタント設定'}</span>
              {aiStatus?.configured ? (
                <span className="badge badge-success" style={{ fontSize: '0.7rem' }}>
                  {isEn ? `Configured (${aiStatus.maskedKey})` : `設定済み (${aiStatus.maskedKey})`}
                </span>
              ) : (
                <span className="badge" style={{ fontSize: '0.7rem' }}>{isEn ? 'Not Configured' : '未設定'}</span>
              )}
            </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)', marginTop: 'var(--space-md)' }}>
            <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)', margin: 0 }}>
              {isEn ? (
                <>
                  Use the Gemini API in the Paper Editor (proofreading, peer review, draft generation), Lab Notebook formatting, structured literature summaries, and DNA/Protein cloning guidance. Your API key is stored only on the local server (never exposed to the browser), and requests are sent with server-side history disabled (<code>store: false</code>) to protect unpublished research data.
                </>
              ) : (
                <>
                  論文エディタ（英文校正・査読レビュー・下書き生成）、実験ノート整形、文献の構造化要約、DNA/Protein クローニング相談で Gemini API を利用できます。キーはローカルサーバー内にのみ保存され、ブラウザへ露出せず、未発表データ保護のためサーバー側履歴保存は無効（<code>store: false</code>）で送信されます。
                </>
              )}
            </p>

            {/* Step-by-step API Key Guide */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--border-radius-md)',
                background: 'var(--color-primary-dim)',
                border: '1px solid var(--color-primary-border)',
                fontSize: '0.8rem',
                lineHeight: 1.6,
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: '6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <span>{isEn ? 'How to obtain a Gemini API Key (free tier available)' : 'Gemini API キーの取得手順（無料枠から開始可能）'}</span>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-sm"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none', fontSize: '0.75rem', padding: '4px 10px' }}
                >
                  <span>{isEn ? 'Open Google AI Studio' : 'Google AI Studio を開く'}</span>
                  <ExternalLink size={12} />
                </a>
              </div>
              {isEn ? (
                <ol style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-primary)' }}>
                  <li>Click the button above to open <strong>Google AI Studio</strong> and sign in with your Google account.</li>
                  <li>Click <strong>"Create API key"</strong> in the top-right corner.</li>
                  <li>Select a project (or create a new one) and copy the generated key starting with <code>AIza...</code>.</li>
                  <li>Paste it into the input below and click <strong>"Save AI Settings"</strong> → <strong>"Test Connection"</strong>.</li>
                </ol>
              ) : (
                <ol style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-primary)' }}>
                  <li>上のボタンから <strong>Google AI Studio</strong> を開き、Google アカウントでログインします。</li>
                  <li>画面右上の <strong>「API キーを作成 (Create API key)」</strong> をクリックします。</li>
                  <li>プロジェクトを選択（なければ新規作成）し、生成された <code>AIza...</code> から始まる文字列をコピーします。</li>
                  <li>下の入力欄に貼り付けて <strong>「保存」</strong> → <strong>「接続テスト」</strong> を押せば完了です。</li>
                </ol>
              )}
            </div>

            <div className="grid grid-2" style={{ gap: 'var(--space-md)' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Key size={14} />
                  <span>{isEn ? 'Gemini API Key' : 'Gemini API キー'}</span>
                </label>
                <input
                  type="password"
                  className="form-input"
                  value={aiKeyInput}
                  onChange={e => setAiKeyInput(e.target.value)}
                  placeholder={
                    aiStatus?.configured
                      ? (isEn ? `Configured (${aiStatus.maskedKey}) — enter only to change` : `設定済み (${aiStatus.maskedKey}) — 変更時のみ入力`)
                      : (isEn ? 'Paste AIzaSy...' : 'AIzaSy... を貼り付け')
                  }
                  autoComplete="off"
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">{isEn ? 'Model' : '使用モデル'}</label>
                <select
                  className="form-select"
                  value={aiModel}
                  onChange={e => setAiModel(e.target.value)}
                >
                  {(aiStatus?.models || [
                    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (推奨・標準)', description: '' },
                    { id: 'gemini-4-neon', label: 'Gemini 4 Neon (高精度・推敲向け)', description: '' },
                    { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (最上位推論)', description: '' },
                    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (超高速・低コスト)', description: '' },
                  ]).map(m => (
                    <option key={m.id} value={m.id}>
                      {isEn ? (AI_MODEL_LABEL_EN[m.id] || m.label) : m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {aiTestResult && (
              <div
                style={{
                  padding: '8px 12px',
                  borderRadius: 'var(--border-radius-md)',
                  fontSize: '0.8rem',
                  background: aiTestResult.ok ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)',
                  border: `1px solid ${aiTestResult.ok ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)'}`,
                  color: 'var(--text-primary)',
                }}
              >
                {aiTestResult.message}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleSaveAiSettings}
                disabled={savingAi}
              >
                {savingAi ? (isEn ? 'Saving...' : '保存中...') : (isEn ? 'Save AI Settings' : 'AI設定を保存')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleTestAiConnection}
                disabled={testingAi}
              >
                {testingAi ? (isEn ? 'Testing...' : 'テスト中...') : (isEn ? 'Test Connection' : '接続テストを実行')}
              </button>
              {aiStatus?.configured && aiStatus.source === 'settings' && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleClearAiKey}
                  disabled={savingAi}
                  style={{ color: 'var(--color-danger)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <Trash2 size={13} />
                  <span>{isEn ? 'Delete API Key' : 'APIキーを削除'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Schedule Settings */}
        <div className="card">
          <div className="card-header"><h3 className="card-title"><Calendar size={18} style={{ marginRight: 8 }} />{t('settings.experimentSchedule', { defaultValue: isEn ? 'Experiment & Schedule Settings' : '実験・スケジュール設定' })}</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)', marginTop: 'var(--space-md)' }}>
            <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)' }}>
              <input 
                type="checkbox" 
                id="auto_postpone_steps"
                checked={settings['auto_postpone_steps'] === 'true'} 
                onChange={e => updateSetting('auto_postpone_steps', e.target.checked ? 'true' : 'false')} 
                style={{ width: '18px', height: '18px' }}
              />
              <label htmlFor="auto_postpone_steps" style={{ margin: 0, fontWeight: 500 }}>
                {t('settings.autoPostpone', { defaultValue: isEn ? 'Auto-shift schedule when steps finish late' : 'ステップ完了時の自動スケジュール遅延を有効にする' })}
              </label>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)', marginLeft: '34px', marginTop: '-8px' }}>
              {t('settings.autoPostponeDesc', { defaultValue: isEn ? 'In progress mode, if a step is checked off after its planned end time, subsequent steps on the same day are automatically shifted later.' : '進捗管理モードで、終了予定時刻を過ぎてからステップを完了（チェック）した場合、自動的に以降の同日ステップの時間を後ろにずらします。' })}
            </p>

            <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)' }}>
              <input 
                type="checkbox" 
                id="notify_preparations_global"
                checked={settings['notify_preparations_global'] === 'true'} 
                onChange={e => updateSetting('notify_preparations_global', e.target.checked ? 'true' : 'false')} 
                style={{ width: '18px', height: '18px' }}
              />
              <label htmlFor="notify_preparations_global" style={{ margin: 0, fontWeight: 500 }}>
                {t('settings.notifyPrepGlobal', { defaultValue: isEn ? 'Show in-advance preparation alerts across all pages' : '事前準備メッセージをアプリ内の全画面で通知する' })}
              </label>
            </div>
            

            <div>
              <button className="btn btn-primary" onClick={saveSettings} disabled={saving}>{saving ? t('common.loading') : t('common.save')}</button>
            </div>
          </div>
        </div>

        {/* Account Settings */}
        <div className="card">
          <div className="card-header"><h3 className="card-title"><User size={18} style={{ marginRight: 8 }} />{t('settings.account', { defaultValue: isEn ? 'Account Settings' : 'アカウント設定' })}</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)', marginTop: 'var(--space-md)' }}>
            <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)' }}>
              {t('settings.accountDesc', { defaultValue: isEn ? 'Change your username or password. Your current password is required to apply changes.' : 'ユーザー名やパスワードを変更します。変更を適用するには現在のパスワードが必要です。' })}
            </p>
            <div className="form-group">
              <label className="form-label">{t('settings.currentPassword', { defaultValue: isEn ? 'Current Password (Required)' : '現在のパスワード (必須)' })}</label>
              <input 
                className="form-input" 
                type="password" 
                value={profileForm.currentPassword}
                onChange={e => setProfileForm(p => ({ ...p, currentPassword: e.target.value }))}
                placeholder={t('settings.currentPassword', { defaultValue: isEn ? 'Current Password (Required)' : '現在のパスワード (必須)' })}
              />
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">{t('settings.newUsername', { defaultValue: isEn ? 'New Username (optional)' : '新しいユーザー名 (変更する場合)' })}</label>
                <input 
                  className="form-input" 
                  value={profileForm.newUsername}
                  onChange={e => setProfileForm(p => ({ ...p, newUsername: e.target.value }))}
                  placeholder={t('settings.newUsername', { defaultValue: isEn ? 'New Username (optional)' : '新しいユーザー名 (変更する場合)' })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">{t('settings.newPassword', { defaultValue: isEn ? 'New Password (optional)' : '新しいパスワード (変更する場合)' })}</label>
                <input 
                  className="form-input" 
                  type="password" 
                  value={profileForm.newPassword}
                  onChange={e => setProfileForm(p => ({ ...p, newPassword: e.target.value }))}
                  placeholder={t('settings.newPassword', { defaultValue: isEn ? 'New Password (optional)' : '新しいパスワード (変更する場合)' })}
                />
              </div>
            </div>
            <div>
              <button className="btn btn-primary" onClick={saveProfile} disabled={savingProfile || !profileForm.currentPassword}>
                {savingProfile ? t('common.loading') : t('settings.updateAccount', { defaultValue: isEn ? 'Update Account Info' : 'アカウント情報を更新' })}
              </button>
            </div>
          </div>
        </div>


        {/* Backup */}
        <div className="card">
          <div className="card-header"><h3 className="card-title"><Download size={18} style={{ marginRight: 8 }} />{t('settings.backup')}</h3></div>
          <div style={{ marginTop: 'var(--space-md)' }}>
            <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)', marginBottom: 'var(--space-md)' }}>{t('settings.backupDesc')}</p>
            <div style={{ display: 'flex', gap: 'var(--space-sm)' }}>
              <button className="btn btn-secondary" onClick={downloadBackup} disabled={downloadingBackup}>
                <Download size={14} /> {downloadingBackup ? t('settings.downloadingBackup', { defaultValue: isEn ? 'Downloading...' : 'ダウンロード中...' }) : t('settings.downloadBackup')}
              </button>
              
              <div>
                <input 
                  type="file" 
                  id="backup-upload" 
                  accept=".db,.sqlite" 
                  style={{ display: 'none' }} 
                  onChange={restoreBackup} 
                  disabled={restoringBackup}
                />
                <label htmlFor="backup-upload" className={`btn btn-secondary ${restoringBackup ? 'disabled' : ''}`} style={{ cursor: restoringBackup ? 'not-allowed' : 'pointer' }}>
                  <RefreshCw size={14} className={restoringBackup ? 'spin' : ''} /> {restoringBackup ? t('settings.restoringBackup', { defaultValue: isEn ? 'Restoring...' : '復元中...' }) : t('settings.restoreBackup', { defaultValue: isEn ? 'Restore Backup' : 'バックアップを復元' })}
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* System Update */}
        <div className="card">
          <div className="card-header"><h3 className="card-title"><RefreshCw size={18} style={{ marginRight: 8 }} />{t('settings.systemUpdateTitle', { defaultValue: isEn ? 'System Update' : 'システムアップデート' })}</h3></div>
          <div style={{ marginTop: 'var(--space-md)' }}>
            <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)', marginBottom: 'var(--space-md)' }}>
              {t('settings.systemUpdateDesc', { defaultValue: isEn ? 'Check GitHub for the latest release and update the app.' : 'GitHub上の最新リリースを確認し、アプリを更新します。' })}
            </p>
            
            <div style={{ display: 'flex', gap: 'var(--space-md)', alignItems: 'center', marginBottom: 'var(--space-md)' }}>
              <button className="btn btn-secondary" onClick={checkUpdate} disabled={checkingUpdate || applyingUpdate}>
                <RefreshCw size={14} className={checkingUpdate ? 'spin' : ''} /> {checkingUpdate ? t('settings.checkingUpdate', { defaultValue: isEn ? 'Checking...' : '確認中...' }) : t('settings.checkUpdate', { defaultValue: isEn ? 'Check for Updates' : '最新バージョンを確認' })}
              </button>
              
              {updateInfo && (
                <span style={{ fontSize: 'var(--font-size-sm)', color: updateInfo.update_available ? 'var(--color-primary)' : 'var(--text-secondary)' }}>
                  {updateInfo.update_available
                    ? t('settings.updateAvailableMessage', { version: updateInfo.latest_version, defaultValue: isEn ? `Latest version (${updateInfo.latest_version}) is available!` : `最新バージョン (${updateInfo.latest_version}) が利用可能です！` })
                    : t('settings.upToDateMessage', { defaultValue: isEn ? 'You are up to date.' : 'お使いのバージョンは最新です。' })}
                </span>
              )}
            </div>
            
            {updateInfo?.update_available && (
              <div style={{ padding: 'var(--space-md)', backgroundColor: 'rgba(59, 130, 246, 0.1)', borderRadius: 'var(--radius-md)', border: '1px solid rgba(59, 130, 246, 0.2)' }}>
                <h4 style={{ margin: '0 0 var(--space-sm) 0', fontSize: 'var(--font-size-sm)', color: 'var(--color-primary)' }}>{t('settings.updateReadyTitle', { defaultValue: isEn ? 'Update Ready' : 'アップデートの準備ができました' })}</h4>
                <p style={{ margin: '0 0 var(--space-md) 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
                  {t('settings.updateReadyDesc', { defaultValue: isEn ? 'Clicking "Update Now" downloads the latest package and restarts automatically. Please save any work in progress.' : '「今すぐアップデート」をクリックすると、最新のパッケージをダウンロードして自動的に再起動します。実行中の作業は保存してください。' })}
                </p>
                <button className="btn btn-primary" onClick={applyUpdate} disabled={applyingUpdate}>
                  {applyingUpdate ? t('settings.updating', { defaultValue: isEn ? 'Updating...' : 'アップデート中...' }) : t('settings.updateNow', { defaultValue: isEn ? 'Update Now' : '今すぐアップデート' })}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Supabase Team Integration */}
        <div className="card">
          <div className="card-header"><h3 className="card-title"><Cloud size={18} style={{ marginRight: 8 }} />{t('settings.teamIntegration', isEn ? 'Team Integration' : 'チーム連携')}</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)', marginTop: 'var(--space-md)' }}>
            
            {supabaseStatus?.linked ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)', color: 'var(--color-success)' }}>
                  <Cloud size={20} />
                  <span style={{ fontWeight: 500 }}>{t('settings.connected', isEn ? 'Connected' : '接続済み')}</span>
                </div>
                <div style={{ backgroundColor: 'var(--bg-secondary)', padding: 'var(--space-md)', borderRadius: 'var(--radius-md)' }}>
                  <p style={{ margin: '0 0 var(--space-sm) 0' }}><strong>Email:</strong> {supabaseStatus.email}</p>
                  <p style={{ margin: 0, fontSize: 'var(--font-size-sm)', color: 'var(--text-secondary)' }}><strong>User ID:</strong> {supabaseStatus.userId}</p>
                </div>
                <div>
                  <button className="btn btn-secondary" style={{ color: 'var(--color-danger)' }} onClick={handleSupabaseUnlink} disabled={supabaseLoading}>
                    <Unlink size={16} /> {supabaseLoading ? t('common.loading', { defaultValue: isEn ? 'Processing...' : '処理中...' }) : t('settings.unlink', isEn ? 'Unlink' : '連携を解除')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)', color: 'var(--text-secondary)' }}>
                  <CloudOff size={20} />
                  <span style={{ fontWeight: 500 }}>{t('settings.notConnected', isEn ? 'Not Connected' : '未接続')}</span>
                </div>
                <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)' }}>
                  {t('settings.teamIntegrationDesc', isEn ? 'Link a Supabase account to use team sharing features.' : 'チーム共有機能を使うには、Supabase アカウントとの連携が必要です')}
                </p>

                <div style={{ display: 'flex', gap: 'var(--space-sm)', marginBottom: 'var(--space-sm)' }}>
                  <button 
                    className={`btn ${supabaseMode === 'login' ? 'btn-primary' : 'btn-ghost'}`} 
                    onClick={() => setSupabaseMode('login')}
                  >
                    {t('settings.linkExistingAccount', isEn ? 'Link Existing Account' : '既存のアカウントを連携')}
                  </button>
                  <button 
                    className={`btn ${supabaseMode === 'signup' ? 'btn-primary' : 'btn-ghost'}`} 
                    onClick={() => setSupabaseMode('signup')}
                  >
                    {t('settings.createNewAccount', isEn ? 'Create New Account' : '新しくアカウントを作成')}
                  </button>
                </div>

                <div className="form-group">
                  <label className="form-label">Email</label>
                  <div style={{ position: 'relative' }}>
                    <Mail size={16} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                    <input 
                      className="form-input" 
                      style={{ paddingLeft: '36px' }}
                      type="email" 
                      value={supabaseForm.email}
                      onChange={e => setSupabaseForm(prev => ({ ...prev, email: e.target.value }))}
                      placeholder="Email"
                    />
                  </div>
                </div>

                {supabaseMode === 'signup' && (
                  <div className="form-group">
                    <label className="form-label">Username</label>
                    <div style={{ position: 'relative' }}>
                      <User size={16} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                      <input 
                        className="form-input" 
                        style={{ paddingLeft: '36px' }}
                        value={supabaseForm.username}
                        onChange={e => setSupabaseForm(prev => ({ ...prev, username: e.target.value }))}
                        placeholder="Username"
                      />
                    </div>
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">Password</label>
                  <div style={{ position: 'relative' }}>
                    <Lock size={16} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                    <input 
                      className="form-input" 
                      style={{ paddingLeft: '36px' }}
                      type="password" 
                      value={supabaseForm.password}
                      onChange={e => setSupabaseForm(prev => ({ ...prev, password: e.target.value }))}
                      placeholder="Password"
                    />
                  </div>
                </div>

                <div>
                  <button className="btn btn-primary" onClick={handleSupabaseAuth} disabled={supabaseLoading || !supabaseForm.email || !supabaseForm.password || (supabaseMode === 'signup' && !supabaseForm.username)}>
                    {supabaseMode === 'login' ? <LinkIcon size={16} /> : <Cloud size={16} />}
                    {supabaseLoading ? t('common.loading', { defaultValue: isEn ? 'Processing...' : '処理中...' }) : (supabaseMode === 'login' ? t('settings.linkAccountBtn', isEn ? 'Link Account' : '連携する') : t('settings.createAccountBtn', isEn ? 'Create & Link Account' : '作成して連携'))}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
