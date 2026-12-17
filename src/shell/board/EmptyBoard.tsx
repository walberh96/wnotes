import { Archive, CalendarDays, FilePlus2, Hash, NotebookPen, Pin, Plus, Trash2, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { alive } from "../../core/select";
import { useStore } from "../../core/store";
import { Button } from "../../ui/Button";
import { spring } from "../../ui/motion";
import { newNote } from "../actions";
import { useKeysOf } from "../commands";
import "./board.css";

interface Empty {
  icon: LucideIcon;
  title: string;
  text: string;
  action?: { label: string; run(): void };
}

/** A board with nothing on it says why, and offers the way to put something there. */
export function EmptyBoard() {
  const scope = useStore((s) => s.scope);
  const none = useStore((s) => !Object.values(s.notes).some(alive));
  const keys = useKeysOf("note.new");
  const add = { label: "New note", run: newNote };

  const what: Empty =
    scope.kind === "all" || (none && scope.kind !== "trash" && scope.kind !== "archive" && scope.kind !== "templates")
      ? { icon: NotebookPen, title: "Nothing here yet", text: "This vault is empty. Write the first note: it is encrypted as you type.", action: add }
      : scope.kind === "pinned"
        ? { icon: Pin, title: "No pinned notes", text: "Pin a note from its card or its header and it stays on top of every board." }
        : scope.kind === "folder"
          ? { icon: NotebookPen, title: "This notebook is empty", text: "A new note made here goes into this notebook.", action: add }
          : scope.kind === "tag"
            ? { icon: Hash, title: `No notes tagged #${scope.tag}`, text: "Write the tag anywhere in a note and it shows here.", action: add }
            : scope.kind === "daily"
              ? { icon: CalendarDays, title: "No daily notes yet", text: "One note per day, made the first time you ask for it.", action: { label: "Today's note", run: () => void useStore.getState().openDaily() } }
              : scope.kind === "templates"
                ? { icon: FilePlus2, title: "No templates yet", text: "A template is a note to make other notes from. Save one from a note's menu, or start one here.", action: { label: "New template", run: newNote } }
                : scope.kind === "archive"
                  ? { icon: Archive, title: "Nothing archived", text: "Archived notes leave the boards and stay here, searchable." }
                  : { icon: Trash2, title: "The trash is empty", text: "Notes moved to the trash wait here for 30 days." };

  const Icon = what.icon;
  return (
    <motion.div className="empty" initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={spring.pop}>
      <span className="empty-icon">
        <Icon />
      </span>
      <h2>{what.title}</h2>
      <p>{what.text}</p>
      {what.action && (
        <Button variant="primary" icon={Plus} onClick={what.action.run} keys={what.action === add ? keys : undefined}>
          {what.action.label}
        </Button>
      )}
    </motion.div>
  );
}
