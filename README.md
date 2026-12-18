# Event Ticketing System (StageLedger)

A transactional, concurrency-safe **Event Ticketing Backend & React Box-Office Frontend** built as a JavaScript (ES Modules) modular monolith backed by PostgreSQL.

## Original Problem

> *"At our last concert, we sold 120 tickets for a 100-seat hall. People also reserve seats and never pay, so real buyers can't get them. We sell VIP and Regular tickets, sometimes with promo codes that have a usage limit. Organizers want to see how many tickets they've sold and how much they'll earn after our 10% platform fee. Refunds have been a mess."*

## Key Features

- **Zero Overbooking Under Concurrency**: Atomic conditional PostgreSQL `UPDATE` statements + `CHECK (reserved_quantity + sold_quantity <= capacity)` + deterministic ascending `ticket_type_id` row locking prevent deadlocks and overselling across simultaneous bursts.
- **Automatic Reservation Expiration (10-Minute Hold)**: Unpaid `PENDING` bookings expire automatically after 10 minutes via a `node-cron` worker (`SELECT ... FOR UPDATE SKIP LOCKED`) and lazy expiration checks on read/pay/cancel.
- **VIP & Regular Ticket Tiers**: Independent pricing (`BIGINT` paisa) and capacity tracking (`capacity`, `reserved_quantity`, `sold_quantity`) bounded by `events.total_capacity`.
- **Promo Code Lifecycle (`RESERVED -> CONSUMED | RELEASED`)**: Supports `PERCENTAGE` and `FIXED` discounts, global `max_uses`, per-customer `max_uses_per_user`, `min_purchase_paisa`, and validity windows (`valid_from`..`valid_until`).
- **Deterministic Refund Policy & 10% Platform Fee**: Time-window refunds (`>=48h: 100%`, `24h–<48h: 50%`, `<24h: 0%`, `CANCELLED event: 100%`) with proportional platform fee reversals and immutable payment/refund ledgers.
- **Organizer Sales & Earnings Reports**: Exact integer-paisa breakdowns (`Gross - Platform Fees - Refunds + Reversed Fees`) and per-tier ticket counts.
- **Role-Based Auth & Validation**: `CUSTOMER`, `ORGANIZER`, `ADMIN` RBAC, `bcrypt` hashing, JWT with token revocation (`revoked_tokens`), Zod validation, and Swagger UI (`/api-docs`).
- **React Frontend**: Browse & filter published events, reserve VIP/Regular seats with live promo previews, manage `"My Bookings"` (countdown timer, simulated payment, cancel hold, request refund), plus Organizer & Admin consoles.

## Architecture

Modular monolith in `backend/src/` sharing a single `pg.Pool` and explicit `withTransaction()` ACID boundaries:

```text
React SPA (Vite + Tailwind + TanStack Query + Axios)
        │  HTTP / JSON + JWT
        ▼
Express.js API (/api/v1) + Helmet + CORS + Rate Limit + Zod + Swagger (/api-docs)
        │
        ├── auth        (users, revoked_tokens, JWT + bcrypt + RBAC)
        ├── events      (events lifecycle: DRAFT -> PUBLISHED -> CANCELLED | COMPLETED)
        ├── ticketTypes (VIP / REGULAR capacities & pricing)
        ├── promos      (promo_codes, promo_code_usages)
        ├── bookings    (bookings, booking_items, atomic reservations)
        ├── payments    (payments, refunds, refund policy engine)
        ├── reports     (read-only organizer sales & net earnings)
        └── jobs        (node-cron expiration worker using FOR UPDATE SKIP LOCKED)
        │
        ▼
PostgreSQL 18 (ACID transactions, CHECK constraints, partial unique indexes)
```

## Technology Stack

- **Backend**: Node.js (ESM), Express.js, PostgreSQL (`pg`, raw parameterized SQL), JWT (`jsonwebtoken`), `bcrypt`, `zod`, `node-cron`, `swagger-jsdoc`, `swagger-ui-express`, `helmet`, `cors`, `express-rate-limit`
- **Frontend**: React 19, Vite 6, Tailwind CSS 4, React Router 7, Axios, TanStack Query 5, React Hook Form, Zod, Lucide icons
- **Testing**: Jest (`--experimental-vm-modules`), Supertest, native `fetch` HTTP stress script

## Folder Structure

