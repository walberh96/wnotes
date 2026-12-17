/** Shortcuts as text ("Mod+Shift+N"): matching a key press, and showing one on each system. */

export type Platform = "macos" | "windows" | "linux" | "browser";

export interface KeyPress {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

interface Parsed {
  mod: boolean;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

const CODES: Record<string, string> = { Backslash: "\\", Period: ".", Comma: ",", Slash: "/", Space: "space" };

export function parseKeys(shortcut: string): Parsed {
  // "Mod++" would be the plus key: the last part is always the key
  const parts = shortcut.split("+");
  const key = parts.pop() || "+";
  const mods = parts.map((p) => p.toLowerCase());
  return {
    mod: mods.includes("mod"),
    ctrl: mods.includes("ctrl"),
    shift: mods.includes("shift"),
    alt: mods.includes("alt"),
    key: key.toLowerCase(),
  };
}

/** The key a press names, whatever Shift or Alt turned its character into. */
function keyOf(e: KeyPress): string {
  if (/^[a-z0-9]$/i.test(e.key)) return e.key.toLowerCase();
  const code = e.code ?? "";
  if (CODES[code]) return CODES[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(code)) return code.slice(5);
  return e.key.toLowerCase();
}

/** `Mod` is ⌘ on macOS and Ctrl elsewhere; in a plain browser either one. */
export function matchKeys(e: KeyPress, shortcut: string, platform: Platform): boolean {
  const s = parseKeys(shortcut);
  if (keyOf(e) !== s.key || e.shiftKey !== s.shift || e.altKey !== s.alt) return false;
  if (platform === "macos") return e.metaKey === s.mod && e.ctrlKey === s.ctrl;
  if (platform === "browser" && s.mod && !s.ctrl) return e.ctrlKey !== e.metaKey;
  return e.ctrlKey === (s.mod || s.ctrl) && !e.metaKey;
}

const NAMES: Record<string, string> = {
  escape: "Esc",
  enter: "Enter",
  tab: "Tab",
  space: "Space",
  backspace: "⌫",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
};

/** "⇧⌘N" on macOS, "Ctrl Shift N" elsewhere. */
export function formatKeys(shortcut: string, platform: Platform): string {
  const s = parseKeys(shortcut);
  const key = NAMES[s.key] ?? (s.key.length === 1 ? s.key.toUpperCase() : s.key[0].toUpperCase() + s.key.slice(1));
  if (platform === "macos") {
    return `${s.ctrl ? "⌃" : ""}${s.alt ? "⌥" : ""}${s.shift ? "⇧" : ""}${s.mod ? "⌘" : ""}${key === "Enter" ? "↵" : key}`;
  }
  return [s.mod || s.ctrl ? "Ctrl" : "", s.alt ? "Alt" : "", s.shift ? "Shift" : "", key].filter(Boolean).join(" ");
}
