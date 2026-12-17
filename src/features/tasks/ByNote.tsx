import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useDndContext, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type Modifier } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, ListEnd } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, useMemo, type Ref } from "react";
import type { TaskState } from "../../core/markdown";
import { useStore } from "../../core/store";
import { Button } from "../../ui/Button";
import { spring } from "../../ui/motion";
import { ProgressRing } from "../../ui/ProgressRing";
import { announcements } from "./announce";
import { dropMove, groups, type Entry, type Group, type Node, type Place } from "./model";
import { TaskRow } from "./TaskRow";
import { curve, ms } from "./token";
import "./list.css";

interface Props {
  entries: Entry[];
  now: number;
  place: Place;
  showDone: boolean;
  onState(entry: Entry, state: TaskState): void;
}

/** The list by note: each note with its tasks in the note's own order, where a task can be
 *  dragged to another place among its siblings. */
export const ByNote = memo(function ByNote({ entries, now, place, showDone, onState }: Props) {
  const list = useMemo(() => groups(entries, showDone, place), [entries, showDone, place]);
  return (
    <div className="tk-groups">
      <AnimatePresence mode="popLayout" initial={false}>
        {list.map((group) => (
          <NoteGroup key={group.note.id} group={group} now={now} onState={onState} />
        ))}
      </AnimatePresence>
    </div>
  );
});

/** A task trades places only with its siblings: the ones in its own list. */
const siblings: CollisionDetection = (args) => {
  const list = args.active.data.current?.sortable?.containerId;
  return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => c.data.current?.sortable?.containerId === list) });
};
const upAndDown: Modifier = ({ transform }) => ({ ...transform, x: 0 });

function drop({ active, over }: DragEndEvent) {
  const from = active.data.current?.entry as Entry | undefined;
  const to = over?.data.current?.entry as Entry | undefined;
  const move = from && to ? dropMove(from, to) : null;
  if (move) useStore.getState().moveTask(move.note, move.from, move.to);
}

interface GroupProps extends Pick<Props, "now" | "onState"> {
  group: Group;
  ref?: Ref<HTMLElement>;
}

function NoteGroup({ group, now, onState, ref }: GroupProps) {
  const { note, nodes, done, total } = group;
  const title = note.title.trim() || "Untitled";
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  return (
    <motion.section
      ref={ref}
      layout="position"
      className="tk-group"
      data-hue={note.hue ?? "none"}
      aria-label={title}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: spring.fade }}
      transition={spring.snap}
    >
      <header className="tk-group-head">
        <button type="button" className="tk-group-title" aria-label={`Open the note ${title}`} onClick={() => useStore.getState().openNote(note.id)}>
          <span className="dot" />
          <span className="clip" title={title}>
            {title}
          </span>
        </button>
        <ProgressRing done={done} total={total} />
        <Button
          size="sm"
          variant="quiet"
          icon={ListEnd}
          disabled={!note.sinks}
          data-tip={note.sinks ? "In the note itself, done tasks go below the open ones" : "Done tasks are already last"}
          onClick={() => useStore.getState().sinkDone(note.id)}
        >
          Move done to the end
        </Button>
      </header>
      <DndContext sensors={sensors} collisionDetection={siblings} modifiers={[upAndDown]} accessibility={{ announcements }} onDragEnd={drop}>
        <Branch nodes={nodes} now={now} onState={onState} />
      </DndContext>
    </motion.section>
  );
}

interface BranchProps extends Pick<Props, "now" | "onState"> {
  nodes: Node[];
}

/** A task's subtasks, or a note's tasks: one list to reorder within. */
function Branch({ nodes, ...rest }: BranchProps) {
  return (
    <SortableContext items={nodes.map((n) => n.entry.key)} strategy={verticalListSortingStrategy}>
      <ul className="tk-branch">
        <AnimatePresence mode="popLayout" initial={false}>
          {nodes.map((node) => (
            <Item key={node.entry.key} node={node} lone={nodes.length < 2} {...rest} />
          ))}
        </AnimatePresence>
      </ul>
    </SortableContext>
  );
}

interface ItemProps extends Pick<Props, "now" | "onState"> {
  node: Node;
  /** With no sibling there is nowhere to move it. */
  lone: boolean;
  ref?: Ref<HTMLLIElement>;
}

function Item({ node, lone, now, onState, ref }: ItemProps) {
  const { entry, children } = node;
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: entry.key,
    data: { entry },
    disabled: lone,
    // the rows slide to their new places themselves (their layout animation): not twice
    animateLayoutChanges: () => false,
    transition: { duration: ms("--t-snap"), easing: curve("--spring-snap") },
  });
  // any drag in this note moves rows by their containers: theirs, or a parent's
  const carried = useDndContext().active !== null;
  const grip = (
    <button
      ref={setActivatorNodeRef}
      type="button"
      className="tk-grip"
      {...attributes}
      aria-label={`Reorder ${entry.task.text}`}
      data-tip={lone ? undefined : "Drag to reorder"}
    >
      <GripVertical />
    </button>
  );
  return (
    <motion.li ref={ref} className="tk-item" exit={{ opacity: 0, transition: spring.fade }}>
      <div
        ref={setNodeRef}
        className={`tk-drag ${isDragging ? "lifted" : ""}`}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        {...listeners}
      >
        <TaskRow entry={entry} now={now} grip={grip} carried={carried} onState={onState} />
        {children.length > 0 && <Branch nodes={children} now={now} onState={onState} />}
      </div>
    </motion.li>
  );
}
