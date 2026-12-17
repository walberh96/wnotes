//! A `.wnote` file: notes and the attachments they refer to, encrypted with
//! a password of its own, to hand to someone else.
//!
//! `WNSHARE1`, the Argon2 costs (three `u32` LE), a salt (16 bytes), then
//! `nonce | ciphertext and tag` with all of that header as associated data.
//! Inside: `u32` LE length of a JSON `{ notes, attachments }`, the JSON,
//! then each attachment's bytes in order.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::crypto::{self, derive_key, random_salt, KdfParams, SALT_LEN};
use crate::disk;
use crate::error::{Code, CoreError, Result};
use crate::keys::{check_kdf, WRONG_PASSWORD};
use crate::library::MIN_PASSWORD;
use crate::model::{new_id, Attachment, Note};
use crate::store::{blob_ids, Store, BLOB_LINK};

const MAGIC: &[u8; 8] = b"WNSHARE1";
const HEADER_LEN: usize = MAGIC.len() + 12 + SALT_LEN;

#[derive(Serialize, Deserialize)]
struct Contents {
    notes: Vec<Note>,
    attachments: Vec<Attachment>,
}

/// A shared file, decrypted and not yet taken into a vault.
pub struct Shared {
    contents: Contents,
    /// Every attachment's bytes, one after the other.
    bytes: Vec<u8>,
}

fn unreadable() -> CoreError {
    CoreError::damaged("That file is not a shared note, or it is damaged.")
}

/// Writes `notes`, with the attachments of `store` their bodies refer to.
pub fn write(store: &Store, path: &Path, password: &str, notes: &[Note], kdf: &KdfParams) -> Result<()> {
    if password.chars().count() < MIN_PASSWORD {
        return Err(CoreError::invalid(format!(
            "The password must be at least {MIN_PASSWORD} characters."
        )));
    }
    let mut attachments: Vec<Attachment> = Vec::new();
    let mut bytes: Vec<u8> = Vec::new();
    for id in notes.iter().flat_map(|note| blob_ids(&note.body)) {
        if attachments.iter().any(|a| a.id == id) {
            continue;
        }
        // A link to an attachment the vault no longer has is shared as it is.
        if let Ok((attachment, content)) = store.attachment(id) {
            attachments.push(Attachment {
                size: content.len() as u64,
                ..attachment
            });
            bytes.extend(content);
        }
    }
    let failed = || CoreError::new(Code::Io, "Could not prepare the shared file.");
    let json = serde_json::to_vec(&Contents {
        notes: notes.to_vec(),
        attachments,
    })
    .map_err(|_| failed())?;
    let mut plain = (json.len() as u32).to_le_bytes().to_vec();
    plain.extend(json);
    plain.extend(bytes);

    let salt = random_salt();
    let mut file = MAGIC.to_vec();
    for cost in [kdf.m_cost, kdf.t_cost, kdf.p_cost] {
        file.extend_from_slice(&cost.to_le_bytes());
    }
    file.extend_from_slice(&salt);
    let key = derive_key(password, &salt, kdf).map_err(|_| failed())?;
    let sealed = crypto::seal(&key, &file, &plain).map_err(|_| failed())?;
    file.extend(sealed);
    disk::write_atomic(path, &file).map_err(CoreError::io("write the shared file"))
}

