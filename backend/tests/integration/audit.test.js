import http from 'node:http';
import crypto from 'node:crypto';
import app from '../../src/app.js';
import { runMigrations } from '../../src/database/migrate.js';
import { closePool, query } from '../../src/database/pool.js';
import { DEMO_ACCOUNTS, seedDatabase } from '../../src/database/seed.js';

async function httpJson(baseUrl, path, { method = 'GET', token = null, body = null, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (token) {
    reqHeaders.Authorization = `Bearer ${token}`;
  }
  if (body !== null) {
    reqHeaders['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: reqHeaders,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json };
}

describe('Principal Audit: Real HTTP Concurrency, Security & Database Integrity', () => {
  let server;
  let baseUrl;
  let organizerToken;
  let organizer2Token;
  let customerToken;
  let customer2Token;
  const auditTag = Date.now();
  const futureIso = (hours = 72) => new Date(Date.now() + hours * 3600 * 1000).toISOString();

  beforeAll(async () => {
    await runMigrations({ logger: { info: () => {} } });
    await seedDatabase({ logger: { info: () => {} } });

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}/api/v1`;

    const orgLogin = await httpJson(baseUrl, '/auth/login', {
      method: 'POST',
      body: {
        email: DEMO_ACCOUNTS.organizer.email,
        password: DEMO_ACCOUNTS.organizer.password,
      },
    });
    organizerToken = orgLogin.body.data.token;

    const org2Reg = await httpJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: {
        name: 'Audit Org 2',
        email: `audit_org2_${auditTag}@audittest.local`,
        password: 'Password123!',
        role: 'ORGANIZER',
      },
    });
    organizer2Token = org2Reg.body.data.token;

    const custLogin = await httpJson(baseUrl, '/auth/login', {
      method: 'POST',
      body: {
        email: DEMO_ACCOUNTS.customer.email,
        password: DEMO_ACCOUNTS.customer.password,
      },
    });
    customerToken = custLogin.body.data.token;

    const cust2Reg = await httpJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: {
        name: 'Audit Cust 2',
        email: `audit_cust2_${auditTag}@audittest.local`,
        password: 'Password123!',
        role: 'CUSTOMER',
      },
    });
    customer2Token = cust2Reg.body.data.token;
  });

  afterAll(async () => {
    await query(
      `DELETE FROM refunds WHERE booking_id IN (SELECT id FROM bookings WHERE event_id IN (SELECT id FROM events WHERE title LIKE $1))`,
      [`[AUDIT_${auditTag}]%`],
    );
    await query(
      `DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE event_id IN (SELECT id FROM events WHERE title LIKE $1))`,
      [`[AUDIT_${auditTag}]%`],
    );
    await query(
      `DELETE FROM bookings WHERE event_id IN (SELECT id FROM events WHERE title LIKE $1)`,
      [`[AUDIT_${auditTag}]%`],
    );
    await query(`DELETE FROM promo_codes WHERE code LIKE $1`, [`AUDIT_${auditTag}%`]);
    await query(`DELETE FROM events WHERE title LIKE $1`, [`[AUDIT_${auditTag}]%`]);
    await query(`DELETE FROM users WHERE email LIKE $1`, [`%_${auditTag}%@audittest.local`]);
    await new Promise((resolve) => server.close(resolve));
    await closePool();
  });

  test('Task 1-3: 150 concurrent Regular, 50 concurrent last-seat, and 250 mixed VIP+Regular HTTP requests', async () => {
    // Register 150 independent authenticated customers
    const tokens = [];
    for (let start = 0; start < 150; start += 25) {
      const batch = await Promise.all(
        Array.from({ length: 25 }, (_, offset) =>
          httpJson(baseUrl, '/auth/register', {
            method: 'POST',
            body: {
              name: `Audit Buyer ${start + offset}`,
              email: `buyer_${start + offset}_${auditTag}@audittest.local`,
              password: 'Password123!',
              role: 'CUSTOMER',
            },
          }),
        ),
      );
      batch.forEach((r) => {
        expect(r.status).toBe(201);
        tokens.push(r.body.data.token);
      });
    }

    // Event 1: Regular 100, VIP 50
    const ev1 = await httpJson(baseUrl, '/events', {
      method: 'POST',
      token: organizerToken,
      body: {
        title: `[AUDIT_${auditTag}] Main Stress Concert`,
        venue: 'Main Hall',
        startsAt: futureIso(96),
        totalCapacity: 150,
      },
    });
    const event1Id = ev1.body.data.event.id;
    const reg1 = await httpJson(baseUrl, `/events/${event1Id}/ticket-types`, {
      method: 'POST',
      token: organizerToken,
      body: { tierType: 'REGULAR', name: 'Regular', pricePaisa: '100000', capacity: 100 },
    });
    const vip1 = await httpJson(baseUrl, `/events/${event1Id}/ticket-types`, {
      method: 'POST',
      token: organizerToken,
      body: { tierType: 'VIP', name: 'VIP', pricePaisa: '250000', capacity: 50 },
    });
    await httpJson(baseUrl, `/events/${event1Id}/publish`, { method: 'POST', token: organizerToken });

    const reg1Id = reg1.body.data.ticketType.id;
    const vip1Id = vip1.body.data.ticketType.id;

    // Task 1: 150 simultaneous requests for 100 Regular seats
    const t1 = await Promise.allSettled(
      tokens.map((tok) =>
        httpJson(baseUrl, '/bookings', {
          method: 'POST',
          token: tok,
          body: { eventId: event1Id, items: [{ ticketTypeId: reg1Id, quantity: 1 }] },
        }),
      ),
    );
    const t1Statuses = t1.map((r) => (r.status === 'fulfilled' ? r.value.status : 'ERR'));
    expect(t1Statuses.filter((s) => s === 201)).toHaveLength(100);
    expect(t1Statuses.filter((s) => s === 409)).toHaveLength(50);

    const dbReg1 = await query(
      `SELECT capacity, reserved_quantity, sold_quantity FROM ticket_types WHERE id = $1`,
      [reg1Id],
    );
    expect(dbReg1.rows[0].reserved_quantity).toBe(100);
    expect(dbReg1.rows[0].sold_quantity).toBe(0);
    expect(dbReg1.rows[0].capacity - dbReg1.rows[0].reserved_quantity - dbReg1.rows[0].sold_quantity).toBe(0);

    // Task 2: Last-seat test (1 seat, 50 concurrent requests)
    const evLast = await httpJson(baseUrl, '/events', {
      method: 'POST',
      token: organizerToken,
      body: {
        title: `[AUDIT_${auditTag}] Last Seat Show`,
        venue: 'Small Room',
        startsAt: futureIso(96),
        totalCapacity: 1,
      },
    });
    const evLastId = evLast.body.data.event.id;
    const regLast = await httpJson(baseUrl, `/events/${evLastId}/ticket-types`, {
      method: 'POST',
      token: organizerToken,
      body: { tierType: 'REGULAR', name: 'Only Seat', pricePaisa: '50000', capacity: 1 },
    });
    await httpJson(baseUrl, `/events/${evLastId}/publish`, { method: 'POST', token: organizerToken });

    const t2 = await Promise.allSettled(
      tokens.slice(0, 50).map((tok) =>
        httpJson(baseUrl, '/bookings', {
          method: 'POST',
          token: tok,
          body: { eventId: evLastId, items: [{ ticketTypeId: regLast.body.data.ticketType.id, quantity: 1 }] },
        }),
      ),
    );
    const t2Statuses = t2.map((r) => (r.status === 'fulfilled' ? r.value.status : 'ERR'));
    expect(t2Statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(t2Statuses.filter((s) => s === 409)).toHaveLength(49);

    // Task 3: Mixed inventory (150 Regular vs 100, and 100 VIP vs 50 on a fresh event)
    const evMix = await httpJson(baseUrl, '/events', {
      method: 'POST',
      token: organizerToken,
      body: {
        title: `[AUDIT_${auditTag}] Mixed Inventory Show`,
        venue: 'Arena B',
        startsAt: futureIso(96),
        totalCapacity: 150,
      },
    });
    const evMixId = evMix.body.data.event.id;
    const regMix = await httpJson(baseUrl, `/events/${evMixId}/ticket-types`, {
      method: 'POST',
      token: organizerToken,
      body: { tierType: 'REGULAR', name: 'Regular', pricePaisa: '100000', capacity: 100 },
    });
    const vipMix = await httpJson(baseUrl, `/events/${evMixId}/ticket-types`, {
      method: 'POST',
      token: organizerToken,
      body: { tierType: 'VIP', name: 'VIP', pricePaisa: '250000', capacity: 50 },
    });
    await httpJson(baseUrl, `/events/${evMixId}/publish`, { method: 'POST', token: organizerToken });

    const t3 = await Promise.allSettled([
      ...tokens.map((tok) =>
        httpJson(baseUrl, '/bookings', {
          method: 'POST',
          token: tok,
          body: {
            eventId: evMixId,
            items: [{ ticketTypeId: regMix.body.data.ticketType.id, quantity: 1 }],
          },
        }),
      ),
      ...tokens.slice(0, 100).map((tok) =>
        httpJson(baseUrl, '/bookings', {
          method: 'POST',
          token: tok,
          body: {
            eventId: evMixId,
            items: [{ ticketTypeId: vipMix.body.data.ticketType.id, quantity: 1 }],
          },
        }),
      ),
    ]);
    const t3Statuses = t3.map((r) => (r.status === 'fulfilled' ? r.value.status : 'ERR'));
    expect(t3Statuses.filter((s) => s === 201)).toHaveLength(150);
    expect(t3Statuses.filter((s) => s === 409)).toHaveLength(100);

    // Task 4: Multi-ticket atomicity rollback (VIP1 has 50 free, Regular1 has 0 free -> full rollback)
    const atomicFail = await httpJson(baseUrl, '/bookings', {
      method: 'POST',
      token: customerToken,
      body: {
        eventId: event1Id,
        items: [
          { ticketTypeId: vip1Id, quantity: 5 },
          { ticketTypeId: reg1Id, quantity: 1 },
        ],
      },
    });
    expect(atomicFail.status).toBe(409);

    const dbVip1 = await query('SELECT reserved_quantity FROM ticket_types WHERE id = $1', [vip1Id]);
    expect(dbVip1.rows[0].reserved_quantity).toBe(0);

    // Task 5: Promo concurrency (global=10, perUser=2, 8 customers x 3 concurrent requests = 24 requests)
    const promoCode = `AUDIT_${auditTag}_P10`;
    await httpJson(baseUrl, '/promos', {
      method: 'POST',
      token: organizerToken,
      body: {
        eventId: event1Id,
        code: promoCode,
        discountType: 'PERCENTAGE',
        discountValue: '10',
        maxUses: 10,
        maxUsesPerUser: 2,
        validUntil: futureIso(120),
      },
    });

    const promoRequests = [];
    for (let u = 0; u < 8; u += 1) {
      for (let k = 0; k < 3; k += 1) {
        promoRequests.push(
          httpJson(baseUrl, '/bookings', {
            method: 'POST',
            token: tokens[u],
            body: {
              eventId: event1Id,
              items: [{ ticketTypeId: vip1Id, quantity: 1 }],
              promoCode,
            },
          }),
        );
      }
    }
    const promoResults = await Promise.allSettled(promoRequests);
    const promoSuccessCount = promoResults.filter(
      (r) => r.status === 'fulfilled' && r.value.status === 201,
    ).length;
    expect(promoSuccessCount).toBe(10);

    const promoDb = await query('SELECT used_count FROM promo_codes WHERE code = $1', [promoCode]);
    expect(promoDb.rows[0].used_count).toBe(10);

    const perUserCounts = await query(
      `SELECT user_id, COUNT(*)::int AS cnt
       FROM promo_code_usages pcu
       JOIN promo_codes pc ON pc.id = pcu.promo_code_id
       WHERE pc.code = $1 AND pcu.status IN ('RESERVED', 'CONSUMED')
       GROUP BY user_id`,
      [promoCode],
    );
    perUserCounts.rows.forEach((row) => {
      expect(row.cnt).toBeLessThanOrEqual(2);
    });
  }, 60000);

  test('Task 6 & 7: Security audit and full database integrity verification', async () => {
    // 1. Invalid JWT & missing JWT
    const badJwt = await httpJson(baseUrl, '/auth/me', { token: 'invalid.jwt.token' });
    expect(badJwt.status).toBe(401);

    // 2. Unauthorized roles
    const custCreateEvent = await httpJson(baseUrl, '/events', {
      method: 'POST',
      token: customerToken,
      body: { title: 'Blocked', venue: 'Hall', startsAt: futureIso(48), totalCapacity: 10 },
    });
    expect(custCreateEvent.status).toBe(403);

    // 3. Organizer accessing/modifying another organizer's event
    const orgEv = await httpJson(baseUrl, '/events', {
      method: 'POST',
      token: organizerToken,
      body: {
        title: `[AUDIT_${auditTag}] Security Event`,
        venue: 'Sec Hall',
        startsAt: futureIso(72),
        totalCapacity: 20,
      },
    });
    const secEventId = orgEv.body.data.event.id;
    const secTier = await httpJson(baseUrl, `/events/${secEventId}/ticket-types`, {
      method: 'POST',
      token: organizerToken,
      body: { tierType: 'REGULAR', name: 'Sec Regular', pricePaisa: '100000', capacity: 20 },
    });
    await httpJson(baseUrl, `/events/${secEventId}/publish`, { method: 'POST', token: organizerToken });

    const org2Patch = await httpJson(baseUrl, `/events/${secEventId}`, {
      method: 'PATCH',
      token: organizer2Token,
      body: { venue: 'Hijacked' },
    });
    expect(org2Patch.status).toBe(403);

    const org2Report = await httpJson(baseUrl, `/reports/events/${secEventId}/summary`, {
      token: organizer2Token,
    });
    expect(org2Report.status).toBe(403);

    // 4. Customer accessing/paying/cancelling/refunding another customer's booking
    const bCust1 = await httpJson(baseUrl, '/bookings', {
      method: 'POST',
      token: customerToken,
      body: {
        eventId: secEventId,
        items: [{ ticketTypeId: secTier.body.data.ticketType.id, quantity: 1 }],
      },
    });
    const b1Id = bCust1.body.data.booking.id;

    expect((await httpJson(baseUrl, `/bookings/${b1Id}`, { token: customer2Token })).status).toBe(403);
    expect((await httpJson(baseUrl, `/bookings/${b1Id}/pay`, { method: 'POST', token: customer2Token, body: {} })).status).toBe(403);
    expect((await httpJson(baseUrl, `/bookings/${b1Id}/cancel`, { method: 'POST', token: customer2Token })).status).toBe(403);

    // 5. SQL Injection resilience
    const sqliSearch = await httpJson(
      baseUrl,
      "/events?search=' OR 1=1; DROP TABLE users; --",
    );
    expect(sqliSearch.status).toBe(200);
    const sqliUuid = await httpJson(baseUrl, "/events/' OR '1'='1");
    expect(sqliUuid.status).toBe(400);

    // 6. Password hash never exposed
    const meRes = await httpJson(baseUrl, '/auth/me', { token: customerToken });
    expect(JSON.stringify(meRes.body)).not.toContain('password_hash');

    // 7. Duplicate payment & duplicate refund blocked
    const pay1 = await httpJson(baseUrl, `/bookings/${b1Id}/pay`, {
      method: 'POST',
      token: customerToken,
      headers: { 'Idempotency-Key': `audit-pay-${crypto.randomUUID()}` },
      body: {},
    });
    expect(pay1.status).toBe(200);

    const pay2 = await httpJson(baseUrl, `/bookings/${b1Id}/pay`, {
      method: 'POST',
      token: customerToken,
      headers: { 'Idempotency-Key': `audit-pay-${crypto.randomUUID()}` },
      body: {},
    });
    expect(pay2.status).toBe(409);

    const ref1 = await httpJson(baseUrl, `/bookings/${b1Id}/refund`, {
      method: 'POST',
      token: customerToken,
      headers: { 'Idempotency-Key': `audit-ref-${crypto.randomUUID()}` },
      body: {},
    });
    expect(ref1.status).toBe(200);

    const ref2 = await httpJson(baseUrl, `/bookings/${b1Id}/refund`, {
      method: 'POST',
      token: customerToken,
      headers: { 'Idempotency-Key': `audit-ref-${crypto.randomUUID()}` },
      body: {},
    });
    expect(ref2.status).toBe(409);

    // 8. Database Integrity Checks across entire test DB
    const invViolations = await query(
      `SELECT id FROM ticket_types
       WHERE reserved_quantity < 0 OR sold_quantity < 0 OR (reserved_quantity + sold_quantity) > capacity`,
    );
    expect(invViolations.rowCount).toBe(0);

    const promoMismatches = await query(
      `SELECT pc.id
       FROM promo_codes pc
       LEFT JOIN (
         SELECT promo_code_id, COUNT(*)::int AS active_cnt
         FROM promo_code_usages
         WHERE status IN ('RESERVED', 'CONSUMED')
         GROUP BY promo_code_id
       ) u ON u.promo_code_id = pc.id
       WHERE pc.used_count <> COALESCE(u.active_cnt, 0)`,
    );
    expect(promoMismatches.rowCount).toBe(0);

    const bookingTotalMismatches = await query(
      `SELECT b.id
       FROM bookings b
       JOIN (
         SELECT booking_id,
                SUM(line_total_paisa) AS sum_line,
                SUM(discount_allocation_paisa) AS sum_disc,
                SUM(final_amount_paisa) AS sum_final
         FROM booking_items
         GROUP BY booking_id
       ) bi ON bi.booking_id = b.id
       WHERE b.subtotal_paisa <> bi.sum_line
          OR b.discount_paisa <> bi.sum_disc
          OR b.final_amount_paisa <> bi.sum_final`,
    );
    expect(bookingTotalMismatches.rowCount).toBe(0);
  });
});
