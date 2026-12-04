/**
 * Go-live Part 3 on the website: the forced password change for temporary staff passwords, and Sentry
 * stack frames (so uploaded source maps can be applied).
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSession } from '@/features/auth/hooks/useAuth';
import ChangePasswordPage from '@/features/auth/pages/ChangePasswordPage';
import { apiClient } from '@/lib/apiClient';
import { parseFrames } from '@/lib/errorTracking';

afterEach(() => {
  vi.restoreAllMocks();
  setSession(null);
});

describe('temporary password', () => {
  it('asks for the temporary password and a new one of 12+ characters, then continues signed in', async () => {
    const user = userEvent.setup();
    setSession({ token: 't', user: { id: 'a1', fullName: 'Owner', role: 'ADMIN', email: 'owner@example.com', mustChangePassword: true } });
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ token: 't2', user: { id: 'a1', fullName: 'Owner', role: 'ADMIN', email: 'owner@example.com' } });
    render(
      <MemoryRouter initialEntries={['/change-password']}>
        <Routes>
          <Route path="/change-password" element={<ChangePasswordPage />} />
          <Route path="/admin" element={<p>admin home</p>} />
        </Routes>
      </MemoryRouter>,
    );
    const save = screen.getByRole('button', { name: 'Save and continue' }) as HTMLButtonElement;
    await user.type(screen.getByLabelText('Temporary password'), 'Temp-Pass-123');
    await user.type(screen.getByLabelText('New password'), 'short');
    expect(save.disabled).toBe(true);
    await user.clear(screen.getByLabelText('New password'));
    await user.type(screen.getByLabelText('New password'), 'my-own-long-password');
    await user.type(screen.getByLabelText('Repeat the new password'), 'my-own-long-passwordX');
    expect(screen.getByText("The two new passwords don't match.")).toBeTruthy();
    await user.type(screen.getByLabelText('Repeat the new password'), '{Backspace}');
    await user.click(save);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/auth/change-password', { currentPassword: 'Temp-Pass-123', newPassword: 'my-own-long-password' }));
  });
});

describe('error reports', () => {
  it('turns Chrome and Firefox stacks into frames (oldest first), without query strings', () => {
    const chrome = 'TypeError: x is undefined\n    at render (https://studiocafe.com/assets/index-Ab12.js:1:2345)\n    at https://studiocafe.com/assets/vendor-Cd34.js?v=1:2:10';
    expect(parseFrames(chrome)).toEqual([
      { filename: 'https://studiocafe.com/assets/vendor-Cd34.js', abs_path: 'https://studiocafe.com/assets/vendor-Cd34.js', function: '?', lineno: 2, colno: 10, in_app: true },
      { filename: 'https://studiocafe.com/assets/index-Ab12.js', abs_path: 'https://studiocafe.com/assets/index-Ab12.js', function: 'render', lineno: 1, colno: 2345, in_app: true },
    ]);
    expect(parseFrames('render@https://studiocafe.com/assets/index-Ab12.js:1:2345')[0]).toMatchObject({ function: 'render', lineno: 1, colno: 2345 });
  });
});
