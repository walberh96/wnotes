//! Format 1, read only to convert it: a whole vault in one file, either
//! `vault.wnotes` (encrypted) or `vault.json` (plain) beside a `meta.json`,
//! and the first version's lone `vault.wnotes`.
//!
//! The encrypted file (little-endian):
//!
//! | Offset | Bytes | Field                    |
//! |--------|-------|--------------------------|
//! | 0      | 7     | magic `WNOTES1`          |
//! | 7      | 1     | format version           |
//! | 8      | 12    | Argon2 m, t and p costs  |
//! | 20     | 16    | salt                     |
//! | 36     | 24    | nonce                    |
//! | 60     | ..    | ciphertext + tag (16 B)  |

use std::path::Path;

use serde::Deserialize;

use crate::crypto::{decrypt, derive_key, KdfParams, NONCE_LEN, SALT_LEN};
use crate::disk::{self, with_suffix};
use crate::error::{Code, CoreError, Result};
use crate::keys::{check_kdf, WRONG_PASSWORD};
use crate::model::{Folder, Note};

pub const META_FILE: &str = "meta.json";
pub const ENCRYPTED_FILE: &str = "vault.wnotes";
pub const PLAIN_FILE: &str = "vault.json";
/// Format 2 needs the name `vault.json`: the old plain file is kept as this.
pub const KEPT_PLAIN_FILE: &str = "vault.v1.json";
/// And `meta.json` as this, so the folder is never taken for format 1 again.
pub const KEPT_META_FILE: &str = "meta.v1.json";

const MAGIC: &[u8; 7] = b"WNOTES1";
const VERSION: u8 = 1;
const HEADER_LEN: usize = 60;

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Meta {
    pub name: String,
    pub protected: bool,
    #[serde(default)]
    pub created: i64,
}

pub fn read_meta(dir: &Path) -> Option<Meta> {
    serde_json::from_slice(&disk::read_file(&dir.join(META_FILE), disk::MAX_DESCRIPTION).ok()?).ok()
}

#[derive(Debug, Deserialize)]
struct OldFolder {
    id: String,
    name: String,
    parent: Option<String>,
    #[serde(default)]
    order: f64,
}

#[derive(Debug, Deserialize)]
struct OldItem {
    text: String,
    done: bool,
}

#[derive(Debug, Deserialize)]
struct OldNote {
    id: String,
    folder: Option<String>,
    kind: String,
    title: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    items: Vec<OldItem>,
    #[serde(default)]
    created: i64,
    #[serde(default)]
    updated: i64,
}

#[derive(Debug, Deserialize)]
struct OldVault {
    #[serde(default)]
    folders: Vec<OldFolder>,
    #[serde(default)]
    notes: Vec<OldNote>,
}

/// A vault's folders and notes, as today's records.
#[derive(Debug, PartialEq)]
pub struct Converted {
    pub folders: Vec<Folder>,
    pub notes: Vec<Note>,
}

fn unreadable() -> CoreError {
    CoreError::damaged("The old vault's file cannot be read.")
}

fn read_file(file: &Path) -> Result<Vec<u8>> {
    disk::read_file(file, disk::MAX_LOG).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => CoreError::missing("The old vault's file is missing."),
        _ => CoreError::io("read the old vault's file")(e),
    })
}

fn convert(json: &[u8]) -> Result<Converted> {
    let old: OldVault = serde_json::from_slice(json).map_err(|_| unreadable())?;
    let folders = old
        .folders
        .into_iter()
        .map(|f| Folder {
            id: f.id,
            name: f.name,
            parent: f.parent,
            order: f.order,
            ..Folder::default()
        })
        .collect();
    let notes = old
        .notes
        .into_iter()
        .map(|n| Note {
            id: n.id,
            folder: n.folder,
            title: n.title,
            // A to-do list is now a note whose lines are tasks.
            body: if n.kind == "todo" { task_list(&n.items) } else { n.body },
            created: n.created,
            updated: n.updated,
            ..Note::default()
        })
        .collect();
    Ok(Converted { folders, notes })
}

