import React, { useState } from 'react';
import { Lock, Loader2, ArrowLeft } from 'lucide-react';
import type { AppRoute } from '../types/index.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { AdminDashboard } from './AdminDashboard.tsx';
import type { ToastMessage } from '../components/ToastBanner.tsx';

interface AdminPortalPageProps {
  onNavigate: (route: AppRoute) => void;
  onToast: (toast: ToastMessage) => void;
}

/**
 * Dedicated Admin Portal gate:
 * - Only users authenticated with role === 'admin' can access the console.
 * - Unauthenticated visitors and logged-in students see a dedicated Admin Sign-In form
 *   backed by POST /api/admin/login (which rejects non-admin accounts with 403).
 */
export function AdminPortalPage({ onNavigate, onToast }: AdminPortalPageProps) {
  const { user, loginAsAdmin } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (user && user.role === 'admin') {
    return <AdminDashboard onNavigate={onNavigate} onToast={onToast} />;
  }

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const adminUser = await loginAsAdmin(email.trim(), password);
      onToast({
        type: 'success',
        text: `Signed in to Admin Portal as ${adminUser.name}.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in to Admin Portal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-6 py-12 lg:py-16">
      <button
        type="button"
        onClick={() => onNavigate({ name: 'home' })}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to CampusPulse
      </button>

      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 mb-5">
          <Lock className="w-5 h-5" />
        </div>

        <p className="text-xs font-semibold text-blue-700">Restricted Access</p>
        <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
          Admin Portal Login
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
          Sign in with your authorized administrator credentials to inspect all student
          registrations, new sign-ups, and manage campus events.
        </p>

        {user && user.role !== 'admin' && (
          <div className="mt-5 px-4 py-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900 leading-relaxed">
            You are currently signed in as a student (<span className="font-semibold">{user.email}</span>).
            Student accounts cannot view the Admin Portal. Sign in with an authorized admin account below.
          </div>
        )}

        {error && (
          <div className="mt-5 px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800 leading-relaxed">
            {error}
          </div>
        )}

        <form onSubmit={handleAdminSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="admin-email" className="block text-sm font-medium text-slate-700 mb-1.5">
              Admin Email
            </label>
            <input
              id="admin-email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter administrator email"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-sm font-medium text-slate-700 mb-1.5">
              Password
            </label>
            <input
              id="admin-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter administrator password"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors mt-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Sign In to Admin Portal
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span>Looking for the student portal?</span>
          <button
            type="button"
            onClick={() => onNavigate({ name: 'auth', mode: 'login' })}
            className="font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap"
          >
            Student Sign In
          </button>
        </div>
      </div>
    </div>
  );
}
