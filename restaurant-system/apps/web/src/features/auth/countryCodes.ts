/** Dial codes offered in the phone field. Order matters: the first entry is the default. */
export interface CountryCode {
  iso: string;
  name: string;
  dialCode: string;
  example: string;
}

export const COUNTRY_CODES: readonly CountryCode[] = [
  // Uganda first: the default (restaurant_settings.default_phone_country_code). Shown as "+256 7XX XXX XXX".
  { iso: 'UG', name: 'Uganda', dialCode: '+256', example: '7XX XXX XXX' },
  { iso: 'KE', name: 'Kenya', dialCode: '+254', example: '0712 345678' },
  { iso: 'TZ', name: 'Tanzania', dialCode: '+255', example: '0712 345 678' },
  { iso: 'RW', name: 'Rwanda', dialCode: '+250', example: '0788 123 456' },
  { iso: 'US', name: 'United States', dialCode: '+1', example: '(555) 123-4567' },
  { iso: 'CA', name: 'Canada', dialCode: '+1', example: '(555) 123-4567' },
  { iso: 'GB', name: 'United Kingdom', dialCode: '+44', example: '07700 900123' },
  { iso: 'FR', name: 'France', dialCode: '+33', example: '06 12 34 56 78' },
  { iso: 'DE', name: 'Germany', dialCode: '+49', example: '01512 3456789' },
  { iso: 'GH', name: 'Ghana', dialCode: '+233', example: '024 123 4567' },
  { iso: 'NG', name: 'Nigeria', dialCode: '+234', example: '0802 123 4567' },
  { iso: 'ZA', name: 'South Africa', dialCode: '+27', example: '071 123 4567' },
  { iso: 'AE', name: 'United Arab Emirates', dialCode: '+971', example: '050 123 4567' },
  { iso: 'IN', name: 'India', dialCode: '+91', example: '081234 56789' },
];

export const DEFAULT_COUNTRY = COUNTRY_CODES[0];

const BY_LONGEST_DIAL_CODE = [...COUNTRY_CODES].sort((a, b) => b.dialCode.length - a.dialCode.length);

/** Splits an E.164 number back into a country and the national part, e.g. "+447700900123" -> GB, "7700900123". */
export function splitE164(phone: string): { country: CountryCode; nationalNumber: string } | null {
  const country = BY_LONGEST_DIAL_CODE.find((c) => phone.startsWith(c.dialCode));
  return country ? { country, nationalNumber: phone.slice(country.dialCode.length) } : null;
}

/** Masks a phone number, keeping the country code and last 4 digits: "+1 ••• ••• 2834". */
export function maskPhone(phone: string): { masked: string; dialCode: string; last4: string } {
  const dialCode = splitE164(phone)?.country.dialCode ?? phone.slice(0, 2);
  const last4 = phone.slice(-4);
  return { masked: `${dialCode} ••• ••• ${last4}`, dialCode, last4 };
}
