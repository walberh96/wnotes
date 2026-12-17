/** A time as a card and a note's meta line say it. */

const DAY = 86_400_000;
const startOfDay = (t: number) => new Date(t).setHours(0, 0, 0, 0);
const time = (t: number) => new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(t);
const date = (t: number, now: number) =>
  new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: new Date(t).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric",
  }).format(t);

/** "2:32 PM" today, "Yesterday", "Dec 12", "Dec 12, 2025". */
export function whenShort(t: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY);
  if (days <= 0) return time(t);
  if (days === 1) return "Yesterday";
  return date(t, now);
}

/** "today at 2:32 PM", "yesterday at 4:10 PM", "Dec 12", "Dec 12, 2025". */
export function whenLong(t: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY);
  if (days <= 0) return `today at ${time(t)}`;
  if (days === 1) return `yesterday at ${time(t)}`;
  return date(t, now);
}

/** "Dec 12, 2025, 2:32 PM": for the details of a note. */
export const whenFull = (t: number) =>
  new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(t);
