import { withTransaction } from '../../database/pool.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableError,
} from '../../utils/errors.js';
import {
  listTicketTypesByEventId,
  listTicketTypesByEventIds,
} from '../ticketTypes/ticketTypes.repo.js';
import {
  findActiveBookingsForEventForUpdate,
  findBookingItems,
  releaseTicketTypeReservedInventory,
  updateBookingStatus,
} from '../bookings/bookings.repo.js';
import { executeRefundInsideTransaction } from '../payments/payments.service.js';
import { releaseReservedPromoUsage } from '../promos/promos.repo.js';
import {
  createEvent,
  findEventById,
  findEventByIdForUpdate,
  findEvents,
  getEventInventorySummary,
  updateEventFields,
  updateEventStatus,
} from './events.repo.js';

export function assertCanManageEvent(event, user) {
  if (!user) {
    throw new ForbiddenError('Authentication is required to manage events');
  }
  if (user.role !== 'ADMIN' && event.organizer_id !== user.id) {
    throw new ForbiddenError('You are not authorized to manage another organizer\'s event');
  }
}

export function assertCanViewEvent(event, user) {
  if (event.status === 'PUBLISHED') {
    return;
  }
  if (user && (user.role === 'ADMIN' || event.organizer_id === user.id)) {
    return;
  }
  throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
}

function attachTicketTypes(events, ticketTypes) {
  const byEvent = new Map();
  for (const tt of ticketTypes) {
    if (!byEvent.has(tt.event_id)) {
      byEvent.set(tt.event_id, []);
    }
    byEvent.get(tt.event_id).push(tt);
  }
  return events.map((event) => ({
    ...event,
    ticket_types: byEvent.get(event.id) ?? [],
  }));
}

export async function createNewEvent(user, payload) {
  const event = await createEvent({
    organizerId: user.id,
    title: payload.title,
    description: payload.description ?? '',
    venue: payload.venue,
    startsAt: payload.startsAt,
    totalCapacity: payload.totalCapacity,
  });

  const hydrated = await findEventById(event.id);
  return { ...hydrated, ticket_types: [] };
}

export async function updateExistingEvent(eventId, user, payload) {
  return withTransaction(async (client) => {
    const event = await findEventByIdForUpdate(client, eventId);
    if (!event) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }

    assertCanManageEvent(event, user);

    if (event.status === 'CANCELLED' || event.status === 'COMPLETED') {
      throw new ConflictError(
        `Cannot modify an event with status ${event.status}`,
        'EVENT_IMMUTABLE_STATUS',
      );
    }

    if (payload.totalCapacity !== undefined) {
      const summary = await getEventInventorySummary(client, eventId);
      if (payload.totalCapacity < summary.allocated_capacity) {
        throw new UnprocessableError(
          `totalCapacity (${payload.totalCapacity}) cannot be less than allocated ticket type capacities (${summary.allocated_capacity})`,
          'CAPACITY_BELOW_ALLOCATED',
        );
      }
      if (payload.totalCapacity < summary.committed_quantity) {
        throw new UnprocessableError(
          `totalCapacity (${payload.totalCapacity}) cannot be less than reserved + sold tickets (${summary.committed_quantity})`,
          'CAPACITY_BELOW_COMMITTED',
        );
      }
    }

    await updateEventFields(client, eventId, payload);
    const updated = await findEventById(eventId, client);
    const ticketTypes = await listTicketTypesByEventId(eventId, client);
    return { ...updated, ticket_types: ticketTypes };
  });
}

export async function getEventDetails(eventId, user) {
  const event = await findEventById(eventId);
  if (!event) {
    throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
  }

  assertCanViewEvent(event, user);
  const ticketTypes = await listTicketTypesByEventId(eventId);
  return { ...event, ticket_types: ticketTypes };
}

export async function listPublishedEvents(filters) {
  const { rows, total } = await findEvents({
    ...filters,
    status: 'PUBLISHED',
  });
  const ticketTypes = await listTicketTypesByEventIds(rows.map((e) => e.id));
  const items = attachTicketTypes(rows, ticketTypes);

  return {
    items,
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit) || 0,
    },
  };
}

export async function listOrganizerEvents(user, filters) {
  const { rows, total } = await findEvents({
    status: filters.status,
    search: filters.search,
    organizerId: user.id,
    page: filters.page,
    limit: filters.limit,
    sortBy: 'created_at',
    sortOrder: 'desc',
  });
  const ticketTypes = await listTicketTypesByEventIds(rows.map((e) => e.id));
  const items = attachTicketTypes(rows, ticketTypes);

  return {
    items,
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit) || 0,
    },
  };
}

