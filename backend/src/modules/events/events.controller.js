import { sendCreated, sendSuccess } from '../../utils/response.js';
import {
  cancelEvent,
  completeEvent,
  createNewEvent,
  getEventDetails,
  listAllEventsForAdmin,
  listOrganizerEvents,
  listPublishedEvents,
  publishEvent,
  updateExistingEvent,
} from './events.service.js';

export async function createEventHandler(req, res, next) {
  try {
    const event = await createNewEvent(req.user, req.body);
    return sendCreated(res, {
      message: 'Event created successfully',
      data: { event },
    });
  } catch (err) {
    return next(err);
  }
}

export async function updateEventHandler(req, res, next) {
  try {
    const event = await updateExistingEvent(req.params.id, req.user, req.body);
    return sendSuccess(res, {
      message: 'Event updated successfully',
      data: { event },
    });
  } catch (err) {
    return next(err);
  }
}

export async function getEventHandler(req, res, next) {
  try {
    const event = await getEventDetails(req.params.id, req.user ?? null);
    return sendSuccess(res, {
      message: 'Event fetched successfully',
      data: { event },
    });
  } catch (err) {
    return next(err);
  }
}

export async function listPublishedEventsHandler(req, res, next) {
  try {
    const result = await listPublishedEvents(req.query);
    return sendSuccess(res, {
      message: 'Published events fetched successfully',
      data: { events: result.items },
      meta: result.meta,
    });
  } catch (err) {
    return next(err);
  }
}

export async function listMyEventsHandler(req, res, next) {
  try {
    const result = await listOrganizerEvents(req.user, req.query);
    return sendSuccess(res, {
      message: 'Organizer events fetched successfully',
      data: { events: result.items },
      meta: result.meta,
    });
  } catch (err) {
    return next(err);
  }
}

export async function listAdminEventsHandler(req, res, next) {
  try {
    const result = await listAllEventsForAdmin(req.query);
    return sendSuccess(res, {
      message: 'All events fetched successfully',
      data: { events: result.items },
      meta: result.meta,
    });
  } catch (err) {
    return next(err);
  }
}

export async function publishEventHandler(req, res, next) {
  try {
    const event = await publishEvent(req.params.id, req.user);
    return sendSuccess(res, {
      message: 'Event published successfully',
      data: { event },
    });
  } catch (err) {
    return next(err);
  }
}

export async function cancelEventHandler(req, res, next) {
  try {
    const event = await cancelEvent(req.params.id, req.user);
    return sendSuccess(res, {
      message: 'Event cancelled successfully',
      data: { event },
    });
  } catch (err) {
    return next(err);
  }
}

export async function completeEventHandler(req, res, next) {
  try {
    const event = await completeEvent(req.params.id, req.user);
    return sendSuccess(res, {
      message: 'Event marked as completed',
      data: { event },
    });
  } catch (err) {
    return next(err);
  }
}
