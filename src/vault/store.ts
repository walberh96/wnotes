import { create } from "zustand";
import * as api from "./api";
import type { Folder, Note, NoteKind, TreeNode, Vault, VaultEntry } from "./types";

/* ────────────────────────────────────────────────────────────────────────
   Pure selectors. No state, no effects: this is what the tests cover.
   ──────────────────────────────────────────────────────────────────────── */

/** Searches the title, the markdown body, and every task's text. */
export function searchNotes(notes: Note[], query: string): Note[] {
  const q = query.trim().toLowerCase();
  if (!q) return notes;
  return notes.filter(
    (n) =>
      n.title.toLowerCase().includes(q) ||
      n.body.toLowerCase().includes(q) ||
      n.items.some((i) => i.text.toLowerCase().includes(q)),
  );
}

const byOrderThenName = (a: Folder, b: Folder) =>
  a.order - b.order || a.name.localeCompare(b.name, "en");

/** Builds the tree. A folder whose parent is missing is promoted to the root
 *  rather than vanishing: losing data silently is worse than an odd tree. */
export function buildTree(folders: Folder[]): TreeNode[] {
  const nodes = new Map<string, TreeNode>(
    folders.map((f) => [f.id, { ...f, children: [] }]),
  );
  const roots: TreeNode[] = [];
  for (const f of folders) {
    const node = nodes.get(f.id)!;
    const parent = f.parent ? nodes.get(f.parent) : undefined;
    if (parent && parent.id !== node.id) parent.children.push(node);
    else roots.push(node);
  }
  const sortDeep = (list: TreeNode[]) => {
    list.sort(byOrderThenName);
    list.forEach((n) => sortDeep(n.children));
  };
  sortDeep(roots);
  return roots;
}

/** The given id plus every one of its descendants. */
export function descendantIds(folders: Folder[], rootId: string): string[] {
  const out = [rootId];
  for (let i = 0; i < out.length; i++) {
    for (const f of folders) {
      if (f.parent === out[i] && !out.includes(f.id)) out.push(f.id);
    }
  }
  return out;
}

/** `null` returns everything. A folder returns its own notes and its children's. */
export function notesInFolder(
  notes: Note[],
  folders: Folder[],
  folderId: string | null,
): Note[] {
  if (folderId === null) return notes;
  const ids = new Set(descendantIds(folders, folderId));
  return notes.filter((n) => n.folder !== null && ids.has(n.folder));
}

export function toggleItem(note: Note, itemId: string): Note {
  return {
    ...note,
    items: note.items.map((i) => (i.id === itemId ? { ...i, done: !i.done } : i)),
  };
}

export function progressOf(note: Note): { done: number; total: number } {
  if (note.kind !== "todo") return { done: 0, total: 0 };
  return {
    done: note.items.filter((i) => i.done).length,
    total: note.items.length,
  };
}

/** Number of notes in a folder, counting its descendants'. */
export function countInFolder(
  notes: Note[],
  folders: Folder[],
  folderId: string,
): number {
  return notesInFolder(notes, folders, folderId).length;
}

export function folderName(folders: Folder[], id: string | null): string {
  if (id === null) return "No folder";
  return folders.find((f) => f.id === id)?.name ?? "No folder";
}

/** An id with no external dependency; the backend uses UUID v4 for its own. */
export function newId(): string {
  return crypto.randomUUID();
}

export function emptyNote(kind: NoteKind, folder: string | null): Note {
  const now = Date.now();
  return {
    id: newId(),
    folder,
    kind,
    title: "",
    body: "",
    items: kind === "todo" ? [{ id: newId(), text: "", done: false }] : [],
    created: now,
    updated: now,
  };
}

/* ────────────────────────────────────────────────────────────────────────
   Store
   ──────────────────────────────────────────────────────────────────────── */

export type Status = "checking" | "home" | "open" | "corrupt";
export type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

/** Must match `library::WRONG_PASSWORD` on the Rust side. */
export const WRONG_PASSWORD = "Incorrect password";
const TOO_MANY_ATTEMPTS = "Too many attempts";

interface State {
  status: Status;
  vaults: VaultEntry[];
  /** The open vault, or the one being recovered. */
  current: VaultEntry | null;
  vault: Vault;
  selectedFolder: string | null;
  selectedNote: string | null;
  query: string;
  saveState: SaveState;
  saveError: string | null;
  bootError: string | null;
  paletteOpen: boolean;
  passwordDialogOpen: boolean;

  boot: () => Promise<void>;
  refreshVaults: () => Promise<void>;
  createVault: (name: string, password: string | null) => Promise<void>;
  openVault: (entry: VaultEntry, password: string | null) => Promise<void>;
  closeVault: () => Promise<void>;
  renameVault: (id: string, name: string) => Promise<void>;
  deleteVault: (id: string) => Promise<void>;
  setPassword: (current: string | null, next: string | null) => Promise<void>;
  restore: (password: string | null) => Promise<void>;

  selectFolder: (id: string | null) => void;
  selectNote: (id: string | null) => void;
  setQuery: (q: string) => void;
  setPalette: (open: boolean) => void;
  setPasswordDialog: (open: boolean) => void;

  createNote: (kind: NoteKind) => string;
  updateNote: (id: string, patch: Partial<Note>) => void;
  deleteNote: (id: string) => void;
  moveNote: (noteId: string, folderId: string | null) => void;

  createFolder: (name: string, parent: string | null) => string;
  renameFolder: (id: string, name: string) => void;
  deleteFolder: (id: string) => void;

  flush: () => Promise<void>;
  retrySave: () => Promise<void>;
}

const emptyVault: Vault = { folders: [], notes: [] };

