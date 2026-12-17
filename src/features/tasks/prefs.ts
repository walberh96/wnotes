/** The screen's view and filters, kept in the computer's layout settings so they survive a restart. */
import { useMemo } from "react";
import { useStore } from "../../core/store";

export interface Prefs {
  /** The board instead of the list. */
  board: boolean;
  /** The list grouped by note instead of by due date. */
  byNote: boolean;
  /** Done tasks show in the list. */
  done: boolean;
  /** The list's Done section is open. */
  doneOpen: boolean;
  /** The notebook filtered by, as `hash` of its id; 0 for none. */
  folder: number;
  /** The tag filtered by, as `hash` of its lowercase name; 0 for none. */
  tag: number;
}

const DEFAULTS: Prefs = { board: false, byNote: false, done: false, doneOpen: false, folder: 0, tag: 0 };

const stored = (name: string) => `tasks${name[0].toUpperCase()}${name.slice(1)}`;

/** A name as a number, because the layout keeps only numbers and booleans (FNV-1a). Never 0. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0 || 1;
}

/** What the layout holds for this screen; anything missing or of the wrong kind is the default. */
export function prefsOf(layout: Record<string, number | boolean>): Prefs {
  const out: Record<string, number | boolean> = { ...DEFAULTS };
  for (const name of Object.keys(DEFAULTS)) {
    const value = layout[stored(name)];
    if (typeof value === typeof out[name]) out[name] = value;
  }
  return out as unknown as Prefs;
}

export function usePrefs(): Prefs {
  const layout = useStore((s) => s.app.layout);
  return useMemo(() => prefsOf(layout), [layout]);
}

export function setPrefs(patch: Partial<Prefs>) {
  const s = useStore.getState();
  const named = Object.fromEntries(Object.entries(patch).map(([name, value]) => [stored(name), value]));
  void s.setAppSettings({ layout: { ...s.app.layout, ...named } });
}
