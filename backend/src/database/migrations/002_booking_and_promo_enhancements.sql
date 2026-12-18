-- 002: Booking snapshots, booking reference, idempotency, and promo lifecycle enhancements

ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS booking_reference VARCHAR(32),
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100);

-- Backfill booking_reference if any rows exist (safe no-op on empty table)
UPDATE bookings
SET booking_reference = 'BK-' || UPPER(SUBSTRING(REPLACE(id::text, '-', ''), 1, 10))
WHERE booking_reference IS NULL;

ALTER TABLE bookings
    ALTER COLUMN booking_reference SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_reference
    ON bookings (booking_reference);

CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_user_idempotency
    ON bookings (user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

ALTER TABLE booking_items
    ADD COLUMN IF NOT EXISTS ticket_type_name VARCHAR(80),
    ADD COLUMN IF NOT EXISTS tier_type VARCHAR(20),
    ADD COLUMN IF NOT EXISTS discount_allocation_paisa BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS final_amount_paisa BIGINT;

UPDATE booking_items
SET ticket_type_name = COALESCE(ticket_type_name, 'Ticket'),
    tier_type = COALESCE(tier_type, 'REGULAR'),
    final_amount_paisa = COALESCE(final_amount_paisa, line_total_paisa - discount_allocation_paisa)
WHERE ticket_type_name IS NULL OR tier_type IS NULL OR final_amount_paisa IS NULL;

ALTER TABLE booking_items
    ALTER COLUMN ticket_type_name SET NOT NULL,
    ALTER COLUMN tier_type SET NOT NULL,
    ALTER COLUMN final_amount_paisa SET NOT NULL;

ALTER TABLE booking_items
    DROP CONSTRAINT IF EXISTS chk_booking_items_tier_type,
    ADD CONSTRAINT chk_booking_items_tier_type CHECK (tier_type IN ('VIP', 'REGULAR')),
    DROP CONSTRAINT IF EXISTS chk_booking_items_discount_nonneg,
    ADD CONSTRAINT chk_booking_items_discount_nonneg CHECK (discount_allocation_paisa >= 0),
    DROP CONSTRAINT IF EXISTS chk_booking_items_final_amount,
    ADD CONSTRAINT chk_booking_items_final_amount CHECK (
        final_amount_paisa >= 0 AND final_amount_paisa = line_total_paisa - discount_allocation_paisa
    );

ALTER TABLE promo_codes
    ADD COLUMN IF NOT EXISTS max_uses_per_user INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS min_purchase_paisa BIGINT NOT NULL DEFAULT 0;

ALTER TABLE promo_codes
    DROP CONSTRAINT IF EXISTS chk_promo_max_uses_per_user,
    ADD CONSTRAINT chk_promo_max_uses_per_user CHECK (max_uses_per_user > 0),
    DROP CONSTRAINT IF EXISTS chk_promo_min_purchase,
    ADD CONSTRAINT chk_promo_min_purchase CHECK (min_purchase_paisa >= 0);

-- Align promo_code_usages lifecycle strictly to RESERVED -> CONSUMED | RELEASED
ALTER TABLE promo_code_usages
    DROP CONSTRAINT IF EXISTS promo_code_usages_status_check,
    DROP CONSTRAINT IF EXISTS chk_promo_usage_status;

UPDATE promo_code_usages
SET status = 'RESERVED'
WHERE status = 'APPLIED';

ALTER TABLE promo_code_usages
    ADD COLUMN IF NOT EXISTS consumed_at TIMESTAMPTZ,
    ALTER COLUMN status SET DEFAULT 'RESERVED',
    ADD CONSTRAINT chk_promo_usage_status CHECK (status IN ('RESERVED', 'CONSUMED', 'RELEASED'));
