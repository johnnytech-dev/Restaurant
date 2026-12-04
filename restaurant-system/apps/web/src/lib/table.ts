/**
 * Reads the dine-in table number from a ?table= query value (from the QR code on the table).
 * Returns null for anything that does not look like a table label, so it is never shown raw.
 */
export function parseTableParam(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return /^[A-Za-z0-9-]{1,8}$/.test(trimmed) ? trimmed : null;
}
