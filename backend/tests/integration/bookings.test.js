import crypto from 'node:crypto';
import request from 'supertest';
import app from '../../src/app.js';
import { runMigrations } from '../../src/database/migrate.js';
import { closePool, query } from '../../src/database/pool.js';
import { DEMO_ACCOUNTS, seedDatabase } from '../../src/database/seed.js';

describe('Booking Engine, Atomic Inventory & Promo Engine Integration Tests', () => {
  let adminToken;
  let organizerToken;
  let customerToken;
  let eventId;
  let vipTierId;
  let regularTierId;

  const futureDate = (daysAhead = 10) =>
    new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000).toISOString();
  const pastDate = (daysAgo = 2) =>
    new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString();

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

    // Create dedicated 100-seat published test event (VIP: 20, REGULAR: 80)
    const eventRes = await request(app)
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        title: '[BTEST] 100-Seat Concurrency Concert',
        venue: 'Grand Hall',
        startsAt: futureDate(12),
        totalCapacity: 100,
      });
    eventId = eventRes.body.data.event.id;

    const vipRes = await request(app)
      .post(`/api/v1/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        tierType: 'VIP',
        name: 'VIP Front Row',
        pricePaisa: '250000',
        capacity: 20,
      });
    vipTierId = vipRes.body.data.ticketType.id;

    const regRes = await request(app)
      .post(`/api/v1/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        tierType: 'REGULAR',
        name: 'Regular Balcony',
        pricePaisa: '100000',
        capacity: 80,
      });
    regularTierId = regRes.body.data.ticketType.id;

    await request(app)
      .post(`/api/v1/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${organizerToken}`);
  });

  afterAll(async () => {
    await query("DELETE FROM bookings WHERE event_id IN (SELECT id FROM events WHERE title LIKE '[BTEST]%')");
    await query("DELETE FROM promo_codes WHERE code LIKE 'BTEST%'");
    await query("DELETE FROM events WHERE title LIKE '[BTEST]%'");
    await query("DELETE FROM users WHERE email LIKE '%@btest.local'");
    await closePool();
  });

  test('Successful multi-ticket booking stores snapshots, 10m expiry, and cancels cleanly', async () => {
    const promoCode = `BTESTPCT_${Date.now()}`;
    await request(app)
      .post('/api/v1/promos')
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        eventId,
        code: promoCode,
        discountType: 'PERCENTAGE',
        discountValue: '20',
        maxUses: 10,
        maxUsesPerUser: 2,
        minPurchasePaisa: '100000',
        validUntil: futureDate(20),
      });

    const res = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', `idem-${crypto.randomUUID()}`)
      .send({
        eventId,
        items: [
          { ticketTypeId: vipTierId, quantity: 1 }, // 250,000
          { ticketTypeId: regularTierId, quantity: 2 }, // 200,000
        ],
        promoCode,
      });

    expect(res.status).toBe(201);
    const booking = res.body.data.booking;
    expect(booking.status).toBe('PENDING');
    expect(booking.booking_reference).toMatch(/^BK-\d{8}-[A-F0-9]{8}$/);
    expect(booking.subtotal_paisa).toBe('450000');
    expect(booking.discount_paisa).toBe('90000');
    expect(booking.final_amount_paisa).toBe('360000');
    expect(booking.items).toHaveLength(2);

    const ttlMs = new Date(booking.expires_at).getTime() - new Date(booking.created_at).getTime();
    expect(ttlMs).toBeGreaterThan(9 * 60 * 1000);
    expect(ttlMs).toBeLessThanOrEqual(10.5 * 60 * 1000);

    // Cancel pending booking -> inventory and promo usage released
    const cancelRes = await request(app)
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.booking.status).toBe('CANCELLED');

    const tierCheck = await query(
      'SELECT reserved_quantity, sold_quantity FROM ticket_types WHERE id = ANY($1::uuid[])',
      [[vipTierId, regularTierId]],
    );
    tierCheck.rows.forEach((row) => {
      expect(row.reserved_quantity).toBe(0);
      expect(row.sold_quantity).toBe(0);
    });

    const promoCheck = await query('SELECT used_count FROM promo_codes WHERE code = $1', [promoCode]);
    expect(promoCheck.rows[0].used_count).toBe(0);
  });

  test('Multi-ticket rollback: if second tier has insufficient inventory, first tier is NOT reserved', async () => {
    // First reserve 15 of 20 VIP seats so only 5 VIP seats remain
    const holdRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        eventId,
        items: [{ ticketTypeId: vipTierId, quantity: 15 }],
      });
    expect(holdRes.status).toBe(201);

    try {
      const res = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          eventId,
          items: [
            { ticketTypeId: regularTierId, quantity: 5 }, // available (80)
            { ticketTypeId: vipTierId, quantity: 10 }, // <= 20 Zod cap, > 5 remaining -> must fail & rollback
          ],
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INSUFFICIENT_INVENTORY');

      const regCheck = await query('SELECT reserved_quantity FROM ticket_types WHERE id = $1', [
        regularTierId,
      ]);
      expect(regCheck.rows[0].reserved_quantity).toBe(0);
    } finally {
      await request(app)
        .post(`/api/v1/bookings/${holdRes.body.data.booking.id}/cancel`)
        .set('Authorization', `Bearer ${customerToken}`);
    }
  });

  test('Duplicate booking idempotency returns existing booking and reserves inventory only once', async () => {
    const idemKey = `dup-key-${crypto.randomUUID()}`;
    const payload = {
      eventId,
      items: [{ ticketTypeId: vipTierId, quantity: 2 }],
    };

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .set('Idempotency-Key', idemKey)
        .send(payload),
      request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .set('Idempotency-Key', idemKey)
        .send(payload),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 201]);
    expect(r1.body.data.booking.id).toBe(r2.body.data.booking.id);

    const vipCheck = await query('SELECT reserved_quantity FROM ticket_types WHERE id = $1', [
      vipTierId,
    ]);
    expect(vipCheck.rows[0].reserved_quantity).toBe(2);

    // Clean up for subsequent concurrency tests
    await request(app)
      .post(`/api/v1/bookings/${r1.body.data.booking.id}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`);
  });

  test('Invalid, expired, global limit, and per-customer promo limits are strictly enforced', async () => {
    // 1. Invalid promo
    const invalidRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        eventId,
        items: [{ ticketTypeId: regularTierId, quantity: 1 }],
        promoCode: 'DOES_NOT_EXIST',
      });
    expect(invalidRes.status).toBe(404);

    // 2. Expired promo (insert directly with past valid_until)
    const expCode = `BTESTEXP_${Date.now()}`;
    await query(
      `INSERT INTO promo_codes (
         event_id, created_by, code, discount_type, discount_value,
         max_uses, max_uses_per_user, min_purchase_paisa, valid_from, valid_until, is_active
       )
       SELECT $1, organizer_id, $2, 'FIXED', 10000, 10, 1, 0, $3, $4, TRUE
       FROM events WHERE id = $1`,
      [eventId, expCode, pastDate(10), pastDate(1)],
    );

    const expRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        eventId,
        items: [{ ticketTypeId: regularTierId, quantity: 1 }],
        promoCode: expCode,
      });
    expect(expRes.status).toBe(422);
    expect(expRes.body.error.code).toBe('PROMO_EXPIRED');

    // 3. Per-customer promo limit under 5 concurrent requests (maxUses=10, maxUsesPerUser=1)
    const perUserCode = `BTESTUSER_${Date.now()}`;
    await request(app)
      .post('/api/v1/promos')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventId,
        code: perUserCode,
        discountType: 'FIXED',
        discountValue: '10000',
        maxUses: 10,
        maxUsesPerUser: 1,
        validUntil: futureDate(15),
      });

    const userBurst = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app)
          .post('/api/v1/bookings')
          .set('Authorization', `Bearer ${customerToken}`)
          .send({
            eventId,
            items: [{ ticketTypeId: regularTierId, quantity: 1 }],
            promoCode: perUserCode,
          }),
      ),
    );
    const userSuccesses = userBurst.filter((r) => r.status === 201);
    expect(userSuccesses).toHaveLength(1);

    await request(app)
      .post(`/api/v1/bookings/${userSuccesses[0].body.data.booking.id}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`);

    // 4. Global promo limit (maxUses=2) under 5 different concurrent users
    const globalCode = `BTESTGLOB_${Date.now()}`;
    await request(app)
      .post('/api/v1/promos')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventId,
        code: globalCode,
        discountType: 'FIXED',
        discountValue: '5000',
        maxUses: 2,
        maxUsesPerUser: 1,
        validUntil: futureDate(15),
      });

    const tokens = [];
    for (let i = 0; i < 5; i += 1) {
      const reg = await request(app)
        .post('/api/v1/auth/register')
        .send({
          name: `Promo User ${i}`,
          email: `promouser_${i}_${Date.now()}@btest.local`,
          password: 'Password123!',
          role: 'CUSTOMER',
        });
      tokens.push(reg.body.data.token);
    }

    const globalBurst = await Promise.all(
      tokens.map((tok) =>
        request(app)
          .post('/api/v1/bookings')
          .set('Authorization', `Bearer ${tok}`)
          .send({
            eventId,
            items: [{ ticketTypeId: regularTierId, quantity: 1 }],
            promoCode: globalCode,
          }),
      ),
    );
    const globalSuccesses = globalBurst.filter((r) => r.status === 201);
    expect(globalSuccesses).toHaveLength(2);

    // Clean up pending bookings from promo burst
    for (const res of globalSuccesses) {
      await query("UPDATE bookings SET status = 'CANCELLED' WHERE id = $1", [
        res.body.data.booking.id,
      ]);
    }
    await query('UPDATE ticket_types SET reserved_quantity = 0 WHERE id = $1', [regularTierId]);
  });

  test('55 concurrent booking requests for 20 VIP seats: zero overbooking invariant holds', async () => {
    const burst = await Promise.all(
      Array.from({ length: 55 }, () =>
        request(app)
          .post('/api/v1/bookings')
          .set('Authorization', `Bearer ${customerToken}`)
          .send({
            eventId,
            items: [{ ticketTypeId: vipTierId, quantity: 1 }],
          }),
      ),
    );

    const succeeded = burst.filter((r) => r.status === 201);
    const conflicts = burst.filter((r) => r.status === 409);

    expect(succeeded).toHaveLength(20);
    expect(conflicts).toHaveLength(35);

    const vipRow = await query(
      'SELECT capacity, reserved_quantity, sold_quantity FROM ticket_types WHERE id = $1',
      [vipTierId],
    );
    expect(vipRow.rows[0].reserved_quantity).toBe(20);
    expect(vipRow.rows[0].sold_quantity).toBe(0);
    expect(vipRow.rows[0].reserved_quantity + vipRow.rows[0].sold_quantity).toBeLessThanOrEqual(
      vipRow.rows[0].capacity,
    );
  });
});
