/** Days and months as the calendar counts them. A day is `YYYY-MM-DD`, as a note's `daily`;
 *  a month is one number, year × 12 + month (0 January), so the next one is + 1. Pure functions. */
import { dayOf } from "../../core/select";

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Noon, so that a day never slips when the clocks change. */
export const dateOf = (day: string) => new Date(`${day}T12:00:00`);

export const monthOf = (day: string): number => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
export const yearOf = (month: number): number => Math.floor(month / 12);
export const firstOf = (month: number): string => `${pad(yearOf(month), 4)}-${pad((month % 12) + 1)}-01`;
export const daysIn = (month: number): number => new Date(yearOf(month), (month % 12) + 1, 0).getDate();

export function addDays(day: string, days: number): string {
  const d = dateOf(day);
  d.setDate(d.getDate() + days);
  return dayOf(d.getTime());
}

/** The same day of another month, or that month's last day when it is shorter. */
export function addMonths(day: string, months: number): string {
  const month = monthOf(day) + months;
  return `${firstOf(month).slice(0, 8)}${pad(Math.min(Number(day.slice(8)), daysIn(month)))}`;
}

/** Whole days from one day to another: negative when `to` is earlier. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / 86_400_000);

/**
 * The whole weeks a month's days fall in: its neighbours' days fill the first and the last.
 * `weekStart` is the weekday a week starts on (0 Sunday). `weeks` asks for a fixed count, for a
 * month that must not change height.
 */
export function monthGrid(month: number, weekStart: number, weeks?: number): string[][] {
  const first = firstOf(month);
  const lead = (dateOf(first).getDay() - weekStart + 7) % 7;
  const start = addDays(first, -lead);
  return Array.from({ length: weeks ?? Math.ceil((lead + daysIn(month)) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, d) => addDays(start, week * 7 + d)),
  );
}

/** The first weekday as `Intl.Locale` tells it (1 Monday to 7 Sunday): a method in some engines,
 *  a property in others, missing in a few. Sunday when it cannot be known. */
export function firstDayOf(locale: object): number {
  const l = locale as { getWeekInfo?(): { firstDay?: number }; weekInfo?: { firstDay?: number } };
  const first = (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay;
  return typeof first === "number" && first >= 1 && first <= 7 ? first % 7 : 0;
}

/** The weekday a week starts on where the person lives (0 Sunday). */
export function weekStart(tag: string = navigator.language): number {
  try {
    return firstDayOf(new Intl.Locale(tag));
  } catch {
    return 0;
  }
}

/** Where a key takes the selected day in a grid of days; null for a key that is not a move. */
export function moveDay(day: string, key: string, weekStart: number): string | null {
  const column = (dateOf(day).getDay() - weekStart + 7) % 7;
  switch (key) {
    case "ArrowLeft":
      return addDays(day, -1);
    case "ArrowRight":
      return addDays(day, 1);
    case "ArrowUp":
      return addDays(day, -7);
    case "ArrowDown":
      return addDays(day, 7);
    case "Home":
      return addDays(day, -column);
    case "End":
      return addDays(day, 6 - column);
    case "PageUp":
      return addMonths(day, -1);
    case "PageDown":
      return addMonths(day, 1);
    default:
      return null;
  }
}

/* names: the app speaks English, as the store's title of a day's note does */
const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en", options);
const MONTH = format({ month: "long" });
const MONTH_SHORT = format({ month: "short" });
const WEEKDAY = format({ weekday: "long" });
const WEEKDAY_SHORT = format({ weekday: "short" });
const MONTH_DAY = format({ month: "long", day: "numeric" });
const FULL = format({ weekday: "long", month: "long", day: "numeric", year: "numeric" });

export const monthName = (month: number): string => MONTH.format(dateOf(firstOf(month)));
export const monthShort = (month: number): string => MONTH_SHORT.format(dateOf(firstOf(month)));
/** "December 2026". */
export const monthTitle = (month: number): string => `${monthName(month)} ${yearOf(month)}`;
export const weekdayName = (day: string): string => WEEKDAY.format(dateOf(day));
/** "December 17". */
export const monthDay = (day: string): string => MONTH_DAY.format(dateOf(day));
/** "Thursday, December 17, 2026". */
export const fullDate = (day: string): string => FULL.format(dateOf(day));

/** The seven column heads, from the week's first day. */
export function weekdays(weekStart: number): { short: string; long: string }[] {
  // 2023-01-01 was a Sunday
  return Array.from({ length: 7 }, (_, i) => {
    const date = dateOf(addDays("2023-01-01", weekStart + i));
    return { short: WEEKDAY_SHORT.format(date), long: WEEKDAY.format(date) };
  });
}

/** How far a day is from today, in words: "today", "tomorrow", "in 5 days", "3 days ago". */
export const away = (day: string, today: string): string =>
  new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(daysBetween(today, day), "day");
