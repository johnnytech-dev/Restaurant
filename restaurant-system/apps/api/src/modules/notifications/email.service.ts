/**
 * Email sending behind a provider interface, chosen with EMAIL_PROVIDER:
 * - console (default): development prints the subject, recipient and text version; tests stay silent.
 * - resend / sendgrid: sends through that service's HTTP API with EMAIL_API_KEY, from EMAIL_FROM.
 */
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

const consoleProvider: EmailProvider = {
  name: 'console',
  async send(message) {
    if (env.NODE_ENV === 'test') return;
    if (env.NODE_ENV === 'production') throw new Error('EMAIL_PROVIDER=console cannot send real email. Set resend or sendgrid.');
    // Development outbox: the text version only, so the log stays readable.
    process.stdout.write(`\n[dev email] to=${message.to} subject="${message.subject}"\n${message.text}\n\n`);
  },
};

function requireConfig(provider: string): { key: string; from: string } {
  if (!env.EMAIL_API_KEY || !env.EMAIL_FROM) throw new Error(`EMAIL_PROVIDER=${provider} needs EMAIL_API_KEY and EMAIL_FROM`);
  return { key: env.EMAIL_API_KEY, from: env.EMAIL_FROM };
}

async function post(url: string, key: string, body: unknown): Promise<void> {
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Email provider returned ${res.status}`);
}

const resendProvider: EmailProvider = {
  name: 'resend',
  async send(m) {
    const { key, from } = requireConfig('resend');
    await post('https://api.resend.com/emails', key, { from, to: [m.to], subject: m.subject, html: m.html, text: m.text });
  },
};

const sendgridProvider: EmailProvider = {
  name: 'sendgrid',
  async send(m) {
    const { key, from } = requireConfig('sendgrid');
    const match = /^(.*?)\s*<(.+)>$/.exec(from);
    await post('https://api.sendgrid.com/v3/mail/send', key, {
      personalizations: [{ to: [{ email: m.to }] }],
      from: match ? { name: match[1], email: match[2] } : { email: from },
      subject: m.subject,
      content: [
        { type: 'text/plain', value: m.text },
        { type: 'text/html', value: m.html },
      ],
    });
  },
};

const PROVIDERS: Record<typeof env.EMAIL_PROVIDER, EmailProvider> = { console: consoleProvider, resend: resendProvider, sendgrid: sendgridProvider };

let override: EmailProvider | null = null;
/** Tests: capture sent email. */
export const setEmailProvider = (provider: EmailProvider | null) => {
  override = provider;
};

export async function sendEmail(message: EmailMessage): Promise<void> {
  const provider = override ?? PROVIDERS[env.EMAIL_PROVIDER];
  await provider.send(message);
  logger.info('email sent', { provider: provider.name, subject: message.subject });
}
