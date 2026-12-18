import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, CreditCard, Eye, RotateCcw, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorState } from '../components/ErrorState.jsx';
import { LoadingState } from '../components/LoadingState.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { useCountdown } from '../hooks/useCountdown.js';
import { useToast } from '../hooks/useToast.js';
import { extractApiErrorMessage } from '../services/apiClient.js';
import { bookingsService } from '../services/bookingsService.js';
import { formatEventDate, getRefundEligibilityHint } from '../utils/date.js';
import { formatPaisa } from '../utils/formatMoney.js';

function PendingCountdownBadge({ expiresAt }) {
  const { expired, label } = useCountdown(expiresAt, true);
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono text-xs border ${
        expired
          ? 'bg-stone-100 text-stone-600 border-stone-300'
          : 'bg-amber-50 text-amber-900 border-amber-300'
      }`}
    >
      <Clock className="w-3.5 h-3.5" />
      {expired ? 'Hold expired (syncing)' : `Hold expires in ${label}`}
    </span>
  );
}

export function MyBookingsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [statusFilter, setStatusFilter] = useState('');
  const [selectedBookingId, setSelectedBookingId] = useState(null);
  const [payTarget, setPayTarget] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('CARD');
  const [refundTarget, setRefundTarget] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['my-bookings', statusFilter],
    queryFn: () => bookingsService.listMy({ status: statusFilter || undefined, limit: 50 }),
  });

  const detailQuery = useQuery({
    queryKey: ['booking-detail', selectedBookingId],
    queryFn: () => bookingsService.getById(selectedBookingId),
    enabled: Boolean(selectedBookingId),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
    queryClient.invalidateQueries({ queryKey: ['booking-detail'] });
    queryClient.invalidateQueries({ queryKey: ['published-events'] });
    queryClient.invalidateQueries({ queryKey: ['event'] });
  };

  const payMutation = useMutation({
    mutationFn: ({ bookingId, method }) =>
      bookingsService.pay(bookingId, {
        paymentMethod: method,
        idempotencyKey: `web-pay-${bookingId}`,
      }),
    onSuccess: (res) => {
      invalidateAll();
      toast.success(
        'Payment confirmed',
        `Payment ref ${res.payment.payment_reference} — your tickets are confirmed!`,
      );
      setPayTarget(null);
    },
    onError: (err) => {
      invalidateAll();
      toast.error('Payment failed', extractApiErrorMessage(err));
      setPayTarget(null);
    },
  });

  const refundMutation = useMutation({
    mutationFn: (bookingId) =>
      bookingsService.refund(bookingId, {
        idempotencyKey: `web-refund-${bookingId}`,
      }),
    onSuccess: (res) => {
      invalidateAll();
      toast.success(
        'Refund processed',
        `Refunded ${formatPaisa(res.refund.refund_amount_paisa)} (${res.refund.refund_percentage}%)`,
      );
      setRefundTarget(null);
    },
    onError: (err) => {
      invalidateAll();
      toast.error('Refund denied', extractApiErrorMessage(err));
      setRefundTarget(null);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (bookingId) => bookingsService.cancelPending(bookingId),
    onSuccess: () => {
      invalidateAll();
      toast.info('Reservation cancelled', 'Held seats have been released back to the box office.');
      setCancelTarget(null);
    },
    onError: (err) => {
      invalidateAll();
      toast.error('Unable to cancel', extractApiErrorMessage(err));
      setCancelTarget(null);
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C84B31] font-semibold">
            Customer Ledger
          </p>
          <h1 className="font-display text-4xl sm:text-5xl text-[#141311]">My Bookings</h1>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="booking-status-filter" className="text-xs text-stone-600 font-medium">
            Status:
          </label>
          <select
            id="booking-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-stone-300 bg-[#FFFDF9] text-sm"
          >
            <option value="">All Bookings</option>
            <option value="PENDING">Pending Payment</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="REFUNDED">Refunded</option>
            <option value="EXPIRED">Expired</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>
      </div>

      {isLoading ? (
        <LoadingState label="Loading your bookings..." />
      ) : isError ? (
        <ErrorState message={extractApiErrorMessage(error)} onRetry={refetch} />
      ) : data.bookings.length === 0 ? (
        <EmptyState
          title="No bookings yet"
          description="Browse upcoming concerts and reserve VIP or Regular seats."
          action={
            <Link
              to="/"
              className="inline-flex px-4 py-2 rounded-xl bg-[#C84B31] text-white text-sm font-semibold hover:bg-[#AE3D26]"
            >
              Browse Events
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {data.bookings.map((booking) => {
            const refundHint = getRefundEligibilityHint(
              booking.event_status,
              booking.event_starts_at,
            );

            return (
              <article
                key={booking.id}
                className="bg-[#FFFDF9] border border-stone-200/90 rounded-2xl p-6 shadow-xs space-y-4"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-semibold px-2.5 py-0.5 rounded bg-stone-100 border border-stone-200 text-[#141311]">
                        {booking.booking_reference}
                      </span>
                      <StatusBadge status={booking.status} />
                      {booking.status === 'PENDING' && (
                        <PendingCountdownBadge expiresAt={booking.expires_at} />
                      )}
                    </div>
                    <h2 className="font-display text-2xl sm:text-3xl text-[#141311] mt-2">
                      {booking.event_title}
                    </h2>
                    <p className="text-xs text-stone-600 mt-0.5">
                      {booking.event_venue} · {formatEventDate(booking.event_starts_at)}
                    </p>
                  </div>

                  <div className="text-left md:text-right">
                    <p className="text-[11px] font-mono uppercase tracking-wider text-stone-500">
                      {booking.status === 'CONFIRMED' ? 'Amount Paid' : 'Final Payable'}
                    </p>
                    <p className="font-mono text-2xl font-bold text-[#141311] tabular-nums">
                      {formatPaisa(booking.final_amount_paisa)}
                    </p>
                    {BigInt(booking.discount_paisa || 0) > 0n && (
                      <p className="text-xs font-mono text-emerald-700">
                        Discount: -{formatPaisa(booking.discount_paisa)}
                        {booking.promo_code ? ` (${booking.promo_code})` : ''}
                      </p>
                    )}
                  </div>
                </div>

                <div className="border-t border-stone-200 pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {(booking.items || []).map((item) => (
                    <div
                      key={item.id}
                      className="px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200/80 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#141311]">
                          {item.ticket_type_name}
                        </span>
                        <span className="ml-1.5 font-mono text-stone-500">({item.tier_type})</span>
                        <p className="font-mono text-stone-500 mt-0.5">
                          Qty {item.quantity} × {formatPaisa(item.unit_price_paisa)}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-[#141311]">
                        {formatPaisa(item.final_amount_paisa)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-stone-500 font-mono">
                    {booking.status === 'PENDING' && (
                      <span>Expires at: {formatEventDate(booking.expires_at)}</span>
                    )}
                    {booking.status === 'CONFIRMED' && (
                      <span className={refundHint.eligible ? 'text-emerald-700' : 'text-stone-500'}>
                        {refundHint.text}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedBookingId(booking.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-100 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Details
                    </button>

                    {booking.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setCancelTarget(booking)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel Hold
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayTarget(booking)}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#C84B31] text-white text-xs font-semibold hover:bg-[#AE3D26] cursor-pointer"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          Simulate Payment
                        </button>
                      </>
                    )}

                    {booking.status === 'CONFIRMED' && (
                      <button
                        type="button"
                        disabled={!refundHint.eligible}
                        onClick={() => setRefundTarget(booking)}
                        title={refundHint.text}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-stone-300 text-xs font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-40 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Request Refund ({refundHint.percent}%)
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Booking Details Modal */}
      {selectedBookingId && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
        >
          <div className="bg-[#FFFDF9] border border-stone-200 rounded-2xl max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <h3 className="font-display text-3xl text-[#141311]">Booking Ledger</h3>
              <button
                type="button"
                onClick={() => setSelectedBookingId(null)}
                className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-stone-300 hover:bg-stone-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            {detailQuery.isLoading ? (
              <LoadingState label="Loading ledger..." />
            ) : detailQuery.isError ? (
              <ErrorState message={extractApiErrorMessage(detailQuery.error)} />
            ) : detailQuery.data ? (
              <div className="mt-4 space-y-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold">
                    {detailQuery.data.booking_reference}
                  </span>
                  <StatusBadge status={detailQuery.data.status} />
                </div>

                <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-1 text-xs font-mono">
                  <div className="flex justify-between">
                    <span>Subtotal:</span>
                    <span>{formatPaisa(detailQuery.data.subtotal_paisa)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount:</span>
                    <span>-{formatPaisa(detailQuery.data.discount_paisa)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-[#141311] pt-1 border-t border-stone-200">
                    <span>Final Payable:</span>
                    <span>{formatPaisa(detailQuery.data.final_amount_paisa)}</span>
                  </div>
                </div>

                {detailQuery.data.payments?.length > 0 && (
                  <div>
                    <p className="text-xs font-mono uppercase tracking-wider text-stone-500 mb-2">
                      Payment Records
                    </p>
                    {detailQuery.data.payments.map((p) => (
                      <div
                        key={p.id}
                        className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 text-xs font-mono space-y-1"
                      >
                        <div className="flex justify-between font-semibold">
                          <span>{p.payment_reference}</span>
                          <StatusBadge status={p.status} />
                        </div>
                        <div className="flex justify-between text-stone-600">
                          <span>Paid: {formatPaisa(p.amount_paisa)}</span>
                          <span>Platform fee (10%): {formatPaisa(p.platform_fee_paisa)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {detailQuery.data.refunds?.length > 0 && (
                  <div>
                    <p className="text-xs font-mono uppercase tracking-wider text-stone-500 mb-2">
                      Refund Records
                    </p>
                    {detailQuery.data.refunds.map((r) => (
                      <div
                        key={r.id}
                        className="p-3 rounded-xl border border-sky-200 bg-sky-50/60 text-xs font-mono space-y-1"
                      >
                        <div className="flex justify-between font-semibold">
                          <span>{r.refund_reference}</span>
                          <StatusBadge status={`${r.refund_percentage}%`} />
                        </div>
                        <div className="flex justify-between text-stone-700">
                          <span>Refunded: {formatPaisa(r.refund_amount_paisa)}</span>
                          <span>Reason: {r.reason}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Payment Confirmation Dialog */}
      {payTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
        >
          <div className="bg-[#FFFDF9] border border-stone-200 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="font-display text-3xl text-[#141311]">Simulate Payment</h3>
            <p className="text-sm text-stone-600">
              Complete payment of{' '}
              <strong className="font-mono text-[#141311]">
                {formatPaisa(payTarget.final_amount_paisa)}
              </strong>{' '}
              for booking <span className="font-mono">{payTarget.booking_reference}</span>.
            </p>
            <div>
              <label htmlFor="pay-method" className="block text-xs font-semibold uppercase tracking-wider text-stone-700 mb-1.5">
                Payment Method
              </label>
              <select
                id="pay-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm"
              >
                <option value="CARD">Card (Simulated)</option>
                <option value="WALLET">Mobile Wallet (Simulated)</option>
                <option value="BANK_TRANSFER">Bank Transfer (Simulated)</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                disabled={payMutation.isPending}
                className="px-4 py-2 rounded-xl border border-stone-300 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={payMutation.isPending}
                onClick={() =>
                  payMutation.mutate({ bookingId: payTarget.id, method: paymentMethod })
                }
                className="px-4 py-2 rounded-xl bg-[#C84B31] text-white text-sm font-semibold hover:bg-[#AE3D26] disabled:opacity-60 cursor-pointer"
              >
                {payMutation.isPending ? 'Processing...' : 'Confirm & Pay'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(refundTarget)}
        title="Request Booking Refund?"
        description={
          refundTarget
            ? `Refunding ${refundTarget.booking_reference} will void your tickets and release seats back to inventory under the refund policy (${getRefundEligibilityHint(refundTarget.event_status, refundTarget.event_starts_at).text}).`
            : ''
        }
        confirmLabel="Confirm Refund"
        variant="danger"
        isBusy={refundMutation.isPending}
        onCancel={() => setRefundTarget(null)}
        onConfirm={() => refundMutation.mutate(refundTarget.id)}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel Pending Reservation?"
        description={
          cancelTarget
            ? `Cancelling ${cancelTarget.booking_reference} immediately releases your held seats and restores any reserved promo code usage.`
            : ''
        }
        confirmLabel="Release Seats"
        variant="danger"
        isBusy={cancelMutation.isPending}
        onCancel={() => setCancelTarget(null)}
        onConfirm={() => cancelMutation.mutate(cancelTarget.id)}
      />
    </div>
  );
}
