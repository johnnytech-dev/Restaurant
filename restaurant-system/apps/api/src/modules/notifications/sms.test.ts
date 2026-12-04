/**
 * Go-live Part 2: SMS delivery. Retries with backoff (max 3), the sms_log dead-letter log (masked numbers,
 * never the code), the OTP fallback message, per-IP limits, the daily budget and the Africa's Talking request.
 */
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../../test/fakePrisma.js';
import { OPEN } from '../../test/helpers.js';
import { fakeFetch } from '../../test/fixtures/flutterwave.js';

vi.mock('../../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../../utils/prisma.js')>('../../utils/prisma.js');
  return { ...actual, prisma: (await import('../../test/fakePrisma.js')).fake.prisma };
});

const { createApp } = await import('../../app.js');
const sms = await import('./sms.service.js');
const { smsText } = await import('./smsTemplates.js');
const { clearSettingsCache } = await import('../settings/settings.service.js');
const { otpIpLimiter } = await import('../auth/auth.controller.js');
const { env } = await import('../../config/env.js');
const app = createApp();

/** A provider that fails `failures` times (retryable unless told otherwise), then succeeds. */
function flaky(failures: number, retryable = true) {
  const sent: { to: string; body: string; from: string }[] = [];
  let calls = 0;
  return {
    sent,
    get calls() {
      return calls;
    },
    provider: {
      name: 'test',
      async send(to: string, body: string, from: string) {
        calls++;
        if (calls <= failures) throw new sms.SmsSendError('GatewayError (501)', retryable);
        sent.push({ to, body, from });
        return { messageId: `ATXid_${calls}` };
      },
    },
  };
}

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  clearSettingsCache();
  otpIpLimiter.reset();
});
afterAll(() => sms.setSmsProviderForTests(null));

describe('templates', () => {
  it('fit one SMS segment and say what they need to', () => {
    const otp = smsText.otp('Studio Cafe', '482913', 5);
    expect(otp).toBe('Studio Cafe code: 482913. Expires in 5 min. Never share this code.');
    expect(smsText.orderStatus('Studio Cafe', 'SC-8001', 'confirmed')).toBe('Studio Cafe: your order #SC-8001 is confirmed.');
    expect(smsText.orderStatus('Studio Cafe', 'SC-8001', 'ready for pickup')).toBe('Studio Cafe: your order #SC-8001 is ready for pickup.');
    const receipt = smsText.receiptLink('Studio Cafe', 'SC-8001', 'https://studiocafe.ug/orders/0f8fad5b-d9cb-469f-a165-70867728950e/receipt?token=abcdefghijklmnopqrstuvwx');
    for (const text of [otp, receipt]) {
      expect(text.length).toBeLessThanOrEqual(160);
      expect(text).toMatch(/^[\x20-\x7E]+$/); // plain GSM-safe characters
    }
  });
});

describe('retries and the dead-letter log', () => {
  it('retries a temporary error and logs the success with the attempt count; the text is not stored', async () => {
    const p = flaky(1);
    sms.setSmsProviderForTests(p.provider, () => 0);
    expect(await sms.sendSms('+256772123456', smsText.otp('Studio Cafe', '482913', 5), 'OTP')).toEqual({ ok: true, status: 'SENT' });
    expect(p.calls).toBe(2);
    expect(p.sent[0].from).toBe('StudioCafe');
    expect(fake.db.smsLog).toEqual([expect.objectContaining({ toMasked: '•••• 3456', template: 'OTP', status: 'SENT', attempts: 2, providerMessageId: 'ATXid_2' })]);
    expect(JSON.stringify(fake.db.smsLog)).not.toMatch(/482913|772123456/);
  });

  it('gives up after 3 attempts and writes a FAILED row', async () => {
    const p = flaky(5);
    sms.setSmsProviderForTests(p.provider, () => 0);
    expect(await sms.sendSms('+256772123456', 'hello', 'ORDER_READY')).toEqual({ ok: false, status: 'FAILED' });
    expect(p.calls).toBe(sms.SMS_MAX_ATTEMPTS);
    expect(fake.db.smsLog[0]).toMatchObject({ status: 'FAILED', attempts: 3, error: 'GatewayError (501)' });
  });

  it('does not retry a permanent error (e.g. invalid number)', async () => {
    const p = flaky(5, false);
    sms.setSmsProviderForTests(p.provider, () => 0);
    await sms.sendSms('+256772123456', 'hello');
    expect(p.calls).toBe(1);
  });
});

