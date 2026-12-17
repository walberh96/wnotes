import { ChevronRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, useEffect, useMemo, useRef, type Ref, type SyntheticEvent } from "react";
import type { TaskState } from "../../core/markdown";
import { reduced, spring } from "../../ui/motion";
import { Count } from "./Count";
import { SECTIONS, sections, type Entry, type Place, type SectionId } from "./model";
import { setPrefs } from "./prefs";
import { TaskRow } from "./TaskRow";
import "./list.css";

interface Props {
  entries: Entry[];
  now: number;
  place: Place;
  showDone: boolean;
  doneOpen: boolean;
  onState(entry: Entry, state: TaskState): void;
}

/** The list by due date: Overdue, Today, Upcoming, No date and, when asked for, Done. Headings and
 *  rows are one flat run, so that a task that changes section slides there. */
// shortcut: every row is drawn (as every card on the board is), fine for hundreds of tasks; window the list when a vault has thousands
export const ByDue = memo(function ByDue({ entries, now, place, showDone, doneOpen, onState }: Props) {
  const by = useMemo(() => sections(entries, now, place), [entries, now, place]);
  // the row last touched is the one about to change place: it is drawn over the others on its way
  const lead = useRef<string | undefined>(undefined);
  const touch = (e: SyntheticEvent) => {
    const row = (e.target as Element).closest?.<HTMLElement>(".tk-row");
    if (row) lead.current = row.dataset.key;
  };
  // Done arrives folded at the end of a long list: asking for it brings its heading into sight
  const list = useRef<HTMLDivElement>(null);
  const asked = useRef(showDone);
  useEffect(() => {
    if (showDone && !asked.current) list.current?.querySelector('[data-section="done"]')?.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    asked.current = showDone;
  }, [showDone]);
  return (
    <div ref={list} className="tk-list" onPointerDownCapture={touch} onKeyDownCapture={touch}>
      <AnimatePresence mode="popLayout" initial={false}>
        {SECTIONS.flatMap(({ id, label }) => {
          const rows = by[id];
          if (!rows.length || (id === "done" && !showDone)) return [];
          const open = id !== "done" || doneOpen;
          return [
            <Heading key={`heading/${id}`} id={id} label={label} count={rows.length} open={id === "done" ? doneOpen : undefined} />,
            ...(open ? rows.map(({ entry, depth }) => <TaskRow key={entry.key} entry={entry} depth={depth} now={now} noteLink lead={entry.key === lead.current} onState={onState} />) : []),
          ];
        })}
      </AnimatePresence>
    </div>
  );
});

interface HeadingProps {
  id: SectionId;
  label: string;
  count: number;
  /** Set for a section that folds: Done. */
  open?: boolean;
  ref?: Ref<HTMLHeadingElement>;
}

function Heading({ id, label, count, open, ref }: HeadingProps) {
  const words = (
    <>
      <span>{label}</span>
      <Count n={count} />
    </>
  );
  return (
    <motion.h2
      ref={ref}
      layout="position"
      className="tk-heading eyebrow"
      data-section={id}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: spring.fade }}
      transition={spring.snap}
    >
      {open === undefined ? (
        words
      ) : (
        <button type="button" className="tk-fold" aria-expanded={open} onClick={() => setPrefs({ doneOpen: !open })}>
          <ChevronRight />
          {words}
        </button>
      )}
    </motion.h2>
  );
}
