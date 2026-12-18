import { apiClient } from './apiClient.js';

export const bookingsService = {
  async create(payload, idempotencyKey) {
    const headers = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {};
    const { data } = await apiClient.post('/bookings', payload, { headers });
    return data.data;
  },
  async listMy(params = {}) {
    const cleanParams = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null),
    );
    const { data } = await apiClient.get('/bookings/my', { params: cleanParams });
    return { bookings: data.data.bookings, meta: data.meta };
  },
  async getById(bookingId) {
    const { data } = await apiClient.get(`/bookings/${bookingId}`);
    return data.data.booking;
  },
  async cancelPending(bookingId) {
    const { data } = await apiClient.post(`/bookings/${bookingId}/cancel`);
    return data.data.booking;
  },
  async pay(bookingId, { paymentMethod = 'CARD', idempotencyKey } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {};
    const { data } = await apiClient.post(
      `/bookings/${bookingId}/pay`,
      { paymentMethod },
      { headers },
    );
    return data.data;
  },
  async refund(bookingId, { reason = 'CUSTOMER_REQUEST', idempotencyKey } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {};
    const { data } = await apiClient.post(
      `/bookings/${bookingId}/refund`,
      { reason },
      { headers },
    );
    return data.data;
  },
};
