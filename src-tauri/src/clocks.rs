//! The highest clock this computer has seen in each log of each vault, kept
//! in the config folder. A log never ends lower than it once did (a
//! compaction keeps its last clock), so one that does, or that is gone, was
//! cut back or swapped for an older copy: the vault's folder alone cannot
//! tell, and whoever can write to it could otherwise take changes back unseen.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use crate::disk;
use crate::error::{CoreError, Result};

pub const FILE: &str = "clocks.json";

/// By device id: the highest clock its log has shown.
pub type Marks = BTreeMap<String, u64>;

fn all(config: &Path) -> BTreeMap<String, Marks> {
    fs::read(config.join(FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn save_all(config: &Path, all: &BTreeMap<String, Marks>) -> Result<()> {
    let json = serde_json::to_vec_pretty(all).expect("clocks serialize");
    disk::write_atomic(&config.join(FILE), &json).map_err(CoreError::io("note what this vault held"))
}

pub fn load(config: &Path, vault: &str) -> Marks {
    all(config).remove(vault).unwrap_or_default()
}

/// What the vault's logs show now: once a log cut back has been told of,
/// it is the new mark, and the person is not told again at every open.
pub fn save(config: &Path, vault: &str, marks: &Marks) -> Result<()> {
    let mut all = all(config);
    if all.get(vault) == Some(marks) {
        return Ok(());
    }
    all.insert(vault.to_string(), marks.clone());
    save_all(config, &all)
}

/// A vault that was deleted, or put back from a backup by its owner.
pub fn forget(config: &Path, vault: &str) -> Result<()> {
    let mut all = all(config);
    match all.remove(vault) {
        Some(_) => save_all(config, &all),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marks_are_kept_by_vault_and_forgotten() {
        let d = tempfile::tempdir().unwrap();
        assert!(load(d.path(), "v").is_empty());
        let marks = Marks::from([("a".to_string(), 7), ("b".to_string(), 3)]);
        save(d.path(), "v", &marks).unwrap();
        save(d.path(), "w", &Marks::from([("a".to_string(), 1)])).unwrap();
        assert_eq!(load(d.path(), "v"), marks);
        forget(d.path(), "v").unwrap();
        forget(d.path(), "never there").unwrap();
        assert!(load(d.path(), "v").is_empty());
        assert_eq!(load(d.path(), "w").len(), 1);
    }
}
