import { sendCreated, sendSuccess } from '../../utils/response.js';
import {
  createPromo,
  listManagedPromos,
  previewPromoDiscount,
  setPromoStatus,
} from './promos.service.js';

export async function createPromoHandler(req, res, next) {
  try {
    const promo = await createPromo(req.user, req.body);
    return sendCreated(res, {
      message: 'Promo code created successfully',
      data: { promo },
    });
  } catch (err) {
    return next(err);
  }
}

export async function listPromosHandler(req, res, next) {
  try {
    const result = await listManagedPromos(req.user, req.query);
    return sendSuccess(res, {
      message: 'Promo codes fetched successfully',
      data: { promos: result.items },
      meta: result.meta,
    });
  } catch (err) {
    return next(err);
  }
}

export async function validatePromoHandler(req, res, next) {
  try {
    const preview = await previewPromoDiscount(req.user, req.body);
    return sendSuccess(res, {
      message: 'Promo code is valid',
      data: preview,
    });
  } catch (err) {
    return next(err);
  }
}

export async function updatePromoStatusHandler(req, res, next) {
  try {
    const promo = await setPromoStatus(req.params.id, req.user, req.body.isActive);
    return sendSuccess(res, {
      message: 'Promo code status updated',
      data: { promo },
    });
  } catch (err) {
    return next(err);
  }
}
