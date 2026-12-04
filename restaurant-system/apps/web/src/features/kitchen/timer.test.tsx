import type { KitchenOrder } from '@studio-cafe/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OrderCard } from './components/OrderCard';
import { isNewTicket, timerTone } from './timer';

const MIN = 60_000;

describe('kitchen timer colours', () => {
  it.each([
    [0, 'light'],
    [7.9 * MIN, 'light'],
    [8 * MIN, 'medium'],
    [14.9 * MIN, 'medium'],
    [15 * MIN, 'deep'],
    [42 * MIN, 'deep'],
  ])('%d ms -> %s', (ms, tone) => {
    expect(timerTone(ms)).toBe(tone);
  });

  it('tags tickets NEW for the first minute', () => {
    expect(isNewTicket(59_000)).toBe(true);
    expect(isNewTicket(60_000)).toBe(false);
  });

  const order: KitchenOrder = {
    id: 'o1',
    publicId: 'SC-8001',
    status: 'CONFIRMED',
    fulfillmentType: 'DINE_IN',
    tableNumber: '08',
    deliveryCity: null,
    itemCount: 2,
    items: [{ id: 'i1', name: 'Cold Brew Tonic', optionName: 'House Blend', notes: 'no ice', quantity: 2, stationLabel: 'BAR' }],
    confirmedAt: '2026-11-24T13:00:00Z',
    preparingAt: null,
    readyAt: null,
    completedAt: null,
    estimatedReadyAt: null,
    payAtCounter: true,
  };

  it('renders the ticket with the mm:ss timer, tags, aligned quantity and the note', () => {
    const now = new Date('2026-11-24T13:16:05Z').getTime();
    render(<OrderCard order={order} now={now} onAdvance={() => {}} onRecall={() => {}} />);
    const timer = screen.getByTestId('ticket-timer');
    expect(timer.textContent).toContain('16:05');
    expect(timer.dataset.tone).toBe('deep');
    expect(screen.getByText('Dine-in · T08')).toBeTruthy();
    expect(screen.getByText('Pay at counter')).toBeTruthy();
    expect(screen.queryByText('New')).toBeNull();
    expect(screen.getByText('2x')).toBeTruthy();
    expect(screen.getByText('no ice').textContent).toBe('Note: no ice'); // the note block, with its screen-reader label
    expect(screen.getByRole('button', { name: 'Accept order' })).toBeTruthy();
  });
});
