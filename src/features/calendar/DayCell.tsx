import { memo, useMemo } from "react";
import { parsed } from "../../core/select";
import { openFirst, toneOf, worstTone, type Holds } from "./holds";
import "./calendar.css";

/** How many tasks a cell names before it only counts them. */
const CHIPS = 2;

interface Props {
  day: string;
  /** A day of a neighbouring month. */
  outside: boolean;
  today: boolean;
  selected: boolean;
  /** The grid's one tab stop. */
  stop: boolean;
  holds: Holds | undefined;
  /** Its full date and what it holds, for a screen reader. */
  label: string;
  now: number;
  onSelect(day: string): void;
  onOpen(day: string): void;
}

/** One day of the month: its number, a mark in the hue of its daily note with the note's first
 *  words, and the tasks due. A day that holds nothing is only its number. */
export const DayCell = memo(function DayCell({ day, outside, today, selected, stop, holds, label, now, onSelect, onOpen }: Props) {
  const tasks = holds?.tasks;
  const chips = useMemo(() => (tasks ? openFirst(tasks).slice(0, CHIPS) : []), [tasks]);
  const open = tasks?.filter((t) => t.task.state !== "done").length ?? 0;
  const words = holds?.daily ? parsed(holds.daily).excerpt : "";
  return (
    <div role="gridcell" aria-selected={selected} className="cal-cell">
      <button
        type="button"
        className="cal-day"
        data-day={day}
        data-outside={outside || undefined}
        data-today={today || undefined}
        data-tasks={chips.length || undefined}
        tabIndex={stop ? 0 : -1}
        aria-label={label}
        aria-current={today ? "date" : undefined}
        onClick={() => onSelect(day)}
        // the selection follows the focus, so the arrows always start from the day that shows it
        onFocus={() => onSelect(day)}
        onDoubleClick={() => onOpen(day)}
      >
        <span className="cal-top">
          <span className="cal-num">{Number(day.slice(8))}</span>
          {holds?.daily && <i className="cal-mark" data-hue={holds.hue ?? "none"} />}
          {tasks && tasks.length > 0 && (
            <span className="cal-count" data-tone={worstTone(tasks, now)} data-over={tasks.length > chips.length || undefined}>
              {open || tasks.length}
            </span>
          )}
        </span>
        {words && <span className="cal-words">{words}</span>}
        {chips.length > 0 && (
          <span className="cal-chips">
            {chips.map(({ note, task, hue }) => (
              <span key={`${note.id}/${task.line}`} className="cal-chip" data-tone={toneOf(task, now)} data-hue={hue ?? "none"}>
                <i className="dot" />
                <span className="clip">{task.text}</span>
              </span>
            ))}
          </span>
        )}
      </button>
    </div>
  );
});
