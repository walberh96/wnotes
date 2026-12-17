import {
  Channel,
  convertFileSrc,
  invoke,
  type InvokeArgs,
  type InvokeOptions,
} from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Backend } from "./backend";
import { errorText, isCoreError, type CoreError } from "./types";

/** The scheme the core serves attachments under (`src-tauri/src/protocol.rs`). */
const BLOB_SCHEME = "wnblob";

/** Every command goes through here, so whatever fails rejects with a `CoreError`. */
async function call<T>(command: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  try {
    return await invoke<T>(command, args, options);
  } catch (e) {
    throw isCoreError(e) ? e : ({ code: "io", message: errorText(e) } satisfies CoreError);
  }
}

/** Listens to an event the core emits to this window. Returns how to stop. */
function subscribe<T>(event: string, listener: (payload: T) => void): () => void {
  const listening = listen<T>(event, (e) => listener(e.payload));
  return () => void listening.then((stop) => stop());
}

function platform(): Backend["platform"] {
  const agent = navigator.userAgent;
  if (agent.includes("Windows")) return "windows";
  if (agent.includes("Mac")) return "macos";
  return "linux";
}

/** The core, through Tauri's commands: each method invokes the Rust command of its name. */
export const tauri: Backend = {
  platform: platform(),

  // ── vaults ───────────────────────────────────────────────────────────────
  listVaults: () => call("list_vaults"),
  createVault: (input) => call("create_vault", { ...input }),
  openVault: (id, password) => call("open_vault", { id, password }),
  openWithRecoveryKey: (id, recoveryKey, newPassword) =>
    call("open_with_recovery_key", { id, recoveryKey, newPassword }),
  closeVault: () => call("close_vault"),
  describeVault: (id, patch) => call("describe_vault", { id, patch }),
  setPassword: (current, next) => call("set_password", { current, next }),
  newRecoveryKey: (password) => call("new_recovery_key", { password }),
  addVault: (dir) => call("add_vault", { dir }),
  moveVault: (id, dir) => call("move_vault", { id, dir }),
  forgetVault: (id) => call("forget_vault", { id }),
  deleteVault: (id) => call("delete_vault", { id }),

  // ── records of the open vault ────────────────────────────────────────────
  putNotes: (notes) => call("put_notes", { notes }),
  putFolders: (folders) => call("put_folders", { folders }),
  removeFolders: (ids) => call("remove_folders", { ids }),
  purgeNotes: (ids) => call("purge_notes", { ids }),
  putSettings: (settings) => call("put_settings", { settings }),
  listVersions: (note) => call("list_versions", { note }),
  readVersion: (note, rev) => call("read_version", { note, rev }),

  // ── attachments ──────────────────────────────────────────────────────────
  // The bytes are the request's body; the name and type ride in headers, which take only ASCII.
  addAttachment: (name, mime, bytes) =>
    call("add_attachment", bytes, {
      headers: { "x-name": encodeURIComponent(name), "x-mime": encodeURIComponent(mime) },
    }),
  // `wnblob://localhost/<id>`, and `http://wnblob.localhost/<id>` on Windows: Tauri knows which.
  attachmentUrl: (id) => convertFileSrc(id, BLOB_SCHEME),

  // ── this computer ────────────────────────────────────────────────────────
  getSettings: () => call("get_settings"),
  setSettings: (patch) => call("set_settings", { patch }),

  backupNow: () => call("backup_now"),
  listBackups: () => call("list_backups"),
  restoreBackup: (id) => call("restore_backup", { id }),

  pickFolder: (title) => call("pick_folder", { title }),
  pickFile: (title, extensions) => call("pick_file", { title, extensions }),
  pickSave: (title, name) => call("pick_save", { title, name }),

  readImport: (path, kind) => call("read_import", { path, kind }),
  writeExport: (dir, files) => call("write_export", { dir, files }),
  writeShared: (path, password, notes) => call("write_shared", { path, password, notes }),
  readShared: (path, password) => call("read_shared", { path, password }),

  aiModels: () => call("ai_models"),
  aiChat: (model, messages, onToken) => {
    // Each piece of the answer arrives on the channel; the call resolves with all of it.
    const tokens = new Channel<string>();
    tokens.onmessage = onToken;
    return call("ai_chat", { model, messages, onToken: tokens });
  },
  aiStop: () => call("ai_stop"),

  checkUpdate: () => call("check_update"),
  installUpdate: () => call("install_update"),

  notify: (title, body) => call("notify", { title, body }),
  openExternal: (url) => call("open_external", { url }),
  setContentProtected: (on) => call("set_content_protected", { on }),
  // The answer to `onQuitRequested`, once what was pending is written: the app exits.
  quit: () => call("quit"),

  // ── from the core ────────────────────────────────────────────────────────
  onChanged: (listener) => subscribe("vault-changed", listener),
  onCapture: (listener) => subscribe("capture", listener),
  // The core closed the open vault (its password or protection changed elsewhere): why, for the person.
  onClosed: (listener) => subscribe("vault-closed", listener),
  // Another computer renamed or recolored the open vault: its entry as it now is.
  onDescribed: (listener) => subscribe("vault-described", listener),
  // The person asked to quit: write what is pending, then call `quit`.
  onQuitRequested: (listener) => subscribe("quit-requested", listener),
};
