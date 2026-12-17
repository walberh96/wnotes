//! Backups: a copy of a vault's folder, under a folder per vault and a
//! folder per backup named by its time: `<root>/<vault id>/<unix ms>/`.
//! A protected vault's backup is as encrypted as the vault.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::disk;
use crate::error::{CoreError, Result};
use crate::model::{BackupEvery, BackupMeta};
use crate::store::{BLOB_DIR, LOG_DIR};
use crate::vault_json;

const HOUR_MS: i64 = 60 * 60 * 1000;
const WEEK_MS: i64 = 7 * 24 * HOUR_MS;
/// A little under a day and a week, so a backup at each day's closing does
/// not miss its turn by minutes.
const DAILY_AFTER_MS: i64 = 20 * HOUR_MS;
const WEEKLY_AFTER_MS: i64 = 156 * HOUR_MS;
/// The newest backups kept whatever their age, and then one a week for this many weeks.
const KEEP_NEWEST: usize = 7;
const KEEP_WEEKS: usize = 4;

/// Whether `name` can be one folder's name and nothing else: a vault id
/// read from a `vault.json` anyone could have written becomes one.
pub fn safe_segment(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.ends_with(['.', ' '])
        && !name.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
}

fn tree_size(dir: &Path) -> u64 {
    let Ok(items) = fs::read_dir(dir) else {
        return 0;
    };
    items
        .flatten()
        .map(|item| match item.metadata() {
            Ok(meta) if meta.is_dir() => tree_size(&item.path()),
            Ok(meta) => meta.len(),
            Err(_) => 0,
        })
        .sum()
}

/// Copies a vault's own files: its description, its logs and its blobs.
/// Not what a conversion kept, nor a file some write left half made.
fn copy_vault(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    // Read as the app reads it: never through a link to some other file.
    let description = disk::read_file(&from.join(vault_json::FILE), disk::MAX_DESCRIPTION)?;
    fs::write(to.join(vault_json::FILE), description)?;
    for folder in [LOG_DIR, BLOB_DIR] {
        let items = match fs::read_dir(from.join(folder)) {
            Ok(items) => items,
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        };
        fs::create_dir_all(to.join(folder))?;
        for item in items {
            let item = item?;
            let name = item.file_name();
            let unfinished = name.to_string_lossy().ends_with(".tmp")
                || name.to_string_lossy().ends_with("-next");
            if item.file_type()?.is_file() && !unfinished {
                fs::copy(item.path(), to.join(folder).join(name))?;
            }
        }
    }
    Ok(())
}

fn meta(root: &Path, vault: &str, at: i64) -> Option<BackupMeta> {
    let dir = root.join(vault).join(at.to_string());
    let description = vault_json::read(&dir)?;
    Some(BackupMeta {
        id: format!("{vault}/{at}"),
        vault: vault.to_string(),
        vault_name: description.name,
        at,
        size: tree_size(&dir),
    })
}

/// Copies the vault in `vault_dir` into a new backup.
pub fn create(vault_dir: &Path, root: &Path, now: i64) -> Result<BackupMeta> {
    let io = CoreError::io("copy the vault into the backup folder");
    let description = vault_json::read(vault_dir)
        .ok_or_else(|| CoreError::damaged("This vault's description cannot be read."))?;
    if !safe_segment(&description.id) {
        return Err(CoreError::invalid("This vault's id cannot name a backup folder."));
    }
    let folder = root.join(&description.id);
    let mut at = now;
    while folder.join(at.to_string()).exists() {
        at += 1;
    }
    // Under another name until it is whole: half a backup is never listed.
    let partial = folder.join(format!("{at}.partial"));
    let _ = fs::remove_dir_all(&partial);
    if let Err(e) = copy_vault(vault_dir, &partial) {
        let _ = fs::remove_dir_all(&partial);
        return Err(io(e));
    }
    fs::rename(&partial, folder.join(at.to_string())).map_err(io)?;
    meta(root, &description.id, at).ok_or_else(|| CoreError::damaged("The backup cannot be read back."))
}

/// Every backup of every vault, newest first.
pub fn list(root: &Path) -> Vec<BackupMeta> {
    let mut all = Vec::new();
    for vault in fs::read_dir(root).into_iter().flatten().flatten() {
        let name = vault.file_name().to_string_lossy().into_owned();
        for backup in fs::read_dir(vault.path()).into_iter().flatten().flatten() {
            let at = backup.file_name().to_string_lossy().parse::<i64>().ok();
            all.extend(at.and_then(|at| meta(root, &name, at)));
        }
    }
    all.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| a.id.cmp(&b.id)));
    all
}

/// Whether closing a vault should back it up: `newest` is its latest backup.
pub fn due(every: BackupEvery, newest: Option<i64>, now: i64) -> bool {
    let after = match every {
        BackupEvery::Never => return false,
        BackupEvery::Daily => DAILY_AFTER_MS,
        BackupEvery::Weekly => WEEKLY_AFTER_MS,
    };
    newest.map_or(true, |at| now - at > after)
}

/// Which backups stay, given their times newest first: the seven newest,
/// and of the older ones the newest of each of the next four weeks that has any.
fn keep(ats: &[i64], now: i64) -> Vec<bool> {
    let mut weeks: Vec<i64> = Vec::new();
    ats.iter()
        .enumerate()
        .map(|(n, at)| {
            let week = (now - at) / WEEK_MS;
            n < KEEP_NEWEST
                || (!weeks.contains(&week) && weeks.len() < KEEP_WEEKS && {
                    weeks.push(week);
                    true
                })
        })
        .collect()
}

