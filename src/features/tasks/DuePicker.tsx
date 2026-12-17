import { ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { dayOf } from "../../core/select";
import type { Hue } from "../../core/types";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { IconButton } from "../../ui/IconButton";
import { Kbd } from "../../ui/Kbd";
import { spring } from "../../ui/motion";
import type { Box } from "../../ui/place";
import { Popover } from "../../ui/Popover";
import { TextField } from "../../ui/TextField";
import { joinDue, monthGrid, parseTime, quickDays, shiftDay, shiftMonth, splitDue } from "./due";
import "./due.css";

interface Props {
  /** Where it opens from; `null` closes it. */
  anchor: Box | null;
  due: string | null;
  hue: Hue | null;
  /** `null` clears the date. */
  onPick(due: string | null): void;
  onClose(): void;
}

/** A small calendar with a time: a day sets the date at once, the time is typed. */
export function DuePicker({ anchor, onClose, ...rest }: Props) {
  return (
    <Popover anchor={anchor} side="bottom-end" onClose={onClose} className="tk-picker" label="Due date">
      <Calendar onClose={onClose} {...rest} />
    </Popover>
  );
}

const noon = (day: string) => new Date(`${day}T12:00:00`);
const MONTH = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });
const WEEKDAY = new Intl.DateTimeFormat("en", { weekday: "short" });
const FULL = new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** The weekday a week starts on where the person lives (0 Sunday); Sunday where the engine does not say. */
function firstDay(): number {
  const locale = new Intl.Locale(navigator.language) as Intl.Locale & { weekInfo?: { firstDay: number }; getWeekInfo?(): { firstDay: number } };
  return (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 0;
}

function Calendar({ due, hue, onPick, onClose }: Omit<Props, "anchor">) {
  const today = dayOf(Date.now());
  const { day, time } = splitDue(due);
  // the day the arrow keys stand on: the one Tab reaches
  const [at, setAt] = useState(day ?? today);
  const [month, setMonth] = useState(at.slice(0, 7));
  const [dir, setDir] = useState(0);
  const [text, setText] = useState(time);
  const [error, setError] = useState<string | null>(null);
  const days = useRef<HTMLDivElement>(null);
  const weeks = monthGrid(month, firstDay() % 7);
  const reach = weeks.flat().includes(at) ? at : `${month}-01`;

  const focusDay = () => days.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  // opened: the keyboard starts on the day, a tick later so that the popover first notes what
  // to give the focus back to; then it follows the arrow keys across months
  useEffect(() => {
    const timer = setTimeout(focusDay);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (days.current?.contains(document.activeElement)) focusDay();
  }, [at]);

  const show = (next: string) => {
    setDir(next < month ? -1 : 1);
    setMonth(next);
  };
  /** The typed time when it reads as one, else the time the task already has. */
  const typed = () => parseTime(text) ?? time;
  const pick = (d: string, close = false) => {
    setAt(d);
    onPick(joinDue(d, typed()));
    if (close) onClose();
  };
  const finish = () => {
    const t = parseTime(text);
    if (t === null) return setError("Try 9:30 or 2pm");
    if (t !== time && (day || t)) onPick(joinDue(day ?? today, t));
    onClose();
  };
  const onKeys = (e: KeyboardEvent) => {
    const step = STEP[e.key];
    if (!step) return;
    e.preventDefault();
    const next = shiftDay(reach, step);
    setAt(next);
    if (next.slice(0, 7) !== month) show(next.slice(0, 7));
  };

  return (
    <div className="tk-cal" data-hue={hue ?? "none"}>
      <div className="tk-cal-quick">
        {quickDays(today).map((q) => (
          <Chip key={q.label} on={q.day === day} onClick={() => pick(q.day, true)}>
            {q.label}
          </Chip>
        ))}
      </div>
      <div className="tk-cal-head">
        <span className="tk-cal-month" aria-live="polite">
          {MONTH.format(noon(`${month}-01`))}
        </span>
        <IconButton size="sm" icon={ChevronLeft} label="Previous month" onClick={() => show(shiftMonth(month, -1))} />
        <IconButton size="sm" icon={ChevronRight} label="Next month" onClick={() => show(shiftMonth(month, 1))} />
      </div>
      <div className="tk-cal-week" aria-hidden="true">
        {weeks[0].map((d) => (
          <span key={d}>{WEEKDAY.format(noon(d)).slice(0, 2)}</span>
        ))}
      </div>
      <motion.div
        key={month}
        ref={days}
        className="tk-cal-days"
        role="group"
        aria-label={MONTH.format(noon(`${month}-01`))}
        initial={dir ? { opacity: 0, x: dir * 14 } : false}
        animate={{ opacity: 1, x: 0 }}
        transition={spring.snap}
        onKeyDown={onKeys}
      >
        {weeks.flat().map((d) => (
          <button
            key={d}
            type="button"
            className={`tk-day ${d.slice(0, 7) === month ? "" : "out"} ${d === today ? "today" : ""}`}
            tabIndex={d === reach ? 0 : -1}
            aria-pressed={d === day}
            aria-current={d === today ? "date" : undefined}
            aria-label={FULL.format(noon(d))}
            onClick={() => pick(d)}
          >
            {Number(d.slice(8))}
          </button>
        ))}
      </motion.div>
      <TextField
        className="tk-cal-time"
        icon={Clock}
        aria-label="Time"
        placeholder="Add a time"
        value={text}
        error={error}
        right={<Kbd keys="Enter" />}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          finish();
        }}
      />
      <div className="tk-cal-foot">
        <Button
          size="sm"
          variant="quiet"
          icon={X}
          disabled={!due}
          onClick={() => {
            onPick(null);
            onClose();
          }}
        >
          Clear
        </Button>
        <Button size="sm" onClick={finish}>
          Done
        </Button>
      </div>
    </div>
  );
}
