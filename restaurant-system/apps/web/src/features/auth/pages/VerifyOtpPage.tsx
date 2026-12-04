import { OTP_LENGTH, OtpErrorCode } from '@studio-cafe/shared';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button, FieldError, Toast } from '@/components/ui';
import { paths, withTable } from '@/lib/paths';
import { formatMmSs, useCountdown } from '@/lib/useCountdown';
import type { LoginRouteState, VerifyOtpRouteState } from '@/types';
import { Seo } from '@/lib/seo';
import { AuthLayout } from '../components/AuthLayout';
import { OtpInput } from '../components/OtpInput';
import { completeSignIn } from '../completeSignIn';
import { maskPhone } from '../countryCodes';
import { useAuth } from '../hooks/useAuth';
import { resendOtp, toAuthError, verifyOtp } from '../services/authService';

import { t } from '@/i18n';
const CODE_PATTERN = new RegExp(`^\\d{${OTP_LENGTH}}$`);

/** /verify-otp: only reachable from the login screen, which passes the phone in router state. */
export default function VerifyOtpPage() {
  const state = useLocation().state as Partial<VerifyOtpRouteState> | null;

  if (!state?.phone || !state.sentAt || !state.expiresInSec || !state.resendInSec) {
    return <Navigate to={paths.login} replace />;
  }
  return <VerifyOtpScreen initial={state as VerifyOtpRouteState} />;
}

type Status = 'idle' | 'verifying' | 'resending';

