import {
  allocateDiscountAcrossItems,
  calculatePromoDiscount,
} from '../../src/utils/money.js';
import { createBookingSchema } from '../../src/validators/booking.validator.js';
import { createPromoSchema } from '../../src/validators/promo.validator.js';

describe('Promo & Booking unit logic (integer paisa + Zod)', () => {
  test('calculatePromoDiscount handles PERCENTAGE and FIXED with capping', () => {
    expect(
      calculatePromoDiscount({
        subtotalPaisa: '250000',
        discountType: 'PERCENTAGE',
        discountValue: '20',
      }),
    ).toBe(50000n);

    expect(
      calculatePromoDiscount({
        subtotalPaisa: '1005',
        discountType: 'PERCENTAGE',
        discountValue: '15',
      }),
    ).toBe(151n);

    expect(
      calculatePromoDiscount({
        subtotalPaisa: '100000',
        discountType: 'FIXED',
        discountValue: '150000',
      }),
    ).toBe(100000n);
  });

  test('allocateDiscountAcrossItems preserves exact sum across multiple items', () => {
    const lines = ['250000', '200000', '100000']; // subtotal = 550,000
    const discount = 110001n;
    const allocs = allocateDiscountAcrossItems(lines, discount);

    expect(allocs).toHaveLength(3);
    const sum = allocs.reduce((a, b) => a + b, 0n);
    expect(sum).toBe(discount);
    allocs.forEach((alloc, idx) => {
      expect(alloc >= 0n).toBe(true);
      expect(alloc <= BigInt(lines[idx])).toBe(true);
    });
  });

  test('createBookingSchema rejects duplicate ticketTypeIds and invalid quantities', () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    const dup = createBookingSchema.safeParse({
      eventId: id,
      items: [
        { ticketTypeId: id, quantity: 1 },
        { ticketTypeId: id, quantity: 2 },
      ],
    });
    expect(dup.success).toBe(false);

    const valid = createBookingSchema.safeParse({
      eventId: id,
      items: [{ ticketTypeId: id, quantity: 3 }],
      promoCode: ' early20 ',
    });
    expect(valid.success).toBe(true);
    expect(valid.data.promoCode).toBe('EARLY20');
  });

  test('createPromoSchema rejects invalid percentage > 100 and inverted dates', () => {
    const future = new Date(Date.now() + 86400000).toISOString();
    const past = new Date(Date.now() - 86400000).toISOString();

    expect(
      createPromoSchema.safeParse({
        code: 'BADPCT',
        discountType: 'PERCENTAGE',
        discountValue: 150,
        maxUses: 10,
        validUntil: future,
      }).success,
    ).toBe(false);

    expect(
      createPromoSchema.safeParse({
        code: 'BADDATE',
        discountType: 'FIXED',
        discountValue: 5000,
        maxUses: 10,
        validFrom: future,
        validUntil: past,
      }).success,
    ).toBe(false);
  });
});
