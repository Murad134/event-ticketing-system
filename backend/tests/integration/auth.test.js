import request from 'supertest';
import app from '../../src/app.js';
import { runMigrations } from '../../src/database/migrate.js';
import { closePool, query } from '../../src/database/pool.js';
import { DEMO_ACCOUNTS, seedDatabase } from '../../src/database/seed.js';

describe('Auth & Health Integration Tests', () => {
  beforeAll(async () => {
    await runMigrations({ logger: { info: () => {} } });
    await seedDatabase({ logger: { info: () => {} } });
  });

  afterAll(async () => {
    await query("DELETE FROM users WHERE email LIKE '%@authtest.local'");
    await closePool();
  });

  test('GET /api/v1/health reports connected database', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.database).toBe('connected');
  });

  test('POST /api/v1/auth/register creates customer without exposing password_hash', async () => {
    const email = `buyer_${Date.now()}@authtest.local`;
    const res = await request(app).post('/api/v1/auth/register').send({
      name: 'Test Buyer',
      email,
      password: 'Password123!',
      role: 'CUSTOMER',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.email).toBe(email);
    expect(res.body.data.user.role).toBe('CUSTOMER');
    expect(res.body.data.user.password_hash).toBeUndefined();
  });

  test('POST /api/v1/auth/register rejects duplicate email with 409', async () => {
    const email = `dup_${Date.now()}@authtest.local`;
    await request(app).post('/api/v1/auth/register').send({
      name: 'First User',
      email,
      password: 'Password123!',
    });

    const dup = await request(app).post('/api/v1/auth/register').send({
      name: 'Second User',
      email,
      password: 'Password123!',
    });

    expect(dup.status).toBe(409);
    expect(dup.body.success).toBe(false);
    expect(dup.body.error.code).toBe('EMAIL_TAKEN');
  });

  test('POST /api/v1/auth/register validates body and blocks ADMIN self-registration', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      name: 'A',
      email: 'bad-email',
      password: '123',
      role: 'ADMIN',
    });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('Login, /me, role authorization, and logout token invalidation work end-to-end', async () => {
    const loginCustomer = await request(app).post('/api/v1/auth/login').send({
      email: DEMO_ACCOUNTS.customer.email,
      password: DEMO_ACCOUNTS.customer.password,
    });
    expect(loginCustomer.status).toBe(200);
    expect(loginCustomer.body.data.user.password_hash).toBeUndefined();

    const customerToken = loginCustomer.body.data.token;

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe(DEMO_ACCOUNTS.customer.email);

    // CUSTOMER blocked from organizer endpoint
    const orgCheckBlocked = await request(app)
      .get('/api/v1/auth/organizer-check')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(orgCheckBlocked.status).toBe(403);

    // Logout revokes token
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(logoutRes.status).toBe(200);

    // Reusing revoked token fails with 401
    const meAfterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(meAfterLogout.status).toBe(401);
    expect(meAfterLogout.body.error.code).toBe('TOKEN_REVOKED');

    // Organizer and Admin role checks
    const loginOrg = await request(app).post('/api/v1/auth/login').send({
      email: DEMO_ACCOUNTS.organizer.email,
      password: DEMO_ACCOUNTS.organizer.password,
    });
    const orgCheckAllowed = await request(app)
      .get('/api/v1/auth/organizer-check')
      .set('Authorization', `Bearer ${loginOrg.body.data.token}`);
    expect(orgCheckAllowed.status).toBe(200);

    const adminBlockedForOrg = await request(app)
      .get('/api/v1/auth/admin-check')
      .set('Authorization', `Bearer ${loginOrg.body.data.token}`);
    expect(adminBlockedForOrg.status).toBe(403);
  });

  test('POST /api/v1/auth/login rejects wrong password with 401', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email: DEMO_ACCOUNTS.customer.email,
      password: 'WrongPassword!',
    });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });
});
