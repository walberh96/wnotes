import { X } from "lucide-react";
import { AnimatePresence, motion, useIsPresent } from "motion/react";
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./IconButton";
import { spring } from "./motion";
import { useFocusBack } from "./useFocusBack";
import "./overlays.css";

interface Props {
  open: boolean;
  onClose(): void;
  title: string;
  children: ReactNode;
  /** The buttons, at the end. */
  footer?: ReactNode;
  /** Neither Esc nor a click outside closes it: it must be answered. */
  persistent?: boolean;
  size?: "sm" | "md";
}

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** A modal over the window: focus stays inside it and returns where it was when it closes. */
export function Dialog({ open, ...rest }: Props) {
  return createPortal(<AnimatePresence>{open && <Panel key="dialog" {...rest} />}</AnimatePresence>, document.body);
}

function Panel({ onClose, title, children, footer, persistent, size = "sm" }: Omit<Props, "open">) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const present = useIsPresent();

  useFocusBack(ref, present);

  useEffect(() => {
    if (!present) return;
    const panel = ref.current!;
    (panel.querySelector<HTMLElement>("[data-autofocus]") ?? panel.querySelector<HTMLElement>(`.dialog-body :is(${FOCUSABLE})`) ?? panel).focus();
  }, [present]);

  // Esc and Tab are the dialog's wherever the focus is: WebKit does not put the focus on a
  // button that is clicked, so the focus may be on nothing at all while the dialog is open
  useEffect(() => {
    if (!present) return;
    const key = (e: globalThis.KeyboardEvent) => {
      const panel = ref.current;
      const all = document.querySelectorAll(".dialog-scrim:not([data-leaving]) .dialog");
      // only the dialog on top answers
      if (!panel || all[all.length - 1] !== panel) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        if (!persistent) onClose();
        return;
      }
      if (e.key !== "Tab") return;
      // Tab is walked by hand, around the ends: the same in every engine (WebKit's own Tab
      // skips buttons unless the system is told otherwise)
      e.preventDefault();
      const list = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!list.length) return;
      const at = list.indexOf(document.activeElement as HTMLElement);
      const next = at < 0 ? (e.shiftKey ? list.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + list.length) % list.length;
      list[next].focus();
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [present, persistent, onClose]);

  // a key pressed in the dialog is the dialog's: the window's shortcuts stay out
  const onKeyDown = (e: KeyboardEvent) => e.stopPropagation();

  return (
    <motion.div
      className="dialog-scrim"
      // while it leaves it is no longer in the way of a click or a shortcut
      data-leaving={present ? undefined : ""}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={spring.fade}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !persistent) onClose();
      }}
    >
      <motion.div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        className={`dialog dialog-${size}`}
        initial={{ scale: 0.94, y: 14 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.97, y: 6, transition: spring.fade }}
        transition={spring.pop}
        onKeyDown={onKeyDown}
      >
        <header className="dialog-head">
          <h2 id={id}>{title}</h2>
          {!persistent && <IconButton icon={X} label="Close" size="sm" onClick={onClose} />}
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-foot">{footer}</footer>}
      </motion.div>
    </motion.div>
  );
}
