/** A key press as a shortcut: in the words of `ui/keys` ("Mod+Shift+N") for the window's
 *  commands, and in Tauri's ("CommandOrControl+Shift+Space") for the system-wide one. */
import { formatKeys, parseKeys, type KeyPress, type Platform } from "../../../ui/keys";

/** What a key press means to a recorder. */
export type Recorded =
  /** Esc. */
  | { kind: "cancel" }
  /** Backspace or Delete alone: the shortcut is taken off. */
  | { kind: "clear" }
  /** Tab alone: the focus moves on and nothing is recorded. */
  | { kind: "leave" }
  /** Only modifiers are down so far: which, as "Mod+Shift". */
  | { kind: "held"; keys: string }
  | { kind: "refused"; why: string }
  | { kind: "keys"; keys: string };

const MODIFIER_KEYS = new Set(["Control", "Meta", "Shift", "Alt", "AltGraph", "OS", "Super", "Hyper", "Fn", "CapsLock"]);
const NAMELESS = new Set(["Dead", "Unidentified", "Process"]);
/** The keys `ui/keys` names by their place, because Shift or Alt change their character. */
const BY_PLACE: Record<string, string> = { Backslash: "\\", Period: ".", Comma: ",", Slash: "/", Space: "Space" };

/** The key's name, as `matchKeys` will read it back from the same press. `ui/keys` keeps its
 *  own reading (`keyOf`) to itself: this mirrors it, and a test holds the two together. */
function keyName(e: KeyPress): string {
  if (/^[a-z0-9]$/i.test(e.key)) return e.key.toUpperCase();
  const code = e.code ?? "";
  if (BY_PLACE[code]) return BY_PLACE[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  return e.key;
}

/** The modifiers that are down, in the words of `ui/keys`; or why they cannot be a shortcut. */
function modifiers(e: KeyPress, platform: Platform): string[] | { why: string } {
  const mods: string[] = [];
  if (platform === "macos") {
    if (e.metaKey) mods.push("Mod");
    if (e.ctrlKey) mods.push("Ctrl");
  } else if (platform === "browser") {
    // in a plain browser `Mod` is either of the two, so both at once is no shortcut
    if (e.ctrlKey && e.metaKey) return { why: "Use Ctrl or ⌘, not both." };
    if (e.ctrlKey || e.metaKey) mods.push("Mod");
  } else {
    if (e.metaKey) return { why: "That key belongs to the system. Use Ctrl or Alt." };
    if (e.ctrlKey) mods.push("Mod");
  }
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  return mods;
}

/** What a recorder does with a key press. A shortcut carries Ctrl, ⌘ or Alt: the window never
 *  takes a bare key for a command. */
export function record(e: KeyPress, platform: Platform): Recorded {
  const bare = !e.ctrlKey && !e.metaKey && !e.altKey;
  if (e.key === "Escape") return { kind: "cancel" };
  if (bare && e.key === "Tab") return { kind: "leave" };
  if (bare && (e.key === "Backspace" || e.key === "Delete")) return { kind: "clear" };
  const mods = modifiers(e, platform);
  if (!Array.isArray(mods)) return { kind: "refused", why: mods.why };
  if (MODIFIER_KEYS.has(e.key)) return { kind: "held", keys: mods.join("+") };
  if (NAMELESS.has(e.key)) return { kind: "refused", why: "That key has no name to record." };
  if (bare) return { kind: "refused", why: `A shortcut needs ${platform === "macos" ? "⌘, ⌃ or ⌥" : "Ctrl or Alt"} with the key.` };
  return { kind: "keys", keys: [...mods, keyName(e)].join("+") };
}

const TAURI_MODIFIER: Record<string, string> = { Mod: "CommandOrControl", Ctrl: "Control", Alt: "Alt", Shift: "Shift" };
/** Tauri names a key by its place on the keyboard, with the names key events give to places. */
const TAURI_KEYS = new Set([
  "Space", "Tab", "Enter", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "Comma", "Minus", "Period", "Slash", "Semicolon", "Equal", "BracketLeft", "Backslash", "BracketRight", "Backquote", "Quote",
]);

function tauriKey(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code;
  return TAURI_KEYS.has(code) ? code : null;
}

/** The same as `record`, with the shortcut written as Tauri registers a system-wide one. */
export function recordGlobal(e: KeyPress, platform: Platform): Recorded {
  const recorded = record(e, platform);
  if (recorded.kind !== "keys") return recorded;
  const key = tauriKey(e.code ?? "");
  if (!key) return { kind: "refused", why: "That key cannot be a system-wide shortcut." };
  const mods = modifiers(e, platform) as string[];
  return { kind: "keys", keys: [...mods.map((m) => TAURI_MODIFIER[m]), key].join("+") };
}

const FROM_TAURI: Record<string, string> = {
  commandorcontrol: "Mod",
  commandorctrl: "Mod",
  cmdorcontrol: "Mod",
  cmdorctrl: "Mod",
  control: "Ctrl",
  ctrl: "Ctrl",
  alt: "Alt",
  option: "Alt",
  shift: "Shift",
};
const SYMBOL: Record<string, string> = {
  comma: ",", minus: "-", period: ".", slash: "/", semicolon: ";", equal: "=",
  bracketleft: "[", backslash: "\\", bracketright: "]", backquote: "`", quote: "'",
};

/** A Tauri shortcut in the words of `ui/keys`, to show it and to compare it. `null` when it
 *  has a part those words lack (the Super key): it is then shown as it is written. */
export function fromAccelerator(accelerator: string): string | null {
  const parts = accelerator.split("+").map((part) => part.trim());
  const key = parts.pop() ?? "";
  if (!key) return null;
  const mods = parts.map((part) => FROM_TAURI[part.toLowerCase()]);
  if (mods.some((m) => !m)) return null;
  const lower = key.toLowerCase();
  const name = SYMBOL[lower] ?? (/^key[a-z]$/.test(lower) ? key.slice(3).toUpperCase() : /^digit\d$/.test(lower) ? key.slice(5) : key);
  return [...mods, name].join("+");
}

/** A shortcut as the keys that are pressed for it on this system: two shortcuts with the same
 *  answer are the same press. Off macOS `Mod` and `Ctrl` are one key. */
export function pressOf(keys: string, platform: Platform): string {
  const s = parseKeys(keys);
  const mac = platform === "macos";
  return [mac && s.mod ? "meta" : "", (mac ? s.ctrl : s.ctrl || s.mod) ? "ctrl" : "", s.alt ? "alt" : "", s.shift ? "shift" : "", s.key]
    .filter(Boolean)
    .join(" ");
}

/** A shortcut as key caps, in the system's own words: through `formatKeys`, cut where the
 *  keys are ("⇧⌘N" is three caps, "Ctrl Shift N" too). */
export function capsOf(keys: string, platform: Platform): string[] {
  const text = formatKeys(keys, platform);
  if (platform !== "macos") return text.split(" ");
  const glyphs = /^[⌃⌥⇧⌘]*/u.exec(text)![0];
  return [...glyphs, text.slice(glyphs.length)].filter(Boolean);
}

/** The caps of modifiers held with no key yet ("Mod+Shift"). */
export const heldCaps = (held: string, platform: Platform) => (held ? capsOf(`${held}+X`, platform).slice(0, -1) : []);
