import { Calendar, MapPin, ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatEventDate } from '../utils/date.js';
import { formatPaisa } from '../utils/formatMoney.js';
import { StatusBadge } from './StatusBadge.jsx';

export function EventCard({ event }) {
  const tiers = event.ticket_types || [];
  const totalAvailable = tiers.reduce((sum, t) => sum + Number(t.available_quantity || 0), 0);
  const minPrice =
    tiers.length > 0
      ? tiers.reduce(
          (min, t) => (BigInt(t.price_paisa) < min ? BigInt(t.price_paisa) : min),
          BigInt(tiers[0].price_paisa),
        )
      : null;

  return (
    <Link
      to={`/events/${event.id}`}
      className="group flex flex-col justify-between bg-[#FFFDF9] border border-stone-200/90 rounded-2xl p-6 hover:border-[#C84B31]/60 hover:shadow-md transition-all duration-200"
    >
      <div>
        <div className="flex items-center justify-between gap-2 mb-4">
          <StatusBadge status={totalAvailable > 0 ? 'AVAILABLE' : 'SOLD OUT'} />
          <span className="font-mono text-xs text-stone-500 tabular-nums">
            {totalAvailable} / {event.total_capacity} seats left
          </span>
        </div>

        <h3 className="font-display text-2xl sm:text-3xl leading-tight text-[#141311] group-hover:text-[#C84B31] transition-colors">
          {event.title}
        </h3>

        <p className="mt-2.5 text-sm text-stone-600 line-clamp-2 leading-relaxed">
          {event.description || 'Live concert experience with tiered seating.'}
        </p>

        <div className="mt-5 space-y-2 text-xs text-stone-600">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#C84B31] shrink-0" />
            <span>{formatEventDate(event.starts_at)}</span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#C84B31] shrink-0" />
            <span className="truncate">{event.venue}</span>
          </div>
        </div>
      </div>

      <div className="mt-6 pt-4 border-t border-stone-200/80 flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-stone-500 font-medium">
            Starting from
          </p>
          <p className="font-mono text-base font-semibold text-[#141311] tabular-nums">
            {minPrice !== null ? formatPaisa(minPrice) : 'TBA'}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 justify-end">
          {tiers.map((tier) => (
            <span
              key={tier.id}
              className="px-2 py-0.5 rounded-md bg-stone-100 border border-stone-200 text-[11px] font-mono text-stone-700"
            >
              {tier.tier_type}: {tier.available_quantity}
            </span>
          ))}
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#141311] text-[#FFFDF9] group-hover:bg-[#C84B31] transition-colors ml-1">
            <ArrowUpRight className="w-4 h-4" />
          </span>
        </div>
      </div>
    </Link>
  );
}