describe('OTP fallback and limits', () => {
  it('when SMS fails after retries, sign-in says "We couldn\'t send the code. Try again or use email sign-in."', async () => {
    sms.setSmsProviderForTests(flaky(9).provider, () => 0);
    const res = await request(app).post('/api/auth/otp/send').send({ phone: '+256772123456' });
    expect(res.status).toBe(503);
    expect(res.body.error).toMatchObject({ code: 'OTP_SEND_FAILED', message: "We couldn't send the code. Try again or use email sign-in." });
    expect(fake.db.smsLog[0]).toMatchObject({ template: 'OTP', status: 'FAILED' });
  });

  it('limits code requests per IP (on top of the per-phone limits)', async () => {
    sms.setSmsProviderForTests(flaky(0).provider, () => 0);
    // 30 different phones from one IP (each phone is within its own limits)
    for (let i = 0; i < 30; i++) expect((await request(app).post('/api/auth/otp/send').send({ phone: `+2567721234${String(i).padStart(2, '0')}` })).status).toBe(202);
    const res = await request(app).post('/api/auth/otp/send').send({ phone: '+256701234567' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('OTP_SEND_LIMIT');
  });
});

describe('daily budget', () => {
  it('alerts the admin once at 80%, blocks non-OTP texts at 100% and keeps a little headroom for sign-in codes', async () => {
    const p = flaky(0);
    sms.setSmsProviderForTests(p.provider, () => 0);
    const limit = env.SMS_DAILY_LIMIT;
    for (let i = 0; i < limit - 1; i++) fake.db.smsLog.push({ id: `seed-${i}`, toMasked: '•••• 0000', template: 'OTHER', status: 'SENT', provider: 'test', attempts: 1, createdAt: OPEN });

    expect((await sms.sendSms('+256772123456', 'ready', 'ORDER_READY', OPEN)).ok).toBe(true); // reaches 100%
    expect(fake.db.adminAuditLog.filter((a) => a.action === 'sms.budget_alert')).toHaveLength(1);
    expect(await sms.sendSms('+256772123456', 'ready', 'ORDER_READY', OPEN)).toEqual({ ok: false, status: 'BLOCKED_BUDGET' });
    expect((await sms.sendSms('+256772123456', 'code', 'OTP', OPEN)).ok).toBe(true);
    expect(fake.db.adminAuditLog.filter((a) => a.action === 'sms.budget_alert')).toHaveLength(1); // once a day
  });

  it('counts the day in the restaurant time zone', () => {
    expect(sms.startOfLocalDay(new Date('2026-11-24T22:30:00Z'), 'Africa/Kampala').toISOString()).toBe('2026-11-24T21:00:00.000Z');
    expect(sms.startOfLocalDay(new Date('2026-11-24T20:30:00Z'), 'Africa/Kampala').toISOString()).toBe('2026-11-23T21:00:00.000Z');
  });
});

describe("Africa's Talking request", () => {
  const ok = { SMSMessageData: { Message: 'Sent to 1/1 Total Cost: UGX 25.0000', Recipients: [{ statusCode: 101, number: '+256772123456', status: 'Success', cost: 'UGX 25.0000', messageId: 'ATXid_abc' }] } };

  it('posts a form to the live endpoint with the apiKey header and the sender ID', async () => {
    const api = fakeFetch(() => [201, ok]);
    const at = new sms.AfricasTalkingProvider({ username: 'studiocafe', apiKey: 'atsk_test_key', fetch: api.impl });
    expect(await at.send('+256772123456', 'hello', 'StudioCafe')).toEqual({ messageId: 'ATXid_abc' });
    expect(api.calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.africastalking.com/version1/messaging',
      headers: { apiKey: 'atsk_test_key', Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: { username: 'studiocafe', to: '+256772123456', message: 'hello', from: 'StudioCafe' },
    });
  });

  it('uses the sandbox host for the "sandbox" username, without a sender ID', async () => {
    const api = fakeFetch(() => [201, ok]);
    await new sms.AfricasTalkingProvider({ username: 'sandbox', apiKey: 'k', fetch: api.impl }).send('+256772123456', 'hi', 'StudioCafe');
    expect(api.calls[0].url).toBe('https://api.sandbox.africastalking.com/version1/messaging');
    expect(api.calls[0].body).not.toHaveProperty('from');
  });

  it('a rejected recipient (invalid sender ID, 402) is permanent; a gateway error (501) is retryable; bad key is permanent', async () => {
    const reject = (statusCode: number, status: string) => fakeFetch(() => [201, { SMSMessageData: { Recipients: [{ statusCode, status, number: '+256772123456', messageId: 'None' }] } }]);
    await expect(new sms.AfricasTalkingProvider({ username: 'u', apiKey: 'k', fetch: reject(402, 'InvalidSenderId').impl }).send('+256772123456', 'x', 'S')).rejects.toMatchObject({ retryable: false });
    await expect(new sms.AfricasTalkingProvider({ username: 'u', apiKey: 'k', fetch: reject(501, 'GatewayError').impl }).send('+256772123456', 'x', 'S')).rejects.toMatchObject({ retryable: true });
    await expect(new sms.AfricasTalkingProvider({ username: 'u', apiKey: 'k', fetch: fakeFetch(() => [401, 'The supplied authentication is invalid']).impl }).send('+256772123456', 'x', 'S')).rejects.toMatchObject({ retryable: false });
  });
});
