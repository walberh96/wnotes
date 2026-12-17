import { beforeEach, describe, expect, it, vi } from "vitest";
import { setBackend, type Backend } from "./backend";
import { SAMPLE_PASSWORD, memory } from "./memory";
import { pendingForTest, useStore } from "./store";
import type { Note } from "./types";

const initial = useStore.getState();
let b: ReturnType<typeof memory>;
const store = () => useStore.getState();
const notes = () => Object.values(store().notes);
const titled = (title: string) => notes().find((n) => n.title === title)!;

/** Opens the sample vault "Studio". */
async function openStudio() {
  await store().boot();
  const studio = store().vaults.find((v) => v.name === "Studio")!;
  await store().openVault(studio.id, SAMPLE_PASSWORD);
}

beforeEach(() => {
  vi.useRealTimers();
  useStore.setState(initial, true);
  b = memory({ latency: 0 });
  setBackend(b);
});

describe("vaults", () => {
  it("boots to the list, opens with the password and closes", async () => {
    await store().boot();
    expect(store().status).toBe("home");
    expect(store().vaults.map((v) => v.name)).toEqual(["Journal", "Personal", "Studio"]);
    const studio = store().vaults.find((v) => v.name === "Studio")!;
    await expect(store().openVault(studio.id, "nope")).rejects.toMatchObject({ code: "wrong-password" });
    expect(store().status).toBe("home");
    await store().openVault(studio.id, SAMPLE_PASSWORD);
    expect(store().status).toBe("open");
    expect(titled("Rollback runbook")).toBeTruthy();
    await store().closeVault();
    expect(store().status).toBe("home");
    expect(notes()).toEqual([]);
  });

  it("shows a new vault's recovery key once", async () => {
    await store().boot();
    await store().createVault({ name: "Mine", password: "long enough", color: "sky", icon: null, dir: null });
    expect(store().recoveryKey).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){5}$/);
    store().dismissRecoveryKey();
    expect(store().recoveryKey).toBeNull();
  });
});

describe("saving", () => {
  it("writes an edit made while a save is in flight", async () => {
    await openStudio();
    const id = store().createNote({ title: "Race" });
    store().updateNote(id, { body: "first" });

    let release!: () => void;
    const written: string[] = [];
    const put = b.putNotes.bind(b);
    b.putNotes = async (list: Note[]) => {
      written.push(...list.filter((n) => n.id === id).map((n) => n.body));
      if (written.length === 1) await new Promise<void>((r) => (release = r));
      return put(list);
    };

    const saving = store().flush();
    await vi.waitFor(() => expect(written).toEqual(["first"]));
    expect(store().save).toBe("saving");
    store().updateNote(id, { body: "first AND SECOND" }); // typed mid-save
    release();
    await saving;

    expect(store().save).toBe("dirty"); // not "saved": the second edit still waits
    await store().flush();
    expect(written).toEqual(["first", "first AND SECOND"]);
    expect(store().save).toBe("idle");
  });

  it("keeps everything for the next try when a save fails, and refuses to close meanwhile", async () => {
    await openStudio();
    const id = store().createNote({ title: "Kept" });
    const put = b.putNotes.bind(b);
    b.putNotes = async () => {
      throw { code: "io", message: "The disk is full." };
    };
    await store().flush();
    expect(store().save).toBe("error");
    expect(store().saveError).toBe("The disk is full.");
    expect(pendingForTest().notes).toContain(id);
    await expect(store().closeVault()).rejects.toThrow(/could not be saved/);
    expect(store().status).toBe("open");

    b.putNotes = put;
    await store().retrySave();
    expect(store().save).toBe("idle");
    await store().closeVault();
    expect(store().status).toBe("home");
  });

  it("closes without saving when told to", async () => {
    await openStudio();
    store().createNote({ title: "Lost on purpose" });
    b.putNotes = async () => {
      throw { code: "io", message: "The disk is full." };
    };
    await store().flush();
    await store().closeVault({ discard: true });
    expect(store().status).toBe("home");
  });
});

