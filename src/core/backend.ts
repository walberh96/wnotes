import type {
  AppSettings,
  Attachment,
  BackupMeta,
  Changes,
  ChatMessage,
  ExportFile,
  Folder,
  Hue,
  Id,
  ImportSource,
  Note,
  Opened,
  Saved,
  Update,
  VaultEntry,
  VaultSettings,
  VersionMeta,
} from "./types";

/**
 * Everything the UI asks of the core. `tauri.ts` invokes the Rust commands of the same names
 * in snake_case; `memory.ts` is a stand-in for a plain browser and for tests. A method rejects
 * with a `CoreError`. No method returns a key or a salt.
 */
export interface Backend {
  /** `browser` is the stand-in. */
  platform: "macos" | "windows" | "linux" | "browser";

  // ── vaults ───────────────────────────────────────────────────────────────
  listVaults(): Promise<VaultEntry[]>;
  /** Creates it and leaves it open. `dir`: the folder to create it in; `null` the app's own.
   *  With a password, `recoveryKey` comes set. */
  createVault(input: {
    name: string;
    password: string | null;
    color: Hue;
    icon: string | null;
    dir: string | null;
  }): Promise<Opened>;
  /** Closes any open vault first. Converts an older format, keeping the old file. */
  openVault(id: Id, password: string | null): Promise<Opened>;
  /** Opens with the recovery key, sets `newPassword` and returns a new recovery key. */
  openWithRecoveryKey(id: Id, recoveryKey: string, newPassword: string): Promise<Opened>;
  closeVault(): Promise<void>;
  /** Name, color and icon: works on a closed vault. */
  describeVault(
    id: Id,
    patch: { name?: string; color?: Hue; icon?: string | null },
  ): Promise<VaultEntry>;
  /** On the open vault: add (`current` null), change, or remove (`next` null) its password.
   *  Adding one returns a recovery key. */
  setPassword(
    current: string | null,
    next: string | null,
  ): Promise<{ entry: VaultEntry; recoveryKey: string | null }>;
  /** A new recovery key for the open vault; the old one stops working. */
  newRecoveryKey(password: string): Promise<string>;
  /** Adds a vault that already exists in `dir` to the list. */
  addVault(dir: string): Promise<VaultEntry>;
  /** Moves a closed vault's folder into `dir`. */
  moveVault(id: Id, dir: string): Promise<VaultEntry>;
  /** Takes an external vault off the list; its files stay. */
  forgetVault(id: Id): Promise<void>;
  /** Deletes its folder. Needs no password. */
  deleteVault(id: Id): Promise<void>;

  // ── records of the open vault ────────────────────────────────────────────
  /** Each note's `rev` is the revision it was edited from. */
  putNotes(notes: Note[]): Promise<Saved>;
  putFolders(folders: Folder[]): Promise<void>;
  removeFolders(ids: Id[]): Promise<void>;
  /** Gone for good, history included. */
  purgeNotes(ids: Id[]): Promise<void>;
  putSettings(settings: VaultSettings): Promise<void>;
  /** Newest first; the current revision is not in the list. */
  listVersions(note: Id): Promise<VersionMeta[]>;
  readVersion(note: Id, rev: string): Promise<Note>;

  // ── attachments ──────────────────────────────────────────────────────────
  addAttachment(name: string, mime: string, bytes: Uint8Array): Promise<Attachment>;
  /** A URL the WebView can load the attachment from. */
  attachmentUrl(id: Id): string;

  // ── this computer ────────────────────────────────────────────────────────
  getSettings(): Promise<AppSettings>;
  setSettings(patch: Partial<AppSettings>): Promise<AppSettings>;

  /** Copies the open vault into the backup folder now. */
  backupNow(): Promise<BackupMeta>;
  listBackups(): Promise<BackupMeta[]>;
  /** Puts a backup in the place of its vault, which must be closed. The folder it replaces is
   *  set aside beside it, never deleted. */
  restoreBackup(id: string): Promise<VaultEntry>;

  /** Dialogs. `null`: cancelled. */
  pickFolder(title: string): Promise<string | null>;
  pickFile(title: string, extensions: string[]): Promise<string | null>;
  pickSave(title: string, name: string): Promise<string | null>;

  /** Reads a folder or an archive for import; its binary files become attachments. */
  readImport(path: string, kind: ImportSource["kind"]): Promise<ImportSource>;
  /** Writes an export into `dir`, creating folders as needed. */
  writeExport(dir: string, files: ExportFile[]): Promise<void>;
  /** Writes notes and their attachments to one file encrypted with `password`. */
  writeShared(path: string, password: string, notes: Note[]): Promise<void>;
  /** Reads such a file; its attachments are added to the open vault. */
  readShared(path: string, password: string): Promise<Note[]>;

  /** The local model server's models; rejects `unavailable` when it does not answer. */
  aiModels(): Promise<string[]>;
  /** Streams the answer through `onToken` and resolves with all of it. */
  aiChat(model: string, messages: ChatMessage[], onToken: (text: string) => void): Promise<string>;
  aiStop(): Promise<void>;

  notify(title: string, body: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  /** Keeps the window out of screen captures. */
  setContentProtected(on: boolean): Promise<void>;

  /** Asks the release feed for a newer version for this system; `null`: up to date. Rejects
   *  `unavailable` when the feed does not answer or this build has no updates set up. */
  checkUpdate(): Promise<Update | null>;
  /** Downloads the update the last check found, verifies its signature, installs it and
   *  restarts the app, closing the open vault as quitting does: write what is unsaved first.
   *  Rejects `invalid` when no check found one; a failed download changes nothing. */
  installUpdate(): Promise<void>;

  // ── from the core ────────────────────────────────────────────────────────
  /** Records another computer wrote to the open vault. Returns how to stop listening. */
  onChanged(listener: (changes: Changes) => void): () => void;
  /** Text typed in the quick-capture window. */
  onCapture(listener: (text: string) => void): () => void;
  /** The core closed the vault (its password or protection changed on another computer): the
   *  reason, to show. */
  onClosed(listener: (reason: string) => void): () => void;
  /** The open vault's name, color or icon changed on another computer. */
  onDescribed(listener: (entry: VaultEntry) => void): () => void;
  /** The person asked to quit: write what is pending, then call `quit`. Unanswered, the app
   *  quits by itself after three seconds. */
  onQuitRequested(listener: () => void): () => void;
  /** The answer to `onQuitRequested`: the app closes the vault and exits. */
  quit(): Promise<void>;
}

let instance: Backend | null = null;

/** The stand-in unless the page runs inside the app's window. */
export async function backend(): Promise<Backend> {
  if (instance) return instance;
  const made: Backend =
    "__TAURI_INTERNALS__" in window ? (await import("./tauri")).tauri : (await import("./memory")).memory();
  // two callers may have waited for the import: the first one's instance is everyone's
  instance ??= made;
  return instance;
}

/** For tests. */
export function setBackend(b: Backend | null) {
  instance = b;
}
