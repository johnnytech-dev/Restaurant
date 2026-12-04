/** Kitchen ticket timer colours: 0-8 min light orange, 8-15 min orange, 15+ min deep orange (pulsing). */
export type TimerTone = 'light' | 'medium' | 'deep';

export function timerTone(elapsedMs: number): TimerTone {
  const minutes = elapsedMs / 60_000;
  return minutes < 8 ? 'light' : minutes < 15 ? 'medium' : 'deep';
}

export const TIMER_TONE_CLASSES: Record<TimerTone, string> = {
  light: 'bg-orange-100 text-ink',
  medium: 'bg-orange-500 text-ink',
  // Slow pulse (2.4s) so it draws the eye without flashing; off under reduced motion.
  deep: 'bg-orange-600 text-ink animate-[pulse_2.4s_ease-in-out_infinite] motion-reduce:animate-none',
};

/** "New" tag for the first minute after confirmation. */
export const isNewTicket = (elapsedMs: number) => elapsedMs < 60_000;
