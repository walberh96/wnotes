/** The scopes a board can show, as the navigator, the top bar and the palette name them. */
import { Archive, CalendarDays, FilePlus2, Library, Pin, Trash2, type LucideIcon } from "lucide-react";
import type { Scope } from "../core/select";
import type { Folder } from "../core/types";

export const SCOPES: { scope: Scope; label: string; icon: LucideIcon }[] = [
  { scope: { kind: "all" }, label: "All notes", icon: Library },
  { scope: { kind: "pinned" }, label: "Pinned", icon: Pin },
  { scope: { kind: "daily" }, label: "Daily notes", icon: CalendarDays },
  { scope: { kind: "templates" }, label: "Templates", icon: FilePlus2 },
  { scope: { kind: "archive" }, label: "Archive", icon: Archive },
  { scope: { kind: "trash" }, label: "Trash", icon: Trash2 },
];

export const sameScope = (a: Scope, b: Scope) =>
  a.kind === b.kind && (a.kind !== "folder" || a.id === (b as typeof a).id) && (a.kind !== "tag" || a.tag === (b as typeof a).tag);

/** One string per scope: a board is dealt again when it changes. */
export const scopeKey = (s: Scope) => (s.kind === "folder" ? `folder:${s.id}` : s.kind === "tag" ? `tag:${s.tag}` : s.kind);

export function scopeTitle(scope: Scope, folders: Record<string, Folder>): string {
  if (scope.kind === "folder") return folders[scope.id]?.name ?? "Notebook";
  if (scope.kind === "tag") return `#${scope.tag}`;
  return SCOPES.find((s) => s.scope.kind === scope.kind)!.label;
}
