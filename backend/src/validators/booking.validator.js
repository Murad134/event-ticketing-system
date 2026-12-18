import { z } from 'zod';

export const bookingIdParamSchema = z.object({
  id: z.string().uuid('Invalid booking ID'),
});

const bookingItemInputSchema = z.object({
  ticketTypeId: z.string().uuid('Invalid ticketTypeId'),
  quantity: z.coerce
    .number({ required_error: 'quantity is required' })
    .int('quantity must be an integer')
    .min(1, 'quantity must be at least 1')
    .max(20, 'Maximum 20 tickets per ticket type per booking'),
});

export const createBookingSchema = z
  .object({
    eventId: z.string().uuid('Invalid eventId'),
    items: z
      .array(bookingItemInputSchema)
      .min(1, 'At least one ticket item is required')
      .max(10, 'Too many ticket items in a single booking'),
    promoCode: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .transform((val) => val.toUpperCase())
      .optional(),
    idempotencyKey: z.string().trim().min(1).max(100).optional(),
  })
  .superRefine((data, ctx) => {
    const seen = new Set();
    data.items.forEach((item, index) => {
      if (seen.has(item.ticketTypeId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items', index, 'ticketTypeId'],
          message: 'Duplicate ticketTypeId in booking items; combine quantities instead',
        });
      }
      seen.add(item.ticketTypeId);
    });
  });

export const listMyBookingsQuerySchema = z.object({
  status: z.enum(['PENDING', 'CONFIRMED', 'EXPIRED', 'CANCELLED', 'REFUNDED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
