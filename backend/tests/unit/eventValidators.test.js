import {
  createEventSchema,
  listPublishedEventsQuerySchema,
  updateEventSchema,
} from '../../src/validators/event.validator.js';
import {
  createTicketTypeSchema,
  updateTicketTypeSchema,
} from '../../src/validators/ticketType.validator.js';

describe('Event & Ticket Type Zod validators', () => {
  const futureIso = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
  const pastIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  test('createEventSchema validates valid payload and rejects past dates or non-positive capacity', () => {
    const valid = createEventSchema.safeParse({
      title: 'Jazz Night',
      venue: 'Blue Note Hall',
      startsAt: futureIso,
      totalCapacity: 100,
    });
    expect(valid.success).toBe(true);

    expect(
      createEventSchema.safeParse({
        title: 'Past Event',
        venue: 'Hall',
        startsAt: pastIso,
        totalCapacity: 100,
      }).success,
    ).toBe(false);

    expect(
      createEventSchema.safeParse({
        title: 'Zero Cap',
        venue: 'Hall',
        startsAt: futureIso,
        totalCapacity: 0,
      }).success,
    ).toBe(false);
  });

  test('updateEventSchema requires at least one field', () => {
    expect(updateEventSchema.safeParse({}).success).toBe(false);
    expect(updateEventSchema.safeParse({ venue: 'Updated Hall' }).success).toBe(true);
  });

  test('createTicketTypeSchema and updateTicketTypeSchema enforce VIP/REGULAR, non-negative price, and positive capacity', () => {
    const valid = createTicketTypeSchema.safeParse({
      tierType: 'VIP',
      name: 'VIP Lounge',
      pricePaisa: 250000,
      capacity: 20,
    });
    expect(valid.success).toBe(true);
    expect(valid.data.pricePaisa).toBe('250000');

    expect(
      createTicketTypeSchema.safeParse({
        tierType: 'ULTRA',
        name: 'Bad Tier',
        pricePaisa: 1000,
        capacity: 10,
      }).success,
    ).toBe(false);

    expect(
      createTicketTypeSchema.safeParse({
        tierType: 'REGULAR',
        name: 'Negative Price',
        pricePaisa: -100,
        capacity: 10,
      }).success,
    ).toBe(false);

    expect(
      updateTicketTypeSchema.safeParse({
        capacity: -5,
      }).success,
    ).toBe(false);
  });

  test('listPublishedEventsQuerySchema validates sortBy and filters', () => {
    const parsed = listPublishedEventsQuerySchema.parse({
      search: 'symphony',
      tierType: 'VIP',
      inStock: 'true',
      sortBy: 'title',
      sortOrder: 'desc',
    });
    expect(parsed.inStock).toBe(true);
    expect(parsed.sortBy).toBe('title');
  });
});
