import { z } from 'zod';

export const eventTicketTypeParamsSchema = z.object({
  eventId: z.string().uuid('Invalid event ID'),
});

export const ticketTypeIdParamsSchema = z.object({
  eventId: z.string().uuid('Invalid event ID'),
  ticketTypeId: z.string().uuid('Invalid ticket type ID'),
});

const nonNegativePaisaSchema = z
  .union([z.number().int().min(0), z.string().regex(/^\d+$/, 'Must be a non-negative integer')])
  .transform((val) => BigInt(val).toString());

export const createTicketTypeSchema = z.object({
  tierType: z.enum(['VIP', 'REGULAR'], {
    required_error: 'tierType must be VIP or REGULAR',
  }),
  name: z
    .string({ required_error: 'Ticket type name is required' })
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(80, 'Name must be at most 80 characters'),
  pricePaisa: nonNegativePaisaSchema,
  capacity: z.coerce
    .number({ required_error: 'capacity is required' })
    .int('capacity must be an integer')
    .min(1, 'capacity must be at least 1')
    .max(1000000, 'capacity is too large'),
});

export const updateTicketTypeSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    pricePaisa: nonNegativePaisaSchema.optional(),
    capacity: z.coerce.number().int().min(1).max(1000000).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update the ticket type',
  });
