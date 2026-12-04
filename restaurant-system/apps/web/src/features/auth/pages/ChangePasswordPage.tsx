/**
 * /change-password: staff who signed in with a temporary password (the first admin from db:seed:prod, a new
 * staff account, or a password reset) choose their own before anything else. The API refuses every other
 * request for that account (403 PASSWORD_CHANGE_REQUIRED) until this succeeds.
 */
import { MIN_PASSWORD_LENGTH } from '@studio-cafe/shared';
import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button, Input } from '@/components/ui';
import { apiClient } from '@/lib/apiClient';
import { paths } from '@/lib/paths';
import { Seo } from '@/lib/seo';
import type { AuthSession } from '@studio-cafe/shared';
import { AuthLayout } from '../components/AuthLayout';
import { completeSignIn } from '../completeSignIn';
import { getSession, useAuth } from '../hooks/useAuth';
import { getAuthErrorMessage } from '../services/authService';

export default function ChangePasswordPage() {
  const { user, signIn } = useAuth();
  const navigate = useNavigate();
  const returnTo = (useLocation().state as { returnTo?: string } | null)?.returnTo ?? null;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user) return <Navigate to={paths.login} replace />;

  const problem =
    next.length > 0 && next.length < MIN_PASSWORD_LENGTH
      ? `Use at least ${MIN_PASSWORD_LENGTH} characters.`
      : repeat.length > 0 && repeat !== next
        ? "The two new passwords don't match."
        : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || problem || !current || next.length < MIN_PASSWORD_LENGTH || next !== repeat) return;
    setBusy(true);
    setError(null);
    try {
      const session = await apiClient.post<AuthSession>('/auth/change-password', { currentPassword: current, newPassword: next });
      signIn(session, { remember: false });
      await completeSignIn(navigate, { returnTo });
    } catch (e) {
      setError(getAuthErrorMessage(e));
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Choose a new password" subtitle={`You signed in with a temporary password. Choose your own (at least ${MIN_PASSWORD_LENGTH} characters) to continue.`}>
      <Seo title="Choose a new password" path={paths.changePassword} noindex />
      <form noValidate onSubmit={submit} className="space-y-4" aria-label="Choose a new password">
        {error && <Alert>{error}</Alert>}
        <Input label="Temporary password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        <Input label="New password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={MIN_PASSWORD_LENGTH} />
        <Input label="Repeat the new password" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} error={problem ?? undefined} required />
        <Button type="submit" size="lg" fullWidth loading={busy} disabled={!current || next.length < MIN_PASSWORD_LENGTH || next !== repeat}>
          Save and continue
        </Button>
        <p className="text-center text-xs text-ink-soft">Signed in as {getSession()?.user.email ?? user.fullName}</p>
      </form>
    </AuthLayout>
  );
}
