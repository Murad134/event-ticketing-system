import { Ticket } from 'lucide-react';

export function EmptyState({ title, description, action = null }) {
  return (
    <div className="bg-[#FFFDF9] border border-stone-200/90 rounded-2xl p-10 text-center shadow-xs">
      <div className="w-12 h-12 rounded-full bg-stone-100 flex items-center justify-center mx-auto mb-4 text-stone-500">
        <Ticket className="w-6 h-6" />
      </div>
      <h3 className="font-display text-2xl text-[#141311] mb-1">{title}</h3>
      <p className="text-sm text-stone-600 max-w-md mx-auto mb-5">{description}</p>
      {action}
    </div>
  );
}
