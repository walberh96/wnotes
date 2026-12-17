//! Command surface exposed to the frontend: `Backend` in
//! `src/core/backend.ts`, each method under its name in snake_case.
//!
//! A thin layer: find the app's folders, lock the session, delegate. No
//! command ever returns a key or a salt, and every one fails with a
//! `CoreError`.
//!
//! The session mutex is held for the whole call, including Argon2 on open.
//! Only one vault is open at a time and nothing else runs while one opens,
//! so the simplicity is worth the brief block.

use std::borrow::Cow;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use percent_encoding::percent_decode_str;
use serde::Deserialize;
use serde_json::{Map, Value};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, State};
use zeroize::Zeroizing;

use crate::crypto::DEFAULT_KDF;
use crate::error::{Code, CoreError, Result};
use crate::library::{Library, NewVault};
use crate::model::{
    now_ms, AppSettings, Attachment, Folder, Hue, Note, Opened, PasswordSet, VaultEntry,
    VaultPatch, VaultSettings, VersionMeta,
};
use crate::session::Session;
use crate::settings;

pub type SessionState<'a> = State<'a, Mutex<Session>>;

/// A password crosses the boundary wrapped, so it is wiped when the command ends.
type Secret = Zeroizing<String>;

/// Where the vaults and the config live: `(home, config)`. A debug build
/// keeps everything in `WNotes-dev`, so trying the app never touches real
/// vaults or settings.
fn places(data: &Path, app_config: &Path, debug: bool) -> (PathBuf, PathBuf) {
    if debug {
        let home = data.join("WNotes-dev");
        (home.clone(), home.join("config"))
    } else {
        (data.join("WNotes"), app_config.to_path_buf())
    }
}

fn library(app: &AppHandle) -> Result<Library> {
    let unknown = |_| CoreError::new(Code::Io, "Could not locate the app's folders.");
    let data = app.path().data_dir().map_err(unknown)?;
    let app_config = app.path().app_config_dir().map_err(unknown)?;
    let (home, config) = places(&data, &app_config, cfg!(debug_assertions));
    Ok(Library {
        home,
        config,
        kdf: DEFAULT_KDF,
    })
}

// ── vaults ────────────────────────────────────────────────────────────────

#[tauri::command(async)]
pub fn list_vaults(app: AppHandle) -> Result<Vec<VaultEntry>> {
    library(&app)?.list()
}

#[tauri::command(async)]
pub fn create_vault(
    app: AppHandle,
    session: SessionState<'_>,
    name: String,
    password: Option<Secret>,
    color: Hue,
    icon: Option<String>,
    dir: Option<PathBuf>,
) -> Result<Opened> {
    let new = NewVault {
        name: &name,
        password: password.as_ref().map(|p| p.as_str()),
        color,
        icon,
        dir: dir.as_deref(),
    };
    library(&app)?.create(&mut session.lock().unwrap(), new)
}

#[tauri::command(async)]
pub fn open_vault(
    app: AppHandle,
    session: SessionState<'_>,
    id: String,
    password: Option<Secret>,
) -> Result<Opened> {
    let password = password.as_ref().map(|p| p.as_str());
    library(&app)?.open(&mut session.lock().unwrap(), &id, password)
}

#[tauri::command(async)]
pub fn open_with_recovery_key(
    app: AppHandle,
    session: SessionState<'_>,
    id: String,
    recovery_key: Secret,
    new_password: Secret,
) -> Result<Opened> {
    library(&app)?.open_with_recovery_key(
        &mut session.lock().unwrap(),
        &id,
        &recovery_key,
        &new_password,
    )
}

#[tauri::command(async)]
pub fn close_vault(session: SessionState<'_>) -> Result<()> {
    session.lock().unwrap().close();
    Ok(())
}

#[tauri::command(async)]
pub fn describe_vault(app: AppHandle, id: String, patch: VaultPatch) -> Result<VaultEntry> {
    library(&app)?.describe(&id, patch)
}

#[tauri::command(async)]
pub fn set_password(
    app: AppHandle,
    session: SessionState<'_>,
    current: Option<Secret>,
    next: Option<Secret>,
) -> Result<PasswordSet> {
    library(&app)?.set_password(
        &mut session.lock().unwrap(),
        current.as_ref().map(|p| p.as_str()),
        next.as_ref().map(|p| p.as_str()),
    )
}

#[tauri::command(async)]
pub fn new_recovery_key(
    app: AppHandle,
    session: SessionState<'_>,
    password: Secret,
) -> Result<Secret> {
    library(&app)?.new_recovery_key(&mut session.lock().unwrap(), &password)
}

#[tauri::command(async)]
pub fn add_vault(app: AppHandle, dir: PathBuf) -> Result<VaultEntry> {
    library(&app)?.add(&dir)
}

#[tauri::command(async)]
pub fn move_vault(
    app: AppHandle,
    session: SessionState<'_>,
    id: String,
    dir: PathBuf,
) -> Result<VaultEntry> {
    library(&app)?.move_vault(&session.lock().unwrap(), &id, &dir)
}

