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

export function calculatePromoDiscount({ subtotalPaisa, discountType, discountValue }) {
  const subtotal = toPaisaBigInt(subtotalPaisa);
  const value = toPaisaBigInt(discountValue);

  if (subtotal <= 0n || value <= 0n) {
    return 0n;
  }

  let discount = 0n;
  if (discountType === 'PERCENTAGE') {
    discount = calculatePercentHalfUp(subtotal, value);
  } else if (discountType === 'FIXED') {
    discount = value;
  } else {
    throw new TypeError(`Unsupported discount type: ${discountType}`);
  }

  return discount > subtotal ? subtotal : discount;
}

/**
 * Proportionally allocates a total integer discount across line items such that:
 * 1) sum(allocations) === totalDiscount (when totalDiscount <= sum(lineTotals))
 * 2) 0 <= allocation[i] <= lineTotals[i]
 */
export function allocateDiscountAcrossItems(lineTotalsPaisa, totalDiscountPaisa) {
  const lines = lineTotalsPaisa.map((v) => toPaisaBigInt(v));
  const totalDiscount = toPaisaBigInt(totalDiscountPaisa);
  const subtotal = lines.reduce((acc, v) => acc + v, 0n);

  if (lines.length === 0 || totalDiscount <= 0n || subtotal <= 0n) {
    return lines.map(() => 0n);
  }

  const cappedTotal = totalDiscount > subtotal ? subtotal : totalDiscount;
  const allocations = [];
  let remainingDiscount = cappedTotal;
  let remainingSubtotal = subtotal;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (i === lines.length - 1) {
      const alloc = remainingDiscount > line ? line : remainingDiscount;
      allocations.push(alloc);
      remainingDiscount -= alloc;
    } else {
      let alloc = remainingSubtotal > 0n ? (remainingDiscount * line) / remainingSubtotal : 0n;
      if (alloc > line) {
        alloc = line;
      }
      if (alloc > remainingDiscount) {
        alloc = remainingDiscount;
      }
      allocations.push(alloc);
      remainingDiscount -= alloc;
      remainingSubtotal -= line;
    }
  }

  return allocations;
}