fn task_list(items: &[OldItem]) -> String {
    items
        .iter()
        .map(|item| {
            // One item, one line: a line break inside it would end the task.
            let text = item.text.split_whitespace().collect::<Vec<_>>().join(" ");
            format!("- [{}] {text}", if item.done { 'x' } else { ' ' })
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Reads an encrypted file. A password that does not open it is
/// `wrong-password`, for the backoff to count.
pub fn read_encrypted(file: &Path, password: &str, own: &KdfParams) -> Result<Converted> {
    let bytes = read_file(file)?;
    if bytes.len() < HEADER_LEN || &bytes[..MAGIC.len()] != MAGIC || bytes[7] != VERSION {
        return Err(unreadable());
    }
    let cost = |at: usize| u32::from_le_bytes(bytes[at..at + 4].try_into().expect("four bytes"));
    let kdf = KdfParams {
        m_cost: cost(8),
        t_cost: cost(12),
        p_cost: cost(16),
    };
    let salt: [u8; SALT_LEN] = bytes[20..36].try_into().expect("sixteen bytes");
    let nonce: [u8; NONCE_LEN] = bytes[36..60].try_into().expect("twenty-four bytes");
    check_kdf(&kdf, own)?;
    let key = derive_key(password, &salt, &kdf).map_err(|_| unreadable())?;
    let json = decrypt(&key, &nonce, &bytes[HEADER_LEN..])
        .map_err(|_| CoreError::new(Code::WrongPassword, WRONG_PASSWORD))?;
    convert(&json)
}

pub fn read_plain(file: &Path) -> Result<Converted> {
    convert(&read_file(file)?)
}

/// Removes what a conversion kept of the old format. Kept files answer to
/// the old password, or to none: they must not outlive a change of password.
pub fn remove_kept(dir: &Path) -> Result<()> {
    let io = CoreError::io("remove the old version's copy of the vault");
    disk::remove_if_exists(&dir.join(KEPT_PLAIN_FILE)).map_err(&io)?;
    disk::remove_if_exists(&dir.join(ENCRYPTED_FILE)).map_err(&io)?;
    for file in [ENCRYPTED_FILE, PLAIN_FILE] {
        for suffix in ["bak", "corrupt"] {
            disk::remove_if_exists(&with_suffix(&dir.join(file), suffix)).map_err(&io)?;
        }
    }
    Ok(())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::fs;
    use crate::crypto::{encrypt, random_nonce, random_salt};

    pub const TEST_KDF: KdfParams = KdfParams {
        m_cost: 1024,
        t_cost: 1,
        p_cost: 1,
    };

    /// A vault as the old version saved it: a folder, a note in it, a to-do list.
    pub const OLD_JSON: &str = r#"{
        "folders": [{ "id": "f1", "name": "Trabajo", "parent": null, "order": 3 }],
        "notes": [
            { "id": "n1", "folder": "f1", "kind": "note", "title": "Reunion con cliente",
              "body": "Plazo de 15 dias habiles.", "items": [], "created": 1000, "updated": 2000 },
            { "id": "n2", "folder": null, "kind": "todo", "title": "Checklist de cierre",
              "body": "", "items": [
                { "id": "i1", "text": "Firmar el acta", "done": true },
                { "id": "i2", "text": "Confirmar\ndeposito", "done": false }
              ], "created": 1000, "updated": 3000 }
        ]
    }"#;

    /// The old version's encrypted file, byte for byte as it wrote it.
    pub fn encrypted_file(password: &str, json: &[u8]) -> Vec<u8> {
        let salt = random_salt();
        let nonce = random_nonce();
        let key = derive_key(password, &salt, &TEST_KDF).unwrap();
        let mut out = MAGIC.to_vec();
        out.push(VERSION);
        for cost in [TEST_KDF.m_cost, TEST_KDF.t_cost, TEST_KDF.p_cost] {
            out.extend_from_slice(&cost.to_le_bytes());
        }
        out.extend_from_slice(&salt);
        out.extend_from_slice(&nonce);
        out.extend(encrypt(&key, &nonce, json).unwrap());
        out
    }

    /// What `OLD_JSON` must become.
    pub fn assert_converted(folders: &[Folder], notes: &[Note]) {
        assert_eq!(
            folders,
            [Folder {
                id: "f1".into(),
                name: "Trabajo".into(),
                order: 3.0,
                ..Folder::default()
            }]
        );
        let mut notes = notes.to_vec();
        notes.sort_by(|a, b| a.id.cmp(&b.id));
        assert_eq!(
            notes,
            [
                Note {
                    id: "n1".into(),
                    folder: Some("f1".into()),
                    title: "Reunion con cliente".into(),
                    body: "Plazo de 15 dias habiles.".into(),
                    created: 1000,
                    updated: 2000,
                    ..Note::default()
                },
                Note {
                    id: "n2".into(),
                    title: "Checklist de cierre".into(),
                    body: "- [x] Firmar el acta\n- [ ] Confirmar deposito".into(),
                    created: 1000,
                    updated: 3000,
                    ..Note::default()
                },
            ]
        );
    }

    #[test]
    fn a_plain_file_converts_with_its_folders_notes_and_todo_items() {
        let d = tempfile::tempdir().unwrap();
        let file = d.path().join(PLAIN_FILE);
        fs::write(&file, OLD_JSON).unwrap();
        let converted = read_plain(&file).unwrap();
        assert_converted(&converted.folders, &converted.notes);
    }

    #[test]
    fn an_encrypted_file_converts_with_its_password_only() {
        let d = tempfile::tempdir().unwrap();
        let file = d.path().join(ENCRYPTED_FILE);
        fs::write(&file, encrypted_file("long password", OLD_JSON.as_bytes())).unwrap();
        let converted = read_encrypted(&file, "long password", &TEST_KDF).unwrap();
        assert_converted(&converted.folders, &converted.notes);
        assert_eq!(read_encrypted(&file, "another one", &TEST_KDF).unwrap_err().code, Code::WrongPassword);
    }

    #[test]
    fn a_file_that_is_not_an_old_vault_is_damage_and_no_file_is_missing() {
        let d = tempfile::tempdir().unwrap();
        let file = d.path().join(ENCRYPTED_FILE);
        assert_eq!(read_encrypted(&file, "pw", &TEST_KDF).unwrap_err().code, Code::Missing);
        fs::write(&file, vec![0u8; 200]).unwrap();
        assert_eq!(read_encrypted(&file, "pw", &TEST_KDF).unwrap_err().code, Code::Damaged);
        fs::write(&file, b"WNOTES1").unwrap();
        assert_eq!(read_encrypted(&file, "pw", &TEST_KDF).unwrap_err().code, Code::Damaged);
        fs::write(&file, b"{ not json").unwrap();
        assert_eq!(read_plain(&file).unwrap_err().code, Code::Damaged);
    }

    #[test]
    fn an_old_note_without_body_or_items_still_converts() {
        let json = br#"{"folders":[],"notes":[{"id":"a","folder":null,"kind":"note","title":"T","created":1,"updated":1}]}"#;
        assert_eq!(convert(json).unwrap().notes[0].body, "");
    }
}