/// Decrypts a shared file. A password that does not open it is
/// `wrong-password`, for the backoff to count. `own` is the key settings
/// this app writes: the file's are checked against them.
pub fn open(path: &Path, password: &str, own: &KdfParams) -> Result<Shared> {
    let file = fs::read(path).map_err(CoreError::io("read the shared file"))?;
    if file.len() < HEADER_LEN || &file[..MAGIC.len()] != MAGIC {
        return Err(unreadable());
    }
    let cost = |at: usize| u32::from_le_bytes(file[at..at + 4].try_into().expect("four bytes"));
    let kdf = KdfParams {
        m_cost: cost(8),
        t_cost: cost(12),
        p_cost: cost(16),
    };
    check_kdf(&kdf, own)?;
    let salt: [u8; SALT_LEN] = file[20..HEADER_LEN].try_into().expect("sixteen bytes");
    let key = derive_key(password, &salt, &kdf).map_err(|_| unreadable())?;
    let plain = crypto::open(&key, &file[..HEADER_LEN], &file[HEADER_LEN..])
        .map_err(|_| CoreError::new(Code::WrongPassword, WRONG_PASSWORD))?;

    let length = plain.get(..4).ok_or_else(unreadable)?;
    let length = u32::from_le_bytes(length.try_into().expect("four bytes")) as usize;
    let json = plain.get(4..4 + length).ok_or_else(unreadable)?;
    let contents: Contents = serde_json::from_slice(json).map_err(|_| unreadable())?;
    let bytes = plain[4 + length..].to_vec();
    // Added with care: sizes that wrap around would pass for the bytes there are.
    let declared = contents.attachments.iter().try_fold(0u64, |sum, a| sum.checked_add(a.size));
    if declared != Some(bytes.len() as u64) {
        return Err(unreadable());
    }
    Ok(Shared { contents, bytes })
}

