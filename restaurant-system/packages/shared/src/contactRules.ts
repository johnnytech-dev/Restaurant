/**
 * Formatting rules for the restaurant's public contact details (Admin > Settings > Contact and social).
 * Shared by the admin form (instant feedback) and the API (the real check). Each function returns an error
 * message, or null when the value is fine. Empty values are allowed everywhere: the site hides empty rows.
 */

export type SocialNetwork = 'instagram' | 'facebook' | 'tiktok';

/** Examples shown as placeholders in the admin form. Never saved or shown to customers. */
export const CONTACT_EXAMPLES = {
  address: 'Plot 12, Kampala Road, Kampala',
  email: 'onyangojohnsteven@gmail.com',
  instagram: 'https://www.instagram.com/yourcafe',
  facebook: 'https://www.facebook.com/yourcafe',
  tiktok: 'https://www.tiktok.com/@yourcafe',
  maps: 'https://maps.app.goo.gl/AbCdEf123456',
} as const;

const PLACEHOLDER = /update with your|your ?(cafe|restaurant|address)|example\.com|lorem ipsum|abcdef123456/i;

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** A street address: 5–200 characters, with letters, not setup placeholder text. */
export function addressProblem(value: string | null | undefined): string | null {
  const v = value?.trim() ?? '';
  if (!v) return null;
  if (v.length < 5) return 'Write the full address, e.g. "Plot 12, Kampala Road, Kampala".';
  if (v.length > 200) return 'Keep the address under 200 characters.';
  if (!/[a-z]/i.test(v)) return 'The address needs a street or area name.';
  if (PLACEHOLDER.test(v)) return 'Replace the example text with your real address.';
  return null;
}

/** A normal email address (name@domain.tld), at most 120 characters. */
export function emailProblem(value: string | null | undefined): string | null {
  const v = value?.trim() ?? '';
  if (!v) return null;
  if (v.length > 120 || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) return 'Enter a valid email address, e.g. onyangojohnsteven@gmail.com.';
  if (PLACEHOLDER.test(v)) return 'Use a real email address.';
  return null;
}

const SOCIAL_HOSTS: Record<SocialNetwork, { hosts: RegExp; path: RegExp; example: string; name: string }> = {
  instagram: { hosts: /^(www\.)?instagram\.com$/i, path: /^\/[A-Za-z0-9._]{1,30}\/?$/, example: CONTACT_EXAMPLES.instagram, name: 'Instagram' },
  facebook: { hosts: /^(www\.|m\.|web\.)?(facebook\.com|fb\.com)$/i, path: /^\/(profile\.php|[A-Za-z0-9.\-]{2,})(\/)?$/, example: CONTACT_EXAMPLES.facebook, name: 'Facebook' },
  tiktok: { hosts: /^(www\.)?tiktok\.com$/i, path: /^\/@[A-Za-z0-9._]{2,24}\/?$/, example: CONTACT_EXAMPLES.tiktok, name: 'TikTok' },
};

/** A link to the restaurant's own profile on that network (https, the network's domain, a profile path). */
export function socialUrlProblem(network: SocialNetwork, value: string | null | undefined): string | null {
  const v = value?.trim() ?? '';
  if (!v) return null;
  const rule = SOCIAL_HOSTS[network];
  const url = parse(v);
  if (!url || url.protocol !== 'https:') return `Use the full https:// link to your ${rule.name} page, e.g. ${rule.example}.`;
  if (!rule.hosts.test(url.hostname)) return `This isn't ${/^[AEIOU]/.test(rule.name) ? 'an' : 'a'} ${rule.name} link. Example: ${rule.example}.`;
  if (!rule.path.test(url.pathname)) return `Link to your ${rule.name} profile, e.g. ${rule.example}.`;
  if (PLACEHOLDER.test(v)) return `Replace the example with your real ${rule.name} link.`;
  return null;
}

/**
 * A Google Maps link to the restaurant: a share link (https://maps.app.goo.gl/…, https://goo.gl/maps/…,
 * https://g.page/…) or a full Google Maps URL (https://www.google.com/maps/…, https://maps.google.com/…).
 */
export function mapsUrlProblem(value: string | null | undefined): string | null {
  const v = value?.trim() ?? '';
  if (!v) return null;
  const url = parse(v);
  const help = 'In Google Maps, open your place, tap Share, then Copy link (it looks like https://maps.app.goo.gl/…).';
  if (!url || url.protocol !== 'https:') return `Use the full https:// link. ${help}`;
  const host = url.hostname.toLowerCase();
  const ok =
    (host === 'maps.app.goo.gl' && url.pathname.length > 1) ||
    (host === 'goo.gl' && url.pathname.startsWith('/maps/')) ||
    (host === 'g.page' && url.pathname.length > 1) ||
    ((host === 'www.google.com' || host === 'google.com' || /^www\.google\.[a-z.]+$/.test(host)) && url.pathname.startsWith('/maps')) ||
    host === 'maps.google.com';
  if (!ok) return `This isn't a Google Maps link. ${help}`;
  if (PLACEHOLDER.test(v)) return `Replace the example with your real link. ${help}`;
  return null;
}
