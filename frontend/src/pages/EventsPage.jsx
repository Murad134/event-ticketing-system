import { useQuery } from '@tanstack/react-query';
import { CalendarRange, RotateCcw, Search } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorState } from '../components/ErrorState.jsx';
import { EventCard } from '../components/EventCard.jsx';
import { LoadingState } from '../components/LoadingState.jsx';
import { extractApiErrorMessage } from '../services/apiClient.js';
import { eventsService } from '../services/eventsService.js';

export function EventsPage() {
  const [search, setSearch] = useState('');
  const [tierType, setTierType] = useState('');
  const [fromDateInput, setFromDateInput] = useState('');
  const [toDateInput, setToDateInput] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sortBy, setSortBy] = useState('starts_at');
  const [page, setPage] = useState(1);

  const queryParams = {
    search: search.trim() || undefined,
    tierType: tierType || undefined,
    fromDate: fromDateInput ? new Date(`${fromDateInput}T00:00:00.000Z`).toISOString() : undefined,
    toDate: toDateInput ? new Date(`${toDateInput}T23:59:59.999Z`).toISOString() : undefined,
    inStock: inStockOnly ? 'true' : undefined,
    sortBy,
    sortOrder: 'asc',
    page,
    limit: 9,
  };

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['published-events', queryParams],
    queryFn: () => eventsService.listPublished(queryParams),
  });

  const resetFilters = () => {
    setSearch('');
    setTierType('');
    setFromDateInput('');
    setToDateInput('');
    setInStockOnly(false);
    setSortBy('starts_at');
    setPage(1);
  };

  return (
    <div className="space-y-8">
      <section className="rounded-3xl bg-[#141311] text-[#FFFDF9] p-7 sm:p-10 relative overflow-hidden">
        <div className="max-w-2xl relative z-10">
          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[#E67E66]">
            Live Seat Inventory · Zero Overbooking
          </p>
          <h1 className="font-display text-4xl sm:text-6xl leading-[1.03] mt-2">
            Reserve real seats, held exclusively for 10 minutes.
          </h1>
          <p className="mt-3 text-sm sm:text-base text-stone-300 leading-relaxed">
            Browse upcoming concerts and live performances with real-time VIP and Regular tier
            availability, transparent promo savings, and instant refund protection.
          </p>
        </div>
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -right-12 -bottom-12 w-64 h-64 rounded-full border border-white/10"
        />
        <div
          aria-hidden="true"
          className="hidden sm:block absolute right-8 top-8 w-28 h-28 rounded-full bg-[#C84B31]/20 blur-2xl"
        />
      </section>

      <section
        aria-label="Filter events"
        className="bg-[#FFFDF9] border border-stone-200/90 rounded-2xl p-5 shadow-xs space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search concerts, artists, or venues..."
              aria-label="Search events"
              className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#C84B31]/40 focus:border-[#C84B31]"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={tierType}
              onChange={(e) => {
                setTierType(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by ticket tier"
              className="w-full px-3 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#C84B31]/40"
            >
              <option value="">All Tiers</option>
              <option value="VIP">VIP Available</option>
              <option value="REGULAR">Regular Available</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <div className="relative">
              <CalendarRange className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={fromDateInput}
                onChange={(e) => {
                  setFromDateInput(e.target.value);
                  setPage(1);
                }}
                aria-label="From date"
                className="w-full pl-9 pr-2.5 py-2.5 rounded-xl border border-stone-300 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#C84B31]/40"
              />
            </div>
          </div>

          <div className="md:col-span-2">
            <input
              type="date"
              value={toDateInput}
              onChange={(e) => {
                setToDateInput(e.target.value);
                setPage(1);
              }}
              aria-label="To date"
              className="w-full px-3 py-2.5 rounded-xl border border-stone-300 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#C84B31]/40"
            />
          </div>

          <div className="md:col-span-1 flex items-center justify-end">
            <button
              type="button"
              onClick={resetFilters}
              title="Reset filters"
              className="w-full md:w-auto px-3 py-2.5 rounded-xl border border-stone-300 text-stone-700 hover:bg-stone-100 inline-flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="md:hidden">Reset</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-stone-600">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => {
                setInStockOnly(e.target.checked);
                setPage(1);
              }}
              className="rounded border-stone-300 accent-[#C84B31]"
            />
            <span>Only show events with seats remaining</span>
          </label>

          <div className="flex items-center gap-2">
            <span>Sort by</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort events"
              className="px-2.5 py-1 rounded-lg border border-stone-300 bg-white text-xs font-medium"
            >
              <option value="starts_at">Soonest date</option>
              <option value="title">Title (A–Z)</option>
              <option value="created_at">Recently added</option>
            </select>
            {isFetching && !isLoading && (
              <span className="font-mono text-[11px] text-[#C84B31]">Updating...</span>
            )}
          </div>
        </div>
      </section>

      {isLoading ? (
        <LoadingState label="Loading published events..." />
      ) : isError ? (
        <ErrorState message={extractApiErrorMessage(error)} onRetry={refetch} />
      ) : data.events.length === 0 ? (
        <EmptyState
          title="No matching events found"
          description="Try clearing your search terms or date range to see all upcoming published shows."
          action={
            <button
              type="button"
              onClick={resetFilters}
              className="px-4 py-2 rounded-xl bg-[#141311] text-white text-sm font-semibold hover:bg-[#C84B31] transition-colors cursor-pointer"
            >
              Show all events
            </button>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {data.events.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>

          {data.meta.totalPages > 1 && (
            <div className="flex items-center justify-between pt-4">
              <p className="text-xs font-mono text-stone-500">
                Page {data.meta.page} of {data.meta.totalPages} ({data.meta.total} events)
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="px-3.5 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= data.meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3.5 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
