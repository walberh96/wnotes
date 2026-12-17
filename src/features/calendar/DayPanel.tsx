import { motion } from "motion/react";
import { useMemo } from "react";
import { useFolders, useNotes } from "../../core/hooks";
import { spring } from "../../ui/motion";
import { DailyCard } from "./DailyCard";
import { notesOn, type Holds } from "./holds";
import { away, fullDate, monthDay, weekdayName } from "./month";
import { NoteLine } from "./NoteLine";
import { TaskLine } from "./TaskLine";
import "./panel.css";

interface Props {
  day: string;
  today: string;
  now: number;
  holds: Holds | undefined;
}

/** Beside the grid, the selected day: its date written out, its note, the tasks due on it and
 *  the notes written on it. */
export function DayPanel({ day, today, now, holds }: Props) {
  const notes = useNotes();
  const folders = useFolders();
  const written = useMemo(() => notesOn(notes, day), [notes, day]);
  const tasks = holds?.tasks ?? [];
  const open = tasks.filter((t) => t.task.state !== "done").length;

  return (
    <aside className="cal-panel" aria-label={fullDate(day)}>
      {/* a new day arrives; the one before simply goes, so two days are never on screen */}
      <motion.div key={day} className="cal-panel-in" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={spring.snap}>
        <header className="cal-date">
          <p className="eyebrow">
            <span>{weekdayName(day)}</span>
            <span data-today={day === today || undefined}>{away(day, today)}</span>
          </p>
          <h2>
            {monthDay(day)} <span>{day.slice(0, 4)}</span>
          </h2>
        </header>

        <DailyCard day={day} note={holds?.daily ?? null} hue={holds?.hue ?? null} />

        {tasks.length > 0 && (
          <section className="cal-part" aria-label="Tasks due this day">
            <h3 className="eyebrow">
              <span>Due this day</span>
              <span>{open ? `${open} open` : "all done"}</span>
            </h3>
            <ul className="cal-tasks">
              {tasks.map((item) => (
                <TaskLine key={`${item.note.id}/${item.task.line}`} item={item} now={now} />
              ))}
            </ul>
          </section>
        )}

        {written.length > 0 && (
          <section className="cal-part" aria-label="Notes written this day">
            <h3 className="eyebrow">
              <span>Written this day</span>
              <span>{written.length}</span>
            </h3>
            <ul className="cal-notes">
              {written.map((item) => (
                <NoteLine key={item.note.id} item={item} folders={folders} />
              ))}
            </ul>
          </section>
        )}
      </motion.div>
    </aside>
  );
}
