import { motion } from "motion/react";
import { memo, useMemo, type CSSProperties } from "react";
import { DEAL_AFTER, spring, stagger } from "../../ui/motion";
import { DayCell } from "./DayCell";
import { dayLabel, type Holds } from "./holds";
import { HEADS, WEEK_START } from "./hooks";
import { firstOf, monthGrid, monthOf, monthTitle } from "./month";
import "./calendar.css";

interface Props {
  month: number;
  days: Map<string, Holds>;
  today: string;
  now: number;
  selected: string;
  /** The screen has just opened: the weeks are dealt one after another. Read once, as the month is made. */
  arrive: boolean;
  onSelect(day: string): void;
  onOpen(day: string): void;
}

/** One month as a grid of days, in whole weeks. One highlight shows the selected day and
 *  slides to the next one; the grid has a single tab stop, the arrows move inside it. */
export const MonthGrid = memo(function MonthGrid({ month, days, today, now, selected, arrive, onSelect, onOpen }: Props) {
  const weeks = useMemo(() => monthGrid(month, WEEK_START), [month]);
  const all = useMemo(() => weeks.flat(), [weeks]);
  const at = all.indexOf(selected);
  const stop = at >= 0 ? selected : monthOf(today) === month ? today : firstOf(month);
  const place = { "--rows": weeks.length, "--col": at % 7, "--row": Math.floor(at / 7) } as CSSProperties;

  return (
    <div role="grid" aria-label={monthTitle(month)} className="cal-grid" style={place}>
      {/* the heads a person sees stand still above the strip; these are for a screen reader */}
      <div role="row" className="sr-only">
        {HEADS.map((d) => (
          <span key={d.long} role="columnheader">
            {d.long}
          </span>
        ))}
      </div>
      {/* made anew when the selection comes to this month from another: it lands in place, then slides from day to day */}
      {at >= 0 && <i className="cal-sel" aria-hidden="true" />}
      {weeks.map((week, i) => (
        <motion.div
          key={week[0]}
          role="row"
          className="cal-week"
          initial={arrive ? { opacity: 0, y: 18 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...spring.pop, delay: DEAL_AFTER + i * stagger.deal }}
        >
          {week.map((day) => (
            <DayCell
              key={day}
              day={day}
              outside={monthOf(day) !== month}
              today={day === today}
              selected={day === selected}
              stop={day === stop}
              holds={days.get(day)}
              label={dayLabel(day, days.get(day), today, now)}
              now={now}
              onSelect={onSelect}
              onOpen={onOpen}
            />
          ))}
        </motion.div>
      ))}
    </div>
  );
});
