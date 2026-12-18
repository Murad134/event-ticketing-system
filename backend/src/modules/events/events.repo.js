import { query } from '../../database/pool.js';

const SORT_COLUMN_MAP = {
  starts_at: 'e.starts_at',
  created_at: 'e.created_at',
  title: 'e.title',
};

const SORT_ORDER_MAP = {
  asc: 'ASC',
  desc: 'DESC',
};

const EVENT_COLUMNS = `
  e.id,
  e.organizer_id,
  u.name AS organizer_name,
  e.title,
  e.description,
  e.venue,
  e.starts_at,
  e.total_capacity,
  e.status,
  e.cancelled_at,
  e.created_at,
  e.updated_at
`;

export async function createEvent({
  organizerId,
  title,
  description,
  venue,
  startsAt,
  totalCapacity,
}) {
  const result = await query(
    `INSERT INTO events (organizer_id, title, description, venue, starts_at, total_capacity, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT')
     RETURNING id, organizer_id, title, description, venue, starts_at, total_capacity, status, cancelled_at, created_at, updated_at`,
    [organizerId, title, description, venue, startsAt, totalCapacity],
  );
  return result.rows[0];
}

export async function findEventById(id, client = null) {
  const executor = client ?? { query };
  const result = await executor.query(
    `SELECT ${EVENT_COLUMNS}
     FROM events e
     JOIN users u ON u.id = e.organizer_id
     WHERE e.id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function findEventByIdForUpdate(client, id) {
  const result = await client.query(
    `SELECT id, organizer_id, title, description, venue, starts_at, total_capacity, status, cancelled_at, created_at, updated_at
     FROM events
     WHERE id = $1
     FOR UPDATE`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function getEventInventorySummary(client, eventId) {
  const result = await client.query(
    `SELECT
       COUNT(*)::int AS tier_count,
       COALESCE(SUM(capacity), 0)::int AS allocated_capacity,
       COALESCE(SUM(reserved_quantity + sold_quantity), 0)::int AS committed_quantity
     FROM ticket_types
     WHERE event_id = $1`,
    [eventId],
  );
  return result.rows[0];
}

export async function updateEventFields(client, id, fields) {
  const columnMap = {
    title: 'title',
    description: 'description',
    venue: 'venue',
    startsAt: 'starts_at',
    totalCapacity: 'total_capacity',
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
  params.push(id);

  const result = await client.query(
    `UPDATE events
     SET ${setClauses.join(', ')}
     WHERE id = $${idx}
     RETURNING id, organizer_id, title, description, venue, starts_at, total_capacity, status, cancelled_at, created_at, updated_at`,
    params,
  );
  return result.rows[0] ?? null;
}

export async function updateEventStatus(client, id, { status, cancelledAt = null }) {
  const result = await client.query(
    `UPDATE events
     SET status = $1,
         cancelled_at = COALESCE($2, cancelled_at),
         updated_at = NOW()
     WHERE id = $3
     RETURNING id, organizer_id, title, description, venue, starts_at, total_capacity, status, cancelled_at, created_at, updated_at`,
    [status, cancelledAt, id],
  );
  return result.rows[0] ?? null;
}

export async function findEvents({
  status,
  organizerId,
  search,
  venue,
  tierType,
  fromDate,
  toDate,
  minPricePaisa,
  maxPricePaisa,
  inStock,
  sortBy = 'starts_at',
  sortOrder = 'asc',
  page = 1,
  limit = 20,
}) {
  const conditions = [];
  const params = [];
  let idx = 1;

  if (status) {
    conditions.push(`e.status = $${idx}`);
    params.push(status);
    idx += 1;
  }

  if (organizerId) {
    conditions.push(`e.organizer_id = $${idx}`);
    params.push(organizerId);
    idx += 1;
  }

  if (search) {
    conditions.push(`(e.title ILIKE $${idx} OR e.description ILIKE $${idx} OR e.venue ILIKE $${idx})`);
    params.push(`%${search}%`);
    idx += 1;
  }

  if (venue) {
    conditions.push(`e.venue ILIKE $${idx}`);
    params.push(`%${venue}%`);
    idx += 1;
  }

  if (fromDate) {
    conditions.push(`e.starts_at >= $${idx}`);
    params.push(fromDate);
    idx += 1;
  }

  if (toDate) {
    conditions.push(`e.starts_at <= $${idx}`);
    params.push(toDate);
    idx += 1;
  }

  const tierSubConditions = ['tt.event_id = e.id'];
  if (tierType) {
    tierSubConditions.push(`tt.tier_type = $${idx}`);
    params.push(tierType);
    idx += 1;
  }
  if (minPricePaisa !== undefined) {
    tierSubConditions.push(`tt.price_paisa >= $${idx}`);
    params.push(minPricePaisa);
    idx += 1;
  }
  if (maxPricePaisa !== undefined) {
    tierSubConditions.push(`tt.price_paisa <= $${idx}`);
    params.push(maxPricePaisa);
    idx += 1;
  }
  if (inStock === true) {
    tierSubConditions.push('(tt.capacity - tt.reserved_quantity - tt.sold_quantity) > 0');
  }

  if (tierSubConditions.length > 1) {
    conditions.push(`EXISTS (SELECT 1 FROM ticket_types tt WHERE ${tierSubConditions.join(' AND ')})`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderCol = SORT_COLUMN_MAP[sortBy] ?? SORT_COLUMN_MAP.starts_at;
  const orderDir = SORT_ORDER_MAP[sortOrder] ?? SORT_ORDER_MAP.asc;
  const offset = (page - 1) * limit;

  const countResult = await query(
    `SELECT COUNT(*)::int AS total
     FROM events e
     ${whereSql}`,
    params,
  );
  const total = countResult.rows[0].total;

  const listParams = [...params, limit, offset];
  const rowsResult = await query(
    `SELECT ${EVENT_COLUMNS}
     FROM events e
     JOIN users u ON u.id = e.organizer_id
     ${whereSql}
     ORDER BY ${orderCol} ${orderDir}, e.id ASC
     LIMIT $${idx} OFFSET $${idx + 1}`,
    listParams,
  );

  return {
    rows: rowsResult.rows,
    total,
  };
}
