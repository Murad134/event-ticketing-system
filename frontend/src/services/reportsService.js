import { apiClient } from './apiClient.js';

export const reportsService = {
  async getEventSummary(eventId) {
    const { data } = await apiClient.get(`/reports/events/${eventId}/summary`);
    return data.data;
  },
};
