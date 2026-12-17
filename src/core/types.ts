/** The contract's shapes. `src-tauri/src/model.rs` mirrors this file field by field
 *  (camelCase, times in Unix milliseconds): change both together. */

export type Id = string;

/** The colors a vault, a folder or a note can carry. `src/ui/tokens.css` gives each its values. */
export const HUES = ["coral", "mint", "sky", "amber", "orchid", "lime", "rose", "slate"] as const;
export type Hue = (typeof HUES)[number];

export interface Note {
  id: Id;
  /** `null`: no folder. */
  folder: Id | null;
  title: string;
  /** Markdown. Tasks, tags, links and attachments are read from it (`markdown.ts`). */
  body: string;
  /** An icon's name in the icon set, or `null`. */
  icon: string | null;
  color: Hue | null;
  pinned: boolean;
  archived: boolean;
  /** A note to make other notes from. */
  template: boolean;
  /** `YYYY-MM-DD` when it is that day's note. */
  daily: string | null;
  created: number;
  updated: number;
  /** When it went to the trash; `null` while it is alive. */
  deleted: number | null;
  /** The revision the core holds for it. A save sends it back as the revision the edit was made
   *  from, so the core can tell an edit that did not see another computer's. Absent on a note
   *  that was never saved. */
  rev?: string;
}

export interface Folder {
  id: Id;
  name: string;
  parent: Id | null;
  order: number;
  icon: string | null;
  color: Hue | null;
}

/** An attachment's description. Its bytes are read through `Backend.attachmentUrl`. */
export interface Attachment {
  id: Id;
  name: string;
  mime: string;
  size: number;
  created: number;
}

export type Sort = "updated" | "created" | "title" | "manual";
export type View = "board" | "list";

/** What follows a vault to another computer. */
export interface VaultSettings {
  sort: Sort;
  density: "comfortable" | "compact";
  /** The view of each folder, by folder id; `"all"` is the whole vault. Missing: board. */
  views: Record<string, View>;
  /** Note ids in the order given by hand, for `sort: "manual"`. */
  manualOrder: Id[];
  /** The template the day's note is made from. */
  dailyTemplate: Id | null;
  /** Where the day's notes go. */
  dailyFolder: Id | null;
  /** Where quick captures go. */
  inbox: Id | null;
}

export const DEFAULT_VAULT_SETTINGS: VaultSettings = {
  sort: "updated",
  density: "comfortable",
  views: {},
  manualOrder: [],
  dailyTemplate: null,
  dailyFolder: null,
  inbox: null,
};

/** `legacy`: the first version's single file, to be opened once and converted.
 *  `damaged`: its description cannot be read. `missing`: its folder is not reachable. */
export type VaultStatus = "ok" | "legacy" | "damaged" | "missing";

export interface VaultEntry {
  id: Id;
  name: string;
  color: Hue;
  icon: string | null;
  protected: boolean;
  created: number;
  status: VaultStatus;
  /** The vault's folder, to show where it lives. */
  path: string;
  /** Lives outside the app's own vaults folder. */
  external: boolean;
}

/** Every record of an open vault, trashed and archived notes included. */
export interface VaultState {
  notes: Note[];
  folders: Folder[];
  attachments: Attachment[];
  settings: VaultSettings;
}

export interface Opened {
  entry: VaultEntry;
  state: VaultState;
  /** Set when the vault just got a new recovery key: shown once, never stored by the UI. */
  recoveryKey: string | null;
  /** What the person must be told about what was found on disk (a log that was cut back or is
   *  gone). The vault is open on what is there. */
  warnings: string[];
}

/** One kept revision of a note. */
export interface VersionMeta {
  /** Names the revision for `Backend.readVersion`. */
  rev: string;
  at: number;
  /** The computer that wrote it. */
  device: string;
  title: string;
  /** Characters of the body. */
  size: number;
}

/** Records another computer wrote to the open vault, already merged by the core. */
export interface Changes {
  notes: Note[];
  folders: Folder[];
  attachments: Attachment[];
  settings: VaultSettings | null;
  /** Notes gone for good. */
  purgedNotes: Id[];
  removedFolders: Id[];
  /** As `Opened.warnings`, for what was found while the vault was open. */
  warnings: string[];
}

/** What a save answers: the revision each note now stands at, and the `(conflict)` copies it
 *  made of revisions the edits had not seen. */
export interface Saved {
  revs: Record<Id, string>;
  conflicts: Note[];
}

/** What belongs to this computer and not to a vault. */
export interface AppSettings {
  editorFont: "sans" | "serif" | "mono";
  /** Pixels. */
  editorSize: number;
  /** The text column's width, in characters. */
  editorWidth: number;
  spellcheck: boolean;
  /** Minutes without activity before a protected vault closes; 0 never. */
  autoLockMinutes: number;
  lockOnSleep: boolean;
  /** Blur the notes when the window is not in front, and keep it out of screen captures. */
  privacyScreen: boolean;
  backupDir: string | null;
  backupEvery: "never" | "daily" | "weekly";
  /** The local model's server (Ollama). */
  aiEndpoint: string;
  aiModel: string | null;
  /** A command's id to the shortcut that replaces its default one. */
  keymap: Record<string, string>;
  /** The system-wide shortcut that opens quick capture; empty: none. */
  captureShortcut: string;
  /** Panel sizes and what is collapsed, as the person left them. */
  layout: Record<string, number | boolean>;
  lastVault: Id | null;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  editorFont: "sans",
  editorSize: 16,
  editorWidth: 72,
  spellcheck: false,
  autoLockMinutes: 15,
  lockOnSleep: true,
  privacyScreen: false,
  backupDir: null,
  backupEvery: "daily",
  aiEndpoint: "http://localhost:11434",
  aiModel: null,
  keymap: {},
  captureShortcut: "CommandOrControl+Shift+Space",
  layout: {},
  lastVault: null,
};

export interface BackupMeta {
  /** Names the backup for `Backend.restoreBackup`. */
  id: string;
  vault: Id;
  vaultName: string;
  at: number;
  /** Bytes. */
  size: number;
}

/** What an import reads: every text file, and the binary files already stored as attachments
 *  of the open vault. `path` is relative to what was picked, with `/`. */
export interface ImportSource {
  kind: "markdown" | "notion" | "evernote" | "joplin";
  files: { path: string; text: string }[];
  assets: { path: string; attachment: Attachment }[];
}

/** One file of an export: text, or a copy of an attachment. */
export type ExportFile = { path: string; text: string } | { path: string; attachment: Id };

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** A newer version of the app, as the release feed describes it. */
export interface Update {
  version: string;
  /** The release's notes; empty when it has none. */
  notes: string;
}

/** Every failure a command reports. The UI decides on `code`, and shows `message`. */
export interface CoreError {
  code:
    | "wrong-password"
    | "too-many-attempts"
    | "not-open"
    | "damaged"
    | "missing"
    | "invalid"
    | "unavailable"
    | "io";
  message: string;
  /** Seconds to wait, for `too-many-attempts`. */
  wait?: number;
}

export function isCoreError(e: unknown): e is CoreError {
  return typeof e === "object" && e !== null && "code" in e && "message" in e;
}

/** A failure as a sentence, whatever was thrown. */
export function errorText(e: unknown): string {
  if (isCoreError(e)) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}
