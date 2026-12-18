import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableError,
} from '../../utils/errors.js';
import { calculatePromoDiscount, toPaisaBigInt } from '../../utils/money.js';
import { findEventById } from '../events/events.repo.js';
import { assertCanManageEvent } from '../events/events.service.js';
import {
  countUserPromoUsages,
  createPromoCode,
  findPromoByCode,
  findPromoByCodeForUpdate,
  findPromoById,
  incrementPromoUsedCountAtomic,
  listPromos,
  updatePromoActiveStatus,
} from './promos.repo.js';

function assertPromoRules({ promo, eventId, subtotalPaisa, userUses }) {
  if (!promo) {
    throw new NotFoundError('Promo code not found', 'PROMO_NOT_FOUND');
  }
  if (!promo.is_active) {
    throw new UnprocessableError('Promo code is inactive', 'PROMO_INACTIVE');
  }

  const nowMs = new Date(promo.db_now ?? Date.now()).getTime();
  const fromMs = new Date(promo.valid_from).getTime();
  const untilMs = new Date(promo.valid_until).getTime();

  if (nowMs < fromMs) {
    throw new UnprocessableError('Promo code is not active yet', 'PROMO_NOT_STARTED');
  }
  if (nowMs > untilMs) {
    throw new UnprocessableError('Promo code has expired', 'PROMO_EXPIRED');
  }

  if (promo.event_id && promo.event_id !== eventId) {
    throw new UnprocessableError('Promo code does not apply to this event', 'PROMO_EVENT_MISMATCH');
  }

  const subtotal = toPaisaBigInt(subtotalPaisa);
  const minPurchase = toPaisaBigInt(promo.min_purchase_paisa);
  if (subtotal < minPurchase) {
    throw new UnprocessableError(
      `Minimum purchase of ${minPurchase.toString()} paisa is required for this promo code`,
      'PROMO_MIN_PURCHASE_NOT_MET',
    );
  }

  if (promo.used_count >= promo.max_uses) {
    throw new ConflictError('Promo code global usage limit has been reached', 'PROMO_GLOBAL_LIMIT_REACHED');
  }

  if (userUses >= promo.max_uses_per_user) {
    throw new UnprocessableError(
      'You have reached the usage limit for this promo code',
      'PROMO_USER_LIMIT_REACHED',
    );
  }
}

export async function createPromo(user, payload) {
  if (payload.eventId) {
    const event = await findEventById(payload.eventId);
    if (!event) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }
    assertCanManageEvent(event, user);
  } else if (user.role !== 'ADMIN') {
    throw new ForbiddenError('Only ADMIN can create global promo codes without an eventId');
  }

  const existing = await findPromoByCode(payload.code);
  if (existing) {
    throw new ConflictError(`Promo code ${payload.code} already exists`, 'DUPLICATE_PROMO_CODE');
  }

  return createPromoCode({
    ...payload,
    createdBy: user.id,
  });
}

export async function listManagedPromos(user, filters) {
  const { rows, total } = await listPromos({
    organizerId: user.role === 'ADMIN' ? null : user.id,
    eventId: filters.eventId ?? null,
    isActive: filters.isActive,
    page: filters.page,
    limit: filters.limit,
  });

  return {
    items: rows,
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit) || 0,
    },
  };
}

export async function setPromoStatus(promoId, user, isActive) {
  const promo = await findPromoById(promoId);
  if (!promo) {
    throw new NotFoundError('Promo code not found', 'PROMO_NOT_FOUND');
  }

  if (user.role !== 'ADMIN') {
    if (!promo.event_id) {
      throw new ForbiddenError('Only ADMIN can manage global promo codes');
    }
    const event = await findEventById(promo.event_id);
    assertCanManageEvent(event, user);
  }

  return updatePromoActiveStatus(promoId, isActive);
}

export async function previewPromoDiscount(user, { eventId, code, subtotalPaisa }) {
  const promo = await findPromoByCode(code);
  if (!promo) {
    throw new NotFoundError('Promo code not found', 'PROMO_NOT_FOUND');
  }

  // Non-mutating eligibility preview using database query
  const { query } = await import('../../database/pool.js');
  const countRes = await query(
    `SELECT COUNT(*)::int AS active_uses
     FROM promo_code_usages
     WHERE promo_code_id = $1 AND user_id = $2 AND status IN ('RESERVED', 'CONSUMED')`,
    [promo.id, user.id],
  );

  assertPromoRules({
    promo,
    eventId,
    subtotalPaisa,
    userUses: countRes.rows[0].active_uses,
  });

  const discountPaisa = calculatePromoDiscount({
    subtotalPaisa,
    discountType: promo.discount_type,
    discountValue: promo.discount_value,
  });

  const finalAmountPaisa = toPaisaBigInt(subtotalPaisa) - discountPaisa;

  return {
    promoCode: promo.code,
    discountType: promo.discount_type,
    discountValue: promo.discount_value,
    discountPaisa: discountPaisa.toString(),
    finalAmountPaisa: finalAmountPaisa.toString(),
  };
}

/**
 * Atomically validates and reserves 1 usage of a promo code inside an active transaction.
 */
export async function reservePromoInTransaction(client, { code, eventId, userId, subtotalPaisa }) {
  const promo = await findPromoByCodeForUpdate(client, code);
  if (!promo) {
    throw new NotFoundError('Promo code not found', 'PROMO_NOT_FOUND');
  }

  const userUses = await countUserPromoUsages(client, {
    promoCodeId: promo.id,
    userId,
  });

  assertPromoRules({
    promo,
    eventId,
    subtotalPaisa,
    userUses,
  });

  const updatedPromo = await incrementPromoUsedCountAtomic(client, promo.id);
  if (!updatedPromo) {
    throw new ConflictError(
      'Promo code global usage limit has been reached',
      'PROMO_GLOBAL_LIMIT_REACHED',
    );
  }

  const discountPaisa = calculatePromoDiscount({
    subtotalPaisa,
    discountType: promo.discount_type,
    discountValue: promo.discount_value,
  });

  return {
    promo: updatedPromo,
    discountPaisa,
  };
}
