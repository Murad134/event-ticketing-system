# Architectural & Product Decisions

This document records the assumptions, trade-offs, known limitations, and future improvements for the **Event Ticketing System (StageLedger)**.

---

## 1. Architecture Decisions

- **Modular Monolith (`Express.js` + ES Modules) instead of Microservices**:
  - Keeping `auth`, `events`, `ticketTypes`, `promos`, `bookings`, `payments`, `reports`, and `jobs` inside one process allows cross-domain operations (e.g., reserving seats + consuming promo + inserting booking items, or cancelling an event + refunding confirmed bookings) to share a single PostgreSQL ACID transaction (`withTransaction(client)`).
  - Avoids distributed sagas, eventual consistency bugs, and operational overhead while preserving clean module boundaries (`repo` -> `service` -> `controller` -> `routes`).
- **Raw Parameterized SQL (`pg`) instead of an ORM**:
  - Concurrency-critical patterns (`UPDATE ... WHERE reserved_quantity + sold_quantity + $1 <= capacity RETURNING *`, `FOR UPDATE SKIP LOCKED`, `pg_advisory_xact_lock`) are explicit, auditable, and free of ORM query-generation surprises.

---

## 2. Database & Financial Precision Decisions

- **`BIGINT` Paisa Storage**:
  - All monetary values (`price_paisa`, `subtotal_paisa`, `discount_paisa`, `final_amount_paisa`, `amount_paisa`, `platform_fee_paisa`, `refund_amount_paisa`, `reversed_platform_fee_paisa`) are stored as PostgreSQL `BIGINT` (`100` paisa = `৳1.00`).
  - `src/database/pool.js` overrides `pg` OID `20` (`BIGINT`) to return exact strings rather than JS `Number`, preventing IEEE-754 precision loss. All arithmetic in `src/utils/money.js` uses JS `BigInt` with deterministic half-up rounding: `(amount * pct + 50n) / 100n`.
- **Immutable Payment & Refund Ledgers**:
  - `payments` and `refunds` rows are append-only (`SUCCEEDED` / `FAILED`) enforced by partial unique indexes (`uq_payments_one_success_per_booking` and `uq_refunds_one_success_per_payment`).
- **Purchase-Time Snapshots**:
  - `booking_items` stores `ticket_type_name`, `tier_type`, `unit_price_paisa`, `line_total_paisa`, `discount_allocation_paisa`, and `final_amount_paisa` at booking creation time so later organizer price edits never alter historical bookings or financial reports.

---

## 3. Inventory Concurrency Strategy

- **Two-Layer Defense Against Overbooking**:
  1. **Transactional Locking & Atomic SQL**: `createBooking` sorts requested `items` by `ticketTypeId ASC`, locks `events` (`FOR SHARE`), locks `ticket_types` (`ORDER BY id ASC FOR UPDATE`) to eliminate deadlocks, and executes conditional `UPDATE ticket_types SET reserved_quantity = reserved_quantity + $1 WHERE ... AND (reserved_quantity + sold_quantity + $1) <= capacity`.
  2. **Database Invariant**: `CHECK (reserved_quantity + sold_quantity <= capacity)` guarantees overbooking is impossible even if an external query bypasses service logic.
- **Global Lock Ordering**:
  - All multi-table write transactions follow `events -> bookings -> ticket_types (ASC) -> promo_codes` to prevent circular lock waits across booking creation, payment, cancellation, and event cancellation.

---

## 4. Reservation Expiration Strategy

- **10-Minute Hold (`RESERVATION_TTL_MINUTES=10`)**:
  - Balances checkout completion time with seat availability for real buyers.
- **Hybrid Proactive + Lazy Expiration**:
  - **Proactive (`node-cron` every 30s + startup recovery sweep)**: `src/jobs/expirationWorker.js` selects overdue `PENDING` bookings using `FOR UPDATE SKIP LOCKED`, making multi-worker execution safe and preventing interference with in-flight payments.
  - **Lazy Check**: `payBooking`, `cancelPendingBooking`, `getBookingDetails`, and `getMyBookings` check `expires_at <= NOW()` inside PostgreSQL so a buyer cannot pay at `10:05` between cron ticks.
- **Backend Authority**: All expiration timestamps (`NOW() + INTERVAL '10 minutes'`) and checks use PostgreSQL server clock (`NOW()`), never client clocks.

