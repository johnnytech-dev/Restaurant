/**
 * Go-live Part 4 on the website: the kitchen's offline queue (sync, server wins on conflict), the pause notice
 * and pilot banner, pilot feedback, and the admin "Pause ordering" panel.
 */
import type { AdminSettings, KitchenBoard, KitchenOrder, OrderStatus, RestaurantInfo } from '@studio-cafe/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PausePanel } from '@/features/admin/components/PausePanel';
import { adminApi } from '@/features/admin/services/adminApi';
import { enqueue, loadBoard, loadQueue, saveBoard, statusesOf, syncQueue, type QueuedAction } from '@/features/kitchen/offlineQueue';
import { MOCK_FEEDBACK_KEY } from '@/features/pilot/FeedbackSheet';
import { PilotBanner } from '@/features/pilot/PilotBanner';
import { restaurantApi } from '@/features/restaurant/restaurantService';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  restaurantApi.clearCache?.();
});
afterEach(() => vi.restoreAllMocks());

const action = (orderId: string, from: OrderStatus, to: OrderStatus, publicId = 'SC-8001'): QueuedAction => ({ id: `${orderId}-${to}`, orderId, publicId, from, to, at: '2026-11-24T13:00:00Z' });

describe('kitchen offline queue', () => {
  it('sends queued changes in order when the server still has the expected status', async () => {
    const statuses = new Map<string, OrderStatus>([['o1', 'CONFIRMED']]);
    const apply = vi.fn(async () => undefined);
    const result = await syncQueue([action('o1', 'CONFIRMED', 'PREPARING'), action('o1', 'PREPARING', 'READY')], { loadStatuses: async () => statuses, apply });
    expect(apply.mock.calls).toEqual([
      ['o1', 'PREPARING'],
      ['o1', 'READY'],
    ]);
    expect(result).toMatchObject({ conflicts: [], remaining: [] });
    expect(result.applied).toHaveLength(2);
  });

  it('server state wins: a change for an order someone else already moved is dropped and explained', async () => {
    const statuses = new Map<string, OrderStatus>([['o1', 'READY']]);
    const apply = vi.fn(async () => undefined);
    const result = await syncQueue([action('o1', 'CONFIRMED', 'PREPARING'), action('o2', 'CONFIRMED', 'PREPARING', 'SC-8002')], { loadStatuses: async () => statuses, apply });
    expect(apply).not.toHaveBeenCalled();
    expect(result.conflicts.map((c) => c.message)).toEqual([
      '#SC-8001 is "Ready" on the server, so your change to "Preparing" was not applied.',
      '#SC-8002 is no longer active (completed or cancelled elsewhere), so your change was not applied.',
    ]);
  });

  it('a change that is already done counts as applied; a dropped connection keeps the rest for later', async () => {
    const statuses = new Map<string, OrderStatus>([['o1', 'PREPARING'], ['o2', 'CONFIRMED']]);
    const apply = vi.fn(async () => {
      throw Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' });
    });
    const result = await syncQueue([action('o1', 'CONFIRMED', 'PREPARING'), action('o2', 'CONFIRMED', 'PREPARING')], { loadStatuses: async () => statuses, apply });
    expect(result.applied.map((a) => a.orderId)).toEqual(['o1']);
    expect(result.remaining.map((a) => a.orderId)).toEqual(['o2']);
  });

  it('keeps the queue and the last board on the tablet', () => {
    enqueue({ orderId: 'o1', publicId: 'SC-8001', from: 'CONFIRMED', to: 'PREPARING' });
    expect(loadQueue()).toHaveLength(1);
    const order = { id: 'o1', publicId: 'SC-8001', status: 'CONFIRMED' } as KitchenOrder;
    const board = { new: [order], preparing: [], ready: [], completed: [], staffRequests: [], stats: { averageTicketMinutes: null } } as unknown as KitchenBoard;
    saveBoard(board);
    expect(loadBoard()?.board.new[0].id).toBe('o1');
    expect(statusesOf(board).get('o1')).toBe('CONFIRMED');
  });
});

