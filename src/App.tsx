import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, BellRing, RefreshCw, ShieldCheck, Volume2 } from 'lucide-react';
import { apiFetch, getStoredToken, setStoredToken, speakInstruction } from './lib/api';
import { NavPage, UserProfile, VenueOverview } from './types';
import { LoginPage } from './components/LoginPage';
import { Sidebar } from './components/Sidebar';
import { DashboardPage } from './pages/DashboardPage';
import { LiveMonitoringPage } from './pages/LiveMonitoringPage';
import { UploadVideoPage } from './pages/UploadVideoPage';
import { CrowdAnalyticsPage } from './pages/CrowdAnalyticsPage';
import { VenueMapPage } from './pages/VenueMapPage';
import { VolunteerManagementPage } from './pages/VolunteerManagementPage';
import { AlertsPage } from './pages/AlertsPage';
import { VoiceCommsPage } from './pages/VoiceCommsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SuperAdminPage } from './pages/SuperAdminPage';

export function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [overview, setOverview] = useState<VenueOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [activePage, setActivePage] = useState<NavPage>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const [toastAlert, setToastAlert] = useState<{ title: string; body: string; ttsText: string } | null>(null);

  const loadOverview = useCallback(async (u: UserProfile) => {
    if (!u.venue_id || u.role === 'super_admin') return;
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const data = await apiFetch<VenueOverview>(`/api/venues/${u.venue_id}/overview`);
      setOverview(data);

      // Check for newly arrived unacknowledged alerts to display in-app toast & optional TTS
      const latestUnread = data.alerts.find((a) => !a.acknowledged);
      if (latestUnread && !seenAlertIdsRef.current.has(latestUnread.id)) {
        const isFirstLoad = seenAlertIdsRef.current.size === 0;
        data.alerts.forEach((a) => seenAlertIdsRef.current.add(a.id));
        if (!isFirstLoad) {
          const ttsText = `${latestUnread.title}. ${latestUnread.zone_name}. ${latestUnread.approved_instruction}`;
          setToastAlert({
            title: `${latestUnread.title} — ${latestUnread.zone_name}`,
            body: latestUnread.message,
            ttsText,
          });
          if (
            u.role === 'volunteer' &&
            u.volunteer_profile?.notification_pref &&
            u.volunteer_profile.notification_pref !== 'text' &&
            data.settings?.tts_enabled
          ) {
            speakInstruction(ttsText);
          }
        }
      } else {
        data.alerts.forEach((a) => seenAlertIdsRef.current.add(a.id));
      }
    } catch (err: any) {
      setOverviewError(err.message);
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    apiFetch<UserProfile>('/api/auth/me')
      .then((u) => {
        setUser(u);
        setActivePage(u.role === 'super_admin' ? 'admin' : 'dashboard');
        loadOverview(u);
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => setAuthChecking(false));
  }, [loadOverview]);

  useEffect(() => {
    if (!user || user.role === 'super_admin' || !user.venue_id) return;
    const id = window.setInterval(() => loadOverview(user), 5000);
    return () => window.clearInterval(id);
  }, [user, loadOverview]);

  const handleLoginSuccess = (u: UserProfile) => {
    seenAlertIdsRef.current.clear();
    setUser(u);
    setActivePage(u.role === 'super_admin' ? 'admin' : 'dashboard');
    loadOverview(u);
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setOverview(null);
    seenAlertIdsRef.current.clear();
  };

  if (authChecking) {
    return (
      <div className="min-h-screen control-grid-bg flex items-center justify-center text-xs font-mono text-cyan-300">
        INITIALIZING CROWDGUARD CONTROL ROOM...
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  const unreadAlertsCount = overview ? overview.alerts.filter((a) => !a.acknowledged).length : 0;

  return (
    <div className="min-h-screen control-grid-bg flex text-slate-100">
      <Sidebar
        user={user}
        activePage={activePage}
        onSelectPage={setActivePage}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onLogout={handleLogout}
        unreadAlertsCount={unreadAlertsCount}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Status Header */}
        <header className="sticky top-0 z-20 glass-panel border-b border-white/10 px-4 md:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-xs font-mono uppercase tracking-wider text-cyan-300 truncate">
                  {user.venue?.name || 'CrowdGuard Super Admin'}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                Signed in as <strong className="text-slate-200">{user.full_name}</strong> ({user.role.replace('_', ' ')})
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user.role !== 'super_admin' && (
              <>
                <button
                  onClick={() => setActivePage('alerts')}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-all ${
                    unreadAlertsCount > 0
                      ? 'bg-red-500/20 border-red-500/50 text-red-200 shadow-glow-red'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>{unreadAlertsCount} Alerts</span>
                </button>
                <button
                  onClick={() => loadOverview(user)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300"
                  title="Sync Control Room Data"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingOverview ? 'animate-spin text-cyan-400' : ''}`} />
                </button>
              </>
            )}
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900/80 border border-white/10 text-[11px] font-mono text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5" />
              RBAC ISOLATED
            </div>
          </div>
        </header>

        {/* Live In-App Alert Toast */}
        {toastAlert && (
          <div className="mx-4 md:mx-6 mt-4 p-3.5 rounded-2xl bg-red-950/90 border border-red-500/60 shadow-glow-red flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-red-100">
              <BellRing className="w-5 h-5 text-red-400 shrink-0 animate-bounce" />
              <div>
                <div className="font-bold">{toastAlert.title}</div>
                <div className="text-red-200">{toastAlert.body}</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => speakInstruction(toastAlert.ttsText)}
                className="px-2.5 py-1 rounded-lg bg-white/10 text-xs text-white flex items-center gap-1"
              >
                <Volume2 className="w-3.5 h-3.5" /> Speak
              </button>
              <button
                onClick={() => setToastAlert(null)}
                className="px-2.5 py-1 rounded-lg bg-red-500 text-white text-xs font-semibold"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Main Content Viewport */}
        <main className="flex-1 p-4 md:p-6 max-w-[1600px] w-full mx-auto">
          {overviewError && (
            <div className="mb-4 p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200">
              {overviewError}
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={activePage}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
            >
              {user.role === 'super_admin' || activePage === 'admin' ? (
                <SuperAdminPage />
              ) : !overview ? (
                <div className="glass-panel rounded-2xl p-12 text-center text-xs text-slate-400">
                  Loading venue control room telemetry...
                </div>
              ) : activePage === 'dashboard' ? (
                <DashboardPage
                  user={user}
                  overview={overview}
                  onRefresh={() => loadOverview(user)}
                  onNavigate={setActivePage}
                />
              ) : activePage === 'monitoring' ? (
                <LiveMonitoringPage overview={overview} onRefresh={() => loadOverview(user)} />
              ) : activePage === 'upload' ? (
                <UploadVideoPage overview={overview} onAnalysisComplete={() => loadOverview(user)} />
              ) : activePage === 'analytics' ? (
                <CrowdAnalyticsPage overview={overview} />
              ) : activePage === 'map' ? (
                <VenueMapPage user={user} overview={overview} onRefresh={() => loadOverview(user)} />
              ) : activePage === 'volunteers' ? (
                <VolunteerManagementPage user={user} overview={overview} onRefresh={() => loadOverview(user)} />
              ) : activePage === 'alerts' ? (
                <AlertsPage user={user} overview={overview} onRefresh={() => loadOverview(user)} />
              ) : activePage === 'voice' ? (
                <VoiceCommsPage user={user} overview={overview} />
              ) : activePage === 'settings' ? (
                <SettingsPage user={user} overview={overview} onRefresh={() => loadOverview(user)} />
              ) : null}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}

export default App;
