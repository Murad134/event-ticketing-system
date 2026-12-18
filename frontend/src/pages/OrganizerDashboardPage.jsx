import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, PlusCircle, Ticket } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { ErrorState } from '../components/ErrorState.jsx';
import { LoadingState } from '../components/LoadingState.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { useToast } from '../hooks/useToast.js';
import { extractApiErrorMessage } from '../services/apiClient.js';
import { eventsService } from '../services/eventsService.js';
import { promosService } from '../services/promosService.js';
import { reportsService } from '../services/reportsService.js';
import { formatEventDate } from '../utils/date.js';
import { formatPaisa, takaInputToPaisaString } from '../utils/formatMoney.js';

export function OrganizerDashboardPage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [selectedReportEventId, setSelectedReportEventId] = useState(null);
  const [tierFormEventId, setTierFormEventId] = useState(null);
  const [cancelEventTarget, setCancelEventTarget] = useState(null);

  // Create event state
  const [title, setTitle] = useState('');
  const [venue, setVenue] = useState('');
  const [description, setDescription] = useState('');
  const [startsAtLocal, setStartsAtLocal] = useState('');
  const [totalCapacity, setTotalCapacity] = useState('100');

  // Add ticket type state
  const [tierType, setTierType] = useState('VIP');
  const [tierName, setTierName] = useState('VIP Front Row');
  const [tierPriceTaka, setTierPriceTaka] = useState('2500');
  const [tierCapacity, setTierCapacity] = useState('20');

  // Promo form state
  const [promoEventId, setPromoEventId] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [discountType, setDiscountType] = useState('PERCENTAGE');
  const [discountValue, setDiscountValue] = useState('15');
  const [maxUses, setMaxUses] = useState('25');

  const eventsQuery = useQuery({
    queryKey: ['organizer-events'],
    queryFn: () => eventsService.listMyEvents({ limit: 50 }),
  });

  const promosQuery = useQuery({
    queryKey: ['organizer-promos'],
    queryFn: () => promosService.list({ limit: 50 }),
  });

  const reportQuery = useQuery({
    queryKey: ['event-report', selectedReportEventId],
    queryFn: () => reportsService.getEventSummary(selectedReportEventId),
    enabled: Boolean(selectedReportEventId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['organizer-events'] });
    queryClient.invalidateQueries({ queryKey: ['published-events'] });
    queryClient.invalidateQueries({ queryKey: ['event-report'] });
    queryClient.invalidateQueries({ queryKey: ['organizer-promos'] });
  };

  const createEventMutation = useMutation({
    mutationFn: () =>
      eventsService.createEvent({
        title,
        description,
        venue,
        startsAt: new Date(startsAtLocal).toISOString(),
        totalCapacity: Number(totalCapacity),
      }),
    onSuccess: (created) => {
      invalidate();
      toast.success('Event created', `${created.title} created in DRAFT status.`);
      setTitle('');
      setVenue('');
      setDescription('');
      setStartsAtLocal('');
      setTierFormEventId(created.id);
    },
    onError: (err) => toast.error('Create event failed', extractApiErrorMessage(err)),
  });

  const addTierMutation = useMutation({
    mutationFn: () => {
      const pricePaisa = takaInputToPaisaString(tierPriceTaka);
      if (!pricePaisa) throw new Error('Enter a valid price in Taka (e.g. 1000 or 999.50)');
      return eventsService.createTicketType(tierFormEventId, {
        tierType,
        name: tierName,
        pricePaisa,
        capacity: Number(tierCapacity),
      });
    },
    onSuccess: () => {
      invalidate();
      toast.success('Ticket tier added', `${tierType} tier configured.`);
    },
    onError: (err) => toast.error('Could not add tier', extractApiErrorMessage(err)),
  });

  const publishMutation = useMutation({
    mutationFn: (eventId) => eventsService.publishEvent(eventId),
    onSuccess: () => {
      invalidate();
      toast.success('Event published', 'Now live on the public box office.');
    },
    onError: (err) => toast.error('Publish failed', extractApiErrorMessage(err)),
  });

  const cancelMutation = useMutation({
    mutationFn: (eventId) => eventsService.cancelEvent(eventId),
    onSuccess: () => {
      invalidate();
      toast.info('Event cancelled', 'All active bookings have been reconciled & refunded.');
      setCancelEventTarget(null);
    },
    onError: (err) => {
      toast.error('Cancel failed', extractApiErrorMessage(err));
      setCancelEventTarget(null);
    },
  });

  const createPromoMutation = useMutation({
    mutationFn: () => {
      const val =
        discountType === 'FIXED' ? takaInputToPaisaString(discountValue) : String(discountValue);
      if (!val) throw new Error('Invalid discount amount');
      return promosService.create({
        eventId: promoEventId,
        code: promoCode.trim().toUpperCase(),
        discountType,
        discountValue: val,
        maxUses: Number(maxUses),
        maxUsesPerUser: 1,
        validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      });
    },
    onSuccess: (promo) => {
      invalidate();
      toast.success('Promo created', `Code ${promo.code} is active.`);
      setPromoCode('');
    },
    onError: (err) => toast.error('Promo failed', extractApiErrorMessage(err)),
  });

  return (
    <div className="space-y-8">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C84B31] font-semibold">
          Organizer Studio
        </p>
        <h1 className="font-display text-4xl sm:text-5xl text-[#141311]">
          Events, Tiers &amp; Earnings
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Create Event Card */}
        <section className="lg:col-span-5 bg-[#FFFDF9] border border-stone-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <PlusCircle className="w-5 h-5 text-[#C84B31]" />
            <h2 className="font-display text-2xl">Create Event</h2>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              createEventMutation.mutate();
            }}
            className="space-y-3"
          >
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Event title (e.g. Autumn Jazz Gala)"
              className="w-full px-3.5 py-2 rounded-xl border border-stone-300 bg-white text-sm"
            />
            <input
              type="text"
              required
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              placeholder="Venue name"
              className="w-full px-3.5 py-2 rounded-xl border border-stone-300 bg-white text-sm"
            />
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description..."
              className="w-full px-3.5 py-2 rounded-xl border border-stone-300 bg-white text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono text-stone-500 mb-1">
                  Starts At
                </label>
                <input
                  type="datetime-local"
                  required
                  value={startsAtLocal}
                  onChange={(e) => setStartsAtLocal(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-mono text-stone-500 mb-1">
                  Total Capacity
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={totalCapacity}
                  onChange={(e) => setTotalCapacity(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm font-mono"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={createEventMutation.isPending}
              className="w-full py-2.5 rounded-xl bg-[#141311] text-white text-sm font-semibold hover:bg-[#C84B31] transition-colors cursor-pointer"
            >
              {createEventMutation.isPending ? 'Creating...' : 'Create DRAFT Event'}
            </button>
          </form>
        </section>

        {/* Create Promo Card */}
        <section className="lg:col-span-7 bg-[#FFFDF9] border border-stone-200 rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-2xl">Create Event Promo Code</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createPromoMutation.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            <select
              required
              value={promoEventId}
              onChange={(e) => setPromoEventId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm"
            >
              <option value="">Select event...</option>
              {(eventsQuery.data?.events || []).map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              placeholder="PROMO CODE (e.g. CONCERT15)"
              className="px-3 py-2 rounded-xl border border-stone-300 bg-white font-mono text-sm uppercase"
            />
            <select
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value)}
              className="px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm"
            >
              <option value="PERCENTAGE">Percentage (%)</option>
              <option value="FIXED">Fixed Amount (৳)</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={1}
                required
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                placeholder="Value"
                className="px-3 py-2 rounded-xl border border-stone-300 bg-white font-mono text-sm"
              />
              <input
                type="number"
                min={1}
                required
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="Max uses"
                className="px-3 py-2 rounded-xl border border-stone-300 bg-white font-mono text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={createPromoMutation.isPending || !promoEventId}
              className="sm:col-span-2 py-2 rounded-xl bg-[#C84B31] text-white text-sm font-semibold hover:bg-[#AE3D26] disabled:opacity-50 cursor-pointer"
            >
              {createPromoMutation.isPending ? 'Creating promo...' : 'Create Promo Code'}
            </button>
          </form>

          {promosQuery.data?.promos?.length > 0 && (
            <div className="pt-3 border-t border-stone-200 flex flex-wrap gap-2">
              {promosQuery.data.promos.map((p) => (
                <span
                  key={p.id}
                  className="px-2.5 py-1 rounded-lg bg-stone-100 border border-stone-200 font-mono text-xs"
                >
                  {p.code} ({p.used_count}/{p.max_uses})
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* My Events List */}
      <section className="space-y-4">
        <h2 className="font-display text-3xl text-[#141311]">Your Events</h2>
        {eventsQuery.isLoading ? (
          <LoadingState label="Loading your events..." />
        ) : eventsQuery.isError ? (
          <ErrorState message={extractApiErrorMessage(eventsQuery.error)} />
        ) : (
          <div className="space-y-4">
            {eventsQuery.data.events.map((ev) => (
              <div
                key={ev.id}
                className="bg-[#FFFDF9] border border-stone-200 rounded-2xl p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <StatusBadge status={ev.status} />
                      <span className="font-mono text-xs text-stone-500">
                        Capacity: {ev.total_capacity}
                      </span>
                    </div>
                    <h3 className="font-display text-3xl text-[#141311] mt-1">{ev.title}</h3>
                    <p className="text-xs text-stone-600">
                      {ev.venue} · {formatEventDate(ev.starts_at)}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {ev.status === 'DRAFT' && (
                      <button
                        type="button"
                        onClick={() => publishMutation.mutate(ev.id)}
                        className="px-3.5 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
                      >
                        Publish
                      </button>
                    )}
                    {(ev.status === 'DRAFT' || ev.status === 'PUBLISHED') && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setTierFormEventId(tierFormEventId === ev.id ? null : ev.id)
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-300 text-xs font-semibold hover:bg-stone-100 cursor-pointer"
                        >
                          <Ticket className="w-3.5 h-3.5" />
                          Add Tier
                        </button>
                        <button
                          type="button"
                          onClick={() => setCancelEventTarget(ev)}
                          className="px-3 py-1.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50 cursor-pointer"
                        >
                          Cancel Event
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedReportEventId(selectedReportEventId === ev.id ? null : ev.id)
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#141311] text-white text-xs font-semibold hover:bg-[#C84B31] cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      Sales &amp; Earnings
                    </button>
                  </div>
                </div>

                {/* Tiers */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(ev.ticket_types || []).map((tt) => (
                    <div
                      key={tt.id}
                      className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between text-xs"
                    >
                      <div>
                        <StatusBadge status={tt.tier_type} />{' '}
                        <span className="font-semibold ml-1">{tt.name}</span>
                        <p className="font-mono text-stone-600 mt-1">
                          Sold {tt.sold_quantity} · Reserved {tt.reserved_quantity} · Left{' '}
                          {tt.available_quantity} / {tt.capacity}
                        </p>
                      </div>
                      <span className="font-mono font-bold text-sm">
                        {formatPaisa(tt.price_paisa)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Add Ticket Tier Inline Form */}
                {tierFormEventId === ev.id && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      addTierMutation.mutate();
                    }}
                    className="p-4 rounded-xl bg-stone-100/80 border border-stone-200 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end"
                  >
                    <div>
                      <label className="block text-[11px] font-mono mb-1">Tier</label>
                      <select
                        value={tierType}
                        onChange={(e) => setTierType(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                      >
                        <option value="VIP">VIP</option>
                        <option value="REGULAR">REGULAR</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-mono mb-1">Label</label>
                      <input
                        type="text"
                        required
                        value={tierName}
                        onChange={(e) => setTierName(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-mono mb-1">Price (৳)</label>
                      <input
                        type="text"
                        required
                        value={tierPriceTaka}
                        onChange={(e) => setTierPriceTaka(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-stone-300 bg-white text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-mono mb-1">Capacity</label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={tierCapacity}
                        onChange={(e) => setTierCapacity(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-stone-300 bg-white text-xs font-mono"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={addTierMutation.isPending}
                      className="py-2 px-3 rounded-lg bg-[#C84B31] text-white text-xs font-semibold cursor-pointer"
                    >
                      Save Tier
                    </button>
                  </form>
                )}

                {/* Sales & Financial Report Drawer */}
                {selectedReportEventId === ev.id && (
                  <div className="p-5 rounded-xl bg-[#141311] text-[#FFFDF9] space-y-4">
                    <h4 className="font-display text-2xl">Financial &amp; Sales Report</h4>
                    {reportQuery.isLoading ? (
                      <p className="text-xs text-stone-300">Calculating report...</p>
                    ) : reportQuery.data ? (
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono text-xs">
                        <div className="p-3 rounded-lg bg-white/5 border border-white/10">
                          <p className="text-stone-400">Gross Payments</p>
                          <p className="text-base font-bold mt-1">
                            {formatPaisa(reportQuery.data.financials.grossPaymentsPaisa)}
                          </p>
                        </div>
                        <div className="p-3 rounded-lg bg-white/5 border border-white/10">
                          <p className="text-stone-400">Platform Fee (10%)</p>
                          <p className="text-base font-bold text-amber-300 mt-1">
                            -{formatPaisa(reportQuery.data.financials.platformFeesPaisa)}
                          </p>
                        </div>
                        <div className="p-3 rounded-lg bg-white/5 border border-white/10">
                          <p className="text-stone-400">Refunds</p>
                          <p className="text-base font-bold text-rose-300 mt-1">
                            -{formatPaisa(reportQuery.data.financials.refundsPaisa)}
                          </p>
                        </div>
                        <div className="p-3 rounded-lg bg-white/5 border border-white/10">
                          <p className="text-stone-400">Reversed Fees</p>
                          <p className="text-base font-bold text-sky-300 mt-1">
                            +{formatPaisa(reportQuery.data.financials.reversedPlatformFeesPaisa)}
                          </p>
                        </div>
                        <div className="p-3 rounded-lg bg-[#C84B31]/25 border border-[#C84B31]">
                          <p className="text-stone-200">Net Earnings</p>
                          <p className="text-lg font-bold text-white mt-1">
                            {formatPaisa(reportQuery.data.financials.netOrganizerEarningsPaisa)}
                          </p>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(cancelEventTarget)}
        title="Cancel Entire Event?"
        description={
          cancelEventTarget
            ? `Cancelling "${cancelEventTarget.title}" will automatically cancel all pending holds and trigger 100% refunds for all confirmed bookings.`
            : ''
        }
        confirmLabel="Cancel Event & Refund All"
        variant="danger"
        isBusy={cancelMutation.isPending}
        onCancel={() => setCancelEventTarget(null)}
        onConfirm={() => cancelMutation.mutate(cancelEventTarget.id)}
      />
    </div>
  );
}
