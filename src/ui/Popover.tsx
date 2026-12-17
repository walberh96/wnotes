import { AnimatePresence, motion, useIsPresent } from "motion/react";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { spring } from "./motion";
import type { Box, Side } from "./place";
import { useFocusBack } from "./useFocusBack";
import { usePlaced } from "./usePlaced";
import "./overlays.css";

interface Props {
  /** Where it opens from; `null` closes it. */
  anchor: Box | null;
  side?: Side;
  onClose(): void;
  children: ReactNode;
  className?: string;
  role?: string;
  label?: string;
  /** The control the focus returns to when it closes; else what had the focus when it opened. */
  opener?: HTMLElement | null;
}

/** A floating panel beside an anchor, kept inside the window. A click outside or Esc closes it. */
export function Popover({ anchor, ...rest }: Props) {
  return createPortal(
    <AnimatePresence>{anchor && <Floating key="popover" anchor={anchor} {...rest} />}</AnimatePresence>,
    document.body,
  );
}

function Floating({ anchor, side = "bottom-start", onClose, children, className = "", role = "dialog", label, opener }: Props & { anchor: Box }) {
  const ref = useRef<HTMLDivElement>(null);
  const at = usePlaced(ref, anchor, side);
  const present = useIsPresent();
  useFocusBack(ref, present, opener);

  useEffect(() => {
    if (!present) return;
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      onClose();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [present, onClose]);

  return (
    <motion.div
      ref={ref}
      role={role}
      aria-label={label}
      className={`popover ${className}`}
      // until it is measured it waits off the window, not hidden: what is inside can take the focus
      style={{ left: at?.x ?? -9999, top: at?.y ?? -9999 }}
      initial={{ opacity: 0, scale: 0.94, y: -6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97, transition: spring.fade }}
      transition={spring.pop}
    >
      {children}
    </motion.div>
  );
}
