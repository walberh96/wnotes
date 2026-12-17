/** A due mark's text (`YYYY-MM-DD` or `YYYY-MM-DD HH:MM`) as the picker and the chip need it:
 *  taken apart, typed by hand, shown in words, laid out as a month. Pure functions. */
import { dayOf } from "../../core/select";

const pad = (n: number) => String(n).padStart(2, "0");
/** Noon, so that a day never slips when the clocks change. */
const dateOf = (day: string) => new Date(`${day}T12:00:00`);

export function splitDue(due: string | null): { day: string | null; time: string } {
  const [day, time = ""] = (due ?? "").split(" ");
  return { day: day || null, time };
}

export const joinDue = (day: string, time: string) => (time ? `${day} ${time}` : day);

/** A time as a person types it ("9", "9:30", "930", "2pm", "14.05") as `HH:MM`; "" for none,
 *  null for what is not a time. */
export function parseTime(text: string): string | null {
  const t = text.trim().toLowerCase();
  if (!t) return "";
  const m = /^(\d{1,2})(?:[:.h ]?(\d{2}))?\s*(?:([ap])\.?m?\.?)?$/.exec(t);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  if (m[3]) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (m[3] === "p" ? 12 : 0);
  }
  return hour > 23 || minute > 59 ? null : `${pad(hour)}:${pad(minute)}`;
}

export function shiftDay(day: string, days: number): string {
  const d = dateOf(day);
  d.setDate(d.getDate() + days);
  return dayOf(d.getTime());
}

/** `month` is `YYYY-MM`. */
export function shiftMonth(month: string, months: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + months, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** Six weeks of days around a month; `firstDay` is the weekday a week starts on (0 Sunday). */
export function monthGrid(month: string, firstDay: number): string[][] {
  const first = `${month}-01`;
  const start = shiftDay(first, -((dateOf(first).getDay() - firstDay + 7) % 7));
  return Array.from({ length: 6 }, (_, week) => Array.from({ length: 7 }, (_, d) => shiftDay(start, week * 7 + d)));
}

/** Whole days from today to `day`: negative in the past. */
export const daysAway = (day: string, now: number): number =>
  Math.round((dateOf(day).getTime() - dateOf(dayOf(now)).getTime()) / 86_400_000);

/** A due mark in words: "Today 09:00", "Tomorrow", "Sat", "Dec 20", "Jan 5, 2027". */
export function dueLabel(due: string, now: number): string {
  const { day, time } = splitDue(due);
  if (!day) return "";
  const away = daysAway(day, now);
  const date = dateOf(day);
  const words =
    away === 0
      ? "Today"
      : away === 1
        ? "Tomorrow"
        : away === -1
          ? "Yesterday"
          : away > 1 && away < 7
            ? new Intl.DateTimeFormat("en", { weekday: "short" }).format(date)
            : new Intl.DateTimeFormat("en", {
                month: "short",
                day: "numeric",
                year: date.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric",
              }).format(date);
  return time ? `${words} ${time}` : words;
}

/** The days one click away. */
export function quickDays(today: string): { label: string; day: string }[] {
  const toMonday = (8 - dateOf(today).getDay()) % 7 || 7;
  return [
    { label: "Today", day: today },
    { label: "Tomorrow", day: shiftDay(today, 1) },
    { label: "Next week", day: shiftDay(today, toMonday) },
  ];
}
