import { OTP_RESEND_COOLDOWN_SECONDS, OTP_TTL_SECONDS } from '@studio-cafe/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { VerifyOtpRouteState } from '@/types';
import * as mockAuth from '../services/authService.mock';
import VerifyOtpPage from './VerifyOtpPage';

// The mock API waits 600ms per call.
const SLOW = { timeout: 3000 };

function renderAt(overrides: Partial<VerifyOtpRouteState> = {}) {
  const state: VerifyOtpRouteState = {
    phone: '+15550192834',
    rememberDevice: false,
    sentAt: Date.now(),
    expiresInSec: OTP_TTL_SECONDS,
    resendInSec: OTP_RESEND_COOLDOWN_SECONDS,
    ...overrides,
  };
  render(
    <MemoryRouter initialEntries={[{ pathname: '/verify-otp', state }]}>
      <Routes>
        <Route path="/verify-otp" element={<VerifyOtpPage />} />
        <Route path="/menu" element={<p>Menu screen</p>} />
        <Route path="/login" element={<p>Login screen</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const boxes = () => screen.getAllByRole('textbox') as HTMLInputElement[];
const verifyButton = () => screen.getByRole('button', { name: /verify code/i });

describe('VerifyOtpPage', () => {
  it('sends people without router state back to login', () => {
    render(
      <MemoryRouter initialEntries={['/verify-otp']}>
        <Routes>
          <Route path="/verify-otp" element={<VerifyOtpPage />} />
          <Route path="/login" element={<p>Login screen</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Login screen')).toBeTruthy();
  });

  it('shows the masked number, a single disabled Verify button and the resend countdown', () => {
    renderAt();
    expect(screen.getByText('+1 ••• ••• 2834')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /verify code/i })).toHaveLength(1);
    expect((verifyButton() as HTMLButtonElement).disabled).toBe(true);
    const resend = screen.getByRole('button', { name: /resend code \(\d+s\)/i }) as HTMLButtonElement;
    expect(resend.disabled).toBe(true);
    expect(screen.getByText('Your code expires in 5 minutes.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Change number' }).getAttribute('href')).toBe('/login');
    expect(document.activeElement).toBe(boxes()[0]);
  });

  it('wrong code: shows tries left, clears the boxes and refocuses the first box', async () => {
    await mockAuth.sendOtp('+15550192834');
    const user = userEvent.setup();
    renderAt();

    await user.keyboard('111111'); // auto-submits on the 6th digit

    expect(await screen.findByText(/That code isn't right\. Try again\. 4 tries left\./, {}, SLOW)).toBeTruthy();
    await waitFor(() => expect(boxes().every((b) => b.value === '')).toBe(true));
    await waitFor(() => expect(document.activeElement).toBe(boxes()[0]));
  });

  it('correct code: signs in and goes to the menu', async () => {
    await mockAuth.sendOtp('+15550001111');
    const user = userEvent.setup();
    renderAt({ phone: '+15550001111' });

    await user.keyboard(mockAuth.MOCK_OTP_CODE);

    expect(await screen.findByText('Menu screen', {}, SLOW)).toBeTruthy();
    expect(window.sessionStorage.getItem('studio-cafe.session')).toContain('+15550001111');
  });

  it('expired code: changes the banner text and disables Verify and the boxes', () => {
    renderAt({ sentAt: Date.now() - (OTP_TTL_SECONDS + 1) * 1000 });
    expect(screen.getByText('This code has expired. Request a new one.')).toBeTruthy();
    expect((verifyButton() as HTMLButtonElement).disabled).toBe(true);
    expect(boxes().every((b) => b.disabled)).toBe(true);
    // The resend cooldown is long over, so a new code can be requested.
    expect((screen.getByRole('button', { name: 'Resend code' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('resend: sends a new code, clears the boxes, restarts the countdown and shows a toast', async () => {
    const user = userEvent.setup();
    renderAt({ phone: '+15550002222', sentAt: Date.now() - (OTP_RESEND_COOLDOWN_SECONDS + 1) * 1000 });

    await user.keyboard('12');
    await user.click(screen.getByRole('button', { name: 'Resend code' }));

    expect(await screen.findByText('New code sent', {}, SLOW)).toBeTruthy();
    expect(boxes().every((b) => b.value === '')).toBe(true);
    expect(
      (screen.getByRole('button', { name: /resend code \(\d+s\)/i }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
