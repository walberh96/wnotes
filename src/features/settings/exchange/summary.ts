/** What an import will bring in, as the person reads it before anything is added. */
import type { Scope } from "../../../core/select";
import type { Converted, Skipped } from "../../exchange/shared";
import { count, listed } from "../parts/format";

export interface ImportSummary {
  notes: number;
  notebooks: number;
  /** The first titles, in the order the notes come in. */
  titles: string[];
  /** How many notes there are beyond those titles. */
  more: number;
  skipped: Skipped[];
}

export function summarize(converted: Converted, show = 6): ImportSummary {
  return {
    notes: converted.notes.length,
    notebooks: converted.folders.length,
    titles: converted.notes.slice(0, show).map((n) => n.title.trim() || "Untitled"),
    more: Math.max(0, converted.notes.length - show),
    skipped: converted.skipped,
  };
}

/** "2 notes and 1 notebook", "1 note". */
export const tally = ({ notes, notebooks }: Pick<ImportSummary, "notes" | "notebooks">) =>
  listed([count(notes, "note"), ...(notebooks ? [count(notebooks, "notebook")] : [])]);

/** Where to go see what came in: the one notebook all of it is under, else all the notes. */
export function landing(converted: Converted): Scope {
  const tops = converted.folders.filter((f) => f.parent === null);
  const loose = converted.notes.some((n) => n.folder === null);
  return tops.length === 1 && !loose ? { kind: "folder", id: tops[0].id } : { kind: "all" };
}