```text
event-ticketing-system/
├── docker-compose.yml
├── README.md
├── DECISIONS.md
├── backend/
│   ├── .env.example
│   ├── jest.config.js
│   ├── package.json
│   ├── scripts/
│   │   └── stress-test.js
│   ├── src/
│   │   ├── app.js
│   │   ├── server.js
│   │   ├── config/          # env.js (Zod), database.js, swagger.js
│   │   ├── database/        # pool.js, migrate.js, seed.js, migrations/001..003.sql
│   │   ├── jobs/            # expirationWorker.js, scheduler.js, worker.js
│   │   ├── middleware/      # auth.middleware.js, validate.js, errorHandler.js
│   │   ├── modules/         # auth, events, ticketTypes, promos, bookings, payments, reports
│   │   ├── routes/          # auth, events, ticketTypes, promos, bookings, reports, health
│   │   ├── utils/           # errors.js, jwt.js, money.js (BigInt paisa), response.js
│   │   └── validators/      # Zod schemas for all endpoints
│   └── tests/
│       ├── unit/            # money, refundPolicy, validators, eventValidators, promoAndBooking
│       └── integration/     # auth, events, bookings, paymentsAndRefunds, audit, e2eJourney
└── frontend/
    ├── .env.example
    ├── vite.config.js
    └── src/
        ├── assets/          # BrandMark.jsx
        ├── components/      # Navbar, EventCard, StatusBadge, ConfirmDialog, etc.
        ├── contexts/        # AuthContext.jsx, ToastContext.jsx
        ├── hooks/           # useAuth.js, useToast.js, useCountdown.js
        ├── layouts/         # MainLayout.jsx
        ├── pages/           # EventsPage, EventDetailPage, MyBookingsPage, Login, Register, OrganizerDashboard, AdminDashboard
        ├── services/        # apiClient.js (Axios) & domain API wrappers
        └── utils/           # formatMoney.js (BigInt paisa -> ৳), date.js
```

## Database ER Diagram

```mermaid
erDiagram
    USERS ||--o{ REVOKED_TOKENS : "revokes"
    USERS ||--o{ EVENTS : "organizes"
    USERS ||--o{ PROMO_CODES : "creates"
    USERS ||--o{ BOOKINGS : "places"

    EVENTS ||--|{ TICKET_TYPES : "defines"
    EVENTS ||--o{ PROMO_CODES : "scopes"
    EVENTS ||--o{ BOOKINGS : "receives"

    PROMO_CODES ||--o{ BOOKINGS : "discounts"
    PROMO_CODES ||--o{ PROMO_CODE_USAGES : "tracks"

    BOOKINGS ||--|{ BOOKING_ITEMS : "contains"
    TICKET_TYPES ||--o{ BOOKING_ITEMS : "allocated_in"
    BOOKINGS ||--o| PROMO_CODE_USAGES : "uses"
    BOOKINGS ||--o{ PAYMENTS : "paid_by"
    BOOKINGS ||--o{ REFUNDS : "refunded_for"
    PAYMENTS ||--o| REFUNDS : "reversed_by"
```

## Booking Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING: POST /bookings (10-min hold, seats reserved, promo RESERVED)
    PENDING --> CONFIRMED: POST /bookings/:id/pay (seats sold, promo CONSUMED)
    PENDING --> EXPIRED: Cron worker or lazy check after expires_at (seats & promo RELEASED)
    PENDING --> CANCELLED: POST /bookings/:id/cancel or Event Cancelled (seats & promo RELEASED)
    CONFIRMED --> REFUNDED: POST /bookings/:id/refund or Event Cancelled (seats released, promo stays CONSUMED)
```

## Inventory Strategy

- **Capacity Sum Rule**: Locking the parent `events` row (`FOR UPDATE`) when adding/updating ticket types guarantees `SUM(ticket_types.capacity) <= events.total_capacity` and prevents lowering capacity below `reserved_quantity + sold_quantity`.
- **Atomic Reservation**: Booking creation sorts requested `items` by `ticketTypeId ASC`, locks `ticket_types` rows in ascending order (`FOR UPDATE`), and executes:
  ```sql
  UPDATE ticket_types
  SET reserved_quantity = reserved_quantity + $1, updated_at = NOW()
  WHERE id = $2 AND event_id = $3
    AND (reserved_quantity + sold_quantity + $1) <= capacity
  RETURNING ...;
  ```
- **DB Guardrail**: `CONSTRAINT chk_ticket_types_inventory CHECK (reserved_quantity + sold_quantity <= capacity)`.

## Promo, Refund & Financial Policies

- **Promo Lifecycle**:
  - Validated & incremented atomically on booking creation (`promo_code_usages.status = 'RESERVED'`).
  - **Released (`RELEASED`, `used_count - 1`)** if a `PENDING` booking expires or is cancelled before payment.
  - **Consumed (`CONSUMED`)** on payment confirmation and **not restored** after refunds (prevents promo abuse).
- **Refund Policy**:
  - Event `CANCELLED`: **100%** refund.
  - `>= 48` hours before `starts_at`: **100%** refund.
  - `>= 24` and `< 48` hours before `starts_at`: **50%** refund.
  - `< 24` hours before `starts_at`: **0%** (request rejected with `422 REFUND_WINDOW_CLOSED`; booking stays confirmed).
- **Financial Calculations (`BIGINT` Paisa, `100` paisa = `৳1.00`)**:
  - Platform fee = `10%` of actual successful payment (half-up integer rounding: `(amount * 10n + 50n) / 100n`).
  - Reversed platform fee = `10%` of refunded amount (`100%` of fee on full refund; `50%` proportional fee reversal on 50% refund).
  - **Organizer Net Earnings** = `Gross Payments - Platform Fees - Refunds + Reversed Platform Fees`.
  - *Example*: `৳900.00` (`90,000` paisa) payment -> `৳90.00` fee -> 50% refund (`৳450.00`) -> `৳45.00` fee reversal -> **Net Earnings = `৳405.00` (`40,500` paisa)**.

---

## Setup & Running Locally

### Prerequisites

- **Node.js** >= 20
- **Docker Desktop** (recommended) or local **PostgreSQL 18**

### 1. Environment Setup

Copy the example environment files:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

`backend/.env.example` (defaults match `docker-compose.yml` on port `5433` to avoid colliding with a native Windows PostgreSQL on `5432`):

```dotenv
NODE_ENV=development
PORT=4000
CORS_ORIGIN=http://localhost:5173

