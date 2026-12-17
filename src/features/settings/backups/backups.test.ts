import type { BackupMeta, VaultEntry } from "../../../core/types";
import { defaultBackupDir, groupBackups, withBackup } from "./backups";

const backup = (vault: string, at: number, vaultName = vault.toUpperCase()): BackupMeta => ({ id: `${vault}/${at}`, vault, vaultName, at, size: 1000 });
const entry = (path: string, external = false): VaultEntry => ({
  id: path,
  name: "V",
  color: "coral",
  icon: null,
  protected: false,
  created: 0,
  status: "ok",
  path,
  external,
});

describe("the list of backups", () => {
  it("groups by vault, newest first in each", () => {
    const groups = groupBackups([backup("b", 1), backup("a", 5), backup("b", 9), backup("a", 7)], null);
    expect(groups.map((g) => g.name)).toEqual(["A", "B"]);
    expect(groups[0].backups.map((b) => b.at)).toEqual([7, 5]);
    expect(groups[1].backups.map((b) => b.at)).toEqual([9, 1]);
  });

  it("puts the open vault's backups first", () => {
    const groups = groupBackups([backup("a", 1), backup("b", 1), backup("c", 1)], "c");
    expect(groups.map((g) => g.vault)).toEqual(["c", "a", "b"]);
  });

  it("names a vault as its newest backup does", () => {
    expect(groupBackups([backup("a", 1, "Old name"), backup("a", 2, "New name")], null)[0].name).toBe("New name");
  });

  it("is empty for no backups", () => {
    expect(groupBackups([], "a")).toEqual([]);
  });

  it("adds a new backup once", () => {
    const made = backup("a", 9);
    expect(withBackup([backup("a", 1)], made).map((b) => b.at)).toEqual([9, 1]);
    expect(withBackup([made, backup("a", 1)], made).map((b) => b.at)).toEqual([9, 1]);
  });
});

describe("the default backup folder", () => {
  it("is `backups` beside the app's own vaults folder", () => {
    expect(defaultBackupDir([entry("/Users/ana/Library/Application Support/WNotes/vaults/Studio")])).toBe(
      "/Users/ana/Library/Application Support/WNotes/backups",
    );
    expect(defaultBackupDir([entry("C:\\Users\\ana\\AppData\\Roaming\\WNotes\\vaults\\Studio")])).toBe("C:\\Users\\ana\\AppData\\Roaming\\WNotes\\backups");
  });

  it("is read from a vault of the app's own folder, not from one that lives elsewhere", () => {
    expect(defaultBackupDir([entry("/Dropbox/Notes/Work", true), entry("/data/WNotes/vaults/Home")])).toBe("/data/WNotes/backups");
    expect(defaultBackupDir([entry("/Dropbox/Notes/Work", true)])).toBeNull();
    expect(defaultBackupDir([])).toBeNull();
  });
});
