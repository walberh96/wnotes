import { ArrowDown, ArrowUp, FolderPlus, Palette, Pencil, Trash2 } from "lucide-react";
import { descendantIds } from "../../core/select";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { openMenu } from "../../ui/menuState";
import { toast } from "../../ui/toastState";
import { setLayout } from "../layout";
import { openDialog, ui } from "../ui";

const store = () => useStore.getState();

/** A new notebook, named in place right away. */
export function newFolder(parent: Id | null) {
  const id = store().createFolder("New notebook", parent, parent ? null : "slate");
  if (parent) setLayout({ [`folded:${parent}`]: false });
  ui({ renaming: id });
}

/** Deleting asks what happens to its notes; an empty notebook just goes. */
export function deleteFolder(id: Id) {
  const s = store();
  const inside = new Set(descendantIds(Object.values(s.folders), id));
  const notes = Object.values(s.notes).some((n) => n.folder && inside.has(n.folder) && n.deleted === null);
  if (notes) return openDialog({ kind: "delete-folder", id });
  const name = s.folders[id]?.name;
  s.deleteFolder(id, "keep");
  toast(`“${name}” was deleted`);
}

/** One place up or down among the notebooks beside it. */
export function move(id: Id, by: number) {
  const s = store();
  const folder = s.folders[id];
  if (!folder) return;
  const siblings = Object.values(s.folders)
    .filter((f) => f.parent === folder.parent)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  const at = siblings.findIndex((f) => f.id === id);
  const to = Math.max(0, Math.min(siblings.length - 1, at + by));
  if (to !== at) s.moveFolder(id, folder.parent, to);
}

/** A notebook's menu, at the pointer. */
export function folderMenu(at: Element | { x: number; y: number }, id: Id) {
  const folder = store().folders[id];
  if (!folder) return;
  openMenu(
    at,
    [
      { label: "New notebook inside", icon: FolderPlus, run: () => newFolder(id) },
      { label: "Rename", icon: Pencil, keys: "F2", run: () => ui({ renaming: id }) },
      { label: "Move up", icon: ArrowUp, keys: "Alt+ArrowUp", run: () => move(id, -1) },
      { label: "Move down", icon: ArrowDown, keys: "Alt+ArrowDown", run: () => move(id, 1) },
      { label: "Icon and color…", icon: Palette, run: (anchor) => ui({ look: { anchor, kind: "folder", id } }) },
      { separator: true },
      { label: "Delete…", icon: Trash2, danger: true, run: () => deleteFolder(id) },
    ],
    `${folder.name}: options`,
  );
}
