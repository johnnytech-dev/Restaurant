/**
 * Menu photos. Bytes go to object storage (objectStorage.ts: local disk in development, S3-compatible
 * in production); only the URL is saved in menu_items.image_url.
 *
 * Two ways in:
 * - saveMenuPhotoSet (preferred, used by the admin): the browser crops to 4:3 and resizes to 960x720
 *   and 480x360 WebP; the server checks both really are WebP images of exactly those sizes and stores
 *   them as <uuid>-960.webp / <uuid>-480.webp, so pages can use srcset.
 * - saveMenuImage: one JPG/PNG/WebP file as uploaded (kept for compatibility).
 *
 * Server-side resizing with sharp is the plan once it can be installed (the npm registry was
 * unreachable); the ImageProcessor below is where it plugs in.
 */
import { randomUUID } from 'node:crypto';
import { MENU_IMAGE_MAX_BYTES, type MenuImageType } from '@studio-cafe/shared';
import { HttpError } from '../../utils/httpError.js';
import { objectStorage, PUBLIC_UPLOAD_PREFIX, UPLOAD_ROOT } from './objectStorage.js';

export { PUBLIC_UPLOAD_PREFIX, UPLOAD_ROOT };

const EXTENSION: Record<MenuImageType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** URLs local storage hands out: /api/uploads/menu/<uuid>.<ext> or /api/uploads/menu/<uuid>-480|960.webp */
export const LOCAL_IMAGE_URL = new RegExp(`^/api/uploads/menu/${UUID}(\\.(jpg|png|webp)|-(480|960)\\.webp)$`);

/** Photos bundled with the web app (apps/web/public/images/menu, see CREDITS.md): /images/menu/<slug>-480|960.webp */
export const BUNDLED_IMAGE_URL = /^\/images\/menu\/[a-z0-9]+(-[a-z0-9]+)*-(480|960)\.webp$/;

/** Works out the real type from the file's first bytes. The Content-Type header alone is not trusted. */
export function detectImageType(bytes: Buffer): MenuImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Width and height of a WebP file (lossy VP8, lossless VP8L or extended VP8X), or null if it isn't one. */
export function webpSize(bytes: Buffer): { width: number; height: number } | null {
  if (detectImageType(bytes) !== 'image/webp' || bytes.length < 30) return null;
  const chunk = bytes.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null; // frame start code
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    if (bytes[20] !== 0x2f) return null;
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') {
    return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  }
  return null;
}

/** Where server-side resizing would go (sharp). Today the browser sends ready-made WebP sizes. */
export interface ImageProcessor {
  toWebpSet(bytes: Buffer): Promise<{ large: Buffer; small: Buffer }>;
}

export const PHOTO_SIZES = { large: { width: 960, height: 720 }, small: { width: 480, height: 360 } } as const;

export interface ImageStorage {
  remove(url: string): Promise<void>;
}

/** Deletes a stored photo, and its other size for a 960/480 pair. External links are ignored. */
export const imageStorage: ImageStorage = {
  async remove(url) {
    const pair = /-(480|960)\.webp$/.exec(url);
    const urls = pair ? [url.replace(/-(480|960)\.webp$/, '-960.webp'), url.replace(/-(480|960)\.webp$/, '-480.webp')] : [url];
    for (const u of urls) await objectStorage.remove(u);
  },
};

const invalid = (message = 'Choose a JPG, PNG or WebP image to upload.') => new HttpError(400, message, 'INVALID_IMAGE');

/** Validates an upload (size, declared type, real type from the bytes) and stores it. */
export async function saveMenuImage(body: unknown, declaredType: string | undefined): Promise<string> {
  if (!Buffer.isBuffer(body) || body.length === 0) throw invalid();
  if (body.length > MENU_IMAGE_MAX_BYTES) throw new HttpError(413, 'Images can be up to 5 MB.', 'FILE_TOO_LARGE');
  const detected = detectImageType(body);
  const declared = declaredType?.split(';')[0].trim().toLowerCase();
  if (!detected || (declared !== detected && !(declared === 'image/jpg' && detected === 'image/jpeg'))) {
    throw new HttpError(415, 'Only JPG, PNG and WebP images are allowed.', 'INVALID_IMAGE');
  }
  return objectStorage.put(`menu/${randomUUID()}.${EXTENSION[detected]}`, body, detected);
}

/** Decodes base64 and checks the file is a WebP of exactly the expected size. */
function checkWebp(base64: unknown, label: 'large' | 'small'): Buffer {
  if (typeof base64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw invalid();
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length === 0) throw invalid();
  if (bytes.length > MENU_IMAGE_MAX_BYTES) throw new HttpError(413, 'Images can be up to 5 MB.', 'FILE_TOO_LARGE');
  const size = webpSize(bytes);
  if (!size) throw new HttpError(415, 'The photo must be converted to WebP before upload.', 'INVALID_IMAGE');
  const want = PHOTO_SIZES[label];
  if (size.width !== want.width || size.height !== want.height) {
    throw new HttpError(400, `The ${label} photo must be ${want.width}×${want.height} (4:3), not ${size.width}×${size.height}.`, 'INVALID_IMAGE_SIZE');
  }
  return bytes;
}

/** Stores a cropped 4:3 photo at 960 and 480 wide. Returns the 960 URL (the 480 one is the same with -480). */
export async function saveMenuPhotoSet(body: { large?: unknown; small?: unknown }): Promise<string> {
  const large = checkWebp(body.large, 'large');
  const small = checkWebp(body.small, 'small');
  const id = randomUUID();
  const url = await objectStorage.put(`menu/${id}-960.webp`, large, 'image/webp');
  try {
    await objectStorage.put(`menu/${id}-480.webp`, small, 'image/webp');
  } catch (error) {
    await objectStorage.remove(url);
    throw error;
  }
  return url;
}
