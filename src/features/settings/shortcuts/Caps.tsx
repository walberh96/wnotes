import { motion } from "motion/react";
import { useStore } from "../../../core/store";
import { spring, stagger } from "../../../ui/motion";
import { capsOf, heldCaps } from "./record";
import "./shortcuts.css";

interface Props {
  /** A shortcut in the words of `ui/keys`. */
  keys: string;
  /** Only modifiers, held while a shortcut is being recorded. */
  held?: boolean;
  /** The caps pop in one after another: a shortcut that was just recorded. */
  pop?: boolean;
}

/** A shortcut as key caps, one per key, named as the person's keyboard names them. */
export function Caps({ keys, held, pop }: Props) {
  const platform = useStore((s) => s.platform);
  const caps = held ? heldCaps(keys, platform) : capsOf(keys, platform);
  return <CapRow caps={caps} pop={pop} />;
}

/** Caps for what the window's words cannot say: a system-wide shortcut shown as it is written. */
export function CapRow({ caps, pop }: { caps: string[]; pop?: boolean }) {
  return (
    <span className="set-caps">
      {caps.map((cap, i) => (
        <motion.kbd
          key={`${i} ${cap}`}
          // a modifier's glyph (⌘ ⇧ ⌃ ⌥) is drawn larger, in a face that has it
          className={/^[⌃⌥⇧⌘↵⌫↑↓←→]$/u.test(cap) ? "set-cap set-cap-glyph" : "set-cap"}
          initial={pop ? { scale: 0.4, opacity: 0, y: 5 } : false}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          transition={{ ...spring.pop, delay: i * stagger.orb }}
        >
          {cap}
        </motion.kbd>
      ))}
    </span>
  );
}
