CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. USERS
CREATE TABLE IF NOT EXISTS users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(120) NOT NULL,
    email           VARCHAR(255) NOT NULL UNIQUE,
    password_hash   TEXT NOT NULL,
    role            VARCHAR(20) NOT NULL CHECK (role IN ('CUSTOMER', 'ORGANIZER', 'ADMIN')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. REVOKED JWT TOKENS (Logout / Token Invalidation)
CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti             UUID PRIMARY KEY,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at      TIMESTAMPTZ NOT NULL,
    revoked_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. EVENTS
CREATE TABLE IF NOT EXISTS events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organizer_id    UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    title           VARCHAR(200) NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    venue           VARCHAR(200) NOT NULL,
    starts_at       TIMESTAMPTZ NOT NULL,
    total_capacity  INTEGER NOT NULL CHECK (total_capacity > 0),
    status          VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
                    CHECK (status IN ('DRAFT', 'PUBLISHED', 'CANCELLED', 'COMPLETED')),
    cancelled_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. TICKET TYPES (VIP / REGULAR)
CREATE TABLE IF NOT EXISTS ticket_types (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id          UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    tier_type         VARCHAR(20) NOT NULL CHECK (tier_type IN ('VIP', 'REGULAR')),
    name              VARCHAR(80) NOT NULL,
    price_paisa       BIGINT NOT NULL CHECK (price_paisa >= 0),
    capacity          INTEGER NOT NULL CHECK (capacity > 0),
    reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
    sold_quantity     INTEGER NOT NULL DEFAULT 0 CHECK (sold_quantity >= 0),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_ticket_types_event_tier UNIQUE (event_id, tier_type),
    CONSTRAINT chk_ticket_types_inventory CHECK (reserved_quantity + sold_quantity <= capacity)
);

-- 5. PROMO CODES
CREATE TABLE IF NOT EXISTS promo_codes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id        UUID REFERENCES events(id) ON DELETE CASCADE,
    created_by      UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    code            VARCHAR(40) NOT NULL UNIQUE,
    discount_type   VARCHAR(20) NOT NULL CHECK (discount_type IN ('PERCENTAGE', 'FIXED')),
    discount_value  BIGINT NOT NULL CHECK (discount_value > 0),
    max_uses        INTEGER NOT NULL CHECK (max_uses > 0),
    used_count      INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    valid_from      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    valid_until     TIMESTAMPTZ NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_promo_usage_limit CHECK (used_count <= max_uses),
    CONSTRAINT chk_promo_dates CHECK (valid_until > valid_from),
    CONSTRAINT chk_promo_pct_range CHECK (
        discount_type <> 'PERCENTAGE' OR (discount_value >= 1 AND discount_value <= 100)
    )
);

-- 6. BOOKINGS
CREATE TABLE IF NOT EXISTS bookings (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    event_id            UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
    promo_code_id       UUID REFERENCES promo_codes(id) ON DELETE RESTRICT,
    status              VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                        CHECK (status IN ('PENDING', 'CONFIRMED', 'EXPIRED', 'CANCELLED', 'REFUNDED')),
    subtotal_paisa      BIGINT NOT NULL CHECK (subtotal_paisa >= 0),
    discount_paisa      BIGINT NOT NULL DEFAULT 0 CHECK (discount_paisa >= 0),
    final_amount_paisa  BIGINT NOT NULL CHECK (final_amount_paisa >= 0),
    expires_at          TIMESTAMPTZ NOT NULL,
    confirmed_at        TIMESTAMPTZ,
    cancelled_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_booking_totals CHECK (final_amount_paisa = subtotal_paisa - discount_paisa)
);

-- 7. BOOKING ITEMS
CREATE TABLE IF NOT EXISTS booking_items (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id        UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    ticket_type_id    UUID NOT NULL REFERENCES ticket_types(id) ON DELETE RESTRICT,
    quantity          INTEGER NOT NULL CHECK (quantity > 0),
    unit_price_paisa  BIGINT NOT NULL CHECK (unit_price_paisa >= 0),
    line_total_paisa  BIGINT NOT NULL CHECK (line_total_paisa = unit_price_paisa * quantity),
    CONSTRAINT uq_booking_items_booking_ticket_type UNIQUE (booking_id, ticket_type_id)
);

-- 8. PROMO CODE USAGES
CREATE TABLE IF NOT EXISTS promo_code_usages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    promo_code_id   UUID NOT NULL REFERENCES promo_codes(id) ON DELETE RESTRICT,
    booking_id      UUID NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    discount_paisa  BIGINT NOT NULL CHECK (discount_paisa >= 0),
    status          VARCHAR(20) NOT NULL DEFAULT 'APPLIED' CHECK (status IN ('APPLIED', 'RELEASED')),
    applied_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    released_at     TIMESTAMPTZ
);

-- 9. PAYMENTS
CREATE TABLE IF NOT EXISTS payments (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id          UUID NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
    idempotency_key     VARCHAR(100) NOT NULL UNIQUE,
    amount_paisa        BIGINT NOT NULL CHECK (amount_paisa >= 0),
    platform_fee_paisa  BIGINT NOT NULL CHECK (platform_fee_paisa >= 0),
    status              VARCHAR(20) NOT NULL CHECK (status IN ('SUCCEEDED', 'FAILED')),
    provider_ref        VARCHAR(120),
    paid_at             TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_one_success_per_booking
    ON payments (booking_id)
    WHERE status = 'SUCCEEDED';

-- 10. REFUNDS
CREATE TABLE IF NOT EXISTS refunds (
    id                            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id                    UUID NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
    payment_id                    UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
    idempotency_key               VARCHAR(100) NOT NULL UNIQUE,
    refund_percentage             INTEGER NOT NULL CHECK (refund_percentage IN (0, 50, 100)),
    refund_amount_paisa           BIGINT NOT NULL CHECK (refund_amount_paisa >= 0),
    reversed_platform_fee_paisa   BIGINT NOT NULL CHECK (reversed_platform_fee_paisa >= 0),
    reason                        VARCHAR(40) NOT NULL
                                  CHECK (reason IN ('CUSTOMER_REQUEST', 'EVENT_CANCELLED', 'ADMIN_OVERRIDE')),
    status                        VARCHAR(20) NOT NULL DEFAULT 'SUCCEEDED'
                                  CHECK (status IN ('SUCCEEDED', 'FAILED')),
    created_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_one_success_per_payment
    ON refunds (payment_id)
    WHERE status = 'SUCCEEDED';

-- INDEXES
CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires ON revoked_tokens (expires_at);
CREATE INDEX IF NOT EXISTS idx_events_status_starts ON events (status, starts_at);
CREATE INDEX IF NOT EXISTS idx_events_organizer ON events (organizer_id);
CREATE INDEX IF NOT EXISTS idx_ticket_types_event ON ticket_types (event_id);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_event ON bookings (event_id);
CREATE INDEX IF NOT EXISTS idx_bookings_pending_expiry ON bookings (expires_at) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_promo_usages_promo ON promo_code_usages (promo_code_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments (booking_id);
CREATE INDEX IF NOT EXISTS idx_refunds_booking ON refunds (booking_id);
