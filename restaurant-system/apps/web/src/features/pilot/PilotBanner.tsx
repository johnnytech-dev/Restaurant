/**
 * Customer app banners during the pilot:
 * - "Pause ordering" (admin switch): a notice that can't be dismissed, with the reason and expected return time.
 *   Browsing still works; placing a new order is refused by the API with the same message.
 * - Pilot mode: a small dismissible early-access banner (hidden for the rest of the visit once closed), with a
 *   "Give feedback" link (the site footer only shows on large screens).
 */
import { PauseCircle, X } from 'lucide-react';
import { useState } from 'react';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { formatTime } from '@/lib/format';
import { FeedbackSheet } from './FeedbackSheet';

const DISMISS_KEY = 'studio-cafe.pilotBannerDismissed';

export function PilotBanner() {
  const info = useRestaurantInfo();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem(DISMISS_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  if (!info) return null;

  const pilotText = info.pilotMode ? (info.pilotBannerText ?? "We're in early access. Thank you for helping us improve.") : null;
  const showPilot = Boolean(pilotText) && dismissed !== pilotText;

  return (
    <>
      {info.prelaunch && !info.orderingPaused && (
        <div role="status" data-testid="prelaunch-banner" className="bg-ink px-5 py-2 text-center text-small text-white print:hidden">
          We're getting ready to open. Online payment opens soon: for now, please pay at the counter.
        </div>
      )}
      {info.orderingPaused && (
        <div role="status" data-testid="ordering-paused" className="flex items-start gap-2 bg-ink px-5 py-3 text-small text-white print:hidden">
          <PauseCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <strong className="font-semibold">We've paused new orders for a moment.</strong>
            {info.orderingPausedReason ? ` ${info.orderingPausedReason.replace(/\.?$/, '.')}` : ''}
            {info.orderingPausedUntil ? ` We expect to be back around ${formatTime(info.orderingPausedUntil, info.timeZone)}.` : ''} Orders already placed
            are not affected.
          </p>
        </div>
      )}
      {showPilot && (
        <div data-testid="pilot-banner" className="flex items-center gap-3 border-b border-orange-200 bg-orange-50 px-5 py-2 text-small text-ink print:hidden">
          <p className="min-w-0 flex-1">
            {pilotText}{' '}
            <button type="button" className="font-semibold underline decoration-border-strong underline-offset-2" onClick={() => setFeedbackOpen(true)}>
              Give feedback
            </button>
          </p>
          <button
            type="button"
            aria-label="Hide this message"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full [@media(hover:hover)]:hover:bg-orange-100"
            onClick={() => {
              setDismissed(pilotText!);
              try {
                window.sessionStorage.setItem(DISMISS_KEY, pilotText!);
              } catch {
                // private mode: hidden for this page view only
              }
            }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
      <FeedbackSheet open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </>
  );
}
