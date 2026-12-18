/**
 * Time handling. All instants are stored as UTC epoch milliseconds (integers).
 * Display uses Asia/Colombo (UTC+05:30, no daylight saving).
 * Appointment intervals are half-open: [start, end).
 */
export const COLOMBO_OFFSET_MINUTES = 330;
export const MINUTE_MS = 60_000;

/** Convert a Colombo local date (YYYY-MM-DD) + time (HH:mm) to a UTC epoch ms. */
export function colomboToUtcMs(date: string, time: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date');
  if (!/^\d{2}:\d{2}$/.test(time)) throw new Error('Invalid time');
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm) - COLOMBO_OFFSET_MINUTES * MINUTE_MS;
}

export function utcMsToColombo(ms: number): { date: string; time: string; minutesOfDay: number; weekday: number } {
  const local = new Date(ms + COLOMBO_OFFSET_MINUTES * MINUTE_MS);
  const date = `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}-${String(local.getUTCDate()).padStart(2, '0')}`;
  const time = `${String(local.getUTCHours()).padStart(2, '0')}:${String(local.getUTCMinutes()).padStart(2, '0')}`;
  return { date, time, minutesOfDay: local.getUTCHours() * 60 + local.getUTCMinutes(), weekday: local.getUTCDay() };
}

export function colomboToday(nowMs = Date.now()): string {
  return utcMsToColombo(nowMs).date;
}

export function addDays(date: string, days: number): string {
  const ms = colomboToUtcMs(date, '12:00') + days * 86_400_000;
  return utcMsToColombo(ms).date;
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToHhmm(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Atomic occupancy units. A unit index is floor(epochMinutes / unitMinutes).
 * Every unit touched by [start, end) is occupied; a UNIQUE(tenant, staff, unit)
 * constraint makes double booking impossible at the database level.
 */
export function occupancyUnits(startMs: number, endMs: number, unitMinutes = 15): number[] {
  if (!(endMs > startMs)) throw new Error('Appointment end must be after start');
  if (unitMinutes <= 0) throw new Error('unitMinutes must be positive');
  const unitMs = unitMinutes * MINUTE_MS;
  const first = Math.floor(startMs / unitMs);
  const last = Math.ceil(endMs / unitMs) - 1;
  const units: number[] = [];
  for (let u = first; u <= last; u++) units.push(u);
  return units;
}
