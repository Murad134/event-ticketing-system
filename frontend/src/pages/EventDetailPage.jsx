import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calendar, MapPin, Minus, Plus, Tag, TicketCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ErrorState } from '../components/ErrorState.jsx';
import { LoadingState } from '../components/LoadingState.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { extractApiErrorMessage } from '../services/apiClient.js';
import { bookingsService } from '../services/bookingsService.js';
import { eventsService } from '../services/eventsService.js';
import { promosService } from '../services/promosService.js';
import { formatEventDate } from '../utils/date.js';
import { formatPaisa } from '../utils/formatMoney.js';

export function EventDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const toast = useToast();

  const [quantities, setQuantities] = useState({});
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoError, setPromoError] = useState('');

  const { data: event, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['event', id],
    queryFn: () => eventsService.getById(id),
  });

  const tiers = event?.ticket_types || [];

  const selectedItems = useMemo(
    () =>
      tiers
        .map((tier) => ({
          tier,
          quantity: quantities[tier.id] || 0,
        }))
        .filter((entry) => entry.quantity > 0),
    [tiers, quantities],
  );

  const subtotalPaisa = useMemo(
    () =>
      selectedItems.reduce(
        (sum, { tier, quantity }) => sum + BigInt(tier.price_paisa) * BigInt(quantity),
        0n,
      ),
    [selectedItems],
  );

  const adjustQuantity = (tier, delta) => {
    setAppliedPromo(null);
    setPromoError('');
    setQuantities((prev) => {
      const current = prev[tier.id] || 0;
      const maxAllowed = Math.min(20, Number(tier.available_quantity || 0));
      const next = Math.max(0, Math.min(maxAllowed, current + delta));
      return { ...prev, [tier.id]: next };
    });
  };

  const validatePromoMutation = useMutation({
    mutationFn: () =>
      promosService.validate({
        eventId: id,
        code: promoInput.trim().toUpperCase(),
        subtotalPaisa: subtotalPaisa.toString(),
      }),
    onSuccess: (preview) => {
      setAppliedPromo(preview);
      setPromoError('');
      toast.success('Promo applied', `${preview.promoCode} saved ${formatPaisa(preview.discountPaisa)}`);
    },
    onError: (err) => {
      setAppliedPromo(null);
      setPromoError(extractApiErrorMessage(err, 'Promo code cannot be applied'));
    },
  });

  const createBookingMutation = useMutation({
    mutationFn: () => {
      const idemKey = `web-book-${crypto.randomUUID()}`;
      return bookingsService.create(
        {
          eventId: id,
          items: selectedItems.map(({ tier, quantity }) => ({
            ticketTypeId: tier.id,
            quantity,
          })),
          promoCode: appliedPromo?.promoCode || (promoInput.trim() ? promoInput.trim().toUpperCase() : undefined),
        },
        idemKey,
      );
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['event', id] });
      queryClient.invalidateQueries({ queryKey: ['published-events'] });
      queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
      toast.success(
        'Seats reserved for 10 minutes',
        `Reference ${result.booking.booking_reference} — complete payment in My Bookings.`,
      );
      navigate('/my-bookings');
    },
    onError: (err) => {
      toast.error('Booking failed', extractApiErrorMessage(err));
      refetch();
    },
  });

  if (isLoading) return <LoadingState label="Loading event details..." />;
  if (isError) return <ErrorState message={extractApiErrorMessage(error)} onRetry={refetch} />;

  const discountPaisa = appliedPromo ? BigInt(appliedPromo.discountPaisa) : 0n;
  const finalPayablePaisa = appliedPromo ? BigInt(appliedPromo.finalAmountPaisa) : subtotalPaisa;

  const handleReserve = () => {
    if (!isAuthenticated) {
      toast.info('Sign in required', 'Please sign in to reserve seats.');
      navigate('/login', { state: { from: `/events/${id}` } });
      return;
    }
    createBookingMutation.mutate();
  };

  const handleApplyPromo = (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      toast.info('Sign in required', 'Sign in to validate a promo code.');
      navigate('/login', { state: { from: `/events/${id}` } });
      return;
    }
    if (!promoInput.trim() || subtotalPaisa === 0n) return;
    validatePromoMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-[#141311]"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to all events
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-[#FFFDF9] border border-stone-200/90 rounded-2xl p-6 sm:p-8 shadow-xs">
            <div className="flex flex-wrap items-center gap-2.5 mb-3">
              <StatusBadge status={event.status} />
              <span className="font-mono text-xs text-stone-500">
                Total Venue Capacity: {event.total_capacity} seats
              </span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl text-[#141311] leading-tight">
              {event.title}
            </h1>

            <p className="mt-4 text-sm sm:text-base text-stone-600 leading-relaxed">
              {event.description || 'Live performance with atomic seat allocation.'}
            </p>

            <div className="mt-6 pt-5 border-t border-stone-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="flex items-start gap-2.5">
                <Calendar className="w-4 h-4 text-[#C84B31] mt-0.5 shrink-0" />
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-wider text-stone-500">
                    Date &amp; Time
                  </p>
                  <p className="font-medium text-[#141311]">{formatEventDate(event.starts_at)}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#C84B31] mt-0.5 shrink-0" />
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-wider text-stone-500">
                    Venue
                  </p>
                  <p className="font-medium text-[#141311]">{event.venue}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="font-display text-3xl text-[#141311]">Select Ticket Tiers</h2>
            {tiers.map((tier) => {
              const qty = quantities[tier.id] || 0;
              const available = Number(tier.available_quantity || 0);
              const soldOut = available <= 0 || event.status !== 'PUBLISHED';

              return (
                <div
                  key={tier.id}
                  className="bg-[#FFFDF9] border border-stone-200/90 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2.5">
                      <StatusBadge status={tier.tier_type} />
                      <h3 className="font-semibold text-base text-[#141311]">{tier.name}</h3>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-stone-600">
                      <span className="font-mono text-base font-semibold text-[#141311] tabular-nums">
                        {formatPaisa(tier.price_paisa)}
                      </span>
                      <span className="font-mono tabular-nums">
                        {available} of {tier.capacity} available
                      </span>
                      {tier.reserved_quantity > 0 && (
                        <span className="font-mono text-amber-700">
                          ({tier.reserved_quantity} held)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => adjustQuantity(tier, -1)}
                      disabled={qty <= 0 || soldOut}
                      aria-label={`Decrease ${tier.name} quantity`}
                      className="w-9 h-9 rounded-xl border border-stone-300 flex items-center justify-center hover:bg-stone-100 disabled:opacity-35 cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="w-8 text-center font-mono text-base font-semibold tabular-nums">
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustQuantity(tier, 1)}
                      disabled={soldOut || qty >= Math.min(20, available)}
                      aria-label={`Increase ${tier.name} quantity`}
                      className="w-9 h-9 rounded-xl border border-stone-300 flex items-center justify-center hover:bg-stone-100 disabled:opacity-35 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <aside className="lg:col-span-5 lg:sticky lg:top-24 bg-[#FFFDF9] border border-stone-200 rounded-2xl p-6 shadow-xs space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-3xl text-[#141311]">Order Summary</h2>
            <TicketCheck className="w-5 h-5 text-[#C84B31]" />
          </div>

          {selectedItems.length === 0 ? (
            <p className="text-sm text-stone-500 py-4 border-y border-stone-200">
              Choose at least one VIP or Regular ticket to see your price breakdown and apply a
              promo code.
            </p>
          ) : (
            <div className="space-y-3 border-y border-stone-200 py-4">
              {selectedItems.map(({ tier, quantity }) => (
                <div key={tier.id} className="flex items-center justify-between text-sm">
                  <div>
                    <p className="font-medium text-[#141311]">
                      {tier.name}{' '}
                      <span className="font-mono text-xs text-stone-500">× {quantity}</span>
                    </p>
                    <p className="text-xs font-mono text-stone-500">
                      {formatPaisa(tier.price_paisa)} each
                    </p>
                  </div>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatPaisa(BigInt(tier.price_paisa) * BigInt(quantity))}
                  </span>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleApplyPromo} className="space-y-2">
            <label htmlFor="promo-code" className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
              Promo Code
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="promo-code"
                  type="text"
                  value={promoInput}
                  onChange={(e) => {
                    setPromoInput(e.target.value.toUpperCase());
                    if (appliedPromo) setAppliedPromo(null);
                  }}
                  placeholder="EARLYBIRD20"
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-300 bg-white font-mono text-sm uppercase focus:outline-none focus:ring-2 focus:ring-[#C84B31]/40"
                />
              </div>
              <button
                type="submit"
                disabled={
                  selectedItems.length === 0 ||
                  !promoInput.trim() ||
                  validatePromoMutation.isPending
                }
                className="px-4 py-2 rounded-xl border border-stone-300 bg-stone-100 hover:bg-stone-200 text-xs font-semibold disabled:opacity-45 cursor-pointer"
              >
                {validatePromoMutation.isPending ? 'Checking...' : 'Apply'}
              </button>
            </div>
            {promoError && <p className="text-xs text-rose-700">{promoError}</p>}
            {appliedPromo && (
              <p className="text-xs text-emerald-700 font-medium">
                Applied {appliedPromo.promoCode}: saving {formatPaisa(appliedPromo.discountPaisa)}
              </p>
            )}
          </form>

          <div className="space-y-2 pt-2 text-sm">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatPaisa(subtotalPaisa)}</span>
            </div>
            {discountPaisa > 0n && (
              <div className="flex justify-between text-emerald-700 font-medium">
                <span>Promo Discount</span>
                <span className="font-mono tabular-nums">-{formatPaisa(discountPaisa)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold text-[#141311] pt-2 border-t border-stone-200">
              <span>Final Payable</span>
              <span className="font-mono text-lg tabular-nums">
                {formatPaisa(finalPayablePaisa)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleReserve}
            disabled={
              selectedItems.length === 0 ||
              event.status !== 'PUBLISHED' ||
              createBookingMutation.isPending
            }
            className="w-full py-3 rounded-xl bg-[#C84B31] text-white text-sm font-semibold hover:bg-[#AE3D26] transition-colors disabled:opacity-45 cursor-pointer"
          >
            {createBookingMutation.isPending
              ? 'Reserving seats...'
              : 'Reserve Seats (10-Minute Hold)'}
          </button>

          <p className="text-[11px] text-stone-500 leading-relaxed">
            Refund policy: 100% if cancelled &ge;48h before start or if event is cancelled; 50%
            between 24h and 48h; non-refundable under 24h.
          </p>
        </aside>
      </div>
    </div>
  );
}
