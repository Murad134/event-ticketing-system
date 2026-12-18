import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3 } from 'lucide-react';
import { useState } from 'react';
import { ErrorState } from '../components/ErrorState.jsx';
import { LoadingState } from '../components/LoadingState.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { useToast } from '../hooks/useToast.js';
import { extractApiErrorMessage } from '../services/apiClient.js';
import { eventsService } from '../services/eventsService.js';
import { reportsService } from '../services/reportsService.js';
import { formatEventDate } from '../utils/date.js';
import { formatPaisa } from '../utils/formatMoney.js';

export function AdminDashboardPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedEventId, setSelectedEventId] = useState(null);

  const eventsQuery = useQuery({
    queryKey: ['admin-events', statusFilter],
    queryFn: () =>
      eventsService.listAllAdminEvents({ status: statusFilter || undefined, limit: 50 }),
  });

  const reportQuery = useQuery({
    queryKey: ['admin-event-report', selectedEventId],
    queryFn: () => reportsService.getEventSummary(selectedEventId),
    enabled: Boolean(selectedEventId),
  });

  const completeMutation = useMutation({
    mutationFn: (id) => eventsService.completeEvent(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-events'] });
      toast.success('Event completed', 'Status transitioned to COMPLETED.');
    },
    onError: (err) => toast.error('Action failed', extractApiErrorMessage(err)),
  });

  const cancelMutation = useMutation({
    mutationFn: (id) => eventsService.cancelEvent(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-events'] });
      toast.info('Event cancelled', 'Pending holds released and confirmed buyers refunded.');
    },
    onError: (err) => toast.error('Action failed', extractApiErrorMessage(err)),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C84B31] font-semibold">
            Platform Governance
          </p>
          <h1 className="font-display text-4xl sm:text-5xl text-[#141311]">Admin Console</h1>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-stone-300 bg-[#FFFDF9] text-sm"
        >
          <option value="">All Statuses</option>
          <option value="PUBLISHED">PUBLISHED</option>
          <option value="DRAFT">DRAFT</option>
          <option value="CANCELLED">CANCELLED</option>
          <option value="COMPLETED">COMPLETED</option>
        </select>
      </div>

      {eventsQuery.isLoading ? (
        <LoadingState label="Loading all platform events..." />
      ) : eventsQuery.isError ? (
        <ErrorState message={extractApiErrorMessage(eventsQuery.error)} />
      ) : (
        <div className="space-y-4">
          {eventsQuery.data.events.map((ev) => (
            <div
              key={ev.id}
              className="bg-[#FFFDF9] border border-stone-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={ev.status} />
                  <span className="text-xs font-mono text-stone-500">
                    Organizer: {ev.organizer_name}
                  </span>
                </div>
                <h2 className="font-display text-2xl text-[#141311] mt-1">{ev.title}</h2>
                <p className="text-xs text-stone-600">
                  {ev.venue} · {formatEventDate(ev.starts_at)} · Cap {ev.total_capacity}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {ev.status === 'PUBLISHED' && (
                  <button
                    type="button"
                    onClick={() => completeMutation.mutate(ev.id)}
                    className="px-3 py-1.5 rounded-xl border border-stone-300 text-xs font-semibold hover:bg-stone-100 cursor-pointer"
                  >
                    Mark Completed
                  </button>
                )}
                {(ev.status === 'DRAFT' || ev.status === 'PUBLISHED') && (
                  <button
                    type="button"
                    onClick={() => cancelMutation.mutate(ev.id)}
                    className="px-3 py-1.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50 cursor-pointer"
                  >
                    Cancel Event
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setSelectedEventId(selectedEventId === ev.id ? null : ev.id)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#141311] text-white text-xs font-semibold cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  Report
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedEventId && reportQuery.data && (
        <div className="p-6 rounded-2xl bg-[#141311] text-[#FFFDF9] space-y-3">
          <h3 className="font-display text-2xl">{reportQuery.data.event.title} — Ledger</h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono text-xs">
            <div>
              <p className="text-stone-400">Gross</p>
              <p className="text-base font-bold">
                {formatPaisa(reportQuery.data.financials.grossPaymentsPaisa)}
              </p>
            </div>
            <div>
              <p className="text-stone-400">Platform Fee</p>
              <p className="text-base font-bold text-amber-300">
                {formatPaisa(reportQuery.data.financials.platformFeesPaisa)}
              </p>
            </div>
            <div>
              <p className="text-stone-400">Refunds</p>
              <p className="text-base font-bold text-rose-300">
                {formatPaisa(reportQuery.data.financials.refundsPaisa)}
              </p>
            </div>
            <div>
              <p className="text-stone-400">Reversed Fee</p>
              <p className="text-base font-bold text-sky-300">
                {formatPaisa(reportQuery.data.financials.reversedPlatformFeesPaisa)}
              </p>
            </div>
            <div>
              <p className="text-stone-400">Organizer Net</p>
              <p className="text-base font-bold text-emerald-300">
                {formatPaisa(reportQuery.data.financials.netOrganizerEarningsPaisa)}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
