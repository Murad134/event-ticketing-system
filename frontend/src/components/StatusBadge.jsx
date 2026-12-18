const BADGE_STYLES = {
  PUBLISHED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  CONFIRMED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  SUCCEEDED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  DRAFT: 'bg-stone-100 text-stone-700 border-stone-300',
  EXPIRED: 'bg-stone-100 text-stone-600 border-stone-300',
  CANCELLED: 'bg-rose-50 text-rose-800 border-rose-200',
  REFUNDED: 'bg-sky-50 text-sky-800 border-sky-200',
  COMPLETED: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  VIP: 'bg-amber-100/80 text-amber-900 border-amber-300',
  REGULAR: 'bg-stone-100 text-stone-800 border-stone-300',
};

export function StatusBadge({ status, className = '' }) {
  const style = BADGE_STYLES[status] || 'bg-stone-100 text-stone-700 border-stone-200';
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium uppercase tracking-wider border ${style} ${className}`}
    >
      {status}
    </span>
  );
}
