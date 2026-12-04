import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { OtpInput } from './OtpInput';

function Harness({ initial = '', onComplete }: { initial?: string; onComplete?: (code: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <OtpInput value={value} onChange={setValue} onComplete={onComplete} />
      <output data-testid="value">{value}</output>
    </>
  );
}

const boxes = () => screen.getAllByRole('textbox') as HTMLInputElement[];
const valueOf = () => screen.getByTestId('value').textContent;

describe('OtpInput', () => {
  it('renders six numeric boxes, with one-time-code autofill on the first', () => {
    render(<Harness />);
    expect(boxes()).toHaveLength(6);
    expect(boxes()[0].getAttribute('autocomplete')).toBe('one-time-code');
    expect(boxes()[1].getAttribute('autocomplete')).toBe('off');
    boxes().forEach((box) => expect(box.getAttribute('inputmode')).toBe('numeric'));
  });

  it('focuses the first empty box on mount', () => {
    render(<Harness initial="12" />);
    expect(document.activeElement).toBe(boxes()[2]);
  });

  it('advances as digits are typed and calls onComplete with the full code', async () => {
    const onComplete = vi.fn();
    const user = userEvent.setup();
    render(<Harness onComplete={onComplete} />);

    await user.keyboard('123');
    expect(valueOf()).toBe('123');
    expect(document.activeElement).toBe(boxes()[3]);

    await user.keyboard('456');
    expect(valueOf()).toBe('123456');
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it('ignores anything that is not a digit', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.keyboard('a-1 b2');
    expect(valueOf()).toBe('12');
  });

  it('Backspace clears the current box, then steps back and clears the previous one', async () => {
    const user = userEvent.setup();
    render(<Harness initial="123" />);
    // Focus is on box 4 (empty). Backspace moves to box 3 and clears it.
    await user.keyboard('{Backspace}');
    expect(valueOf()).toBe('12');
    expect(document.activeElement).toBe(boxes()[2]);

    // Box 2 still has a digit: Backspace there clears it in place.
    await user.click(boxes()[1]);
    await user.keyboard('{Backspace}');
    expect(valueOf()).toBe('1');
    expect(document.activeElement).toBe(boxes()[1]);
  });

  it('moves with the arrow keys', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(document.activeElement).toBe(boxes()[2]);
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(boxes()[1]);
  });

  it('fills every box when a code is pasted into any box, stripping non-digits', async () => {
    const onComplete = vi.fn();
    const user = userEvent.setup();
    render(<Harness onComplete={onComplete} />);
    await user.click(boxes()[3]);
    await user.paste('Code: 12-34 56');
    expect(valueOf()).toBe('123456');
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it('accepts a whole code autofilled into the first box (SMS suggestion)', () => {
    const onComplete = vi.fn();
    render(<Harness onComplete={onComplete} />);
    fireEvent.change(boxes()[0], { target: { value: '654321' } });
    expect(valueOf()).toBe('654321');
    expect(onComplete).toHaveBeenCalledWith('654321');
  });

  it('replaces a digit when typing over a filled box', async () => {
    const user = userEvent.setup();
    render(<Harness initial="123456" />);
    await user.click(boxes()[1]);
    await user.keyboard('9');
    expect(valueOf()).toBe('193456');
  });
});
