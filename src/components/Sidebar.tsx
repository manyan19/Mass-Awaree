import React from 'react';
import {
  LayoutDashboard,
  Video,
  UploadCloud,
  BarChart3,
  MapPin,
  Users,
  BellRing,
  Mic,
  Settings,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  LogOut,
  ShieldCheck,
  X,
} from 'lucide-react';
import { NavPage, UserProfile } from '../types';

interface SidebarProps {
  user: UserProfile;
  activePage: NavPage;
  onSelectPage: (page: NavPage) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout: () => void;
  unreadAlertsCount: number;
}

const NAV_ITEMS: { id: NavPage; label: string; icon: React.ComponentType<any>; roles: string[] }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['management_head', 'volunteer'] },
  { id: 'monitoring', label: 'Live Monitoring', icon: Video, roles: ['management_head'] },
  { id: 'upload', label: 'Upload CCTV Video', icon: UploadCloud, roles: ['management_head'] },
  { id: 'analytics', label: 'Crowd Analytics', icon: BarChart3, roles: ['management_head'] },
  { id: 'map', label: 'Venue Navigation Map', icon: MapPin, roles: ['management_head', 'volunteer'] },
  { id: 'volunteers', label: 'Volunteer Management', icon: Users, roles: ['management_head', 'volunteer'] },
  { id: 'alerts', label: 'Alerts & Notifications', icon: BellRing, roles: ['management_head', 'volunteer'] },
  { id: 'voice', label: 'Voice Communication', icon: Mic, roles: ['management_head', 'volunteer'] },
  { id: 'settings', label: 'Settings', icon: Settings, roles: ['management_head', 'volunteer'] },
  { id: 'admin', label: 'Super Admin Console', icon: ShieldAlert, roles: ['super_admin'] },
];

export const Sidebar: React.FC<SidebarProps> = ({
  user,
  activePage,
  onSelectPage,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  onLogout,
  unreadAlertsCount,
}) => {
  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  const content = (
    <div className="h-full flex flex-col glass-panel border-r border-white/10">
      {/* Header */}
      <div className="p-4 flex items-center justify-between border-b border-white/10">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 via-blue-600 to-violet-600 flex items-center justify-center shrink-0 shadow-glow">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="font-bold text-sm text-white tracking-tight truncate">
                CrowdGuard <span className="text-cyan-400">AI</span>
              </div>
              <div className="text-[10px] font-mono text-slate-400 truncate">CONTROL ROOM v1.0</div>
            </div>
          )}
        </div>

        <button
          onClick={onToggleCollapse}
          className="hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>

        <button
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Role & Venue Pill */}
      {!collapsed && (
        <div className="px-4 py-3 border-b border-white/10 bg-slate-950/40">
          <div className="text-[10px] uppercase tracking-wider font-mono text-cyan-400">
            {user.role.replace('_', ' ')}
          </div>
          <div className="text-xs font-semibold text-white truncate mt-0.5">{user.full_name}</div>
          <div className="text-[11px] text-slate-400 truncate">
            {user.venue?.name || 'Global Administration'}
          </div>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto p-2.5 space-y-1">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                onSelectPage(item.id);
                onCloseMobile();
              }}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-all relative ${
                active
                  ? 'bg-gradient-to-r from-cyan-500/20 via-blue-600/20 to-violet-500/15 text-white border border-cyan-400/35 shadow-glow'
                  : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-cyan-300' : 'text-slate-400'}`} />
              {!collapsed && <span className="truncate flex-1 text-left">{item.label}</span>}
              {item.id === 'alerts' && unreadAlertsCount > 0 && (
                <span
                  className={`${
                    collapsed ? 'absolute top-1.5 right-1.5 w-2 h-2 p-0' : 'px-1.5 py-0.5 text-[10px]'
                  } rounded-full bg-red-500 text-white font-mono font-bold`}
                >
                  {collapsed ? '' : unreadAlertsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Logout */}
      <div className="p-3 border-t border-white/10">
        <button
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-300 hover:text-red-200 hover:bg-red-500/15 border border-white/10 hover:border-red-500/30 transition-all"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-300 h-screen sticky top-0 z-30 ${
          collapsed ? 'w-[74px]' : 'w-64'
        }`}
      >
        {content}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onCloseMobile} />
          <div className="relative w-72 max-w-[85vw] h-full z-10">{content}</div>
        </div>
      )}
    </>
  );
};
