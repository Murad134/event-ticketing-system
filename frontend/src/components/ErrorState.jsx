import { AlertTriangle } from 'lucide-react';

export function ErrorState({ title = 'Unable to load data', message, onRetry = null }) {
  return (
    <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-6 text-rose-950">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
        <div className="flex-1">
          <h3 className="font-semibold text-sm">{title}</h3>
          <p className="text-sm text-rose-800 mt-1">{message}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-700 text-white hover:bg-rose-800 transition-colors cursor-pointer"
            >
              Try again
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
