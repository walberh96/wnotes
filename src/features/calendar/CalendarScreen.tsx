import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dayOf } from "../../core/select";
import { useStore } from "../../core/store";
import { DayPanel } from "./DayPanel";
import { Deck } from "./Deck";
import { Empty } from "./Empty";
import { Header } from "./Header";
import { streakOf } from "./holds";
import { HEADS, useDays, useNow } from "./hooks";
import { monthOf } from "./month";
import { MonthGrid } from "./MonthGrid";
import { useDeck } from "./useDeck";
import { useKeys } from "./useKeys";
import { useSwipe } from "./useSwipe";
import "./calendar.css";

/** The calendar: a month of days with their daily notes and the tasks due, and beside it the
 *  day that is selected. */
export function CalendarScreen() {
  const now = useNow();
  const today = dayOf(now);
  const days = useDays();
  const [selected, setSelected] = useState(today);
  const { deck, pos, month, go } = useDeck(monthOf(today));
  const root = useRef<HTMLElement>(null);
  const area = useRef<HTMLDivElement>(null);
  // the focus is due on the selected day once it is drawn
  const follow = useRef(false);
  // only the month the screen opens on is dealt week by week
  const [arrive, setArrive] = useState(true);
  useEffect(() => setArrive(false), []);

  // Selecting a day of another month turns the page to it. The focus goes along when asked to
  // (a move made with the keys), and whenever it is in the grid already: an engine that does not
  // focus what is clicked would otherwise leave it on another day than the selected one.
  const select = useCallback(
    (day: string, focus = false) => {
      if (day !== selected && (focus || document.activeElement?.closest(".cal-grid"))) follow.current = true;
      setSelected(day);
      go(monthOf(day));
    },
    [go, selected],
  );
  const open = useCallback((day: string) => void useStore.getState().openDaily(day), []);
  const streak = useMemo(() => streakOf((day) => !!days.get(day)?.daily, today), [days, today]);
  const none = useMemo(() => ![...days.values()].some((d) => d.daily), [days]);

  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    root.current?.querySelector<HTMLElement>(`.cal-sheet[data-front] [data-day="${selected}"]`)?.focus({ preventScroll: true });
  }, [selected]);

  const step = useCallback((dir: -1 | 1) => go((m) => m + dir), [go]);
  useKeys({ selected, select, open, go });
  useSwipe(area, step);

  return (
    <section ref={root} className="cal" aria-label="Calendar">
      <Header
        month={month}
        thisMonth={monthOf(today)}
        streak={streak}
        onStep={step}
        onMonth={go}
        onToday={() => select(dayOf(Date.now()))}
      />
      {none && <Empty />}
      <div className="cal-body">
        <div ref={area} className="cal-month">
          <div className="cal-heads" aria-hidden="true">
            {HEADS.map((d) => (
              <span key={d.long} className="eyebrow">
                {d.short}
              </span>
            ))}
          </div>
          <Deck deck={deck} pos={pos}>
            {(m) => <MonthGrid month={m} days={days} today={today} now={now} selected={selected} arrive={arrive} onSelect={select} onOpen={open} />}
          </Deck>
        </div>
        <DayPanel day={selected} today={today} now={now} holds={days.get(selected)} />
      </div>
    </section>
  );
}
