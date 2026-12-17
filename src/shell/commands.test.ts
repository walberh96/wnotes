import { COMMANDS, commandFor, keysOf } from "./commands";
import type { KeyPress } from "../ui/keys";

const press = (key: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe("the command registry", () => {
  it("names each command and each default shortcut once", () => {
    const ids = COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const keys = COMMANDS.flatMap((c) => (c.keys ? [c.keys.toLowerCase()] : []));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("has what the window needs", () => {
    const ids = new Set(COMMANDS.map((c) => c.id));
    for (const id of [
      "note.new", "note.from-template", "note.today", "search", "focus.toggle", "navigator.toggle", "strip.toggle",
      "view.toggle", "go.all", "go.pinned", "go.daily", "go.templates", "go.archive", "go.trash", "vault.lock",
      "settings.open", "tab.close", "tab.next", "tab.previous",
    ]) {
      expect(ids.has(id), id).toBe(true);
    }
  });

  it("finds the command of a key press", () => {
    expect(commandFor(press("k", { ctrlKey: true }), {}, "windows")?.id).toBe("search");
    expect(commandFor(press("k", { metaKey: true }), {}, "macos")?.id).toBe("search");
    expect(commandFor(press("N", { ctrlKey: true, shiftKey: true }), {}, "linux")?.id).toBe("note.from-template");
    expect(commandFor(press("\\", { ctrlKey: true, code: "Backslash" }), {}, "linux")?.id).toBe("navigator.toggle");
    expect(commandFor(press("|", { ctrlKey: true, shiftKey: true, code: "Backslash" }), {}, "linux")?.id).toBe("strip.toggle");
    expect(commandFor(press("Tab", { ctrlKey: true, code: "Tab" }), {}, "macos")?.id).toBe("tab.next");
    expect(commandFor(press("Tab", { ctrlKey: true, shiftKey: true, code: "Tab" }), {}, "macos")?.id).toBe("tab.previous");
  });

  it("never takes a bare key for a command", () => {
    expect(commandFor(press("k"), {}, "windows")).toBeNull();
    expect(commandFor(press("n", { shiftKey: true }), {}, "windows")).toBeNull();
  });

  it("lets the keymap replace a shortcut or take it off", () => {
    const keymap = { search: "Mod+P", "vault.lock": "" };
    expect(keysOf("search", keymap)).toBe("Mod+P");
    expect(keysOf("vault.lock", keymap)).toBeNull();
    expect(keysOf("note.new", keymap)).toBe("Mod+N");
    expect(commandFor(press("p", { ctrlKey: true }), keymap, "windows")?.id).toBe("search");
    expect(commandFor(press("k", { ctrlKey: true }), keymap, "windows")).toBeNull();
    expect(commandFor(press("l", { ctrlKey: true }), keymap, "windows")).toBeNull();
  });
});
