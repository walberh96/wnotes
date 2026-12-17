/**
 * The open vault's records, what is on screen, and the writing of changes.
 *
 * A changed record is marked and written a moment later, one record at a time, never the whole
 * vault. A record that changes again while its write is in flight is still marked when the
 * write returns, so no keystroke is ever counted as saved without having been written.
 */
import { create } from "zustand";
import { backend, type Backend } from "./backend";
import { moveTask, renameLinks, setTaskDue, setTaskState, sinkDone, type TaskState } from "./markdown";
import { dailyNote, dayOf, descendantIds, findByTitle, parsed, type Scope } from "./select";
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_VAULT_SETTINGS,
  errorText,
  type AppSettings,
  type Attachment,
  type Changes,
  type Folder,
  type Hue,
  type Id,
  type Note,
  type Opened,
  type VaultEntry,
  type VaultSettings,
} from "./types";

export type Status = "booting" | "home" | "open";
/** The board or list of notes, or one of the screens that are not a list of notes. */
export type Screen = "notes" | "tasks" | "calendar" | "map";
export type SaveState = "idle" | "dirty" | "saving" | "error";
export type Where = "here" | "tab" | "split";

const SAVE_AFTER_MS = 600;

export const newId = (): Id => crypto.randomUUID();

interface State {
  status: Status;
  bootError: string | null;
  platform: Backend["platform"];
  vaults: VaultEntry[];
  current: VaultEntry | null;
  /** A recovery key to show once; the screen that shows it calls `dismissRecoveryKey`. */
  recoveryKey: string | null;

  notes: Record<Id, Note>;
  folders: Record<Id, Folder>;
  attachments: Record<Id, Attachment>;
  settings: VaultSettings;
  app: AppSettings;

  screen: Screen;
  scope: Scope;
  query: string;
  /** The notes open as tabs, in order. */
  tabs: Id[];
  /** The note in front; `null` when the board is. */
  active: Id | null;
  /** The note beside it, when the editor is split. */
  split: Id | null;
  /** Notes selected on the board or list. */
  selected: Id[];
  focus: boolean;
  save: SaveState;
  saveError: string | null;
  /** What the core found on disk that the person must be told (a log cut back, or gone). */
  warnings: string[];
  /** Why the core closed the vault by itself, until it is read. */
  closedReason: string | null;
  /** What another computer just changed: the open notes among them (the editor takes their new
   *  text), and how many records in all. */
  remote: { ids: Id[]; count: number; at: number };

  boot(): Promise<void>;
  refreshVaults(): Promise<void>;
  createVault(input: { name: string; password: string | null; color: Hue; icon: string | null; dir: string | null }): Promise<void>;
  openVault(id: Id, password: string | null): Promise<void>;
  openWithRecoveryKey(id: Id, recoveryKey: string, newPassword: string): Promise<void>;
  /** Writes what is pending and closes. With a failed save it refuses, unless `discard`. */
  closeVault(options?: { discard?: boolean }): Promise<void>;
  describeVault(id: Id, patch: { name?: string; color?: Hue; icon?: string | null }): Promise<void>;
  deleteVault(id: Id): Promise<void>;
  forgetVault(id: Id): Promise<void>;
  addVault(dir: string): Promise<void>;
  moveVault(id: Id, dir: string): Promise<void>;
  setPassword(current: string | null, next: string | null): Promise<void>;
  newRecoveryKey(password: string): Promise<void>;
  dismissRecoveryKey(): void;
  dismissWarnings(): void;
  dismissClosed(): void;

  /** Makes a note where the scope says (its folder, its tag) and opens it. */
  createNote(init?: Partial<Note>): Id;
  /** `updated` moves only when the title or the body change. */
  updateNote(id: Id, patch: Partial<Note>): void;
  /** Sets the title and points the other notes' links at it. Call it when the title is
   *  committed (blur, Enter), not on every key. */
  renameNote(id: Id, title: string): void;
  duplicateNote(id: Id): Id;
  moveNotes(ids: Id[], folder: Id | null): void;
  trashNotes(ids: Id[]): void;
  restoreNotes(ids: Id[]): void;
  /** Gone for good. */
  purgeNotes(ids: Id[]): void;
  /** A new note from a template's body. */
  noteFromTemplate(template: Id): Id;
  /** Opens the day's note, making it from the daily template the first time. */
  openDaily(day?: string): Id;
  /** A quick capture: a note in the inbox. Kept until a vault is open. */
  capture(text: string): void;
  /** Adds records that come from outside (an import, a shared file) as they are. */
  addRecords(records: { folders?: Folder[]; notes: Note[] }): void;
  /** Opens the note with that title, making it when there is none. */
  openByTitle(title: string, where?: Where): Id;
  /** Puts an older version's title and body back; the current text becomes history. */
  restoreVersion(version: Note): void;

