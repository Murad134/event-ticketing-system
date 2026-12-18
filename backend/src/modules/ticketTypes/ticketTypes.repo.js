import { query } from '../../database/pool.js';

const TICKET_TYPE_COLUMNS = `
  id,
  event_id,
  tier_type,
  name,
  price_paisa,
  capacity,
  reserved_quantity,
  sold_quantity,
  (capacity - reserved_quantity - sold_quantity)::int AS available_quantity,
  created_at,
  updated_at
`;

export async function listTicketTypesByEventId(eventId, client = null) {
  const executor = client ?? { query };
  const result = await executor.query(
    `SELECT ${TICKET_TYPE_COLUMNS}
     FROM ticket_types
     WHERE event_id = $1
     ORDER BY tier_type ASC, created_at ASC`,
    [eventId],
  );
  return result.rows;
}

export async function listTicketTypesByEventIds(eventIds) {
  if (!eventIds.length) {
    return [];
  }
  const result = await query(
    `SELECT ${TICKET_TYPE_COLUMNS}
     FROM ticket_types
     WHERE event_id = ANY($1::uuid[])
     ORDER BY tier_type ASC, created_at ASC`,
    [eventIds],
  );
  return result.rows;
}

export async function findTicketTypeByIdForUpdate(client, eventId, ticketTypeId) {
  const result = await client.query(
    `SELECT ${TICKET_TYPE_COLUMNS}
     FROM ticket_types
     WHERE id = $1 AND event_id = $2
     FOR UPDATE`,
    [ticketTypeId, eventId],
  );
  return result.rows[0] ?? null;
}

export async function findTicketTypeByEventAndTier(client, eventId, tierType) {
  const result = await client.query(
    `SELECT ${TICKET_TYPE_COLUMNS}
     FROM ticket_types
     WHERE event_id = $1 AND tier_type = $2`,
    [eventId, tierType],
  );
  return result.rows[0] ?? null;
}

export async function getSumOfOtherTicketCapacities(client, eventId, excludeTicketTypeId = null) {
  const result = excludeTicketTypeId
    ? await client.query(
        `SELECT COALESCE(SUM(capacity), 0)::int AS allocated_capacity
         FROM ticket_types
         WHERE event_id = $1 AND id <> $2`,
        [eventId, excludeTicketTypeId],
      )
    : await client.query(
        `SELECT COALESCE(SUM(capacity), 0)::int AS allocated_capacity
         FROM ticket_types
         WHERE event_id = $1`,
        [eventId],
      );

  return result.rows[0].allocated_capacity;
}

export async function createTicketTypeRecord(client, { eventId, tierType, name, pricePaisa, capacity }) {
  const result = await client.query(
    `INSERT INTO ticket_types (event_id, tier_type, name, price_paisa, capacity)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${TICKET_TYPE_COLUMNS}`,
    [eventId, tierType, name, pricePaisa, capacity],
  );
  return result.rows[0];
}

export async function updateTicketTypeRecord(client, { eventId, ticketTypeId, fields }) {
  const columnMap = {
    name: 'name',
    pricePaisa: 'price_paisa',
    capacity: 'capacity',
  };

  const setClauses = [];
  const params = [];
  let idx = 1;

  for (const [key, column] of Object.entries(columnMap)) {
    if (fields[key] !== undefined) {
      setClauses.push(`${column} = $${idx}`);
      params.push(fields[key]);
      idx += 1;
    }
  }

  setClauses.push('updated_at = NOW()');
  params.push(ticketTypeId, eventId);

  const result = await client.query(
    `UPDATE ticket_types
     SET ${setClauses.join(', ')}
     WHERE id = $${idx} AND event_id = $${idx + 1}
     RETURNING ${TICKET_TYPE_COLUMNS}`,
    params,
  );
  return result.rows[0] ?? null;
}
