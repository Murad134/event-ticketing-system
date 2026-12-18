import request from 'supertest';
import app from '../../src/app.js';
import { runMigrations } from '../../src/database/migrate.js';
import { closePool, query } from '../../src/database/pool.js';
import { DEMO_ACCOUNTS, seedDatabase } from '../../src/database/seed.js';

describe('Full 12-Step Customer User Journey (Frontend API Contract)', () => {
  const tag = Date.now();
  const email = `journey_${tag}@e2etest.local`;
  const password = 'Password123!';
  const promoCode = `E2EPROMO_${tag}`;

  beforeAll(async () => {
    await runMigrations({ logger: { info: () => {} } });
    await seedDatabase({ logger: { info: () => {} } });

    const orgLogin = await request(app).post('/api/v1/auth/login').send({
      email: DEMO_ACCOUNTS.organizer.email,
      password: DEMO_ACCOUNTS.organizer.password,
    });
    const orgToken = orgLogin.body.data.token;

    const evRes = await request(app)
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: `[E2E_${tag}] Journey Symphony`,
        venue: 'Journey Hall',
        startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        totalCapacity: 100,
      });
    const evId = evRes.body.data.event.id;

    await request(app)
      .post(`/api/v1/events/${evId}/ticket-types`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        tierType: 'VIP',
        name: 'VIP Front Row',
        pricePaisa: '250000',
        capacity: 20,
      });

    await request(app)
      .post(`/api/v1/events/${evId}/publish`)
      .set('Authorization', `Bearer ${orgToken}`);

    await request(app)
      .post('/api/v1/promos')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        eventId: evId,
        code: promoCode,
        discountType: 'PERCENTAGE',
        discountValue: '20',
        maxUses: 10,
        maxUsesPerUser: 1,
        validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      });
  });

  afterAll(async () => {
    await query(
      `DELETE FROM refunds WHERE booking_id IN (SELECT b.id FROM bookings b JOIN users u ON u.id = b.user_id WHERE u.email = $1)`,
      [email],
    );
    await query(
      `DELETE FROM payments WHERE booking_id IN (SELECT b.id FROM bookings b JOIN users u ON u.id = b.user_id WHERE u.email = $1)`,
      [email],
    );
    await query(
      `DELETE FROM bookings WHERE user_id IN (SELECT id FROM users WHERE email = $1)`,
      [email],
    );
    await query('DELETE FROM promo_codes WHERE code = $1', [promoCode]);
    await query('DELETE FROM events WHERE title LIKE $1', [`[E2E_${tag}]%`]);
    await query('DELETE FROM users WHERE email = $1', [email]);
    await closePool();
  });

  test('1.Register -> 2.Login -> 3.Browse -> 4.View -> 5.Select -> 6.Promo -> 7.Book -> 8.MyBookings -> 9.Pay -> 10.Confirmed -> 11.Refund -> 12.Refunded', async () => {
    // 1. Register
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Journey Customer',
      email,
      password,
      role: 'CUSTOMER',
    });
    expect(reg.status).toBe(201);

    // 2. Login
    const login = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(login.status).toBe(200);
    const token = login.body.data.token;

    // 3. Browse published events
    const browse = await request(app).get(`/api/v1/events?search=${encodeURIComponent(`[E2E_${tag}]`)}`);
    expect(browse.status).toBe(200);
    expect(browse.body.data.events).toHaveLength(1);
    const eventSummary = browse.body.data.events[0];

    // 4. View event details
    const detail = await request(app).get(`/api/v1/events/${eventSummary.id}`);
    expect(detail.status).toBe(200);
    const vipTier = detail.body.data.event.ticket_types.find((t) => t.tier_type === 'VIP');
    expect(vipTier).toBeDefined();

    // 5 & 6. Select 1 VIP ticket & validate promo (20% off 250,000 = 50,000 discount -> 200,000)
    const promoPreview = await request(app)
      .post('/api/v1/promos/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventId: eventSummary.id,
        code: promoCode,
        subtotalPaisa: vipTier.price_paisa,
      });
    expect(promoPreview.status).toBe(200);
    expect(promoPreview.body.data.discountPaisa).toBe('50000');
    expect(promoPreview.body.data.finalAmountPaisa).toBe('200000');

    // 7. Create booking
    const bookRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `e2e-book-${tag}`)
      .send({
        eventId: eventSummary.id,
        items: [{ ticketTypeId: vipTier.id, quantity: 1 }],
        promoCode,
      });
    expect(bookRes.status).toBe(201);
    const bookingId = bookRes.body.data.booking.id;
    expect(bookRes.body.data.booking.status).toBe('PENDING');

    // 8. View My Bookings
    const myBookings = await request(app)
      .get('/api/v1/bookings/my')
      .set('Authorization', `Bearer ${token}`);
    expect(myBookings.status).toBe(200);
    expect(myBookings.body.data.bookings.some((b) => b.id === bookingId)).toBe(true);

    // 9. Pay
    const payRes = await request(app)
      .post(`/api/v1/bookings/${bookingId}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `e2e-pay-${tag}`)
      .send({ paymentMethod: 'CARD' });
    expect(payRes.status).toBe(200);
    expect(payRes.body.data.booking.status).toBe('CONFIRMED');
    expect(payRes.body.data.payment.amount_paisa).toBe('200000');
    expect(payRes.body.data.payment.platform_fee_paisa).toBe('20000');

    // 10. View confirmed booking details
    const confirmedDetail = await request(app)
      .get(`/api/v1/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(confirmedDetail.status).toBe(200);
    expect(confirmedDetail.body.data.booking.status).toBe('CONFIRMED');
    expect(confirmedDetail.body.data.booking.payments).toHaveLength(1);

    // 11. Request refund (7 days ahead -> 100% refund)
    const refundRes = await request(app)
      .post(`/api/v1/bookings/${bookingId}/refund`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `e2e-ref-${tag}`)
      .send({});
    expect(refundRes.status).toBe(200);
    expect(refundRes.body.data.refund.refund_percentage).toBe(100);
    expect(refundRes.body.data.refund.refund_amount_paisa).toBe('200000');

    // 12. View refund status
    const refundedDetail = await request(app)
      .get(`/api/v1/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(refundedDetail.status).toBe(200);
    expect(refundedDetail.body.data.booking.status).toBe('REFUNDED');
    expect(refundedDetail.body.data.booking.refunds).toHaveLength(1);
  });
});
