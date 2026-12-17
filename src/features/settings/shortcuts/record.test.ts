import { COMMANDS, commandFor } from "../../../shell/commands";
import { formatKeys, matchKeys, type KeyPress, type Platform } from "../../../ui/keys";
import { capsOf, fromAccelerator, heldCaps, pressOf, record, recordGlobal } from "./record";

const press = (key: string, code: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});
const ctrl = { ctrlKey: true };
const meta = { metaKey: true };
const keys = (e: KeyPress, platform: Platform) => {
  const r = record(e, platform);
  return r.kind === "keys" ? r.keys : r.kind;
};

describe("a key press as a shortcut", () => {
  it("writes it as the registry does", () => {
    expect(keys(press("k", "KeyK", ctrl), "windows")).toBe("Mod+K");
    expect(keys(press("k", "KeyK", meta), "macos")).toBe("Mod+K");
    expect(keys(press("N", "KeyN", { ...ctrl, shiftKey: true }), "linux")).toBe("Mod+Shift+N");
    expect(keys(press("Tab", "Tab", ctrl), "macos")).toBe("Ctrl+Tab");
    expect(keys(press("|", "Backslash", { ...ctrl, shiftKey: true }), "linux")).toBe("Mod+Shift+\\");
    expect(keys(press(",", "Comma", meta), "macos")).toBe("Mod+,");
    expect(keys(press(" ", "Space", { ...ctrl, shiftKey: true }), "windows")).toBe("Mod+Shift+Space");
    expect(keys(press("ArrowUp", "ArrowUp", { altKey: true }), "windows")).toBe("Alt+ArrowUp");
    // Alt on macOS turns a letter into another character: the key is still the letter
    expect(keys(press("å", "KeyA", { altKey: true, metaKey: true }), "macos")).toBe("Mod+Alt+A");
    expect(keys(press("+", "Equal", { ...ctrl, shiftKey: true }), "windows")).toBe("Mod+Shift++");
  });

  it("takes either Ctrl or ⌘ as Mod in a plain browser, and never both", () => {
    expect(keys(press("k", "KeyK", ctrl), "browser")).toBe("Mod+K");
    expect(keys(press("k", "KeyK", meta), "browser")).toBe("Mod+K");
    expect(keys(press("k", "KeyK", { ...ctrl, ...meta }), "browser")).toBe("refused");
  });

  it("leaves the system's key to the system off macOS", () => {
    expect(keys(press("k", "KeyK", meta), "windows")).toBe("refused");
    expect(keys(press("Meta", "MetaLeft", meta), "linux")).toBe("refused");
  });

  it("waits while only modifiers are down, and says which", () => {
    expect(record(press("Control", "ControlLeft", ctrl), "windows")).toEqual({ kind: "held", keys: "Mod" });
    expect(record(press("Shift", "ShiftLeft", { ...meta, shiftKey: true }), "macos")).toEqual({ kind: "held", keys: "Mod+Shift" });
    expect(record(press("Shift", "ShiftLeft"), "macos")).toEqual({ kind: "held", keys: "" });
  });

  it("refuses a bare key: a shortcut carries Ctrl, ⌘ or Alt", () => {
    expect(keys(press("k", "KeyK"), "windows")).toBe("refused");
    expect(keys(press("K", "KeyK", { shiftKey: true }), "macos")).toBe("refused");
    expect(keys(press("Enter", "Enter"), "linux")).toBe("refused");
    expect(keys(press("Dead", "Quote", { altKey: true }), "macos")).toBe("refused");
  });

  it("cancels on Esc, clears on Backspace, lets Tab go on", () => {
    expect(keys(press("Escape", "Escape"), "macos")).toBe("cancel");
    expect(keys(press("Backspace", "Backspace"), "macos")).toBe("clear");
    expect(keys(press("Delete", "Delete"), "windows")).toBe("clear");
    expect(keys(press("Tab", "Tab"), "windows")).toBe("leave");
    expect(keys(press("Tab", "Tab", { shiftKey: true }), "windows")).toBe("leave");
    // with a modifier they are shortcuts like any other
    expect(keys(press("Backspace", "Backspace", ctrl), "windows")).toBe("Mod+Backspace");
  });

  it("records what the window's own matching reads back from the same press", () => {
    const presses: KeyPress[] = [
      press("k", "KeyK", ctrl),
      press("K", "KeyK", { ...ctrl, shiftKey: true }),
      press("|", "Backslash", { ...ctrl, shiftKey: true }),
      press(".", "Period", ctrl),
      press("?", "Slash", { ...ctrl, shiftKey: true }),
      press(" ", "Space", { ...ctrl, altKey: true }),
      press("Tab", "Tab", { ...ctrl, shiftKey: true }),
      press("ArrowLeft", "ArrowLeft", { altKey: true }),
      press("F5", "F5", ctrl),
      press("5", "Digit5", { altKey: true }),
      press("%", "Digit5", { ...ctrl, shiftKey: true }),
      press(":", "Semicolon", { ...ctrl, shiftKey: true }),
      press("+", "Equal", { ...ctrl, shiftKey: true }),
      press("-", "Minus", ctrl),
      press("Enter", "Enter", ctrl),
      press("k", "KeyK", meta),
      press("π", "KeyP", { ...meta, altKey: true }),
      press("k", "KeyK", { ...meta, ...ctrl }),
    ];
    for (const platform of ["macos", "windows", "linux", "browser"] as const) {
      for (const e of presses) {
        const r = record(e, platform);
        if (r.kind !== "keys") continue;
        expect(matchKeys(e, r.keys, platform), `${r.keys} on ${platform}`).toBe(true);
        // and as an override it runs its command from that press, the others' shortcuts off
        const keymap = { ...Object.fromEntries(COMMANDS.map((c) => [c.id, ""])), "vault.lock": r.keys };
        expect(commandFor(e, keymap, platform)?.id, r.keys).toBe("vault.lock");
      }
    }
  });
});

