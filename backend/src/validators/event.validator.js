import { z } from 'zod';

const isoDateTimeSchema = z
  .string()
  .datetime({ offset: true, message: 'Must be a valid ISO-8601 datetime with timezone offset' });

export const eventIdParamSchema = z.object({
  id: z.string().uuid('Invalid event ID'),
});

export const createEventSchema = z.object({
  title: z
    .string({ required_error: 'Title is required' })
    .trim()
    .min(3, 'Title must be at least 3 characters')
    .max(200, 'Title must be at most 200 characters'),
  description: z.string().trim().max(5000).default(''),
  venue: z
    .string({ required_error: 'Venue is required' })
    .trim()
    .min(2, 'Venue must be at least 2 characters')
    .max(200, 'Venue must be at most 200 characters'),
  startsAt: isoDateTimeSchema.refine(
    (val) => new Date(val).getTime() > Date.now(),
    'Event start time must be in the future',
  ),
  totalCapacity: z.coerce
    .number({ required_error: 'totalCapacity is required' })
    .int('totalCapacity must be an integer')
    .min(1, 'totalCapacity must be at least 1')
    .max(1000000, 'totalCapacity is too large'),
});

export const updateEventSchema = z
  .object({
    title: z.string().trim().min(3).max(200).optional(),
    description: z.string().trim().max(5000).optional(),
    venue: z.string().trim().min(2).max(200).optional(),
    startsAt: isoDateTimeSchema
      .refine((val) => new Date(val).getTime() > Date.now(), 'Event start time must be in the future')
      .optional(),
    totalCapacity: z.coerce.number().int().min(1).max(1000000).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update the event',
  });

const booleanFilterSchema = z
  .enum(['true', 'false'])
  .transform((val) => val === 'true');

export const listPublishedEventsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  venue: z.string().trim().max(200).optional(),
  tierType: z.enum(['VIP', 'REGULAR']).optional(),
  fromDate: isoDateTimeSchema.optional(),
  toDate: isoDateTimeSchema.optional(),
  minPricePaisa: z
    .string()
    .regex(/^\d+$/, 'minPricePaisa must be a non-negative integer string')
    .optional(),
  maxPricePaisa: z
    .string()
    .regex(/^\d+$/, 'maxPricePaisa must be a non-negative integer string')
    .optional(),
  inStock: booleanFilterSchema.optional(),
  sortBy: z.enum(['starts_at', 'created_at', 'title']).default('starts_at'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const listManagedEventsQuerySchema = z.object({
  status: z.enum(['DRAFT', 'PUBLISHED', 'CANCELLED', 'COMPLETED']).optional(),
  search: z.string().trim().max(120).optional(),
  organizerId: z.string().uuid('Invalid organizerId').optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
