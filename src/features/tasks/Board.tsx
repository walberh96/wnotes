import { defaultDropAnimationSideEffects, DndContext, DragOverlay, pointerWithin, PointerSensor, useSensor, useSensors, type DropAnimation } from "@dnd-kit/core";
import { LayoutGroup } from "motion/react";
import { memo, useId, useLayoutEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import type { TaskState } from "../../core/markdown";
import { useStore } from "../../core/store";
import { announcements } from "./announce";
import { CardFace } from "./Card";
import { Column } from "./Column";
import { columns, dropState, STATE_LABEL, STATES, stepState, type Entry, type Place } from "./model";
import { curve, ms } from "./token";
import "./board.css";

interface Props {
  entries: Entry[];
  now: number;
  place: Place;
  /** Off on one note's own board. */
  noteLinks?: boolean;
  onState(entry: Entry, state: TaskState): void;
}

/** The overlay glides onto the card's new place with the window's spring, and sets down as it goes. */
const landing = (): DropAnimation => ({
  duration: ms("--t-snap"),
  easing: curve("--spring-snap"),
  sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: "0" } }, className: { dragOverlay: "tk-landing" } }),
});

/** The kanban board: To do, Doing, Done. A card dragged to another column changes its task's state. */
export const Board = memo(function Board({ entries, now, place, noteLinks = true, onState }: Props) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  // the card in the air, and the column it is over: the others make room there before it is dropped
  const [drag, setDrag] = useState<{ entry: Entry; over: TaskState | null } | null>(null);
  const [said, setSaid] = useState("");
  const refocus = useRef<string | null>(null);
  // the card last touched is the one about to change column: it is drawn over the others on its way
  const lead = useRef<string | undefined>(undefined);
  const touch = (e: SyntheticEvent) => {
    const card = (e.target as Element).closest?.<HTMLElement>(".tk-card[data-key]");
    if (card) lead.current = card.dataset.key;
  };
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const placed = useMemo(() => columns(entries, place), [entries, place]);
  const shown = useMemo(
    () => (drag?.over ? columns(entries, (e) => (e.key === drag.entry.key ? drag.over! : place(e))) : placed),
    [entries, place, placed, drag],
  );

  const set = (entry: Entry, state: TaskState | null) => {
    if (state) useStore.getState().setTask(entry.note.id, entry.task.line, state);
  };
  const step = (entry: Entry, dir: -1 | 1) => {
    const to = stepState(entry.task.state, dir);
    if (!to) return;
    refocus.current = entry.key;
    set(entry, to);
    // a drag is announced by the drag itself; a move with the keys is said here
    setSaid(`${entry.task.text}: moved to ${STATE_LABEL[to]}`);
  };
  // a card moved with the keys is drawn again in its new column: the focus goes with it
  useLayoutEffect(() => {
    if (!refocus.current) return;
    const card = [...(root.current?.querySelectorAll<HTMLElement>(".tk-card[data-key]") ?? [])].find((el) => el.dataset.key === refocus.current);
    card?.focus({ preventScroll: true });
    refocus.current = null;
  }, [entries]);

  const face = { now, noteLink: noteLinks, onState };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      accessibility={{ announcements }}
      onDragStart={({ active }) => setDrag({ entry: active.data.current!.entry as Entry, over: null })}
      onDragOver={({ over }) => setDrag((d) => d && { ...d, over: (over?.id as TaskState | undefined) ?? null })}
      onDragEnd={({ active, over }) => {
        set(active.data.current!.entry as Entry, dropState(active.data.current!.entry as Entry, (over?.id as TaskState | undefined) ?? null));
        setDrag(null);
      }}
      onDragCancel={() => setDrag(null)}
    >
      <LayoutGroup id={id}>
        <div ref={root} className={`tk-board ${drag ? "dragging" : ""}`} onPointerDownCapture={touch} onKeyDownCapture={touch}>
          {STATES.map((state) => (
            <Column key={state} state={state} count={placed[state].length} entries={shown[state]} dragging={drag !== null} lead={lead.current} onStep={step} {...face} />
          ))}
        </div>
      </LayoutGroup>
      {createPortal(
        <DragOverlay dropAnimation={landing()}>
          {drag && (
            <div className="tk-card tk-lifted" data-hue={drag.entry.note.hue ?? "none"} data-state={drag.entry.task.state}>
              <CardFace entry={drag.entry} {...face} />
            </div>
          )}
        </DragOverlay>,
        document.body,
      )}
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </DndContext>
  );
});
