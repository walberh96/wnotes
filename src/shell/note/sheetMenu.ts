import { Archive, ArchiveRestore, ClipboardCopy, CopyPlus, FilePlus2, FolderInput, History, Palette, SquareArrowOutUpRight, Trash2, Undo2 } from "lucide-react";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { openMenu, type MenuItem } from "../../ui/menuState";
import { toast } from "../../ui/toastState";
import { archive, markdownOf, trash } from "../actions";
import { moveMenu } from "../board/noteMenu";
import { ui } from "../ui";

const store = () => useStore.getState();

async function copyMarkdown(id: Id) {
  try {
    await navigator.clipboard.writeText(markdownOf(id));
    toast("Copied as Markdown", { tone: "ok" });
  } catch {
    toast("The clipboard could not be written", { tone: "bad" });
  }
}

/** A template is a copy of the note marked as one: the note itself stays as it is. */
function saveAsTemplate(id: Id) {
  const s = store();
  const note = s.notes[id];
  if (!note) return;
  const copy = s.duplicateNote(id);
  s.updateNote(copy, { title: note.title, template: true, pinned: false, archived: false });
  toast(`“${note.title || "Untitled"}” saved as a template`, { tone: "ok", action: { label: "See templates", run: () => store().setScope({ kind: "templates" }) } });
}

function duplicate(id: Id) {
  const copy = store().duplicateNote(id);
  toast("Duplicated", { action: { label: "Open the copy", run: () => store().openNote(copy, "tab") } });
}

/** The open note's menu. */
export function sheetMenu(at: Element, id: Id) {
  const note = store().notes[id];
  if (!note) return;
  const items: MenuItem[] =
    note.deleted !== null
      ? [
          { label: "Restore", icon: Undo2, run: () => store().restoreNotes([id]) },
          { label: "Delete forever", icon: Trash2, danger: true, run: () => store().purgeNotes([id]) },
        ]
      : [
          { label: "Open a note in a new tab…", icon: SquareArrowOutUpRight, keys: "Mod+Enter", run: () => ui({ palette: "all", paletteTab: true }) },
          { label: "Duplicate", icon: CopyPlus, run: () => duplicate(id) },
          { label: "Move to…", icon: FolderInput, run: (anchor) => moveMenu(anchor, [id]) },
          { label: "Icon and color…", icon: Palette, run: (anchor) => ui({ look: { anchor, kind: "note", id } }) },
          { separator: true },
          { label: "Copy as Markdown", icon: ClipboardCopy, run: () => void copyMarkdown(id) },
          { label: "Save as template", icon: FilePlus2, run: () => saveAsTemplate(id) },
          { label: "History…", icon: History, run: () => ui({ sheetView: "history" }) },
          { separator: true },
          note.archived
            ? { label: "Take out of the archive", icon: ArchiveRestore, run: () => archive([id], false) }
            : { label: "Archive", icon: Archive, run: () => archive([id]) },
          { label: "Move to trash", icon: Trash2, danger: true, run: () => trash([id]) },
        ];
  openMenu(at, items, "Note options", "bottom-end");
}

/** The notes that can go beside the open one: the other tabs first, then the latest. */
export function splitMenu(at: Element, id: Id) {
  const s = store();
  const tabs = s.tabs.filter((t) => t !== id && s.notes[t]);
  const recent = Object.values(s.notes)
    .filter((n) => n.id !== id && n.deleted === null && !n.template && !tabs.includes(n.id))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, 8 - Math.min(tabs.length, 4))
    .map((n) => n.id);
  const item = (noteId: Id): MenuItem => ({ label: s.notes[noteId].title || "Untitled", run: () => store().openNote(noteId, "split") });
  const items: MenuItem[] = [];
  if (tabs.length) items.push({ heading: "Open tabs" }, ...tabs.slice(0, 4).map(item));
  if (recent.length) items.push({ heading: "Recent notes" }, ...recent.map(item));
  if (!items.length) items.push({ label: "No other note to show", disabled: true, run: () => {} });
  openMenu(at, items, "Open beside this note", "bottom-end");
}
