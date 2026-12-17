import { invoke } from "@tauri-apps/api/core";
import type { Opened, Vault, VaultEntry } from "./types";

/** Thin wrappers over the Rust commands. The key never reaches this side.
 *  `null` for a password means "no password". */

export const listVaults = () => invoke<VaultEntry[]>("list_vaults");
export const createVault = (name: string, password: string | null) =>
  invoke<Opened>("create_vault", { name, password });
export const openVault = (id: string, password: string | null) =>
  invoke<Vault>("open_vault", { id, password });
export const closeVault = () => invoke<void>("close_vault");
export const saveVault = (vault: Vault) => invoke<void>("save_vault", { vault });
export const setPassword = (current: string | null, next: string | null) =>
  invoke<VaultEntry>("set_password", { current, next });
export const renameVault = (id: string, name: string) =>
  invoke<VaultEntry>("rename_vault", { id, name });
export const deleteVault = (id: string) => invoke<void>("delete_vault", { id });
export const restoreBackup = (id: string, password: string | null) =>
  invoke<Vault>("restore_backup", { id, password });
