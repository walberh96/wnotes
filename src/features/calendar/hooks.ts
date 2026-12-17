/** The open vault as the calendar reads it. */
import { useEffect, useMemo, useState } from "react";
import { useFolders, useNotes } from "../../core/hooks";
import { daysOf, type Holds } from "./holds";
import { weekdays, weekStart } from "./month";

/** The weekday the person's week starts on (0 Sunday): asked once, it does not change. */
export const WEEK_START = weekStart();
/** The seven column heads, from that day. */
export const HEADS = weekdays(WEEK_START);

/** Every day that holds something, by day. */
export function useDays(): Map<string, Holds> {
  const notes = useNotes();
  const folders = useFolders();
  return useMemo(() => daysOf(notes, folders), [notes, folders]);
}

/** The time, read again every minute: today moves at midnight, a task turns overdue. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
