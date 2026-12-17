//! The project's most valuable test.
//!
//! The product's promise from end to end, through the surface the commands
//! call: create, write, close, reopen, and everything is intact.

use std::fs;
use std::path::Path;

use wnotes_lib::crypto::KdfParams;
use wnotes_lib::error::Code;
use wnotes_lib::library::{Library, NewVault};
use wnotes_lib::model::{now_ms, Folder, Hue, Note, Sort, VaultSettings};
use wnotes_lib::session::Session;

/// Cheap parameters: the test checks the cycle, not the cost of the KDF.
/// The real values are checked in `crypto::tests`.
const TEST_KDF: KdfParams = KdfParams {
    m_cost: 1024,
    t_cost: 1,
    p_cost: 1,
};

fn library(root: &Path) -> Library {
    Library {
        home: root.join("WNotes"),
        config: root.join("config"),
        kdf: TEST_KDF,
    }
}

fn new<'a>(name: &'a str, password: Option<&'a str>) -> NewVault<'a> {
    NewVault {
        name,
        password,
        color: Hue::Sky,
        icon: Some("briefcase".into()),
        dir: None,
    }
}

fn note(id: &str, title: &str, body: &str) -> Note {
    Note {
        id: id.into(),
        title: title.into(),
        body: body.into(),
        created: 1000,
        updated: 2000,
        ..Note::default()
    }
}

/// Every byte of every file under `dir`.
fn all_bytes(dir: &Path) -> Vec<u8> {
    let mut bytes = Vec::new();
    for item in fs::read_dir(dir).unwrap() {
        let path = item.unwrap().path();
        if path.is_dir() {
            bytes.extend(all_bytes(&path));
        } else {
            bytes.extend(fs::read(&path).unwrap());
        }
    }
    bytes
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    !needle.is_empty() && haystack.windows(needle.len()).any(|w| w == needle)
}

#[test]
fn create_write_close_reopen_and_the_notes_are_intact() {
    let dir = tempfile::tempdir().unwrap();
    let lib = library(dir.path());
    let mut s = Session::default();
    let password = "a long and good password";

    // --- Session 1: create the vault and write to it ------------------------
    let created = lib.create(&mut s, new("Work", Some(password))).unwrap();
    let id = created.entry.id.clone();
    assert!(created.state.notes.is_empty());
    assert!(created.recovery_key.is_some());

    let folder = Folder {
        id: "folder-1".into(),
        name: "Clients".into(),
        order: 1.0,
        color: Some(Hue::Amber),
        ..Folder::default()
    };
    let meeting = Note {
        folder: Some(folder.id.clone()),
        pinned: true,
        ..note("note-1", "Meeting with the client", "## Points\n\nDue in 15 working days. #deadline")
    };
    let checklist = Note {
        daily: Some("2026-12-17".into()),
        ..note("note-2", "Closing checklist", "- [x] Sign the minutes\n- [ ] Confirm the deposit @due(2026-12-20)")
    };
    let settings = VaultSettings {
        sort: Sort::Title,
        inbox: Some(folder.id.clone()),
        ..VaultSettings::default()
    };
    let picture = b"the bytes of a scanned contract".to_vec();
    let attachment = {
        let store = s.store().unwrap();
        // Twenty minutes ago: far enough from the next save to stay in the history.
        let earlier = now_ms() - 20 * 60 * 1000;
        store.put_folders(earlier, std::slice::from_ref(&folder)).unwrap();
        store.put_notes(earlier, &[meeting.clone(), checklist.clone()]).unwrap();
        store.put_settings(earlier, &settings).unwrap();
        // A second save of the same note: the first becomes history.
        let revised = Note {
            body: "## Points\n\nDue in 10 working days. #deadline".into(),
            ..meeting.clone()
        };
        store.put_notes(now_ms(), &[revised]).unwrap();
        store.add_attachment(now_ms(), "contract.png", "image/png", &picture).unwrap()
    };
    lib.close(&mut s); // the key leaves memory: the same as closing the app
    assert!(!s.is_open());

    // --- Nothing on disk is readable -----------------------------------------
    let raw = all_bytes(&lib.root().join(&id));
    for secret in [
        "Meeting with the client",
        "working days",
        "Sign the minutes",
        "Clients",
        "contract.png",
        "scanned contract",
        password,
        created.recovery_key.as_ref().unwrap().as_str(),
    ] {
        assert!(!contains(&raw, secret.as_bytes()), "{secret:?} is readable on disk");
    }
    // Only the description is in clear text, to draw the list before a password.
    assert!(contains(&raw, b"\"name\": \"Work\""));

    // --- Session 2: reopen ---------------------------------------------------
    assert_eq!(lib.open(&mut s, &id, Some("something else")).unwrap_err().code, Code::WrongPassword);
    assert!(!s.is_open());
    s.locked_until = None; // skip the backoff wait

    let reopened = lib.open(&mut s, &id, Some(password)).unwrap();
    assert_eq!(reopened.entry, created.entry);
    assert_eq!(reopened.recovery_key, None);
    let revised = Note {
        body: "## Points\n\nDue in 10 working days. #deadline".into(),
        ..meeting.clone()
    };
    assert_eq!(reopened.state.notes, vec![revised, checklist]);
    assert_eq!(reopened.state.folders, vec![folder]);
    assert_eq!(reopened.state.settings, settings);
    assert_eq!(reopened.state.attachments, vec![attachment.clone()]);

    let store = s.store().unwrap();
    assert_eq!(store.attachment(&attachment.id).unwrap().1, picture);
    let history = store.versions("note-1");
    assert_eq!(history.len(), 1);
    assert_eq!(store.version("note-1", &history[0].rev).unwrap(), meeting);
}

