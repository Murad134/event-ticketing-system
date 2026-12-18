import { NotFoundError } from '../../utils/errors.js';
import { calculateOrganizerNetEarnings, toPaisaBigInt } from '../../utils/money.js';
import { findEventById } from '../events/events.repo.js';
import { assertCanManageEvent } from '../events/events.service.js';
import { listTicketTypesByEventId } from '../ticketTypes/ticketTypes.repo.js';
import { getEventFinancialAggregates } from './reports.repo.js';

export async function getEventSummaryReport(eventId, user) {
  const event = await findEventById(eventId);
  if (!event) {
    throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
  }

  assertCanManageEvent(event, user);

  const ticketTypes = await listTicketTypesByEventId(eventId);
  const agg = await getEventFinancialAggregates(eventId);

  const grossPaymentsPaisa = toPaisaBigInt(agg.gross_payments_paisa);
  const platformFeesPaisa = toPaisaBigInt(agg.platform_fees_paisa);
  const refundsPaisa = toPaisaBigInt(agg.refunds_paisa);
  const reversedPlatformFeesPaisa = toPaisaBigInt(agg.reversed_platform_fees_paisa);

  const netOrganizerEarningsPaisa = calculateOrganizerNetEarnings({
    grossPaymentsPaisa,
    platformFeesPaisa,
    refundsPaisa,
    reversedPlatformFeesPaisa,
  });

  const ticketSummary = ticketTypes.reduce(
    (acc, tt) => ({
      totalCapacity: acc.totalCapacity + tt.capacity,
      totalReserved: acc.totalReserved + tt.reserved_quantity,
      totalSold: acc.totalSold + tt.sold_quantity,
      totalAvailable: acc.totalAvailable + tt.available_quantity,
    }),
    { totalCapacity: 0, totalReserved: 0, totalSold: 0, totalAvailable: 0 },
  );

  return {
    event: {
      id: event.id,
      title: event.title,
      status: event.status,
      starts_at: event.starts_at,
      total_capacity: event.total_capacity,
    },
    tickets: {
      ...ticketSummary,
      byTier: ticketTypes,
    },
    financials: {
      successfulPaymentsCount: agg.successful_payments_count,
      refundsCount: agg.refunds_count,
      grossPaymentsPaisa: grossPaymentsPaisa.toString(),
      platformFeesPaisa: platformFeesPaisa.toString(),
      refundsPaisa: refundsPaisa.toString(),
      reversedPlatformFeesPaisa: reversedPlatformFeesPaisa.toString(),
      netOrganizerEarningsPaisa: netOrganizerEarningsPaisa.toString(),
    },
  };
}
