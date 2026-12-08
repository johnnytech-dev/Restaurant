/**
 * SMS delivery (SMS_PROVIDER):
 * - console: development only. Prints the message (sign-in codes included, so you can sign in without a
 *   provider) to the API console. Silent in tests, refused in production.
 * - africastalking: Africa's Talking SMS API (SMS_USERNAME, SMS_API_KEY, SMS_SENDER_ID).
 * - twilio: placeholder, not implemented (fails clearly).
 *
 * Every message is retried up to 3 attempts with backoff on temporary errors, then written to sms_log
 * (the dead-letter log for failures). sms_log holds the masked number and the template name only:
 * never the text, so sign-in codes are never stored. A daily budget (SMS_DAILY_LIMIT, restaurant time
 * zone) alerts the admin at 80%; at 100% non-OTP texts stop, and sign-in codes stop at 120%.
 */
import { BRAND, maskNumber } from '@studio-cafe/shared';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { prisma } from '../../utils/prisma.js';
import { audit } from '../admin/audit.service.js';
import { getSettings } from '../settings/settings.service.js';
import type { SmsTemplate } from './smsTemplates.js';
import { metric } from '../../utils/metrics.js';

export type { SmsTemplate } from './smsTemplates.js';

/** Sender shown on the phone: SMS_SENDER_ID, else the brand's compact name ("StudioCafe", 10 characters). */
export const smsSenderId = (): string => env.SMS_SENDER_ID ?? BRAND.compactName;

export const SMS_MAX_ATTEMPTS = 3;
/** OTPs may use this much of the daily budget (non-OTP texts stop at 100%). */
const OTP_BUDGET_FACTOR = 1.2;
const ALERT_AT = 0.8;

export class SmsSendError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'SmsSendError';
  }
}

export interface SmsProvider {
  readonly name: string;
  /** Sends one message; resolves with the provider's message id, or throws SmsSendError. */
  send(to: string, body: string, from: string): Promise<{ messageId: string | null }>;
}

class ConsoleProvider implements SmsProvider {
  readonly name = 'console';
  async send(to: string, body: string, from: string) {
    if (env.NODE_ENV === 'production') throw new SmsSendError('SMS_PROVIDER=console cannot send in production', false);
    if (env.NODE_ENV !== 'test') console.log(`[sms] from=${from} to=${to} body="${body}"`);
    return { messageId: null };
  }
}

/** Placeholder so SMS_PROVIDER=twilio fails loudly instead of silently dropping texts. */
class TwilioProvider implements SmsProvider {
  readonly name = 'twilio';
  async send(): Promise<{ messageId: string | null }> {
    // TODO(sms): implement with Twilio's Messages API if Twilio is ever used.
    throw new SmsSendError('Twilio SMS is not implemented', false);
  }
}

/**
 * Africa's Talking. Taken from their official SDKs (developers.africastalking.com refused automated reads):
 * POST https://api.africastalking.com/version1/messaging (sandbox: api.sandbox.africastalking.com, username
 * "sandbox"), form fields username, to, message, from; headers apiKey and Accept: application/json; success is
 * HTTP 201. The per-recipient JSON (SMSMessageData.Recipients[].statusCode / messageId) is parsed defensively:
 * confirm it against a sandbox send (docs/PAYMENT_SANDBOX_TEST.md).
 */
export class AfricasTalkingProvider implements SmsProvider {
  readonly name = 'africastalking';
  constructor(
    private readonly config: { username: string; apiKey: string; fetch?: typeof fetch; timeoutMs?: number },
  ) {}

  private get url() {
    const host = this.config.username === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com';
    return `https://${host}/version1/messaging`;
  }

  async send(to: string, body: string, from: string) {
    const form = new URLSearchParams({ username: this.config.username, to, message: body });
    // The sandbox has no registered sender IDs; live sends use SMS_SENDER_ID.
    if (this.config.username !== 'sandbox' && from) form.set('from', from);
    let res: Response;
    try {
      res = await (this.config.fetch ?? fetch)(this.url, {
        method: 'POST',
        headers: { apiKey: this.config.apiKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 10_000),
      });
    } catch (error) {
      throw new SmsSendError(`network: ${(error as Error).name}`, true);
    }
    const text = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) throw new SmsSendError(`rejected credentials (HTTP ${res.status})`, false);
    if (res.status >= 500 || res.status === 429) throw new SmsSendError(`HTTP ${res.status}`, true);
    if (res.status !== 201 && res.status !== 200) throw new SmsSendError(`HTTP ${res.status}: ${text.slice(0, 120)}`, false);

    let recipient: { statusCode?: number; status?: string; messageId?: string } | undefined;
    try {
      recipient = (JSON.parse(text) as { SMSMessageData?: { Recipients?: (typeof recipient)[] } }).SMSMessageData?.Recipients?.[0];
    } catch {
      // not JSON: HTTP 201 alone counts as accepted
    }
    if (!recipient) return { messageId: null };
    const code = Number(recipient.statusCode);
    if (code === 101 || code === 102 || code === 100) return { messageId: recipient.messageId && recipient.messageId !== 'None' ? recipient.messageId : null };
    // 5xx-style recipient codes (internal / gateway errors) are worth a retry; 4xx-style (invalid number,
    // sender ID, blacklist, balance) are not.
    throw new SmsSendError(`${recipient.status ?? 'failed'} (${code || 'no code'})`, code >= 500);
  }
}

