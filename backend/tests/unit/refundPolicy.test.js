import {
  calculateRefundFinancials,
  evaluateRefundPolicy,
} from '../../src/modules/payments/refund.policy.js';
import {
  calculateOrganizerNetEarnings,
  calculatePlatformFee,
} from '../../src/utils/money.js';

describe('Refund Policy & Financial Math (Unit Tests)', () => {
  const HOUR_MS = 60 * 60 * 1000;
  const baseNow = new Date('2026-12-20T12:00:00.000Z');

  test('evaluateRefundPolicy enforces exact 48h and 24h boundaries and cancelled events', () => {
    // Exactly 48 hours -> 100%
    expect(
      evaluateRefundPolicy({
        eventStatus: 'PUBLISHED',
        startsAt: new Date(baseNow.getTime() + 48 * HOUR_MS),
        now: baseNow,
      }),
    ).toEqual({
      eligible: true,
      refundPercentage: 100,
      policyReason: 'AT_LEAST_48_HOURS',
    });

    // 47h 59m 59s -> 50%
    expect(
      evaluateRefundPolicy({
        eventStatus: 'PUBLISHED',
        startsAt: new Date(baseNow.getTime() + 48 * HOUR_MS - 1000),
        now: baseNow,
      }),
    ).toEqual({
      eligible: true,
      refundPercentage: 50,
      policyReason: 'BETWEEN_24_AND_48_HOURS',
    });

    // Exactly 24 hours -> 50%
    expect(
      evaluateRefundPolicy({
        eventStatus: 'PUBLISHED',
        startsAt: new Date(baseNow.getTime() + 24 * HOUR_MS),
        now: baseNow,
      }),
    ).toEqual({
      eligible: true,
      refundPercentage: 50,
      policyReason: 'BETWEEN_24_AND_48_HOURS',
    });

    // 23h 59m 59s -> 0% (ineligible)
    expect(
      evaluateRefundPolicy({
        eventStatus: 'PUBLISHED',
        startsAt: new Date(baseNow.getTime() + 24 * HOUR_MS - 1000),
        now: baseNow,
      }),
    ).toEqual({
      eligible: false,
      refundPercentage: 0,
      policyReason: 'LESS_THAN_24_HOURS',
    });

    // Cancelled event even 1 hour before start -> 100%
    expect(
      evaluateRefundPolicy({
        eventStatus: 'CANCELLED',
        startsAt: new Date(baseNow.getTime() + HOUR_MS),
        now: baseNow,
      }),
    ).toEqual({
      eligible: true,
      refundPercentage: 100,
      policyReason: 'EVENT_CANCELLED',
    });
  });

  test('calculateRefundFinancials & net organizer earnings match ৳900 (90,000 paisa) example', () => {
    const paymentPaisa = 90000n; // ৳900.00
    const platformFeePaisa = calculatePlatformFee(paymentPaisa, 10); // 9000n (৳90.00)
    expect(platformFeePaisa).toBe(9000n);

    const { refundAmountPaisa, reversedPlatformFeePaisa } = calculateRefundFinancials({
      paymentAmountPaisa: paymentPaisa,
      platformFeePaisa,
      refundPercentage: 50,
      feePercent: 10,
    });

    expect(refundAmountPaisa).toBe(45000n); // ৳450.00
    expect(reversedPlatformFeePaisa).toBe(4500n); // ৳45.00

    const net = calculateOrganizerNetEarnings({
      grossPaymentsPaisa: paymentPaisa,
      platformFeesPaisa: platformFeePaisa,
      refundsPaisa: refundAmountPaisa,
      reversedPlatformFeesPaisa: reversedPlatformFeePaisa,
    });
    expect(net).toBe(40500n); // ৳405.00
  });
});
