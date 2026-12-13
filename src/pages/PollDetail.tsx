import { useState, useEffect, useContext, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CheckSquare, CalendarDays, ArrowLeft, Save, Plus, Trash2, Users, Share2, Download, Loader2, Globe, Lock, Copy, Check, ExternalLink } from 'lucide-react';
import { api } from '../api/client';
import { supabaseGet, supabasePost } from '../api/supabaseClient';
import { ToastContext } from '../App';
import { useAuth } from '../contexts/AuthContext';
import type { Poll, PollOption, PollVote } from '../types';
import { format, parse, addMinutes, isSameDay, addDays, parseISO, isValid } from 'date-fns';
import { ja, enUS } from 'date-fns/locale';
import DateInput from '../components/DateInput';

export default function PollDetail() {
  const { t, i18n } = useTranslation();
  const { id } = useParams();
  const navigate = useNavigate();
  const { addToast } = useContext(ToastContext);
  const { user } = useAuth();
  
  const [poll, setPoll] = useState<Poll | null>(null);
  const [loading, setLoading] = useState(true);
  
  // Voting State
  const [myVote, setMyVote] = useState<Record<string, any>>({});
  const [viewMode, setViewMode] = useState<'edit' | 'vote' | 'results'>(poll?.type === 'survey' ? 'edit' : 'vote');
  
  // Team Sharing State
  const [showShareModal, setShowShareModal] = useState(false);
  const [teams, setTeams] = useState<any[]>([]);
  const [shareTeamId, setShareTeamId] = useState<string>('');
  const [teamFetchError, setTeamFetchError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  // External Public Sharing State (GitHub Pages / Web)
  const [showPublicModal, setShowPublicModal] = useState(false);
  const [publicPassword, setPublicPassword] = useState('');
  const [publicBaseUrl, setPublicBaseUrl] = useState(() => {
    return localStorage.getItem('labflow-public-poll-base-url') || `${window.location.origin}/public-polls`;
  });
  const [publishingPublic, setPublishingPublic] = useState(false);
  const [syncingPublic, setSyncingPublic] = useState(false);
  const [copiedPublic, setCopiedPublic] = useState(false);

  const fetchTeams = async () => {
    setTeamFetchError(null);
    try {
      const data = await supabaseGet<any[]>('/teams');
      setTeams(data || []);
    } catch (e: any) {
      console.error('Failed to fetch teams', e);
      setTeamFetchError(e.message || t('polls.failedFetchTeams', 'チームの取得に失敗しました'));
    }
  };
  
  const fetchPoll = async () => {
    try {
      const data = await api.get<Poll>(`/polls/${id}`);
      setPoll(data);
      if (data.settings?.public_password) {
        setPublicPassword(data.settings.public_password);
      }
      if (data.settings?.public_base_url) {
        setPublicBaseUrl(data.settings.public_base_url);
      }
      
      const existingVote = data.votes?.find((v: any) => 
        v.user_id === user?.id || 
        v.voter_name === (user as any)?.supabase_username || 
        v.voter_name === user?.username
      );
      if (existingVote) {
        setMyVote(existingVote.answers || {});
      }
    } catch (e) {
      addToast('error', 'Failed to fetch poll');
      navigate('/polls');
    } finally {
      setLoading(false);
    }
  };

  const handleImportVotes = async () => {
    setSyncing(true);
    try {
      const teamsList = await supabaseGet<any[]>('/teams').catch(() => []);
      if (teamsList && teamsList.length > 0) {
        for (const team of teamsList) {
          await supabasePost('/shared/polls/sync-all', { team_id: team.id }).catch(() => null);
        }
        const pollData = await api.get<Poll>(`/polls/${id}`);
        setPoll(pollData);
        const existingVote = pollData.votes?.find((v: any) => 
          v.user_id === user?.id || 
          v.voter_name === (user as any)?.supabase_username || 
          v.voter_name === user?.username
        );
        if (existingVote) setMyVote(existingVote.answers || {});
        addToast('success', t('common.savedSuccessfully', '回答をインポートしました'));
      } else {
        addToast('error', t('polls.noJoinedTeams', 'チームが見つかりません'));
      }
    } catch (e) {
      addToast('error', t('common.errorOccurred', 'インポートに失敗しました'));
    } finally {
      setSyncing(false);
    }
  };

  const handlePublishPublic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poll || !publicPassword.trim()) {
      addToast('error', t('polls.publicPasswordRequired', '閲覧・回答用パスワードを設定してください'));
      return;
    }
    setPublishingPublic(true);
    try {
      const cleanUrl = publicBaseUrl.trim() || `${window.location.origin}/public-polls`;
      localStorage.setItem('labflow-public-poll-base-url', cleanUrl);
      await api.post(`/polls/${poll.id}/publish-public`, {
        password: publicPassword.trim(),
        publicBaseUrl: cleanUrl
      });
      addToast('success', t('polls.publishedPublicSuccess', '外部公開リンクを発行しました'));
      await fetchPoll();
    } catch (err: any) {
      addToast('error', err.message || t('common.errorOccurred', '公開に失敗しました'));
    } finally {
      setPublishingPublic(false);
    }
  };

  const handleSyncPublicVotes = async () => {
    if (!poll?.public_id) return;
    setSyncingPublic(true);
    try {
      const res = await api.post<{ updatedCount: number; totalVotes: number }>(`/polls/${poll.id}/sync-public`, {
        password: publicPassword || poll.settings?.public_password
      });
      await fetchPoll();
      addToast('success', t('polls.syncedPublicVotesSuccess', { count: res.totalVotes, defaultValue: `外部回答を同期しました（全${res.totalVotes}件）` }));
    } catch (err: any) {
      addToast('error', err.message || t('common.errorOccurred', '同期に失敗しました'));
    } finally {
      setSyncingPublic(false);
    }
  };

  const handleUnpublishPublic = async () => {
    if (!poll?.public_id) return;
    if (!window.confirm(t('polls.confirmUnpublishPublic', '外部公開を解除しますか？（クラウド上の公開データも削除されます）'))) return;
    try {
      await api.delete(`/polls/${poll.id}/publish-public`);
      addToast('info', t('polls.unpublishedPublicSuccess', '外部公開を解除しました'));
      setShowPublicModal(false);
      await fetchPoll();
    } catch (err: any) {
      addToast('error', err.message || '解除に失敗しました');
    }
  };

  const getShareablePublicUrl = () => {
    if (!poll?.public_id) return '';
    const base = (publicBaseUrl || `${window.location.origin}/public-polls`).trim().replace(/\?.*$/, '');
    return `${base}?id=${poll.public_id}`;
  };

  const handleCopyPublicInvite = () => {
    if (!poll?.public_id) return;
    const url = getShareablePublicUrl();
    const pass = publicPassword || poll.settings?.public_password || '';
    const text = i18n.language === 'en'
      ? `[Schedule Poll] ${poll.title}\nURL: ${url}\nPassword: ${pass}`
      : `【日程調整】${poll.title}\nURL: ${url}\nパスワード: ${pass}`;
    navigator.clipboard.writeText(text);
    setCopiedPublic(true);
    setTimeout(() => setCopiedPublic(false), 2500);
    addToast('info', t('polls.copiedPublicInvite', '共有案内文（URL＋パスワード）をコピーしました'));
  };

  useEffect(() => {
    fetchPoll();
  }, [id, user?.id]);

  const handleVoteSubmit = async () => {
    if (!poll) return;
    try {
      await api.post(`/polls/${poll.id}/vote`, {
        voter_name: (user as any)?.supabase_username || user?.username || 'Unknown',
        answers: myVote
      });
      addToast('success', t('common.savedSuccessfully', '回答を送信しました'));
      
      if (poll.shared_id) {
        try {
          const teams = await supabaseGet<any[]>('/teams').catch(() => []);
          if (teams && teams.length > 0) {
            for (const team of teams) {
              await supabasePost('/shared/polls/sync-all', { team_id: team.id }).catch(() => null);
            }
          }
        } catch(e) {}
      }

      if (poll.public_id) {
        await api.post(`/polls/${poll.id}/sync-public`, {
          password: publicPassword || poll.settings?.public_password
        }).catch(() => null);
      }
      
      fetchPoll();
    } catch (e) {
      addToast('error', 'Failed to submit vote');
    }
  };

  if (loading || !poll) return <div className="p-8 text-center" style={{ color: 'var(--text-secondary)' }}>Loading...</div>;

  const handleTeamShare = async () => {
    if (!shareTeamId || !poll) return;
    try {
      await supabasePost(`/shared/polls/${poll.id}/share`, { team_id: shareTeamId });
      addToast('success', t('common.sharedSuccessfully', 'チームに共有しました'));
      setShowShareModal(null as any);
      fetchPoll();
    } catch (error: any) {
      addToast('error', error.message || '共有に失敗しました');
    }
  };

  const isCreator = poll.user_id === user?.id && !poll.settings?.is_imported;

  return (
    <div className="poll-detail-page p-6 max-w-7xl mx-auto">
      <button 
        onClick={() => navigate('/polls')}
        className="mb-4 flex items-center gap-2 text-sm font-medium hover:text-indigo-600 transition-colors"
        style={{ color: 'var(--text-secondary)' }}
      >
        <ArrowLeft size={16} /> {t('polls.back', '戻る')}
      </button>

      <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border border-gray-200 dark:border-gray-700 mb-6 flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className={`px-2 py-1 text-xs font-medium rounded-md flex items-center gap-1 ${
              poll.type === 'schedule' 
                ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300' 
                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300'
            }`}>
              {poll.type === 'schedule' ? <CalendarDays size={12} /> : <CheckSquare size={12} />}
              {poll.type === 'schedule' ? t('polls.schedule', '日程調整') : t('polls.survey', 'アンケート')}
            </span>
            {poll.shared_id && (
              <span className="px-2 py-1 text-xs font-medium bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300 rounded-md flex items-center gap-1">
                <Users size={12} /> {t('polls.teamShared', 'チーム共有')}
              </span>
            )}
            {poll.public_id && (
              <span className="px-2 py-1 text-xs font-medium bg-teal-100 text-teal-800 dark:bg-teal-900/30 dark:text-teal-300 rounded-md flex items-center gap-1">
                <Globe size={12} /> {t('polls.publicSharedBadge', '外部公開中 (パスワード保護)')}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold">{poll.title}</h1>
            <div className="flex flex-wrap items-center gap-2 mt-2 md:mt-0">
              {poll.public_id && (
                <button
                  onClick={handleSyncPublicVotes}
                  disabled={syncingPublic}
                  className="text-sm font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 dark:text-teal-300 dark:bg-teal-900/30 dark:hover:bg-teal-900/50 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors shrink-0 disabled:opacity-50"
                >
                  {syncingPublic ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                  {syncingPublic ? t('polls.importing', '同期中...') : t('polls.syncPublicVotes', '外部回答を同期')}
                </button>
              )}
              {isCreator && (
                <button
                  onClick={() => setShowPublicModal(true)}
                  className="text-sm font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 dark:text-teal-300 dark:bg-teal-900/30 dark:hover:bg-teal-900/50 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors shrink-0"
                >
                  <Globe size={16} />
                  {poll.public_id ? t('polls.managePublicLink', '外部公開設定・URL') : t('polls.publishPublicBtn', '外部公開リンク発行')}
                </button>
              )}
              {poll.shared_id && (
                <button 
                  onClick={handleImportVotes}
                  disabled={syncing}
                  className="text-sm font-medium text-emerald-600 bg-emerald-50 hover:bg-emerald-100 dark:text-emerald-400 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors shrink-0 disabled:opacity-50"
                >
                  {syncing ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                  {syncing ? t('polls.importing', '同期中...') : t('polls.importVotes', '回答をインポート')}
                </button>
              )}
              {isCreator && (
                <button 
                  onClick={() => {
                    fetchTeams();
                    setShowShareModal(true);
                  }}
                  className="text-sm font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 dark:text-indigo-400 dark:bg-indigo-900/30 dark:hover:bg-indigo-900/50 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors shrink-0"
                >
                  <Users size={16} />
                  {t('polls.shareToTeam', 'チームに共有')}
                </button>
              )}
            </div>
          </div>
        {poll.description && (
          <p className="mt-2 text-sm whitespace-pre-wrap" style={{ color: 'var(--text-secondary)' }}>{poll.description}</p>
        )}
        </div>
        
        {poll.deadline && (
          <div className="md:text-right shrink-0">
            <div className="text-xs font-medium text-gray-500 uppercase tracking-wider mb-1">{t('polls.deadlineLabel', '回答期限')}</div>
            <div className="font-semibold text-red-500 bg-red-50 dark:bg-red-900/20 px-3 py-1.5 rounded-lg border border-red-100 dark:border-red-900/50">
              {format(new Date(poll.deadline), 'yyyy/MM/dd HH:mm')}
            </div>
          </div>
        )}
      </div>
      
      {isCreator && (
        <div className="flex border-b border-gray-200 dark:border-gray-700 mb-6">
          {poll.type === 'survey' && (
            <button 
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${viewMode === 'edit' ? 'border-indigo-500 text-indigo-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
              onClick={() => setViewMode('edit')}
            >
              {t('polls.editForm', 'フォームを編集')}
            </button>
          )}
          <button 
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${viewMode === 'vote' ? 'border-indigo-500 text-indigo-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            onClick={() => setViewMode('vote')}
          >
            {t('polls.myResponse', '自分の回答')}
          </button>
          <button 
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${viewMode === 'results' ? 'border-indigo-500 text-indigo-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            onClick={() => setViewMode('results')}
          >
            {t('polls.allResponses', 'みんなの回答 (集計結果)')}
          </button>
        </div>
      )}

      {poll.type === 'schedule' ? (
        <ScheduleMatrix poll={poll} myVote={myVote} setMyVote={setMyVote} isCreator={isCreator} onRefresh={fetchPoll} viewMode={viewMode} />
      ) : (
        <SurveyForm poll={poll} myVote={myVote} setMyVote={setMyVote} isCreator={isCreator} onRefresh={fetchPoll} viewMode={viewMode} />
      )}

      {viewMode === 'vote' && (
        <div className="mt-8 flex justify-end">
          <button 
            className="btn btn-primary"
            onClick={handleVoteSubmit}
            disabled={poll.status === 'closed'}
          >
            <Save size={18} />
            {t('polls.saveResponse', '回答を保存する')}
          </button>
        </div>
      )}

      {/* Public Link Modal (GitHub Pages / External Password-Protected Share) */}
      {showPublicModal && (
        <div className="modal-overlay" onClick={() => setShowPublicModal(false)}>
          <div className="modal-content max-w-lg" onClick={e => e.stopPropagation()}>
            <h2 className="text-xl font-semibold mb-2 flex items-center gap-2">
              <Globe size={20} className="text-teal-600" />
              {t('polls.publicModalTitle', '外部公開リンク設定 (パスワード保護)')}
            </h2>
            <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
              {t('polls.publicModalDesc', 'LabFlowアカウントを持たない外部の人にも、GitHub Pages等の公開URLとパスワードを共有して日程調整に回答してもらえます。')}
            </p>

            <form onSubmit={handlePublishPublic} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1 flex items-center gap-1">
                  <Lock size={13} />
                  {t('polls.publicPasswordLabel', '閲覧・回答用パスワード *')}
                </label>
                <input
                  type="text"
                  className="input-field w-full"
                  placeholder={t('polls.publicPasswordPlaceholder', '例: meeting2026')}
                  value={publicPassword}
                  onChange={e => setPublicPassword(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                  {t('polls.publicBaseUrlLabel', '公開ページのベースURL (GitHub Pages URLなど)')}
                </label>
                <input
                  type="text"
                  className="input-field w-full text-xs"
                  placeholder="https://<username>.github.io/<repo>/"
                  value={publicBaseUrl}
                  onChange={e => setPublicBaseUrl(e.target.value)}
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  {t('polls.publicBaseUrlHint', '※GitHub PagesにデプロイしたURL、またはローカル確認用の /public-polls を指定します')}
                </p>
              </div>

              {poll.public_id && (
                <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-900/20 border border-teal-200 dark:border-teal-800 space-y-2">
                  <div className="text-xs font-semibold text-teal-800 dark:text-teal-300">
                    {t('polls.publishedUrlLabel', '発行済み共有URL:')}
                  </div>
                  <div className="text-xs font-mono break-all bg-white dark:bg-gray-800 p-2 rounded border border-teal-100 dark:border-teal-800">
                    {getShareablePublicUrl()}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleCopyPublicInvite}
                      className="btn btn-secondary py-1.5 px-3 text-xs flex items-center gap-1.5"
                    >
                      {copiedPublic ? <Check size={14} /> : <Copy size={14} />}
                      {t('polls.copyPublicInviteBtn', '案内文(URL+パスワード)をコピー')}
                    </button>
                    <a
                      href={`/public-polls?id=${poll.public_id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-secondary py-1.5 px-3 text-xs flex items-center gap-1.5"
                    >
                      <ExternalLink size={14} />
                      {t('polls.openPublicPageBtn', '公開ページを開く')}
                    </a>
                    <button
                      type="button"
                      onClick={handleUnpublishPublic}
                      className="ml-auto text-xs text-rose-600 hover:underline"
                    >
                      {t('polls.unpublishBtn', '公開を解除')}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button type="button" className="btn btn-secondary" onClick={() => setShowPublicModal(false)}>
                  {t('common.close', '閉じる')}
                </button>
                <button type="submit" className="btn btn-primary" disabled={publishingPublic || !publicPassword.trim()}>
                  {publishingPublic
                    ? t('polls.publishing', '処理中...')
                    : poll.public_id
                    ? t('polls.updatePublicBtn', '公開設定・内容を更新')
                    : t('polls.publishPublicConfirmBtn', 'パスワード付きで公開する')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Share Modal */}
      {showShareModal && (
        <div className="modal-overlay" onClick={() => setShowShareModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <h2 className="text-xl font-semibold mb-4">{t('polls.shareModalTitle', 'チームに共有')}</h2>
            <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
              {t('polls.shareModalDesc', { title: poll.title, defaultValue: `「${poll.title}」を共有するチームを選択してください。` })}
            </p>
            <div className="space-y-2 mb-6 max-h-60 overflow-y-auto">
              {teamFetchError ? (
                <div className="p-4 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 rounded-lg text-sm text-center border border-red-100 dark:border-red-900/50">
                  <p className="font-semibold mb-2">{teamFetchError}</p>
                  <p>{t('polls.shareNeedsSupabase', 'チーム共有機能を利用するには、Supabaseアカウント連携が必要です。')}</p>
                  <button 
                    onClick={() => navigate('/settings')}
                    className="mt-3 px-4 py-2 bg-white dark:bg-gray-800 border border-red-200 dark:border-red-800 rounded-md hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                  >
                    {t('polls.goToSettings', '設定画面へ')}
                  </button>
                </div>
              ) : teams.length === 0 ? (
                <p className="text-sm text-center text-gray-500 py-4">{t('polls.noJoinedTeams', '参加しているチームがありません')}</p>
              ) : (
                teams.map(team => (
                  <button
                    key={team.id}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      shareTeamId === team.id 
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300'
                        : 'border-gray-200 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800'
                    }`}
                    onClick={() => setShareTeamId(team.id)}
                  >
                    <div className="font-medium">{team.name}</div>
                    {team.description && <div className="text-xs text-gray-500 mt-1">{team.description}</div>}
                  </button>
                ))
              )}
            </div>
            <div className="flex justify-end gap-3">
              <button className="btn btn-secondary" onClick={() => setShowShareModal(false)}>{t('common.cancel', 'キャンセル')}</button>
              <button 
                className="btn btn-primary" 
                disabled={!shareTeamId}
                onClick={handleTeamShare}
              >
                {t('polls.shareBtn', '共有する')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// --- Survey Component ---
function SurveyForm({ poll, myVote, setMyVote, isCreator, onRefresh, viewMode }: any) {
  const { t } = useTranslation();
  const { addToast } = useContext(ToastContext);
  const questions = poll.settings?.questions || [];
  
  // Edit mode state
  const [editingQuestions, setEditingQuestions] = useState<any[]>(JSON.parse(JSON.stringify(questions)));
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (viewMode === 'edit') {
      setEditingQuestions(JSON.parse(JSON.stringify(poll.settings?.questions || [])));
    }
  }, [viewMode, poll.settings?.questions]);

  const saveFormSchema = async () => {
    setIsSaving(true);
    try {
      const newSettings = { ...poll.settings, questions: editingQuestions };
      await api.put(`/polls/${poll.id}/settings`, { settings: newSettings });
      addToast('success', 'フォームを保存しました');
      onRefresh();
    } catch (err) {
      addToast('error', 'フォームの保存に失敗しました');
    } finally {
      setIsSaving(false);
    }
  };

  const addQuestion = (type: string) => {
    const newQ = {
      id: 'q_' + Math.random().toString(36).substr(2, 9),
      type,
      text: '',
      options: type === 'text' ? undefined : ['']
    };
    setEditingQuestions([...editingQuestions, newQ]);
  };

  const updateQuestion = (id: string, updates: any) => {
    setEditingQuestions(qs => qs.map(q => q.id === id ? { ...q, ...updates } : q));
  };

  const removeQuestion = (id: string) => {
    setEditingQuestions(qs => qs.filter(q => q.id !== id));
  };

  if (viewMode === 'edit') {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border border-gray-200 dark:border-gray-700">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-lg font-semibold">{t('polls.formBuilder', 'フォームビルダー')}</h2>
          <button 
            className="btn btn-primary"
            onClick={saveFormSchema}
            disabled={isSaving}
          >
            <Save size={16} /> {t('common.save', '保存')}
          </button>
        </div>

        <div className="space-y-6">
          {editingQuestions.length === 0 && (
            <div className="text-center p-8 border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-lg text-gray-500">
              {t('polls.noQuestionsYet', 'まだ設問がありません。下のボタンから追加してください。')}
            </div>
          )}
          
          {editingQuestions.map((q, qIndex) => (
            <div key={q.id} className="p-4 border border-gray-200 dark:border-gray-700 rounded-lg bg-gray-50 dark:bg-gray-900/50">
              <div className="flex gap-3 mb-4">
                <input 
                  type="text" 
                  className="input-field flex-1 font-medium" 
                  placeholder={t('polls.questionPlaceholder', '質問文を入力...')} 
                  value={q.text}
                  onChange={e => updateQuestion(q.id, { text: e.target.value })}
                />
                <select 
                  className="input-field w-40"
                  value={q.type}
                  onChange={e => updateQuestion(q.id, { type: e.target.value, options: e.target.value === 'text' ? undefined : (q.options || ['']) })}
                >
                  <option value="single_choice">{t('polls.singleChoice', '択一式 (ラジオ)')}</option>
                  <option value="multiple_choice">{t('polls.multipleChoice', '複数選択 (チェック)')}</option>
                  <option value="text">{t('polls.freeText', '自由記述')}</option>
                </select>
                <button 
                  className="p-2 text-gray-400 hover:text-red-500 hover:bg-gray-200 dark:hover:bg-gray-700 rounded transition-colors"
                  onClick={() => removeQuestion(q.id)}
                  title={t('common.delete', '削除')}
                >
                  <Trash2 size={18} />
                </button>
              </div>

              {(q.type === 'single_choice' || q.type === 'multiple_choice') && (
                <div className="space-y-2 pl-4 border-l-2 border-gray-200 dark:border-gray-700">
                  {q.options?.map((opt: string, oIndex: number) => (
                    <div key={oIndex} className="flex gap-2 items-center">
                      <div className="w-4 h-4 rounded-full border border-gray-400"></div>
                      <input 
                        type="text" 
                        className="input-field py-1 text-sm flex-1"
                        value={opt}
                        placeholder={t('polls.optionPlaceholder', { index: oIndex + 1, defaultValue: `選択肢 ${oIndex + 1}` })}
                        onChange={e => {
                          const newOpts = [...q.options];
                          newOpts[oIndex] = e.target.value;
                          updateQuestion(q.id, { options: newOpts });
                        }}
                      />
                      <button 
                        className="text-gray-400 hover:text-red-500 p-1"
                        onClick={() => {
                          const newOpts = q.options.filter((_: any, i: number) => i !== oIndex);
                          updateQuestion(q.id, { options: newOpts });
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                  <button 
                    className="text-sm text-indigo-600 hover:text-indigo-700 flex items-center gap-1 mt-2"
                    onClick={() => updateQuestion(q.id, { options: [...(q.options || []), ''] })}
                  >
                    <Plus size={14} /> {t('polls.addOption', '選択肢を追加')}
                  </button>
                </div>
              )}
            </div>
          ))}

          <div className="flex gap-3 justify-center pt-4 border-t border-gray-200 dark:border-gray-700">
            <button className="btn btn-secondary text-sm py-1.5" onClick={() => addQuestion('single_choice')}>{t('polls.btnSingleChoice', '+ 択一式')}</button>
            <button className="btn btn-secondary text-sm py-1.5" onClick={() => addQuestion('multiple_choice')}>{t('polls.btnMultipleChoice', '+ 複数選択')}</button>
            <button className="btn btn-secondary text-sm py-1.5" onClick={() => addQuestion('text')}>{t('polls.btnFreeText', '+ 自由記述')}</button>
          </div>
        </div>
      </div>
    );
  }

  // Common UI for 'vote' and 'results'
  return (
    <div className="space-y-6">
      {questions.length === 0 ? (
        <div className="bg-white dark:bg-gray-800 rounded-xl p-8 text-center border border-gray-200 dark:border-gray-700 text-gray-500">
          {t('polls.noQuestionsInSurvey', 'まだアンケートの設問が作成されていません。')}
        </div>
      ) : (
        questions.map((q: any, index: number) => {
          // Results Aggregation
          const textAnswers: { user: string, text: string }[] = [];
          const optionCounts: Record<string, { count: number, users: string[] }> = {};
          
          if (q.options) {
            q.options.forEach((opt: string) => optionCounts[opt] = { count: 0, users: [] });
          }

          if (viewMode === 'results') {
            poll.votes?.forEach((v: any) => {
              const answer = v.answers?.[q.id];
              if (answer) {
                if (q.type === 'text') {
                  textAnswers.push({ user: v.voter_name, text: answer });
                } else if (Array.isArray(answer)) {
                  answer.forEach(a => {
                    if (optionCounts[a]) {
                      optionCounts[a].count++;
                      optionCounts[a].users.push(v.voter_name);
                    }
                  });
                } else {
                  if (optionCounts[answer]) {
                    optionCounts[answer].count++;
                    optionCounts[answer].users.push(v.voter_name);
                  }
                }
              }
            });
          }

          return (
            <div key={q.id} className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border border-gray-200 dark:border-gray-700">
              <h3 className="font-semibold text-lg mb-4">
                <span className="text-gray-400 mr-2">Q{index + 1}.</span> 
                {q.text}
                {q.type === 'multiple_choice' && <span className="ml-2 text-xs font-normal text-gray-500 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded">{t('polls.multipleChoiceAllowed', '複数選択可')}</span>}
              </h3>

              {viewMode === 'vote' ? (
                <div className="space-y-3">
                  {q.type === 'text' ? (
                    <textarea 
                      className="input-field w-full" 
                      rows={3} 
                      placeholder={t('polls.textAnswerPlaceholder', '回答を入力...')}
                      value={myVote[q.id] || ''}
                      onChange={e => setMyVote({ ...myVote, [q.id]: e.target.value })}
                    />
                  ) : (
                    q.options?.map((opt: string, i: number) => (
                      <label key={i} className="flex items-center gap-3 p-3 border border-gray-200 dark:border-gray-700 rounded-lg cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                        <input 
                          type={q.type === 'single_choice' ? 'radio' : 'checkbox'}
                          name={`q_${q.id}`}
                          className={`w-5 h-5 text-indigo-600 border-gray-300 focus:ring-indigo-500 ${q.type === 'single_choice' ? 'rounded-full' : 'rounded'}`}
                          checked={q.type === 'single_choice' ? myVote[q.id] === opt : (myVote[q.id] || []).includes(opt)}
                          onChange={e => {
                            if (q.type === 'single_choice') {
                              setMyVote({ ...myVote, [q.id]: opt });
                            } else {
                              const current = myVote[q.id] || [];
                              if (e.target.checked) {
                                setMyVote({ ...myVote, [q.id]: [...current, opt] });
                              } else {
                                setMyVote({ ...myVote, [q.id]: current.filter((v: string) => v !== opt) });
                              }
                            }
                          }}
                        />
                        <span className="font-medium">{opt}</span>
                      </label>
                    ))
                  )}
                </div>
              ) : (
                // Results View
                <div className="space-y-3">
                  {q.type === 'text' ? (
                    textAnswers.length === 0 ? (
                      <p className="text-gray-500 text-sm">{t('polls.noAnswersYet', '回答はありません')}</p>
                    ) : (
                      <div className="space-y-2">
                        {textAnswers.map((ta, i) => (
                          <div key={i} className="p-3 bg-gray-50 dark:bg-gray-900/50 rounded-lg border border-gray-100 dark:border-gray-700">
                            <div className="text-xs font-medium text-gray-500 mb-1">{ta.user}</div>
                            <div className="text-sm whitespace-pre-wrap">{ta.text}</div>
                          </div>
                        ))}
                      </div>
                    )
                  ) : (
                    q.options?.map((opt: string, i: number) => {
                      const data = optionCounts[opt];
                      const totalVotes = poll.votes?.length || 0;
                      const percentage = totalVotes > 0 ? Math.round((data.count / totalVotes) * 100) : 0;
                      
                      return (
                        <div key={i} className="p-3 border border-gray-200 dark:border-gray-700 rounded-lg">
                          <div className="flex justify-between items-center mb-2">
                            <span className="font-medium">{opt}</span>
                            <span className="text-sm font-semibold">{t('polls.votesCount', { count: data.count, percentage, defaultValue: `${data.count} 票 (${percentage}%)` })}</span>
                          </div>
                          
                          <div className="w-full bg-gray-100 dark:bg-gray-700 rounded-full h-2 mb-2">
                            <div 
                              className="bg-indigo-500 h-2 rounded-full transition-all" 
                              style={{ width: `${percentage}%` }}
                            ></div>
                          </div>
                          
                          {data.users.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {data.users.map((u, ui) => (
                                <span key={ui} className="text-xs bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300 px-2 py-1 rounded">
                                  {u}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

// --- Schedule Component ---
function ScheduleMatrix({ poll, myVote, setMyVote, isCreator, onRefresh, viewMode }: any) {
  const { t, i18n } = useTranslation();
  const { addToast } = useContext(ToastContext);
  const [showAddDate, setShowAddDate] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [newDateEnd, setNewDateEnd] = useState('');
  
  const [showSettings, setShowSettings] = useState(false);
  const [tempSettings, setTempSettings] = useState({
    timeStart: poll.settings?.timeStart || '09:00',
    timeEnd: poll.settings?.timeEnd || '18:00',
    intervalMin: poll.settings?.intervalMin || 15
  });

  // Drag-to-paint states
  const [currentBrush, setCurrentBrush] = useState('◯');
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    const handleMouseUp = () => setIsDragging(false);
    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, []);

  const handleAddDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDate) return;
    
    try {
      const datesToAdd = [];
      if (newDate && newDateEnd) {
        const start = parseISO(newDate);
        const end = parseISO(newDateEnd);
        if (start > end) {
          addToast('error', t('polls.endDateAfterStartDate', '終了日は開始日以降にしてください'));
          return;
        }
        let current = start;
        while (current <= end) {
          datesToAdd.push({ text: format(current, 'yyyy-MM-dd') });
          current = addDays(current, 1);
        }
      } else {
        datesToAdd.push({ text: newDate });
      }

      // Filter out dates that already exist
      const existingDates = new Set(dateOptions.map((o: any) => o.text));
      const uniqueDatesToAdd = datesToAdd.filter(d => !existingDates.has(d.text));
      
      if (uniqueDatesToAdd.length === 0) {
        addToast('error', '選択された候補日はすでに追加されています');
        return;
      }

      await api.post(`/polls/${poll.id}/options`, { options: uniqueDatesToAdd });
      addToast('success', t('common.savedSuccessfully'));
      setNewDate('');
      setNewDateEnd('');
      setShowAddDate(false);
      onRefresh();
    } catch(err) {
      addToast('error', '追加に失敗しました');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.put(`/polls/${poll.id}/settings`, { settings: tempSettings });
      addToast('success', t('common.savedSuccessfully'));
      setShowSettings(false);
      onRefresh();
    } catch(err) {
      addToast('error', '設定の保存に失敗しました');
    }
  };
  
  const settings = poll.settings || { timeStart: '09:00', timeEnd: '18:00', intervalMin: 15 };
  
  const timeSlots = useMemo(() => {
    const slots = [];
    const start = parse(settings.timeStart || '09:00', 'HH:mm', new Date());
    const end = parse(settings.timeEnd || '18:00', 'HH:mm', new Date());
    let current = start;
    
    while (current <= end) {
      slots.push(format(current, 'HH:mm'));
      current = addMinutes(current, settings.intervalMin || 15);
    }
    return slots;
  }, [settings]);

  const dateOptions = poll.options || [];
  const dates = dateOptions.map((o: any) => o.text);
  
  const handleVoteChange = (date: string, time: string, status: string) => {
    if (myVote[`_daily_${date}`] === '✕') return; // Locked if daily status is unavailable
    const newVote = { ...myVote };
    if (!newVote[date]) newVote[date] = {};
    newVote[date][time] = status;
    setMyVote(newVote);
  };

  const handleDailyStatusChange = (date: string, status: string) => {
    const newVote = { ...myVote };
    newVote[`_daily_${date}`] = status;
    
    if (!newVote[date]) newVote[date] = {};
    if (status === '✕') {
      timeSlots.forEach(time => newVote[date][time] = '✕');
    } else if (status === '◎' || status === '◯') {
      timeSlots.forEach(time => newVote[date][time] = '◯');
    }
    setMyVote(newVote);
  };

  const handleMouseDown = (date: string, time: string) => {
    setIsDragging(true);
    handleVoteChange(date, time, currentBrush);
  };

  const handleMouseEnter = (date: string, time: string) => {
    if (isDragging) {
      handleVoteChange(date, time, currentBrush);
    }
  };

  const handleDailyMouseDown = (date: string) => {
    setIsDragging(true);
    handleDailyStatusChange(date, currentBrush);
  };

  const handleDailyMouseEnter = (date: string) => {
    if (isDragging) {
      handleDailyStatusChange(date, currentBrush);
    }
  };

  const canAttend = myVote['_attendance'] !== false; // defaults to true if undefined

  const brushOptions = [
    { v: '◎', label: t('polls.brushHighPriority', '優先度高'), c: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/40 dark:text-emerald-300 dark:border-emerald-700' },
    { v: '◯', label: t('polls.brushAvailable', '参加可能'), c: 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-700' },
    { v: '△', label: t('polls.brushTentative', '未定/条件付'), c: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-700' },
    { v: '✕', label: t('polls.brushUnavailable', '参加不可'), c: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-900/40 dark:text-rose-300 dark:border-rose-700' },
  ];

  const getCellClass = (status: string, date: string) => {
    const isLocked = myVote[`_daily_${date}`] === '✕';
    const base = "w-full h-8 flex items-center justify-center font-medium text-sm transition-colors border select-none ";
    
    if (isLocked) return base + "bg-gray-100 text-gray-400 border-gray-200 dark:bg-gray-800 dark:border-gray-700 cursor-not-allowed";
    
    const style = brushOptions.find(b => b.v === status);
    if (style) return base + style.c + " cursor-crosshair hover:opacity-80";
    
    return base + "bg-white text-gray-300 border-gray-100 dark:bg-gray-800/50 dark:border-gray-700 cursor-crosshair hover:bg-gray-50 dark:hover:bg-gray-800";
  };

  const getAggregatedCell = (date: string, time: string) => {
    const counts: Record<string, number> = { '◎': 0, '◯': 0, '△': 0, '✕': 0 };
    const votersByStatus: Record<string, string[]> = { '◎': [], '◯': [], '△': [], '✕': [] };
    
    poll.votes?.forEach((v: any) => {
      const isAttending = v.answers['_attendance'] !== false;
      let status = '';
      if (!isAttending) {
        status = '✕';
      } else {
        status = v.answers[date]?.[time] || '';
        if (!status) {
           const daily = v.answers[`_daily_${date}`];
           if (daily === '✕') status = '✕';
           else if (daily === '◎' || daily === '◯') status = '◯';
        }
      }
      if (status && counts[status] !== undefined) {
        counts[status]++;
        votersByStatus[status].push(v.voter_name);
      }
    });
    return { counts, votersByStatus };
  };

  const renderResultCell = (date: string, time: string) => {
    const { counts, votersByStatus } = getAggregatedCell(date, time);
    const total = counts['◎'] + counts['◯'] + counts['△'] + counts['✕'];
    if (total === 0) return <div className="w-full h-8 flex items-center justify-center border bg-gray-50 dark:bg-gray-800/20 text-gray-400">-</div>;

    // Simple scoring for heatmapping
    const score = (counts['◎'] * 3) + (counts['◯'] * 2) + (counts['△'] * 1);
    const maxScore = total * 3;
    const ratio = maxScore > 0 ? score / maxScore : 0;
    
    let bgClass = "bg-white dark:bg-gray-800";
    if (ratio > 0.8) bgClass = "bg-emerald-100 dark:bg-emerald-900/40";
    else if (ratio > 0.5) bgClass = "bg-emerald-50 dark:bg-emerald-900/20";
    else if (ratio > 0) bgClass = "bg-amber-50 dark:bg-amber-900/20";
    if (counts['✕'] > 0 && counts['◎'] === 0 && counts['◯'] === 0) bgClass = "bg-rose-50 dark:bg-rose-900/20";

    const tooltipText = brushOptions.map(b => {
      if (counts[b.v] > 0) return `${b.v}: ${votersByStatus[b.v].join(', ')}`;
      return '';
    }).filter(Boolean).join('\n');

    return (
      <div 
        className={`w-full h-8 flex items-center justify-center text-[10px] font-medium border ${bgClass} hover:opacity-80 transition-colors`}
        title={tooltipText || t('polls.noResponseTooltip', '回答なし')}
      >
        {counts['◎'] > 0 && <span className="text-emerald-600 dark:text-emerald-400 mx-0.5">{counts['◎']}</span>}
        {counts['◯'] > 0 && <span className="text-blue-600 dark:text-blue-400 mx-0.5">{counts['◯']}</span>}
        {counts['△'] > 0 && <span className="text-amber-600 dark:text-amber-400 mx-0.5">{counts['△']}</span>}
        {counts['✕'] > 0 && <span className="text-rose-600 dark:text-rose-400 mx-0.5">{counts['✕']}</span>}
      </div>
    );
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 flex flex-col min-w-0">
      <div className="p-4 border-b border-gray-200 dark:border-gray-700">
        <h2 className="text-lg font-semibold flex flex-wrap items-center gap-2">
          {t('polls.scheduleMatrix', '日程マトリクス')} 
          <span className="text-xs font-normal text-gray-500 bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded-md">
            {t('polls.intervalInfo', { interval: settings.intervalMin, start: settings.timeStart, end: settings.timeEnd, defaultValue: `${settings.intervalMin}分刻み (${settings.timeStart}〜${settings.timeEnd})` })}
          </span>
          {isCreator && viewMode === 'vote' && (
            <div className="flex gap-2 ml-auto">
              {!showSettings && (
                <button 
                  className="text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-300 px-2 py-1 rounded transition-colors"
                  onClick={() => setShowSettings(true)}
                >
                  {t('polls.timeRangeSettings', '時間帯設定')}
                </button>
              )}
              {!showAddDate && (
                <button 
                  className="text-xs font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:hover:bg-indigo-900/50 px-2 py-1 rounded transition-colors"
                  onClick={() => setShowAddDate(true)}
                >
                  {t('polls.addCandidateDate', '+ 候補日を追加')}
                </button>
              )}
            </div>
          )}
        </h2>

        {viewMode === 'results' && (
          <div className="mt-4 flex gap-2 items-center text-sm">
            <span className="font-medium text-gray-600 dark:text-gray-300">{t('polls.respondentsCount', { count: poll.votes?.length || 0, defaultValue: `回答者 (${poll.votes?.length || 0}人):` })}</span>
            <div className="flex flex-wrap gap-1.5">
              {poll.votes && poll.votes.length > 0 ? (
                poll.votes.map((v: any, idx: number) => (
                  <span key={idx} className="bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded-md text-gray-600 dark:text-gray-300 text-xs flex items-center gap-1">
                    {v.voter_name}
                    {v.answers['_attendance'] === false && <span className="text-rose-500 text-[10px]">{t('polls.notAttending', '(不参加)')}</span>}
                  </span>
                ))
              ) : (
                <span className="text-gray-400 text-xs">{t('polls.noAnswersYet', 'まだ回答がありません')}</span>
              )}
            </div>
          </div>
        )}

        {showSettings && viewMode === 'vote' && (
          <form onSubmit={handleSaveSettings} className="mt-4 p-3 bg-gray-50 dark:bg-gray-900/50 rounded-lg border border-gray-200 dark:border-gray-700">
            <h3 className="text-sm font-medium mb-2">{t('polls.changeTimeRange', '時間帯の変更')}</h3>
            <div className="flex items-end gap-3">
              <div>
                <label className="text-xs text-gray-500 block">{t('polls.startTime', '開始時間')}</label>
                <input type="time" className="input-field py-1 px-2 text-sm" value={tempSettings.timeStart} onChange={e => setTempSettings({...tempSettings, timeStart: e.target.value})} required />
              </div>
              <div>
                <label className="text-xs text-gray-500 block">{t('polls.endTime', '終了時間')}</label>
                <input type="time" className="input-field py-1 px-2 text-sm" value={tempSettings.timeEnd} onChange={e => setTempSettings({...tempSettings, timeEnd: e.target.value})} required />
              </div>
              <div>
                <label className="text-xs text-gray-500 block">{t('polls.interval', '間隔')}</label>
                <select className="input-field py-1 px-2 text-sm" value={tempSettings.intervalMin} onChange={e => setTempSettings({...tempSettings, intervalMin: Number(e.target.value)})}>
                  <option value={15}>{t('polls.minutes15', '15分')}</option>
                  <option value={30}>{t('polls.minutes30', '30分')}</option>
                  <option value={60}>{t('polls.minutes60', '60分')}</option>
                </select>
              </div>
              <div className="flex gap-2 ml-auto">
                <button type="submit" className="btn btn-primary py-1 px-3 text-sm">{t('common.save', '保存')}</button>
                <button type="button" className="btn btn-secondary py-1 px-3 text-sm" onClick={() => setShowSettings(false)}>{t('common.cancel', 'キャンセル')}</button>
              </div>
            </div>
          </form>
        )}

        {showAddDate && viewMode === 'vote' && (
          <form onSubmit={handleAddDate} className="mt-4 flex gap-2 p-3 bg-gray-50 dark:bg-gray-900/50 rounded-lg border border-gray-200 dark:border-gray-700">
            <div className="flex items-center gap-2 flex-1">
              <label className="text-xs text-gray-500 whitespace-nowrap">{t('polls.addCandidateDatesSingle', '候補日を一括追加:')}</label>
              <DateInput 
                className="input-field py-1.5 flex-1" 
                value={newDate}
                onChange={val => setNewDate(val)}
                required
                autoFocus
              />
              <span className="text-gray-500">〜</span>
              <DateInput 
                className="input-field py-1.5 flex-1" 
                value={newDateEnd}
                onChange={val => setNewDateEnd(val)}
              />
            </div>
            <button type="submit" className="btn btn-primary py-1.5 px-3">{t('polls.add', '追加')}</button>
            <button type="button" className="btn btn-secondary py-1.5 px-3" onClick={() => setShowAddDate(false)}>{t('common.cancel', 'キャンセル')}</button>
          </form>
        )}

        {/* Global Attendance Toggle */}
        {viewMode === 'vote' && (
          <div className="mt-6 p-4 bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/50 rounded-xl flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">{t('polls.canAttendQuestion', 'このイベントに参加可能ですか？')}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t('polls.canAttendDesc', '参加不可を選択すると入力がスキップされます')}</p>
            </div>
            <div className="flex bg-white dark:bg-gray-800 rounded-lg p-1 border border-gray-200 dark:border-gray-700">
              <button 
                className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${canAttend ? 'bg-teal-700 text-white' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400'}`}
                onClick={() => setMyVote({...myVote, _attendance: true})}
              >
                {t('polls.canAttend', '参加可能')}
              </button>
              <button 
                className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${!canAttend ? 'bg-rose-600 text-white' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400'}`}
                onClick={() => setMyVote({...myVote, _attendance: false})}
              >
                {t('polls.cannotAttend', '参加不可')}
              </button>
            </div>
          </div>
        )}
      </div>
      
      {canAttend || viewMode === 'results' ? (
        <div className="flex flex-col min-w-0">
          {/* Toolbox for Drag-to-paint */}
          {viewMode === 'vote' && (
            <div className="p-3 bg-gray-50/80 dark:bg-gray-900/50 border-b border-gray-200 dark:border-gray-700 flex items-center gap-4 sticky top-0 z-20 backdrop-blur-sm">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{t('polls.dragToPaintInstruction', 'ブラシを選択してドラッグで塗る')}</span>
              <div className="flex gap-2">
                {brushOptions.map(brush => (
                  <button
                    key={brush.v}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-all ${
                      currentBrush === brush.v 
                        ? brush.c + ' ring-2 ring-indigo-500 ring-offset-1 transform scale-105 shadow-md' 
                        : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700'
                    }`}
                    onClick={() => setCurrentBrush(brush.v)}
                  >
                    <span className="text-base">{brush.v}</span>
                    <span className="hidden sm:inline">{brush.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="p-4 pb-6 w-full">
            <div className="overflow-x-auto shadow-inner rounded-xl border border-gray-200 dark:border-gray-700 w-full relative">
            {dates.length === 0 ? (
              <div className="text-center py-12 text-gray-500 border border-dashed border-gray-300 dark:border-gray-700 rounded-lg m-4">
                {t('polls.noCandidateDatesInMatrix', '候補日がありません。')}
              </div>
            ) : (
              <table className="w-full text-sm text-left border-collapse select-none min-w-max table-fixed">
                <thead className="bg-gray-50 dark:bg-gray-900/50">
                  <tr>
                    <th className="px-4 py-3 font-semibold text-gray-500 border-b border-r dark:border-gray-700 sticky left-0 bg-gray-50 dark:bg-gray-900 z-20 w-24 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]">{t('polls.timeHeader', '時間')}</th>
                    {dateOptions.map((opt: any) => {
                      const dailyStatus = myVote[`_daily_${opt.text}`] || '';
                      
                      let displayDate = opt.text;
                      const parsedDate = parseISO(opt.text);
                      if (isValid(parsedDate)) {
                        displayDate = format(parsedDate, 'M/d (E)', { locale: i18n.language === 'en' ? enUS : ja });
                      }

                      return (
                        <th key={opt.id} className="p-2 font-normal text-center border-b border-r dark:border-gray-700 min-w-[120px] whitespace-nowrap">
                          <div className="flex items-center justify-between mb-2 px-1 gap-2">
                            <span className="font-semibold text-gray-700 dark:text-gray-200">{displayDate}</span>
                            {isCreator && (
                              <button 
                                className="text-gray-400 hover:text-red-500 transition-colors"
                                onClick={async () => {
                                  if (confirm(t('polls.confirmDeleteCandidateDate', 'この候補日を削除しますか？'))) {
                                    try {
                                      await api.delete(`/polls/${poll.id}/options/${opt.id}`);
                                      addToast('success', '削除しました');
                                      onRefresh();
                                    } catch(err) {
                                      addToast('error', '削除に失敗しました');
                                    }
                                  }
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                          
                          {viewMode === 'vote' ? (
                            /* Daily Status Selector (Paintable) */
                            <div 
                              className="mt-2 group relative"
                              onMouseDown={() => handleDailyMouseDown(opt.text)}
                              onMouseEnter={() => handleDailyMouseEnter(opt.text)}
                            >
                              <div className={`w-full h-8 flex items-center justify-center font-medium text-sm transition-colors border select-none cursor-crosshair rounded-md shadow-sm ${
                                dailyStatus === '✕' ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-900/40 dark:text-rose-300 dark:border-rose-700' :
                                dailyStatus === '◎' ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/40 dark:text-emerald-300 dark:border-emerald-700' :
                                dailyStatus === '◯' ? 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-700' :
                                dailyStatus === '△' ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-700' :
                                'bg-white text-gray-400 border-gray-200 dark:bg-gray-800 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'
                              }`}>
                                {dailyStatus || t('polls.dailyAvailabilityPlaceholder', '日ごとの可否...')}
                              </div>
                            </div>
                          ) : (
                            <div className="mt-2 text-xs text-gray-500 font-medium h-8 flex items-center justify-center bg-gray-50 dark:bg-gray-800/50 rounded-md border border-gray-200 dark:border-gray-700">
                              {t('polls.matrixResultsHeader', '集計結果')}
                            </div>
                          )}
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody onMouseLeave={() => setIsDragging(false)}>
                  {timeSlots.map(time => (
                    <tr key={time} className="border-b dark:border-gray-700 group/row">
                      <td className="px-4 py-1.5 font-medium text-gray-500 border-r dark:border-gray-700 sticky left-0 bg-white dark:bg-gray-800 z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.05)] group-hover/row:bg-gray-50 dark:group-hover/row:bg-gray-700/50">{time}</td>
                      {dates.map((date: string) => {
                        const status = myVote[date]?.[time] || '';
                        return (
                          <td 
                            key={date} 
                            className="p-0 border-r dark:border-gray-700 text-center relative group"
                            onMouseDown={() => viewMode === 'vote' && handleMouseDown(date, time)}
                            onMouseEnter={() => viewMode === 'vote' && handleMouseEnter(date, time)}
                          >
                            {viewMode === 'vote' ? (
                              <div className={getCellClass(status, date)}>
                                {status || ' '}
                              </div>
                            ) : (
                              renderResultCell(date, time)
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            </div>
          </div>

          {viewMode === 'vote' && (
            <div className="px-4 pb-5">
              <label className="block text-xs font-medium text-gray-500 mb-1">
                {t('polls.commentOptional', '一言コメント (任意)')}
              </label>
              <input
                type="text"
                className="input-field w-full text-sm"
                placeholder={t('polls.commentPlaceholder', '例: 15時以降は別会議のため△です / オンラインなら参加可能です')}
                value={myVote['_comment'] || ''}
                onChange={e => setMyVote({ ...myVote, _comment: e.target.value })}
              />
            </div>
          )}

          {viewMode === 'results' && poll.votes?.some((v: any) => v.answers?.['_comment']) && (
            <div className="px-4 pb-5">
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
                {t('polls.respondentComments', '回答者からのコメント')}
              </h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {poll.votes
                  .filter((v: any) => v.answers?.['_comment'])
                  .map((v: any, idx: number) => (
                    <div key={idx} className="p-3 rounded-lg bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 text-xs">
                      <div className="font-semibold text-indigo-600 dark:text-indigo-400 mb-0.5">{v.voter_name}</div>
                      <div className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{v.answers['_comment']}</div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="p-12 text-center text-gray-500 dark:text-gray-400 bg-gray-50/50 dark:bg-gray-900/20 rounded-b-xl">
          <CalendarDays size={48} className="mx-auto text-gray-300 dark:text-gray-600 mb-4" />
          <p className="font-medium text-lg text-gray-700 dark:text-gray-300">{t('polls.notAttendingNoticeTitle', '今回は参加不可ですね')}</p>
          <p className="text-sm mt-2">{t('polls.notAttendingNoticeDesc', '入力は不要です。「保存する」ボタンで確定してください。')}</p>
        </div>
      )}
    </div>
  );
}
