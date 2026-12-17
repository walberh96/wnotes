import { RotateCcw, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useStore } from "../../../core/store";
import { Button } from "../../../ui/Button";
import { IconButton } from "../../../ui/IconButton";
import { formatKeys } from "../../../ui/keys";
import { spring } from "../../../ui/motion";
import { useApply } from "../parts/apply";
import { Said } from "../parts/Row";
import { assign, CAPTURE, conflictOf, defaultOf, shown, stored, titleOf } from "./bindings";
import { CapRow, Caps } from "./Caps";
import { record, recordGlobal } from "./record";

type Mode =
  | { at: "idle" }
  /** `held`: the modifiers down so far; `why`: what was wrong with the last press. */
  | { at: "recording"; held: string; why?: string }
  /** `value` is `other`'s already: it waits for the person's word. */
  | { at: "asking"; value: string; other: string };

const IDLE: Mode = { at: "idle" };

interface Props {
  /** A command's id, or `CAPTURE`. */
  id: string;
  title: string;
  icon?: LucideIcon;
  hint?: string;
}

/** One shortcut: click it and press the keys to record a new one. One that another command
 *  has is not taken until the person says so. */
export function ShortcutRow({ id, title, icon: Icon, hint }: Props) {
  const platform = useStore((s) => s.platform);
  const keymap = useStore((s) => s.app.keymap);
  const captureShortcut = useStore((s) => s.app.captureShortcut);
  const [mode, setMode] = useState<Mode>(IDLE);
  const [error, apply] = useApply();
  // the caps of a shortcut recorded here pop in; the ones the section arrived with do not
  const arrived = useRef(false);
  useEffect(() => {
    arrived.current = true;
  }, []);

  const value = stored(id, { keymap, captureShortcut });
  const keys = shown(id, value);
  const fallback = defaultOf(id);
  const said = keys ? formatKeys(keys, platform) : (value ?? "no shortcut");

  const give = (next: string | null, from?: string) => {
    setMode(IDLE);
    void apply(assign(useStore.getState().app, id, next, from));
  };
  /** Takes the shortcut, unless someone has it: then it asks. */
  const propose = (next: string | null) => {
    const other = next === null ? null : conflictOf(id, next, useStore.getState().app, platform);
    if (next !== null && other) setMode({ at: "asking", value: next, other });
    else give(next);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (mode.at !== "recording") return;
    const pressed = (id === CAPTURE ? recordGlobal : record)(e.nativeEvent, platform);
    if (pressed.kind === "leave") return setMode(IDLE);
    // while it records, a key is a key to record: neither the sheet nor the window acts on it
    e.preventDefault();
    e.stopPropagation();
    if (pressed.kind === "cancel") setMode(IDLE);
    else if (pressed.kind === "clear") give(null);
    else if (pressed.kind === "held") setMode({ at: "recording", held: pressed.keys });
    else if (pressed.kind === "refused") setMode({ at: "recording", held: "", why: pressed.why });
    else propose(pressed.keys);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (mode.at !== "recording") return;
    // Space clicks a button when it is let go: not while it is being recorded
    e.preventDefault();
    const left = record({ key: "Shift", ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey }, platform);
    if (left.kind === "held" && !mode.why) setMode({ at: "recording", held: left.keys });
  };

  const recording = mode.at === "recording";
  const asked = mode.at === "asking" ? shown(id, mode.value) : null;

  return (
    <li className="set-row kc-row">
      <div className="kc-name">
        {Icon && <Icon />}
        <div className="set-row-text">
          <span className="set-label">{title}</span>
          {hint && <p className="set-hint">{hint}</p>}
        </div>
      </div>
      <div className="set-control">
        <div className="kc-line">
          <button
            type="button"
            className="kc-keys"
            data-recording={recording || undefined}
            aria-label={recording ? `Recording a shortcut for ${title}: press the keys. Escape cancels, Backspace clears.` : `${title}: ${said}. Press to record a new shortcut.`}
            onClick={(e) => {
              // WebKit does not give a clicked button the focus: the keys to record would go elsewhere
              e.currentTarget.focus();
              setMode(recording ? IDLE : { at: "recording", held: "" });
            }}
            onKeyDown={onKeyDown}
            onKeyUp={onKeyUp}
            onBlur={() => recording && setMode(IDLE)}
          >
            {recording ? (
              <>
                {mode.held && <Caps keys={mode.held} held />}
                <span className="kc-wait">{mode.held ? "…" : "Press the keys"}</span>
              </>
            ) : keys ? (
              <Caps key={keys} keys={keys} pop={arrived.current} />
            ) : value ? (
              <CapRow key={value} caps={value.split("+")} pop={arrived.current} />
            ) : (
              <span className="kc-none">None</span>
            )}
          </button>
          {value !== fallback && !recording && (
            <IconButton
              icon={RotateCcw}
              size="sm"
              label={fallback ? `Reset ${title} to ${formatKeys(shown(id, fallback) ?? fallback, platform)}` : `Reset ${title} to no shortcut`}
              onClick={() => propose(fallback)}
            />
          )}
        </div>

        <AnimatePresence initial={false}>
          {recording && (
            <motion.p
              key="how"
              className={`kc-how ${mode.why ? "bad" : ""}`}
              role={mode.why ? "alert" : undefined}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={spring.fade}
            >
              {mode.why ?? "Esc cancels · Backspace takes the shortcut off"}
            </motion.p>
          )}
          {mode.at === "asking" && (
            <motion.div
              key="asking"
              className="kc-ask"
              role="alert"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={spring.fade}
            >
              <p>
                {asked ? <Caps keys={asked} /> : <CapRow caps={mode.value.split("+")} />}
                <span>
                  is the shortcut of <b>{titleOf(mode.other)}</b>.
                </span>
              </p>
              <div className="set-buttons">
                <Button size="sm" variant="primary" onClick={() => give(mode.value, mode.other)}>
                  Use it here instead
                </Button>
                <Button size="sm" variant="quiet" onClick={() => setMode(IDLE)}>
                  Leave it there
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <Said tone="bad">{error}</Said>
      </div>
    </li>
  );
}
