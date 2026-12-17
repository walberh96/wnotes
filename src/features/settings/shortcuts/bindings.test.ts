import { DEFAULT_APP_SETTINGS } from "../../../core/types";
import { COMMANDS, commandFor, keysOf } from "../../../shell/commands";
import { anyChanged, assign, CAPTURE, conflictOf, defaultOf, DEFAULTS, grouped, shown, stored, titleOf, type Keys } from "./bindings";

const app = (over: Partial<Keys> = {}): Keys => ({ ...DEFAULTS, ...over });

describe("the list of shortcuts", () => {
  it("has every command of the registry once, under a group", () => {
    const groups = grouped();
    const ids = groups.flatMap((g) => g.commands.map((c) => c.id));
    expect(ids.slice().sort()).toEqual(COMMANDS.map((c) => c.id).sort());
    expect(groups.every((g) => g.title && g.commands.length > 0)).toBe(true);
    expect(new Set(groups.map((g) => g.title)).size).toBe(groups.length);
  });

  it("reads a command's group from its id, and takes the registry's own when it has one", () => {
    const fake = (id: string, group?: string) => ({ ...COMMANDS[0], id, ...(group ? { group } : {}) });
    const groups = grouped([fake("note.new"), fake("go.all"), fake("search"), fake("view.toggle"), fake("tab.next"), fake("vault.lock"), fake("brand.new", "Mine")]);
    expect(groups.map((g) => [g.title, g.commands.map((c) => c.id)])).toEqual([
      ["Notes", ["note.new", "search"]],
      ["Go to", ["go.all"]],
      ["View", ["view.toggle"]],
      ["Tabs", ["tab.next"]],
      ["Window", ["vault.lock"]],
      ["Mine", ["brand.new"]],
    ]);
  });

  it("reads what is in force, and what the default is", () => {
    expect(stored("search", app())).toBe("Mod+K");
    expect(stored("search", app({ keymap: { search: "Mod+P" } }))).toBe("Mod+P");
    expect(stored("search", app({ keymap: { search: "" } }))).toBeNull();
    expect(stored(CAPTURE, app())).toBe("CommandOrControl+Shift+Space");
    expect(stored(CAPTURE, app({ captureShortcut: "" }))).toBeNull();
    expect(defaultOf("search")).toBe("Mod+K");
    expect(defaultOf(CAPTURE)).toBe(DEFAULT_APP_SETTINGS.captureShortcut);
    expect(shown(CAPTURE, stored(CAPTURE, app()))).toBe("Mod+Shift+Space");
    expect(titleOf("search")).toBe("Search notes and commands");
    expect(titleOf(CAPTURE)).toBe("Quick capture");
  });
});

describe("a shortcut someone already has", () => {
  it("is found among the other commands", () => {
    expect(conflictOf("note.new", "Mod+K", app(), "windows")).toBe("search");
    expect(conflictOf("search", "Mod+K", app(), "windows")).toBeNull();
    // a press no default of the registry is likely to take
    expect(conflictOf("note.new", "Mod+Alt+Shift+F9", app(), "windows")).toBeNull();
  });

  it("follows the keymap: an override takes a press, and frees the default", () => {
    const moved = app({ keymap: { search: "Mod+P" } });
    expect(conflictOf("note.new", "Mod+P", moved, "macos")).toBe("search");
    expect(conflictOf("note.new", "Mod+K", moved, "macos")).toBeNull();
    expect(conflictOf("note.new", "Mod+L", app({ keymap: { "vault.lock": "" } }), "macos")).toBeNull();
  });

  it("knows Mod and Ctrl are one key off macOS only", () => {
    expect(conflictOf("note.new", "Mod+Tab", app(), "windows")).toBe("tab.next");
    expect(conflictOf("note.new", "Mod+Tab", app(), "macos")).toBeNull();
    expect(conflictOf("note.new", "Ctrl+Tab", app(), "macos")).toBe("tab.next");
  });

  it("is found between a command and the system-wide capture, both ways", () => {
    expect(conflictOf("note.new", "Mod+Shift+Space", app(), "windows")).toBe(CAPTURE);
    expect(conflictOf(CAPTURE, "CommandOrControl+K", app(), "windows")).toBe("search");
    expect(conflictOf(CAPTURE, "CommandOrControl+Shift+Space", app(), "windows")).toBeNull();
    expect(conflictOf("note.new", "Mod+Shift+Space", app({ captureShortcut: "" }), "windows")).toBeNull();
  });
});

describe("giving a shortcut", () => {
  it("keeps in the keymap only what is not a default", () => {
    expect(assign(app(), "search", "Mod+P").keymap).toEqual({ search: "Mod+P" });
    expect(assign(app({ keymap: { search: "Mod+P" } }), "search", "Mod+K").keymap).toEqual({});
    expect(assign(app(), "search", null).keymap).toEqual({ search: "" });
  });

  it("takes it from who had it", () => {
    const next = assign(app(), "note.new", "Mod+K", "search");
    expect(next.keymap).toEqual({ "note.new": "Mod+K", search: "" });
    expect(keysOf("search", next.keymap)).toBeNull();
    expect(commandFor({ key: "k", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }, next.keymap, "windows")?.id).toBe("note.new");
  });

  it("stores the capture's as it is, and empty for none", () => {
    expect(assign(app(), CAPTURE, "Alt+F9")).toEqual({ keymap: {}, captureShortcut: "Alt+F9" });
    expect(assign(app(), CAPTURE, null).captureShortcut).toBe("");
    expect(assign(app(), "note.new", "Mod+Shift+Space", CAPTURE)).toEqual({ keymap: { "note.new": "Mod+Shift+Space" }, captureShortcut: "" });
    expect(assign(app(), CAPTURE, "CommandOrControl+K", "search")).toEqual({ keymap: { search: "" }, captureShortcut: "CommandOrControl+K" });
  });

  it("does not touch the settings it was given", () => {
    const before = app({ keymap: { search: "Mod+P" } });
    assign(before, "note.new", "Mod+J", "search");
    expect(before.keymap).toEqual({ search: "Mod+P" });
  });

  it("knows when anything was changed", () => {
    expect(anyChanged(app())).toBe(false);
    expect(anyChanged(app({ keymap: { search: "" } }))).toBe(true);
    expect(anyChanged(app({ captureShortcut: "" }))).toBe(true);
    expect(anyChanged(assign(assign(app(), "search", "Mod+P"), "search", "Mod+K"))).toBe(false);
  });
});
