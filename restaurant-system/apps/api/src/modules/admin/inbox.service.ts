/** Contact messages from the website's contact form (contact_messages): list and mark as handled. */
import type { ContactMessageRow, Page } from '@studio-cafe/shared';
import { HttpError } from '../../utils/httpError.js';
import { prisma } from '../../utils/prisma.js';
import { isUuid } from '../menu/menu.service.js';
import { audit } from './audit.service.js';

const toRow = (m: { id: string; name: string; phone: string | null; message: string; type?: string; orderPublicId?: string | null; createdAt: Date; handledAt: Date | null }): ContactMessageRow => ({
  id: m.id,
  name: m.name,
  phone: m.phone ?? '',
  type: m.type === 'pilot_feedback' ? 'pilot_feedback' : 'contact',
  orderPublicId: m.orderPublicId ?? null,
  message: m.message,
  createdAt: m.createdAt.toISOString(),
  handledAt: m.handledAt?.toISOString() ?? null,
});

export async function listMessages(q: { status: 'new' | 'handled' | 'all'; type?: 'all' | 'contact' | 'pilot_feedback'; page: number; pageSize: number }): Promise<Page<ContactMessageRow>> {
  const where = {
    ...(q.status === 'new' ? { handledAt: null } : q.status === 'handled' ? { handledAt: { not: null } } : {}),
    ...(q.type && q.type !== 'all' ? { type: q.type } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.contactMessage.count({ where }),
    prisma.contactMessage.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
  ]);
  return { total, page: q.page, pageSize: q.pageSize, rows: rows.map(toRow) };
}

export async function setHandled(id: string, handled: boolean): Promise<ContactMessageRow> {
  const message = isUuid(id) ? await prisma.contactMessage.findUnique({ where: { id } }) : null;
  if (!message) throw new HttpError(404, "We couldn't find that message.", 'NOT_FOUND');
  const updated = await prisma.contactMessage.update({ where: { id }, data: { handledAt: handled ? (message.handledAt ?? new Date()) : null } });
  if (Boolean(message.handledAt) !== handled) await audit({ action: handled ? 'message.handled' : 'message.reopened', entity: 'contact_message', entityId: id });
  return toRow(updated);
}
