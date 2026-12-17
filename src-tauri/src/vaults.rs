//! The `vaults\` directory: one sub-directory per vault, each described by
//! its own `meta.json`. Knows nothing about cryptography.
//!
//! The directory name is the vault id. Names live in `meta.json` in clear
//! text so the list renders without a password; contents never do.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::vault_file;

pub const META_FILE: &str = "meta.json";
pub const ENCRYPTED_FILE: &str = "vault.wnotes";
pub const PLAIN_FILE: &str = "vault.json";
pub const MAX_NAME: usize = 60;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultMeta {
    pub id: String,
    pub name: String,
    pub protected: bool,
    /// Unix milliseconds.
    pub created: i64,
}

/// What the vault list shows. `damaged` marks a directory whose `meta.json`
/// cannot be read: it is listed anyway so it can be deleted, never hidden.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultEntry {
    pub id: String,
    pub name: String,
    pub protected: bool,
    pub created: i64,
    pub damaged: bool,
}

impl From<VaultMeta> for VaultEntry {
    fn from(m: VaultMeta) -> Self {
        Self {
            id: m.id,
            name: m.name,
            protected: m.protected,
            created: m.created,
            damaged: false,
        }
    }
}

/// Characters Windows forbids in a path segment.
const FORBIDDEN_CHARS: &[char] = &['<', '>', ':', '"', '/', '\\', '|', '?', '*'];

/// Windows device names: reserved whatever the case and whatever comes after
/// the first `.` (`NUL.txt` still names the NUL device).
const RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// The id comes from the WebView, so it must not be able to name anything
/// outside the root. This also guards against Windows' habit of silently
/// stripping trailing dots/spaces from a path segment, which would otherwise
/// let an id like `"..."` or `" "` resolve to the vaults root itself (and
/// `".. "` to its parent) — `Library::delete` would then `remove_dir_all` it.
fn is_valid_id(id: &str) -> bool {
    if id.is_empty() || id == "." || id == ".." {
        return false;
    }
    // Windows drops trailing dots/spaces from a segment before resolving it.
    if id.ends_with('.') || id.ends_with(' ') {
        return false;
    }
    if id.chars().any(|c| c.is_control() || FORBIDDEN_CHARS.contains(&c)) {
        return false;
    }
    // A device name is reserved whether or not it has an extension.
    let stem = id.split('.').next().unwrap_or(id);
    if RESERVED_NAMES.iter().any(|r| r.eq_ignore_ascii_case(stem)) {
        return false;
    }
    true
}

pub fn vault_dir(root: &Path, id: &str) -> Result<PathBuf, String> {
    if !is_valid_id(id) {
        return Err("Invalid vault id.".into());
    }
    Ok(root.join(id))
}

pub fn read_meta(dir: &Path) -> Result<VaultMeta, String> {
    let bytes = fs::read(dir.join(META_FILE))
        .map_err(|e| format!("Could not read the vault's description: {e}"))?;
    serde_json::from_slice(&bytes)
        .map_err(|_| "The vault's description is unreadable.".to_string())
}

/// No backup: a stray `meta.json.bak` would leave the previous name behind
/// after a rename, with nothing that ever reads it back.
pub fn write_meta(dir: &Path, meta: &VaultMeta) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(meta).map_err(|e| e.to_string())?;
    vault_file::replace_atomic(&dir.join(META_FILE), &json).map_err(|e| e.to_string())
}

pub fn list(root: &Path) -> Result<Vec<VaultEntry>, String> {
    let read = match fs::read_dir(root) {
        Ok(r) => r,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(format!("Could not read the vaults folder: {e}")),
    };
    let mut out = Vec::new();
    for item in read.flatten() {
        if !item.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let id = item.file_name().to_string_lossy().into_owned();
        let entry = match read_meta(&item.path()) {
            // The directory name is authoritative for the id.
            Ok(meta) => VaultEntry {
                id,
                ..VaultEntry::from(meta)
            },
            Err(_) => VaultEntry {
                name: id.clone(),
                id,
                protected: false,
                created: 0,
                damaged: true,
            },
        };
        out.push(entry);
    }
    out.sort_by_key(|v| v.name.to_lowercase());
    Ok(out)
}

