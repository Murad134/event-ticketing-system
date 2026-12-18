import {
  calculateOrganizerNetEarnings,
  calculatePercentHalfUp,
  calculatePlatformFee,
  paisaToDisplayString,
  toPaisaBigInt,
} from '../../src/utils/money.js';

describe('money utilities (BIGINT paisa)', () => {
  test('toPaisaBigInt handles BigInt, safe integers, and numeric strings', () => {
    expect(toPaisaBigInt(250000)).toBe(250000n);
    expect(toPaisaBigInt('250000')).toBe(250000n);
    expect(toPaisaBigInt(250000n)).toBe(250000n);
    expect(() => toPaisaBigInt(12.34)).toThrow(RangeError);
    expect(() => toPaisaBigInt('abc')).toThrow(TypeError);
  });

  test('calculatePercentHalfUp performs deterministic half-up rounding', () => {
    expect(calculatePercentHalfUp(160000n, 10)).toBe(16000n);
    expect(calculatePercentHalfUp(1005n, 10)).toBe(101n);
    expect(calculatePercentHalfUp(1004n, 10)).toBe(100n);
    expect(calculatePercentHalfUp(1005n, 50)).toBe(503n);
  });

  test('calculatePlatformFee computes 10% platform fee in paisa', () => {
    expect(calculatePlatformFee(250000n)).toBe(25000n);
    expect(calculatePlatformFee('0')).toBe(0n);
  });

  test('calculateOrganizerNetEarnings follows Gross - Fees - Refunds + ReversedFees', () => {
    // 50% refund on 160,000 paisa payment
    const net = calculateOrganizerNetEarnings({
      grossPaymentsPaisa: '160000',
      platformFeesPaisa: '16000',
      refundsPaisa: '80000',
      reversedPlatformFeesPaisa: '8000',
    });
    expect(net).toBe(72000n);
  });

  test('paisaToDisplayString formats paisa accurately', () => {
    expect(paisaToDisplayString(250000n)).toBe('2500.00');
    expect(paisaToDisplayString(1005n)).toBe('10.05');
    expect(paisaToDisplayString(0n)).toBe('0.00');
  });
});
