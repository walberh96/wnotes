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

  const onKeyDown = (e: KeyboardEvent) => {
    // a key pressed in the dialog is the dialog's: the window's shortcuts stay out
    e.stopPropagation();
    if (e.key === "Escape" && !persistent) {
      e.preventDefault();
      onClose();
    }
    if (e.key !== "Tab") return;
    const list = [...ref.current!.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!list.length) return e.preventDefault();
    const first = list[0];
    const last = list[list.length - 1];
    const now = document.activeElement;
    if (e.shiftKey && (now === first || now === ref.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && now === last) {
      e.preventDefault();
      first.focus();
    }
  };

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