---

## 5. Payment Simulation & Idempotency

- **Simulated Gateway (`POST /api/v1/bookings/:id/pay`)**:
  - Models real-world payment invariants without external PSP dependencies: validates ownership, rejects expired/non-pending bookings, enforces `Idempotency-Key` via `pg_advisory_xact_lock` + `UNIQUE (idempotency_key)`, converts `reserved_quantity -> sold_quantity`, records `10%` platform fee, and marks promo usage `CONSUMED`.

---

## 6. Promo Usage Handling

- **Reserve at Booking Creation, Release on Expiry/Cancel, Keep on Refund**:
  - Incrementing `promo_codes.used_count` atomically during `POST /bookings` (`promo_code_usages.status = 'RESERVED'`) prevents 50 concurrent buyers from locking a limited promo and then failing at payment.
  - If the unpaid booking expires or is cancelled, `promo_code_usages` transitions to `RELEASED` and `used_count` is decremented (`GREATEST(used_count - 1, 0)`).
  - Once payment succeeds (`CONSUMED`), a subsequent refund **does not restore** promo usage, preventing promo-cycling abuse and preserving campaign budget caps.

---

## 7. Refund Calculations & Documented Ambiguities

| Condition | Refund % | Seat Inventory | Platform Fee Reversal |
|---|---:|---|---|
| Event `CANCELLED` | `100%` | `sold_quantity -= qty` | `100%` of original fee |
| `>= 48h` before start | `100%` | `sold_quantity -= qty` | `100%` of original fee |
| `>= 24h` and `< 48h` | `50%` | `sold_quantity -= qty` | `50%` proportional reversal |
| `< 24h` before start | `0%` | Unchanged (`CONFIRMED`) | `0` (rejected `422`) |

- **Assumption — Seat Release on 50% Refund**: Releasing `sold_quantity` after a 50% refund allows the organizer to resell the physical seat rather than leaving hall capacity deadlocked, while the retained 50% compensates late-cancellation risk.
- **Assumption — Proportional Fee Reversal**: Reversing 50% of the 10% platform fee on a 50% refund aligns with *"10% platform fee on actual successful payments"* (net retained revenue) and keeps `Net = Gross - Fees - Refunds + Reversed Fees` exact.
- **Assumption — Booking-Level Refunds**: Refunds apply to the whole booking rather than individual line items so proportional promo discount math remains unambiguous.

---

## 8. Financial Reporting

- `GET /api/v1/reports/events/:id/summary` aggregates `payments` and `refunds` directly in PostgreSQL using `BIGINT` sums, returning exact paisa strings for `grossPaymentsPaisa`, `platformFeesPaisa`, `refundsPaisa`, `reversedPlatformFeesPaisa`, and `netOrganizerEarningsPaisa` alongside per-tier ticket breakdowns.

---

## 9. Known Limitations

1. **Simulated Payments**: Payment capture is mocked (`CARD` / `WALLET` / `BANK_TRANSFER`) without webhook signatures or asynchronous 3DS settlement.
2. **Whole-Booking Refunds Only**: Partial item-level refunds (e.g., refunding 1 of 3 VIP seats in a single booking) are not supported.
3. **No Individual Ticket QR Codes / Check-In Table**: Tickets are tracked via `booking_items` quantities and `booking_reference`; individual per-seat QR codes (`tickets` table) were omitted to keep booking/refund scope focused.
4. **Synchronous Event Cancellation Loop**: `cancelEvent` reconciles active bookings inside one transaction; events with tens of thousands of confirmed bookings would benefit from queued asynchronous refund batches.
5. **No Automated Frontend Browser Test Suite**: Frontend correctness was verified via Vite production build (`npm run build`) and backend API contract tests (`e2eJourney.test.js`), not Playwright/Cypress browser automation.

---

## 10. Future Improvements

- Integrate Stripe / SSLCommerz PaymentIntents + signed webhooks while keeping the existing idempotent ledger tables.
- Add per-seat QR ticket generation and gate check-in scanning endpoints.
- Add paginated/cursor-based batching for massive event cancellation refunds.
- Add Playwright E2E browser tests and code-splitting (`React.lazy`) to reduce the frontend bundle below 500 kB.
