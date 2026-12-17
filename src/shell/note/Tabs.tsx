import { X } from "lucide-react";
import { useFolders } from "../../core/hooks";
import { hueOf } from "../../core/select";
import { useStore } from "../../core/store";
import { Glyph } from "../../ui/Glyph";
import "./note.css";

/** The notes open as tabs, when there is more than one. Middle click or the × closes one. */
export function Tabs() {
  const tabs = useStore((s) => s.tabs);
  const active = useStore((s) => s.active);
  const notes = useStore((s) => s.notes);
  const folders = useFolders();
  const s = useStore.getState;
  return (
    <div className="tabs" role="tablist" aria-label="Open notes">
      {tabs.map((id) => {
        const note = notes[id];
        if (!note) return null;
        const title = note.title || "Untitled";
        return (
          <div
            key={id}
            role="tab"
            tabIndex={0}
            aria-selected={id === active}
            className={`tab ${id === active ? "on" : ""}`}
            data-hue={hueOf(note, folders) ?? "none"}
            data-tab={id}
            title={title}
            onClick={() => s().openNote(id)}
            onAuxClick={(e) => {
              if (e.button === 1) s().closeNote(id);
            }}
            // a middle press would start the browser's scroll mode
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                s().openNote(id);
              }
            }}
          >
            {note.icon ? <Glyph name={note.icon} className="glyph tab-glyph" /> : <i className="dot" />}
            <span className="clip">{title}</span>
            <button
              type="button"
              className="tab-x"
              aria-label={`Close ${title}`}
              onClick={(e) => {
                e.stopPropagation();
                s().closeNote(id);
              }}
            >
              <X />
            </button>
          </div>
        );
      })}
    </div>
  );
}
