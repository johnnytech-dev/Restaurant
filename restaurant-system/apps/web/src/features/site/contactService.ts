/**
 * Contact form: client-side validation (same rules as POST /api/contact) and the submit call.
 * In mock mode messages are kept in localStorage with the same 5-per-hour limit.
 */
import type { ContactMessageInput } from '@studio-cafe/shared';
import { apiClient, ApiError } from '@/lib/apiClient';
import { USE_MOCK_API } from '@/lib/config';

export type ContactField = keyof ContactMessageInput;

export function normalizePhone(phone: string): string {
  return phone.trim().replace(/[\s()-]/g, '');
}

/** Field errors, empty when the form can be sent. */
export function validateContact(input: ContactMessageInput): Partial<Record<ContactField, string>> {
  const errors: Partial<Record<ContactField, string>> = {};
  const name = input.name.trim();
  if (name.length < 2) errors.name = 'Enter your name.';
  else if (name.length > 80) errors.name = 'Use 80 characters or fewer.';
  if (!/^\+?[0-9]{7,15}$/.test(normalizePhone(input.phone))) errors.phone = 'Enter a phone number we can call back, e.g. +256 700 000000.';
  const message = input.message.trim();
  if (message.length < 10) errors.message = 'Tell us a little more (at least 10 characters).';
  else if (message.length > 2000) errors.message = 'Use 2000 characters or fewer.';
  return errors;
}

const MOCK_KEY = 'studio-cafe.mockContactMessages';
const LIMIT = 5;

async function mockSend(input: ContactMessageInput): Promise<{ id: string; receivedAt: string }> {
  await new Promise((r) => setTimeout(r, 400));
  const now = Date.now();
  const saved = JSON.parse(window.localStorage.getItem(MOCK_KEY) ?? '[]') as { at: number }[];
  if (saved.filter((m) => now - m.at < 60 * 60_000).length >= LIMIT) {
    throw new ApiError(429, "You've sent several messages already. Please try again later, or call us.", 'RATE_LIMITED');
  }
  const record = { id: crypto.randomUUID(), at: now, ...input, phone: normalizePhone(input.phone) };
  window.localStorage.setItem(MOCK_KEY, JSON.stringify([...saved, record]));
  return { id: record.id, receivedAt: new Date(now).toISOString() };
}

export const contactApi = {
  send: (input: ContactMessageInput) =>
    USE_MOCK_API ? mockSend(input) : apiClient.post<{ id: string; receivedAt: string }>('/contact', { ...input, phone: normalizePhone(input.phone) }),
};
