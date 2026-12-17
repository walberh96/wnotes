//! Command surface exposed to the frontend.
//!
//! A thin layer over `Library`: resolve the vaults folder, lock the session,
//! delegate. No command ever returns a key or a salt.
//!
//! The session mutex is held for the whole call, including Argon2 on open.
//! Only one vault is open at a time and nothing else runs while one opens,
//! so the simplicity is worth the brief block.

use std::sync::Mutex;

use tauri::{AppHandle, Manager, State};

use crate::crypto::DEFAULT_KDF;
use crate::library::{Library, Opened};
use crate::model::Vault;
use crate::session::Session;
use crate::vaults::VaultEntry;

pub type SessionState<'a> = State<'a, Mutex<Session>>;

fn library(app: &AppHandle) -> Result<Library, String> {
    let base = app
        .path()
        .data_dir()
        .map_err(|e| format!("Could not locate the data folder: {e}"))?;
    Ok(Library {
        root: base.join("WNotes").join("vaults"),
        kdf: DEFAULT_KDF,
    })
}

#[tauri::command(async)]
pub fn list_vaults(app: AppHandle) -> Result<Vec<VaultEntry>, String> {
    library(&app)?.list()
}

#[tauri::command(async)]
pub fn create_vault(
    app: AppHandle,
    session: SessionState<'_>,
    name: String,
    password: Option<String>,
) -> Result<Opened, String> {
    library(&app)?.create(&mut session.lock().unwrap(), &name, password.as_deref())
}

#[tauri::command(async)]
pub fn open_vault(
    app: AppHandle,
    session: SessionState<'_>,
    id: String,
    password: Option<String>,
) -> Result<Vault, String> {
    library(&app)?.open(&mut session.lock().unwrap(), &id, password.as_deref())
}

#[tauri::command(async)]
pub fn close_vault(session: SessionState<'_>) -> Result<(), String> {
    session.lock().unwrap().close();
    Ok(())
}

#[tauri::command(async)]
pub fn save_vault(app: AppHandle, session: SessionState<'_>, vault: Vault) -> Result<(), String> {
    library(&app)?.save(&session.lock().unwrap(), &vault)
}

#[tauri::command(async)]
pub fn set_password(
    app: AppHandle,
    session: SessionState<'_>,
    current: Option<String>,
    next: Option<String>,
) -> Result<VaultEntry, String> {
    library(&app)?.set_password(
        &mut session.lock().unwrap(),
        current.as_deref(),
        next.as_deref(),
    )
}

#[tauri::command(async)]
pub fn rename_vault(app: AppHandle, id: String, name: String) -> Result<VaultEntry, String> {
    library(&app)?.rename(&id, &name)
}

#[tauri::command(async)]
pub fn delete_vault(app: AppHandle, session: SessionState<'_>, id: String) -> Result<(), String> {
    library(&app)?.delete(&mut session.lock().unwrap(), &id)
}

#[tauri::command(async)]
pub fn restore_backup(
    app: AppHandle,
    session: SessionState<'_>,
    id: String,
    password: Option<String>,
) -> Result<Vault, String> {
    library(&app)?.restore_backup(&mut session.lock().unwrap(), &id, password.as_deref())
}
