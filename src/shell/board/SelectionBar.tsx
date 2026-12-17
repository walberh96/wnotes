import { Archive, ArchiveRestore, FolderInput, Pin, Trash2, Undo2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useStore } from "../../core/store";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { spring } from "../../ui/motion";
import { archive, togglePin, trash } from "../actions";
import { moveMenu } from "./noteMenu";
import "./board.css";

/** With several notes selected: what can be done with all of them at once. */
export function SelectionBar() {
  const selected = useStore((s) => s.selected);
  const kind = useStore((s) => s.scope.kind);
  const s = useStore.getState;
  return (
    <AnimatePresence>
      {selected.length > 0 && (
        <motion.div
          className="selbar"
          role="toolbar"
          aria-label="Selected notes"
          initial={{ y: 70, opacity: 0, scale: 0.94 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 70, opacity: 0, transition: spring.fade }}
          transition={spring.pop}
        >
          <b>{selected.length} selected</b>
          {kind === "trash" ? (
            <>
              <Button size="sm" variant="quiet" icon={Undo2} onClick={() => s().restoreNotes(selected)}>
                Restore
              </Button>
              <Button size="sm" variant="danger" icon={Trash2} onClick={() => s().purgeNotes(selected)}>
                Delete forever
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="quiet" icon={FolderInput} onClick={(e) => moveMenu(e.currentTarget, selected)}>
                Move to…
              </Button>
              <Button size="sm" variant="quiet" icon={Pin} onClick={() => togglePin(selected)}>
                Pin
              </Button>
              {kind === "archive" ? (
                <Button size="sm" variant="quiet" icon={ArchiveRestore} onClick={() => archive(selected, false)}>
                  Unarchive
                </Button>
              ) : (
                <Button size="sm" variant="quiet" icon={Archive} onClick={() => archive(selected)}>
                  Archive
                </Button>
              )}
              <Button size="sm" variant="quiet" icon={Trash2} onClick={() => trash(selected)}>
                Move to trash
              </Button>
            </>
          )}
          <IconButton icon={X} label="Clear the selection" keys="Escape" size="sm" onClick={() => s().select([])} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