describe("the system-wide shortcut", () => {
  const global = (e: KeyPress, platform: Platform) => {
    const r = recordGlobal(e, platform);
    return r.kind === "keys" ? r.keys : r.kind;
  };

  it("is written as Tauri registers it", () => {
    expect(global(press(" ", "Space", { ...ctrl, shiftKey: true }), "windows")).toBe("CommandOrControl+Shift+Space");
    expect(global(press(" ", "Space", { ...meta, shiftKey: true }), "macos")).toBe("CommandOrControl+Shift+Space");
    expect(global(press(" ", "Space", { ...ctrl, altKey: true }), "macos")).toBe("Control+Alt+Space");
    expect(global(press("n", "KeyN", { ...ctrl, altKey: true }), "linux")).toBe("CommandOrControl+Alt+N");
    // a key is named by its place, whatever Shift makes of its character
    expect(global(press(":", "Semicolon", { ...ctrl, shiftKey: true }), "windows")).toBe("CommandOrControl+Shift+Semicolon");
    expect(global(press("F9", "F9", { altKey: true }), "windows")).toBe("Alt+F9");
    expect(global(press("7", "Digit7", ctrl), "windows")).toBe("CommandOrControl+7");
  });

  it("refuses what the window refuses, and a key Tauri has no name for", () => {
    expect(global(press(" ", "Space"), "windows")).toBe("refused");
    expect(global(press("Escape", "Escape"), "windows")).toBe("cancel");
    expect(global(press("Backspace", "Backspace"), "windows")).toBe("clear");
    expect(global(press("AudioVolumeUp", "AudioVolumeUp", ctrl), "windows")).toBe("refused");
    expect(global(press("k", "", ctrl), "windows")).toBe("refused");
  });

  it("reads back in the words of the window's shortcuts", () => {
    expect(fromAccelerator("CommandOrControl+Shift+Space")).toBe("Mod+Shift+Space");
    expect(fromAccelerator("CmdOrCtrl+Alt+N")).toBe("Mod+Alt+N");
    expect(fromAccelerator("Control+Option+KeyK")).toBe("Ctrl+Alt+K");
    expect(fromAccelerator("CommandOrControl+Shift+Semicolon")).toBe("Mod+Shift+;");
    expect(fromAccelerator("Alt+Digit7")).toBe("Alt+7");
    expect(fromAccelerator("Alt+F9")).toBe("Alt+F9");
    expect(formatKeys(fromAccelerator("CommandOrControl+Shift+Space")!, "macos")).toBe("⇧⌘Space");
    // nothing in the window's words says the Super key: it is shown as written
    expect(fromAccelerator("Super+Space")).toBeNull();
    expect(fromAccelerator("")).toBeNull();
  });

  it("comes back from its own recording as the same press", () => {
    const e = press(" ", "Space", { ...ctrl, shiftKey: true });
    const accelerator = (recordGlobal(e, "windows") as { keys: string }).keys;
    expect(matchKeys(e, fromAccelerator(accelerator)!, "windows")).toBe(true);
  });
});

describe("two shortcuts as one press", () => {
  it("takes Mod and Ctrl for one key off macOS, and for two on it", () => {
    expect(pressOf("Mod+Tab", "windows")).toBe(pressOf("Ctrl+Tab", "windows"));
    expect(pressOf("Mod+Tab", "browser")).toBe(pressOf("Ctrl+Tab", "browser"));
    expect(pressOf("Mod+Tab", "macos")).not.toBe(pressOf("Ctrl+Tab", "macos"));
  });

  it("ignores the order and the case the shortcut was written in", () => {
    expect(pressOf("Shift+Mod+n", "macos")).toBe(pressOf("Mod+Shift+N", "macos"));
    expect(pressOf("Mod+K", "linux")).not.toBe(pressOf("Mod+Shift+K", "linux"));
    expect(pressOf("Mod+K", "linux")).not.toBe(pressOf("Mod+Alt+K", "linux"));
  });
});

describe("a shortcut as key caps", () => {
  it("is one cap per key, in the system's words", () => {
    expect(capsOf("Mod+Shift+N", "macos")).toEqual(["⇧", "⌘", "N"]);
    expect(capsOf("Ctrl+Tab", "macos")).toEqual(["⌃", "Tab"]);
    expect(capsOf("Mod+Shift+Space", "macos")).toEqual(["⇧", "⌘", "Space"]);
    expect(capsOf("Mod+Shift+N", "windows")).toEqual(["Ctrl", "Shift", "N"]);
    expect(capsOf("Mod+\\", "linux")).toEqual(["Ctrl", "\\"]);
    expect(capsOf("Alt+ArrowUp", "windows")).toEqual(["Alt", "↑"]);
  });

  it("shows the modifiers held before any key", () => {
    expect(heldCaps("Mod+Shift", "macos")).toEqual(["⇧", "⌘"]);
    expect(heldCaps("Mod+Alt", "windows")).toEqual(["Ctrl", "Alt"]);
    expect(heldCaps("", "windows")).toEqual([]);
  });
});
