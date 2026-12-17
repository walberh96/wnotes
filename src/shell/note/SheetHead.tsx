import { ArrowLeft, Columns2, Ellipsis, Kanban, Maximize2, PanelRight, Pin, Sparkles, X } from "lucide-react";
import { useFolders } from "../../core/hooks";
import { folderPath, parsed, progressOf } from "../../core/select";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { IconButton } from "../../ui/IconButton";
import { ProgressRing } from "../../ui/ProgressRing";
import { closeSheet, togglePin, toggleStrip } from "../actions";
import { moveMenu } from "../board/noteMenu";
import { useKeysOf } from "../commands";
import { useLayout } from "../layout";
import { ui, useUi } from "../ui";
import { sheetMenu, splitMenu } from "./sheetMenu";
import { Tabs } from "./Tabs";
import "./note.css";

/** The sheet's bar: the way back, the note's notebook, the tabs, and what is done to the note. */
export function SheetHead({ id }: { id: Id }) {
  const note = useStore((s) => s.notes[id]);
  const vault = useStore((s) => s.current?.name ?? "");
  const many = useStore((s) => s.tabs.length > 1);
  const split = useStore((s) => s.split);
  const folders = useFolders();
  const strip = useLayout().strip;
  const board = useUi((u) => u.sheetBoard);
  const assistant = useUi((u) => u.assistant);
  const focusKeys = useKeysOf("focus.toggle");
  const stripKeys = useKeysOf("strip.toggle");
  const s = useStore.getState;
  if (!note) return <header className="sheet-head" />;

  const path = folderPath(folders, note.folder);
  const { done, total } = progressOf(parsed(note).tasks);
  const trashed = note.deleted !== null;

  return (
    <header className="sheet-head">
      <IconButton icon={ArrowLeft} label="Back to the board" keys="Escape" onClick={closeSheet} />
      <button
        type="button"
        className="nbchip"
        aria-haspopup="menu"
        data-tip="Move to another notebook"
        disabled={trashed}
        onClick={(e) => moveMenu(e.currentTarget, [id])}
      >
        <i className="dot" />
        <span className="clip">{path[path.length - 1] ?? "No notebook"}</span>
      </button>
      {many ? (
        <Tabs />
      ) : (
        <span className="crumb clip" title={[vault, ...path.slice(0, -1)].join(" / ")}>
          {[vault, ...path.slice(0, -1)].join(" / ")}
        </span>
      )}
      <span className="grow" />
      {total > 0 && <ProgressRing done={done} total={total} long />}
      {total > 0 && (
        <IconButton icon={Kanban} label={board ? "Back to the text" : "Tasks as a board"} active={board} onClick={() => ui({ sheetBoard: !board })} />
      )}
      {!trashed && <IconButton icon={Pin} label={note.pinned ? "Unpin" : "Pin"} active={note.pinned} className="pin" onClick={() => togglePin([id])} />}
      <IconButton icon={Maximize2} label="Focus mode" keys={focusKeys} onClick={() => s().setFocus(true)} />
      <IconButton
        icon={Columns2}
        label={split ? "Close the split" : "Open another note beside this one"}
        active={split !== null}
        aria-haspopup={split ? undefined : "menu"}
        onClick={(e) => (split ? s().closeNote(split) : splitMenu(e.currentTarget, id))}
      />
      <IconButton icon={PanelRight} label="Side strip" keys={stripKeys} active={strip} onClick={toggleStrip} />
      <IconButton icon={Sparkles} label="Ask your notes" active={assistant} onClick={() => ui({ assistant: !assistant })} />
      <IconButton icon={Ellipsis} label="Note options" aria-haspopup="menu" onClick={(e) => sheetMenu(e.currentTarget, id)} />
      <IconButton icon={X} label="Close" keys="Escape" onClick={closeSheet} />
    </header>
  );
}
