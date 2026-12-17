import { ChevronLeft, ChevronRight } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { dayOf } from "../../core/select";
import { useStore } from "../../core/store";
import { IconButton } from "../../ui/IconButton";
import { spring } from "../../ui/motion";
import { dayLabel } from "./holds";
import { HEADS, useDays, useNow, WEEK_START } from "./hooks";
import { firstOf, monthGrid, monthName, monthOf, monthTitle, moveDay, yearOf } from "./month";
import "./mini.css";

/** A compact month for the side panel: a dot under each day that has its daily note, today
 *  marked; a click opens that day's note, the arrows change the month. Always six weeks, so
 *  what lies under it never moves. */
export function MiniMonth() {
  const now = useNow();
  const today = dayOf(now);
  const days = useDays();
  // the month on show, and which way it came in from
  const [{ month, dir }, setShown] = useState(() => ({ month: monthOf(today), dir: 0 }));
  // the day the arrow keys stand on
  const [at, setAt] = useState(today);
  const grid = useRef<HTMLDivElement>(null);
  const follow = useRef(false);

  const weeks = useMemo(() => monthGrid(month, WEEK_START, 6), [month]);
  const show = (next: number) => setShown((s) => (next === s.month ? s : { month: next, dir: next > s.month ? 1 : -1 }));
  const stop = weeks.some((w) => w.includes(at)) ? at : monthOf(today) === month ? today : firstOf(month);

  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-day="${at}"]`)?.focus({ preventScroll: true });
  }, [at]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const next = moveDay(stop, e.key, WEEK_START);
    if (!next) return;
    e.preventDefault();
    follow.current = true;
    setAt(next);
    show(monthOf(next));
  };

  return (
    <section className="cal-mini" aria-label="Month">
      <header className="cal-mini-bar">
        {/* the new name arrives and the old one simply goes */}
        <motion.b key={month} initial={{ opacity: 0, x: dir * 10 }} animate={{ opacity: 1, x: 0 }} transition={spring.snap}>
          {monthName(month)} <span>{yearOf(month)}</span>
        </motion.b>
        <IconButton size="sm" icon={ChevronLeft} label="Previous month" onClick={() => show(month - 1)} />
        <IconButton size="sm" icon={ChevronRight} label="Next month" onClick={() => show(month + 1)} />
      </header>
      <div className="cal-mini-heads" aria-hidden="true">
        {HEADS.map((d) => (
          <span key={d.long}>{d.short.slice(0, 2)}</span>
        ))}
      </div>
      <motion.div
        key={month}
        ref={grid}
        role="grid"
        aria-label={monthTitle(month)}
        className="cal-mini-grid"
        initial={{ opacity: 0, x: dir * 18 }}
        animate={{ opacity: 1, x: 0 }}
        transition={spring.snap}
        onKeyDown={onKeyDown}
      >
        <div role="row" className="sr-only">
          {HEADS.map((d) => (
            <span key={d.long} role="columnheader">
              {d.long}
            </span>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]} role="row" className="cal-mini-week">
            {week.map((day) => {
              const holds = days.get(day);
              return (
                <div key={day} role="gridcell">
                  <button
                    type="button"
                    className="cal-mini-day"
                    data-day={day}
                    data-outside={monthOf(day) !== month || undefined}
                    data-today={day === today || undefined}
                    data-hue={holds?.daily ? (holds.hue ?? "none") : undefined}
                    tabIndex={day === stop ? 0 : -1}
                    aria-label={dayLabel(day, holds, today, now)}
                    aria-current={day === today ? "date" : undefined}
                    onFocus={() => setAt(day)}
                    onClick={() => useStore.getState().openDaily(day)}
                  >
                    {Number(day.slice(8))}
                    {holds?.daily && <i className="cal-mini-dot" />}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </motion.div>
    </section>
  );
}
