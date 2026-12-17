import { X } from "lucide-react";
import { AnimatePresence, motion, MotionConfig, useIsPresent } from "motion/react";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../../core/store";
import { IconButton } from "../../ui/IconButton";
import { motionConfig, reduced, spring, stagger } from "../../ui/motion";
import { Orb } from "../../ui/Orb";
import { useFocusBack } from "../../ui/useFocusBack";
import "../../ui/overlays.css";
import { SettingsContext } from "./context";
import { useModalKeys } from "./parts/useModalKeys";
import { SECTIONS, type SectionId } from "./sections";
import "./settings.css";

interface Props {
  open: boolean;
  onClose(): void;
  /** The section to show; when it changes while the sheet is open, the sheet follows. */
  section?: SectionId;
}

/** For a person who asked for less motion nothing travels: a section only fades. */
const TRAVEL = reduced ? 0 : 1;

/** A section slides in from the side of the list it was picked on; its groups land one after another. */
const SLIDE = {
  from: (dir: number) => ({ opacity: 0, y: dir * 26 * TRAVEL }),
  rest: { opacity: 1, y: 0, transition: { ...spring.soft, staggerChildren: stagger.bar } },
  to: (dir: number) => ({ opacity: 0, y: dir * -16 * TRAVEL, transition: spring.fade }),
};
const TITLE = {
  from: (dir: number) => ({ opacity: 0, y: dir * 10 * TRAVEL }),
  rest: { opacity: 1, y: 0, transition: spring.soft },
  to: (dir: number) => ({ opacity: 0, y: dir * -8 * TRAVEL, transition: spring.fade }),
};

/** The settings: a large sheet over the app, its sections down the left side. Every change
 *  applies at once. */
export function Settings({ open, ...rest }: Props) {
  return createPortal(
    <MotionConfig {...motionConfig}>
      <AnimatePresence>{open && <Sheet key="settings" {...rest} />}</AnimatePresence>
    </MotionConfig>,
    document.body,
  );
}

function Sheet({ onClose, section }: Omit<Props, "open">) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const present = useIsPresent();
  const vault = useStore((s) => (s.status === "open" ? s.current : null));
  const hasVault = vault !== null;
  const list = useMemo(() => SECTIONS.filter((s) => !s.needsVault || hasVault), [hasVault]);
  // `dir`: 1 when the section picked is further down the list, so it comes from below
  const [nav, setNav] = useState<{ at: SectionId; dir: number }>({ at: section ?? "editor", dir: 1 });
  // a section that is gone (the vault closed) leaves the first one in its place
  const index = Math.max(0, list.findIndex((s) => s.id === nav.at));
  const shown = list[index];

  const go = (to: SectionId) =>
    setNav((now) => {
      const from = list.findIndex((s) => s.id === now.at);
      const next = list.findIndex((s) => s.id === to);
      return next < 0 || to === now.at ? now : { at: to, dir: next > from ? 1 : -1 };
    });

  useEffect(() => {
    if (section) go(section);
  }, [section]);

  useFocusBack(ref, present);
  useEffect(() => {
    if (present) ref.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }, [present]);

  const onKeyDown = useModalKeys(ref, onClose, present);

  /** The arrows walk the sections, as in any list of tabs. */
  const onTabsKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const to =
      e.key === "ArrowDown" ? (index + 1) % list.length
      : e.key === "ArrowUp" ? (index - 1 + list.length) % list.length
      : e.key === "Home" ? 0
      : e.key === "End" ? list.length - 1
      : -1;
    if (to < 0) return;
    e.preventDefault();
    go(list[to].id);
    e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };

  const context = useMemo(() => ({ close: onClose }), [onClose]);

  return (
    <motion.div
      // the shell's shortcuts stand back while a `.dialog-scrim` is up; while it leaves it is out of the way
      className="dialog-scrim set-scrim"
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
        aria-labelledby={`${id}-title`}
        tabIndex={-1}
        className="set-sheet"
        initial={{ scale: 0.95, y: 22 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.97, y: 8, transition: spring.fade }}
        transition={spring.pop}
        onKeyDown={onKeyDown}
      >
        <nav className="set-nav">
          <h2 id={`${id}-title`}>Settings</h2>
          <div
            className="set-tabs"
            role="tablist"
            aria-orientation="vertical"
            aria-label="Sections"
            style={{ "--i": index } as CSSProperties}
            onKeyDown={onTabsKey}
          >
            <span className="set-tab-on" aria-hidden="true" />
            {list.map((s, i) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                id={`${id}-tab-${s.id}`}
                aria-selected={i === index}
                aria-controls={`${id}-panel-${s.id}`}
                tabIndex={i === index ? 0 : -1}
                className="set-tab"
                onClick={() => go(s.id)}
              >
                {/* color is identity: the vault's own orb names its section */}
                {s.id === "vault" && vault ? <Orb hue={vault.color} icon={vault.icon} /> : <s.icon />}
                <span className="clip">{s.title}</span>
              </button>
            ))}
          </div>
        </nav>

        <div className="set-main">
          <header className="set-head">
            <div className="set-head-text">
              <AnimatePresence initial={false} custom={nav.dir}>
                <motion.div key={shown.id} custom={nav.dir} variants={TITLE} initial="from" animate="rest" exit="to">
                  <h3>{shown.title}</h3>
                  <p>{shown.lead}</p>
                </motion.div>
              </AnimatePresence>
            </div>
            <IconButton icon={X} label="Close" onClick={onClose} />
          </header>
          <div className="set-stage">
            <SettingsContext.Provider value={context}>
              <AnimatePresence initial={false} custom={nav.dir}>
                <motion.div
                  key={shown.id}
                  id={`${id}-panel-${shown.id}`}
                  role="tabpanel"
                  aria-labelledby={`${id}-tab-${shown.id}`}
                  className="set-pane"
                  custom={nav.dir}
                  variants={SLIDE}
                  initial="from"
                  animate="rest"
                  exit="to"
                >
                  <shown.Component />
                </motion.div>
              </AnimatePresence>
            </SettingsContext.Provider>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
