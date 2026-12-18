import request from 'supertest';
import app from '../../src/app.js';
import { runMigrations } from '../../src/database/migrate.js';
import { closePool, query } from '../../src/database/pool.js';
import { DEMO_ACCOUNTS, seedDatabase } from '../../src/database/seed.js';

describe('Events & Ticket Types Integration Tests', () => {
  let adminToken;
  let organizerToken;
  let organizer2Token;
  let customerToken;
  const futureDate = (daysAhead = 10) =>
    new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000).toISOString();

  beforeAll(async () => {
    await runMigrations({ logger: { info: () => {} } });
    await seedDatabase({ logger: { info: () => {} } });

    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: DEMO_ACCOUNTS.admin.email,
      password: DEMO_ACCOUNTS.admin.password,
    });
    adminToken = adminLogin.body.data.token;

    const orgLogin = await request(app).post('/api/v1/auth/login').send({
      email: DEMO_ACCOUNTS.organizer.email,
      password: DEMO_ACCOUNTS.organizer.password,
    });
    organizerToken = orgLogin.body.data.token;

    const custLogin = await request(app).post('/api/v1/auth/login').send({
      email: DEMO_ACCOUNTS.customer.email,
      password: DEMO_ACCOUNTS.customer.password,
    });
    customerToken = custLogin.body.data.token;

    const org2Email = `org2_${Date.now()}@eventtest.local`;
    const org2Reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Second Organizer',
      email: org2Email,
      password: 'Password123!',
      role: 'ORGANIZER',
    });
    organizer2Token = org2Reg.body.data.token;
  });

  afterAll(async () => {
    await query("DELETE FROM events WHERE title LIKE '[TEST]%'");
    await query("DELETE FROM users WHERE email LIKE '%@eventtest.local'");
    await closePool();
  });

  test('Unauthorized and CUSTOMER requests cannot create or manage events', async () => {
    const unauth = await request(app).post('/api/v1/events').send({
      title: '[TEST] Unauth Concert',
      venue: 'Hall A',
      startsAt: futureDate(5),
      totalCapacity: 50,
    });
    expect(unauth.status).toBe(401);

    const cust = await request(app)
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        title: '[TEST] Customer Concert',
        venue: 'Hall A',
        startsAt: futureDate(5),
        totalCapacity: 50,
      });
    expect(cust.status).toBe(403);
  });

  test('Event creation, DRAFT visibility, ticket type rules, ownership, and lifecycle', async () => {
    // 1. Create DRAFT event (100-seat hall)
    const createRes = await request(app)
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        title: '[TEST] Midnight Acoustic Gala',
        description: 'Live acoustic concert in 100-seat hall',
        venue: 'Acoustic Arena',
        startsAt: futureDate(14),
        totalCapacity: 100,
      });

    expect(createRes.status).toBe(201);
    const event = createRes.body.data.event;
    expect(event.status).toBe('DRAFT');
    expect(event.total_capacity).toBe(100);

    // 2. DRAFT event is hidden from public and CUSTOMER, visible to owner & ADMIN
    const publicGet = await request(app).get(`/api/v1/events/${event.id}`);
    expect(publicGet.status).toBe(404);

    const custGet = await request(app)
      .get(`/api/v1/events/${event.id}`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(custGet.status).toBe(404);

    const ownerGet = await request(app)
      .get(`/api/v1/events/${event.id}`)
      .set('Authorization', `Bearer ${organizerToken}`);
    expect(ownerGet.status).toBe(200);

    const adminGet = await request(app)
      .get(`/api/v1/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminGet.status).toBe(200);

    // 3. Cannot publish without at least one ticket type
    const publishWithoutTiers = await request(app)
      .post(`/api/v1/events/${event.id}/publish`)
      .set('Authorization', `Bearer ${organizerToken}`);
    expect(publishWithoutTiers.status).toBe(422);
    expect(publishWithoutTiers.body.error.code).toBe('NO_TICKET_TYPES');

    // 4. Add VIP (25) and Regular (75) ticket types
    const vipRes = await request(app)
      .post(`/api/v1/events/${event.id}/ticket-types`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        tierType: 'VIP',
        name: 'VIP Front Row',
        pricePaisa: '350000',
        capacity: 25,
      });
    expect(vipRes.status).toBe(201);
    expect(vipRes.body.data.ticketType.available_quantity).toBe(25);
    const vipId = vipRes.body.data.ticketType.id;

    // Duplicate VIP tier rejected
    const dupVipRes = await request(app)
      .post(`/api/v1/events/${event.id}/ticket-types`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        tierType: 'VIP',
        name: 'VIP Duplicate',
        pricePaisa: '400000',
        capacity: 10,
      });
    expect(dupVipRes.status).toBe(409);

    // Regular exceeding remaining 75 seats rejected (80 > 75)
    const exceedCapRes = await request(app)
      .post(`/api/v1/events/${event.id}/ticket-types`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        tierType: 'REGULAR',
        name: 'Regular Overflow',
        pricePaisa: '120000',
        capacity: 80,
      });
    expect(exceedCapRes.status).toBe(422);
    expect(exceedCapRes.body.error.code).toBe('CAPACITY_EXCEEDED');

    // Negative capacity rejected by Zod
    const negCapRes = await request(app)
      .post(`/api/v1/events/${event.id}/ticket-types`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        tierType: 'REGULAR',
        name: 'Negative',
        pricePaisa: '120000',
        capacity: -10,
      });
    expect(negCapRes.status).toBe(400);

    // Valid Regular (75) succeeds
    const regRes = await request(app)
      .post(`/api/v1/events/${event.id}/ticket-types`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        tierType: 'REGULAR',
        name: 'Regular General',
        pricePaisa: '120000',
        capacity: 75,
      });
    expect(regRes.status).toBe(201);

    // 5. Ownership check: organizer2 cannot modify event or ticket types
    const org2Update = await request(app)
      .patch(`/api/v1/events/${event.id}`)
      .set('Authorization', `Bearer ${organizer2Token}`)
      .send({ title: '[TEST] Hijacked Title' });
    expect(org2Update.status).toBe(403);

    const org2TicketUpdate = await request(app)
      .patch(`/api/v1/events/${event.id}/ticket-types/${vipId}`)
      .set('Authorization', `Bearer ${organizer2Token}`)
      .send({ pricePaisa: '100' });
    expect(org2TicketUpdate.status).toBe(403);

    // 6. Reducing event totalCapacity below allocated (100) is rejected
    const reduceEventCap = await request(app)
      .patch(`/api/v1/events/${event.id}`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({ totalCapacity: 90 });
    expect(reduceEventCap.status).toBe(422);
    expect(reduceEventCap.body.error.code).toBe('CAPACITY_BELOW_ALLOCATED');

    // 7. Simulate reserved/sold inventory in DB and verify capacity cannot drop below committed
    await query(
      `UPDATE ticket_types
       SET reserved_quantity = 5, sold_quantity = 10
       WHERE id = $1`,
      [vipId],
    );
    const belowCommittedRes = await request(app)
      .patch(`/api/v1/events/${event.id}/ticket-types/${vipId}`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({ capacity: 14 });
    expect(belowCommittedRes.status).toBe(422);
    expect(belowCommittedRes.body.error.code).toBe('CAPACITY_BELOW_COMMITTED');

    // Valid capacity & price update (capacity 20 >= 15 committed)
    const validTicketPatch = await request(app)
      .patch(`/api/v1/events/${event.id}/ticket-types/${vipId}`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({ capacity: 20, pricePaisa: '375000' });
    expect(validTicketPatch.status).toBe(200);
    expect(validTicketPatch.body.data.ticketType.available_quantity).toBe(5);
    expect(validTicketPatch.body.data.ticketType.price_paisa).toBe('375000');

    // 8. Publish event -> visible in public browse & search
    const publishRes = await request(app)
      .post(`/api/v1/events/${event.id}/publish`)
      .set('Authorization', `Bearer ${organizerToken}`);
    expect(publishRes.status).toBe(200);
    expect(publishRes.body.data.event.status).toBe('PUBLISHED');

    const searchRes = await request(app).get(
      '/api/v1/events?search=Midnight%20Acoustic&tierType=VIP&inStock=true',
    );
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.events.some((e) => e.id === event.id)).toBe(true);

    // 9. Complete event -> immutable afterwards
    const completeRes = await request(app)
      .post(`/api/v1/events/${event.id}/complete`)
      .set('Authorization', `Bearer ${organizerToken}`);
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.event.status).toBe('COMPLETED');

    const updateAfterComplete = await request(app)
      .patch(`/api/v1/events/${event.id}`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({ venue: 'New Venue' });
    expect(updateAfterComplete.status).toBe(409);

    const cancelAfterComplete = await request(app)
      .post(`/api/v1/events/${event.id}/cancel`)
      .set('Authorization', `Bearer ${organizerToken}`);
    expect(cancelAfterComplete.status).toBe(409);
  });

  test('Admin can list all events, update, and cancel another organizer event', async () => {
    const createRes = await request(app)
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${organizer2Token}`)
      .send({
        title: '[TEST] Admin Managed Show',
        venue: 'City Theater',
        startsAt: futureDate(20),
        totalCapacity: 60,
      });
    expect(createRes.status).toBe(201);
    const eventId = createRes.body.data.event.id;

    const adminList = await request(app)
      .get('/api/v1/events/admin/all?status=DRAFT')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.data.events.some((e) => e.id === eventId)).toBe(true);

    const adminCancel = await request(app)
      .post(`/api/v1/events/${eventId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminCancel.status).toBe(200);
    expect(adminCancel.body.data.event.status).toBe('CANCELLED');
  });

  test('Swagger OpenAPI spec is served at /api-docs.json', async () => {
    const res = await request(app).get('/api-docs.json');
    expect(res.status).toBe(200);
    expect(res.body.paths['/health']).toBeDefined();
    expect(res.body.paths['/auth/register']).toBeDefined();
    expect(res.body.paths['/auth/login']).toBeDefined();
    expect(res.body.paths['/events']).toBeDefined();
    expect(res.body.paths['/events/{eventId}/ticket-types']).toBeDefined();
    expect(res.body.paths['/bookings']).toBeDefined();
    expect(res.body.paths['/bookings/{id}/pay']).toBeDefined();
    expect(res.body.paths['/bookings/{id}/refund']).toBeDefined();
    expect(res.body.paths['/promos']).toBeDefined();
    expect(res.body.paths['/reports/events/{id}/summary']).toBeDefined();
  });
});
