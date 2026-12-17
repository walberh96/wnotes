/** Mirrors `src-tauri/src/model.rs` exactly. Timestamps are Unix ms. */

export interface Folder {
  id: string;
  name: string;
  /** `null` at the root. */
  parent: string | null;
  order: number;
}

export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
}

export type NoteKind = "note" | "todo";

export interface Note {
  id: string;
  folder: string | null;
  kind: NoteKind;
  title: string;
  /** Only for `kind === "note"`. */
  body: string;
  /** Only for `kind === "todo"`. */
  items: TodoItem[];
  created: number;
  updated: number;
}

export interface Vault {
  folders: Folder[];
  notes: Note[];
}

export interface TreeNode extends Folder {
  children: TreeNode[];
}

/** Mirrors `vaults::VaultEntry`. `damaged`: its meta.json is unreadable. */
export interface VaultEntry {
  id: string;
  name: string;
  protected: boolean;
  created: number;
  damaged: boolean;
}

/** Mirrors `library::Opened`. */
export interface Opened {
  entry: VaultEntry;
  vault: Vault;
}
