import { useEffect, useRef, useState } from 'react';
import { formatCents } from '@/lib/format';

const DURATION_MS = 250;
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * A money amount that counts up (or down) to its new value. Only the visible digits animate:
 * screen readers (and the button's accessible name) always get the final amount. Intermediate
 * values are whole shillings; the last frame is the exact amount.
 */
export function AnimatedMoney({ cents }: { cents: number }) {
  const [shown, setShown] = useState(cents);
  const from = useRef(cents);

  useEffect(() => {
    const start = from.current;
    from.current = cents;
    if (start === cents || reducedMotion() || typeof requestAnimationFrame !== 'function') {
      setShown(cents);
      return;
    }
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / DURATION_MS);
      const eased = 1 - (1 - t) ** 3;
      setShown(t === 1 ? cents : Math.round((start + (cents - start) * eased) / 100) * 100);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [cents]);

  return (
    <>
      <span aria-hidden="true" className="tabular-nums">
        {formatCents(shown)}
      </span>
      <span className="sr-only">{formatCents(cents)}</span>
    </>
  );
}
