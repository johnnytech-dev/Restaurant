/** Calendar-day helpers in the restaurant's IANA time zone (e.g. Africa/Kampala), without extra libraries. */

function partsIn(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') };
}

/** Offset of the zone from UTC at that instant, in milliseconds. */
function offsetMs(date: Date, timeZone: string): number {
  const p = partsIn(date, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
}

/** "2026-11-25" for the restaurant's local calendar day of `date`. */
export function dateKeyInZone(date: Date, timeZone: string): string {
  const p = partsIn(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** The instant local midnight began on the day containing `date`, `daysAgo` days back. */
export function startOfDayInZone(date: Date, timeZone: string, daysAgo = 0): Date {
  const p = partsIn(date, timeZone);
  const localMidnightAsUtc = Date.UTC(p.year, p.month - 1, p.day - daysAgo);
  // Two passes handle zones whose offset differs between now and that midnight (DST).
  let guess = localMidnightAsUtc - offsetMs(date, timeZone);
  guess = localMidnightAsUtc - offsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

/** The instant local midnight began on a calendar day given as "YYYY-MM-DD" in the zone. */
export function startOfLocalDate(key: string, timeZone: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  // Noon UTC is on the same local calendar day for every zone between UTC-12 and UTC+12.
  return startOfDayInZone(new Date(Date.UTC(y, m - 1, d, 12)), timeZone);
}

/** Adds whole calendar days to a "YYYY-MM-DD" key. */
export function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