function VerifyOtpScreen({ initial }: { initial: VerifyOtpRouteState }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { signIn } = useAuth();
  const errorId = useId();

  const { phone, rememberDevice, table } = initial;
  const { masked, last4 } = maskPhone(phone);
  const loginState: LoginRouteState = { phone, returnTo: initial.returnTo };
  const loginPath = withTable(paths.login, table);

  const [code, setCode] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [serverExpired, setServerExpired] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [expiresInSec, setExpiresInSec] = useState(initial.expiresInSec);
  const [expiresAt, setExpiresAt] = useState(initial.sentAt + initial.expiresInSec * 1000);
  const [resendAt, setResendAt] = useState(initial.sentAt + initial.resendInSec * 1000);
  const busy = useRef(false);

  const expirySecondsLeft = useCountdown(expiresAt);
  const resendSecondsLeft = useCountdown(resendAt);
  const expired = serverExpired || expirySecondsLeft <= 0;
  const blocked = expired || locked;
  const canVerify = CODE_PATTERN.test(code) && !blocked && status === 'idle';

  async function handleVerify(value: string) {
    if (busy.current || !CODE_PATTERN.test(value) || blocked) return;
    busy.current = true;
    setStatus('verifying');
    setCodeError(null);
    setApiError(null);

    try {
      const session = await verifyOtp(phone, value, rememberDevice);
      signIn(session, { remember: rememberDevice });
      await completeSignIn(navigate, { returnTo: initial.returnTo, table });
      return;
    } catch (err) {
      const error = toAuthError(err);
      switch (error.code) {
        case OtpErrorCode.INVALID: {
          const left = Number(error.details?.attemptsRemaining);
          const tries = Number.isFinite(left) ? ` ${left} ${left === 1 ? 'try' : 'tries'} left.` : '';
          setCodeError(`That code isn't right. Try again.${tries}`);
          setCode('');
          break;
        }
        case OtpErrorCode.LOCKED:
          setLocked(true);
          setCodeError('Too many tries. Request a new code.');
          setCode('');
          break;
        case OtpErrorCode.EXPIRED:
          setServerExpired(true);
          setCode('');
          break;
        default:
          setApiError(error.message); // keep the code so they can retry
      }
    }
    busy.current = false;
    setStatus('idle');
  }

  async function handleResend() {
    if (busy.current || resendSecondsLeft > 0) return;
    busy.current = true;
    setStatus('resending');
    setApiError(null);

    try {
      const result = await resendOtp(phone);
      const sentAt = Date.now();
      setCode('');
      setCodeError(null);
      setLocked(false);
      setServerExpired(false);
      setExpiresInSec(result.expiresInSec);
      setExpiresAt(sentAt + result.expiresInSec * 1000);
      setResendAt(sentAt + result.resendInSec * 1000);
      setToast('New code sent');
      // Keep router state current so a reload shows the right countdowns.
      const nextState: VerifyOtpRouteState = { ...initial, sentAt, ...result };
      navigate(location.pathname, { replace: true, state: nextState });
    } catch (err) {
      const error = toAuthError(err);
      const retryAfter = Number(error.details?.retryAfterSec);
      if (Number.isFinite(retryAfter) && retryAfter > 0) setResendAt(Date.now() + retryAfter * 1000);
      setApiError(error.message);
    }
    busy.current = false;
    setStatus('idle');
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleVerify(code);
  }

  const expiryMinutes = Math.round(expiresInSec / 60);

  return (
    <AuthLayout
      title={t('verifyOtpPage.enterYourCode')}
      top={
        <Link
          to={loginPath}
          state={loginState}
          aria-label={t('verifyOtpPage.backToSignIn')}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-2 text-small font-medium text-ink-soft transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-fill [@media(hover:hover)]:hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t('verifyOtpPage.back')}</Link>
      }
      subtitle={
        <>
          {t('verifyOtpPage.weSentA')}{OTP_LENGTH}{t('verifyOtpPage.digitCodeTo')}{' '}
          <strong className="whitespace-nowrap font-semibold text-ink">
            <span aria-hidden="true">{masked}</span>
            <span className="sr-only">{t('verifyOtpPage.yourNumberEndingIn')}{last4.split('').join(' ')}</span>
          </strong>
          .{' '}
          <Link
            to={loginPath}
            state={loginState}
            className="-my-3 inline-block py-3 font-semibold text-ink underline decoration-border-strong underline-offset-4 [@media(hover:hover)]:hover:decoration-orange-600"
          >
            {t('verifyOtpPage.changeNumber')}</Link>
        </>
      }
      footer={
        <p className="flex items-center justify-center gap-1.5 text-xs text-ink-soft">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {t('verifyOtpPage.neverShareThisCodeBrand')}</p>
      }
    >
      <Seo title={t('verifyOtpPage.enterYourCode')} noindex />
      {apiError && <Alert className="mb-6">{apiError}</Alert>}

      <form noValidate onSubmit={handleSubmit}>
        <OtpInput
          length={OTP_LENGTH}
          value={code}
          onChange={(next) => {
            setCode(next);
            if (codeError && !locked) setCodeError(null);
          }}
          onComplete={(full) => void handleVerify(full)}
          error={codeError ?? undefined}
          disabled={status !== 'idle' || blocked}
          aria-describedby={codeError ? errorId : undefined}
        />
        <div aria-live="polite" className="flex justify-center">
          {codeError && <FieldError id={errorId}>{codeError}</FieldError>}
        </div>

        <Button type="submit" size="lg" fullWidth loading={status === 'verifying'} disabled={!canVerify} className="mt-6">
          {t('verifyOtpPage.verifyCode')}</Button>
      </form>

      {/* Expiry and resend in one calm line. */}
      <p className="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-small text-ink-soft" aria-live="polite">
        <span className={expired ? 'font-medium text-danger' : undefined}>
          {expired ? t('verifyOtpPage.thisCodeHasExpiredRequest') : `Your code expires in ${expiryMinutes} minutes.`}
        </span>
        {!expired && (
          <span className="rounded-full bg-fill px-2 py-0.5 text-xs font-medium tabular-nums text-ink-soft">
            <span className="sr-only">{t('verifyOtpPage.timeLeft')}</span>
            {formatMmSs(expirySecondsLeft)}
          </span>
        )}
        <button
          type="button"
          onClick={() => void handleResend()}
          disabled={resendSecondsLeft > 0 || status !== 'idle'}
          className="inline-flex min-h-tap items-center rounded-input px-1 font-semibold text-ink underline decoration-border-strong underline-offset-4 transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:decoration-orange-600 disabled:cursor-not-allowed disabled:text-ink-muted disabled:no-underline"
        >
          {status === 'resending' ? t('verifyOtpPage.sending') : resendSecondsLeft > 0 ? `Resend code (${resendSecondsLeft}s)` : t('verifyOtpPage.resendCode')}
        </button>
      </p>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AuthLayout>
  );
}
