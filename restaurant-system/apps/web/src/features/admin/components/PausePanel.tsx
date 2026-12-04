/**
 * "Pause ordering" (Admin > Settings, top): for emergencies such as a power or internet failure, a kitchen
 * problem or an out-of-stock rush. Saves immediately, on its own. New orders are refused with the reason and
 * the expected return time; orders already placed carry on.
 */
import type { AdminSettings } from '@studio-cafe/shared';
import { PauseCircle, PlayCircle } from 'lucide-react';
import { useState } from 'react';
import { Button, Input } from '@/components/ui';
import { formatTime } from '@/lib/format';
import { adminApi } from '../services/adminApi';
import { errorMessage, Panel } from './AdminUi';

const BACK_IN = [
  { value: '', label: "Don't say" },
  { value: '15', label: 'About 15 minutes' },
  { value: '30', label: 'About 30 minutes' },
  { value: '60', label: 'About 1 hour' },
  { value: '120', label: 'About 2 hours' },
];

export function PausePanel({ settings, onSaved }: { settings: AdminSettings; onSaved: (s: AdminSettings, message: string) => void }) {
  const [reason, setReason] = useState('');
  const [backIn, setBackIn] = useState('30');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(paused: boolean) {
    if (paused && reason.trim().length < 3) return setError('Write a short reason customers will see, e.g. "Power cut in the kitchen".');
    setBusy(true);
    setError(null);
    try {
      const until = paused && backIn ? new Date(Date.now() + Number(backIn) * 60_000).toISOString() : null;
      const saved = await adminApi.updateSettings(paused ? { orderingPaused: true, orderingPausedReason: reason.trim(), orderingPausedUntil: until } : { orderingPaused: false });
      onSaved(saved, paused ? 'Ordering is paused. Existing orders continue.' : 'Ordering is open again.');
      if (!paused) setReason('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Pause ordering">
      <div className="space-y-3 p-4" data-testid="pause-panel">
        {settings.orderingPaused ? (
          <>
            <p role="status" className="flex items-start gap-2 rounded border border-orange-500 bg-orange-50 px-3 py-2 text-sm text-ink">
              <PauseCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                <strong>New orders are paused.</strong> Customers see: “{settings.orderingPausedReason ?? 'No reason given'}”
                {settings.orderingPausedUntil ? `, back around ${formatTime(settings.orderingPausedUntil, settings.timezone)}` : ''}. Orders already placed continue as normal.
              </span>
            </p>
            <Button loading={busy} leftIcon={<PlayCircle className="h-4 w-4" aria-hidden="true" />} onClick={() => void save(false)} data-testid="resume-ordering">
              Resume ordering
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm text-ink-soft">For emergencies: power or internet failure, a kitchen problem, or a rush that empties the stock. New orders stop at once; orders already placed carry on.</p>
            <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
              <Input label="Reason customers will see" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Power cut in the kitchen" error={error ?? undefined} />
              <label className="block text-sm font-medium text-ink">
                Expected back
                <select value={backIn} onChange={(e) => setBackIn(e.target.value)} className="mt-1.5 block h-11 w-full rounded-input border border-border-strong bg-white px-3 text-[15px]">
                  {BACK_IN.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Button variant="danger" loading={busy} leftIcon={<PauseCircle className="h-4 w-4" aria-hidden="true" />} onClick={() => void save(true)} data-testid="pause-ordering">
              Pause ordering now
            </Button>
          </>
        )}
        {error && settings.orderingPaused && <p className="text-sm text-danger">{error}</p>}
      </div>
    </Panel>
  );
}