/** Everything that belongs to one open vault. */
const cleared = {
  vault: emptyVault,
  selectedNote: null,
  selectedFolder: null,
  query: "",
  paletteOpen: false,
  passwordDialogOpen: false,
  saveState: "idle" as SaveState,
  saveError: null,
  bootError: null,
};

export const useStore = create<State>((set, get) => ({
  status: "checking",
  vaults: [],
  current: null,
  ...cleared,

  boot: async () => {
    try {
      set({ status: "home", vaults: await api.listVaults() });
    } catch (e) {
      set({ status: "home", bootError: String(e) });
    }
  },

  refreshVaults: async () => {
    set({ vaults: await api.listVaults() });
  },

  createVault: async (name, password) => {
    await get().closeVault();
    const { entry, vault } = await api.createVault(name, password);
    set({ ...cleared, status: "open", current: entry, vault });
  },

  openVault: async (entry, password) => {
    await get().closeVault();
    try {
      const vault = await api.openVault(entry.id, password);
      set({ ...cleared, status: "open", current: entry, vault });
    } catch (e) {
      const msg = String(e);
      // Anything other than the password points at an unreadable vault.
      if (!msg.includes(WRONG_PASSWORD) && !msg.includes(TOO_MANY_ATTEMPTS)) {
        set({ status: "corrupt", current: entry, bootError: msg });
      }
      throw e;
    }
  },

  closeVault: async () => {
    if (get().status === "open") {
      await get().flush();
      if (get().saveState === "error") {
        // Closing now would throw away the changes; the error banner stays up.
        throw new Error("Could not save your latest changes, so the vault stays open.");
      }
    }
    await api.closeVault();
    set({ ...cleared, status: "home", current: null });
  },

  renameVault: async (id, name) => {
    const entry = await api.renameVault(id, name);
    set((s) => ({ current: s.current?.id === id ? entry : s.current }));
    await get().refreshVaults();
  },

  deleteVault: async (id) => {
    await api.deleteVault(id);
    if (get().current?.id === id) set({ ...cleared, status: "home", current: null });
    await get().refreshVaults();
  },

  setPassword: async (current, next) => {
    // The backend re-reads the vault from disk, so it must be up to date.
    await get().flush();
    if (get().saveState === "error") {
      throw new Error("Could not save your latest changes, so the password was not changed.");
    }
    const entry = await api.setPassword(current, next);
    set({ current: entry });
  },

  restore: async (password) => {
    const { current } = get();
    if (!current) return;
    const vault = await api.restoreBackup(current.id, password);
    set({ ...cleared, status: "open", vault });
  },

  selectFolder: (id) => set({ selectedFolder: id, selectedNote: null }),
  selectNote: (id) => set({ selectedNote: id }),
  setQuery: (q) => set({ query: q }),
  setPalette: (open) => set({ paletteOpen: open }),
  setPasswordDialog: (open) => set({ passwordDialogOpen: open }),

  createNote: (kind) => {
    const { vault, selectedFolder } = get();
    const note = emptyNote(kind, selectedFolder);
    set({
      vault: { ...vault, notes: [note, ...vault.notes] },
      selectedNote: note.id,
      saveState: "dirty",
      query: "",
    });
    return note.id;
  },

  updateNote: (id, patch) => {
    const { vault } = get();
    set({
      vault: {
        ...vault,
        notes: vault.notes.map((n) =>
          n.id === id ? { ...n, ...patch, updated: Date.now() } : n,
        ),
      },
      saveState: "dirty",
    });
  },

  deleteNote: (id) => {
    const { vault, selectedNote } = get();
    set({
      vault: { ...vault, notes: vault.notes.filter((n) => n.id !== id) },
      selectedNote: selectedNote === id ? null : selectedNote,
      saveState: "dirty",
    });
  },

  moveNote: (noteId, folderId) => {
    get().updateNote(noteId, { folder: folderId });
  },

  createFolder: (name, parent) => {
    const { vault } = get();
    const siblings = vault.folders.filter((f) => f.parent === parent);
    const folder: Folder = {
      id: newId(),
      name,
      parent,
      order: siblings.length,
    };
    set({
      vault: { ...vault, folders: [...vault.folders, folder] },
      saveState: "dirty",
    });
    return folder.id;
  },

  renameFolder: (id, name) => {
    const { vault } = get();
    set({
      vault: {
        ...vault,
        folders: vault.folders.map((f) => (f.id === id ? { ...f, name } : f)),
      },
      saveState: "dirty",
    });
  },

  deleteFolder: (id) => {
    const { vault, selectedFolder } = get();
    const gone = new Set(descendantIds(vault.folders, id));
    set({
      vault: {
        folders: vault.folders.filter((f) => !gone.has(f.id)),
        // Notes are not deleted: they are left without a folder.
        notes: vault.notes.map((n) =>
          n.folder && gone.has(n.folder) ? { ...n, folder: null } : n,
        ),
      },
      selectedFolder: selectedFolder && gone.has(selectedFolder) ? null : selectedFolder,
      saveState: "dirty",
    });
  },

  flush: async () => {
    const { vault, saveState, status } = get();
    if (status !== "open") return;
    if (saveState === "idle" || saveState === "saved") return;
    set({ saveState: "saving" });
    try {
      await api.saveVault(vault);
      set({ saveState: "saved", saveError: null });
      setTimeout(() => {
        if (get().saveState === "saved") set({ saveState: "idle" });
      }, 1500);
    } catch (e) {
      set({ saveState: "error", saveError: String(e) });
    }
  },

  retrySave: async () => {
    set({ saveState: "dirty" });
    await get().flush();
  },
}));
