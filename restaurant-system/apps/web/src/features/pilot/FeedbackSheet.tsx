/**
 * "Give feedback" (footer, receipt, pilot banner): what went wrong or could be better, optional phone.
 * Sent to POST /api/contact/feedback (stored as pilot_feedback; the admin sees it under Messages).
 */
import type { FeedbackRequest } from '@studio-cafe/shared';
import { useId, useState } from 'react';
import { ConfirmSheet, Input, Toast } from '@/components/ui';
import { toAuthError as toApiError } from '@/features/auth/services/authService';
import { apiClient } from '@/lib/apiClient';
import { USE_MOCK_API } from '@/lib/config';

export const MOCK_FEEDBACK_KEY = 'studio-cafe.mockFeedback';

export async function sendFeedback(body: FeedbackRequest): Promise<void> {
  if (USE_MOCK_API) {
    const list = JSON.parse(window.localStorage.getItem(MOCK_FEEDBACK_KEY) ?? '[]') as FeedbackRequest[];
    window.localStorage.setItem(MOCK_FEEDBACK_KEY, JSON.stringify([...list, body]));
    return;
  }
  await apiClient.post('/contact/feedback', body);
}

export function FeedbackSheet({ open, onClose, orderPublicId }: { open: boolean; onClose: () => void; orderPublicId?: string }) {
  const [message, setMessage] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const messageId = useId();

  async function submit() {
    if (message.trim().length < 3) return setError('Tell us a little more.');
    setBusy(true);
    setError(null);
    try {
      await sendFeedback({ message: message.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}), ...(orderPublicId ? { orderPublicId } : {}) });
      setMessage('');
      setPhone('');
      onClose();
      setToast('Thank you! Your feedback was sent.');
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ConfirmSheet open={open} title="Give feedback" confirmLabel="Send feedback" cancelLabel="Close" busy={busy} onConfirm={() => void submit()} onCancel={onClose}>
        <div className="space-y-3 text-left">
          <label htmlFor={messageId} className="block text-small font-medium text-ink">
            What went wrong, or what could be better?
          </label>
          <textarea
            id={messageId}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={4}
            maxLength={1000}
            aria-invalid={Boolean(error)}
            className="w-full rounded-input border border-border-strong bg-white px-3 py-2 text-body text-ink focus:border-ink focus:outline-none"
          />
          {error && (
            <p role="alert" className="text-small font-medium text-danger">
              {error}
            </p>
          )}
          <Input label="Phone (optional, if you'd like us to call back)" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
      </ConfirmSheet>
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
