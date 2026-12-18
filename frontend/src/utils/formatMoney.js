/**
 * Formats integer paisa strings/numbers/BigInt without floating-point arithmetic.
 * 100 paisa = ৳1.00
 */
export function formatPaisa(paisaValue) {
  if (paisaValue === null || paisaValue === undefined || paisaValue === '') {
    return '৳0.00';
  }
  const raw = typeof paisaValue === 'bigint' ? paisaValue : BigInt(String(paisaValue));
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  const withCommas = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}৳${withCommas}.${frac}`;
}

export function takaInputToPaisaString(takaStr) {
  const cleaned = String(takaStr).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }
  const [whole, dec = ''] = cleaned.split('.');
  const padded = dec.padEnd(2, '0');
  return (BigInt(whole) * 100n + BigInt(padded)).toString();
}