#[test]
fn two_vaults_live_side_by_side_with_independent_protection() {
    let dir = tempfile::tempdir().unwrap();
    let lib = library(dir.path());
    let mut s = Session::default();

    let work = lib.create(&mut s, new("Work", Some("work password"))).unwrap().entry;
    s.store().unwrap().put_notes(now_ms(), &[note("n", "Mendoza", "")]).unwrap();

    // Creating the second closes the first.
    let home = lib.create(&mut s, new("Home", None)).unwrap().entry;
    assert_eq!(s.current().unwrap().vault_id(), home.id);
    s.store().unwrap().put_notes(now_ms(), &[note("n", "Groceries", "")]).unwrap();
    lib.close(&mut s);

    let listed: Vec<_> = lib.list().unwrap().into_iter().map(|e| (e.name, e.protected)).collect();
    assert_eq!(listed, vec![("Home".to_string(), false), ("Work".to_string(), true)]);

    assert_eq!(lib.open(&mut s, &work.id, Some("nope nope")).unwrap_err().code, Code::WrongPassword);
    s.locked_until = None;
    let reopened = lib.open(&mut s, &work.id, Some("work password")).unwrap();
    assert_eq!(reopened.state.notes[0].title, "Mendoza");
    let reopened = lib.open(&mut s, &home.id, None).unwrap();
    assert_eq!(reopened.state.notes[0].title, "Groceries");

    // The unprotected vault is readable, and holds nothing of the protected one.
    let home_raw = all_bytes(&lib.root().join(&home.id));
    assert!(contains(&home_raw, b"Groceries"));
    assert!(!contains(&home_raw, b"Mendoza"));
    assert!(!contains(&all_bytes(&lib.root().join(&work.id)), b"Mendoza"));
}

#[test]
fn a_large_vault_round_trips_intact() {
    let dir = tempfile::tempdir().unwrap();
    let lib = library(dir.path());
    let mut s = Session::default();
    let id = lib.create(&mut s, new("Archive", Some("long password"))).unwrap().entry.id;

    let mut notes: Vec<Note> = (0..2000)
        .map(|i| note(&format!("note-{i:04}"), &format!("Note {i}"), &"content ".repeat(40)))
        .collect();
    s.store().unwrap().put_notes(now_ms(), &notes).unwrap();
    // One by one, as a person's saves arrive.
    for note in notes.iter_mut().take(50) {
        note.body.push_str("edited");
        s.store().unwrap().put_notes(now_ms(), std::slice::from_ref(note)).unwrap();
    }
    lib.close(&mut s);

    let reopened = lib.open(&mut s, &id, Some("long password")).unwrap();
    assert_eq!(reopened.state.notes.len(), 2000);
    assert_eq!(reopened.state.notes, notes);
}
