import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../contexts/AuthContext';
import {
  LayoutDashboard,
  CalendarDays,
  FlaskConical,
  Target,
  Package,
  RotateCcw,
  Settings,
  ChevronLeft,
  ChevronRight,
  LogOut,
  User,
  Users,
  Book,
  BarChart2,
  Library,
  FileText,
  CheckSquare,
  Search,
} from 'lucide-react';
import SidebarAlerts from './SidebarAlerts';
import { LabFlowLogoBadge, useSeasonalEvent } from '../shared/LabFlowLogo';
import { prefetchRoute } from '../../utils/routePrefetch';

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

const navItems = [
  { path: '/', icon: LayoutDashboard, labelKey: 'nav.dashboard' },
  { path: '/calendar', icon: CalendarDays, labelKey: 'nav.calendar' },
  { path: '/experiments', icon: FlaskConical, labelKey: 'nav.experiments' },
  { path: '/notebook', icon: Book, labelKey: 'nav.notebook' },
  { path: '/analysis', icon: BarChart2, labelKey: 'nav.analysis', fallbackLabelJa: '分析', fallbackLabelEn: 'Analysis' },
  { path: '/literature', icon: Library, labelKey: 'nav.literature', fallbackLabelJa: '文献管理', fallbackLabelEn: 'Literature' },
  { path: '/milestones', icon: Target, labelKey: 'nav.milestones' },
  { path: '/inventory', icon: Package, labelKey: 'nav.inventory' },
  { path: '/routines', icon: RotateCcw, labelKey: 'nav.routines' },
  { path: '/teams', icon: Users, labelKey: 'nav.teams' },
  { path: '/polls', icon: CheckSquare, labelKey: 'nav.polls', fallbackLabelJa: '投票', fallbackLabelEn: 'Polls' },
  { path: '/settings', icon: Settings, labelKey: 'nav.settings' },
];

export default function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout, isSingleUserMode } = useAuth();
  const { event: seasonalEvent } = useSeasonalEvent();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const handleOpenCommandPalette = () => {
    window.dispatchEvent(new CustomEvent('labflow-open-command-palette'));
  };

  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/i.test(navigator.platform);
  const shortcutBadge = isMac ? '⌘K' : 'Ctrl K';
  const searchTooltip = isEn
    ? `Search (${isMac ? 'Cmd+K' : 'Ctrl+K'})`
    : `検索 (${isMac ? 'Cmd+K' : 'Ctrl+K'})`;

  const appVersion = import.meta.env.VITE_APP_VERSION || '3.1.0';

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <LabFlowLogoBadge size="sm" />
        <span className="sidebar-title">
          <span>{t('app.name', 'LabFlow')}</span>
          <span
            className="sidebar-version-pill"
            title={
              seasonalEvent.id !== 'default'
                ? `${isEn ? seasonalEvent.greetingEn : seasonalEvent.greetingJa} (v${appVersion})`
                : `LabFlow v${appVersion}`
            }
          >
            {seasonalEvent.id !== 'default' ? (isEn ? seasonalEvent.labelEn : seasonalEvent.labelJa) : `v${appVersion}`}
          </span>
        </span>
      </div>

      <div style={{ padding: '10px 10px 2px' }}>
        {collapsed ? (
          <button
            type="button"
            className="sidebar-nav-item"
            onClick={handleOpenCommandPalette}
            title={searchTooltip}
            aria-label={searchTooltip}
            style={{
              justifyContent: 'center',
              padding: '8px 0',
              border: '1px solid rgba(128, 128, 128, 0.26)',
              background: 'rgba(128, 128, 128, 0.08)',
            }}
          >
            <Search size={17} style={{ width: 17, height: 17 }} />
          </button>
        ) : (
          <button
            type="button"
            className="sidebar-nav-item"
            onClick={handleOpenCommandPalette}
            title={searchTooltip}
            aria-label={searchTooltip}
            style={{
              justifyContent: 'space-between',
              gap: '8px',
              padding: '7px 10px',
              border: '1px solid rgba(128, 128, 128, 0.26)',
              background: 'rgba(128, 128, 128, 0.08)',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                minWidth: 0,
                overflow: 'hidden',
              }}
            >
              <Search size={15} style={{ width: 15, height: 15, flexShrink: 0, opacity: 0.85 }} />
              <span
                style={{
                  fontSize: '0.78rem',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  opacity: 0.9,
                }}
              >
                {isEn ? 'Search anything...' : '検索・配列検索...'}
              </span>
            </span>
            <kbd
              style={{
                fontSize: '0.68rem',
                fontFamily: 'var(--font-mono)',
                fontWeight: 600,
                padding: '1px 5px',
                borderRadius: '4px',
                border: '1px solid rgba(128, 128, 128, 0.28)',
                background: 'rgba(128, 128, 128, 0.12)',
                color: 'inherit',
                opacity: 0.85,
                flexShrink: 0,
                lineHeight: 1.35,
              }}
            >
              {shortcutBadge}
            </kbd>
          </button>
        )}
      </div>

      <nav className="sidebar-nav">
        {navItems.map(item => {
          const Icon = item.icon;
          const isActive = item.path === '/'
            ? location.pathname === '/'
            : location.pathname.startsWith(item.path);

          return (
            <NavLink
              key={item.path}
              to={item.path}
              onMouseEnter={() => prefetchRoute(item.path)}
              onFocus={() => prefetchRoute(item.path)}
              className={`sidebar-nav-item ${isActive ? 'active' : ''}`}
            >
              <Icon size={20} />
              <span className="sidebar-nav-label">{t(item.labelKey, { defaultValue: (isEn ? (item as any).fallbackLabelEn : (item as any).fallbackLabelJa) || '' })}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        {!collapsed && user && !isSingleUserMode && (
          <div
            className="mb-3 flex items-center justify-between p-2 rounded-lg border"
            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
          >
            <div className="flex items-center gap-2 overflow-hidden">
              <div
                className="rounded-md p-1.5 flex-shrink-0 flex items-center justify-center"
                style={{ background: 'var(--color-primary-dim)', color: 'var(--color-primary)' }}
              >
                <User size={14} />
              </div>
              <span className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                {user.username}
              </span>
            </div>
            <button onClick={handleLogout} className="p-1 hover:text-red-500 transition-colors" title={isEn ? 'Log out' : 'ログアウト'} style={{ color: 'var(--text-tertiary)' }}>
              <LogOut size={15} />
            </button>
          </div>
        )}
        <div className="lang-switcher" style={{ marginBottom: 'var(--space-sm)' }}>
          <button
            className={i18n.language === 'ja' ? 'active' : ''}
            onClick={() => i18n.changeLanguage('ja')}
          >
            JA
          </button>
          <button
            className={i18n.language === 'en' ? 'active' : ''}
            onClick={() => i18n.changeLanguage('en')}
          >
            EN
          </button>
        </div>
        <button className="sidebar-toggle" onClick={onToggle}>
          {collapsed ? <ChevronRight size={20} /> : <ChevronLeft size={20} />}
        </button>
      </div>

      {/* in advance メッセージ通知（赤色強調表示・サイドバー最下部） */}
      <SidebarAlerts collapsed={collapsed} />
    </aside>
  );
}
