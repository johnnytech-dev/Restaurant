/**
 * Real-time updates over Socket.IO.
 *
 * Rooms:
 *   user:{id}   every socket of a signed-in user
 *   kitchen     KITCHEN and ADMIN staff
 *   order:{id}  anyone allowed to see that order (joined via "order:subscribe")
 * Everyone gets menu:availability.
 *
 * Auth: the client sends its session token in the handshake (auth.token). Guests are recognised by
 * their signed guest cookie (orders.guest_token), which the browser sends with the handshake.
 *
 * Behind a proxy (Render): the client starts with HTTP long-polling and upgrades to a WebSocket; Render
 * passes WebSocket upgrades through. With ONE instance nothing else is needed (no sticky sessions). With more
 * than one instance, set REDIS_URL: events are then shared through Redis (@socket.io/redis-adapter), and the
 * load balancer must keep a client's polling requests on one instance (or clients use transports: ['websocket']).
 * The adapter packages are loaded only when REDIS_URL is set: npm install -w @studio-cafe/api @socket.io/redis-adapter redis
 */
import type { Server as HttpServer } from 'node:http';
import { logger } from '../../utils/logger.js';
import { SOCKET_EVENTS, type Role } from '@studio-cafe/shared';
import { signedCookie } from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { Server, type Socket } from 'socket.io';
import { env } from '../../config/env.js';
import { allowedOrigins } from '../../middleware/security.js';
import { prisma } from '../../utils/prisma.js';
import { GUEST_COOKIE, isStaff, type Viewer } from '../../utils/requestOwner.js';
import { orderWhere, viewerOwns } from '../orders/orders.service.js';

let io: Server | null = null;

export function getIo(): Server | null {
  return io;
}

function readGuestCookie(cookieHeader: string | undefined): string | undefined {
  const raw = cookieHeader
    ?.split(';')
    .map((part) => part.trim().split('='))
    .find(([name]) => name === GUEST_COOKIE)?.[1];
  if (!raw) return undefined;
  const value = signedCookie(decodeURIComponent(raw), env.JWT_SECRET);
  return typeof value === 'string' ? value : undefined;
}

function viewerOfSocket(socket: Socket): Viewer {
  const token = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
  if (typeof token === 'string' && token) {
    try {
      const payload = jwt.verify(token, env.JWT_SECRET) as { sub: string; role: Role };
      return { userId: payload.sub, role: payload.role };
    } catch {
      // fall through to guest
    }
  }
  return { guestToken: readGuestCookie(socket.handshake.headers.cookie) };
}

export function attachSocket(server: HttpServer): Server {
  io = new Server(server, {
    path: '/socket.io',
    cors: { origin: allowedOrigins(), credentials: true },
  });
  if (env.REDIS_URL) void useRedisAdapter(io, env.REDIS_URL);

  io.on('connection', (socket) => {
    const viewer = viewerOfSocket(socket);
    if (viewer.userId) void socket.join(`user:${viewer.userId}`);
    if (isStaff(viewer)) void socket.join('kitchen');
    // Riders (and admins) get delivery orders' status changes for the rider screen.
    if (viewer.role === 'RIDER' || viewer.role === 'ADMIN') void socket.join('riders');

    // Diners subscribe to the orders they're looking at; access is checked like GET /orders/:id.
    socket.on(SOCKET_EVENTS.SUBSCRIBE_ORDER, async (orderId: unknown, ack?: (ok: boolean) => void) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      // Socket handlers run outside Express: an uncaught error here would crash the whole process.
      try {
        const where = typeof orderId === 'string' ? orderWhere(orderId) : null;
        if (!where) return reply(false);
        const order = await prisma.order.findUnique({ where, select: { id: true, userId: true, guestToken: true } });
        const allowed = !!order && (isStaff(viewer) || viewerOwns(viewer, order));
        if (allowed) await socket.join(`order:${order!.id}`);
        reply(allowed);
      } catch (error) {
        logger.warn('socket order:subscribe failed', { error: String(error) });
        reply(false);
      }
    });
  });

  return io;
}

let redisClients: { quit: () => Promise<unknown> }[] = [];

/** Shares events between API instances through Redis (only when REDIS_URL is set). */
async function useRedisAdapter(server: Server, url: string): Promise<void> {
  // Variable specifiers: these optional packages are only needed (and installed) when REDIS_URL is used.
  const adapterPkg = '@socket.io/redis-adapter';
  const redisPkg = 'redis';
  try {
    const { createAdapter } = (await import(adapterPkg)) as { createAdapter: (pub: unknown, sub: unknown) => Parameters<Server['adapter']>[0] };
    const { createClient } = (await import(redisPkg)) as { createClient: (o: { url: string }) => { connect(): Promise<unknown>; duplicate(): any; quit(): Promise<unknown>; on(e: string, f: (err: Error) => void): void } };
    const pub = createClient({ url });
    const sub = pub.duplicate();
    for (const client of [pub, sub]) client.on('error', (error: Error) => logger.error('redis error', { error: error.message }));
    await Promise.all([pub.connect(), sub.connect()]);
    server.adapter(createAdapter(pub, sub));
    redisClients = [pub, sub];
    logger.info('socket.io redis adapter on');
  } catch (error) {
    logger.error('REDIS_URL is set but the Redis adapter could not start (npm install -w @studio-cafe/api @socket.io/redis-adapter redis)', {
      error: String((error as Error).message),
    });
    process.exitCode = 1;
    throw error;
  }
}

export async function closeSocket(): Promise<void> {
  await io?.close();
  io = null;
  await Promise.allSettled(redisClients.map((c) => c.quit()));
  redisClients = [];
}
