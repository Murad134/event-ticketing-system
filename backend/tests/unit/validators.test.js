import { parseEnv } from '../../src/config/env.js';
import {
  loginSchema,
  paginationQuerySchema,
  registerSchema,
  uuidParamSchema,
} from '../../src/validators/auth.validator.js';

describe('Zod environment and auth validators', () => {
  test('parseEnv validates required env vars and applies defaults', () => {
    const parsed = parseEnv({
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/event_ticketing',
      JWT_SECRET: 'a-very-secure-secret-with-at-least-32-characters',
    });

    expect(parsed.PORT).toBe(4000);
    expect(parsed.RESERVATION_TTL_MINUTES).toBe(10);
    expect(parsed.PLATFORM_FEE_PERCENT).toBe(10);
    expect(parsed.DB_SSL).toBe(false);
  });

  test('parseEnv rejects short JWT_SECRET', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/event_ticketing',
        JWT_SECRET: 'too-short',
      }),
    ).toThrow(/JWT_SECRET/);
  });

  test('registerSchema normalizes email and forbids ADMIN self-registration', () => {
    const valid = registerSchema.parse({
      name: 'Alice Buyer',
      email: 'Alice@Example.COM',
      password: 'Password123!',
    });
    expect(valid.email).toBe('alice@example.com');
    expect(valid.role).toBe('CUSTOMER');

    const adminAttempt = registerSchema.safeParse({
      name: 'Bad Actor',
      email: 'bad@example.com',
      password: 'Password123!',
      role: 'ADMIN',
    });
    expect(adminAttempt.success).toBe(false);
  });

  test('loginSchema, uuidParamSchema, and paginationQuerySchema validate inputs', () => {
    expect(loginSchema.safeParse({ email: 'not-an-email', password: '' }).success).toBe(false);
    expect(uuidParamSchema.safeParse({ id: 'invalid-uuid' }).success).toBe(false);
    expect(
      uuidParamSchema.safeParse({ id: '550e8400-e29b-41d4-a716-446655440000' }).success,
    ).toBe(true);
    expect(paginationQuerySchema.parse({ page: '2', limit: '25' })).toEqual({
      page: 2,
      limit: 25,
    });
  });
});
