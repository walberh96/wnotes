import { NotebookPen } from "lucide-react";
import { motion } from "motion/react";
import { useStore } from "../../core/store";
import { Button } from "../../ui/Button";
import { spring } from "../../ui/motion";
import "./calendar.css";

/** A vault with no daily note yet: one line says what one is, and offers today's. */
export function Empty() {
  return (
    <motion.div className="cal-empty" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={spring.pop}>
      <span className="cal-empty-icon">
        <NotebookPen />
      </span>
      <p>A daily note is one note per day: a place for what happened, and for what comes next.</p>
      <Button variant="primary" onClick={() => useStore.getState().openDaily()}>
        Start today's note
      </Button>
    </motion.div>
  );
}
