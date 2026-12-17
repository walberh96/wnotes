//! El test de mayor valor del proyecto.
//!
//! Prueba la promesa del producto de punta a punta en la capa donde vive la
//! durabilidad: escribir, cerrar, reabrir, desbloquear y recuperar intacto.

use wnotes_lib::crypto::{derive_key, random_salt, KdfParams};
use wnotes_lib::model::{new_id, Folder, Note, NoteKind, TodoItem, Vault};
use wnotes_lib::vault_file::{bak_path, read_body, read_header, write, VaultFileError};

/// Parametros baratos: el test verifica el ciclo, no el costo del KDF.
/// Los valores reales se comprueban en `crypto::tests`.
const TEST_KDF: KdfParams = KdfParams {
    m_cost: 1024,
    t_cost: 1,
    p_cost: 1,
};

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    !needle.is_empty() && haystack.windows(needle.len()).any(|w| w == needle)
}

#[test]
fn create_write_close_reopen_unlock_and_the_notes_are_intact() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("vault.wnotes");
    let password = "una contrasena larga y buena";

    // --- Sesion 1: crear la boveda y escribir contenido --------------------
    let salt = random_salt();
    let folder_id = new_id();
    let mut vault = Vault::new_empty();
    vault.folders.push(Folder {
        id: folder_id.clone(),
        name: "Trabajo".into(),
        parent: None,
        order: 0,
    });
    vault.notes.push(Note {
        id: new_id(),
        folder: Some(folder_id.clone()),
        kind: NoteKind::Note,
        title: "Reunion con cliente".into(),
        body: "## Puntos\n\nPlazo de 15 dias habiles.".into(),
        items: vec![],
        created: 1000,
        updated: 2000,
    });
    vault.notes.push(Note {
        id: new_id(),
        folder: Some(folder_id),
        kind: NoteKind::Todo,
        title: "Checklist de cierre".into(),
        body: String::new(),
        items: vec![
            TodoItem {
                id: new_id(),
                text: "Firmar el acta".into(),
                done: true,
            },
            TodoItem {
                id: new_id(),
                text: "Confirmar deposito".into(),
                done: false,
            },
        ],
        created: 1000,
        updated: 3000,
    });

    {
        let key = derive_key(password, &salt, &TEST_KDF).unwrap();
        let json = serde_json::to_vec(&vault).unwrap();
        write(&path, &key, &TEST_KDF, &salt, &json).unwrap();
    } // la clave sale de alcance y se borra: equivale a cerrar la app

    // --- El archivo en disco no filtra nada en claro -----------------------
    let raw = std::fs::read(&path).unwrap();
    assert!(!contains(&raw, b"Reunion con cliente"));
    assert!(!contains(&raw, b"Firmar el acta"));
    assert!(!contains(&raw, b"Trabajo"));
    assert!(!contains(&raw, b"Plazo de 15 dias"));
    assert!(!contains(&raw, password.as_bytes()));

    // --- Sesion 2: reabrir y desbloquear -----------------------------------
    let header = read_header(&path).unwrap();
    let key = derive_key(password, &header.salt, &header.kdf).unwrap();
    let body = read_body(&path, &key, &header).unwrap();
    let reopened: Vault = serde_json::from_slice(&body).unwrap();

    assert_eq!(reopened, vault);
    assert_eq!(reopened.notes.len(), 2);
    assert_eq!(reopened.folders[0].name, "Trabajo");
    assert_eq!(reopened.notes[1].items[0].text, "Firmar el acta");
    assert!(reopened.notes[1].items[0].done);
    assert!(!reopened.notes[1].items[1].done);

    // --- Una contrasena incorrecta no abre nada ----------------------------
    let bad = derive_key("otra cosa", &header.salt, &header.kdf).unwrap();
    assert!(matches!(
        read_body(&path, &bad, &header),
        Err(VaultFileError::Decrypt)
    ));
}

#[test]
fn a_second_save_keeps_the_previous_version_recoverable() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("vault.wnotes");
    let salt = random_salt();
    let key = derive_key("pw", &salt, &TEST_KDF).unwrap();

    let mut v = Vault::new_empty();
    v.notes.push(Note {
        id: new_id(),
        folder: None,
        kind: NoteKind::Note,
        title: "v1".into(),
        body: "primera version".into(),
        items: vec![],
        created: 1,
        updated: 1,
    });
    write(&path, &key, &TEST_KDF, &salt, &serde_json::to_vec(&v).unwrap()).unwrap();

    v.notes[0].body = "segunda version".into();
    write(&path, &key, &TEST_KDF, &salt, &serde_json::to_vec(&v).unwrap()).unwrap();

    let bak = bak_path(&path);
    let hb = read_header(&bak).unwrap();
    let old: Vault = serde_json::from_slice(&read_body(&bak, &key, &hb).unwrap()).unwrap();
    assert_eq!(old.notes[0].body, "primera version");
}

#[test]
fn a_large_vault_round_trips_intact() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("vault.wnotes");
    let salt = random_salt();
    let key = derive_key("pw", &salt, &TEST_KDF).unwrap();

    let mut v = Vault::new_empty();
    for i in 0..2000 {
        v.notes.push(Note {
            id: new_id(),
            folder: None,
            kind: NoteKind::Note,
            title: format!("Nota {i}"),
            body: "contenido ".repeat(40),
            items: vec![],
            created: i as i64,
            updated: i as i64,
        });
    }
    write(&path, &key, &TEST_KDF, &salt, &serde_json::to_vec(&v).unwrap()).unwrap();

    let h = read_header(&path).unwrap();
    let back: Vault =
        serde_json::from_slice(&read_body(&path, &key, &h).unwrap()).unwrap();
    assert_eq!(back.notes.len(), 2000);
    assert_eq!(back, v);
}

use wnotes_lib::library::{Library, WRONG_PASSWORD};
use wnotes_lib::session::Session;

#[test]
fn two_vaults_live_side_by_side_with_independent_protection() {
    let dir = tempfile::tempdir().unwrap();
    let lib = Library {
        root: dir.path().join("vaults"),
        kdf: TEST_KDF,
    };
    let mut s = Session::default();

    let work = lib.create(&mut s, "Work", Some("work password")).unwrap().entry;
    let mut v = Vault::new_empty();
    v.notes.push(Note {
        id: new_id(),
        folder: None,
        kind: NoteKind::Note,
        title: "Mendoza".into(),
        body: String::new(),
        items: vec![],
        created: 1,
        updated: 1,
    });
    lib.save(&s, &v).unwrap();
    s.close();

    let home = lib.create(&mut s, "Home", None).unwrap().entry;
    assert!(lib.open(&mut s, &home.id, None).unwrap().notes.is_empty());
    s.close();

    let listed: Vec<_> = lib.list().unwrap().into_iter().map(|e| (e.name, e.protected)).collect();
    assert_eq!(listed, vec![("Home".to_string(), false), ("Work".to_string(), true)]);

    assert_eq!(lib.open(&mut s, &work.id, Some("nope nope")).unwrap_err(), WRONG_PASSWORD);
    s.locked_until = None;
    let reopened = lib.open(&mut s, &work.id, Some("work password")).unwrap();
    assert_eq!(reopened.notes[0].title, "Mendoza");

    // The unprotected vault's file never contains the protected vault's notes.
    let home_raw = std::fs::read(lib.root.join(&home.id).join("vault.json")).unwrap();
    assert!(!contains(&home_raw, b"Mendoza"));
}
