import React, { useState, useEffect, useMemo } from 'react';
import {
  CalendarDays,
  Lock,
  Unlock,
  Plus,
  Trash2,
  Save,
  Copy,
  Check,
  RefreshCw,
  Users,
  Sparkles,
  Sun,
  Moon,
  Globe,
  Shield,
  MessageSquare,
  Edit3,
  ArrowLeft,
  Settings as SettingsIcon,
  AlertCircle,
  CheckCircle2,
  Clock,
  Share2,
  Database,
} from 'lucide-react';
import { format, parse, addMinutes, addDays, parseISO, isValid, nextMonday } from 'date-fns';
import { ja, enUS } from 'date-fns/locale';
import {
  getPublicSupabaseClient,
  getPublicSupabaseConfig,
  savePublicSupabaseConfig,
  PublicPollData,
} from './publicSupabase';

const DICT = {
  ja: {
    appName: 'LabFlow Schedule',
    appSubtitle: '時間単位で調整できるパスワード保護対応の日程調整ツール (tonton代替)',
    newPollBtn: '新規日程調整を作成',
    openByIdBtn: 'IDを指定して開く',
    siteLockTitle: 'サイト合言葉ロック',
    siteLockDesc: 'この日程調整ツールを利用するには、サイトの合言葉を入力してください。',
    sitePasscodePlaceholder: '合言葉を入力...',
    unlockBtn: 'ロック解除',
    eventLockTitle: 'パスワード保護された日程調整',
    eventLockDesc: '主催者から共有された閲覧・回答用パスワードを入力してください。',
    eventPasswordPlaceholder: 'イベントのパスワードを入力...',
    openEventBtn: '日程調整を開く',
    invalidPassword: 'パスワードが正しくありません。',
    pollNotFound: '指定された日程調整イベントが見つかりませんでした。',
    createTitle: '新しい日程調整を作成',
    pollTitleLabel: 'イベント名 (タイトル) *',
    pollTitlePlaceholder: '例: 研究室ミーティング / 共同研究打ち合わせ',
    pollDescLabel: '説明・メモ (任意)',
    pollDescPlaceholder: '所要時間（例：60分程度）や場所・Zoomリンクなどの補足事項...',
    deadlineLabel: '回答期限 (任意)',
    eventPasswordLabel: '閲覧・回答パスワード *',
    eventPasswordHint: '※URLとこのパスワードを知っている人だけが閲覧・回答できます',
    timeRangeTitle: '時間帯・間隔の設定',
    startTime: '開始時間',
    endTime: '終了時間',
    interval: '時間間隔',
    min15: '15分刻み',
    min30: '30分刻み',
    min60: '60分刻み',
    candidateDatesTitle: '候補日の選択 *',
    addDateRange: '期間または単日を追加',
    addBtn: '追加',
    quickNextWeek: '+ 来週の平日(月〜金)を追加',
    noDatesSelected: 'まだ候補日が選択されていません',
    createSubmitBtn: 'パスワード付きで日程調整を作成',
    creating: '作成中...',
    recentPollsTitle: '最近開いた・作成した日程調整',
    noRecentPolls: '履歴はまだありません。上のフォームから新規作成するか、共有URLからアクセスしてください。',
    shareBannerTitle: '共有用URLとパスワード',
    copyInviteBtn: '案内文(URL+パスワード)をコピー',
    copyUrlOnlyBtn: 'URLのみコピー',
    copied: 'コピーしました！',
    tabVote: '回答を入力・再編集',
    tabResults: 'みんなの回答・集計結果',
    voterNameLabel: 'お名前 *',
    voterNamePlaceholder: '名前を入力（例: 山田）',
    reEditHint: '既存の回答者をクリックすると回答を読み込んで再編集できます:',
    newVoterBtn: '+ 新規回答として入力',
    commentLabel: '一言コメント (任意)',
    commentPlaceholder: '例: 15時以降は別会議のため△です / オンラインなら参加可能です',
    canAttendLabel: 'このイベントに参加可能ですか？',
    canAttendYes: '参加可能',
    canAttendNo: '参加不可 (すべて✕)',
    brushGuide: 'ブラシを選んでマトリクスをドラッグ（なぞって塗る）:',
    brushHigh: '優先度高',
    brushOk: '参加可能',
    brushMaybe: '未定/条件付',
    brushNo: '参加不可',
    fillAllOk: 'すべて◯にする',
    clearAll: '入力をクリア',
    saveVoteBtn: 'この内容で回答を保存する',
    savingVote: '保存中...',
    voteSaved: '回答を保存しました！',
    deleteVoteBtn: '自分の回答を削除',
    confirmDeleteVote: 'この回答を削除しますか？',
    timeCol: '時間',
    dailyRowHint: '日ごと一括',
    bestSlotsTitle: 'おすすめ候補日時 (参加可能人数順)',
    noBestSlots: 'まだ有効な回答がないか、全員参加可能な枠がありません',
    allAvailableBadge: '全員OK',
    respondentsHeader: '回答者一覧',
    commentsHeader: '回答者からのコメント',
    noComments: 'コメントはまだありません',
    editPollSettingsBtn: '日程・時間帯の編集',
    statusOpen: '受付中',
    statusClosed: '締切済',
    toggleStatusBtn: '受付状態を切替',
    backToHome: 'トップ / 新規作成へ',
    dbConfigBtn: '接続設定',
    sitePasscodeConfigBtn: '合言葉設定',
    demoModeBadge: 'ローカルデモモード (ブラウザ保存)',
    switchDemoMode: 'ローカルデモモードで試す',
  },
  en: {
    appName: 'LabFlow Schedule',
    appSubtitle: 'Password-protected time-slot scheduling tool (tonton alternative)',
    newPollBtn: 'Create New Schedule',
    openByIdBtn: 'Open by ID',
    siteLockTitle: 'Site Passcode Lock',
    siteLockDesc: 'Please enter the site passcode to access this scheduling tool.',
    sitePasscodePlaceholder: 'Enter site passcode...',
    unlockBtn: 'Unlock',
    eventLockTitle: 'Password-Protected Schedule',
    eventLockDesc: 'Please enter the event password shared by the organizer.',
    eventPasswordPlaceholder: 'Enter event password...',
    openEventBtn: 'Open Schedule',
    invalidPassword: 'Invalid password.',
    pollNotFound: 'The requested schedule poll was not found.',
    createTitle: 'Create New Schedule Poll',
    pollTitleLabel: 'Event Title *',
    pollTitlePlaceholder: 'e.g. Weekly Lab Meeting / Project Sync',
    pollDescLabel: 'Description / Notes (Optional)',
    pollDescPlaceholder: 'Expected duration (e.g. 60 min), location, Zoom link, etc.',
    deadlineLabel: 'Deadline (Optional)',
    eventPasswordLabel: 'Event View/Vote Password *',
    eventPasswordHint: '* Only people with the link and this password can view and respond',
    timeRangeTitle: 'Time Range & Interval',
    startTime: 'Start Time',
    endTime: 'End Time',
    interval: 'Interval',
    min15: '15 min',
    min30: '30 min',
    min60: '60 min',
    candidateDatesTitle: 'Candidate Dates *',
    addDateRange: 'Add Date or Date Range',
    addBtn: 'Add',
    quickNextWeek: '+ Add Next Weekdays (Mon-Fri)',
    noDatesSelected: 'No candidate dates selected yet',
    createSubmitBtn: 'Create Password-Protected Schedule',
    creating: 'Creating...',
    recentPollsTitle: 'Recently Opened / Created Schedules',
    noRecentPolls: 'No recent schedules yet. Create a new one above or open via a shared link.',
    shareBannerTitle: 'Shareable Link & Password',
    copyInviteBtn: 'Copy Invitation (URL + Password)',
    copyUrlOnlyBtn: 'Copy URL Only',
    copied: 'Copied!',
    tabVote: 'Enter / Edit Response',
    tabResults: 'All Responses & Results',
    voterNameLabel: 'Your Name *',
    voterNamePlaceholder: 'Enter your name (e.g. Alice)',
    reEditHint: 'Click an existing respondent name to load & re-edit your response:',
    newVoterBtn: '+ New Respondent',
    commentLabel: 'Comment (Optional)',
    commentPlaceholder: 'e.g. Available online only / Busy after 15:00',
    canAttendLabel: 'Can you attend this event?',
    canAttendYes: 'Can Attend',
    canAttendNo: 'Cannot Attend (All ✕)',
    brushGuide: 'Select a brush and drag across slots to paint:',
    brushHigh: 'Preferred',
    brushOk: 'Available',
    brushMaybe: 'Tentative',
    brushNo: 'Unavailable',
    fillAllOk: 'Fill All ◯',
    clearAll: 'Clear All',
    saveVoteBtn: 'Save Response',
    savingVote: 'Saving...',
    voteSaved: 'Response saved!',
    deleteVoteBtn: 'Delete Response',
    confirmDeleteVote: 'Are you sure you want to delete this response?',
    timeCol: 'Time',
    dailyRowHint: 'Daily All',
    bestSlotsTitle: 'Best Time Slots (Ranked by Availability)',
    noBestSlots: 'No responses yet or no matching time slots',
    allAvailableBadge: 'All Available',
    respondentsHeader: 'Respondents',
    commentsHeader: 'Comments from Respondents',
    noComments: 'No comments yet',
    editPollSettingsBtn: 'Edit Dates & Time Range',
    statusOpen: 'Open',
    statusClosed: 'Closed',
    toggleStatusBtn: 'Toggle Status',
    backToHome: 'Home / Create New',
    dbConfigBtn: 'DB Settings',
    sitePasscodeConfigBtn: 'Site Lock',
    demoModeBadge: 'Local Demo Mode (Browser Storage)',
    switchDemoMode: 'Try in Local Demo Mode',
  },
};

