import { apiClient } from './apiClient.js';

export const promosService = {
  async validate(payload) {
    const { data } = await apiClient.post('/promos/validate', payload);
    return data.data;
  },
  async list(params = {}) {
    const { data } = await apiClient.get('/promos', { params });
    return { promos: data.data.promos, meta: data.meta };
  },
  async create(payload) {
    const { data } = await apiClient.post('/promos', payload);
    return data.data.promo;
  },
  async setStatus(promoId, isActive) {
    const { data } = await apiClient.patch(`/promos/${promoId}/status`, { isActive });
    return data.data.promo;
  },
};