describe("notes", () => {
  it("makes a note where the scope says", async () => {
    await openStudio();
    const atlas = Object.values(store().folders).find((f) => f.name === "Atlas")!;
    store().setScope({ kind: "folder", id: atlas.id });
    const inFolder = store().createNote();
    expect(store().notes[inFolder].folder).toBe(atlas.id);
    store().setScope({ kind: "tag", tag: "release" });
    const tagged = store().createNote();
    expect(store().notes[tagged].body).toBe("#release ");
  });

  it("moves `updated` only when the title or the body change", async () => {
    await openStudio();
    const plan = titled("Atlas 2.0 release plan");
    store().moveNotes([plan.id], null);
    store().updateNote(plan.id, { pinned: false });
    expect(store().notes[plan.id].updated).toBe(plan.updated);
    store().updateNote(plan.id, { body: `${plan.body}\nmore` });
    expect(store().notes[plan.id].updated).toBeGreaterThan(plan.updated);
  });

  it("renaming a note points the links of the others at it, without touching their dates", async () => {
    await openStudio();
    const runbook = titled("Rollback runbook");
    const plan = titled("Atlas 2.0 release plan");
    store().renameNote(runbook.id, "Runbook");
    expect(store().notes[plan.id].body).toContain("[[Runbook]]");
    expect(store().notes[plan.id].updated).toBe(plan.updated);
  });

  it("trashes, restores and purges", async () => {
    await openStudio();
    const plan = titled("Atlas 2.0 release plan");
    store().openNote(plan.id);
    store().trashNotes([plan.id]);
    expect(store().notes[plan.id].deleted).not.toBeNull();
    expect(store().active).toBeNull();
    store().restoreNotes([plan.id]);
    expect(store().notes[plan.id].deleted).toBeNull();
    store().purgeNotes([plan.id]);
    expect(store().notes[plan.id]).toBeUndefined();
    await store().flush();
    await store().closeVault();
    const studio = store().vaults.find((v) => v.name === "Studio")!;
    await store().openVault(studio.id, SAMPLE_PASSWORD);
    expect(titled("Atlas 2.0 release plan")).toBeUndefined();
  });

  it("opens a link's note, making it when it does not exist", async () => {
    await openStudio();
    const before = notes().length;
    const id = store().openByTitle("Incident note");
    expect(notes()).toHaveLength(before + 1);
    expect(store().active).toBe(id);
    expect(store().openByTitle("incident NOTE")).toBe(id);
    expect(notes()).toHaveLength(before + 1);
  });

  it("opens the day's note once", async () => {
    await openStudio();
    const id = store().openDaily("2026-12-17");
    expect(store().notes[id]).toMatchObject({ daily: "2026-12-17", title: "Thu, Dec 17, 2026" });
    expect(store().openDaily("2026-12-17")).toBe(id);
  });

  it("fills a template's date, time and title when a note is made from it", async () => {
    await openStudio();
    const template = store().createNote({ title: "Standup {{date}}", body: "# {{title}}\n{{weekday}} at {{ time }}\n{{unknown}}", template: true });
    const id = store().noteFromTemplate(template);
    const made = store().notes[id];
    expect(made.template).toBe(false);
    expect(made.title).toMatch(/^Standup \d{4}-\d{2}-\d{2}$/);
    expect(made.body).toMatch(new RegExp(`^# ${made.title}\\n[A-Z][a-z]+day at \\d{2}:\\d{2}\\n\\{\\{unknown\\}\\}$`));
    store().setVaultSettings({ dailyTemplate: template });
    const dayId = store().openDaily("2026-12-25");
    const day = store().notes[dayId];
    expect(day.body.startsWith("# Fri, Dec 25, 2026\nFriday at ")).toBe(true);
  });

  it("changes a task from outside the editor", async () => {
    await openStudio();
    const plan = titled("Atlas 2.0 release plan");
    const line = plan.body.split("\n").findIndex((l) => l.includes("Write the rollback runbook"));
    store().setTask(plan.id, line, "done");
    expect(store().notes[plan.id].body.split("\n")[line]).toMatch(/^- \[x\] Write the rollback runbook/);
  });
});

describe("quick capture", () => {
  it("waits for a vault, then lands in the inbox", async () => {
    await store().boot();
    store().capture("Call the bank\nabout the card");
    expect(notes()).toEqual([]);
    const studio = store().vaults.find((v) => v.name === "Studio")!;
    await store().openVault(studio.id, SAMPLE_PASSWORD);
    const note = titled("Call the bank");
    expect(note.body).toBe("about the card");
    expect(store().folders[note.folder!].name).toBe("Inbox");
    expect(store().settings.inbox).toBe(note.folder);
  });
});

describe("folders", () => {
  it("deleting a folder keeps its notes, or trashes them when asked", async () => {
    await openStudio();
    const folder = (name: string) => Object.values(store().folders).find((f) => f.name === name)!;
    const plan = titled("Atlas 2.0 release plan");
    store().deleteFolder(folder("Projects").id, "keep");
    expect(folder("Atlas")).toBeUndefined();
    expect(store().notes[plan.id]).toMatchObject({ folder: null, deleted: null });
    const list = titled("Reading list");
    store().deleteFolder(folder("Reading").id, "trash");
    expect(store().notes[list.id].deleted).not.toBeNull();
  });

  it("reorders and nests, and never puts a folder inside itself", async () => {
    await openStudio();
    const folder = (name: string) => Object.values(store().folders).find((f) => f.name === name)!;
    store().moveFolder(folder("Ideas").id, null, 0);
    const roots = Object.values(store().folders).filter((f) => f.parent === null).sort((a, b) => a.order - b.order);
    expect(roots.map((f) => f.name)).toEqual(["Ideas", "Projects", "Meetings", "Reading"]);
    store().moveFolder(folder("Meetings").id, folder("Atlas").id, 0);
    expect(folder("Meetings").parent).toBe(folder("Atlas").id);
    store().moveFolder(folder("Projects").id, folder("Meetings").id, 0);
    expect(folder("Projects").parent).toBeNull();
  });
});

