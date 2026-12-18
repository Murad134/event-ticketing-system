import { z } from 'zod';

export const bookingActionParamSchema = z.object({
  id: z.string().uuid('Invalid booking ID'),
});

export const payBookingSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(100).optional(),
  paymentMethod: z.enum(['CARD', 'WALLET', 'BANK_TRANSFER']).default('CARD'),
});

export const refundBookingSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(100).optional(),
  reason: z.enum(['CUSTOMER_REQUEST', 'ADMIN_OVERRIDE']).default('CUSTOMER_REQUEST'),
});