const info = (over: Partial<RestaurantInfo>) =>
  ({ name: 'Studio Cafe', timeZone: 'Africa/Kampala', status: { isOpen: true }, currency: { code: 'UGX', symbol: 'UGX', decimals: 0, locale: 'en-UG' }, ...over }) as unknown as RestaurantInfo;

describe('customer banners', () => {
  it('shows the pause reason and expected return time; it cannot be dismissed', async () => {
    vi.spyOn(restaurantApi, 'get').mockResolvedValue(info({ orderingPaused: true, orderingPausedReason: 'Power cut in the kitchen', orderingPausedUntil: '2026-11-24T11:30:00Z' }));
    render(<PilotBanner />);
    const notice = await screen.findByTestId('ordering-paused');
    expect(notice.textContent).toContain("We've paused new orders for a moment. Power cut in the kitchen. We expect to be back around 14:30.");
    expect(notice.textContent).toContain('Orders already placed are not affected.');
    expect(screen.queryByRole('button', { name: 'Hide this message' })).toBeNull();
  });

  it('pilot banner: dismissible for the visit, with a feedback form (phone optional)', async () => {
    const user = userEvent.setup();
    vi.spyOn(restaurantApi, 'get').mockResolvedValue(info({ pilotMode: true, pilotBannerText: "We're in early access. Thank you for helping us improve." }));
    const { unmount } = render(<PilotBanner />);
    expect((await screen.findByTestId('pilot-banner')).textContent).toContain("We're in early access. Thank you for helping us improve.");

    await user.click(screen.getByRole('button', { name: 'Give feedback' }));
    await user.type(screen.getByLabelText('What went wrong, or what could be better?'), 'The menu photos load slowly');
    await user.click(screen.getByRole('button', { name: 'Send feedback' }));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem(MOCK_FEEDBACK_KEY) ?? '[]')).toEqual([{ message: 'The menu photos load slowly' }]));

    await user.click(screen.getByRole('button', { name: 'Hide this message' }));
    expect(screen.queryByTestId('pilot-banner')).toBeNull();
    unmount();
    render(<PilotBanner />);
    await screen.findByText(/./, { selector: 'div' }).catch(() => undefined);
    expect(screen.queryByTestId('pilot-banner')).toBeNull(); // stays hidden for this visit
  });
});

describe('admin: pause ordering', () => {
  const settings = { timezone: 'Africa/Kampala', orderingPaused: false, orderingPausedReason: null, orderingPausedUntil: null } as unknown as AdminSettings;

  it('needs a reason, then pauses at once with an expected return time; resume clears it', async () => {
    const user = userEvent.setup();
    const update = vi.spyOn(adminApi, 'updateSettings').mockResolvedValue({ ...settings, orderingPaused: true, orderingPausedReason: 'Internet down', orderingPausedUntil: '2026-11-24T12:00:00Z' });
    const onSaved = vi.fn();
    const { rerender } = render(<PausePanel settings={settings} onSaved={onSaved} />);
    await user.click(screen.getByTestId('pause-ordering'));
    expect(update).not.toHaveBeenCalled();
    expect(screen.getByText(/Write a short reason/)).toBeTruthy();
    await user.type(screen.getByLabelText('Reason customers will see'), 'Internet down');
    await user.click(screen.getByTestId('pause-ordering'));
    await waitFor(() => expect(update).toHaveBeenCalledWith({ orderingPaused: true, orderingPausedReason: 'Internet down', orderingPausedUntil: expect.any(String) }));
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ orderingPaused: true }), 'Ordering is paused. Existing orders continue.');

    rerender(<PausePanel settings={{ ...settings, orderingPaused: true, orderingPausedReason: 'Internet down' }} onSaved={onSaved} />);
    expect(screen.getByRole('status').textContent).toContain('Internet down');
    update.mockResolvedValue(settings);
    await user.click(screen.getByTestId('resume-ordering'));
    await waitFor(() => expect(update).toHaveBeenLastCalledWith({ orderingPaused: false }));
  });
});
