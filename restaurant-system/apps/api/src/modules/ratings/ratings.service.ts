/**
 * Public ratings summary from orders.customer_rating. The average and comments are only shown once there are
 * at least RATINGS_MIN_COUNT ratings (a tiny sample is misleading). Comments: 4 stars or more, trimmed to 160
 * characters, phone-like numbers removed, and the author shown by first name only (or "Guest").
 */
import { RATINGS_MIN_COUNT, type RatingsSummary } from '@studio-cafe/shared';
import { prisma } from '../../utils/prisma.js';

const COMMENT_MAX = 160;

export function cleanComment(comment: string | null): string | null {
  if (!comment) return null;
  const text = comment
    .replace(/\+?\d[\d\s().-]{5,}\d/g, '…') // never echo phone numbers
    .replace(/\S+@\S+\.\S+/g, '…') // or email addresses
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  return text.length > COMMENT_MAX ? `${text.slice(0, COMMENT_MAX - 1).trimEnd()}…` : text;
}

/** First name only, letters and hyphens; "Guest" when there is none. */
export function firstNameOf(fullName: string | null | undefined): string {
  const first = fullName?.trim().split(/\s+/)[0]?.replace(/[^\p{L}'-]/gu, '');
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : 'Guest';
}

export async function getRatingsSummary(): Promise<RatingsSummary> {
  const rated = await prisma.order.findMany({
    where: { customerRating: { not: null } },
    orderBy: { ratedAt: 'desc' },
    select: { customerRating: true, ratingComment: true, ratedAt: true, createdAt: true, user: { select: { fullName: true } } },
  });
  const count = rated.length;
  if (count < RATINGS_MIN_COUNT) return { average: null, count, recent: [] };
  const sum = rated.reduce((n, r) => n + (r.customerRating ?? 0), 0);
  return {
    average: Math.round((sum / count) * 10) / 10,
    count,
    recent: rated
      .filter((r) => (r.customerRating ?? 0) >= 4)
      .slice(0, 5)
      .map((r) => ({
        rating: r.customerRating!,
        comment: cleanComment(r.ratingComment),
        firstName: firstNameOf(r.user?.fullName),
        date: (r.ratedAt ?? r.createdAt).toISOString(),
      })),
  };
}
