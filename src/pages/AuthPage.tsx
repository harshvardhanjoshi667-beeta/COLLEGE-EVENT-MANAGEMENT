import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Copy, Check } from 'lucide-react';
import type { AppRoute } from '../types/index.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { ToastMessage } from '../components/ToastBanner.tsx';
import { EmailVerificationScreen } from '../components/EmailVerificationScreen.tsx';

interface AuthPageProps {
  initialMode?: 'login' | 'signup';
  redirectEventId?: number;
  onNavigate: (route: AppRoute) => void;
  onToast: (toast: ToastMessage) => void;
}

export function AuthPage({
  initialMode = 'login',
  redirectEventId,
  onNavigate,
  onToast,
}: AuthPageProps) {
  const { login, loginWithGoogle, loginWithLocalDemo, signup, resendVerificationEmail } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);
  const pendingResendPasswordRef = useRef<string>('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [department, setDepartment] = useState('');
  const [year, setYear] = useState('2nd Year');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [demoSubmitting, setDemoSubmitting] = useState<'student' | 'admin' | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const isUnauthorizedDomainError = error.includes('Authorized Domains');

  const handleCopyHostname = async () => {
    try {
      await navigator.clipboard.writeText(window.location.hostname);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2500);
    } catch {
      onToast({
        type: 'error',
        text: 'Could not copy automatically. Please copy the domain text manually.',
      });
    }
  };

  const finishAuthNavigation = (message: string) => {
    onToast({ type: 'success', text: message });
    if (redirectEventId) {
      onNavigate({ name: 'event-detail', eventId: redirectEventId });
    } else {
      onNavigate({ name: 'dashboard' });
    }
  };

  useEffect(() => {
    return () => {
      pendingResendPasswordRef.current = '';
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      if (mode === 'signup') {
        const result = await signup({
          name: name.trim(),
          email: email.trim(),
          password,
          role: 'student',
          department: department.trim(),
          year,
        });
        pendingResendPasswordRef.current = password;
        setPassword('');
        setVerificationEmail(result.email);
        return;
      }

      const result = await login(email.trim(), password);
      if (result.status === 'unverified') {
        pendingResendPasswordRef.current = password;
        setPassword('');
        setVerificationEmail(result.email);
        return;
      }

      pendingResendPasswordRef.current = '';
      finishAuthNavigation(`Welcome back, ${result.user.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleSubmitting(true);
    try {
      const result = await loginWithGoogle('student');
      if (result.status === 'unverified') {
        setVerificationEmail(result.email);
        return;
      }
      finishAuthNavigation(`Signed in with Google as ${result.user.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleLocalDemoSignIn = async () => {
    setError('');
    setDemoSubmitting('student');
    try {
      const authenticatedUser = await loginWithLocalDemo('student@college.edu', 'student123');
      finishAuthNavigation(`Signed in to local demo student account (${authenticatedUser.name}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed.');
    } finally {
      setDemoSubmitting(null);
    }
  };

  if (verificationEmail) {
    return (
      <EmailVerificationScreen
        email={verificationEmail}
        onResendVerification={async () => {
          await resendVerificationEmail(
            pendingResendPasswordRef.current
              ? { email: verificationEmail, password: pendingResendPasswordRef.current }
              : undefined
          );
          onToast({
            type: 'success',
            text: `Verification email resent to ${verificationEmail}.`,
          });
        }}
        onGoToLogin={() => {
          pendingResendPasswordRef.current = '';
          setEmail(verificationEmail);
          setPassword('');
          setError('');
          setVerificationEmail(null);
          setMode('login');
        }}
      />
    );
  }

  const busy = submitting || googleSubmitting || demoSubmitting !== null;

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-6 py-12 lg:py-16">
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        {/* Segmented Mode Switch */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-6">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`py-2 text-sm font-semibold rounded-md transition-colors ${
              mode === 'login'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Log In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError('');
            }}
            className={`py-2 text-sm font-semibold rounded-md transition-colors ${
              mode === 'signup'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sign Up
          </button>
        </div>

        <h1 className="font-display text-2xl font-bold text-slate-900">
          {mode === 'login' ? 'Sign in to CampusPulse' : 'Create your campus account'}
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          {mode === 'login'
            ? 'Authenticate with Firebase to access your profile, registrations, and dashboard.'
            : 'Sign up with Firebase Authentication and verify your email address before logging in.'}
        </p>

        {error && (
          <div className="mt-5 px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800 leading-relaxed space-y-2.5">
            <p>{error}</p>
            {isUnauthorizedDomainError && (
              <div className="pt-2 border-t border-red-200/80 flex flex-wrap items-center justify-between gap-2">
                <code className="text-xs font-mono bg-white/80 px-2 py-1 rounded border border-red-200 text-red-900 break-all">
                  {window.location.hostname}
                </code>
                <button
                  type="button"
                  onClick={handleCopyHostname}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-900 bg-white border border-red-300 rounded-md hover:bg-red-100 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedDomain ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy domain
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Continue with Google (Firebase Auth Popup) */}
        <button
          type="button"
          disabled={busy}
          onClick={handleGoogleSignIn}
          className="mt-6 w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors"
        >
          {googleSubmitting ? (
            <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
          ) : (
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.09A12 12 0 0 0 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.28a12 12 0 0 0 0 10.76l4-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0A12 12 0 0 0 1.28 6.62l4 3.09c.95-2.84 3.6-4.95 6.72-4.95z"
              />
            </svg>
          )}
          Continue with Google
        </button>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-slate-200" />
          <span className="text-xs font-medium text-slate-400">or use email &amp; password</span>
          <div className="h-px flex-1 bg-slate-200" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Rohan Sharma"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-sm font-medium text-slate-700 mb-1.5">
              College Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@college.edu"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700 mb-1.5">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

          {mode === 'signup' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="auth-dept" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Department / Club
                </label>
                <input
                  id="auth-dept"
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="e.g., Computer Science"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              </div>

              <div>
                <label htmlFor="auth-year" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Academic Year
                </label>
                <select
                  id="auth-year"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                >
                  <option value="1st Year">1st Year</option>
                  <option value="2nd Year">2nd Year</option>
                  <option value="3rd Year">3rd Year</option>
                  <option value="4th Year">4th Year</option>
                  <option value="Postgraduate">Postgraduate</option>
                </select>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors mt-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === 'login' ? 'Log In' : 'Create Student Account'}
          </button>
        </form>

        {/* Demo Student & Admin Portal Link */}
        <div className="mt-8 pt-6 border-t border-slate-200 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-700">Try a demo student account</p>
              <p className="text-xs font-mono text-slate-500 mt-0.5">student@college.edu</p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleLocalDemoSignIn}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {demoSubmitting === 'student' ? 'Signing in...' : 'Demo Student'}
            </button>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
            <span>Campus administrator?</span>
            <button
              type="button"
              onClick={() => onNavigate({ name: 'admin-portal' })}
              className="font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap"
            >
              Open Admin Portal
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
