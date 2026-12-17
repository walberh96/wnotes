import { Search, X } from "lucide-react";
import { AnimatePresence, motion, MotionConfig, useIsPresent } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../../../core/store";
import { IconButton } from "../../../ui/IconButton";
import { formatKeys } from "../../../ui/keys";
import { motionConfig, spring } from "../../../ui/motion";
import { useFocusBack } from "../../../ui/useFocusBack";
import "../../../ui/overlays.css";
import { useModalKeys } from "../parts/useModalKeys";
import { CAPTURE, CAPTURE_TITLE, grouped, shown, stored } from "./bindings";
import { CapRow, Caps } from "./Caps";
import "./shortcuts.css";

interface Props {
  open: boolean;
  onClose(): void;
}

interface Line {
  id: string;
  title: string;
  /** In the words of `ui/keys`; `null` when it has none or those words cannot say it. */
  keys: string | null;
  /** As it is stored, for the one those words cannot say. */
  raw: string | null;
}

/** Every shortcut on one calm sheet, in columns. Typing filters it. */
export function ShortcutSheet({ open, onClose }: Props) {
  return createPortal(
    <MotionConfig {...motionConfig}>
      <AnimatePresence>{open && <Sheet key="shortcuts" onClose={onClose} />}</AnimatePresence>
    </MotionConfig>,
    document.body,
  );
}

function Sheet({ onClose }: { onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const present = useIsPresent();
  const platform = useStore((s) => s.platform);
  const keymap = useStore((s) => s.app.keymap);
  const captureShortcut = useStore((s) => s.app.captureShortcut);
  const [query, setQuery] = useState("");

  useFocusBack(ref, present);
  useEffect(() => {
    if (present) field.current?.focus();
  }, [present]);
  const onKeyDown = useModalKeys(ref, onClose, present);

  const groups = useMemo(() => {
    const app = { keymap, captureShortcut };
    const line = (id: string, title: string): Line => {
      const raw = stored(id, app);
      return { id, title, raw, keys: shown(id, raw) };
    };
    const all = [
      ...grouped().map((g) => ({ title: g.title, lines: g.commands.map((c) => line(c.id, c.title)) })),
      { title: "From any app", lines: [line(CAPTURE, CAPTURE_TITLE)] },
    ];
    // a line is found by what it does, or by its keys as they are shown
    const wanted = query.trim().toLowerCase();
    const has = (l: Line) =>
      !wanted || l.title.toLowerCase().includes(wanted) || (l.keys !== null && formatKeys(l.keys, platform).toLowerCase().includes(wanted));
    return all.map((g) => ({ ...g, lines: g.lines.filter(has) })).filter((g) => g.lines.length);
  }, [keymap, captureShortcut, query, platform]);

  return (
    <motion.div
      className="dialog-scrim ks-scrim"
      data-leaving={present ? undefined : ""}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={spring.fade}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        tabIndex={-1}
        className="ks-sheet"
        initial={{ scale: 0.97, y: 10 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.98, transition: spring.fade }}
        transition={spring.soft}
        onKeyDown={onKeyDown}
      >
        <header className="ks-head">
          <h2>Keyboard shortcuts</h2>
          <label className="ks-search">
            <Search />
            <input
              ref={field}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type to filter"
              aria-label="Filter the shortcuts"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </header>

        <div className="ks-body">
          {groups.length === 0 ? (
            <p className="ks-none" role="status">
              No shortcut matches “{query.trim()}”.
            </p>
          ) : (
            <div className="ks-cols">
              {groups.map((group) => (
                <section key={group.title} className="ks-group" aria-label={group.title}>
                  <h3 className="eyebrow">{group.title}</h3>
                  <ul>
                    {group.lines.map((line) => (
                      <li key={line.id}>
                        <span>{line.title}</span>
                        {line.keys ? <Caps keys={line.keys} /> : line.raw ? <CapRow caps={line.raw.split("+")} /> : <i>None</i>}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>

        <footer className="ks-foot">
          <span>
            <kbd className="set-cap">?</kbd> opens this list. To change a shortcut, go to Settings, then Shortcuts.
          </span>
          <span>
            <kbd className="set-cap">Esc</kbd> closes it.
          </span>
        </footer>
      </motion.div>
    </motion.div>
  );
}
