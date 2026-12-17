import { hueOf } from "../../core/select";
import { useStore } from "../../core/store";
import type { Folder } from "../../core/types";
import type { DayNote } from "./holds";
import "./panel.css";

const TIME = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** A note made or edited on the selected day, in its hue; a click opens it. */
export function NoteLine({ item, folders }: { item: DayNote; folders: Folder[] }) {
  const { note, what, at } = item;
  const title = note.title.trim() || "Untitled";
  return (
    <li>
      <button type="button" className="cal-note" data-hue={hueOf(note, folders) ?? "none"} title={title} onClick={() => useStore.getState().openNote(note.id)}>
        <i className="dot" />
        <span className="clip">{title}</span>
        <span className="cal-note-when">
          {what === "created" ? "Created" : "Edited"} {TIME.format(at)}
        </span>
      </button>
    </li>
  );
}