describe("tabs", () => {
  it("opens here, in a tab and beside, and closes back to the board", async () => {
    await openStudio();
    const [a, c, d] = [titled("Atlas 2.0 release plan").id, titled("Rollback runbook").id, titled("Reading list").id];
    store().openNote(a);
    store().openNote(c);
    expect(store().tabs).toEqual([c]); // "here" replaces the tab in front
    store().openNote(a, "tab");
    expect(store().tabs).toEqual([c, a]);
    store().openNote(d, "split");
    expect(store()).toMatchObject({ active: a, split: d });
    store().closeNote(d);
    expect(store().split).toBeNull();
    store().closeNote();
    expect(store()).toMatchObject({ tabs: [c], active: c });
    store().closeNote();
    expect(store()).toMatchObject({ tabs: [], active: null });
  });
});

describe("revisions", () => {
  it("keeps the revision a save answers and sends it back as the next save's base", async () => {
    await openStudio();
    const id = store().createNote({ title: "Rev" });
    await store().flush();
    const first = store().notes[id].rev;
    expect(first).toBeTruthy();
    expect(store().save).toBe("idle"); // taking the revision is not an edit

    const sent: (string | undefined)[] = [];
    const put = b.putNotes.bind(b);
    b.putNotes = async (list: Note[]) => {
      sent.push(...list.filter((n) => n.id === id).map((n) => n.rev));
      return put(list);
    };
    store().updateNote(id, { body: "more" });
    await store().flush();
    expect(sent).toEqual([first]);
    expect(store().notes[id].rev).not.toBe(first);
    const twin = store().duplicateNote(id);
    expect(store().notes[twin].rev).toBeUndefined();
  });

  it("takes in the copies a save made of edits it had not seen", async () => {
    await openStudio();
    const plan = titled("Atlas 2.0 release plan");
    const put = b.putNotes.bind(b);
    b.putNotes = async (list: Note[]) => {
      const saved = await put(list);
      return { ...saved, conflicts: [{ ...plan, id: "copy-1", title: "Atlas 2.0 release plan (conflict)" }] };
    };
    store().updateNote(plan.id, { body: "mine" });
    await store().flush();
    expect(store().notes["copy-1"].title).toBe("Atlas 2.0 release plan (conflict)");
    expect(store().save).toBe("idle");
  });
});

describe("what the core decides by itself", () => {
  it("goes back to the vaults with the reason when the core closes the vault", async () => {
    let close!: (reason: string) => void;
    b.onClosed = (listener) => {
      close = listener;
      return () => {};
    };
    await openStudio();
    store().createNote({ title: "Unwritten" });
    close("The vault's password was changed on another computer.");
    expect(store()).toMatchObject({ status: "home", closedReason: "The vault's password was changed on another computer." });
    expect(notes()).toEqual([]);
    store().dismissClosed();
    expect(store().closedReason).toBeNull();
  });

  it("writes what is pending before it lets the app quit", async () => {
    let ask!: () => void;
    b.onQuitRequested = (listener) => {
      ask = listener;
      return () => {};
    };
    const quit = vi.fn(async () => {});
    b.quit = quit;
    await openStudio();
    const id = store().createNote({ title: "Last words" });
    ask();
    await vi.waitFor(() => expect(quit).toHaveBeenCalled());
    await store().closeVault();
    const studio = store().vaults.find((v) => v.name === "Studio")!;
    await store().openVault(studio.id, SAMPLE_PASSWORD);
    expect(store().notes[id].title).toBe("Last words");
  });
});

describe("settings", () => {
  it("puts a setting back when the core refuses it", async () => {
    await store().boot();
    b.setSettings = async () => {
      throw { code: "invalid", message: "Not that." };
    };
    await expect(store().setAppSettings({ editorSize: 20 })).rejects.toMatchObject({ code: "invalid" });
    expect(store().app.editorSize).toBe(16);
  });
});

describe("another computer's changes", () => {
  it("replace a note, unless it has edits that are not written yet", async () => {
    await openStudio();
    const plan = titled("Atlas 2.0 release plan");
    const runbook = titled("Rollback runbook");
    store().openNote(runbook.id);
    store().updateNote(plan.id, { body: "mine, unwritten" });
    (b as Backend & { remote: (typeof b)["remote"] }).remote({
      notes: [
        { ...plan, body: "theirs" },
        { ...runbook, body: "theirs too" },
      ],
    });
    expect(store().notes[plan.id].body).toBe("mine, unwritten");
    expect(store().notes[runbook.id].body).toBe("theirs too");
    expect(store().remote.ids).toEqual([runbook.id]);
  });
});
