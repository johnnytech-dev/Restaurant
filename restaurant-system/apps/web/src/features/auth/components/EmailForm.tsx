import { Eye, EyeOff } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Input } from '@/components/ui';
import { paths } from '@/lib/paths';
import { emailLoginSchema, getFieldErrors } from '../auth.schema';
import { completeSignIn } from '../completeSignIn';
import { useAuth } from '../hooks/useAuth';
import { getAuthErrorMessage, loginWithEmail } from '../services/authService';

import { t } from '@/i18n';
interface EmailFormProps {
  /** Reports API failures to the page-level alert. Called with null to clear it. */
  onApiError: (message: string | null) => void;
  /** Dine-in table from ?table=, kept on the way to the menu. */
  table?: string | null;
  /** Where to go after sign-in. Defaults to the menu. */
  returnTo?: string | null;
}

type FieldErrors = Partial<Record<'email' | 'password', string>>;

/** Email and password sign-in. On success, goes to the menu. */
export function EmailForm({ onApiError, table, returnTo }: EmailFormProps) {
  const navigate = useNavigate();
  const { signIn } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    onApiError(null);

    const result = emailLoginSchema.safeParse({ email, password });
    if (!result.success) {
      const fields = getFieldErrors(result.error) as FieldErrors;
      setErrors(fields);
      (fields.email ? emailRef : passwordRef).current?.focus();
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const session = await loginWithEmail(result.data.email, result.data.password);
      signIn(session, { remember: false });
      // A temporary password (first admin, new staff, reset) must be replaced before anything else.
      if (session.user.mustChangePassword) return navigate(paths.changePassword, { replace: true, state: { returnTo } });
      await completeSignIn(navigate, { returnTo, table });
    } catch (err) {
      onApiError(getAuthErrorMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-4" aria-label={t('emailForm.signInWithEmail')}>
      <Input
        ref={emailRef}
        label={t('emailForm.email')}
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder={t('emailForm.nameExampleCom')}
        value={email}
        error={errors.email}
        onChange={(e) => {
          setEmail(e.target.value);
          if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
        }}
      />

      <div>
        <Input
          ref={passwordRef}
          label={t('emailForm.password')}
          name="password"
          type={showPassword ? 'text' : 'password'}
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={password}
          error={errors.password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
          }}
          endAdornment={
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? t('emailForm.hidePassword') : t('emailForm.showPassword')}
              className="flex h-11 w-11 items-center justify-center rounded-input text-ink-soft transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:text-ink"
            >
              {showPassword ? (
                <EyeOff className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Eye className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          }
        />
        <div className="flex justify-end">
          <Link
            to={paths.forgotPassword}
            className="inline-flex min-h-tap items-center text-sm font-medium text-ink underline-offset-4 hover:underline"
          >
            {t('emailForm.forgotPassword')}</Link>
        </div>
      </div>

      <Button type="submit" fullWidth loading={submitting}>
        {t('emailForm.signIn')}</Button>
    </form>
  );
}
