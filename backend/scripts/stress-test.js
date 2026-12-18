import http from 'node:http';
import app from '../src/app.js';
import { runMigrations } from '../src/database/migrate.js';
import { closePool, query } from '../src/database/pool.js';
import { DEMO_ACCOUNTS, seedDatabase } from '../src/database/seed.js';

async function apiFetch(baseUrl, path, { method = 'GET', token = null, body = null, headers = {} } = {}) {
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

function summarizeStatuses(settledResults) {
  const counts = {};
  let fulfilled = 0;
  let rejected = 0;

  for (const item of settledResults) {
    if (item.status === 'fulfilled') {
      fulfilled += 1;
      const code = String(item.value.status);
      counts[code] = (counts[code] ?? 0) + 1;
    } else {
      rejected += 1;
    }
  }
  return { fulfilled, rejected, statusCounts: counts };
}

async function main() {
  await runMigrations({ logger: { info: () => {} } });
  await seedDatabase({ logger: { info: () => {} } });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  const runTag = Date.now();
  const startsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  try {
    const orgLogin = await apiFetch(baseUrl, '/auth/login', {
      method: 'POST',
      body: {
        email: DEMO_ACCOUNTS.organizer.email,
        password: DEMO_ACCOUNTS.organizer.password,
      },
    });
    const organizerToken = orgLogin.body.data.token;

    // Register 150 independent customers in parallel batches
    const customerTokens = [];
    for (let batchStart = 0; batchStart < 150; batchStart += 25) {
      const batch = await Promise.all(
        Array.from({ length: 25 }, (_, offset) => {
          const idx = batchStart + offset;
          return apiFetch(baseUrl, '/auth/register', {
            method: 'POST',
            body: {
              name: `Stress Buyer ${idx}`,
              email: `stress_${runTag}_${idx}@stresstest.local`,
              password: 'Password123!',
              role: 'CUSTOMER',
            },
          });
        }),
      );
      for (const r of batch) {
        if (r.status !== 201) {
          throw new Error(`Failed registering stress customer: status=${r.status}`);
        }
        customerTokens.push(r.body.data.token);
      }
    }

    // Create Event 1: Regular 100, VIP 50
    const ev1 = await apiFetch(baseUrl, '/events', {
      method: 'POST',
      token: organizerToken,
      body: {
        title: `[STRESS_${runTag}] Main 150-Seat Hall`,
        venue: 'Main Arena',
        startsAt,
        totalCapacity: 150,
      },
    });
    const event1Id = ev1.body.data.event.id;

    const reg1 = await apiFetch(baseUrl, `/events/${event1Id}/ticket-types`, {
      method: 'POST',
      token: organizerToken,
      body: { tierType: 'REGULAR', name: 'Regular', pricePaisa: '100000', capacity: 100 },
    });
    const reg1Id = reg1.body.data.ticketType.id;

    const vip1 = await apiFetch(baseUrl, `/events/${event1Id}/ticket-types`, {
      method: 'POST',
      token: organizerToken,
      body: { tierType: 'VIP', name: 'VIP', pricePaisa: '250000', capacity: 50 },
    });
    const vip1Id = vip1.body.data.ticketType.id;

    await apiFetch(baseUrl, `/events/${event1Id}/publish`, { method: 'POST', token: organizerToken });

    // TASK 1: 150 simultaneous requests for 100 Regular seats
    const t1Results = await Promise.allSettled(
      customerTokens.map((token) =>
        apiFetch(baseUrl, '/bookings', {
          method: 'POST',
          token,
          body: { eventId: event1Id, items: [{ ticketTypeId: reg1Id, quantity: 1 }] },
        }),
      ),
    );
    const t1Summary = summarizeStatuses(t1Results);
    const t1DbTier = await query(
      `SELECT capacity, reserved_quantity, sold_quantity,
              (capacity - reserved_quantity - sold_quantity)::int AS remaining
       FROM ticket_types WHERE id = $1`,
      [reg1Id],
    );

    // TASK 2: Last-seat test (1 remaining seat, 50 concurrent requests)
    const ev2 = await apiFetch(baseUrl, '/events', {
      method: 'POST',
      token: organizerToken,
      body: {
        title: `[STRESS_${runTag}] Last Seat Hall`,
        venue: 'Studio',
        startsAt,
        totalCapacity: 1,
      },
    });
    const event2Id = ev2.body.data.event.id;
    const reg2 = await apiFetch(baseUrl, `/events/${event2Id}/ticket-types`, {
      method: 'POST',
      token: organizerToken,
      body: { tierType: 'REGULAR', name: 'Last Seat', pricePaisa: '50000', capacity: 1 },
    });
    const reg2Id = reg2.body.data.ticketType.id;
    await apiFetch(baseUrl, `/events/${event2Id}/publish`, { method: 'POST', token: organizerToken });

    const t2Results = await Promise.allSettled(
      customerTokens.slice(0, 50).map((token) =>
        apiFetch(baseUrl, '/bookings', {
          method: 'POST',
          token,
          body: { eventId: event2Id, items: [{ ticketTypeId: reg2Id, quantity: 1 }] },
        }),
      ),
    );
    const t2Summary = summarizeStatuses(t2Results);
    const t2DbTier = await query(
      `SELECT capacity, reserved_quantity, sold_quantity,
              (capacity - reserved_quantity - sold_quantity)::int AS remaining
       FROM ticket_types WHERE id = $1`,
      [reg2Id],
    );

    // TASK 3: Mixed inventory (150 Regular vs 100 + 100 VIP vs 50)
    const ev3 = await apiFetch(baseUrl, '/events', {
      method: 'POST',
      token: organizerToken,
      body: {
        title: `[STRESS_${runTag}] Mixed Inventory Hall`,
        venue: 'Grand Hall',
        startsAt,
        totalCapacity: 150,
      },
    });
    const event3Id = ev3.body.data.event.id;
    const reg3 = await apiFetch(baseUrl, `/events/${event3Id}/ticket-types`, {
      method: 'POST',
      token: organizerToken,
      body: { tierType: 'REGULAR', name: 'Regular', pricePaisa: '100000', capacity: 100 },
    });
    const vip3 = await apiFetch(baseUrl, `/events/${event3Id}/ticket-types`, {
      method: 'POST',
      token: organizerToken,
      body: { tierType: 'VIP', name: 'VIP', pricePaisa: '250000', capacity: 50 },
    });
    await apiFetch(baseUrl, `/events/${event3Id}/publish`, { method: 'POST', token: organizerToken });

    const reg3Id = reg3.body.data.ticketType.id;
    const vip3Id = vip3.body.data.ticketType.id;
    const mixedRequests = [
      ...customerTokens.map((token) =>
        apiFetch(baseUrl, '/bookings', {
          method: 'POST',
          token,
          body: { eventId: event3Id, items: [{ ticketTypeId: reg3Id, quantity: 1 }] },
        }),
      ),
      ...customerTokens.slice(0, 100).map((token) =>
        apiFetch(baseUrl, '/bookings', {
          method: 'POST',
          token,
          body: { eventId: event3Id, items: [{ ticketTypeId: vip3Id, quantity: 1 }] },
        }),
      ),
    ];
    const t3Results = await Promise.allSettled(mixedRequests);
    const t3Summary = summarizeStatuses(t3Results);
    const t3DbTiers = await query(
      `SELECT tier_type, capacity, reserved_quantity, sold_quantity,
              (capacity - reserved_quantity - sold_quantity)::int AS remaining
       FROM ticket_types WHERE event_id = $1 ORDER BY tier_type ASC`,
      [event3Id],
    );

    console.log(
      JSON.stringify(
        {
          task1_150_requests_100_cap: { ...t1Summary, dbTier: t1DbTier.rows[0] },
          task2_50_requests_1_cap: { ...t2Summary, dbTier: t2DbTier.rows[0] },
          task3_250_mixed_requests: { ...t3Summary, dbTiers: t3DbTiers.rows },
        },
        null,
        2,
      ),
    );
  } finally {
    await query(
      `DELETE FROM bookings WHERE event_id IN (SELECT id FROM events WHERE title LIKE $1)`,
      [`[STRESS_${runTag}]%`],
    );
    await query(`DELETE FROM events WHERE title LIKE $1`, [`[STRESS_${runTag}]%`]);
    await query(`DELETE FROM users WHERE email LIKE $1`, [`stress_${runTag}_%@stresstest.local`]);
    await new Promise((resolve) => server.close(resolve));
    await closePool();
  }
}

main().catch((err) => {
  console.error('Stress test failed:', err);
  process.exit(1);
});
