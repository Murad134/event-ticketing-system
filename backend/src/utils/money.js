/**
 * Integer paisa arithmetic utilities using BigInt to avoid IEEE-754 precision loss.
 * All monetary amounts are stored as BIGINT paisa (100 paisa = 1 currency unit).
 */

export function toPaisaBigInt(value) {
  if (typeof value === 'bigint') {
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(`Monetary value must be a safe integer in paisa: ${value}`);
    }
    return BigInt(value);
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    return BigInt(value.trim());
  }
  throw new TypeError(`Invalid paisa integer value: ${String(value)}`);
}

/**
 * Half-up integer percentage calculation: roundHalfUp((amount * percent) / 100).
 */
export function calculatePercentHalfUp(amountPaisa, percent) {
  const amount = toPaisaBigInt(amountPaisa);
  const pct = toPaisaBigInt(percent);
  if (amount < 0n || pct < 0n) {
    throw new RangeError('Amount and percent must be non-negative');
  }
  return (amount * pct + 50n) / 100n;
}

export function calculatePlatformFee(paymentAmountPaisa, feePercent = 10) {
  return calculatePercentHalfUp(paymentAmountPaisa, feePercent);
}

export function calculateOrganizerNetEarnings({
  grossPaymentsPaisa = 0n,
  platformFeesPaisa = 0n,
  refundsPaisa = 0n,
  reversedPlatformFeesPaisa = 0n,
}) {
  return (
    toPaisaBigInt(grossPaymentsPaisa) -
    toPaisaBigInt(platformFeesPaisa) -
    toPaisaBigInt(refundsPaisa) +
    toPaisaBigInt(reversedPlatformFeesPaisa)
  );
}

export function paisaToDisplayString(paisa) {
  const value = toPaisaBigInt(paisa);
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  const whole = abs / 100n;
  const fraction = (abs % 100n).toString().padStart(2, '0');
  return `${sign}${whole}.${fraction}`;
}
