import { z } from 'zod';

const isoDateTimeSchema = z
  .string()
  .datetime({ offset: true, message: 'Must be a valid ISO-8601 datetime with timezone offset' });

const nonNegativePaisaSchema = z
  .union([z.number().int().min(0), z.string().regex(/^\d+$/, 'Must be a non-negative integer')])
  .transform((val) => BigInt(val).toString());

const positivePaisaSchema = z
  .union([z.number().int().min(1), z.string().regex(/^[1-9]\d*$/, 'Must be a positive integer')])
  .transform((val) => BigInt(val).toString());

export const promoIdParamSchema = z.object({
  id: z.string().uuid('Invalid promo code ID'),
});

export const createPromoSchema = z
  .object({
    eventId: z.string().uuid('Invalid eventId').nullable().optional().default(null),
    code: z
      .string({ required_error: 'Promo code is required' })
      .trim()
      .min(3, 'Promo code must be at least 3 characters')
      .max(40, 'Promo code must be at most 40 characters')
      .regex(/^[A-Za-z0-9_-]+$/, 'Promo code may only contain letters, numbers, _ and -')
      .transform((val) => val.toUpperCase()),
    discountType: z.enum(['PERCENTAGE', 'FIXED']),
    discountValue: positivePaisaSchema,
    maxUses: z.coerce.number().int().min(1).max(1000000),
    maxUsesPerUser: z.coerce.number().int().min(1).max(1000).default(1),
    minPurchasePaisa: nonNegativePaisaSchema.default('0'),
    validFrom: isoDateTimeSchema.optional(),
    validUntil: isoDateTimeSchema,
    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.discountType === 'PERCENTAGE') {
      const pct = BigInt(data.discountValue);
      if (pct < 1n || pct > 100n) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['discountValue'],
          message: 'PERCENTAGE discountValue must be between 1 and 100',
        });
      }
    }
    const startMs = data.validFrom ? new Date(data.validFrom).getTime() : Date.now();
    const endMs = new Date(data.validUntil).getTime();
    if (endMs <= startMs) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['validUntil'],
        message: 'validUntil must be later than validFrom',
      });
    }
  });

export const updatePromoStatusSchema = z.object({
  isActive: z.boolean(),
});

export const validatePromoSchema = z.object({
  eventId: z.string().uuid('Invalid eventId'),
  code: z
    .string({ required_error: 'Promo code is required' })
    .trim()
    .min(1)
    .max(40)
    .transform((val) => val.toUpperCase()),
  subtotalPaisa: nonNegativePaisaSchema,
});

export const listPromosQuerySchema = z.object({
  eventId: z.string().uuid('Invalid eventId').optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
