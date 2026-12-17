import { RotateCcw, Zap } from "lucide-react";
import { useStore } from "../../../core/store";
import { Button } from "../../../ui/Button";
import { useApply } from "../parts/apply";
import { Group, Said } from "../parts/Row";
import { anyChanged, CAPTURE, CAPTURE_TITLE, DEFAULTS, grouped } from "./bindings";
import { ShortcutRow } from "./ShortcutRow";
import "./shortcuts.css";

/** Every command with its shortcut, to record a new one; and the system-wide quick capture. */
export function ShortcutsSection() {
  const changed = useStore((s) => anyChanged(s.app));
  const [error, apply] = useApply();

  return (
    <>
      <Group>
        <div className="kc-top">
          <p className="set-text">
            Press the keys once a shortcut is waiting for them. <strong>Esc</strong> cancels, <strong>Backspace</strong> takes the shortcut off.
          </p>
          <Button icon={RotateCcw} size="sm" disabled={!changed} onClick={() => void apply(DEFAULTS)}>
            Reset all
          </Button>
        </div>
        <Said tone="bad">{error}</Said>
      </Group>

      {grouped().map((group) => (
        <Group key={group.title} title={group.title}>
          <ul className="kc-list">
            {group.commands.map((command) => (
              <ShortcutRow key={command.id} id={command.id} title={command.title} icon={command.icon} />
            ))}
          </ul>
        </Group>
      ))}

      <Group title="From any app">
        <ul className="kc-list">
          <ShortcutRow id={CAPTURE} title={CAPTURE_TITLE} icon={Zap} hint="Opens a small window to jot a note down, from any app, while WNotes is running." />
        </ul>
      </Group>
    </>
  );
}