pub fn validate_name(
    name: &str,
    existing: &[VaultEntry],
    except_id: Option<&str>,
) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("The vault needs a name.".into());
    }
    if name.chars().count() > MAX_NAME {
        return Err(format!("The name can be at most {MAX_NAME} characters."));
    }
    let lower = name.to_lowercase();
    let taken = existing
        .iter()
        .any(|v| Some(v.id.as_str()) != except_id && v.name.to_lowercase() == lower);
    if taken {
        return Err("A vault with that name already exists.".into());
    }
    Ok(name.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn meta(id: &str, name: &str) -> VaultMeta {
        VaultMeta {
            id: id.into(),
            name: name.into(),
            protected: false,
            created: 1,
        }
    }

    #[test]
    fn a_missing_root_lists_nothing() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(list(&d.path().join("vaults")).unwrap(), vec![]);
    }

    #[test]
    fn list_reads_every_meta_sorted_by_name() {
        let d = tempfile::tempdir().unwrap();
        write_meta(&d.path().join("b"), &meta("b", "zeta")).unwrap();
        write_meta(&d.path().join("a"), &meta("a", "Alpha")).unwrap();
        let names: Vec<_> = list(d.path()).unwrap().into_iter().map(|v| v.name).collect();
        assert_eq!(names, vec!["Alpha", "zeta"]);
    }

    #[test]
    fn a_directory_with_unreadable_meta_is_listed_as_damaged() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().join("broken");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(META_FILE), b"{ not json").unwrap();
        let entries = list(d.path()).unwrap();
        assert_eq!(entries.len(), 1);
        assert!(entries[0].damaged);
        assert_eq!(entries[0].id, "broken");
    }

    #[test]
    fn loose_files_in_the_root_are_ignored() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("stray.txt"), b"x").unwrap();
        assert!(list(d.path()).unwrap().is_empty());
    }

    #[test]
    fn meta_round_trips() {
        let d = tempfile::tempdir().unwrap();
        let m = meta("id1", "Work");
        write_meta(d.path(), &m).unwrap();
        assert_eq!(read_meta(d.path()).unwrap(), m);
    }

    #[test]
    fn names_are_trimmed_and_bounded() {
        assert_eq!(validate_name("  Work  ", &[], None).unwrap(), "Work");
        assert!(validate_name("   ", &[], None).is_err());
        assert!(validate_name(&"x".repeat(MAX_NAME), &[], None).is_ok());
        assert!(validate_name(&"x".repeat(MAX_NAME + 1), &[], None).is_err());
        // Counted in characters, not bytes.
        assert!(validate_name(&"ñ".repeat(MAX_NAME), &[], None).is_ok());
    }

    #[test]
    fn duplicate_names_are_rejected_case_insensitively_except_for_itself() {
        let existing = vec![VaultEntry::from(meta("a", "Work"))];
        assert!(validate_name("work", &existing, None).is_err());
        assert!(validate_name("WORK", &existing, Some("a")).is_ok());
        assert!(validate_name("Home", &existing, None).is_ok());
    }

    #[test]
    fn ids_that_escape_the_root_are_rejected() {
        let root = Path::new("root");
        assert!(vault_dir(root, "..").is_err());
        assert!(vault_dir(root, ".").is_err());
        assert!(vault_dir(root, "").is_err());
        assert!(vault_dir(root, "a/b").is_err());
        assert!(vault_dir(root, "a\\b").is_err());
        assert!(vault_dir(root, "C:x").is_err());
        assert_eq!(vault_dir(root, "abc-123").unwrap(), root.join("abc-123"));
    }

    /// Windows strips trailing dots/spaces from a path segment before
    /// resolving it, so `"..."`, `" "` and `".. "` would otherwise land on
    /// the vaults root or its parent.
    #[test]
    fn ids_windows_would_normalise_away_are_rejected() {
        let root = Path::new("root");
        for id in ["...", " ", ".. ", "a.", "a "] {
            assert!(vault_dir(root, id).is_err(), "expected {id:?} to be rejected");
        }
    }

    #[test]
    fn ids_with_forbidden_characters_are_rejected() {
        let root = Path::new("root");
        assert!(vault_dir(root, "a<b").is_err());
        assert!(vault_dir(root, "a\u{1}").is_err());
    }

    #[test]
    fn windows_reserved_device_names_are_rejected_case_insensitively_with_or_without_extension() {
        let root = Path::new("root");
        assert!(vault_dir(root, "CON").is_err());
        assert!(vault_dir(root, "con").is_err());
        assert!(vault_dir(root, "nul.txt").is_err());
        assert!(vault_dir(root, "LPT1").is_err());
    }

    #[test]
    fn ordinary_directory_names_stay_valid() {
        let root = Path::new("root");
        assert_eq!(vault_dir(root, "broken").unwrap(), root.join("broken"));
        let uuid = "b6f1c1a2-2d3e-4a5b-8c9d-0e1f2a3b4c5d";
        assert_eq!(vault_dir(root, uuid).unwrap(), root.join(uuid));
    }
}
