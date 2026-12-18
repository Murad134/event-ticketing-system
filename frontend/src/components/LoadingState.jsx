import { Loader2 } from 'lucide-react';

export function LoadingState({ label = 'Loading...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-stone-600">
      <Loader2 className="w-7 h-7 animate-spin text-[#C84B31] mb-3" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}