interface RecentPollEntry {
  id: string;
  title: string;
  password?: string;
  createdAt: string;
  isDemo?: boolean;
}

const RECENT_POLLS_KEY = 'labflow-public-recent-polls';
const DEMO_POLLS_KEY = 'labflow-public-demo-polls';

function loadRecentPolls(): RecentPollEntry[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_POLLS_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveRecentPoll(entry: RecentPollEntry) {
  const list = loadRecentPolls().filter(p => p.id !== entry.id);
  list.unshift(entry);
  localStorage.setItem(RECENT_POLLS_KEY, JSON.stringify(list.slice(0, 20)));
}

function getDemoPolls(): Record<string, { poll: PublicPollData; password: string }> {
  try {
    return JSON.parse(localStorage.getItem(DEMO_POLLS_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveDemoPolls(data: Record<string, { poll: PublicPollData; password: string }>) {
  localStorage.setItem(DEMO_POLLS_KEY, JSON.stringify(data));
}

export default function PublicScheduleApp({ initialPollId }: { initialPollId?: string }) {
  // Language & Theme
  const [lang, setLang] = useState<'ja' | 'en'>(() => {
    const saved = localStorage.getItem('labflow-public-lang');
    if (saved === 'en' || saved === 'ja') return saved;
    return navigator.language.startsWith('ja') ? 'ja' : 'en';
  });
  const t = DICT[lang];

  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('labflow-theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return document.documentElement.classList.contains('dark-theme');
  });

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark-theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark-theme', 'dark');
    }
    localStorage.setItem('labflow-theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  const toggleLang = () => {
    const next = lang === 'ja' ? 'en' : 'ja';
    setLang(next);
    localStorage.setItem('labflow-public-lang', next);
  };

  // Determine poll ID from URL query (?id=...) or prop
  const [activePollId, setActivePollId] = useState<string | null>(() => {
    if (initialPollId) return initialPollId;
    const params = new URLSearchParams(window.location.search);
    return params.get('id') || null;
  });

  // Demo mode state (fallback when Supabase isn't configured or user chooses demo)
  const [useDemoMode, setUseDemoMode] = useState<boolean>(() => {
    const cfg = getPublicSupabaseConfig();
    return !cfg.url || !cfg.anonKey;
  });

  // Site-wide Passcode Gate
  const [siteLockRequired, setSiteLockRequired] = useState(false);
  const [siteUnlocked, setSiteUnlocked] = useState(false);
  const [sitePasscodeInput, setSitePasscodeInput] = useState('');
  const [sitePasscodeError, setSitePasscodeError] = useState('');
  const [verifiedSitePasscode, setVerifiedSitePasscode] = useState<string>(() => {
    return sessionStorage.getItem('labflow-public-site-passcode') || '';
  });

  // Active Poll & Event Password Gate
  const [poll, setPoll] = useState<PublicPollData | null>(null);
  const [eventPassword, setEventPassword] = useState<string>('');
  const [eventPasswordInput, setEventPasswordInput] = useState<string>('');
  const [eventLockError, setEventLockError] = useState<string>('');
  const [loadingPoll, setLoadingPoll] = useState(false);
  const [needsMigrationError, setNeedsMigrationError] = useState(false);

  // Toast notifications
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const showToast = (type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  // Create Poll Form State
  const [createForm, setCreateForm] = useState({
    title: '',
    description: '',
    deadline: '',
    password: '',
    timeStart: '09:00',
    timeEnd: '18:00',
    intervalMin: 30,
    dateStart: '',
    dateEnd: '',
    dates: [] as string[],
  });
  const [creating, setCreating] = useState(false);
  const [recentPolls, setRecentPolls] = useState<RecentPollEntry[]>(() => loadRecentPolls());

  // Voting & Results State
  const [activeTab, setActiveTab] = useState<'vote' | 'results'>('vote');
  const [voterName, setVoterName] = useState('');
  const [myAnswers, setMyAnswers] = useState<Record<string, any>>({});
  const [comment, setComment] = useState('');
  const [currentBrush, setCurrentBrush] = useState<'◎' | '◯' | '△' | '✕'>('◯');
  const [isDragging, setIsDragging] = useState(false);
  const [savingVote, setSavingVote] = useState(false);
  const [copiedType, setCopiedType] = useState<'invite' | 'url' | null>(null);

  // Organizer Edit State inside Poll View
  const [showEditSettings, setShowEditSettings] = useState(false);
  const [editSettingsForm, setEditSettingsForm] = useState({
    timeStart: '09:00',
    timeEnd: '18:00',
    intervalMin: 30,
    addDateStart: '',
    addDateEnd: '',
  });

  // Modals for DB Config & Site Passcode Admin
  const [showDbModal, setShowDbModal] = useState(false);
  const [dbForm, setDbForm] = useState(() => {
    const cfg = getPublicSupabaseConfig();
    return { url: cfg.url, anonKey: cfg.anonKey };
  });
  const [showSitePassModal, setShowSitePassModal] = useState(false);
  const [sitePassAdminForm, setSitePassAdminForm] = useState({ currentPass: '', newPass: '' });

  useEffect(() => {
    const handleMouseUp = () => setIsDragging(false);
    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, []);

  // Check site-wide passcode requirement on mount
  useEffect(() => {
    const checkSiteLock = async () => {
      const cfg = getPublicSupabaseConfig();
      if (cfg.sitePasscodeEnv) {
        setSiteLockRequired(true);
        if (verifiedSitePasscode === cfg.sitePasscodeEnv) {
          setSiteUnlocked(true);
          return;
        }
      }

      if (useDemoMode) {
        if (!cfg.sitePasscodeEnv) setSiteUnlocked(true);
        return;
      }

      const supabase = getPublicSupabaseClient();
      if (!supabase) {
        setSiteUnlocked(true);
        return;
      }

      try {
        const { data, error } = await supabase.rpc('get_public_site_status');
        if (error) {
          if (error.message?.includes('get_public_site_status')) {
            setNeedsMigrationError(true);
          }
          setSiteUnlocked(true);
          return;
        }
        if (data?.site_passcode_required) {
          setSiteLockRequired(true);
          if (verifiedSitePasscode) {
            const { data: ok } = await supabase.rpc('verify_public_site_passcode', {
              p_passcode: verifiedSitePasscode,
            });
            if (ok) setSiteUnlocked(true);
          }
        } else if (!cfg.sitePasscodeEnv) {
          setSiteUnlocked(true);
        }
      } catch {
        setSiteUnlocked(true);
      }
    };
    checkSiteLock();
  }, [useDemoMode]);

  // Auto-unlock event if password was saved in sessionStorage or recentPolls
  useEffect(() => {
    if (!activePollId) {
      setPoll(null);
      return;
    }
    const savedPass =
      sessionStorage.getItem(`labflow-poll-pass-${activePollId}`) ||
      loadRecentPolls().find(p => p.id === activePollId)?.password ||
      '';
    if (savedPass) {
      setEventPasswordInput(savedPass);
      handleUnlockPoll(activePollId, savedPass);
    }
  }, [activePollId]);

  const handleSiteUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setSitePasscodeError('');
    const cfg = getPublicSupabaseConfig();

    if (cfg.sitePasscodeEnv && sitePasscodeInput === cfg.sitePasscodeEnv) {
      setVerifiedSitePasscode(sitePasscodeInput);
      sessionStorage.setItem('labflow-public-site-passcode', sitePasscodeInput);
      setSiteUnlocked(true);
      return;
    }

    const supabase = getPublicSupabaseClient();
    if (supabase && !useDemoMode) {
      const { data: ok, error } = await supabase.rpc('verify_public_site_passcode', {
        p_passcode: sitePasscodeInput,
      });
      if (!error && ok) {
        setVerifiedSitePasscode(sitePasscodeInput);
        sessionStorage.setItem('labflow-public-site-passcode', sitePasscodeInput);
        setSiteUnlocked(true);
        return;
      }
    }

    setSitePasscodeError(t.invalidPassword);
  };

  const navigateToPoll = (id: string | null) => {
    setActivePollId(id);
    const url = new URL(window.location.href);
    if (id) {
      url.searchParams.set('id', id);
    } else {
      url.searchParams.delete('id');
      setPoll(null);
      setEventPassword('');
      setEventPasswordInput('');
      setEventLockError('');
    }
    window.history.pushState({}, '', url.toString());
  };

  const handleUnlockPoll = async (targetId: string, passToTry: string) => {
    setLoadingPoll(true);
    setEventLockError('');
    try {
      // Check demo storage first if demo ID or demo mode
      const demos = getDemoPolls();
      if (demos[targetId]) {
        if (demos[targetId].password !== passToTry) {
          setEventLockError(t.invalidPassword);
          setLoadingPoll(false);
          return;
        }
        const demoPoll = demos[targetId].poll;
        setPoll(demoPoll);
        setEventPassword(passToTry);
        sessionStorage.setItem(`labflow-poll-pass-${targetId}`, passToTry);
        setEditSettingsForm({
          timeStart: demoPoll.settings?.timeStart || '09:00',
          timeEnd: demoPoll.settings?.timeEnd || '18:00',
          intervalMin: demoPoll.settings?.intervalMin || 30,
          addDateStart: '',
          addDateEnd: '',
        });
        saveRecentPoll({
          id: demoPoll.id,
          title: demoPoll.title,
          password: passToTry,
          createdAt: demoPoll.created_at,
          isDemo: true,
        });
        setRecentPolls(loadRecentPolls());
        setLoadingPoll(false);
        return;
      }

      const supabase = getPublicSupabaseClient();
      if (!supabase) {
        setEventLockError('Supabase接続が未設定です。右上の「接続設定」またはローカルデモモードをご利用ください。');
        setLoadingPoll(false);
        return;
      }

      const { data, error } = await supabase.rpc('get_public_poll', {
        p_poll_id: targetId,
        p_password: passToTry,
      });

      if (error) {
        if (error.message?.includes('INVALID_PASSWORD')) {
          setEventLockError(t.invalidPassword);
        } else if (error.message?.includes('POLL_NOT_FOUND')) {
          setEventLockError(t.pollNotFound);
        } else if (error.message?.includes('get_public_poll')) {
          setNeedsMigrationError(true);
          setEventLockError('Supabaseに 012_public_polls.sql マイグレーションが未適用です。');
        } else {
          setEventLockError(error.message);
        }
        return;
      }

      const pollData = data as PublicPollData;
      setPoll(pollData);
      setEventPassword(passToTry);
      sessionStorage.setItem(`labflow-poll-pass-${targetId}`, passToTry);
      setEditSettingsForm({
        timeStart: pollData.settings?.timeStart || '09:00',
        timeEnd: pollData.settings?.timeEnd || '18:00',
        intervalMin: pollData.settings?.intervalMin || 30,
        addDateStart: '',
        addDateEnd: '',
      });
      saveRecentPoll({
        id: pollData.id,
        title: pollData.title,
        password: passToTry,
        createdAt: pollData.created_at,
      });
      setRecentPolls(loadRecentPolls());
    } catch (err: any) {
      setEventLockError(err.message || t.invalidPassword);
    } finally {
      setLoadingPoll(false);
    }
  };

  // Add candidate dates helper
  const handleAddDatesToCreateForm = () => {
    if (!createForm.dateStart) return;
    const start = parseISO(createForm.dateStart);
    const end = createForm.dateEnd ? parseISO(createForm.dateEnd) : start;
    if (!isValid(start) || !isValid(end) || start > end) {
      showToast('error', '開始日と終了日を正しく指定してください');
      return;
    }
    const nextSet = new Set(createForm.dates);
    let cur = start;
    while (cur <= end) {
      nextSet.add(format(cur, 'yyyy-MM-dd'));
      cur = addDays(cur, 1);
    }
    setCreateForm({
      ...createForm,
      dates: Array.from(nextSet).sort(),
      dateStart: '',
      dateEnd: '',
    });
  };

  const handleQuickAddNextWeekdays = () => {
    const mon = nextMonday(new Date());
    const nextSet = new Set(createForm.dates);
    for (let i = 0; i < 5; i++) {
      nextSet.add(format(addDays(mon, i), 'yyyy-MM-dd'));
    }
    setCreateForm({
      ...createForm,
      dates: Array.from(nextSet).sort(),
    });
  };

  // Create new public poll
  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createForm.title.trim()) {
      showToast('error', 'イベント名を入力してください');
      return;
    }
    if (!createForm.password.trim()) {
      showToast('error', '閲覧・回答用パスワードを設定してください');
      return;
    }
    if (createForm.dates.length === 0) {
      showToast('error', '候補日を1つ以上追加してください');
      return;
    }

    setCreating(true);
    try {
      const settings = {
        timeStart: createForm.timeStart,
        timeEnd: createForm.timeEnd,
        intervalMin: Number(createForm.intervalMin),
      };

      if (useDemoMode) {
        const newId =
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : 'demo-' + Date.now().toString(36);
        const nowIso = new Date().toISOString();
        const demoPoll: PublicPollData = {
          id: newId,
          title: createForm.title.trim(),
          description: createForm.description.trim(),
          type: 'schedule',
          status: 'open',
          deadline: createForm.deadline ? new Date(createForm.deadline).toISOString() : null,
          settings,
          created_at: nowIso,
          updated_at: nowIso,
          options: createForm.dates.map((d, idx) => ({
            id: `${newId}-opt-${idx}`,
            poll_id: newId,
            text: d,
            order_index: idx,
          })),
          votes: [],
        };
        const demos = getDemoPolls();
        demos[newId] = { poll: demoPoll, password: createForm.password.trim() };
        saveDemoPolls(demos);
        sessionStorage.setItem(`labflow-poll-pass-${newId}`, createForm.password.trim());
        saveRecentPoll({
          id: newId,
          title: demoPoll.title,
          password: createForm.password.trim(),
          createdAt: nowIso,
          isDemo: true,
        });
        setRecentPolls(loadRecentPolls());
        setPoll(demoPoll);
        setEventPassword(createForm.password.trim());
        navigateToPoll(newId);
        showToast('success', '日程調整を作成しました！');
        return;
      }

      const supabase = getPublicSupabaseClient();
      if (!supabase) {
        showToast('error', 'Supabase接続が設定されていません');
        return;
      }

      const { data: newId, error } = await supabase.rpc('create_public_poll', {
        p_title: createForm.title.trim(),
        p_description: createForm.description.trim(),
        p_type: 'schedule',
        p_deadline: createForm.deadline ? new Date(createForm.deadline).toISOString() : null,
        p_settings: settings,
        p_options: createForm.dates,
        p_password: createForm.password.trim(),
        p_site_passcode: verifiedSitePasscode || null,
      });

      if (error) {
        if (error.message?.includes('create_public_poll')) {
          setNeedsMigrationError(true);
          showToast(
            'error',
            'Supabaseに012_public_polls.sqlが未適用です。ローカルデモモードに切り替えるかSQLを実行してください。'
          );
          return;
        }
        throw error;
      }

      const createdId = String(newId);
      const cleanPass = createForm.password.trim();
      sessionStorage.setItem(`labflow-poll-pass-${createdId}`, cleanPass);
      saveRecentPoll({
        id: createdId,
        title: createForm.title.trim(),
        password: cleanPass,
        createdAt: new Date().toISOString(),
      });
      setRecentPolls(loadRecentPolls());
      navigateToPoll(createdId);
      await handleUnlockPoll(createdId, cleanPass);
      showToast('success', '日程調整を作成しました！');
    } catch (err: any) {
      showToast('error', err.message || '作成に失敗しました');
    } finally {
      setCreating(false);
    }
  };

  // Load an existing respondent's vote for re-editing
  const handleSelectRespondent = (name: string) => {
    setVoterName(name);
    const existing = poll?.votes?.find(v => v.voter_name === name);
    if (existing) {
      const cloned = JSON.parse(JSON.stringify(existing.answers || {}));
      setComment(cloned._comment || '');
      setMyAnswers(cloned);
      setActiveTab('vote');
    }
  };

  const handleStartNewVoter = () => {
    setVoterName('');
    setComment('');
    setMyAnswers({});
    setActiveTab('vote');
  };

  // Time slots calculation
  const timeSlots = useMemo(() => {
    if (!poll) return [];
    const startStr = poll.settings?.timeStart || '09:00';
    const endStr = poll.settings?.timeEnd || '18:00';
    const interval = Number(poll.settings?.intervalMin) || 30;

    const slots: string[] = [];
    const baseDate = new Date(2026, 0, 1);
    const start = parse(startStr, 'HH:mm', baseDate);
    const end = parse(endStr, 'HH:mm', baseDate);
    if (!isValid(start) || !isValid(end) || start > end) return ['09:00', '10:00', '11:00', '12:00'];

    let cur = start;
    while (cur <= end) {
      slots.push(format(cur, 'HH:mm'));
      cur = addMinutes(cur, interval);
    }
    return slots;
  }, [poll]);

  const dates = useMemo(() => {
    if (!poll?.options) return [];
    return poll.options.map(o => o.text);
  }, [poll]);

  const canAttend = myAnswers['_attendance'] !== false;

  const paintSlot = (date: string, time: string, status: string) => {
    if (myAnswers[`_daily_${date}`] === '✕') return;
    setMyAnswers(prev => ({
      ...prev,
      [date]: {
        ...(prev[date] || {}),
        [time]: status,
      },
    }));
  };

  const paintDaily = (date: string, status: string) => {
    setMyAnswers(prev => {
      const nextDateObj: Record<string, string> = { ...(prev[date] || {}) };
      if (status === '✕') {
        timeSlots.forEach(tm => {
          nextDateObj[tm] = '✕';
        });
      } else if (status === '◎' || status === '◯') {
        timeSlots.forEach(tm => {
          nextDateObj[tm] = status;
        });
      } else if (status === '△') {
        timeSlots.forEach(tm => {
          nextDateObj[tm] = '△';
        });
      }
      return {
        ...prev,
        [`_daily_${date}`]: status,
        [date]: nextDateObj,
      };
    });
  };

  const handleFillAllOk = () => {
    const next: Record<string, any> = { _attendance: true };
    dates.forEach(d => {
      next[`_daily_${d}`] = '◯';
      next[d] = {};
      timeSlots.forEach(tm => {
        next[d][tm] = '◯';
      });
    });
    setMyAnswers(next);
  };

  const handleClearAll = () => {
    setMyAnswers({ _attendance: true });
  };

  // Save Vote
  const handleSaveVote = async () => {
    if (!poll) return;
    const cleanName = voterName.trim();
    if (!cleanName) {
      showToast('error', lang === 'ja' ? 'お名前を入力してください' : 'Please enter your name');
      return;
    }

    setSavingVote(true);
    try {
      const payloadAnswers = {
        ...myAnswers,
        _comment: comment.trim(),
      };

      const demos = getDemoPolls();
      if (demos[poll.id]) {
        const existingIdx = demos[poll.id].poll.votes.findIndex(v => v.voter_name === cleanName);
        const nowIso = new Date().toISOString();
        if (existingIdx >= 0) {
          demos[poll.id].poll.votes[existingIdx].answers = payloadAnswers;
          demos[poll.id].poll.votes[existingIdx].updated_at = nowIso;
        } else {
          demos[poll.id].poll.votes.push({
            id: 'vote-' + Date.now(),
            poll_id: poll.id,
            voter_name: cleanName,
            answers: payloadAnswers,
            created_at: nowIso,
            updated_at: nowIso,
          });
        }
        saveDemoPolls(demos);
        setPoll({ ...demos[poll.id].poll });
        showToast('success', t.voteSaved);
        setActiveTab('results');
        return;
      }

      const supabase = getPublicSupabaseClient();
      if (!supabase) throw new Error('Supabase client not initialized');

      const { error } = await supabase.rpc('submit_public_vote', {
        p_poll_id: poll.id,
        p_password: eventPassword,
        p_voter_name: cleanName,
        p_answers: payloadAnswers,
      });

      if (error) throw error;

      await handleUnlockPoll(poll.id, eventPassword);
      showToast('success', t.voteSaved);
      setActiveTab('results');
    } catch (err: any) {
      showToast('error', err.message || 'Failed to save vote');
    } finally {
      setSavingVote(false);
    }
  };

  // Delete Vote
  const handleDeleteVote = async () => {
    if (!poll || !voterName.trim()) return;
    if (!window.confirm(t.confirmDeleteVote)) return;

    try {
      const cleanName = voterName.trim();
      const demos = getDemoPolls();
      if (demos[poll.id]) {
        demos[poll.id].poll.votes = demos[poll.id].poll.votes.filter(v => v.voter_name !== cleanName);
        saveDemoPolls(demos);
        setPoll({ ...demos[poll.id].poll });
        handleStartNewVoter();
        showToast('info', '削除しました');
        return;
      }

      const supabase = getPublicSupabaseClient();
      if (!supabase) return;

      const { error } = await supabase.rpc('delete_public_vote', {
        p_poll_id: poll.id,
        p_password: eventPassword,
        p_voter_name: cleanName,
      });
      if (error) throw error;

      handleStartNewVoter();
      await handleUnlockPoll(poll.id, eventPassword);
      showToast('info', '削除しました');
    } catch (err: any) {
      showToast('error', err.message || '削除に失敗しました');
    }
  };

  // Update Poll Settings / Dates
  const handleUpdatePollSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poll) return;

    try {
      const nextDatesSet = new Set(dates);
      if (editSettingsForm.addDateStart) {
        const start = parseISO(editSettingsForm.addDateStart);
        const end = editSettingsForm.addDateEnd ? parseISO(editSettingsForm.addDateEnd) : start;
        if (isValid(start) && isValid(end) && start <= end) {
          let cur = start;
          while (cur <= end) {
            nextDatesSet.add(format(cur, 'yyyy-MM-dd'));
            cur = addDays(cur, 1);
          }
        }
      }
      const updatedDates = Array.from(nextDatesSet).sort();
      const updatedSettings = {
        ...poll.settings,
        timeStart: editSettingsForm.timeStart,
        timeEnd: editSettingsForm.timeEnd,
        intervalMin: Number(editSettingsForm.intervalMin),
      };

      const demos = getDemoPolls();
      if (demos[poll.id]) {
        demos[poll.id].poll.settings = updatedSettings;
        demos[poll.id].poll.options = updatedDates.map((d, idx) => ({
          id: `${poll.id}-opt-${idx}`,
          poll_id: poll.id,
          text: d,
          order_index: idx,
        }));
        saveDemoPolls(demos);
        setPoll({ ...demos[poll.id].poll });
        setShowEditSettings(false);
        showToast('success', '設定を更新しました');
        return;
      }

      const supabase = getPublicSupabaseClient();
      if (!supabase) return;

      const { error } = await supabase.rpc('update_public_poll', {
        p_poll_id: poll.id,
        p_password: eventPassword,
        p_title: poll.title,
        p_description: poll.description,
        p_status: poll.status,
        p_deadline: poll.deadline,
        p_settings: updatedSettings,
        p_options: updatedDates,
      });
      if (error) throw error;

      setShowEditSettings(false);
      await handleUnlockPoll(poll.id, eventPassword);
      showToast('success', '設定を更新しました');
    } catch (err: any) {
      showToast('error', err.message || '更新に失敗しました');
    }
  };

  const handleTogglePollStatus = async () => {
    if (!poll) return;
    const nextStatus = poll.status === 'open' ? 'closed' : 'open';
    try {
      const demos = getDemoPolls();
      if (demos[poll.id]) {
        demos[poll.id].poll.status = nextStatus;
        saveDemoPolls(demos);
        setPoll({ ...demos[poll.id].poll });
        return;
      }
      const supabase = getPublicSupabaseClient();
      if (!supabase) return;
      const { error } = await supabase.rpc('update_public_poll', {
        p_poll_id: poll.id,
        p_password: eventPassword,
        p_title: poll.title,
        p_description: poll.description,
        p_status: nextStatus,
        p_deadline: poll.deadline,
        p_settings: poll.settings,
        p_options: dates,
      });
      if (error) throw error;
      await handleUnlockPoll(poll.id, eventPassword);
    } catch (err: any) {
      showToast('error', err.message);
    }
  };

  // Aggregation helper
  const getAggregatedCell = (date: string, time: string) => {
    const counts: Record<string, number> = { '◎': 0, '◯': 0, '△': 0, '✕': 0 };
    const votersByStatus: Record<string, string[]> = { '◎': [], '◯': [], '△': [], '✕': [] };

    poll?.votes?.forEach(v => {
      const isAttending = v.answers?.['_attendance'] !== false;
      let status = '';
      if (!isAttending) {
        status = '✕';
      } else {
        status = v.answers?.[date]?.[time] || '';
        if (!status) {
          const daily = v.answers?.[`_daily_${date}`];
          if (daily === '✕') status = '✕';
          else if (daily === '◎' || daily === '◯') status = daily;
          else if (daily === '△') status = '△';
        }
      }
      if (status && counts[status] !== undefined) {
        counts[status]++;
        votersByStatus[status].push(v.voter_name);
      }
    });

    const availableCount = counts['◎'] + counts['◯'];
    const maybeCount = counts['△'];
    const unavailableCount = counts['✕'];
    const score = counts['◎'] * 3 + counts['◯'] * 2 + counts['△'] * 1;
    return { counts, votersByStatus, availableCount, maybeCount, unavailableCount, score };
  };

  // Compute Top Recommended Slots
  const bestSlots = useMemo(() => {
    if (!poll?.votes || poll.votes.length === 0) return [];
    const list: {
      date: string;
      time: string;
      score: number;
      availableCount: number;
      maybeCount: number;
      unavailableCount: number;
      counts: Record<string, number>;
    }[] = [];

    dates.forEach(date => {
      timeSlots.forEach(time => {
        const agg = getAggregatedCell(date, time);
        if (agg.availableCount > 0 || agg.maybeCount > 0) {
          list.push({
            date,
            time,
            score: agg.score,
            availableCount: agg.availableCount,
            maybeCount: agg.maybeCount,
            unavailableCount: agg.unavailableCount,
            counts: agg.counts,
          });
        }
      });
    });

    list.sort((a, b) => {
      if (a.unavailableCount !== b.unavailableCount) return a.unavailableCount - b.unavailableCount;
      if (b.availableCount !== a.availableCount) return b.availableCount - a.availableCount;
      return b.score - a.score;
    });

    return list.slice(0, 6);
  }, [poll, dates, timeSlots]);

  const formatDateLabel = (dateStr: string) => {
    const parsed = parseISO(dateStr);
    if (!isValid(parsed)) return dateStr;
    return format(parsed, lang === 'ja' ? 'M/d (E)' : 'MMM d (EEE)', {
      locale: lang === 'ja' ? ja : enUS,
    });
  };

  const copyShareInfo = (mode: 'invite' | 'url') => {
    if (!poll) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?id=${poll.id}`;
    const text =
      mode === 'url'
        ? shareUrl
        : lang === 'ja'
        ? `【日程調整】${poll.title}\nURL: ${shareUrl}\nパスワード: ${eventPassword}`
        : `[Schedule Poll] ${poll.title}\nURL: ${shareUrl}\nPassword: ${eventPassword}`;
    navigator.clipboard.writeText(text);
    setCopiedType(mode);
    setTimeout(() => setCopiedType(null), 2500);
  };

  const brushOptions: { v: '◎' | '◯' | '△' | '✕'; label: string; c: string }[] = [
    {
      v: '◎',
      label: t.brushHigh,
      c: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700',
    },
    {
      v: '◯',
      label: t.brushOk,
      c: 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-900/50 dark:text-blue-200 dark:border-blue-700',
    },
    {
      v: '△',
      label: t.brushMaybe,
      c: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-700',
    },
    {
      v: '✕',
      label: t.brushNo,
      c: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-900/50 dark:text-rose-200 dark:border-rose-700',
    },
  ];

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 transition-colors">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-gray-800/90 backdrop-blur border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex items-center gap-2.5 cursor-pointer"
            onClick={() => navigateToPoll(null)}
          >
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <CalendarDays size={20} />
            </div>
            <div>
              <div className="font-bold text-lg leading-tight flex items-center gap-2">
                {t.appName}
                {useDemoMode && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                    {t.demoModeBadge}
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 hidden sm:block">{t.appSubtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activePollId && (
              <button
                onClick={() => navigateToPoll(null)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-1.5 transition-colors"
              >
                <ArrowLeft size={14} />
                {t.backToHome}
              </button>
            )}

            <button
              onClick={() => setShowSitePassModal(true)}
              className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300"
              title={t.sitePasscodeConfigBtn}
            >
              <Shield size={16} />
            </button>

            <button
              onClick={() => setShowDbModal(true)}
              className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300"
              title={t.dbConfigBtn}
            >
              <Database size={16} />
            </button>

            <button
              onClick={toggleLang}
              className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-semibold flex items-center gap-1"
            >
              <Globe size={14} />
              {lang === 'ja' ? 'EN' : 'JA'}
            </button>

            <button
              onClick={() => setIsDark(!isDark)}
              className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300"
            >
              {isDark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg border bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 animate-fade-in">
          {toast.type === 'error' ? (
            <AlertCircle size={18} className="text-rose-500 shrink-0" />
          ) : (
            <CheckCircle2 size={18} className="text-emerald-500 shrink-0" />
          )}
          <span className="text-sm font-medium">{toast.message}</span>
        </div>
      )}

      {/* Migration Notice Banner if 012_public_polls.sql hasn't been executed on Supabase yet */}
      {needsMigrationError && !useDemoMode && (
        <div className="max-w-4xl mx-auto mt-4 px-4">
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-amber-800 dark:text-amber-200">
              <p className="font-bold text-sm mb-1">Supabaseに公開日程調整テーブル（012_public_polls.sql）が未作成です</p>
              <p>
                SupabaseダッシュボードのSQL Editorで <code>supabase/migrations/012_public_polls.sql</code> を実行するか、今すぐブラウザ単体で動くローカルデモモードをお試しいただけます。
              </p>
            </div>
            <button
              onClick={() => {
                setUseDemoMode(true);
                setNeedsMigrationError(false);
              }}
              className="px-3 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg shrink-0"
            >
              {t.switchDemoMode}
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 py-6">
        {/* 1. Site-wide Passcode Gate */}
        {siteLockRequired && !siteUnlocked ? (
          <div className="max-w-md mx-auto mt-12 bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-md border border-gray-200 dark:border-gray-700">
            <div className="w-12 h-12 rounded-2xl bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
              <Shield size={24} />
            </div>
            <h1 className="text-xl font-bold mb-1">{t.siteLockTitle}</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">{t.siteLockDesc}</p>
            <form onSubmit={handleSiteUnlock} className="space-y-4">
              <input
                type="password"
                className="input-field w-full"
                placeholder={t.sitePasscodePlaceholder}
                value={sitePasscodeInput}
                onChange={e => setSitePasscodeInput(e.target.value)}
                autoFocus
                required
              />
              {sitePasscodeError && <p className="text-xs text-rose-500 font-medium">{sitePasscodeError}</p>}
              <button type="submit" className="btn btn-primary w-full justify-center">
                <Unlock size={16} />
                {t.unlockBtn}
              </button>
            </form>
          </div>
        ) : activePollId && !poll ? (
          /* 2. Event Password Gate */
          <div className="max-w-md mx-auto mt-12 bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-md border border-gray-200 dark:border-gray-700">
            <div className="w-12 h-12 rounded-2xl bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
              <Lock size={24} />
            </div>
            <h1 className="text-xl font-bold mb-1">{t.eventLockTitle}</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">{t.eventLockDesc}</p>
            <div className="text-xs font-mono text-gray-400 dark:text-gray-500 mb-4 break-all">
              ID: {activePollId}
            </div>
            <form
              onSubmit={e => {
                e.preventDefault();
                handleUnlockPoll(activePollId, eventPasswordInput);
              }}
              className="space-y-4"
            >
              <input
                type="password"
                className="input-field w-full"
                placeholder={t.eventPasswordPlaceholder}
                value={eventPasswordInput}
                onChange={e => setEventPasswordInput(e.target.value)}
                autoFocus
                required
              />
              {eventLockError && <p className="text-xs text-rose-500 font-medium">{eventLockError}</p>}
              <button
                type="submit"
                disabled={loadingPoll}
                className="btn btn-primary w-full justify-center"
              >
                <Unlock size={16} />
                {loadingPoll ? '...' : t.openEventBtn}
              </button>
            </form>
          </div>
        ) : !activePollId ? (
          /* 3. Home View: Create New Schedule Poll + Recent Polls */
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left: Create New Poll Form */}
            <div className="lg:col-span-7 bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm border border-gray-200 dark:border-gray-700">
              <div className="flex items-center gap-2 mb-5">
                <Plus size={20} className="text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-xl font-bold">{t.createTitle}</h2>
              </div>

              <form onSubmit={handleCreatePoll} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-1">{t.pollTitleLabel}</label>
                  <input
                    type="text"
                    className="input-field w-full"
                    placeholder={t.pollTitlePlaceholder}
                    value={createForm.title}
                    onChange={e => setCreateForm({ ...createForm, title: e.target.value })}
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1 flex items-center gap-1">
                      <Lock size={14} className="text-indigo-500" />
                      {t.eventPasswordLabel}
                    </label>
                    <input
                      type="text"
                      className="input-field w-full"
                      placeholder="例: lab2026"
                      value={createForm.password}
                      onChange={e => setCreateForm({ ...createForm, password: e.target.value })}
                      required
                    />
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">{t.eventPasswordHint}</p>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-1">{t.deadlineLabel}</label>
                    <input
                      type="datetime-local"
                      className="input-field w-full"
                      value={createForm.deadline}
                      onChange={e => setCreateForm({ ...createForm, deadline: e.target.value })}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">{t.pollDescLabel}</label>
                  <textarea
                    className="input-field w-full"
                    rows={2}
                    placeholder={t.pollDescPlaceholder}
                    value={createForm.description}
                    onChange={e => setCreateForm({ ...createForm, description: e.target.value })}
                  />
                </div>

                {/* Time Range Settings */}
                <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                    <Clock size={14} />
                    {t.timeRangeTitle}
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs text-gray-500 block mb-1">{t.startTime}</label>
                      <input
                        type="time"
                        className="input-field py-1.5 w-full"
                        value={createForm.timeStart}
                        onChange={e => setCreateForm({ ...createForm, timeStart: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="text-xs text-gray-500 block mb-1">{t.endTime}</label>
                      <input
                        type="time"
                        className="input-field py-1.5 w-full"
                        value={createForm.timeEnd}
                        onChange={e => setCreateForm({ ...createForm, timeEnd: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="text-xs text-gray-500 block mb-1">{t.interval}</label>
                      <select
                        className="input-field py-1.5 w-full"
                        value={createForm.intervalMin}
                        onChange={e => setCreateForm({ ...createForm, intervalMin: Number(e.target.value) })}
                      >
                        <option value={15}>{t.min15}</option>
                        <option value={30}>{t.min30}</option>
                        <option value={60}>{t.min60}</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Candidate Dates Selection */}
                <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                      {t.candidateDatesTitle}
                    </span>
                    <button
                      type="button"
                      onClick={handleQuickAddNextWeekdays}
                      className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      {t.quickNextWeek}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="date"
                      className="input-field py-1.5 flex-1 min-w-[135px]"
                      value={createForm.dateStart}
                      onChange={e => setCreateForm({ ...createForm, dateStart: e.target.value })}
                    />
                    <span className="text-gray-400">〜</span>
                    <input
                      type="date"
                      className="input-field py-1.5 flex-1 min-w-[135px]"
                      value={createForm.dateEnd}
                      onChange={e => setCreateForm({ ...createForm, dateEnd: e.target.value })}
                    />
                    <button
                      type="button"
                      onClick={handleAddDatesToCreateForm}
                      className="btn btn-secondary py-1.5 px-3 text-sm"
                    >
                      {t.addBtn}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {createForm.dates.length === 0 ? (
                      <span className="text-xs text-gray-400">{t.noDatesSelected}</span>
                    ) : (
                      createForm.dates.map(d => (
                        <span
                          key={d}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-indigo-50 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800"
                        >
                          {formatDateLabel(d)}
                          <button
                            type="button"
                            onClick={() =>
                              setCreateForm({
                                ...createForm,
                                dates: createForm.dates.filter(x => x !== d),
                              })
                            }
                            className="hover:text-rose-500"
                          >
                            <Trash2 size={12} />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={creating}
                  className="btn btn-primary w-full justify-center py-2.5 text-base"
                >
                  <Sparkles size={18} />
                  {creating ? t.creating : t.createSubmitBtn}
                </button>
              </form>
            </div>

            {/* Right: Recent Polls & Open by ID */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm border border-gray-200 dark:border-gray-700">
                <h3 className="font-bold text-base mb-3 flex items-center gap-2">
                  <CalendarDays size={18} className="text-indigo-500" />
                  {t.recentPollsTitle}
                </h3>
                {recentPolls.length === 0 ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">{t.noRecentPolls}</p>
                ) : (
                  <div className="space-y-2.5">
                    {recentPolls.map(item => (
                      <div
                        key={item.id}
                        onClick={() => navigateToPoll(item.id)}
                        className="p-3 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-indigo-400 dark:hover:border-indigo-500 cursor-pointer transition-all flex items-center justify-between gap-2 bg-gray-50/50 dark:bg-gray-900/30"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate flex items-center gap-1.5">
                            {item.title}
                            {item.isDemo && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                Demo
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-gray-400 truncate">ID: {item.id}</div>
                        </div>
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            const next = recentPolls.filter(r => r.id !== item.id);
                            localStorage.setItem(RECENT_POLLS_KEY, JSON.stringify(next));
                            setRecentPolls(next);
                          }}
                          className="p-1.5 text-gray-400 hover:text-rose-500"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* 4. Unlocked Poll View: Share Banner + Vote / Results Matrix */
          poll && (
            <div className="space-y-6">
              {/* Poll Header Card */}
              <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm border border-gray-200 dark:border-gray-700">
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2.5 py-0.5 text-xs font-semibold rounded-full ${
                          poll.status === 'open'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300'
                        }`}
                      >
                        {poll.status === 'open' ? t.statusOpen : t.statusClosed}
                      </span>
                      <span className="text-xs text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-700 px-2.5 py-0.5 rounded-full">
                        {poll.settings?.intervalMin || 30} min ({poll.settings?.timeStart || '09:00'}〜
                        {poll.settings?.timeEnd || '18:00'})
                      </span>
                      {poll.deadline && (
                        <span className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/20 px-2.5 py-0.5 rounded-full font-medium">
                          {t.deadlineLabel}: {format(new Date(poll.deadline), 'yyyy/MM/dd HH:mm')}
                        </span>
                      )}
                    </div>
                    <h1 className="text-2xl font-bold">{poll.title}</h1>
                    {poll.description && (
                      <p className="text-sm text-gray-600 dark:text-gray-300 whitespace-pre-wrap">
                        {poll.description}
                      </p>
                    )}
                  </div>

                  {/* Share & Organizer Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      onClick={() => copyShareInfo('invite')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-900/40 dark:text-indigo-200 flex items-center gap-1.5 border border-indigo-200 dark:border-indigo-800 transition-colors"
                    >
                      {copiedType === 'invite' ? <Check size={14} /> : <Share2 size={14} />}
                      {copiedType === 'invite' ? t.copied : t.copyInviteBtn}
                    </button>
                    <button
                      onClick={() => copyShareInfo('url')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-1.5"
                    >
                      {copiedType === 'url' ? <Check size={14} /> : <Copy size={14} />}
                      {t.copyUrlOnlyBtn}
                    </button>
                    <button
                      onClick={() => setShowEditSettings(!showEditSettings)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-1.5"
                    >
                      <SettingsIcon size={14} />
                      {t.editPollSettingsBtn}
                    </button>
                    <button
                      onClick={() => handleUnlockPoll(poll.id, eventPassword)}
                      className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700"
                      title="最新状態に更新"
                    >
                      <RefreshCw size={15} />
                    </button>
                  </div>
                </div>

                {/* Collapsible Organizer Settings Editor */}
                {showEditSettings && (
                  <form
                    onSubmit={handleUpdatePollSettings}
                    className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
                  >
                    <div className="md:col-span-2">
                      <label className="text-xs text-gray-500 block mb-1">{t.startTime}</label>
                      <input
                        type="time"
                        className="input-field py-1.5 w-full text-sm"
                        value={editSettingsForm.timeStart}
                        onChange={e => setEditSettingsForm({ ...editSettingsForm, timeStart: e.target.value })}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="text-xs text-gray-500 block mb-1">{t.endTime}</label>
                      <input
                        type="time"
                        className="input-field py-1.5 w-full text-sm"
                        value={editSettingsForm.timeEnd}
                        onChange={e => setEditSettingsForm({ ...editSettingsForm, timeEnd: e.target.value })}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="text-xs text-gray-500 block mb-1">{t.interval}</label>
                      <select
                        className="input-field py-1.5 w-full text-sm"
                        value={editSettingsForm.intervalMin}
                        onChange={e =>
                          setEditSettingsForm({ ...editSettingsForm, intervalMin: Number(e.target.value) })
                        }
                      >
                        <option value={15}>{t.min15}</option>
                        <option value={30}>{t.min30}</option>
                        <option value={60}>{t.min60}</option>
                      </select>
                    </div>
                    <div className="md:col-span-4">
                      <label className="text-xs text-gray-500 block mb-1">{t.addDateRange}</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="date"
                          className="input-field py-1.5 text-xs flex-1"
                          value={editSettingsForm.addDateStart}
                          onChange={e =>
                            setEditSettingsForm({ ...editSettingsForm, addDateStart: e.target.value })
                          }
                        />
                        <span>〜</span>
                        <input
                          type="date"
                          className="input-field py-1.5 text-xs flex-1"
                          value={editSettingsForm.addDateEnd}
                          onChange={e =>
                            setEditSettingsForm({ ...editSettingsForm, addDateEnd: e.target.value })
                          }
                        />
                      </div>
                    </div>
                    <div className="md:col-span-2 flex gap-2">
                      <button type="submit" className="btn btn-primary py-1.5 px-3 text-xs flex-1 justify-center">
                        {t.saveVoteBtn.slice(0, 4)}
                      </button>
                      <button
                        type="button"
                        onClick={handleTogglePollStatus}
                        className="btn btn-secondary py-1.5 px-2.5 text-xs"
                      >
                        {t.toggleStatusBtn}
                      </button>
                    </div>
                  </form>
                )}

                {/* Respondents Bar (Click name to load & re-edit!) */}
                <div className="mt-5 pt-4 border-t border-gray-100 dark:border-gray-700 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 flex items-center gap-1">
                    <Users size={14} />
                    {t.reEditHint}
                  </span>
                  {poll.votes && poll.votes.length > 0 ? (
                    poll.votes.map(v => (
                      <button
                        key={v.id || v.voter_name}
                        onClick={() => handleSelectRespondent(v.voter_name)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all flex items-center gap-1 ${
                          voterName === v.voter_name
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                            : 'bg-gray-50 dark:bg-gray-900/50 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-indigo-400'
                        }`}
                      >
                        <Edit3 size={11} />
                        {v.voter_name}
                        {v.answers?.['_attendance'] === false && (
                          <span className="text-[10px] opacity-75">(✕)</span>
                        )}
                      </button>
                    ))
                  ) : (
                    <span className="text-xs text-gray-400">0</span>
                  )}
                  <button
                    onClick={handleStartNewVoter}
                    className="px-2.5 py-1 rounded-lg text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/30"
                  >
                    {t.newVoterBtn}
                  </button>
                </div>
              </div>

              {/* Best Time Slots Recommendation Card */}
              {bestSlots.length > 0 && (
                <div className="bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-950/40 dark:to-teal-950/30 rounded-2xl p-4 border border-emerald-200 dark:border-emerald-800/60">
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 mb-2.5 flex items-center gap-1.5">
                    <Sparkles size={15} />
                    {t.bestSlotsTitle}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {bestSlots.map((slot, i) => (
                      <div
                        key={`${slot.date}-${slot.time}`}
                        className="bg-white/90 dark:bg-gray-800/90 rounded-xl px-3.5 py-2.5 border border-emerald-200/80 dark:border-emerald-800/50 flex items-center justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center">
                              {i + 1}
                            </span>
                            <span className="font-bold text-sm">
                              {formatDateLabel(slot.date)} {slot.time}
                            </span>
                          </div>
                          <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                            ◎ {slot.counts['◎']} / ◯ {slot.counts['◯']} / △ {slot.counts['△']} / ✕{' '}
                            {slot.counts['✕']}
                          </div>
                        </div>
                        {slot.unavailableCount === 0 && (
                          <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                            {t.allAvailableBadge}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* View Mode Switch Tabs */}
              <div className="flex border-b border-gray-200 dark:border-gray-700">
                <button
                  onClick={() => setActiveTab('vote')}
                  className={`px-5 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
                    activeTab === 'vote'
                      ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                      : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  {t.tabVote}
                </button>
                <button
                  onClick={() => setActiveTab('results')}
                  className={`px-5 py-2.5 text-sm font-semibold border-b-2 transition-colors flex items-center gap-2 ${
                    activeTab === 'results'
                      ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                      : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  {t.tabResults}
                  <span className="px-2 py-0.5 text-xs rounded-full bg-gray-100 dark:bg-gray-700">
                    {poll.votes?.length || 0}
                  </span>
                </button>
              </div>

              {/* Voter Info & Matrix Card */}
              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
                {activeTab === 'vote' && (
                  <div className="p-5 border-b border-gray-200 dark:border-gray-700 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                      <div className="md:col-span-4">
                        <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                          {t.voterNameLabel}
                        </label>
                        <input
                          type="text"
                          className="input-field w-full font-medium"
                          placeholder={t.voterNamePlaceholder}
                          value={voterName}
                          onChange={e => setVoterName(e.target.value)}
                        />
                      </div>
                      <div className="md:col-span-5">
                        <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                          {t.commentLabel}
                        </label>
                        <input
                          type="text"
                          className="input-field w-full"
                          placeholder={t.commentPlaceholder}
                          value={comment}
                          onChange={e => setComment(e.target.value)}
                        />
                      </div>
                      <div className="md:col-span-3">
                        <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                          {t.canAttendLabel}
                        </label>
                        <div className="flex rounded-lg p-1 bg-gray-100 dark:bg-gray-900 border border-gray-200 dark:border-gray-700">
                          <button
                            type="button"
                            onClick={() => setMyAnswers({ ...myAnswers, _attendance: true })}
                            className={`flex-1 py-1 text-xs font-semibold rounded-md transition-colors ${
                              canAttend
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'text-gray-500 hover:text-gray-800 dark:text-gray-400'
                            }`}
                          >
                            {t.canAttendYes}
                          </button>
                          <button
                            type="button"
                            onClick={() => setMyAnswers({ ...myAnswers, _attendance: false })}
                            className={`flex-1 py-1 text-xs font-semibold rounded-md transition-colors ${
                              !canAttend
                                ? 'bg-rose-600 text-white shadow-sm'
                                : 'text-gray-500 hover:text-gray-800 dark:text-gray-400'
                            }`}
                          >
                            {t.canAttendNo}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Brush Selector Bar */}
                    {canAttend && (
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-gray-500">{t.brushGuide}</span>
                          {brushOptions.map(b => (
                            <button
                              key={b.v}
                              type="button"
                              onClick={() => setCurrentBrush(b.v)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                                currentBrush === b.v
                                  ? `${b.c} ring-2 ring-indigo-500 scale-105 shadow-sm`
                                  : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700'
                              }`}
                            >
                              <span className="text-sm font-bold">{b.v}</span>
                              <span>{b.label}</span>
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleFillAllOk}
                            className="px-2.5 py-1 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 bg-blue-50/60 dark:bg-blue-900/20 hover:bg-blue-100"
                          >
                            {t.fillAllOk}
                          </button>
                          <button
                            type="button"
                            onClick={handleClearAll}
                            className="px-2.5 py-1 text-xs font-medium rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700"
                          >
                            {t.clearAll}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Schedule Matrix Table */}
                {(canAttend || activeTab === 'results') && (
                  <div className="p-4 overflow-x-auto">
                    <table className="w-full text-sm border-collapse select-none min-w-max">
                      <thead>
                        <tr className="bg-gray-50 dark:bg-gray-900/60">
                          <th className="px-3 py-2.5 text-left text-xs font-semibold text-gray-500 border border-gray-200 dark:border-gray-700 sticky left-0 bg-gray-50 dark:bg-gray-900 z-10 w-24">
                            {t.timeCol}
                          </th>
                          {dates.map(date => {
                            const dailyVal = myAnswers[`_daily_${date}`] || '';
                            return (
                              <th
                                key={date}
                                className="p-2 text-center border border-gray-200 dark:border-gray-700 min-w-[115px]"
                              >
                                <div className="font-bold text-gray-800 dark:text-gray-100 mb-1.5">
                                  {formatDateLabel(date)}
                                </div>
                                {activeTab === 'vote' && (
                                  <div
                                    onMouseDown={() => {
                                      setIsDragging(true);
                                      paintDaily(date, currentBrush);
                                    }}
                                    onMouseEnter={() => {
                                      if (isDragging) paintDaily(date, currentBrush);
                                    }}
                                    className={`h-7 rounded-md border text-xs font-semibold flex items-center justify-center cursor-crosshair transition-colors ${
                                      dailyVal === '◎'
                                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-200'
                                        : dailyVal === '◯'
                                        ? 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-900/50 dark:text-blue-200'
                                        : dailyVal === '△'
                                        ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/50 dark:text-amber-200'
                                        : dailyVal === '✕'
                                        ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-900/50 dark:text-rose-200'
                                        : 'bg-white dark:bg-gray-800 text-gray-400 border-gray-200 dark:border-gray-700 hover:bg-gray-100'
                                    }`}
                                  >
                                    {dailyVal || t.dailyRowHint}
                                  </div>
                                )}
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody onMouseLeave={() => setIsDragging(false)}>
                        {timeSlots.map(time => (
                          <tr key={time}>
                            <td className="px-3 py-1.5 font-mono text-xs font-semibold text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 sticky left-0 bg-white dark:bg-gray-800 z-10">
                              {time}
                            </td>
                            {dates.map(date => {
                              if (activeTab === 'vote') {
                                const isLocked = myAnswers[`_daily_${date}`] === '✕';
                                const val = myAnswers[date]?.[time] || '';
                                const style = brushOptions.find(b => b.v === val);
                                return (
                                  <td
                                    key={`${date}-${time}`}
                                    onMouseDown={() => {
                                      setIsDragging(true);
                                      paintSlot(date, time, currentBrush);
                                    }}
                                    onMouseEnter={() => {
                                      if (isDragging) paintSlot(date, time, currentBrush);
                                    }}
                                    className="p-0 border border-gray-200 dark:border-gray-700"
                                  >
                                    <div
                                      className={`w-full h-8 flex items-center justify-center font-bold text-sm transition-colors ${
                                        isLocked
                                          ? 'bg-gray-100 dark:bg-gray-900 text-gray-400 cursor-not-allowed'
                                          : style
                                          ? `${style.c} cursor-crosshair`
                                          : 'bg-white dark:bg-gray-800/60 hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-crosshair'
                                      }`}
                                    >
                                      {val}
                                    </div>
                                  </td>
                                );
                              } else {
                                const agg = getAggregatedCell(date, time);
                                const total =
                                  agg.counts['◎'] + agg.counts['◯'] + agg.counts['△'] + agg.counts['✕'];
                                const maxScore = total * 3;
                                const ratio = maxScore > 0 ? agg.score / maxScore : 0;

                                let bg = 'bg-white dark:bg-gray-800';
                                if (total > 0) {
                                  if (agg.unavailableCount === 0 && ratio >= 0.65) {
                                    bg = 'bg-emerald-100/90 dark:bg-emerald-900/50';
                                  } else if (ratio >= 0.5) {
                                    bg = 'bg-emerald-50 dark:bg-emerald-900/25';
                                  } else if (agg.availableCount > 0 || agg.maybeCount > 0) {
                                    bg = 'bg-amber-50/70 dark:bg-amber-900/20';
                                  } else {
                                    bg = 'bg-rose-50/70 dark:bg-rose-900/20';
                                  }
                                }

                                const tooltip = (['◎', '◯', '△', '✕'] as const)
                                  .map(sym =>
                                    agg.counts[sym] > 0
                                      ? `${sym} (${agg.counts[sym]}): ${agg.votersByStatus[sym].join(', ')}`
                                      : ''
                                  )
                                  .filter(Boolean)
                                  .join('\n');

                                return (
                                  <td
                                    key={`${date}-${time}`}
                                    title={tooltip}
                                    className={`p-0 border border-gray-200 dark:border-gray-700 ${bg}`}
                                  >
                                    <div className="w-full h-8 px-1 flex items-center justify-center gap-1 text-[11px] font-semibold">
                                      {total === 0 ? (
                                        <span className="text-gray-300 dark:text-gray-600">-</span>
                                      ) : (
                                        <>
                                          {agg.counts['◎'] > 0 && (
                                            <span className="text-emerald-700 dark:text-emerald-300">
                                              ◎{agg.counts['◎']}
                                            </span>
                                          )}
                                          {agg.counts['◯'] > 0 && (
                                            <span className="text-blue-700 dark:text-blue-300">
                                              ◯{agg.counts['◯']}
                                            </span>
                                          )}
                                          {agg.counts['△'] > 0 && (
                                            <span className="text-amber-700 dark:text-amber-300">
                                              △{agg.counts['△']}
                                            </span>
                                          )}
                                          {agg.counts['✕'] > 0 && (
                                            <span className="text-rose-600 dark:text-rose-400">
                                              ✕{agg.counts['✕']}
                                            </span>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  </td>
                                );
                              }
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Vote Save / Delete Footer */}
                {activeTab === 'vote' && (
                  <div className="p-4 bg-gray-50 dark:bg-gray-900/40 border-t border-gray-200 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      {poll.votes?.some(v => v.voter_name === voterName.trim()) && (
                        <button
                          type="button"
                          onClick={handleDeleteVote}
                          className="px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded-lg flex items-center gap-1.5"
                        >
                          <Trash2 size={14} />
                          {t.deleteVoteBtn}
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveVote}
                      disabled={savingVote || poll.status === 'closed'}
                      className="btn btn-primary px-6 py-2.5"
                    >
                      <Save size={18} />
                      {savingVote ? t.savingVote : t.saveVoteBtn}
                    </button>
                  </div>
                )}
              </div>

              {/* Respondent Comments Section */}
              <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm border border-gray-200 dark:border-gray-700">
                <h3 className="text-sm font-bold mb-3 flex items-center gap-2">
                  <MessageSquare size={16} className="text-indigo-500" />
                  {t.commentsHeader}
                </h3>
                {poll.votes?.some(v => v.answers?.['_comment']) ? (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {poll.votes
                      .filter(v => v.answers?.['_comment'])
                      .map(v => (
                        <div
                          key={v.id || v.voter_name}
                          className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700"
                        >
                          <div className="text-xs font-bold text-indigo-600 dark:text-indigo-400 mb-1">
                            {v.voter_name}
                          </div>
                          <div className="text-xs text-gray-700 dark:text-gray-200 whitespace-pre-wrap">
                            {v.answers['_comment']}
                          </div>
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400">{t.noComments}</p>
                )}
              </div>
            </div>
          )
        )}
      </main>

      {/* Modal: Supabase Connection & Demo Mode Switch */}
      {showDbModal && (
        <div className="modal-overlay" onClick={() => setShowDbModal(false)}>
          <div className="modal-content max-w-md" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold mb-2">Supabase接続 / 動作モード設定</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
              GitHub Pagesで複数人と回答を共有するにはSupabaseのURLとPublishable Key (Anon Key) を使用します。
            </p>
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={useDemoMode}
                  onChange={e => setUseDemoMode(e.target.checked)}
                />
                <span>ブラウザ内ローカルデモモードを使用する</span>
              </label>

              <div>
                <label className="block text-xs font-medium mb-1">Supabase Project URL</label>
                <input
                  type="text"
                  className="input-field w-full text-xs"
                  placeholder="https://xxxx.supabase.co"
                  value={dbForm.url}
                  onChange={e => setDbForm({ ...dbForm, url: e.target.value })}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Supabase Publishable (Anon) Key</label>
                <input
                  type="text"
                  className="input-field w-full text-xs"
                  placeholder="eyJ... or sb_publishable_..."
                  value={dbForm.anonKey}
                  onChange={e => setDbForm({ ...dbForm, anonKey: e.target.value })}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button className="btn btn-secondary text-xs" onClick={() => setShowDbModal(false)}>
                閉じる
              </button>
              <button
                className="btn btn-primary text-xs"
                onClick={() => {
                  savePublicSupabaseConfig(dbForm.url, dbForm.anonKey);
                  if (dbForm.url && dbForm.anonKey) setUseDemoMode(false);
                  setShowDbModal(false);
                  showToast('success', '接続設定を保存しました');
                }}
              >
                保存して適用
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Site-wide Passcode Admin Configuration */}
      {showSitePassModal && (
        <div className="modal-overlay" onClick={() => setShowSitePassModal(false)}>
          <div className="modal-content max-w-md" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold mb-2">サイト全体の合言葉ロック設定</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
              ツール全体に合言葉を設定すると、合言葉を知っている人だけがアクセス・新規イベント作成できるようになります（空欄で保存すると解除されます）。
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">現在の合言葉 (未設定の場合は空欄)</label>
                <input
                  type="password"
                  className="input-field w-full text-sm"
                  value={sitePassAdminForm.currentPass}
                  onChange={e => setSitePassAdminForm({ ...sitePassAdminForm, currentPass: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">新しい合言葉 (解除する場合は空欄)</label>
                <input
                  type="password"
                  className="input-field w-full text-sm"
                  value={sitePassAdminForm.newPass}
                  onChange={e => setSitePassAdminForm({ ...sitePassAdminForm, newPass: e.target.value })}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button className="btn btn-secondary text-xs" onClick={() => setShowSitePassModal(false)}>
                キャンセル
              </button>
              <button
                className="btn btn-primary text-xs"
                onClick={async () => {
                  const supabase = getPublicSupabaseClient();
                  if (!supabase) {
                    showToast('error', 'Supabase接続時のみDB合言葉を設定できます');
                    return;
                  }
                  const { error } = await supabase.rpc('set_public_site_passcode', {
                    p_current_passcode: sitePassAdminForm.currentPass || null,
                    p_new_passcode: sitePassAdminForm.newPass || null,
                  });
                  if (error) {
                    showToast('error', error.message || '合言葉の更新に失敗しました');
                    return;
                  }
                  setVerifiedSitePasscode(sitePassAdminForm.newPass);
                  sessionStorage.setItem('labflow-public-site-passcode', sitePassAdminForm.newPass);
                  setShowSitePassModal(false);
                  showToast('success', 'サイト合言葉を更新しました');
                }}
              >
                合言葉を更新
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