/// Adds the shared attachments to `store` and answers with the notes under
/// new ids, their links pointing at the new attachments. The notes are not
/// written: whoever asked decides where they go.
pub fn take(store: &mut Store, shared: Shared, now: i64) -> Result<Vec<Note>> {
    let mut notes = shared.contents.notes;
    let mut at = 0;
    for attachment in &shared.contents.attachments {
        let content = &shared.bytes[at..at + attachment.size as usize];
        at += attachment.size as usize;
        let added = store.add_attachment(now, &attachment.name, &attachment.mime, content)?;
        let (old, new) = (format!("{BLOB_LINK}{}", attachment.id), format!("{BLOB_LINK}{}", added.id));
        for note in &mut notes {
            note.body = note.body.replace(&old, &new);
        }
    }
    for note in &mut notes {
        note.id = new_id();
        // Its folder and its place in the trash were the sender's.
        note.folder = None;
        note.deleted = None;
    }
    Ok(notes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::random_key;
    use crate::store::tests::{contains, device, note};

    const TEST_KDF: KdfParams = KdfParams {
        m_cost: 1024,
        t_cost: 1,
        p_cost: 1,
    };

    #[test]
    fn notes_and_their_attachments_travel_between_two_vaults() {
        let d = tempfile::tempdir().unwrap();
        let mut sender = Store::open(&d.path().join("a"), "a", Some(random_key()), device("a"), 0).unwrap();
        let picture = sender.add_attachment(1, "scan.png", "image/png", b"picture bytes").unwrap();
        let file_ = sender.add_attachment(1, "terms.pdf", "application/pdf", b"pdf bytes").unwrap();
        sender.add_attachment(1, "private.txt", "text/plain", b"not shared").unwrap();
        let first = Note {
            body: format!("![scan]({BLOB_LINK}{}) and again ![scan]({BLOB_LINK}{})", picture.id, picture.id),
            folder: Some("a folder of the sender".into()),
            deleted: Some(5),
            ..note("n1", "Mendoza contract")
        };
        let second = Note {
            body: format!("[terms]({BLOB_LINK}{}) and a link to one that is gone ({BLOB_LINK}{})", file_.id, new_id()),
            ..note("n2", "Terms")
        };
        let path = d.path().join("shared.wnote");
        write(&sender, &path, "long password", &[first.clone(), second.clone()], &TEST_KDF).unwrap();

        // The file shows nothing of what it holds.
        let raw = fs::read(&path).unwrap();
        assert!(raw.starts_with(MAGIC));
        for secret in ["Mendoza", "scan.png", "picture bytes", "pdf bytes", "long password"] {
            assert!(!contains(&raw, secret.as_bytes()), "{secret:?} is readable");
        }
        assert!(!contains(&raw, b"not shared"));

        let mut receiver = Store::open(&d.path().join("b"), "b", None, device("b"), 0).unwrap();
        let notes = take(&mut receiver, open(&path, "long password", &TEST_KDF).unwrap(), 9).unwrap();
        assert_eq!(notes.len(), 2);
        let attachments = receiver.state().attachments;
        assert_eq!(attachments.len(), 2);
        let new_picture = attachments.iter().find(|a| a.name == "scan.png").unwrap();
        let new_file = attachments.iter().find(|a| a.name == "terms.pdf").unwrap();
        assert_eq!(new_picture.mime, "image/png");
        assert_ne!(new_picture.id, picture.id);
        assert_eq!(receiver.attachment(&new_picture.id).unwrap().1, b"picture bytes");
        assert_eq!(receiver.attachment(&new_file.id).unwrap().1, b"pdf bytes");

        // New ids, the sender's folder and trash left behind, links rewritten.
        assert_ne!(notes[0].id, "n1");
        assert_ne!(notes[0].id, notes[1].id);
        assert_eq!((notes[0].folder.clone(), notes[0].deleted), (None, None));
        assert_eq!(notes[0].title, "Mendoza contract");
        assert_eq!(notes[0].body, first.body.replace(&picture.id, &new_picture.id));
        assert!(notes[1].body.contains(&new_file.id) && !notes[1].body.contains(&file_.id));
        // Nothing was written as a note: that is for whoever asked.
        assert!(receiver.state().notes.is_empty());
    }

    #[test]
    fn a_wrong_password_a_short_one_and_a_file_that_is_not_one_are_told_apart() {
        let d = tempfile::tempdir().unwrap();
        let store = Store::open(&d.path().join("a"), "a", None, device("a"), 0).unwrap();
        let path = d.path().join("shared.wnote");
        assert_eq!(write(&store, &path, "short", &[], &TEST_KDF).unwrap_err().code, Code::Invalid);
        assert!(!path.exists());
        write(&store, &path, "long password", &[note("n", "x")], &TEST_KDF).unwrap();
        assert_eq!(open(&path, "another password", &TEST_KDF).err().unwrap().code, Code::WrongPassword);

        let mut bytes = fs::read(&path).unwrap();
        // The header is part of what is authenticated.
        bytes[20] ^= 1;
        fs::write(&path, &bytes).unwrap();
        assert_eq!(open(&path, "long password", &TEST_KDF).err().unwrap().code, Code::WrongPassword);
        fs::write(&path, b"WNSHARE1 and nothing else").unwrap();
        assert_eq!(open(&path, "long password", &TEST_KDF).err().unwrap().code, Code::Damaged);
        fs::write(&path, b"something else entirely, long enough to hold a header").unwrap();
        assert_eq!(open(&path, "long password", &TEST_KDF).err().unwrap().code, Code::Damaged);
    }

    #[test]
    fn attachment_sizes_that_overflow_are_damage_and_not_a_crash() {
        let d = tempfile::tempdir().unwrap();
        let salt = [7u8; SALT_LEN];
        let mut header = MAGIC.to_vec();
        for cost in [TEST_KDF.m_cost, TEST_KDF.t_cost, TEST_KDF.p_cost] {
            header.extend_from_slice(&cost.to_le_bytes());
        }
        header.extend_from_slice(&salt);
        // Two sizes that add up, modulo 2^64, to the no bytes that follow.
        let contents = br#"{"notes":[],"attachments":[{"id":"a","size":18446744073709551615},{"id":"b","size":1}]}"#;
        let mut plain = (contents.len() as u32).to_le_bytes().to_vec();
        plain.extend_from_slice(contents);
        let key = derive_key("long password", &salt, &TEST_KDF).unwrap();
        let mut file = header.clone();
        file.extend(crypto::seal(&key, &header, &plain).unwrap());
        let path = d.path().join("hostile.wnote");
        fs::write(&path, file).unwrap();
        assert_eq!(open(&path, "long password", &TEST_KDF).err().unwrap().code, Code::Damaged);
    }
}
