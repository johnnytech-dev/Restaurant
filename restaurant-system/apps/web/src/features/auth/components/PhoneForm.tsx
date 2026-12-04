import { ArrowRight } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Checkbox } from '@/components/ui';
import { paths } from '@/lib/paths';
import type { VerifyOtpRouteState } from '@/types';
import { getFieldErrors, phoneLoginSchema } from '../auth.schema';
import { COUNTRY_CODES, DEFAULT_COUNTRY, splitE164 } from '../countryCodes';
import { getAuthErrorMessage, sendOtp } from '../services/authService';
import { PhoneField } from '@/components/ui';

import { t } from '@/i18n';
interface PhoneFormProps {
  /** Reports API failures to the page-level alert. Called with null to clear it. */
  onApiError: (message: string | null) => void;
  /** E.164 number to prefill, e.g. when coming back from "Change number". */
  initialPhone?: string;
  /** Dine-in table from ?table=, passed on to the verify screen. */
  table?: string | null;
  /** Where to go after sign-in, passed on to the verify screen. */
  returnTo?: string | null;
}

/** Phone sign-in: validates to E.164, texts a code, then continues to /verify-otp. */
export function PhoneForm({ onApiError, initialPhone, table, returnTo }: PhoneFormProps) {
  const navigate = useNavigate();

  const prefill = initialPhone ? splitE164(initialPhone) : null;
  const [countryIso, setCountryIso] = useState(prefill?.country.iso ?? DEFAULT_COUNTRY.iso);
  const [nationalNumber, setNationalNumber] = useState(prefill?.nationalNumber ?? '');
  const [rememberDevice, setRememberDevice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const numberRef = useRef<HTMLInputElement>(null);

  const country = COUNTRY_CODES.find((c) => c.iso === countryIso) ?? DEFAULT_COUNTRY;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    onApiError(null);

    const result = phoneLoginSchema.safeParse({ dialCode: country.dialCode, nationalNumber, rememberDevice });
    if (!result.success) {
      const fields = getFieldErrors(result.error);
      setError(fields.nationalNumber ?? fields.dialCode ?? 'Enter a valid phone number');
      numberRef.current?.focus();
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const sent = await sendOtp(result.data.phone);
      const state: VerifyOtpRouteState = {
        phone: result.data.phone,
        rememberDevice: result.data.rememberDevice,
        sentAt: Date.now(),
        expiresInSec: sent.expiresInSec,
        resendInSec: sent.resendInSec,
        table,
        returnTo,
      };
      navigate(paths.verifyOtp, { state });
    } catch (err) {
      onApiError(getAuthErrorMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-4" aria-label={t('phoneForm.signInWithPhone')}>
      <PhoneField
        label={t('phoneForm.phoneNumber')}
        hint={t('phoneForm.weLlTextYouA')}
        countryIso={countryIso}
        onCountryChange={(iso) => {
          setCountryIso(iso);
          if (error) setError(null);
        }}
        nationalNumber={nationalNumber}
        onNumberChange={(value) => {
          setNationalNumber(value);
          if (error) setError(null);
        }}
        error={error}
        inputRef={numberRef}
        // Coming back to change the number: put the cursor straight in the field.
        autoFocus={Boolean(initialPhone)}
      />

      <Checkbox
        name="rememberDevice"
        label={t('phoneForm.keepMeSignedInOn')}
        checked={rememberDevice}
        onChange={(e) => setRememberDevice(e.target.checked)}
      />

      <Button
        type="submit"
        fullWidth
        loading={submitting}
        rightIcon={<ArrowRight className="h-[18px] w-[18px]" aria-hidden="true" />}
      >
        {t('phoneForm.sendCode')}</Button>
    </form>
  );
}
