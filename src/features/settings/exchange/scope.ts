/** What an export can take, and which notes each choice holds. */
import { inScope, type Scope } from "../../../core/select";
import type { Folder, Id, Note } from "../../../core/types";
import { count } from "../parts/format";

export type ExportWhat = "vault" | "notebook" | "selected";

export interface ExportChoice {
  what: ExportWhat;
  label: string;
  /** How many notes it is, or why it is none. */
  detail: string;
  notes: Note[];
}

interface Screen {
  notes: Record<Id, Note>;
  folders: Record<Id, Folder>;
  scope: Scope;
  selected: Id[];
}

/** The three choices, always in this order; one with no notes cannot be picked.
 *  The whole vault is every note but the trash: the archive and the templates are notes too.
 *  The notebook is what its board shows, its notebooks inside included. */
export function exportChoices({ notes, folders, scope, selected }: Screen): ExportChoice[] {
  const all = Object.values(notes);
  const kept = all.filter((n) => n.deleted === null);
  const folder = scope.kind === "folder" ? folders[scope.id] : undefined;
  const inside = folder ? all.filter((n) => inScope(n, scope, Object.values(folders))) : [];
  const picked = selected.flatMap((id) => (notes[id] ? [notes[id]] : []));
  return [
    {
      what: "vault",
      label: "The whole vault",
      detail: kept.length ? `${count(kept.length, "note")}, with the archive and the templates. The trash stays out.` : "The vault has no notes yet.",
      notes: kept,
    },
    {
      what: "notebook",
      label: folder ? `The notebook “${folder.name}”` : "The notebook on screen",
      detail: !folder ? "No notebook is on screen: pick one on the board first." : inside.length ? count(inside.length, "note") : "This notebook has no notes.",
      notes: inside,
    },
    {
      what: "selected",
      label: "The selected notes",
      detail: picked.length ? count(picked.length, "note") : "No note is selected on the board.",
      notes: picked,
    },
  ];
}

/** The notes "share" and "print" are about: the selected ones, else the one that is open. */
export function notesAtHand({ notes, selected, active }: { notes: Record<Id, Note>; selected: Id[]; active: Id | null }): Note[] {
  const picked = selected.flatMap((id) => (notes[id] ? [notes[id]] : []));
  if (picked.length) return picked;
  return active && notes[active] ? [notes[active]] : [];
}
