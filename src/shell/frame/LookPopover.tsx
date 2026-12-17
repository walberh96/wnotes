import { useStore } from "../../core/store";
import type { Hue } from "../../core/types";
import { HuePicker } from "../../ui/HuePicker";
import { IconPicker } from "../../ui/IconPicker";
import { Popover } from "../../ui/Popover";
import { ui, useUi } from "../ui";
import "./frame.css";

const close = () => ui({ look: null });

/** The icon and the color of a note or a notebook, chosen where its menu was: each pick is
 *  written at once. A note's own color wins over its notebook's; "none" gives it back. */
export function LookPopover() {
  const look = useUi((s) => s.look);
  const record = useStore((s) => (look ? (look.kind === "note" ? s.notes[look.id] : s.folders[look.id]) : undefined));
  const write = (patch: { icon?: string | null; color?: Hue | null }) => {
    if (!look) return;
    const s = useStore.getState();
    if (look.kind === "note") s.updateNote(look.id, patch);
    else s.updateFolder(look.id, patch);
  };
  return (
    <Popover anchor={look && record ? look.anchor : null} onClose={close} className="look" label="Icon and color">
      {record && (
        <div className="look-in" data-hue={record.color ?? "none"}>
          <b className="eyebrow">Icon</b>
          <IconPicker value={record.icon} onChange={(icon) => write({ icon })} label="Icon" />
          <b className="eyebrow">Color</b>
          <HuePicker value={record.color} onChange={(color) => write({ color })} onNone={() => write({ color: null })} label="Color" />
          <p>{look?.kind === "note" ? "Without a color of its own a note takes its notebook's." : "Its notes take this color, unless one has its own."}</p>
        </div>
      )}
    </Popover>
  );
}
