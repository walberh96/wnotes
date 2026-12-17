/** Where a dragged notebook lands in the tree. */
import { descendantIds } from "../../core/select";
import type { Folder, Id } from "../../core/types";

export type Zone = "before" | "inside" | "after";

/** The part of a row the pointer is over: its upper quarter, its lower quarter, or its middle. */
export function dropZone(y: number, top: number, height: number): Zone {
  const at = (y - top) / height;
  return at < 0.25 ? "before" : at > 0.75 ? "after" : "inside";
}

/** The parent and the place among its notebooks for `moveFolder`, or `null` when the drop
 *  makes no sense: onto itself, or into one of its own notebooks. `index` counts the
 *  parent's notebooks without the dragged one, as `moveFolder` does. */
export function folderDrop(folders: Folder[], drag: Id, over: Id, zone: Zone): { parent: Id | null; index: number } | null {
  const target = folders.find((f) => f.id === over);
  if (!target || !folders.some((f) => f.id === drag)) return null;
  if (descendantIds(folders, drag).includes(over)) return null;
  const parent = zone === "inside" ? target.id : target.parent;
  const siblings = folders
    .filter((f) => f.parent === parent && f.id !== drag)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  if (zone === "inside") return { parent, index: siblings.length };
  return { parent, index: siblings.findIndex((f) => f.id === over) + (zone === "after" ? 1 : 0) };
}
