import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Suspense, lazy, createContext, useState, useCallback, useEffect } from 'react';
import Layout from './components/layout/Layout';
import { AuthProvider } from './contexts/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import type { Toast, ToastType } from './types';
import { api } from './api/client';
import { applyTheme, getStoredTheme } from './utils/theme';

// Lazy load pages
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Calendar = lazy(() => import('./pages/Calendar'));
const ExperimentTypes = lazy(() => import('./pages/ExperimentTypes'));
const ExperimentDetail = lazy(() => import('./pages/ExperimentDetail'));
const SubProtocols = lazy(() => import('./pages/SubProtocols'));
const Notebook = lazy(() => import('./pages/Notebook'));
const Analysis = lazy(() => import('./pages/Analysis'));
const Literature = lazy(() => import('./pages/Literature'));
const Milestones = lazy(() => import('./pages/Milestones'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Routines = lazy(() => import('./pages/Routines'));
const Teams = lazy(() => import('./pages/Teams'));
const Polls = lazy(() => import('./pages/Polls'));
const PollDetail = lazy(() => import('./pages/PollDetail'));
const Settings = lazy(() => import('./pages/Settings'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const PublicScheduleApp = lazy(() => import('./public-polls/PublicScheduleApp'));

// Toast Context
export const ToastContext = createContext<{
  addToast: (type: ToastType, message: string) => void;
}>({ addToast: () => {} });

function LoadingFallback() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '50vh' }}>
      <div className="animate-pulse" style={{ color: 'var(--text-secondary)' }}>Loading...</div>
    </div>
  );
}

function NotebookIndexRedirect() {
  const location = useLocation();
  return <Navigate to={`/notebook/documents${location.search}`} replace />;
}

// Theme provider logic is integrated here for simplicity
function ThemeManager({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const current = getStoredTheme();
    applyTheme(current, false);

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleOsChange = () => {
      if (getStoredTheme() === 'system') {
        applyTheme('system', false);
      }
    };
    media.addEventListener?.('change', handleOsChange);
    return () => media.removeEventListener?.('change', handleOsChange);
  }, []);
  
  return <>{children}</>;
}

export default function App() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((type: ToastType, message: string) => {
    const id = Date.now().toString() + Math.random().toString(36).slice(2);
    setToasts(prev => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  return (
    <ThemeManager>
      <BrowserRouter>
        <AuthProvider>
          <ToastContext.Provider value={{ addToast }}>
            <Suspense fallback={<LoadingFallback />}>
              <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route path="/public-polls" element={<PublicScheduleApp />} />
                
                <Route element={<ProtectedRoute />}>
                  <Route element={<Layout />}>
                    <Route path="/" element={<Dashboard />} />
                    <Route path="/calendar" element={<Calendar />} />
                    <Route path="/experiments" element={<ExperimentTypes />} />
                    <Route path="/experiments/:id" element={<ExperimentDetail />} />
                    <Route path="/notebook" element={<NotebookIndexRedirect />} />
                    <Route path="/notebook/documents" element={<Notebook />} />
                    <Route path="/notebook/papereditor" element={<Notebook />} />
                    <Route path="/notebook/:tab" element={<Notebook />} />
                    <Route path="/analysis" element={<Navigate to="/analysis/experiment_time" replace />} />
                    <Route path="/analysis/experiment_time" element={<Analysis />} />
                    <Route path="/analysis/image_analysis" element={<Analysis />} />
                    <Route path="/analysis/slides" element={<Analysis />} />
                    <Route path="/analysis/sequence" element={<Analysis />} />
                    <Route path="/analysis/genome" element={<Analysis />} />
                    <Route path="/analysis/:tab" element={<Analysis />} />
                    <Route path="/literature" element={<Literature />} />
                    <Route path="/milestones" element={<Milestones />} />
                    <Route path="/inventory" element={<Inventory />} />
                    <Route path="/routines" element={<Routines />} />
                    <Route path="/teams" element={<Teams />} />
                    <Route path="/polls" element={<Polls />} />
                    <Route path="/polls/:id" element={<PollDetail />} />
                    <Route path="/settings" element={<Settings />} />
                  </Route>
                </Route>
              </Routes>
            </Suspense>

            {/* Toast Container */}
            {toasts.length > 0 && (
              <div className="toast-container">
                {toasts.map(toast => (
                  <div key={toast.id} className={`toast toast-${toast.type}`}>
                    <span className="toast-message">{toast.message}</span>
                    <button className="toast-close" onClick={() => removeToast(toast.id)}>×</button>
                  </div>
                ))}
              </div>
            )}
          </ToastContext.Provider>
        </AuthProvider>
      </BrowserRouter>
    </ThemeManager>
  );
}
