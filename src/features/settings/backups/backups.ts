/** The list of backups as the screen shows it, and where they go when no folder was chosen. */
import type { BackupMeta, Id, VaultEntry } from "../../../core/types";

export interface BackupGroup {
  vault: Id;
  /** The vault's name as its newest backup has it. */
  name: string;
  backups: BackupMeta[];
}

/** One group per vault, each newest first: the open vault's group, then the others by name. */
export function groupBackups(list: BackupMeta[], open: Id | null): BackupGroup[] {
  const groups = new Map<Id, BackupMeta[]>();
  for (const backup of list) groups.set(backup.vault, [...(groups.get(backup.vault) ?? []), backup]);
  return [...groups]
    .map(([vault, backups]) => {
      backups.sort((a, b) => b.at - a.at);
      return { vault, name: backups[0].vaultName, backups };
    })
    .sort((a, b) => Number(b.vault === open) - Number(a.vault === open) || a.name.localeCompare(b.name));
}

/** The list with one more backup, whether or not the core already lists it. */
export const withBackup = (list: BackupMeta[], made: BackupMeta) => [made, ...list.filter((b) => b.id !== made.id)];

/** The folder backups go to when none was chosen: `backups`, beside the app's own vaults
 *  folder. Worked out from a vault that lives there; `null` when no vault does. */
export function defaultBackupDir(vaults: VaultEntry[]): string | null {
  const own = vaults.find((v) => !v.external);
  if (!own) return null;
  const slash = own.path.includes("\\") && !own.path.includes("/") ? "\\" : "/";
  // <data>/WNotes/vaults/<vault>: two names up, then `backups`
  const home = own.path.split(slash).slice(0, -2);
  return home.length ? [...home, "backups"].join(slash) : null;
}
