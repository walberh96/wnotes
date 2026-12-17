import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { spring, wait } from "./motion";
import { dismissToast, useToasts, type ToastItem } from "./toastState";
import "./overlays.css";

/** Where toasts show. Mounted once. */
export function Toasts() {
  const items = useToasts((s) => s.items);
  return createPortal(
    <div className="toasts" role="status" aria-live="polite">
      <AnimatePresence>
        {items.map((item) => (
          <One key={item.id} item={item} />
        ))}
      </AnimatePresence>
    </div>,
    document.body,
  );
}

function One({ item }: { item: ToastItem }) {
  useEffect(() => {
    if (item.sticky) return;
    const timer = setTimeout(() => dismissToast(item.id), wait.toast);
    return () => clearTimeout(timer);
  }, [item]);

  return (
    <motion.div
      layout
      className={`toast toast-${item.tone ?? "info"}`}
      initial={{ opacity: 0, y: 18, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: spring.fade }}
      transition={spring.pop}
    >
      <span className="toast-text">{item.text}</span>
      {[...(item.action ? [item.action] : []), ...(item.actions ?? [])].map((action) => (
        <button
          key={action.label}
          type="button"
          className={`toast-action ${"quiet" in action && action.quiet ? "quiet" : ""}`}
          onClick={() => {
            action.run();
            dismissToast(item.id);
          }}
        >
          {action.label}
        </button>
      ))}
    </motion.div>
  );
}
