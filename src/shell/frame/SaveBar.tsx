import { TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useStore } from "../../core/store";
import { Button } from "../../ui/Button";
import { spring } from "../../ui/motion";
import { closeWithoutSaving } from "../actions";
import { useUi } from "../ui";
import "./frame.css";

/** A save that failed stays on screen until it is resolved: nothing hides this bar, and
 *  nothing dismisses it but a save that works. */
export function SaveBar() {
  const failed = useStore((s) => s.save === "error");
  const message = useStore((s) => s.saveError);
  const blocked = useUi((s) => s.closeBlocked);
  const [busy, setBusy] = useState(false);

  const retry = async () => {
    setBusy(true);
    await useStore.getState().retrySave();
    setBusy(false);
  };

  return (
    <AnimatePresence>
      {failed && (
        <motion.div
          className="savebar"
          role="alert"
          initial={{ y: 60, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 60, opacity: 0 }}
          transition={spring.pop}
        >
          <TriangleAlert />
          <p>
            <b>Your latest changes are not saved yet.</b>{" "}
            <span className="selectable">{message}</span>
            {blocked && " The vault stays open so nothing is lost."}
          </p>
          {blocked && (
            <Button size="sm" variant="danger" onClick={() => void closeWithoutSaving()}>
              Close without saving
            </Button>
          )}
          <Button size="sm" variant="primary" loading={busy} onClick={() => void retry()}>
            Try again
          </Button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
