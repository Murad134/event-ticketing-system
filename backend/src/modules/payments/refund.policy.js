import { env } from '../../config/env.js';
import { calculatePercentHalfUp, calculatePlatformFee, toPaisaBigInt } from '../../utils/money.js';

const HOUR_MS = 60 * 60 * 1000;

/**
 * Evaluates deterministic refund policy based on event status and time remaining before starts_at.
 * - Cancelled event: 100%
 * - >= 48 hours before starts_at: 100%
 * - >= 24 hours and < 48 hours before starts_at: 50%
 * - < 24 hours before starts_at: 0% (ineligible)
 */
export function evaluateRefundPolicy({ eventStatus, startsAt, now = new Date() }) {
  if (eventStatus === 'CANCELLED') {
    return {
      eligible: true,
      refundPercentage: 100,
      policyReason: 'EVENT_CANCELLED',
    };
  }

  const startsAtMs = new Date(startsAt).getTime();
  const nowMs = new Date(now).getTime();
  const diffMs = startsAtMs - nowMs;

  if (diffMs >= 48 * HOUR_MS) {
    return {
      eligible: true,
      refundPercentage: 100,
      policyReason: 'AT_LEAST_48_HOURS',
    };
  }

  if (diffMs >= 24 * HOUR_MS) {
    return {
      eligible: true,
      refundPercentage: 50,
      policyReason: 'BETWEEN_24_AND_48_HOURS',
    };
  }

  return {
    eligible: false,
    refundPercentage: 0,
    policyReason: 'LESS_THAN_24_HOURS',
  };
}

export function calculateRefundFinancials({
  paymentAmountPaisa,
  platformFeePaisa,
  refundPercentage,
  feePercent = env.PLATFORM_FEE_PERCENT,
}) {
  const paid = toPaisaBigInt(paymentAmountPaisa);
  const originalFee = toPaisaBigInt(platformFeePaisa);

  if (refundPercentage === 100) {
    return {
      refundAmountPaisa: paid,
      reversedPlatformFeePaisa: originalFee,
    };
  }

  if (refundPercentage === 50) {
    const refundAmountPaisa = calculatePercentHalfUp(paid, 50);
    const reversedPlatformFeePaisa = calculatePlatformFee(refundAmountPaisa, feePercent);
    return {
      refundAmountPaisa,
      reversedPlatformFeePaisa,
    };
  }

  return {
    refundAmountPaisa: 0n,
    reversedPlatformFeePaisa: 0n,
  };
}
