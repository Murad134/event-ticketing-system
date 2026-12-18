export function formatEventDate(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatCountdown(expiresAtIso, nowMs = Date.now()) {
  if (!expiresAtIso) return { expired: true, label: '00:00' };
  const diffMs = new Date(expiresAtIso).getTime() - nowMs;
  if (diffMs <= 0) {
    return { expired: true, label: '00:00' };
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return {
    expired: false,
    label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
  };
}

export function getRefundEligibilityHint(eventStatus, startsAtIso) {
  if (eventStatus === 'CANCELLED') {
    return { eligible: true, percent: 100, text: '100% refund (event cancelled)' };
  }
  const hoursLeft = (new Date(startsAtIso).getTime() - Date.now()) / (1000 * 60 * 60);
  if (hoursLeft >= 48) {
    return { eligible: true, percent: 100, text: '100% refund eligible (>= 48h before event)' };
  }
  if (hoursLeft >= 24) {
    return { eligible: true, percent: 50, text: '50% refund eligible (24h–48h before event)' };
  }
  return { eligible: false, percent: 0, text: 'Non-refundable (< 24h before event)' };
}
