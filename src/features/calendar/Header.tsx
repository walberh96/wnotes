import { ChevronDown, ChevronLeft, ChevronRight, Settings2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Button } from "../../ui/Button";
import { Enter } from "../../ui/Enter";
import { IconButton } from "../../ui/IconButton";
import { spring } from "../../ui/motion";
import type { Streak } from "./holds";
import { monthName, monthTitle, yearOf } from "./month";
import { MonthPicker } from "./MonthPicker";
import { Setup } from "./Setup";
import { StreakMark } from "./StreakMark";
import { useAnchor } from "./useAnchor";
import "./calendar.css";

interface Props {
  /** The month on screen. */
  month: number;
  /** Today's month. */
  thisMonth: number;
  streak: Streak;
  onStep(dir: -1 | 1): void;
  onMonth(month: number): void;
  onToday(): void;
}

/** Over the month: its name, which opens the picker of months and years; the streak; the way
 *  to the month before, to today and to the month after; the daily notes' setup. */
export function Header({ month, thisMonth, streak, onStep, onMonth, onToday }: Props) {
  const picker = useAnchor();
  const setup = useAnchor();
  // which way the name comes in from: the way the month went
  const [seen, setSeen] = useState({ month, dir: 0 });
  if (seen.month !== month) setSeen({ month, dir: month > seen.month ? 1 : -1 });
  const year = yearOf(month);

  return (
    <header className="cal-bar">
      <Enter y={-10} order={0} className="cal-bar-name">
        <h1>
          <button type="button" className="cal-title" aria-label={`${monthTitle(month)}. Choose a month`} {...picker.button}>
            {/* the new name arrives and the old one simply goes: two names are never on screen */}
            <motion.span key={month} initial={{ opacity: 0, x: seen.dir * 16 }} animate={{ opacity: 1, x: 0 }} transition={spring.snap}>
              {monthName(month)}
            </motion.span>
            <motion.span key={year} className="cal-title-year" initial={{ opacity: 0, x: seen.dir * 16 }} animate={{ opacity: 1, x: 0 }} transition={spring.snap}>
              {year}
            </motion.span>
            <ChevronDown />
          </button>
        </h1>
      </Enter>
      <span className="cal-bar-space" />
      <Enter y={-10} order={3} className="cal-bar-tools">
        <StreakMark streak={streak} />
        <div className="cal-nav" role="group" aria-label="Month">
          <IconButton icon={ChevronLeft} label="Previous month" keys="Mod+ArrowLeft" onClick={() => onStep(-1)} />
          <Button variant="quiet" size="sm" onClick={onToday}>
            Today
          </Button>
          <IconButton icon={ChevronRight} label="Next month" keys="Mod+ArrowRight" onClick={() => onStep(1)} />
        </div>
        <IconButton icon={Settings2} label="Daily notes" className={setup.anchor ? "on" : ""} {...setup.button} />
      </Enter>
      <MonthPicker
        anchor={picker.anchor}
        month={month}
        thisMonth={thisMonth}
        onClose={picker.close}
        onPick={(m) => {
          picker.close();
          onMonth(m);
        }}
      />
      <Setup anchor={setup.anchor} onClose={setup.close} />
    </header>
  );
}
