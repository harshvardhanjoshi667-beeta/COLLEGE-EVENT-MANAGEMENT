import { CheckCircle2, AlertCircle, X } from 'lucide-react';

export interface ToastMessage {
  type: 'success' | 'error';
  text: string;
}

interface ToastBannerProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  if (!toast) return null;

  const isSuccess = toast.type === 'success';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-20 right-5 z-50 max-w-md w-[calc(100vw-2.5rem)]"
    >
      <div
        className={`flex items-start gap-3 px-4 py-3.5 rounded-xl border bg-white shadow-lg ${
          isSuccess ? 'border-emerald-200 text-slate-900' : 'border-red-200 text-slate-900'
        }`}
      >
        {isSuccess ? (
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
        ) : (
          <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
        )}
        <div className="flex-1 text-sm leading-snug">
          <p className={`font-semibold ${isSuccess ? 'text-emerald-800' : 'text-red-800'}`}>
            {isSuccess ? 'Success' : 'Action failed'}
          </p>
          <p className="text-slate-600 mt-0.5">{toast.text}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="p-1 text-slate-400 hover:text-slate-700 rounded-md transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