function createProvider(): SmsProvider {
  switch (env.SMS_PROVIDER) {
    case 'africastalking':
      return new AfricasTalkingProvider({ username: env.SMS_USERNAME ?? '', apiKey: env.SMS_API_KEY ?? '' });
    case 'twilio':
      return new TwilioProvider();
    case 'console':
      return new ConsoleProvider();
  }
}

let provider: SmsProvider | null = null;
let backoffMs = (attempt: number) => 500 * 2 ** (attempt - 1); // 0.5s, 1s
const getProvider = () => (provider ??= createProvider());

/** Tests: swap the provider and remove the backoff wait. */
export function setSmsProviderForTests(next: SmsProvider | null, backoff?: (attempt: number) => number): void {
  provider = next;
  if (backoff) backoffMs = backoff;
}

const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/** Midnight today in the restaurant's time zone, as a UTC Date. */
export function startOfLocalDay(now: Date, timeZone: string): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(now)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, Number(p.value)]),
  );
  const sinceMidnightMs = ((parts.hour * 60 + parts.minute) * 60 + parts.second) * 1000 + now.getMilliseconds();
  return new Date(now.getTime() - sinceMidnightMs);
}

/** Texts sent or attempted today (blocked ones don't count). */
async function usedToday(now: Date): Promise<number> {
  const { timeZone } = await getSettings();
  return prisma.smsLog.count({ where: { createdAt: { gte: startOfLocalDay(now, timeZone) }, status: { in: ['SENT', 'FAILED'] } } });
}

async function alertOnce(used: number, now: Date) {
  const { timeZone } = await getSettings();
  const already = await prisma.adminAuditLog.count({ where: { action: 'sms.budget_alert', createdAt: { gte: startOfLocalDay(now, timeZone) } } });
  if (already) return;
  logger.warn('SMS daily budget at 80%', { used, limit: env.SMS_DAILY_LIMIT });
  await audit({ action: 'sms.budget_alert', entity: 'sms', entityId: null, after: { used, limit: env.SMS_DAILY_LIMIT, message: `SMS use reached ${Math.round((used / env.SMS_DAILY_LIMIT) * 100)}% of today's limit.` } });
}

export interface SmsResult {
  ok: boolean;
  status: 'SENT' | 'FAILED' | 'BLOCKED_BUDGET';
}

/**
 * Sends one SMS. Never throws: the result says whether it went out (callers such as OTP decide what to
 * tell the user). The number is stored masked; the text is never stored or logged here.
 */
export async function sendSms(to: string, body: string, template: SmsTemplate = 'OTHER', now: Date = new Date()): Promise<SmsResult> {
  const smsProvider = getProvider();
  const toMasked = maskNumber(to);
  // Pre-launch without an SMS provider: texts are off (sign-in by phone falls back to email sign-in).
  if (env.PRELAUNCH && smsProvider.name === 'console' && env.NODE_ENV === 'production') return { ok: false, status: 'FAILED' };

  const used = await usedToday(now);
  const cap = template === 'OTP' ? Math.floor(env.SMS_DAILY_LIMIT * OTP_BUDGET_FACTOR) : env.SMS_DAILY_LIMIT;
  if (used >= cap) {
    logger.warn('sms blocked by daily budget', { template, used, limit: env.SMS_DAILY_LIMIT });
    metric('sms_blocked_budget', { template });
    await prisma.smsLog.create({ data: { toMasked, template, status: 'BLOCKED_BUDGET', provider: smsProvider.name, attempts: 0, error: 'daily SMS limit reached' } });
    await alertOnce(used, now);
    return { ok: false, status: 'BLOCKED_BUDGET' };
  }
  if (used + 1 >= env.SMS_DAILY_LIMIT * ALERT_AT) await alertOnce(used + 1, now);

  let lastError = '';
  for (let attempt = 1; attempt <= SMS_MAX_ATTEMPTS; attempt++) {
    try {
      const { messageId } = await smsProvider.send(to, body, smsSenderId());
      metric('sms_sent', { template, provider: smsProvider.name });
      await prisma.smsLog.create({ data: { toMasked, template, status: 'SENT', provider: smsProvider.name, providerMessageId: messageId, attempts: attempt } });
      return { ok: true, status: 'SENT' };
    } catch (error) {
      const retryable = error instanceof SmsSendError ? error.retryable : true;
      lastError = error instanceof Error ? error.message : String(error);
      if (!retryable || attempt === SMS_MAX_ATTEMPTS) {
        logger.error('sms failed', { provider: smsProvider.name, template, to: toMasked, attempts: attempt, error: lastError });
        metric('sms_failed', { template, provider: smsProvider.name });
        await prisma.smsLog.create({ data: { toMasked, template, status: 'FAILED', provider: smsProvider.name, attempts: attempt, error: lastError.slice(0, 300) } });
        return { ok: false, status: 'FAILED' };
      }
      await sleep(backoffMs(attempt));
    }
  }
  return { ok: false, status: 'FAILED' };
}