/// Deletes the backups of `vault` that the retention no longer keeps.
pub fn prune(root: &Path, vault: &str, now: i64) -> Result<()> {
    let backups: Vec<BackupMeta> = list(root).into_iter().filter(|b| b.vault == vault).collect();
    let ats: Vec<i64> = backups.iter().map(|b| b.at).collect();
    for (backup, keep) in backups.iter().zip(keep(&ats, now)) {
        if !keep {
            // Both names came from listing the folder: a backup's own folder, nothing else.
            fs::remove_dir_all(root.join(&backup.vault).join(backup.at.to_string()))
                .map_err(CoreError::io("remove an old backup"))?;
        }
    }
    Ok(())
}

/// Puts the backup in the place of `target`. What was there is set aside
/// beside it as `<folder>.replaced-<now>`, never deleted. Answers with where
/// that is, if there was anything.
pub fn restore(root: &Path, backup: &BackupMeta, target: &Path, now: i64) -> Result<Option<PathBuf>> {
    let io = CoreError::io("restore the backup");
    let from = root.join(&backup.vault).join(backup.at.to_string());
    let beside = |what: &str| {
        let mut name = target.file_name().unwrap_or_default().to_os_string();
        name.push(format!(".{what}-{now}"));
        target.with_file_name(name)
    };
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(&io)?;
    }
    // Whole beside the vault first, then two renames: no moment without a vault.
    let arriving = beside("restoring");
    if let Err(e) = copy_vault(&from, &arriving) {
        let _ = fs::remove_dir_all(&arriving);
        return Err(io(e));
    }
    let replaced = target.exists().then(|| beside("replaced"));
    if let Some(replaced) = &replaced {
        fs::rename(target, replaced).map_err(&io)?;
    }
    fs::rename(&arriving, target).map_err(&io)?;
    Ok(replaced)
}

/// Removes the copies of a vault made while it had no password: its backups
/// of then, and what a restore set aside beside it. They are clear text, and
/// must not outlive the moment the vault gets a password. Says whether any
/// backup went.
pub fn drop_clear_copies(root: &Path, vault: &str, vault_dir: &Path) -> Result<bool> {
    let io = CoreError::io("remove the copies made before the password");
    let clear = |dir: &Path| vault_json::read(dir).is_some_and(|d| d.id == vault && !d.protected);
    let mut dropped = false;
    for backup in list(root).iter().filter(|b| b.vault == vault) {
        let dir = root.join(&backup.vault).join(backup.at.to_string());
        if clear(&dir) {
            fs::remove_dir_all(&dir).map_err(&io)?;
            dropped = true;
        }
    }
    let name = vault_dir.file_name().unwrap_or_default().to_string_lossy().into_owned();
    for item in vault_dir.parent().and_then(|parent| fs::read_dir(parent).ok()).into_iter().flatten().flatten() {
        let beside = item.file_name().to_string_lossy().into_owned();
        if beside.starts_with(&format!("{name}.")) && is_set_aside(&beside) && clear(&item.path()) {
            fs::remove_dir_all(item.path()).map_err(&io)?;
        }
    }
    Ok(dropped)
}

/// A folder a restore left beside a vault: not a vault to list.
pub fn is_set_aside(folder: &str) -> bool {
    folder.contains(".replaced-") || folder.contains(".restoring-")
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: i64 = 24 * HOUR_MS;

    #[test]
    fn a_backup_is_due_by_its_schedule() {
        let now = 100 * DAY;
        assert!(!due(BackupEvery::Never, None, now));
        assert!(due(BackupEvery::Daily, None, now));
        assert!(!due(BackupEvery::Daily, Some(now - 19 * HOUR_MS), now));
        assert!(due(BackupEvery::Daily, Some(now - 21 * HOUR_MS), now));
        assert!(!due(BackupEvery::Weekly, Some(now - 6 * DAY), now));
        assert!(due(BackupEvery::Weekly, Some(now - 7 * DAY), now));
    }

    #[test]
    fn retention_keeps_the_seven_newest_then_one_a_week_for_four_weeks() {
        let now = 1000 * DAY;
        // One backup a day for sixty days, newest first.
        let ats: Vec<i64> = (0..60).map(|days| now - days * DAY).collect();
        let kept: Vec<i64> = ats
            .iter()
            .zip(keep(&ats, now))
            .filter(|(_, keep)| *keep)
            .map(|(at, _)| (now - at) / DAY)
            .collect();
        // Days 0 to 6, then the newest of each of the four weeks after them.
        assert_eq!(kept, vec![0, 1, 2, 3, 4, 5, 6, 7, 14, 21, 28]);

        // Few backups: all stay. Sparse ones: a week with none is not counted.
        assert_eq!(keep(&ats[..5], now), vec![true; 5]);
        let sparse: Vec<i64> = [0, 1, 2, 3, 4, 5, 6, 40, 41, 80, 120, 160, 200].map(|d| now - d * DAY).to_vec();
        let kept: Vec<i64> = sparse
            .iter()
            .zip(keep(&sparse, now))
            .filter(|(_, keep)| *keep)
            .map(|(at, _)| (now - at) / DAY)
            .collect();
        assert_eq!(kept, vec![0, 1, 2, 3, 4, 5, 6, 40, 80, 120, 160]);
    }

    #[test]
    fn a_vault_id_that_is_not_one_folder_name_is_refused() {
        for bad in ["", ".", "..", "a/b", "a\\b", "../x", "x.", "x ", "C:x", "a\nb"] {
            assert!(!safe_segment(bad), "{bad:?}");
        }
        assert!(safe_segment("b6f1c1a2-2d3e-4a5b-8c9d-0e1f2a3b4c5d"));
        assert!(safe_segment("old vault"));
    }
}