  setTask(note: Id, line: number, state: TaskState): void;
  setDue(note: Id, line: number, due: string | null): void;
  moveTask(note: Id, from: number, to: number): void;
  sinkDone(note: Id): void;

  /** Stores the file in the vault; resolves with what goes in the Markdown link. */
  attach(file: File): Promise<string>;
  attachmentUrl(url: string): string;

  createFolder(name: string, parent: Id | null, color?: Hue | null): Id;
  updateFolder(id: Id, patch: Partial<Folder>): void;
  /** Under `parent`, at `index` among its folders. Refuses to put a folder inside itself. */
  moveFolder(id: Id, parent: Id | null, index: number): void;
  /** With its subfolders. Their notes lose their folder (`keep`) or go to the trash. */
  deleteFolder(id: Id, notes: "keep" | "trash"): void;

  setVaultSettings(patch: Partial<VaultSettings>): void;
  setAppSettings(patch: Partial<AppSettings>): Promise<void>;

  setScreen(screen: Screen): void;
  setScope(scope: Scope): void;
  setQuery(query: string): void;
  openNote(id: Id, where?: Where): void;
  /** Closes that tab, or the one in front. */
  closeNote(id?: Id): void;
  /** The board in front, tabs kept. */
  showBoard(): void;
  select(ids: Id[]): void;
  setFocus(on: boolean): void;

  /** Writes what is pending now. */
  flush(): Promise<void>;
  retrySave(): Promise<void>;
}

/* ── what waits to be written ─────────────────────────────────────────────── */

const pending = {
  notes: new Set<Id>(),
  folders: new Set<Id>(),
  removedFolders: new Set<Id>(),
  purged: new Set<Id>(),
  settings: false,
};
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null;
let captures: string[] = [];
let unsubscribe: (() => void)[] = [];
/** The backend once `boot` has made it: `attachmentUrl` cannot wait for a promise. */
let made: Backend | null = null;

const hasPending = () =>
  pending.notes.size + pending.folders.size + pending.removedFolders.size + pending.purged.size > 0 || pending.settings;

function forget() {
  clearTimeout(timer);
  pending.notes.clear();
  pending.folders.clear();
  pending.removedFolders.clear();
  pending.purged.clear();
  pending.settings = false;
}

/** Everything that belongs to one open vault. */
const closed = {
  current: null as VaultEntry | null,
  notes: {} as Record<Id, Note>,
  folders: {} as Record<Id, Folder>,
  attachments: {} as Record<Id, Attachment>,
  settings: DEFAULT_VAULT_SETTINGS,
  screen: "notes" as Screen,
  scope: { kind: "all" } as Scope,
  query: "",
  tabs: [] as Id[],
  active: null as Id | null,
  split: null as Id | null,
  selected: [] as Id[],
  focus: false,
  save: "idle" as SaveState,
  saveError: null as string | null,
  warnings: [] as string[],
  remote: { ids: [] as Id[], count: 0, at: 0 },
};

const byId = <T extends { id: Id }>(list: T[]): Record<Id, T> => Object.fromEntries(list.map((x) => [x.id, x]));

