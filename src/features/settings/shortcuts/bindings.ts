/** The shortcuts as this screen lists and changes them: the registry's commands, in groups,
 *  and the system-wide quick capture as one more of them. */
import { DEFAULT_APP_SETTINGS, type AppSettings } from "../../../core/types";
import { COMMANDS, keysOf, type Command } from "../../../shell/commands";
import type { Platform } from "../../../ui/keys";
import { fromAccelerator, pressOf } from "./record";

/** The quick-capture shortcut's id in this screen. Its shortcut is stored as Tauri writes it
 *  (`app.captureShortcut`); a command's, as `ui/keys` does (`app.keymap`). */
export const CAPTURE = "capture";
export const CAPTURE_TITLE = "Quick capture";

export type Keys = Pick<AppSettings, "keymap" | "captureShortcut">;

/** The registry does not group its commands: the groups are read from the ids. Should it get
 *  a `group` of its own, that one is used. */
const GROUPS: [title: string, has: (id: string) => boolean][] = [
  ["Notes", (id) => id.startsWith("note.") || id === "search"],
  ["Go to", (id) => id.startsWith("go.")],
  ["View", (id) => id.endsWith(".toggle")],
  ["Tabs", (id) => id.startsWith("tab.")],
];
const groupOf = (command: Command) =>
  (command as Command & { group?: string }).group ?? GROUPS.find(([, has]) => has(command.id))?.[0] ?? "Window";

/** Every command under its group, both in the order the registry first names them. */
export function grouped(commands: Command[] = COMMANDS): { title: string; commands: Command[] }[] {
  const groups = new Map<string, Command[]>();
  for (const command of commands) groups.set(groupOf(command), [...(groups.get(groupOf(command)) ?? []), command]);
  return [...groups].map(([title, list]) => ({ title, commands: list }));
}

export const titleOf = (id: string) => (id === CAPTURE ? CAPTURE_TITLE : (COMMANDS.find((c) => c.id === id)?.title ?? id));

/** The shortcut in force, as it is stored; `null`: none. */
export const stored = (id: string, app: Keys): string | null => (id === CAPTURE ? app.captureShortcut || null : keysOf(id, app.keymap));

export const defaultOf = (id: string): string | null =>
  id === CAPTURE ? DEFAULT_APP_SETTINGS.captureShortcut : (COMMANDS.find((c) => c.id === id)?.keys ?? null);

/** A stored shortcut in the words of `ui/keys`, to show and to compare; `null` when there is
 *  none, or when it is a system-wide one those words cannot say. */
export const shown = (id: string, value: string | null): string | null =>
  value === null ? null : id === CAPTURE ? fromAccelerator(value) : value;

/** Who already has the press `value` asks for: the id of another command, or the capture's.
 *  shortcut: a shifted punctuation key (Shift+;) is named ":" in the window and by its place
 *  system-wide, so that one pair is not seen as the same; name both by place if it matters. */
export function conflictOf(id: string, value: string, app: Keys, platform: Platform, commands: Command[] = COMMANDS): string | null {
  const wanted = shown(id, value);
  if (!wanted) return null;
  const press = pressOf(wanted, platform);
  const taken = (other: string) => {
    const has = other === id ? null : shown(other, stored(other, app));
    return has !== null && pressOf(has, platform) === press;
  };
  return [...commands.map((c) => c.id), CAPTURE].find(taken) ?? null;
}

/** The settings once `id` has `value` (`null`: none), and `from`, when given, has lost its own. */
export function assign(app: Keys, id: string, value: string | null, from?: string | null): Keys {
  const keymap = { ...app.keymap };
  let captureShortcut = app.captureShortcut;
  const set = (who: string, to: string | null) => {
    if (who === CAPTURE) captureShortcut = to ?? "";
    // its own default needs no entry: the keymap holds only what was changed
    else if (to === defaultOf(who)) delete keymap[who];
    else keymap[who] = to ?? "";
  };
  if (from) set(from, null);
  set(id, value);
  return { keymap, captureShortcut };
}

/** Every shortcut as it was before anything was changed. */
export const DEFAULTS: Keys = { keymap: {}, captureShortcut: DEFAULT_APP_SETTINGS.captureShortcut };

export const anyChanged = (app: Keys) => Object.keys(app.keymap).length > 0 || app.captureShortcut !== DEFAULTS.captureShortcut;
