/** Every command of the window, once: the palette lists them, the window's key handler runs
 *  them, and the computer's settings (`app.keymap`) may replace a shortcut. */
import {
  Archive,
  ArrowLeftRight,
  CalendarCheck,
  Download,
  FilePlus2,
  Focus,
  Keyboard,
  LayoutTemplate,
  Library,
  Lock,
  PanelLeft,
  PanelRight,
  Pin,
  Rows3,
  Search,
  SlidersHorizontal,
  Sparkles,
  SquarePlus,
  Trash2,
  X,
  CalendarDays,
  type LucideIcon,
} from "lucide-react";
import type { Scope } from "../core/select";
import { useStore } from "../core/store";
import { matchKeys, type KeyPress, type Platform } from "../ui/keys";
import { lock, newNote, toggleNavigator, toggleStrip, toggleView } from "./actions";
import { openDialog, ui, useUi } from "./ui";
import { checkForUpdates } from "./updates";

export interface Command {
  id: string;
  title: string;
  /** Its default shortcut, as "Mod+K"; `null` when it has none. */
  keys: string | null;
  icon: LucideIcon;
  run(): void;
}

const store = () => useStore.getState();
const go = (scope: Scope) => () => store().setScope(scope);

/** The tab `step` places from the one in front, around the ends. */
function tab(step: number) {
  const { tabs, active, openNote } = store();
  if (!active || tabs.length < 2) return;
  openNote(tabs[(tabs.indexOf(active) + step + tabs.length) % tabs.length]);
}

export const COMMANDS: Command[] = [
  { id: "note.new", title: "New note", keys: "Mod+N", icon: SquarePlus, run: newNote },
  { id: "note.from-template", title: "New note from template", keys: "Mod+Shift+N", icon: LayoutTemplate, run: () => ui({ palette: "templates" }) },
  { id: "note.today", title: "Today's note", keys: "Mod+D", icon: CalendarCheck, run: () => void store().openDaily() },
  { id: "search", title: "Search notes and commands", keys: "Mod+K", icon: Search, run: () => ui({ palette: useUi.getState().palette ? null : "all" }) },
  { id: "focus.toggle", title: "Toggle focus mode", keys: "Mod+.", icon: Focus, run: () => store().active && store().setFocus(!store().focus) },
  { id: "navigator.toggle", title: "Toggle the navigator", keys: "Mod+\\", icon: PanelLeft, run: toggleNavigator },
  { id: "strip.toggle", title: "Toggle the note's side strip", keys: "Mod+Shift+\\", icon: PanelRight, run: toggleStrip },
  { id: "view.toggle", title: "Switch between board and list", keys: "Mod+Shift+L", icon: Rows3, run: toggleView },
  { id: "go.all", title: "Go to All notes", keys: "Mod+1", icon: Library, run: go({ kind: "all" }) },
  { id: "go.pinned", title: "Go to Pinned", keys: "Mod+2", icon: Pin, run: go({ kind: "pinned" }) },
  { id: "go.daily", title: "Go to Daily notes", keys: "Mod+3", icon: CalendarDays, run: go({ kind: "daily" }) },
  { id: "go.templates", title: "Go to Templates", keys: "Mod+4", icon: FilePlus2, run: go({ kind: "templates" }) },
  { id: "go.archive", title: "Go to Archive", keys: "Mod+5", icon: Archive, run: go({ kind: "archive" }) },
  { id: "go.trash", title: "Go to Trash", keys: "Mod+6", icon: Trash2, run: go({ kind: "trash" }) },
  { id: "assistant.open", title: "Ask your notes", keys: "Mod+J", icon: Sparkles, run: () => ui({ assistant: !useUi.getState().assistant }) },
  { id: "vault.lock", title: "Lock the vault", keys: "Mod+L", icon: Lock, run: () => void lock() },
  { id: "settings.open", title: "Open settings", keys: "Mod+,", icon: SlidersHorizontal, run: () => openDialog({ kind: "settings" }) },
  { id: "shortcuts.show", title: "Show the keyboard shortcuts", keys: null, icon: Keyboard, run: () => ui({ shortcuts: true }) },
  { id: "update.check", title: "Check for updates", keys: null, icon: Download, run: () => void checkForUpdates(true) },
  { id: "tab.close", title: "Close tab", keys: "Mod+W", icon: X, run: () => store().closeNote() },
  { id: "tab.next", title: "Next tab", keys: "Ctrl+Tab", icon: ArrowLeftRight, run: () => tab(1) },
  { id: "tab.previous", title: "Previous tab", keys: "Ctrl+Shift+Tab", icon: ArrowLeftRight, run: () => tab(-1) },
];

const BY_ID = new Map(COMMANDS.map((c) => [c.id, c]));

/** A command's shortcut in force: the keymap's, else its own. An empty one in the keymap takes it off. */
export function keysOf(id: string, keymap: Record<string, string> = {}): string | null {
  if (id in keymap) return keymap[id] || null;
  return BY_ID.get(id)?.keys ?? null;
}

/** The command a key press asks for, if any. */
export function commandFor(e: KeyPress, keymap: Record<string, string>, platform: Platform): Command | null {
  // a bare key is never a command: shortcuts carry a modifier
  if (!e.ctrlKey && !e.metaKey && !e.altKey) return null;
  return COMMANDS.find((c) => {
    const keys = keysOf(c.id, keymap);
    return keys !== null && matchKeys(e, keys, platform);
  }) ?? null;
}

/** For a tooltip or a hint: the shortcut of a command as the keymap has it. */
export function useKeysOf(id: string): string | undefined {
  return useStore((s) => keysOf(id, s.app.keymap)) ?? undefined;
}
