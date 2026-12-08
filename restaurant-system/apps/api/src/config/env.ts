/**
 * Loads and validates environment variables from the repo-root .env.
 * Restaurant settings (hours, time zone, tax, fees, tables, delivery, payment timeout) are NOT here:
 * they live in the restaurant_settings table.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { z } from 'zod';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
config({ path: path.join(repoRoot, '.env') });
config(); // fall back to a .env in the current working directory

/**
 * On Vercel the site and the API share one domain, so the website address defaults to the deployment's own
 * (production domain, else this deployment's URL). Set WEB_ORIGIN / CORS_ORIGIN to override (custom domain).
 */
const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
if (process.env.VERCEL && vercelHost) {
  process.env.WEB_ORIGIN ||= `https://${vercelHost}`;
  process.env.CORS_ORIGIN ||= `https://${vercelHost}`;
}

const postgresUrl = (name: string) =>
  z
    .string()
    .min(1, `${name} is required`)
    .refine(
      (v) => /^postgres(ql)?:\/\//.test(v),
      `${name} must be a PostgreSQL connection string (postgresql://user:password@host/db?sslmode=require). ` +
        'In Neon, copy it from Connect > "Connection string", not the Data API (https://…apirest…) URL.',
    );

/** Empty values in .env (e.g. EMAIL_API_KEY=) mean "not set". */
const optional = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  /** Neon pooled connection, used by the app. */
  DATABASE_URL: postgresUrl('DATABASE_URL'),
  /** Neon direct connection, used only by Prisma migrations (optional at runtime). */
  DIRECT_URL: optional(postgresUrl('DIRECT_URL')),
  /** Old name of DIRECT_URL, still accepted. */
  DATABASE_URL_UNPOOLED: optional(postgresUrl('DATABASE_URL_UNPOOLED')),
  /** Behind a proxy (Render, a load balancer): how many hops to trust for the client IP, e.g. 1. */
  TRUST_PROXY: optional(z.string().regex(/^(\d+|true|false|loopback)$/, 'TRUST_PROXY: a hop count such as 1')),
  /** Socket.IO Redis adapter, needed only when running more than one API instance. */
  REDIS_URL: optional(z.string().regex(/^rediss?:\/\//, 'REDIS_URL must start with redis:// or rediss://')),
  /** Protects /api/cron/* (Vercel Cron sends it as "Authorization: Bearer <CRON_SECRET>"). Unset = cron routes off. */
  CRON_SECRET: optional(z.string()),
  /** Set by Vercel: "1" when running there; the URLs of this deployment and of production (no https://). */
  VERCEL: optional(z.string()),
  VERCEL_ENV: optional(z.enum(['production', 'preview', 'development'])),
  VERCEL_URL: optional(z.string()),
  VERCEL_BRANCH_URL: optional(z.string()),
  VERCEL_PROJECT_PRODUCTION_URL: optional(z.string()),
  /** Enables GET /metrics (Authorization: Bearer <METRICS_TOKEN>). */
  METRICS_TOKEN: optional(z.string()),
  /** Sentry tags. The release defaults to Render's RENDER_GIT_COMMIT. */
  SENTRY_ENVIRONMENT: optional(z.string()),
  SENTRY_RELEASE: optional(z.string()),
  RENDER_GIT_COMMIT: optional(z.string()),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),

  /**
   * Webhook secret. mock: HMAC-SHA256 key (X-Signature). flutterwave: the "Secret hash" you type in the
   * Flutterwave dashboard (Settings > Webhooks); Flutterwave sends it back in the verif-hash header.
   */
  PAYMENT_WEBHOOK_SECRET: z.string().min(16).default('dev-only-webhook-secret-change-me'),
  /** Which card / mobile money gateway to use: "mock" (development, tests) or "flutterwave". */
  PAYMENT_GATEWAY: z.enum(['mock', 'flutterwave']).default('mock'),
  /**
   * Pre-launch mode: run in production before the payment and SMS accounts exist. Online payments (card, mobile
   * money) are switched off (customers pay at the counter), SMS is off, and the site and admin say so. The
   * provider checks below are skipped; secrets, database and https checks still apply.
   */
  PRELAUNCH: z.preprocess((v) => v === 'true' || v === '1' || v === true, z.boolean()).default(false),
  /** "sandbox" (test keys, TEST MODE ribbon in the admin) or "live". */
  PAYMENT_ENV: z.enum(['sandbox', 'live']).default('sandbox'),
  /** Provider keys (Flutterwave: FLWPUBK… and FLWSECK…; test keys contain _TEST). Server only. */
  PAYMENT_PUBLIC_KEY: optional(z.string()),
  PAYMENT_SECRET_KEY: optional(z.string()),
  /** Provider API base URL. Flutterwave v3: https://api.flutterwave.com/v3 (same host for test and live keys). */
  PAYMENT_BASE_URL: optional(z.string().url()),
  /**
   * Orders are cancelled when unpaid after restaurant_settings.payment_timeout_minutes (Admin > Settings).
   * Set this to override it from the environment.
   */
  ORDER_PAYMENT_TIMEOUT_MINUTES: optional(z.coerce.number().int().min(5).max(240)),

  /** SMS: "console" prints (development), "africastalking" sends, "twilio" is a placeholder (not implemented). */
  SMS_PROVIDER: z.enum(['console', 'africastalking', 'twilio']).default('console'),
  /** Africa's Talking app username ("sandbox" for the sandbox app) and API key. */
  SMS_USERNAME: optional(z.string()),
  SMS_API_KEY: optional(z.string()),
  /** Most SMS sent per day (Africa/Kampala). At 80% the admin is alerted; at 100% non-OTP SMS stop, then OTP too. */
  SMS_DAILY_LIMIT: z.coerce.number().int().min(1).default(500),
  /** Daily summary (and data-integrity report) at closing time + 15 minutes. Either or both. */
  OWNER_EMAIL: optional(z.string().email('OWNER_EMAIL must be an email address')),
  OWNER_PHONE: optional(z.string().regex(/^\+[1-9]\d{7,14}$/, 'OWNER_PHONE must be in international format, e.g. +256772123456')),
  // Where uploaded menu photos are written (served at /api/uploads). Relative to the API's working directory.
  UPLOAD_DIR: z.string().min(1).default('uploads'),

  /** Where the website lives (receipt links in SMS and email). Defaults to the first CORS_ORIGIN. */
  WEB_ORIGIN: optional(z.string().url()),
  /** Receipt emails: "console" prints them (development); "resend" or "sendgrid" send them with EMAIL_API_KEY. */
  EMAIL_PROVIDER: z.enum(['console', 'resend', 'sendgrid']).default('console'),
  EMAIL_API_KEY: optional(z.string()),
  /** Sender, e.g. "Studio Cafe <receipts@studiocafe.com>". */
  EMAIL_FROM: optional(z.string()),
  /** HMAC secret for guest receipt links (?token=). Required in production; derived from JWT_SECRET in development. */
  RECEIPT_LINK_SECRET: optional(z.string()),
  /**
   * SMS sender ID shown on the customer's phone (alphanumeric, max 11 characters, no spaces).
   * Defaults to the brand's compact name. Most providers and many countries need it registered first.
   */
  SMS_SENDER_ID: optional(z.string().regex(/^[A-Za-z0-9]{1,11}$/, 'SMS_SENDER_ID: 1-11 letters or digits, no spaces')),
  /** Sentry error tracking. Disabled when empty. */
  SENTRY_DSN: optional(z.string().url()),

  /** Uploaded menu photos: "local" (UPLOAD_DIR on this server) or "s3" (S3-compatible: AWS S3, Cloudflare R2, Supabase Storage). */
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  STORAGE_BUCKET: optional(z.string()),
  /** e.g. https://<account-id>.r2.cloudflarestorage.com or https://<project>.supabase.co/storage/v1/s3 */
  STORAGE_ENDPOINT: optional(z.string().url()),
  STORAGE_KEY: optional(z.string()),
  STORAGE_SECRET: optional(z.string()),
  STORAGE_REGION: z.string().default('auto'),
  /** Public base URL of the bucket or CDN, e.g. https://cdn.studiocafe.com */
  PUBLIC_ASSET_URL: optional(z.string().url()),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  console.error('Copy the missing ones from .env.example into .env in the repo root.');
  // Serverless (Vercel): throw so the function wrapper (api/index.mjs) can report it; a server process exits.
  if (process.env.VERCEL) throw new Error(`Invalid environment variables: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`);
  process.exit(1);
}