/** In a template, `{{date}}`, `{{time}}`, `{{weekday}}` and `{{title}}` become the moment's. */
export function fillTemplate(text: string, at: number, title = ""): string {
  const d = new Date(at);
  const values: Record<string, string> = {
    date: dayOf(at),
    time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`,
    weekday: new Intl.DateTimeFormat("en", { weekday: "long" }).format(d),
    title,
  };
  return text.replace(/\{\{\s*(date|time|weekday|title)\s*\}\}/g, (_, key: string) => values[key]);
}

const dayTitle = (day: string) =>
  new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(
    new Date(`${day}T12:00:00`),
  );

export const useStore = create<State>((set, get) => {
  const mark = (kind: "notes" | "folders" | "removedFolders" | "purged", ids: Id[]) => {
    ids.forEach((id) => pending[kind].add(id));
    changed();
  };
  const changed = () => {
    if (get().save !== "error") set({ save: "dirty" });
    clearTimeout(timer);
    timer = setTimeout(() => void get().flush(), SAVE_AFTER_MS);
  };

  const putNotes = (next: Note[]) => {
    if (!next.length) return;
    set((s) => ({ notes: { ...s.notes, ...byId(next) } }));
    mark("notes", next.map((n) => n.id));
  };

  const enter = (o: Opened) => {
    forget();
    set({
      ...closed,
      status: "open",
      current: o.entry,
      recoveryKey: o.recoveryKey,
      warnings: o.warnings ?? [],
      closedReason: null,
      notes: byId(o.state.notes),
      folders: byId(o.state.folders),
      attachments: byId(o.state.attachments),
      settings: { ...DEFAULT_VAULT_SETTINGS, ...o.state.settings },
      vaults: get().vaults.some((v) => v.id === o.entry.id)
        ? get().vaults.map((v) => (v.id === o.entry.id ? o.entry : v))
        : [...get().vaults, o.entry],
    });
    void get().setAppSettings({ lastVault: o.entry.id }).catch(() => {});
    const waiting = captures;
    captures = [];
    waiting.forEach((text) => get().capture(text));
  };

  const apply = (c: Changes) => {
    const s = get();
    if (s.status !== "open") return;
    // a note with unwritten edits here keeps them: its next write is the newer revision
    const incoming = c.notes.filter((n) => !pending.notes.has(n.id));
    const notes = { ...s.notes, ...byId(incoming) };
    c.purgedNotes.forEach((id) => delete notes[id]);
    const folders = { ...s.folders, ...byId(c.folders.filter((f) => !pending.folders.has(f.id))) };
    c.removedFolders.forEach((id) => delete folders[id]);
    const gone = new Set(c.purgedNotes);
    const tabs = s.tabs.filter((id) => !gone.has(id));
    set({
      notes,
      folders,
      attachments: { ...s.attachments, ...byId(c.attachments) },
      settings: c.settings && !pending.settings ? { ...DEFAULT_VAULT_SETTINGS, ...c.settings } : s.settings,
      tabs,
      active: s.active && gone.has(s.active) ? (tabs[0] ?? null) : s.active,
      split: s.split && gone.has(s.split) ? null : s.split,
      selected: s.selected.filter((id) => !gone.has(id)),
      warnings: c.warnings?.length ? [...s.warnings, ...c.warnings] : s.warnings,
      remote: {
        ids: incoming.map((n) => n.id).filter((id) => id === s.active || id === s.split),
        count: incoming.length + c.folders.length + c.purgedNotes.length + c.removedFolders.length,
        at: Date.now(),
      },
    });
  };

  const editBody = (id: Id, edit: (body: string) => string) => {
    const note = get().notes[id];
    if (!note) return;
    const body = edit(note.body);
    if (body !== note.body) get().updateNote(id, { body });
  };

  return {
    status: "booting",
    bootError: null,
    platform: "browser",
    vaults: [],
    recoveryKey: null,
    closedReason: null,
    app: DEFAULT_APP_SETTINGS,
    ...closed,

    boot: async () => {
      try {
        const b = await backend();
        made = b;
        unsubscribe.forEach((off) => off());
        unsubscribe = [
          b.onChanged(apply),
          b.onCapture((text) => get().capture(text)),
          // the core closed the vault itself: nothing is written, the person is told why
          b.onClosed((reason) => {
            forget();
            set({ ...closed, status: "home", recoveryKey: null, closedReason: reason });
            void get().refreshVaults().catch(() => {});
          }),
          b.onDescribed((entry) =>
            set((s) => ({
              vaults: s.vaults.map((v) => (v.id === entry.id ? entry : v)),
              current: s.current?.id === entry.id ? entry : s.current,
            })),
          ),
          // write what is pending, then let the app go; with a failed save the core's own
          // three seconds decide
          b.onQuitRequested(() => {
            void get()
              .flush()
              .then(() => (get().save === "error" ? undefined : b.quit()))
              .catch(() => {});
          }),
        ];
        const [app, vaults] = await Promise.all([b.getSettings(), b.listVaults()]);
        set({ status: "home", platform: b.platform, app: { ...DEFAULT_APP_SETTINGS, ...app }, vaults, bootError: null });
        // an unprotected vault that was open last time opens again by itself
        const last = vaults.find((v) => v.id === app.lastVault);
        if (last && !last.protected && last.status === "ok") await get().openVault(last.id, null).catch(() => {});
      } catch (e) {
        set({ status: "home", bootError: errorText(e) });
      }
    },

    refreshVaults: async () => set({ vaults: await (await backend()).listVaults() }),

    createVault: async (input) => {
      await get().closeVault();
      enter(await (await backend()).createVault(input));
    },

    openVault: async (id, password) => {
      await get().closeVault();
      enter(await (await backend()).openVault(id, password));
    },

    openWithRecoveryKey: async (id, recoveryKey, newPassword) => {
      await get().closeVault();
      enter(await (await backend()).openWithRecoveryKey(id, recoveryKey, newPassword));
    },

    closeVault: async (options) => {
      if (get().status !== "open") return;
      if (!options?.discard) {
        await get().flush();
        if (get().save === "error") {
          throw new Error("Your latest changes could not be saved, so the vault stays open.");
        }
      }
      forget();
      await (await backend()).closeVault();
      set({ ...closed, status: "home", recoveryKey: null });
    },

    describeVault: async (id, patch) => {
      const entry = await (await backend()).describeVault(id, patch);
      set((s) => ({
        vaults: s.vaults.map((v) => (v.id === id ? entry : v)),
        current: s.current?.id === id ? entry : s.current,
      }));
    },

    deleteVault: async (id) => {
      if (get().current?.id === id) {
        forget();
        set({ ...closed, status: "home", recoveryKey: null });
      }
      await (await backend()).deleteVault(id);
      await get().refreshVaults();
    },

    forgetVault: async (id) => {
      if (get().current?.id === id) await get().closeVault();
      await (await backend()).forgetVault(id);
      await get().refreshVaults();
    },

    addVault: async (dir) => {
      await (await backend()).addVault(dir);
      await get().refreshVaults();
    },

    moveVault: async (id, dir) => {
      if (get().current?.id === id) await get().closeVault();
      await (await backend()).moveVault(id, dir);
      await get().refreshVaults();
    },

    setPassword: async (current, next) => {
      await get().flush();
      if (get().save === "error") throw new Error("Your latest changes could not be saved, so the password was not changed.");
      const { entry, recoveryKey } = await (await backend()).setPassword(current, next);
      set((s) => ({ current: entry, recoveryKey, vaults: s.vaults.map((v) => (v.id === entry.id ? entry : v)) }));
    },

    newRecoveryKey: async (password) => set({ recoveryKey: await (await backend()).newRecoveryKey(password) }),

    dismissRecoveryKey: () => set({ recoveryKey: null }),
    dismissWarnings: () => set({ warnings: [] }),
    dismissClosed: () => set({ closedReason: null }),

    createNote: (init = {}) => {
      const { scope } = get();
      const now = Date.now();
      const note: Note = {
        id: newId(),
        folder: scope.kind === "folder" ? scope.id : null,
        title: "",
        body: scope.kind === "tag" ? `#${scope.tag} ` : "",
        icon: null,
        color: null,
        pinned: scope.kind === "pinned",
        archived: false,
        template: scope.kind === "templates",
        daily: null,
        created: now,
        updated: now,
        deleted: null,
        ...init,
      };
      putNotes([note]);
      get().openNote(note.id);
      return note.id;
    },

    updateNote: (id, patch) => {
      const before = get().notes[id];
      if (!before) return;
      const next = { ...before, ...patch, id };
      if (next.title !== before.title || next.body !== before.body) next.updated = patch.updated ?? Date.now();
      putNotes([next]);
    },

    renameNote: (id, title) => {
      const s = get();
      const before = s.notes[id];
      if (!before || before.title === title) return;
      const all = Object.values(s.notes);
      // links follow the note only when its old title named it alone
      const alone = before.title.trim() && !all.some((n) => n.id !== id && findByTitle([n], before.title));
      const linking = alone && title.trim()
        ? all.filter((n) => n.id !== id && parsed(n).links.some((t) => t.trim().toLowerCase() === before.title.trim().toLowerCase()))
        : [];
      putNotes([
        { ...before, title, updated: Date.now() },
        ...linking.map((n) => ({ ...n, body: renameLinks(n.body, before.title, title) })),
      ]);
    },

    duplicateNote: (id) => {
      const source = get().notes[id];
      if (!source) return id;
      const now = Date.now();
      // a new note: it stands at no revision yet
      const copy: Note = { ...source, id: newId(), title: `${source.title || "Untitled"} copy`, pinned: false, daily: null, created: now, updated: now, rev: undefined };
      putNotes([copy]);
      return copy.id;
    },

    moveNotes: (ids, folder) => {
      const s = get();
      putNotes(ids.flatMap((id) => (s.notes[id] && s.notes[id].folder !== folder ? [{ ...s.notes[id], folder }] : [])));
    },

    trashNotes: (ids) => {
      const s = get();
      const now = Date.now();
      const gone = new Set(ids);
      putNotes(ids.flatMap((id) => (s.notes[id] && s.notes[id].deleted === null ? [{ ...s.notes[id], deleted: now, pinned: false }] : [])));
      const tabs = s.tabs.filter((id) => !gone.has(id));
      set({
        tabs,
        active: s.active && gone.has(s.active) ? null : s.active,
        split: s.split && gone.has(s.split) ? null : s.split,
        selected: s.selected.filter((id) => !gone.has(id)),
      });
    },

    restoreNotes: (ids) => {
      const s = get();
      putNotes(
        ids.flatMap((id) => {
          const n = s.notes[id];
          if (!n || n.deleted === null) return [];
          // its folder may have been deleted meanwhile
          return [{ ...n, deleted: null, folder: n.folder && s.folders[n.folder] ? n.folder : null }];
        }),
      );
    },

    purgeNotes: (ids) => {
      const s = get();
      const notes = { ...s.notes };
      const gone = new Set(ids);
      ids.forEach((id) => {
        delete notes[id];
        pending.notes.delete(id);
      });
      const tabs = s.tabs.filter((id) => !gone.has(id));
      set({
        notes,
        tabs,
        active: s.active && gone.has(s.active) ? null : s.active,
        split: s.split && gone.has(s.split) ? null : s.split,
        selected: s.selected.filter((id) => !gone.has(id)),
      });
      mark("purged", ids);
    },

    noteFromTemplate: (template) => {
      const t = get().notes[template];
      if (!t) return get().createNote();
      const now = Date.now();
      const title = fillTemplate(t.title, now);
      return get().createNote({ title, body: fillTemplate(t.body, now, title), icon: t.icon, color: t.color, template: false });
    },

    openDaily: (day = dayOf(Date.now())) => {
      const s = get();
      const existing = dailyNote(Object.values(s.notes), day);
      if (existing) {
        get().openNote(existing.id);
        return existing.id;
      }
      // a template that was trashed, or is no longer one, is not used
      const chosen = s.settings.dailyTemplate ? s.notes[s.settings.dailyTemplate] : undefined;
      const template = chosen?.template && chosen.deleted === null ? chosen : undefined;
      const title = dayTitle(day);
      return get().createNote({
        title,
        daily: day,
        folder: s.settings.dailyFolder && s.folders[s.settings.dailyFolder] ? s.settings.dailyFolder : null,
        // the day's own date, at the time it is now
        body: template ? fillTemplate(template.body, new Date(`${day}T${new Date().toTimeString().slice(0, 8)}`).getTime(), title) : "",
        pinned: false,
        template: false,
      });
    },

    capture: (text) => {
      const body = text.trim();
      if (!body) return;
      if (get().status !== "open") {
        captures.push(body);
        return;
      }
      let inbox = get().settings.inbox;
      if (!inbox || !get().folders[inbox]) {
        inbox = get().createFolder("Inbox", null, "slate");
        get().setVaultSettings({ inbox });
      }
      const [first, ...rest] = body.split("\n");
      const now = Date.now();
      putNotes([
        {
          id: newId(),
          folder: inbox,
          title: first.slice(0, 80),
          body: first.length > 80 ? body : rest.join("\n").trim(),
          icon: null,
          color: null,
          pinned: false,
          archived: false,
          template: false,
          daily: null,
          created: now,
          updated: now,
          deleted: null,
        },
      ]);
    },

    addRecords: ({ folders = [], notes }) => {
      if (folders.length) {
        set((s) => ({ folders: { ...s.folders, ...byId(folders) } }));
        mark("folders", folders.map((f) => f.id));
      }
      putNotes(notes);
    },

    openByTitle: (title, where = "here") => {
      const found = findByTitle(Object.values(get().notes), title);
      if (found) {
        get().openNote(found.id, where);
        return found.id;
      }
      const from = get().active ? get().notes[get().active!] : undefined;
      const id = get().createNote({ title: title.trim(), folder: from?.folder ?? null, body: "", pinned: false, template: false });
      if (where !== "here") get().openNote(id, where);
      return id;
    },

    restoreVersion: (version) => get().updateNote(version.id, { title: version.title, body: version.body }),

    setTask: (note, line, state) => editBody(note, (b) => setTaskState(b, line, state)),
    setDue: (note, line, due) => editBody(note, (b) => setTaskDue(b, line, due)),
    moveTask: (note, from, to) => editBody(note, (b) => moveTask(b, from, to)),
    sinkDone: (note) => editBody(note, sinkDone),

    attach: async (file) => {
      const meta = await (await backend()).addAttachment(
        file.name || "attachment",
        file.type || "application/octet-stream",
        new Uint8Array(await file.arrayBuffer()),
      );
      set((s) => ({ attachments: { ...s.attachments, [meta.id]: meta } }));
      return `wn-blob:${meta.id}`;
    },

    attachmentUrl: (url) => {
      const id = /^wn-blob:(.+)$/.exec(url)?.[1];
      return id ? (made?.attachmentUrl(id) ?? "") : url;
    },

    createFolder: (name, parent, color = null) => {
      const s = get();
      const siblings = Object.values(s.folders).filter((f) => f.parent === parent);
      const folder: Folder = {
        id: newId(),
        name: name.trim(),
        parent,
        order: siblings.length ? Math.max(...siblings.map((f) => f.order)) + 1 : 0,
        icon: null,
        color,
      };
      set({ folders: { ...s.folders, [folder.id]: folder } });
      mark("folders", [folder.id]);
      return folder.id;
    },

    updateFolder: (id, patch) => {
      const before = get().folders[id];
      if (!before) return;
      set((s) => ({ folders: { ...s.folders, [id]: { ...before, ...patch, id } } }));
      mark("folders", [id]);
    },

    moveFolder: (id, parent, index) => {
      const s = get();
      const all = Object.values(s.folders);
      if (!s.folders[id] || (parent !== null && descendantIds(all, id).includes(parent))) return;
      const siblings = all
        .filter((f) => f.parent === parent && f.id !== id)
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
      siblings.splice(Math.max(0, Math.min(index, siblings.length)), 0, s.folders[id]);
      const next = siblings.map((f, order) => ({ ...f, parent, order }));
      const moved = next.filter((f) => f.order !== s.folders[f.id].order || f.parent !== s.folders[f.id].parent);
      set({ folders: { ...s.folders, ...byId(moved) } });
      mark("folders", moved.map((f) => f.id));
    },

    deleteFolder: (id, notes) => {
      const s = get();
      const gone = new Set(descendantIds(Object.values(s.folders), id));
      const inside = Object.values(s.notes).filter((n) => n.folder && gone.has(n.folder) && n.deleted === null);
      if (notes === "trash") get().trashNotes(inside.map((n) => n.id));
      else putNotes(inside.map((n) => ({ ...n, folder: null })));
      const folders = { ...get().folders };
      gone.forEach((f) => {
        delete folders[f];
        pending.folders.delete(f);
      });
      const scope = get().scope;
      set({ folders, scope: scope.kind === "folder" && gone.has(scope.id) ? { kind: "all" } : scope });
      mark("removedFolders", [...gone]);
    },

    setVaultSettings: (patch) => {
      set((s) => ({ settings: { ...s.settings, ...patch } }));
      pending.settings = true;
      changed();
    },

    setAppSettings: async (patch) => {
      const before = get().app;
      set((s) => ({ app: { ...s.app, ...patch } }));
      try {
        await (await backend()).setSettings(patch);
      } catch (e) {
        // what the core refused is not shown as set
        const back = Object.fromEntries(Object.keys(patch).map((k) => [k, before[k as keyof AppSettings]]));
        set((s) => ({ app: { ...s.app, ...back } }));
        throw e;
      }
    },

    setScreen: (screen) => set({ screen, active: null }),
    setScope: (scope) => set({ scope, screen: "notes", active: null, selected: [], query: "" }),
    setQuery: (query) => set({ query }),

    openNote: (id, where = "here") => {
      const s = get();
      if (!s.notes[id]) return;
      if (where === "split") {
        if (s.active && s.active !== id) set({ split: id });
        else set({ active: id, tabs: s.tabs.includes(id) ? s.tabs : [...s.tabs, id] });
        return;
      }
      if (s.tabs.includes(id)) {
        set({ active: id, selected: [] });
        return;
      }
      const at = where === "here" && s.active ? s.tabs.indexOf(s.active) : -1;
      const tabs = at >= 0 ? s.tabs.map((t, i) => (i === at ? id : t)) : [...s.tabs, id];
      set({ tabs, active: id, selected: [] });
    },

    closeNote: (id) => {
      const s = get();
      const target = id ?? s.active;
      if (!target) return;
      if (target === s.split && target !== s.active) {
        set({ split: null });
        return;
      }
      const at = s.tabs.indexOf(target);
      const tabs = s.tabs.filter((t) => t !== target);
      const next = target === s.active ? (s.split ?? tabs[Math.min(at, tabs.length - 1)] ?? null) : s.active;
      set({ tabs, active: next, split: next === s.split ? null : s.split, focus: next ? s.focus : false });
    },

    showBoard: () => set({ active: null, focus: false }),
    select: (selected) => set({ selected }),
    setFocus: (focus) => set({ focus }),

    flush: async () => {
      clearTimeout(timer);
      if (running) {
        await running;
        return hasPending() && get().save !== "error" ? get().flush() : undefined;
      }
      if (get().status !== "open" || !hasPending()) return;

      const batch = {
        notes: [...pending.notes],
        folders: [...pending.folders],
        removedFolders: [...pending.removedFolders],
        purged: [...pending.purged],
        settings: pending.settings,
      };
      forget();
      set({ save: "saving" });

      running = (async () => {
        try {
          const b = await backend();
          const s = get();
          const notes = batch.notes.flatMap((id) => (s.notes[id] ? [s.notes[id]] : []));
          const folders = batch.folders.flatMap((id) => (s.folders[id] ? [s.folders[id]] : []));
          if (folders.length) await b.putFolders(folders);
          if (notes.length) {
            const saved = await b.putNotes(notes);
            // each note now stands at the revision the core gave it; a copy the core made of an
            // edit this one had not seen comes in as a note of its own
            set((now) => {
              const next = { ...now.notes };
              for (const [id, rev] of Object.entries(saved.revs)) if (next[id]) next[id] = { ...next[id], rev };
              for (const copy of saved.conflicts) next[copy.id] = copy;
              return { notes: next };
            });
          }
          if (batch.purged.length) await b.purgeNotes(batch.purged);
          if (batch.removedFolders.length) await b.removeFolders(batch.removedFolders);
          if (batch.settings) await b.putSettings(s.settings);
          set({ save: hasPending() ? "dirty" : "idle", saveError: null });
        } catch (e) {
          // nothing of the batch is forgotten: it is written again on the next try
          batch.notes.forEach((id) => pending.notes.add(id));
          batch.folders.forEach((id) => pending.folders.add(id));
          batch.removedFolders.forEach((id) => pending.removedFolders.add(id));
          batch.purged.forEach((id) => pending.purged.add(id));
          pending.settings ||= batch.settings;
          set({ save: "error", saveError: errorText(e) });
        }
      })();
      try {
        await running;
      } finally {
        running = null;
      }
      if (hasPending() && get().save !== "error") timer = setTimeout(() => void get().flush(), SAVE_AFTER_MS);
    },

    retrySave: async () => {
      // with nothing left to write there is nothing to retry: the error is over
      set({ save: hasPending() ? "dirty" : "idle", saveError: null });
      await get().flush();
    },
  };
});


/** For tests: what waits to be written. */
export const pendingForTest = () => ({ notes: [...pending.notes], folders: [...pending.folders], purged: [...pending.purged] });