DATABASE_URL=postgresql://postgres:postgres@localhost:5433/event_ticketing
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/event_ticketing_test
DB_POOL_MAX=30
DB_IDLE_TIMEOUT_MS=30000
DB_CONNECTION_TIMEOUT_MS=15000
DB_SSL=false

JWT_SECRET=replace-with-a-long-random-secret-key-at-least-32-chars
JWT_EXPIRES_IN=24h
BCRYPT_ROUNDS=12

RESERVATION_TTL_MINUTES=10
PLATFORM_FEE_PERCENT=10
```

### 2. Start PostgreSQL & Install Dependencies

```bash
docker compose up -d
# Create test database (used when NODE_ENV=test)
docker exec event_ticketing_pg psql -U postgres -c "CREATE DATABASE event_ticketing_test;"

cd backend && npm install
cd ../frontend && npm install
```

### 3. Run Migrations & Seed Demo Data

```bash
cd backend
npm run migrate
npm run seed
```

### 4. Start Backend, Worker & Frontend

- **Backend API (includes embedded `node-cron` expiration worker)**:
  ```bash
  cd backend
  npm run dev
  ```
- **Optional Standalone Expiration Worker** (safe to run concurrently alongside API instances via `FOR UPDATE SKIP LOCKED`):
  ```bash
  cd backend
  npm run worker
  ```
- **Frontend SPA**:
  ```bash
  cd frontend
  npm run dev
  ```

### Useful URLs

- **Frontend App**: `http://localhost:5173`
- **Backend API Base**: `http://localhost:4000/api/v1`
- **Swagger / OpenAPI Docs**: `http://localhost:4000/api-docs` (JSON spec: `/api-docs.json`)
- **Health Check**: `http://localhost:4000/api/v1/health`

### Demo Credentials (Seeded)

| Role | Email | Password |
|---|---|---|
| `ADMIN` | `admin@ticketing.local` | `Password123!` |
| `ORGANIZER` | `organizer@ticketing.local` | `Password123!` |
| `CUSTOMER` | `customer@ticketing.local` | `Password123!` |

Seeded event: **Grand Symphony Live Concert** (`100` seats: `20` VIP @ `৳2,500.00`, `80` Regular @ `৳1,000.00`) + promo code `EARLYBIRD20` (`20%` off, `25` max uses).

---

## Testing & Concurrency Proof

### Test Commands

```bash
cd backend
npm test              # Full unit + PostgreSQL integration + concurrency + E2E suite (11 suites, 41 tests)
npm run test:unit     # Pure unit tests (money, refund policy, Zod validators)
npm run test:integration
npm run stress-test   # Standalone real-HTTP burst stress script (150 + 50 + 250 concurrent requests)
```

```bash
cd frontend
npm run build         # Production Vite + Tailwind bundle verification
```

### Observed Concurrency Test Results (`npm run stress-test`)

| Scenario | Total Requests | `201 Created` | `409 Conflict` | `reserved_quantity` | `sold_quantity` | `remaining` |
|---|---:|---:|---:|---:|---:|---:|
| **150 simultaneous requests for 100 Regular seats** | 150 | **100** | **50** | `100` | `0` | **`0`** |
| **50 simultaneous requests for 1 last seat** | 50 | **1** | **49** | `1` | `0` | **`0`** |
| **250 mixed requests (`150` Regular / `100` + `100` VIP / `50`)** | 250 | **150** | **100** | Regular `100`, VIP `50` | `0` | **`0`** |

---

## Decisions

Key architectural decisions, documented assumptions (including partial-value refund seat release, proportional platform fee reversal, promo usage lifecycle, and `BIGINT` paisa arithmetic), known limitations, and future improvements are detailed in [DECISIONS.md](file:///d:/craftcode/DECISIONS.md).
