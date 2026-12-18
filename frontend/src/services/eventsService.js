import { apiClient } from './apiClient.js';

export const eventsService = {
  async listPublished(params = {}) {
    const cleanParams = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null),
    );
    const { data } = await apiClient.get('/events', { params: cleanParams });
    return { events: data.data.events, meta: data.meta };
  },
  async getById(eventId) {
    const { data } = await apiClient.get(`/events/${eventId}`);
    return data.data.event;
  },
  async listMyEvents(params = {}) {
    const { data } = await apiClient.get('/events/my', { params });
    return { events: data.data.events, meta: data.meta };
  },
  async listAllAdminEvents(params = {}) {
    const { data } = await apiClient.get('/events/admin/all', { params });
    return { events: data.data.events, meta: data.meta };
  },
  async createEvent(payload) {
    const { data } = await apiClient.post('/events', payload);
    return data.data.event;
  },
  async createTicketType(eventId, payload) {
    const { data } = await apiClient.post(`/events/${eventId}/ticket-types`, payload);
    return data.data.ticketType;
  },
  async publishEvent(eventId) {
    const { data } = await apiClient.post(`/events/${eventId}/publish`);
    return data.data.event;
  },
  async cancelEvent(eventId) {
    const { data } = await apiClient.post(`/events/${eventId}/cancel`);
    return data.data.event;
  },
  async completeEvent(eventId) {
    const { data } = await apiClient.post(`/events/${eventId}/complete`);
    return data.data.event;
  },
};
