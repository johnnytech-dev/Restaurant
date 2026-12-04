import { useEffect, useState } from 'react';

/** Whole seconds left until `targetMs` (epoch ms), updating live and stopping at 0. */
export function useCountdown(targetMs: number): number {
  const secondsLeft = () => Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(secondsLeft);

  useEffect(() => {
    setSeconds(secondsLeft());
    if (secondsLeft() <= 0) return;

    const id = window.setInterval(() => {
      const next = secondsLeft();
      setSeconds(next);
      if (next <= 0) window.clearInterval(id);
    }, 250);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetMs]);

  return seconds;
}

/** 287 -> "04:47" */
export function formatMmSs(totalSeconds: number): string {
  const s = Math.max(0, totalSeconds);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
