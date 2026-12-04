/**
 * Menu photos uploaded through the admin are stored as API paths (/api/uploads/menu/...).
 * When the API runs on another origin (VITE_API_URL), point them there; https links pass through.
 */
const API_URL = import.meta.env.VITE_API_URL as string | undefined;

export function resolveImageUrl(url: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('/api/') && API_URL && /^https?:\/\//.test(API_URL)) return new URL(url, API_URL).toString();
  return url;
}
