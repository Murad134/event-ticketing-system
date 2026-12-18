import crypto from 'node:crypto';
import request from 'supertest';
import app from '../../src/app.js';
import { runMigrations } from '../../src/database/migrate.js';
import { closePool, query } from '../../src/database/pool.js';
import { DEMO_ACCOUNTS, seedDatabase } from '../../src/database/seed.js';
import { processExpiredBookingsBatch } from '../../src/jobs/expirationWorker.js';

describe('Payments, Expiration Workers, Refunds & Financial Integration Tests', () => {
  let organizerToken;
  let customerToken;

  const futureDate = (hoursAhead) =>
    new Date(Date.now() + hoursAhead * 60 * 60 * 1000).toISOString();

  async function createPublishedConcert({ title, startsAt, vipCapacity = 20, vipPrice = '90000' }) {
    const evRes = await request(app)
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        title: `[PR5] ${title}`,
        venue: 'Finance Hall',
        startsAt,
        totalCapacity: vipCapacity + 30,
      });
    const eventId = evRes.body.data.event.id;

    const vipRes = await request(app)
      .post(`/api/v1/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        tierType: 'VIP',
        name: 'VIP Pass',
        pricePaisa: vipPrice,
        capacity: vipCapacity,
      });

    await request(app)
      .post(`/api/v1/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${organizerToken}`);

    return {
      eventId,
      vipTierId: vipRes.body.data.ticketType.id,
    };
  }

  beforeAll(async () => {
    await runMigrations({ logger: { info: () => {} } });
    await seedDatabase({ logger: { info: () => {} } });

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
  });

  afterAll(async () => {
    await query("DELETE FROM refunds WHERE booking_id IN (SELECT id FROM bookings WHERE event_id IN (SELECT id FROM events WHERE title LIKE '[PR5]%'))");
    await query("DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE event_id IN (SELECT id FROM events WHERE title LIKE '[PR5]%'))");
    await query("DELETE FROM bookings WHERE event_id IN (SELECT id FROM events WHERE title LIKE '[PR5]%')");
    await query("DELETE FROM promo_codes WHERE code LIKE 'PR5%'");
    await query("DELETE FROM events WHERE title LIKE '[PR5]%'");
    await closePool();
  });

  test('Duplicate payment (same & different idempotency keys) creates exactly 1 payment and converts inventory once', async () => {
    const { eventId, vipTierId } = await createPublishedConcert({
      title: 'Duplicate Payment Concert',
      startsAt: futureDate(72),
    });

    const bookRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ eventId, items: [{ ticketTypeId: vipTierId, quantity: 2 }] });
    const bookingId = bookRes.body.data.booking.id;

    // Concurrent requests with DIFFERENT idempotency keys
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        request(app)
          .post(`/api/v1/bookings/${bookingId}/pay`)
          .set('Authorization', `Bearer ${customerToken}`)
          .set('Idempotency-Key', `diff-${bookingId}-${idx}`)
          .send({ paymentMethod: 'CARD' }),
      ),
    );

    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);

    // Replay with the winning key succeeds idempotently
    const winning = results.find((r) => r.status === 200);
    const replayKey = winning.body.data.payment.idempotency_key;
    const replayRes = await request(app)
      .post(`/api/v1/bookings/${bookingId}/pay`)
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', replayKey)
      .send({ paymentMethod: 'CARD' });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.idempotentReplay).toBe(true);

    const tier = await query(
      'SELECT reserved_quantity, sold_quantity FROM ticket_types WHERE id = $1',
      [vipTierId],
    );
    expect(tier.rows[0].reserved_quantity).toBe(0);
    expect(tier.rows[0].sold_quantity).toBe(2);
  });

  test('Two concurrent expiration workers + payment vs expiration + payment after expiration', async () => {
    const { eventId, vipTierId } = await createPublishedConcert({
      title: 'Expiration Workers Concert',
      startsAt: futureDate(72),
    });

    const promoCode = `PR5EXP_${Date.now()}`;
    await request(app)
      .post('/api/v1/promos')
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        eventId,
        code: promoCode,
        discountType: 'FIXED',
        discountValue: '10000',
        maxUses: 5,
        maxUsesPerUser: 5,
        validUntil: futureDate(100),
      });

    // Create 4 PENDING bookings and 1 CONFIRMED booking
    const pendingIds = [];
    for (let i = 0; i < 4; i += 1) {
      const b = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ eventId, items: [{ ticketTypeId: vipTierId, quantity: 1 }], promoCode });
      pendingIds.push(b.body.data.booking.id);
    }
    const confirmedBook = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ eventId, items: [{ ticketTypeId: vipTierId, quantity: 1 }] });
    await request(app)
      .post(`/api/v1/bookings/${confirmedBook.body.data.booking.id}/pay`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({});

    // Expire all 5 timestamps artificially (including confirmed booking to ensure it is NOT expired)
    await query(
      `UPDATE bookings SET expires_at = NOW() - INTERVAL '1 minute' WHERE event_id = $1`,
      [eventId],
    );

    // Race payment on pendingIds[0] against TWO concurrent expiration workers
    const [payRace, w1, w2] = await Promise.all([
      request(app)
        .post(`/api/v1/bookings/${pendingIds[0]}/pay`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({}),
      processExpiredBookingsBatch({ batchSize: 10 }),
      processExpiredBookingsBatch({ batchSize: 10 }),
    ]);

    // Payment after expiration must fail with 409 BOOKING_EXPIRED
    expect(payRace.status).toBe(409);
    expect(payRace.body.error.code).toBe('BOOKING_EXPIRED');

    // Total expired across workers must not duplicate any booking ID
    const allExpired = [...w1, ...w2];
    expect(new Set(allExpired).size).toBe(allExpired.length);

    // Confirmed booking stays CONFIRMED
    const confirmedCheck = await query('SELECT status FROM bookings WHERE id = $1', [
      confirmedBook.body.data.booking.id,
    ]);
    expect(confirmedCheck.rows[0].status).toBe('CONFIRMED');

    // All 4 pending reserved seats & promo usages released; 1 sold remains
    const tier = await query(
      'SELECT reserved_quantity, sold_quantity FROM ticket_types WHERE id = $1',
      [vipTierId],
    );
    expect(tier.rows[0].reserved_quantity).toBe(0);
    expect(tier.rows[0].sold_quantity).toBe(1);

    const promo = await query('SELECT used_count FROM promo_codes WHERE code = $1', [promoCode]);
    expect(promo.rows[0].used_count).toBe(0);
  });

  test('Financials & Refund Policies: 100% (>=48h), 50% (24-48h, ৳900->৳405), <24h rejected, concurrent refunds', async () => {
    // A: 50% refund event (starts in 36h) with ৳900 (90,000 paisa) ticket
    const halfEvent = await createPublishedConcert({
      title: '36h Half Refund Concert',
      startsAt: futureDate(36),
      vipPrice: '90000',
    });

    const bHalf = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ eventId: halfEvent.eventId, items: [{ ticketTypeId: halfEvent.vipTierId, quantity: 1 }] });
    const halfBookingId = bHalf.body.data.booking.id;

    await request(app)
      .post(`/api/v1/bookings/${halfBookingId}/pay`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({});

    // Concurrent refund race (5 requests, different keys) -> only 1 succeeds
    const refundRace = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        request(app)
          .post(`/api/v1/bookings/${halfBookingId}/refund`)
          .set('Authorization', `Bearer ${customerToken}`)
          .set('Idempotency-Key', `ref-race-${halfBookingId}-${idx}`)
          .send({}),
      ),
    );
    const refundSuccess = refundRace.filter((r) => r.status === 200);
    expect(refundSuccess).toHaveLength(1);
    expect(refundRace.filter((r) => r.status === 409)).toHaveLength(4);

    const refundData = refundSuccess[0].body.data.refund;
    expect(refundData.refund_percentage).toBe(50);
    expect(refundData.refund_amount_paisa).toBe('45000');
    expect(refundData.reversed_platform_fee_paisa).toBe('4500');

    // Verify duplicate refund with same key replays, different key rejects
    const replayRef = await request(app)
      .post(`/api/v1/bookings/${halfBookingId}/refund`)
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', refundData.idempotency_key)
      .send({});
    expect(replayRef.status).toBe(200);
    expect(replayRef.body.data.idempotentReplay).toBe(true);

    // Check organizer earnings report: 90,000 - 9,000 - 45,000 + 4,500 = 40,500 (৳405)
    const reportRes = await request(app)
      .get(`/api/v1/reports/events/${halfEvent.eventId}/summary`)
      .set('Authorization', `Bearer ${organizerToken}`);
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.data.financials.netOrganizerEarningsPaisa).toBe('40500');
    expect(reportRes.body.data.tickets.totalSold).toBe(0);

    // B: <24h boundary -> 0% refund rejected with 422; cancelled event -> 100% refund
    const lateEvent = await createPublishedConcert({
      title: '12h Late Concert',
      startsAt: futureDate(12),
      vipPrice: '100000',
    });

    const promoCode = `PR5NODEL_${Date.now()}`;
    await request(app)
      .post('/api/v1/promos')
      .set('Authorization', `Bearer ${organizerToken}`)
      .send({
        eventId: lateEvent.eventId,
        code: promoCode,
        discountType: 'FIXED',
        discountValue: '10000',
        maxUses: 5,
        maxUsesPerUser: 5,
        validUntil: futureDate(100),
      });

    const bLate = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        eventId: lateEvent.eventId,
        items: [{ ticketTypeId: lateEvent.vipTierId, quantity: 1 }],
        promoCode,
      });
    const lateBookingId = bLate.body.data.booking.id;

    await request(app)
      .post(`/api/v1/bookings/${lateBookingId}/pay`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({});

    const lateRefundRes = await request(app)
      .post(`/api/v1/bookings/${lateBookingId}/refund`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({});
    expect(lateRefundRes.status).toBe(422);
    expect(lateRefundRes.body.error.code).toBe('REFUND_WINDOW_CLOSED');

    // Organizer cancels event -> triggers 100% refund of 90,000 paid, net = 0, promo stays CONSUMED
    const cancelRes = await request(app)
      .post(`/api/v1/events/${lateEvent.eventId}/cancel`)
      .set('Authorization', `Bearer ${organizerToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.event.reconciliation.refundedConfirmedCount).toBe(1);

    const lateReport = await request(app)
      .get(`/api/v1/reports/events/${lateEvent.eventId}/summary`)
      .set('Authorization', `Bearer ${organizerToken}`);
    expect(lateReport.body.data.financials.grossPaymentsPaisa).toBe('90000');
    expect(lateReport.body.data.financials.refundsPaisa).toBe('90000');
    expect(lateReport.body.data.financials.reversedPlatformFeesPaisa).toBe('9000');
    expect(lateReport.body.data.financials.netOrganizerEarningsPaisa).toBe('0');

    // Consumed promo usage is NOT restored after refund
    const promoAfterRefund = await query('SELECT used_count FROM promo_codes WHERE code = $1', [
      promoCode,
    ]);
    expect(promoAfterRefund.rows[0].used_count).toBe(1);

    // C: >=48h published event full refund (100%)
    const earlyEvent = await createPublishedConcert({
      title: '72h Early Refund Concert',
      startsAt: futureDate(72),
      vipPrice: '90000',
    });
    const bEarly = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ eventId: earlyEvent.eventId, items: [{ ticketTypeId: earlyEvent.vipTierId, quantity: 1 }] });
    const earlyBookingId = bEarly.body.data.booking.id;

    await request(app)
      .post(`/api/v1/bookings/${earlyBookingId}/pay`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({});

    const earlyRefundRes = await request(app)
      .post(`/api/v1/bookings/${earlyBookingId}/refund`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({});
    expect(earlyRefundRes.status).toBe(200);
    expect(earlyRefundRes.body.data.refund.refund_percentage).toBe(100);
    expect(earlyRefundRes.body.data.refund.refund_amount_paisa).toBe('90000');
    expect(earlyRefundRes.body.data.refund.reversed_platform_fee_paisa).toBe('9000');
  });

  test('Event cancellation racing against concurrent booking & payment leaves zero orphaned bookings', async () => {
    const { eventId, vipTierId } = await createPublishedConcert({
      title: 'Cancel Race Concert',
      startsAt: futureDate(72),
      vipCapacity: 10,
    });

    const b1 = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ eventId, items: [{ ticketTypeId: vipTierId, quantity: 1 }] });

    const [cancelRes, payRes, newBookRes] = await Promise.all([
      request(app)
        .post(`/api/v1/events/${eventId}/cancel`)
        .set('Authorization', `Bearer ${organizerToken}`),
      request(app)
        .post(`/api/v1/bookings/${b1.body.data.booking.id}/pay`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({}),
      request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ eventId, items: [{ ticketTypeId: vipTierId, quantity: 1 }] }),
    ]);

    expect(cancelRes.status).toBe(200);
    expect([200, 409]).toContain(payRes.status);
    expect([201, 409]).toContain(newBookRes.status);

    // After cancellation settles, zero PENDING or CONFIRMED bookings may remain unless created before cancel & refunded
    const leftover = await query(
      `SELECT COUNT(*)::int AS cnt FROM bookings WHERE event_id = $1 AND status IN ('PENDING', 'CONFIRMED')`,
      [eventId],
    );
    expect(leftover.rows[0].cnt).toBe(0);
  });
});
