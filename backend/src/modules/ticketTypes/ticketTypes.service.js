import { withTransaction } from '../../database/pool.js';
import {
  ConflictError,
  NotFoundError,
  UnprocessableError,
} from '../../utils/errors.js';
import { findEventById, findEventByIdForUpdate } from '../events/events.repo.js';
import { assertCanManageEvent, assertCanViewEvent } from '../events/events.service.js';
import {
  createTicketTypeRecord,
  findTicketTypeByEventAndTier,
  findTicketTypeByIdForUpdate,
  getSumOfOtherTicketCapacities,
  listTicketTypesByEventId,
  updateTicketTypeRecord,
} from './ticketTypes.repo.js';

export async function getTicketTypesForEvent(eventId, user) {
  const event = await findEventById(eventId);
  if (!event) {
    throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
  }

  assertCanViewEvent(event, user);
  return listTicketTypesByEventId(eventId);
}

export async function createTicketType(eventId, user, payload) {
  return withTransaction(async (client) => {
    const event = await findEventByIdForUpdate(client, eventId);
    if (!event) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }

    assertCanManageEvent(event, user);

    if (event.status === 'CANCELLED' || event.status === 'COMPLETED') {
      throw new ConflictError(
        `Cannot add ticket types to a ${event.status} event`,
        'EVENT_IMMUTABLE_STATUS',
      );
    }

    const existingTier = await findTicketTypeByEventAndTier(client, eventId, payload.tierType);
    if (existingTier) {
      throw new ConflictError(
        `Ticket type ${payload.tierType} already exists for this event`,
        'DUPLICATE_TICKET_TYPE',
      );
    }

    const allocatedCapacity = await getSumOfOtherTicketCapacities(client, eventId);
    if (allocatedCapacity + payload.capacity > event.total_capacity) {
      const remaining = Math.max(0, event.total_capacity - allocatedCapacity);
      throw new UnprocessableError(
        `Ticket type capacity (${payload.capacity}) exceeds remaining event capacity (${remaining} of ${event.total_capacity})`,
        'CAPACITY_EXCEEDED',
      );
    }

    return createTicketTypeRecord(client, {
      eventId,
      tierType: payload.tierType,
      name: payload.name,
      pricePaisa: payload.pricePaisa,
      capacity: payload.capacity,
    });
  });
}

export async function updateTicketType(eventId, ticketTypeId, user, payload) {
  return withTransaction(async (client) => {
    const event = await findEventByIdForUpdate(client, eventId);
    if (!event) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }

    assertCanManageEvent(event, user);

    if (event.status === 'CANCELLED' || event.status === 'COMPLETED') {
      throw new ConflictError(
        `Cannot modify ticket types on a ${event.status} event`,
        'EVENT_IMMUTABLE_STATUS',
      );
    }

    const ticketType = await findTicketTypeByIdForUpdate(client, eventId, ticketTypeId);
    if (!ticketType) {
      throw new NotFoundError('Ticket type not found for this event', 'TICKET_TYPE_NOT_FOUND');
    }

    if (payload.capacity !== undefined) {
      const committedQuantity = ticketType.reserved_quantity + ticketType.sold_quantity;
      if (payload.capacity < committedQuantity) {
        throw new UnprocessableError(
          `Capacity (${payload.capacity}) cannot be reduced below reserved + sold quantity (${committedQuantity})`,
          'CAPACITY_BELOW_COMMITTED',
        );
      }

      const otherCapacities = await getSumOfOtherTicketCapacities(client, eventId, ticketTypeId);
      if (otherCapacities + payload.capacity > event.total_capacity) {
        const maxAllowed = Math.max(0, event.total_capacity - otherCapacities);
        throw new UnprocessableError(
          `Updated capacity (${payload.capacity}) exceeds event total capacity (${event.total_capacity}). Max allowed: ${maxAllowed}`,
          'CAPACITY_EXCEEDED',
        );
      }
    }

    return updateTicketTypeRecord(client, {
      eventId,
      ticketTypeId,
      fields: payload,
    });
  });
}