export async function listAllEventsForAdmin(filters) {
  const { rows, total } = await findEvents({
    status: filters.status,
    search: filters.search,
    organizerId: filters.organizerId,
    page: filters.page,
    limit: filters.limit,
    sortBy: 'created_at',
    sortOrder: 'desc',
  });
  const ticketTypes = await listTicketTypesByEventIds(rows.map((e) => e.id));
  const items = attachTicketTypes(rows, ticketTypes);

  return {
    items,
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit) || 0,
    },
  };
}

export async function publishEvent(eventId, user) {
  return withTransaction(async (client) => {
    const event = await findEventByIdForUpdate(client, eventId);
    if (!event) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }

    assertCanManageEvent(event, user);

    if (event.status !== 'DRAFT') {
      throw new ConflictError(
        `Only DRAFT events can be published (current status: ${event.status})`,
        'INVALID_EVENT_TRANSITION',
      );
    }

    if (new Date(event.starts_at).getTime() <= Date.now()) {
      throw new UnprocessableError(
        'Cannot publish an event whose start time is in the past',
        'EVENT_IN_PAST',
      );
    }

    const summary = await getEventInventorySummary(client, eventId);
    if (summary.tier_count < 1) {
      throw new UnprocessableError(
        'At least one ticket type must be configured before publishing an event',
        'NO_TICKET_TYPES',
      );
    }

    await updateEventStatus(client, eventId, { status: 'PUBLISHED' });
    const updated = await findEventById(eventId, client);
    const ticketTypes = await listTicketTypesByEventId(eventId, client);
    return { ...updated, ticket_types: ticketTypes };
  });
}

export async function cancelEvent(eventId, user) {
  return withTransaction(async (client) => {
    const event = await findEventByIdForUpdate(client, eventId);
    if (!event) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }

    assertCanManageEvent(event, user);

    if (event.status !== 'DRAFT' && event.status !== 'PUBLISHED') {
      throw new ConflictError(
        `Cannot cancel an event with status ${event.status}`,
        'INVALID_EVENT_TRANSITION',
      );
    }

    const cancelledAt = new Date().toISOString();
    const updatedEvent = await updateEventStatus(client, eventId, {
      status: 'CANCELLED',
      cancelledAt,
    });

    // Atomically reconcile all active bookings for this event in deterministic ID order
    const activeBookings = await findActiveBookingsForEventForUpdate(client, eventId);
    let cancelledPendingCount = 0;
    let refundedConfirmedCount = 0;

    for (const booking of activeBookings) {
      if (booking.status === 'PENDING') {
        const items = await findBookingItems(booking.id, client);
        for (const item of items) {
          await releaseTicketTypeReservedInventory(client, {
            ticketTypeId: item.ticket_type_id,
            quantity: item.quantity,
          });
        }
        await releaseReservedPromoUsage(client, booking.id);
        await updateBookingStatus(client, booking.id, {
          status: 'CANCELLED',
          cancelledAt,
        });
        cancelledPendingCount += 1;
      } else if (booking.status === 'CONFIRMED') {
        await executeRefundInsideTransaction(client, {
          booking,
          event: updatedEvent,
          idempotencyKey: `event-cancel-${booking.id}`,
          reasonOverride: 'EVENT_CANCELLED',
        });
        refundedConfirmedCount += 1;
      }
    }

    const hydrated = await findEventById(eventId, client);
    const ticketTypes = await listTicketTypesByEventId(eventId, client);
    return {
      ...hydrated,
      ticket_types: ticketTypes,
      reconciliation: {
        cancelledPendingCount,
        refundedConfirmedCount,
      },
    };
  });
}

export async function completeEvent(eventId, user) {
  return withTransaction(async (client) => {
    const event = await findEventByIdForUpdate(client, eventId);
    if (!event) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }

    assertCanManageEvent(event, user);

    if (event.status !== 'PUBLISHED') {
      throw new ConflictError(
        `Only PUBLISHED events can be marked COMPLETED (current status: ${event.status})`,
        'INVALID_EVENT_TRANSITION',
      );
    }

    await updateEventStatus(client, eventId, { status: 'COMPLETED' });
    const updated = await findEventById(eventId, client);
    const ticketTypes = await listTicketTypesByEventId(eventId, client);
    return { ...updated, ticket_types: ticketTypes };
  });
}
