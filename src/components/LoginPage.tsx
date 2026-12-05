import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, Lock, Mail, Radio, Users, Building2, AlertCircle, ArrowRight } from 'lucide-react';
import { apiFetch, setStoredToken } from '../lib/api';
import { UserProfile } from '../types';

interface LoginPageProps {
  onLoginSuccess: (user: UserProfile) => void;
}

const QUICK_ACCOUNTS = [
  {
    label: 'Temple Control Head',
    role: 'Crowd Management Head',
    venue: 'Sri Kashi Heritage Temple Complex',
    email: 'head.temple@crowdguard.ai',
    pw: 'Head@123',
    accent: 'border-cyan-500/40 hover:border-cyan-400 bg-cyan-500/10',
    badge: 'text-cyan-300',
  },
  {
    label: 'Stadium Control Head',
    role: 'Management Head (Isolated Venue)',
    venue: 'Metro Central Arena & Stadium',
    email: 'head.stadium@crowdguard.ai',
    pw: 'Head@123',
    accent: 'border-blue-500/40 hover:border-blue-400 bg-blue-500/10',
    badge: 'text-blue-300',
  },
  {
    label: 'Volunteer (West Zone)',
    role: 'Volunteer',
    venue: 'Sri Kashi Heritage Temple Complex',
    email: 'vol.west@crowdguard.ai',
    pw: 'Vol@123',
    accent: 'border-emerald-500/40 hover:border-emerald-400 bg-emerald-500/10',
    badge: 'text-emerald-300',
  },
  {
    label: 'Super Admin',
    role: 'System Super Admin',
    venue: 'All Venues & Access Control',
    email: 'admin@crowdguard.ai',
    pw: 'Admin@123',
    accent: 'border-violet-500/40 hover:border-violet-400 bg-violet-500/10',
    badge: 'text-violet-300',
  },
];

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [email, setEmail] = useState('head.temple@crowdguard.ai');
  const [password, setPassword] = useState('Head@123');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setStoredToken(data.access_token);
      onLoginSuccess(data.user);
    } catch (err: any) {
      setError(err.message || 'Unable to sign in. Check credentials and backend status.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen control-grid-bg flex items-center justify-center p-4 md:p-8">
      <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Control-Room Hero */}
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.4 }}
          className="lg:col-span-6 glass-panel rounded-2xl p-7 md:p-9 flex flex-col justify-between relative overflow-hidden"
        >
          <div className="absolute -top-20 -right-20 w-64 h-64 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -left-20 w-64 h-64 rounded-full bg-violet-500/10 blur-3xl pointer-events-none" />

          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-xs font-medium tracking-wide uppercase mb-5">
              <Radio className="w-3.5 h-3.5 animate-pulse" />
              Security Operations & AI Crowd Control
            </div>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cyan-500 via-blue-600 to-violet-600 flex items-center justify-center shadow-glow">
                <ShieldCheck className="w-7 h-7 text-white" />
              </div>
              <div>
                <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white">
                  CrowdGuard <span className="text-cyan-400">AI</span>
                </h1>
                <p className="text-xs text-slate-400 font-mono">
                  CROWD DENSITY & VOLUNTEER COORDINATION SYSTEM
                </p>
              </div>
            </div>

            <p className="text-slate-300 text-sm leading-relaxed mb-6">
              Real-time public venue safety command center powered by YOLOv8 people detection,
              venue-isolated role access, automated threshold alerts, and safe volunteer routing.
            </p>

            <div className="space-y-3 text-xs text-slate-300">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-900/60 border border-white/5">
                <Building2 className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" />
                <div>
                  <span className="font-semibold text-white">Strict Venue Isolation:</span> Management Heads
                  only access cameras, analytics, and volunteers for their assigned venue.
                </div>
              </div>
              <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-900/60 border border-white/5">
                <Users className="w-4 h-4 text-violet-400 mt-0.5 shrink-0" />
                <div>
                  <span className="font-semibold text-white">Privacy-First Estimation:</span> Anonymous
                  approximate person counts only — no facial recognition or individual tracking.
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400 font-mono">
            <span>AI ENGINE: YOLOv8 + OpenCV</span>
            <span>RBAC + RLS READY</span>
          </div>
        </motion.div>

        {/* Right Login Form & Role Quick Switch */}
        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.4, delay: 0.05 }}
          className="lg:col-span-6 glass-panel rounded-2xl p-7 md:p-9 flex flex-col justify-between"
        >
          <div>
            <h2 className="text-xl font-semibold text-white mb-1">Operator Sign In</h2>
            <p className="text-xs text-slate-400 mb-6">
              Authenticate as Management Head, Volunteer, or Super Admin.
            </p>

            {error && (
              <div className="mb-4 p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-200 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Operator Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 transition-colors"
                    placeholder="operator@crowdguard.ai"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 transition-colors"
                    placeholder="••••••••"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-500 via-blue-600 to-violet-600 hover:brightness-110 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-glow transition-all disabled:opacity-60"
              >
                {loading ? 'Authenticating...' : 'Access Control Room'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          <div className="mt-7 pt-5 border-t border-white/10">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-3">
              Demo Credentials (Click to Fill)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {QUICK_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.pw);
                    setError(null);
                  }}
                  className={`text-left p-2.5 rounded-xl border transition-all ${acc.accent}`}
                >
                  <div className={`text-xs font-semibold ${acc.badge}`}>{acc.label}</div>
                  <div className="text-[11px] text-slate-300 truncate">{acc.venue}</div>
                  <div className="text-[10px] text-slate-400 font-mono mt-0.5 truncate">{acc.email}</div>
                </button>
              ))}
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
