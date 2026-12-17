/** A task's due date as the chip shows it: its state, its words, and the month the picker draws. */
import { DUE_RE } from "../../core/markdown";

export interface Due {
  /** `YYYY-MM-DD` */
  date: string;
  /** `HH:MM`, or null for the whole day. */
  time: string | null;
}
export type DueState = "overdue" | "today" | "upcoming" | "done";

const two = (n: number) => String(n).padStart(2, "0");
export const isoDate = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** Noon, so adding days never lands on the wrong side of a clock change. */
const dateOf = (iso: string) => new Date(`${iso}T12:00:00`);

export function parseDue(mark: string): Due | null {
  const m = DUE_RE.exec(mark);
  return m ? { date: m[1], time: m[2] ?? null } : null;
}
export const formatDue = (due: Due) => `@due(${due.date}${due.time ? ` ${due.time}` : ""})`;

export function shiftDate(iso: string, days: number): string {
  const d = dateOf(iso);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

/** Past due is red and today amber, unless the task is done. */
export function dueState(due: Due, done: boolean, now: Date): DueState {
  if (done) return "done";
  const today = isoDate(now);
  if (due.date !== today) return due.date < today ? "overdue" : "upcoming";
  return due.time !== null && due.time < `${two(now.getHours())}:${two(now.getMinutes())}` ? "overdue" : "today";
}

export function dueLabel(due: Due, now: Date): string {
  const today = isoDate(now);
  const near: Record<string, string> = { [shiftDate(today, -1)]: "Yesterday", [today]: "Today", [shiftDate(today, 1)]: "Tomorrow" };
  const day =
    near[due.date] ??
    new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
      year: due.date.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
    }).format(dateOf(due.date));
  return due.time ? `${day}, ${due.time}` : day;
}

/** The weeks of a month (`month` from 0), each seven ISO dates, with the days around it that complete them. */
export function monthGrid(year: number, month: number, weekStart = 1): string[][] {
  const first = new Date(year, month, 1, 12);
  const lead = (first.getDay() - weekStart + 7) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const start = shiftDate(isoDate(first), -lead);
  return Array.from({ length: Math.ceil((lead + days) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, d) => shiftDate(start, week * 7 + d)),
  );
}

/** `9`, `930`, `9:30`, `09.30` to `HH:MM`; null when it is not a time. */
export function parseTime(text: string): string | null {
  const m = /^(\d{1,2})(?:[:.]?(\d{2}))?$/.exec(text.trim());
  if (!m || +m[1] > 23 || +(m[2] ?? 0) > 59) return null;
  return `${two(+m[1])}:${m[2] ?? "00"}`;
}