#[tauri::command(async)]
pub fn forget_vault(app: AppHandle, session: SessionState<'_>, id: String) -> Result<()> {
    library(&app)?.forget(&mut session.lock().unwrap(), &id)
}

#[tauri::command(async)]
pub fn delete_vault(app: AppHandle, session: SessionState<'_>, id: String) -> Result<()> {
    library(&app)?.delete(&mut session.lock().unwrap(), &id)
}

// ── records of the open vault ─────────────────────────────────────────────

#[tauri::command(async)]
pub fn put_notes(session: SessionState<'_>, notes: Vec<Note>) -> Result<()> {
    session.lock().unwrap().store()?.put_notes(now_ms(), &notes)
}

#[tauri::command(async)]
pub fn put_folders(session: SessionState<'_>, folders: Vec<Folder>) -> Result<()> {
    session.lock().unwrap().store()?.put_folders(now_ms(), &folders)
}

#[tauri::command(async)]
pub fn remove_folders(session: SessionState<'_>, ids: Vec<String>) -> Result<()> {
    session.lock().unwrap().store()?.remove_folders(now_ms(), &ids)
}

#[tauri::command(async)]
pub fn purge_notes(session: SessionState<'_>, ids: Vec<String>) -> Result<()> {
    session.lock().unwrap().store()?.purge_notes(now_ms(), &ids)
}

#[tauri::command(async)]
pub fn put_settings(session: SessionState<'_>, settings: VaultSettings) -> Result<()> {
    session.lock().unwrap().store()?.put_settings(now_ms(), &settings)
}

#[tauri::command(async)]
pub fn list_versions(session: SessionState<'_>, note: String) -> Result<Vec<VersionMeta>> {
    Ok(session.lock().unwrap().store()?.versions(&note))
}

#[tauri::command(async)]
pub fn read_version(session: SessionState<'_>, note: String, rev: String) -> Result<Note> {
    session.lock().unwrap().store()?.version(&note, &rev)
}

// ── attachments ───────────────────────────────────────────────────────────

/// A request's body as bytes. Through the IPC's own protocol they arrive
/// raw; where the page's CSP does not allow that protocol, Tauri falls back
/// to a message and they arrive as a JSON array of numbers.
fn body_bytes(body: &InvokeBody) -> Result<Cow<'_, [u8]>> {
    match body {
        InvokeBody::Raw(bytes) => Ok(Cow::Borrowed(bytes)),
        InvokeBody::Json(value) => Vec::<u8>::deserialize(value)
            .map(Cow::Owned)
            .map_err(|_| CoreError::invalid("The attachment's bytes did not arrive.")),
    }
}

/// The bytes are the request's body and not an argument, so a large file is
/// not spelled out as JSON when it need not be; its name and type come
/// percent-encoded in two headers.
#[tauri::command(async)]
pub fn add_attachment(session: SessionState<'_>, request: Request<'_>) -> Result<Attachment> {
    let bytes = body_bytes(request.body())?;
    let header = |name: &str| {
        let value = request.headers().get(name).and_then(|v| v.to_str().ok());
        percent_decode_str(value.unwrap_or_default()).decode_utf8_lossy().into_owned()
    };
    let (name, mime) = (header("x-name"), header("x-mime"));
    session.lock().unwrap().store()?.add_attachment(now_ms(), &name, &mime, &bytes)
}

// ── this computer ─────────────────────────────────────────────────────────

#[tauri::command(async)]
pub fn get_settings(app: AppHandle) -> Result<AppSettings> {
    Ok(settings::get(&library(&app)?.config))
}

#[tauri::command(async)]
pub fn set_settings(app: AppHandle, patch: Map<String, Value>) -> Result<AppSettings> {
    settings::set(&library(&app)?.config, &patch)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_attachments_bytes_are_read_raw_or_as_a_json_array() {
        let raw = InvokeBody::Raw(vec![0, 127, 255]);
        assert_eq!(&body_bytes(&raw).unwrap()[..], [0, 127, 255]);
        let json = InvokeBody::Json(serde_json::json!([0, 127, 255]));
        assert_eq!(&body_bytes(&json).unwrap()[..], [0, 127, 255]);
        for not_bytes in [serde_json::json!([0, 256]), serde_json::json!({ "name": "x" })] {
            let err = body_bytes(&InvokeBody::Json(not_bytes)).unwrap_err();
            assert_eq!(err.code, Code::Invalid);
        }
    }

    #[test]
    fn a_debug_build_keeps_everything_away_from_the_real_folders() {
        let (data, config) = (Path::new("/data"), Path::new("/config/com.wnotes.desktop"));
        let (home, kept) = places(data, config, false);
        assert_eq!(home, Path::new("/data/WNotes"));
        assert_eq!(kept, config);

        let (home, kept) = places(data, config, true);
        assert_eq!(home, Path::new("/data/WNotes-dev"));
        assert!(kept.starts_with("/data/WNotes-dev"));
    }
}
