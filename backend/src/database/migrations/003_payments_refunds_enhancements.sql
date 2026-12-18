-- 003: Payment and refund unique references

ALTER TABLE payments
    ADD COLUMN IF NOT EXISTS payment_reference VARCHAR(40);

UPDATE payments
SET payment_reference = 'PAY-' || UPPER(SUBSTRING(REPLACE(id::text, '-', ''), 1, 10))
WHERE payment_reference IS NULL;

ALTER TABLE payments
    ALTER COLUMN payment_reference SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_reference
    ON payments (payment_reference);

ALTER TABLE refunds
    ADD COLUMN IF NOT EXISTS refund_reference VARCHAR(40);

UPDATE refunds
SET refund_reference = 'REF-' || UPPER(SUBSTRING(REPLACE(id::text, '-', ''), 1, 10))
WHERE refund_reference IS NULL;

ALTER TABLE refunds
    ALTER COLUMN refund_reference SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_reference
    ON refunds (refund_reference);
