import { convertFileSrc, invoke, type InvokeArgs, type InvokeOptions } from "@tauri-apps/api/core";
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

// The second task fills every method that answers with this, and the two listeners.
function notBuilt<T>(): Promise<T> {
  return Promise.reject({ code: "unavailable", message: "Not built yet." } satisfies CoreError);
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

  backupNow: () => notBuilt(),
  listBackups: () => notBuilt(),
  restoreBackup: () => notBuilt(),

  pickFolder: () => notBuilt(),
  pickFile: () => notBuilt(),
  pickSave: () => notBuilt(),

  readImport: () => notBuilt(),
  writeExport: () => notBuilt(),
  writeShared: () => notBuilt(),
  readShared: () => notBuilt(),

  aiModels: () => notBuilt(),
  aiChat: () => notBuilt(),
  aiStop: () => notBuilt(),

  notify: () => notBuilt(),
  openExternal: () => notBuilt(),
  setContentProtected: () => notBuilt(),

  // ── from the core ────────────────────────────────────────────────────────
  onChanged: () => () => {},
  onCapture: () => () => {},
};
