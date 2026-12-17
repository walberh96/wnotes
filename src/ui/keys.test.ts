import { formatKeys, matchKeys, parseKeys, type KeyPress } from "./keys";

const press = (key: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe("shortcuts", () => {
  it("reads the parts of a shortcut", () => {
    expect(parseKeys("Mod+Shift+N")).toEqual({ mod: true, ctrl: false, shift: true, alt: false, key: "n" });
    expect(parseKeys("Ctrl+Tab").ctrl).toBe(true);
    expect(parseKeys("Mod+\\").key).toBe("\\");
  });

  it("takes Mod as the command key on macOS and as Ctrl elsewhere", () => {
    expect(matchKeys(press("k", { metaKey: true }), "Mod+K", "macos")).toBe(true);
    expect(matchKeys(press("k", { ctrlKey: true }), "Mod+K", "macos")).toBe(false);
    expect(matchKeys(press("k", { ctrlKey: true }), "Mod+K", "windows")).toBe(true);
    expect(matchKeys(press("k", { metaKey: true }), "Mod+K", "linux")).toBe(false);
    expect(matchKeys(press("k", { metaKey: true }), "Mod+K", "browser")).toBe(true);
    expect(matchKeys(press("k", { ctrlKey: true }), "Mod+K", "browser")).toBe(true);
  });

  it("wants exactly the modifiers named", () => {
    expect(matchKeys(press("k"), "Mod+K", "windows")).toBe(false);
    expect(matchKeys(press("K", { ctrlKey: true, shiftKey: true }), "Mod+K", "windows")).toBe(false);
    expect(matchKeys(press("N", { ctrlKey: true, shiftKey: true }), "Mod+Shift+N", "windows")).toBe(true);
    expect(matchKeys(press("k", { ctrlKey: true, altKey: true }), "Mod+K", "windows")).toBe(false);
  });

  it("names a key by its place when Shift or Alt changed its character", () => {
    expect(matchKeys(press("|", { ctrlKey: true, shiftKey: true, code: "Backslash" }), "Mod+Shift+\\", "linux")).toBe(true);
    expect(matchKeys(press("\\", { ctrlKey: true, code: "Backslash" }), "Mod+\\", "linux")).toBe(true);
    expect(matchKeys(press(".", { metaKey: true, code: "Period" }), "Mod+.", "macos")).toBe(true);
    expect(matchKeys(press("Tab", { ctrlKey: true, code: "Tab" }), "Ctrl+Tab", "macos")).toBe(true);
    expect(matchKeys(press("Tab", { ctrlKey: true, shiftKey: true, code: "Tab" }), "Ctrl+Tab", "macos")).toBe(false);
  });

  it("shows ⌘ on macOS and Ctrl elsewhere", () => {
    expect(formatKeys("Mod+K", "macos")).toBe("⌘K");
    expect(formatKeys("Mod+Shift+N", "macos")).toBe("⇧⌘N");
    expect(formatKeys("Mod+K", "windows")).toBe("Ctrl K");
    expect(formatKeys("Mod+Shift+N", "linux")).toBe("Ctrl Shift N");
    expect(formatKeys("Mod+K", "browser")).toBe("Ctrl K");
    expect(formatKeys("Escape", "windows")).toBe("Esc");
    expect(formatKeys("Mod+Enter", "macos")).toBe("⌘↵");
    expect(formatKeys("Ctrl+Tab", "macos")).toBe("⌃Tab");
  });
});
