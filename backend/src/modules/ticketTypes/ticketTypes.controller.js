import { sendCreated, sendSuccess } from '../../utils/response.js';
import {
  createTicketType,
  getTicketTypesForEvent,
  updateTicketType,
} from './ticketTypes.service.js';

export async function listTicketTypesHandler(req, res, next) {
  try {
    const ticketTypes = await getTicketTypesForEvent(req.params.eventId, req.user ?? null);
    return sendSuccess(res, {
      message: 'Ticket types fetched successfully',
      data: { ticketTypes },
    });
  } catch (err) {
    return next(err);
  }
}

export async function createTicketTypeHandler(req, res, next) {
  try {
    const ticketType = await createTicketType(req.params.eventId, req.user, req.body);
    return sendCreated(res, {
      message: 'Ticket type created successfully',
      data: { ticketType },
    });
  } catch (err) {
    return next(err);
  }
}

export async function updateTicketTypeHandler(req, res, next) {
  try {
    const ticketType = await updateTicketType(
      req.params.eventId,
      req.params.ticketTypeId,
      req.user,
      req.body,
    );
    return sendSuccess(res, {
      message: 'Ticket type updated successfully',
      data: { ticketType },
    });
  } catch (err) {
    return next(err);
  }
}
