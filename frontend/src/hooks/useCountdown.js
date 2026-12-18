import { useEffect, useState } from 'react';
import { formatCountdown } from '../utils/date.js';

export function useCountdown(expiresAtIso, enabled = true) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled || !expiresAtIso) return undefined;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAtIso, enabled]);

  return formatCountdown(expiresAtIso, nowMs);
}
