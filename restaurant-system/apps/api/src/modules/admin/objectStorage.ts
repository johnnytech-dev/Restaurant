/**
 * Where uploaded files (menu photos) are stored, chosen with STORAGE_PROVIDER:
 * - local (default): the API's disk (UPLOAD_DIR), served at /api/uploads/...
 * - s3: any S3-compatible bucket (AWS S3, Cloudflare R2, Supabase Storage S3 endpoint, MinIO) with
 *   STORAGE_ENDPOINT, STORAGE_BUCKET, STORAGE_KEY, STORAGE_SECRET (STORAGE_REGION, default "auto"),
 *   served from PUBLIC_ASSET_URL (the bucket's public URL or your CDN).
 *
 * The S3 client is a small AWS Signature V4 implementation (PUT and DELETE only), written in-house
 * because the AWS SDK could not be installed. signV4 is checked against AWS's published example.
 */
import { createHash, createHmac } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export interface ObjectStorage {
  readonly name: 'local' | 's3';
  /** Stores bytes under a key like "menu/<uuid>-960.webp"; returns the public URL. */
  put(key: string, bytes: Buffer, contentType: string): Promise<string>;
  /** Deletes a file this storage created (by its public URL). Other URLs are ignored. */
  remove(url: string): Promise<void>;
  /** The storage key for one of our public URLs, or null. */
  keyOf(url: string): string | null;
}

const KEY = /^menu\/[0-9a-f-]{36}(-(480|960))?\.(jpg|png|webp)$/;

// ---------------------------------------------------------------- local disk

export const UPLOAD_ROOT = path.resolve(process.cwd(), env.UPLOAD_DIR);
export const PUBLIC_UPLOAD_PREFIX = '/api/uploads';

export const localStorage: ObjectStorage = {
  name: 'local',
  async put(key, bytes) {
    if (!KEY.test(key)) throw new Error(`Invalid storage key ${key}`);
    const file = path.join(UPLOAD_ROOT, key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes, { flag: 'wx' });
    return `${PUBLIC_UPLOAD_PREFIX}/${key}`;
  },
  keyOf(url) {
    const key = url.startsWith(`${PUBLIC_UPLOAD_PREFIX}/`) ? url.slice(PUBLIC_UPLOAD_PREFIX.length + 1) : '';
    return KEY.test(key) ? key : null;
  },
  async remove(url) {
    const key = this.keyOf(url);
    if (!key) return;
    await unlink(path.join(UPLOAD_ROOT, key)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') logger.warn('could not delete upload', { key, error: error.message });
    });
  },
};

// ---------------------------------------------------------------- S3-compatible

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest();
const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export interface SignInput {
  method: string;
  url: string;
  headers: Record<string, string>;
  payloadHash: string;
  accessKey: string;
  secretKey: string;
  region: string;
  service?: string;
  /** "20130524T000000Z" */
  amzDate: string;
}

/** AWS Signature Version 4: returns the Authorization header value. */
export function signV4(input: SignInput): string {
  const { method, payloadHash, accessKey, secretKey, region, amzDate } = input;
  const service = input.service ?? 's3';
  const url = new URL(input.url);
  const date = amzDate.slice(0, 8);
  const headers = Object.fromEntries(Object.entries({ host: url.host, ...input.headers }).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, ' ')]));
  const names = Object.keys(headers).sort();
  const query = [...url.searchParams]
    .map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonical = [method, encodePath(decodeURIComponent(url.pathname)), query, names.map((n) => `${n}:${headers[n]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${date}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${secretKey}`, date), region), service), 'aws4_request');
  const signature = createHmac('sha256', signingKey).update(toSign).digest('hex');
  return `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope},SignedHeaders=${names.join(';')},Signature=${signature}`;
}

export interface S3Config {
  endpoint: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  region: string;
  publicUrl: string;
}

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: Buffer }) => Promise<{ ok: boolean; status: number }>;

export function s3Storage(config: S3Config, doFetch: Fetch = (url, init) => fetch(url, init as RequestInit)): ObjectStorage {
  const base = `${config.endpoint.replace(/\/+$/, '')}/${config.bucket}`;
  const publicBase = config.publicUrl.replace(/\/+$/, '');
  async function send(method: 'PUT' | 'DELETE', key: string, body?: Buffer, contentType?: string) {
    const url = `${base}/${encodePath(key)}`;
    const amzDate = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const payloadHash = sha256(body ?? '');
    const headers: Record<string, string> = { 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
    if (contentType) {
      headers['content-type'] = contentType;
      headers['cache-control'] = 'public, max-age=31536000, immutable';
    }
    const authorization = signV4({ method, url, headers, payloadHash, accessKey: config.accessKey, secretKey: config.secretKey, region: config.region, amzDate });
    const res = await doFetch(url, { method, headers: { ...headers, authorization }, body });
    if (!res.ok && !(method === 'DELETE' && res.status === 404)) throw new Error(`Storage ${method} failed with ${res.status}`);
  }
  return {
    name: 's3',
    async put(key, bytes, contentType) {
      if (!KEY.test(key)) throw new Error(`Invalid storage key ${key}`);
      await send('PUT', key, bytes, contentType);
      return `${publicBase}/${key}`;
    },
    keyOf(url) {
      const key = url.startsWith(`${publicBase}/`) ? url.slice(publicBase.length + 1) : '';
      return KEY.test(key) ? key : null;
    },
    async remove(url) {
      const key = this.keyOf(url);
      if (!key) return;
      await send('DELETE', key).catch((error) => logger.warn('could not delete upload', { key, error: String(error) }));
    },
  };
}

function fromEnv(): ObjectStorage {
  if (env.STORAGE_PROVIDER !== 's3') return localStorage;
  const missing = (['STORAGE_ENDPOINT', 'STORAGE_BUCKET', 'STORAGE_KEY', 'STORAGE_SECRET', 'PUBLIC_ASSET_URL'] as const).filter((k) => !env[k]);
  if (missing.length) throw new Error(`STORAGE_PROVIDER=s3 needs ${missing.join(', ')}`);
  return s3Storage({
    endpoint: env.STORAGE_ENDPOINT!,
    bucket: env.STORAGE_BUCKET!,
    accessKey: env.STORAGE_KEY!,
    secretKey: env.STORAGE_SECRET!,
    region: env.STORAGE_REGION,
    publicUrl: env.PUBLIC_ASSET_URL!,
  });
}

export const objectStorage: ObjectStorage = fromEnv();