/** Keys the chosen gateway needs. In production with PAYMENT_ENV=live, a missing one stops the API from starting. */
export function missingPaymentKeys(e: z.infer<typeof EnvSchema>): string[] {
  if (e.PAYMENT_GATEWAY === 'mock') return [];
  const required = ['PAYMENT_PUBLIC_KEY', 'PAYMENT_SECRET_KEY', 'PAYMENT_BASE_URL'] as const;
  const missing: string[] = required.filter((k) => !e[k]);
  if (e.PAYMENT_WEBHOOK_SECRET === 'dev-only-webhook-secret-change-me') missing.push('PAYMENT_WEBHOOK_SECRET');
  return missing;
}

const PLACEHOLDER = /change-?me|placeholder|dev-only|replace[-_]?me|example|your[-_ ]?(secret|key)|^(.)\2+$/i;

/**
 * Production refuses to boot on any of these. Our own secrets need 32+ characters; provider credentials
 * (their format is set by the provider) must be present and not placeholders. Returns every problem found.
 */
export function productionProblems(e: z.infer<typeof EnvSchema>): string[] {
  const problems: string[] = [];
  const secret = (name: string, value: string | undefined, min = 32) => {
    if (!value) problems.push(`${name} is missing`);
    else if (PLACEHOLDER.test(value)) problems.push(`${name} is a placeholder value`);
    else if (value.length < min) problems.push(`${name} must be at least ${min} characters (it has ${value.length})`);
  };
  secret('JWT_SECRET', e.JWT_SECRET);
  secret('RECEIPT_LINK_SECRET', e.RECEIPT_LINK_SECRET);
  if (!e.PRELAUNCH) secret('PAYMENT_WEBHOOK_SECRET', e.PAYMENT_WEBHOOK_SECRET);
  if (e.METRICS_TOKEN !== undefined) secret('METRICS_TOKEN', e.METRICS_TOKEN);
  if (e.CRON_SECRET !== undefined) secret('CRON_SECRET', e.CRON_SECRET);
  if (e.VERCEL && e.STORAGE_PROVIDER === 'local' && !e.PRELAUNCH) problems.push('STORAGE_PROVIDER=local does not work on Vercel (read-only disk); use s3 (Cloudflare R2, S3, Supabase Storage)');
  if (e.JWT_SECRET && e.JWT_SECRET === e.RECEIPT_LINK_SECRET) problems.push('JWT_SECRET and RECEIPT_LINK_SECRET must be different');

  if (e.PRELAUNCH) {
    // Pre-launch: no online payments and no SMS, so their providers are not needed yet.
  } else if (e.PAYMENT_GATEWAY === 'mock') problems.push('PAYMENT_GATEWAY=mock is for development; use flutterwave (or set PRELAUNCH=true until your accounts are ready)');
  else {
    for (const name of missingPaymentKeys(e).filter((k) => k !== 'PAYMENT_WEBHOOK_SECRET')) problems.push(`${name} is missing`);
    if (e.PAYMENT_SECRET_KEY && PLACEHOLDER.test(e.PAYMENT_SECRET_KEY)) problems.push('PAYMENT_SECRET_KEY is a placeholder value');
    if (e.PAYMENT_ENV === 'live' && /_TEST/.test(e.PAYMENT_SECRET_KEY ?? '')) problems.push('PAYMENT_ENV=live but PAYMENT_SECRET_KEY is a test key');
  }
  if (e.SMS_PROVIDER === 'console' && !e.PRELAUNCH) problems.push('SMS_PROVIDER=console is for development; use africastalking (or set PRELAUNCH=true until your accounts are ready)');
  if (e.SMS_PROVIDER === 'twilio') problems.push('SMS_PROVIDER=twilio is not implemented; use africastalking');
  if (e.SMS_PROVIDER === 'africastalking') {
    if (!e.SMS_USERNAME) problems.push('SMS_USERNAME is missing');
    if (!e.SMS_API_KEY) problems.push('SMS_API_KEY is missing');
    else if (PLACEHOLDER.test(e.SMS_API_KEY)) problems.push('SMS_API_KEY is a placeholder value');
  }
  if (e.EMAIL_PROVIDER !== 'console' && !e.EMAIL_API_KEY) problems.push(`EMAIL_API_KEY is missing (EMAIL_PROVIDER=${e.EMAIL_PROVIDER})`);
  if (e.STORAGE_PROVIDER === 's3') {
    for (const name of ['STORAGE_BUCKET', 'STORAGE_ENDPOINT', 'STORAGE_KEY', 'STORAGE_SECRET'] as const) if (!e[name]) problems.push(`${name} is missing (STORAGE_PROVIDER=s3)`);
  }

  if (!e.WEB_ORIGIN) problems.push('WEB_ORIGIN is missing (the https address of the website)');
  else if (!e.WEB_ORIGIN.startsWith('https://')) problems.push('WEB_ORIGIN must be an https:// address');
  for (const origin of e.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)) {
    if (!origin.startsWith('https://')) problems.push(`CORS_ORIGIN entry "${origin}" must be https://`);
  }
  const ssl = (name: string, url: string | undefined) => {
    if (url && !/[?&]sslmode=(require|verify-ca|verify-full)(&|$)/.test(url)) problems.push(`${name} must include sslmode=require`);
  };
  ssl('DATABASE_URL', e.DATABASE_URL);
  ssl('DIRECT_URL', e.DIRECT_URL ?? e.DATABASE_URL_UNPOOLED);
  return problems;
}

if (parsed.data.NODE_ENV === 'production') {
  const problems = productionProblems(parsed.data);
  if (problems.length) {
    const message = ['The API will not start in production. Fix these environment variables:', ...problems.map((p) => `  - ${p}`), 'See docs/ENVIRONMENTS.md.'].join('\n');
    console.error(message);
    if (parsed.data.VERCEL) throw new Error(message);
    process.exit(1);
  }
}

export const env = parsed.data;

/** Base URL of the website, without a trailing slash. */
export const webOrigin = (): string => (env.WEB_ORIGIN ?? env.CORS_ORIGIN.split(',')[0].trim()).replace(/\/+$/, '');
