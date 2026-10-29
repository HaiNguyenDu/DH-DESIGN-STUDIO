import { vi } from '../i18n/vi.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "2 giờ trước", "hôm qua", ... (docs/02 mục 13). */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const diff = Math.max(0, now - Date.parse(iso));
  const t = vi.home;
  if (diff < MINUTE) return t.justNow;
  if (diff < HOUR) return t.minutesAgo(Math.floor(diff / MINUTE));
  if (diff < DAY) return t.hoursAgo(Math.floor(diff / HOUR));
  if (diff < 2 * DAY) return t.yesterday;
  if (diff < 7 * DAY) return t.daysAgo(Math.floor(diff / DAY));
  if (diff < 30 * DAY) return t.weeksAgo(Math.floor(diff / (7 * DAY)));
  return t.monthsAgo(Math.floor(diff / (30 * DAY)));
}
