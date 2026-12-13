import { useState } from 'react';
import { Loader2, LogIn, MailCheck, RefreshCw } from 'lucide-react';

interface EmailVerificationScreenProps {
  email: string;
  onGoToLogin: () => void;
  onResendVerification: () => Promise<void>;
}

export function EmailVerificationScreen({
  email,
  onGoToLogin,
  onResendVerification,
}: EmailVerificationScreenProps) {
  const [resending, setResending] = useState(false);
  const [resendError, setResendError] = useState('');

  const handleResend = async () => {
    setResendError('');
    setResending(true);
    try {
      await onResendVerification();
    } catch (err) {
      setResendError(
        err instanceof Error ? err.message : 'Unable to resend verification email right now.'
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-6 py-12 lg:py-16">
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 text-center">
        <div className="w-12 h-12 mx-auto rounded-full bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700">
          <MailCheck className="w-6 h-6" aria-hidden="true" />
        </div>

        <h1 className="mt-5 font-display text-2xl font-bold text-slate-900">
          Verify your email
        </h1>

        <p className="mt-3 text-sm text-slate-700 leading-relaxed">
          We have sent you a verification email to{' '}
          <span className="font-semibold text-slate-900 break-all">{email}</span>. Please verify it
          and log in.
        </p>

        {resendError && (
          <div className="mt-4 px-4 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 text-left">
            {resendError}
          </div>
        )}

        <div className="mt-6 space-y-3">
          <button
            type="button"
            onClick={onGoToLogin}
            disabled={resending}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
            Login
          </button>

          <button
            type="button"
            onClick={handleResend}
            disabled={resending}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors"
          >
            {resending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-blue-700" aria-hidden="true" />
                Sending...
              </>
            ) : (
              <>
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                Resend Verification Email
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
