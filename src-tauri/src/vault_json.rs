//! `vault.json`: a vault's description, in clear text so the list of vaults
//! can be drawn before any password is typed. Never holds a key: only the
//! data key wrapped in its slots.

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::crypto::KdfParams;
use crate::disk;
use crate::error::{CoreError, Result};
use crate::keys::Slots;
use crate::model::Hue;

pub const FILE: &str = "vault.json";
pub const FORMAT: u32 = 2;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Description {
    pub format: u32,
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub color: Hue,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub created: i64,
    pub protected: bool,
    /// The Argon2id parameters both slots are derived with.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kdf: Option<KdfParams>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slots: Option<Slots>,
}

impl Description {
    /// What opening a protected vault needs. A description that says
    /// "protected" without them is damaged, not open to everyone.
    pub fn protection(&self) -> Result<Option<(&KdfParams, &Slots)>> {
        match (self.protected, &self.kdf, &self.slots) {
            (false, _, _) => Ok(None),
            (true, Some(kdf), Some(slots)) => Ok(Some((kdf, slots))),
            _ => Err(CoreError::damaged("The vault's description is damaged.")),
        }
    }
}

/// `None`: there is no format-2 description here (no file, not JSON, or
/// another format).
pub fn read(dir: &Path) -> Option<Description> {
    let bytes = disk::read_file(&dir.join(FILE), disk::MAX_DESCRIPTION).ok()?;
    serde_json::from_slice::<Description>(&bytes)
        .ok()
        .filter(|d| d.format == FORMAT)
}

pub fn write(dir: &Path, description: &Description) -> Result<()> {
    let json = serde_json::to_vec_pretty(description).expect("a description serializes");
    disk::write_atomic(&dir.join(FILE), &json).map_err(CoreError::io("save the vault's description"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn plain() -> Description {
        Description {
            format: FORMAT,
            id: "v".into(),
            name: "Work".into(),
            color: Hue::Mint,
            icon: None,
            created: 5,
            protected: false,
            kdf: None,
            slots: None,
        }
    }

    #[test]
    fn it_round_trips_and_an_unprotected_one_has_no_slots() {
        let d = tempfile::tempdir().unwrap();
        write(d.path(), &plain()).unwrap();
        assert_eq!(read(d.path()), Some(plain()));
        let raw = fs::read_to_string(d.path().join(FILE)).unwrap();
        assert!(raw.contains("\"format\": 2"));
        assert!(!raw.contains("slots") && !raw.contains("kdf"));
    }

    #[test]
    fn another_format_or_no_file_is_not_a_description() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(read(d.path()), None);
        // Format 1's unprotected data file has the same name.
        fs::write(d.path().join(FILE), br#"{"folders":[],"notes":[]}"#).unwrap();
        assert_eq!(read(d.path()), None);
        fs::write(d.path().join(FILE), br#"{"format":3,"id":"v","name":"x","protected":false}"#)
            .unwrap();
        assert_eq!(read(d.path()), None);
    }

    #[test]
    fn protected_without_slots_is_damage() {
        let broken = Description {
            protected: true,
            ..plain()
        };
        assert!(broken.protection().is_err());
        assert_eq!(plain().protection().unwrap(), None);
    }
}
