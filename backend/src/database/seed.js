import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcrypt';
import { env } from '../config/env.js';
import { closePool, withTransaction } from './pool.js';

const __filename = fileURLToPath(import.meta.url);

export const DEMO_ACCOUNTS = {
  admin: {
    name: 'Platform Admin',
    email: 'admin@ticketing.local',
    password: 'Password123!',
    role: 'ADMIN',
  },
  organizer: {
    name: 'Demo Concert Organizer',
    email: 'organizer@ticketing.local',
    password: 'Password123!',
    role: 'ORGANIZER',
  },
  customer: {
    name: 'Demo Ticket Buyer',
    email: 'customer@ticketing.local',
    password: 'Password123!',
    role: 'CUSTOMER',
  },
};

async function upsertDemoUser(client, user) {
  const passwordHash = await bcrypt.hash(user.password, env.BCRYPT_ROUNDS);
  const result = await client.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO UPDATE
       SET name = EXCLUDED.name,
           role = EXCLUDED.role,
           updated_at = NOW()
     RETURNING id, name, email, role, created_at`,
    [user.name, user.email.toLowerCase(), passwordHash, user.role],
  );
  return result.rows[0];
}

export async function seedDatabase({ logger = console } = {}) {
  return withTransaction(async (client) => {
    const admin = await upsertDemoUser(client, DEMO_ACCOUNTS.admin);
    const organizer = await upsertDemoUser(client, DEMO_ACCOUNTS.organizer);
    const customer = await upsertDemoUser(client, DEMO_ACCOUNTS.customer);

    const existingEventResult = await client.query(
      `SELECT id, title, status, total_capacity
       FROM events
       WHERE organizer_id = $1 AND title = $2
       LIMIT 1`,
      [organizer.id, 'Grand Symphony Live Concert'],
    );

    let event = existingEventResult.rows[0];
    if (!event) {
      const startsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const eventResult = await client.query(
        `INSERT INTO events (organizer_id, title, description, venue, starts_at, total_capacity, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'PUBLISHED')
         RETURNING id, organizer_id, title, venue, starts_at, total_capacity, status`,
        [
          organizer.id,
          'Grand Symphony Live Concert',
          'An unforgettable evening in our 100-seat acoustic concert hall with VIP front-row and Regular seating.',
          'Main Concert Hall (100 Seats)',
          startsAt,
          100,
        ],
      );
      event = eventResult.rows[0];
    }

    const vipResult = await client.query(
      `INSERT INTO ticket_types (event_id, tier_type, name, price_paisa, capacity)
       VALUES ($1, 'VIP', 'VIP Front Row', $2, $3)
       ON CONFLICT (event_id, tier_type) DO NOTHING
       RETURNING id, tier_type, name, price_paisa, capacity`,
      [event.id, '250000', 20],
    );

    const regularResult = await client.query(
      `INSERT INTO ticket_types (event_id, tier_type, name, price_paisa, capacity)
       VALUES ($1, 'REGULAR', 'Regular Seating', $2, $3)
       ON CONFLICT (event_id, tier_type) DO NOTHING
       RETURNING id, tier_type, name, price_paisa, capacity`,
      [event.id, '100000', 80],
    );

    const promoUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const promoResult = await client.query(
      `INSERT INTO promo_codes (
         event_id, created_by, code, discount_type, discount_value, max_uses, valid_until, is_active
       )
       VALUES ($1, $2, $3, 'PERCENTAGE', $4, $5, $6, TRUE)
       ON CONFLICT (code) DO NOTHING
       RETURNING id, code, discount_type, discount_value, max_uses`,
      [event.id, organizer.id, 'EARLYBIRD20', '20', 25, promoUntil],
    );

    logger.info('Seed completed successfully (users, published event, VIP & Regular ticket types, promo code).');

    return {
      users: { admin, organizer, customer },
      event,
      ticketTypes: {
        vip: vipResult.rows[0] ?? null,
        regular: regularResult.rows[0] ?? null,
      },
      promoCode: promoResult.rows[0] ?? null,
    };
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  seedDatabase()
    .then(() => closePool())
    .catch(async (err) => {
      console.error('Seeding failed:', err.message);
      await closePool();
      process.exit(1);
    });
}
