import { Archive, ArchiveRestore, CopyPlus, ExternalLink, FolderInput, Palette, Pin, PinOff, SquareArrowOutUpRight, Trash2, Undo2 } from "lucide-react";
import { buildTree, type TreeNode } from "../../core/select";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { openMenu, type MenuItem } from "../../ui/menuState";
import type { Box } from "../../ui/place";
import { archive, moveTo, togglePin, trash } from "../actions";
import { ui } from "../ui";

const store = () => useStore.getState();

/** The notebooks as a menu: picking one moves the notes there. */
export function moveMenu(at: Element | Box | { x: number; y: number }, ids: Id[]) {
  const s = store();
  const here = (folder: Id | null) => ids.length > 0 && ids.every((id) => s.notes[id]?.folder === folder);
  const items: MenuItem[] = [{ heading: "Move to" }, { label: "No notebook", hue: null, checked: here(null), run: () => moveTo(ids, null) }];
  const add = (nodes: TreeNode[], path: string[]) => {
    for (const node of nodes) {
      const names = [...path, node.name];
      items.push({ label: names.join(" / "), hue: node.color, checked: here(node.id), run: () => moveTo(ids, node.id) });
      add(node.children, names);
    }
  };
  add(buildTree(Object.values(s.folders)), []);
  openMenu(at, items, "Move to a notebook");
}

/** What can be done with a note, or with the selection it is part of. */
export function noteMenu(at: Element | { x: number; y: number }, id: Id) {
  const s = store();
  const ids = s.selected.includes(id) && s.selected.length > 1 ? s.selected : [id];
  const one = ids.length === 1 ? s.notes[id] : null;
  const first = s.notes[ids[0]];
  if (!first) return;
  const items: MenuItem[] = [];
  if (first.deleted !== null) {
    items.push(
      { label: "Restore", icon: Undo2, run: () => store().restoreNotes(ids) },
      { label: "Delete forever", icon: Trash2, danger: true, run: () => store().purgeNotes(ids) },
    );
  } else {
    if (one) {
      items.push(
        { label: "Open", icon: SquareArrowOutUpRight, run: () => store().openNote(id) },
        { label: "Open in a new tab", icon: ExternalLink, run: () => store().openNote(id, "tab") },
        { separator: true },
      );
    }
    const pinned = ids.every((i) => s.notes[i]?.pinned);
    items.push(
      { label: pinned ? "Unpin" : "Pin", icon: pinned ? PinOff : Pin, run: () => togglePin(ids) },
      { label: "Move to…", icon: FolderInput, run: (anchor) => moveMenu(anchor, ids) },
    );
    if (one) {
      items.push(
        { label: "Icon and color…", icon: Palette, run: (anchor) => ui({ look: { anchor, kind: "note", id } }) },
        { label: "Duplicate", icon: CopyPlus, run: () => void store().duplicateNote(id) },
      );
    }
    items.push(
      { separator: true },
      first.archived
        ? { label: "Take out of the archive", icon: ArchiveRestore, run: () => archive(ids, false) }
        : { label: "Archive", icon: Archive, run: () => archive(ids) },
      { label: "Move to trash", icon: Trash2, danger: true, run: () => trash(ids) },
    );
  }
  openMenu(at, items, one ? `${one.title || "Untitled"}: options` : `${ids.length} notes: options`);
}
