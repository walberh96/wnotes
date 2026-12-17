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
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use percent_encoding::percent_decode_str;
use serde::Deserialize;
use serde_json::{Map, Value};
use tauri::ipc::{Channel, InvokeBody, Request};
use tauri::utils::config::PluginConfig;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_notification::{NotificationExt, PermissionState};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;
use zeroize::Zeroizing;

use crate::crypto::DEFAULT_KDF;
use crate::error::{Code, CoreError, Result};
use crate::export::ExportFile;
use crate::grants::Grants;
use crate::import::{ImportKind, ImportSource};
use crate::library::{Library, NewVault};
use crate::model::{
    now_ms, AppSettings, Attachment, BackupMeta, ChatMessage, Edited, Folder, Hue, Note, Opened,
    PasswordSet, Saved, Update, VaultEntry, VaultPatch, VaultSettings, VersionMeta,
};
use crate::session::Session;
use crate::store::{Redescribed, LOG_DIR};
use crate::watch::{self, Watching};
use crate::{ai, export, import, settings, share};

/// The main window's label, and the quick-capture window's.
pub const MAIN: &str = "main";
pub const CAPTURE: &str = "capture";
/// Events the core emits to the main window.
pub const VAULT_CHANGED: &str = "vault-changed";
/// The core closed the open vault: the payload is why, for the person.
pub const VAULT_CLOSED: &str = "vault-closed";
/// Another computer renamed or recolored the open vault: the payload is its entry.
pub const VAULT_DESCRIBED: &str = "vault-described";
pub const CAPTURED: &str = "capture";

/// The watch on the open vault's logs: `None` while no vault is open.
#[derive(Default)]
pub struct Watch(Mutex<Option<Watching>>);

/// Which request to the model is the current one: `aiStop` moves it on, and
/// the request in flight sees it is no longer current.
#[derive(Default)]
pub struct Ai(AtomicU64);

/// The paths the app's own dialogs gave out this session: the only ones a
/// command takes from the page.
pub struct Picked(pub Mutex<Grants>);

impl Picked {
    fn check(&self, path: &Path) -> Result<()> {
        self.0.lock().unwrap().check(path)
    }
}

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

pub fn library(app: &AppHandle) -> Result<Library> {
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

/// Merges what other computers wrote to the vault in `dir`, if it is still
/// the open one, and tells the main window what changed. A description
/// rewritten so that this session is no longer right closes the vault.
fn merge(app: &AppHandle, dir: &Path) {
    let (changes, described) = {
        let session = app.state::<Mutex<Session>>();
        let Ok(mut session) = session.lock() else {
            return;
        };
        let described = match session.store() {
            Ok(store) if store.dir() == dir => store.redescribed(),
            _ => return,
        };
        if described == Redescribed::Wrongly {
            // Dropped as it is: closing would compact the log with a key
            // that is no longer the vault's.
            session.discard();
            drop(session);
            rewatch(app);
            let why = "This vault's password or protection was changed on another computer. Open it again.";
            let _ = app.emit_to(MAIN, VAULT_CLOSED, why);
            return;
        }
        (session.store().and_then(|store| store.refresh()), described)
    };
    if let (Redescribed::Harmlessly(description), Ok(library)) = (described, library(app)) {
        let _ = app.emit_to(MAIN, VAULT_DESCRIBED, library.entry(&description, dir));
    }
    if let Ok(changes) = changes {
        if !changes.is_empty() {
            let _ = app.emit_to(MAIN, VAULT_CHANGED, changes);
        }
    }
}

/// Watches the folder and the logs of the vault that is open now, or nothing when none is.
/// Called after every command that may open or close a vault.
fn rewatch(app: &AppHandle) {
    let open = app.state::<Mutex<Session>>().lock().ok().and_then(|session| {
        session.current().map(|open| open.dir().to_path_buf())
    });
    let watching = open.and_then(|dir| {
        let logs = dir.join(LOG_DIR);
        std::fs::create_dir_all(&logs).ok()?;
        let app = app.clone();
        watch::watch(&[&dir, &logs], watch::QUIET, {
            let dir = dir.clone();
            move || merge(&app, &dir)
        })
        .ok()
    });
    if let Ok(mut watch) = app.state::<Watch>().0.lock() {
        *watch = watching;
    }
}

/// Exiting closes the vault as `closeVault` does: compacted, backed up if due.
pub fn close_at_exit(app: &AppHandle) {
    if let (Ok(library), Ok(mut session)) = (library(app), app.state::<Mutex<Session>>().lock()) {
        library.close(&mut session);
    }
}

/// Sent to the main window when the person asks to quit: the page writes
/// what it has not written yet and answers with the `quit` command.
pub const QUIT_REQUESTED: &str = "quit-requested";
/// How long the page's answer is waited for.
const QUIT_WAIT: Duration = Duration::from_secs(3);

/// Whether quitting was asked for already.
#[derive(Default)]
pub struct Quitting(AtomicBool);

/// The person asked to quit. The page is asked first, since it writes a
/// change a moment after it is made; one that does not answer in time, or
/// is asked twice, is not waited for.
pub fn request_quit(app: &AppHandle) {
    let asked_before = app.state::<Quitting>().0.swap(true, Ordering::SeqCst);
    if asked_before || app.get_webview_window(MAIN).is_none() || app.emit_to(MAIN, QUIT_REQUESTED, ()).is_err() {
        return app.exit(0);
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(QUIT_WAIT);
        app.exit(0);
    });
}

/// The page's answer to `quit-requested`, once what was pending is written.
/// Exiting closes the vault.
#[tauri::command(async)]
pub fn quit(app: AppHandle) -> Result<()> {
    app.exit(0);
    Ok(())
}

/// The app's own menu on macOS, in place of the system's default one. No
/// "Close Window": Cmd+W is the page's, to close a tab. Edit is what makes
/// the clipboard's keys work in the page. Quit is the app's own item, so
/// that it asks the page first.
#[cfg(target_os = "macos")]
pub fn menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{MenuBuilder, MenuItem, SubmenuBuilder};
    let name = app.package_info().name.clone();
    let quit = MenuItem::with_id(app, QUIT_ITEM, format!("Quit {name}"), true, Some("Cmd+Q"))?;
    let about = SubmenuBuilder::new(app, name)
        .about(None)
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .item(&quit)
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit").undo().redo().separator().cut().copy().paste().select_all().build()?;
    let window = SubmenuBuilder::new(app, "Window").minimize().maximize().separator().bring_all_to_front().build()?;
    MenuBuilder::new(app).items(&[&about, &edit, &window]).build()
}

/// The id of the menu's Quit item.
pub const QUIT_ITEM: &str = "quit";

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
    if let Some(dir) = &dir {
        let picked = app.state::<Picked>();
        picked.check(dir)?;
    }
    let new = NewVault {
        name: &name,
        password: password.as_ref().map(|p| p.as_str()),
        color,
        icon,
        dir: dir.as_deref(),
    };
    let created = library(&app)?.create(&mut session.lock().unwrap(), new);
    rewatch(&app);
    created
}

#[tauri::command(async)]
pub fn open_vault(
    app: AppHandle,
    session: SessionState<'_>,
    id: String,
    password: Option<Secret>,
) -> Result<Opened> {
    let password = password.as_ref().map(|p| p.as_str());
    let opened = library(&app)?.open(&mut session.lock().unwrap(), &id, password);
    rewatch(&app);
    opened
}

#[tauri::command(async)]
pub fn open_with_recovery_key(
    app: AppHandle,
    session: SessionState<'_>,
    id: String,
    recovery_key: Secret,
    new_password: Secret,
) -> Result<Opened> {
    let opened = library(&app)?.open_with_recovery_key(
        &mut session.lock().unwrap(),
        &id,
        &recovery_key,
        &new_password,
    );
    rewatch(&app);
    opened
}

#[tauri::command(async)]
pub fn close_vault(app: AppHandle, session: SessionState<'_>) -> Result<()> {
    library(&app)?.close(&mut session.lock().unwrap());
    rewatch(&app);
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
pub fn add_vault(app: AppHandle, picked: State<'_, Picked>, dir: PathBuf) -> Result<VaultEntry> {
    picked.check(&dir)?;
    library(&app)?.add(&dir)
}

#[tauri::command(async)]
pub fn move_vault(
    app: AppHandle,
    session: SessionState<'_>,
    picked: State<'_, Picked>,
    id: String,
    dir: PathBuf,
) -> Result<VaultEntry> {
    picked.check(&dir)?;
    library(&app)?.move_vault(&session.lock().unwrap(), &id, &dir)
}

#[tauri::command(async)]
pub fn forget_vault(app: AppHandle, session: SessionState<'_>, id: String) -> Result<()> {
    let forgotten = library(&app)?.forget(&mut session.lock().unwrap(), &id);
    rewatch(&app);
    forgotten
}

#[tauri::command(async)]
pub fn delete_vault(app: AppHandle, session: SessionState<'_>, id: String) -> Result<()> {
    let deleted = library(&app)?.delete(&mut session.lock().unwrap(), &id);
    rewatch(&app);
    deleted
}

// ── records of the open vault ─────────────────────────────────────────────

#[tauri::command(async)]
pub fn put_notes(session: SessionState<'_>, notes: Vec<Edited>) -> Result<Saved> {
    let edits = notes.iter().map(|edited| (&edited.note, edited.rev.as_deref()));
    session.lock().unwrap().store()?.put_edits(now_ms(), edits)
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
pub fn set_settings(
    app: AppHandle,
    picked: State<'_, Picked>,
    patch: Map<String, Value>,
) -> Result<AppSettings> {
    let config = library(&app)?.config;
    check_patch(&picked.0.lock().unwrap(), &patch)?;
    let before = settings::get(&config).capture_shortcut;
    let (before, wanted) = (before.trim(), patch.get("captureShortcut").and_then(Value::as_str).map(str::trim));
    // The new shortcut is taken before anything is stored: one the system
    // refuses is not kept as set, and the one before it stays.
    // The same keys spelled another way are the shortcut it already holds.
    let same = |a: &str, b: &str| a == b || a.parse::<Shortcut>().is_ok_and(|a| b.parse().ok() == Some(a));
    let taken = wanted.filter(|shortcut| !shortcut.is_empty() && !same(shortcut, before));
    if let Some(shortcut) = taken {
        listen_for_capture(&app, shortcut).map_err(|_| {
            CoreError::invalid("That shortcut could not be registered: another app may hold it.")
        })?;
    }
    let set = settings::set(&config, &patch).inspect_err(|_| {
        if let Some(shortcut) = taken {
            let _ = app.global_shortcut().unregister(shortcut);
        }
    })?;
    if wanted.is_some_and(|shortcut| !same(shortcut, before)) && !before.is_empty() {
        let _ = app.global_shortcut().unregister(before);
    }
    Ok(set)
}

/// What a patch of settings must pass before any of it is stored: a backup
/// folder the person picked, a model's address on this computer, a shortcut
/// the system can read.
fn check_patch(picked: &Grants, patch: &Map<String, Value>) -> Result<()> {
    let text = |field: &str| patch.get(field).and_then(Value::as_str).map(str::trim).filter(|v| !v.is_empty());
    if let Some(dir) = text("backupDir") {
        picked.check(Path::new(dir))?;
    }
    if let Some(endpoint) = text("aiEndpoint") {
        ai::endpoint(endpoint)?;
    }
    if let Some(shortcut) = text("captureShortcut") {
        shortcut.parse::<Shortcut>().map_err(|_| {
            CoreError::invalid("That is not a key combination the system can register.")
        })?;
    }
    Ok(())
}

// ── backups ───────────────────────────────────────────────────────────────

#[tauri::command(async)]
pub fn backup_now(app: AppHandle, session: SessionState<'_>) -> Result<BackupMeta> {
    library(&app)?.backup_now(&mut session.lock().unwrap())
}

#[tauri::command(async)]
pub fn list_backups(app: AppHandle) -> Result<Vec<BackupMeta>> {
    Ok(library(&app)?.list_backups())
}

#[tauri::command(async)]
pub fn restore_backup(app: AppHandle, session: SessionState<'_>, id: String) -> Result<VaultEntry> {
    library(&app)?.restore_backup(&session.lock().unwrap(), &id)
}

// ── dialogs ───────────────────────────────────────────────────────────────

/// What a dialog answered, noted as picked: from now on the page may name it.
fn chosen(picked: &Picked, path: Option<tauri_plugin_dialog::FilePath>, folder: bool) -> Option<String> {
    let path = path?.into_path().ok()?;
    let mut grants = picked.0.lock().unwrap();
    if folder {
        grants.folder(&path);
    } else {
        grants.file(&path);
    }
    Some(path.to_string_lossy().into_owned())
}

#[tauri::command(async)]
pub fn pick_folder(app: AppHandle, picked: State<'_, Picked>, title: String) -> Option<String> {
    chosen(&picked, app.dialog().file().set_title(title).blocking_pick_folder(), true)
}

#[tauri::command(async)]
pub fn pick_file(
    app: AppHandle,
    picked: State<'_, Picked>,
    title: String,
    extensions: Vec<String>,
) -> Option<String> {
    let mut dialog = app.dialog().file().set_title(title);
    if !extensions.is_empty() {
        let extensions: Vec<&str> = extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter("Files", &extensions);
    }
    chosen(&picked, dialog.blocking_pick_file(), false)
}

#[tauri::command(async)]
pub fn pick_save(app: AppHandle, picked: State<'_, Picked>, title: String, name: String) -> Option<String> {
    chosen(&picked, app.dialog().file().set_title(title).set_file_name(name).blocking_save_file(), false)
}

// ── import, export, shared notes ──────────────────────────────────────────

#[tauri::command(async)]
pub fn read_import(
    session: SessionState<'_>,
    picked: State<'_, Picked>,
    path: PathBuf,
    kind: ImportKind,
) -> Result<ImportSource> {
    picked.check(&path)?;
    import::read(session.lock().unwrap().store()?, &path, kind, now_ms())
}

#[tauri::command(async)]
pub fn write_export(
    session: SessionState<'_>,
    picked: State<'_, Picked>,
    dir: PathBuf,
    files: Vec<ExportFile>,
) -> Result<()> {
    picked.check(&dir)?;
    export::write(session.lock().unwrap().current(), &dir, &files)
}

#[tauri::command(async)]
pub fn write_shared(
    session: SessionState<'_>,
    picked: State<'_, Picked>,
    path: PathBuf,
    password: Secret,
    notes: Vec<Note>,
) -> Result<()> {
    picked.check(&path)?;
    share::write(session.lock().unwrap().store()?, &path, &password, &notes, &DEFAULT_KDF)
}

#[tauri::command(async)]
pub fn read_shared(
    session: SessionState<'_>,
    picked: State<'_, Picked>,
    path: PathBuf,
    password: Secret,
) -> Result<Vec<Note>> {
    picked.check(&path)?;
    let mut session = session.lock().unwrap();
    session.store()?;
    // A wrong password counts as any other wrong password does.
    // In this session only: whoever has the file can guess at it elsewhere anyway.
    let what = format!("file {}", path.display());
    let shared = session.guarded(&what, || share::open(&path, &password, &DEFAULT_KDF))?;
    share::take(session.store()?, shared, now_ms())
}

// ── the local model ───────────────────────────────────────────────────────

#[tauri::command(async)]
pub fn ai_models(app: AppHandle) -> Result<Vec<String>> {
    ai::models(&settings::get(&library(&app)?.config).ai_endpoint)
}

#[tauri::command(async)]
pub fn ai_chat(
    app: AppHandle,
    turn: State<'_, Ai>,
    model: String,
    messages: Vec<ChatMessage>,
    on_token: Channel<String>,
) -> Result<String> {
    let endpoint = settings::get(&library(&app)?.config).ai_endpoint;
    // A new request is the current one; one still in flight stops.
    let mine = turn.0.fetch_add(1, Ordering::SeqCst) + 1;
    ai::chat(
        &endpoint,
        &model,
        &messages,
        &|| turn.0.load(Ordering::SeqCst) != mine,
        &mut |token| {
            let _ = on_token.send(token.to_string());
        },
    )
}

#[tauri::command(async)]
pub fn ai_stop(turn: State<'_, Ai>) -> Result<()> {
    turn.0.fetch_add(1, Ordering::SeqCst);
    Ok(())
}

// ── updates ───────────────────────────────────────────────────────────────

/// What `plugins.updater.pubkey` in `tauri.conf.json` holds until the release
/// key pair is made: a build that carries it cannot verify an update.
pub const NO_UPDATE_KEY: &str = "REPLACE_WITH_THE_UPDATER_PUBLIC_KEY";

/// The update the last `checkUpdate` found: the one `installUpdate` installs.
#[derive(Default)]
pub struct FoundUpdate(Mutex<Option<tauri_plugin_updater::Update>>);

impl FoundUpdate {
    fn last(&self) -> Result<tauri_plugin_updater::Update> {
        let found = self.0.lock().unwrap().clone();
        found.ok_or_else(|| CoreError::invalid("Check for updates first: none was found to install."))
    }
}

/// A debug build never updates itself: installing would replace its build folder.
fn updates_set_up(plugins: &PluginConfig, debug: bool) -> bool {
    let key = plugins.0.get("updater").and_then(|updater| updater["pubkey"].as_str());
    !debug && key.is_some_and(|key| key != NO_UPDATE_KEY)
}

/// The updater's own reason goes to the console; a person is told what to do.
fn check_failed(e: tauri_plugin_updater::Error) -> CoreError {
    eprintln!("WNotes: the update check failed: {e}");
    let why = match e {
        tauri_plugin_updater::Error::Reqwest(_) => "Is this computer online?",
        _ => "No release for this system was found.",
    };
    CoreError::new(Code::Unavailable, format!("Could not check for updates. {why}"))
}

fn install_failed(e: tauri_plugin_updater::Error) -> CoreError {
    use tauri_plugin_updater::Error as E;
    match e {
        E::Reqwest(_) | E::Network(_) => {
            CoreError::new(Code::Unavailable, "Could not download the update. Is this computer online?")
        }
        E::Minisign(_) | E::Base64(_) | E::SignatureUtf8(_) | E::SignedVersionMismatch { .. } | E::MissingSignedVersion => {
            CoreError::damaged("The update was not installed: its signature is not valid.")
        }
        e => CoreError::new(Code::Io, format!("Could not install the update: {e}.")),
    }
}

#[tauri::command]
pub async fn check_update(app: AppHandle, found: State<'_, FoundUpdate>) -> Result<Option<Update>> {
    if !updates_set_up(&app.config().plugins, cfg!(debug_assertions)) {
        return Err(CoreError::new(Code::Unavailable, "Updates are not set up in this build."));
    }
    let closing = app.clone();
    let updater = app
        .updater_builder()
        // A feed that never answers must not keep the check waiting for ever.
        .timeout(Duration::from_secs(20))
        // On Windows installing ends the app from inside the plugin, so the vault closes here.
        .on_before_exit(move || {
            close_at_exit(&closing);
            closing.cleanup_before_exit();
        })
        .build()
        .map_err(check_failed)?;
    let update = updater.check().await.map_err(check_failed)?;
    let answer = update.as_ref().map(|update| Update {
        version: update.version.clone(),
        notes: update.body.clone().unwrap_or_default(),
    });
    *found.0.lock().unwrap() = update;
    Ok(answer)
}

#[tauri::command]
pub async fn install_update(app: AppHandle, found: State<'_, FoundUpdate>) -> Result<()> {
    let update = found.last()?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(install_failed)?;
    // Windows went on from its installer. Elsewhere the new version is in place: the vault
    // closes as quitting closes it, and the app starts again.
    close_at_exit(&app);
    app.restart()
}

// ── small ones ────────────────────────────────────────────────────────────

/// Text as a notification's body shows it on Linux, where several
/// notification servers read the body as markup: a note's words are shown
/// as written, never rendered.
fn unmarked(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// A notification the person refused to allow is not a failure.
#[tauri::command(async)]
pub fn notify(app: AppHandle, title: String, body: String) -> Result<()> {
    // The title is plain text to those servers: escaped, it would show the escapes.
    let body = if cfg!(target_os = "linux") { unmarked(&body) } else { body };
    let notification = app.notification();
    let allowed = match notification.permission_state() {
        Ok(PermissionState::Granted) => true,
        Ok(_) => matches!(notification.request_permission(), Ok(PermissionState::Granted)),
        Err(_) => false,
    };
    if allowed {
        let _ = notification.builder().title(title).body(body).show();
    }
    Ok(())
}

/// Whether a window that goes to `url` stays in the app: its own pages and
/// nothing else. A page that runs someone else's script could otherwise
/// leave for a site of its choosing with the notes in the address.
pub fn stays_home(url: &tauri::Url, dev: Option<&tauri::Url>) -> bool {
    let own = match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        // Windows serves the app's pages from here.
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        // An empty frame, and one written in place (printing uses one): neither loads anything.
        "about" => matches!(url.as_str(), "about:blank" | "about:srcdoc"),
        _ => false,
    };
    own || (cfg!(debug_assertions) && dev.is_some_and(|dev| dev.origin() == url.origin()))
}

/// Only what a note can sensibly link to: a web page or a mail address.
fn opens_outside(url: &str) -> bool {
    tauri::Url::parse(url).is_ok_and(|url| matches!(url.scheme(), "http" | "https" | "mailto"))
}

#[tauri::command(async)]
pub fn open_external(app: AppHandle, url: String) -> Result<()> {
    if !opens_outside(&url) {
        return Err(CoreError::invalid("Only web and mail links are opened outside the app."));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| CoreError::new(Code::Io, format!("Could not open the link: {e}.")))
}

#[tauri::command(async)]
pub fn set_content_protected(app: AppHandle, on: bool) -> Result<()> {
    let window = app
        .get_webview_window(MAIN)
        .ok_or_else(|| CoreError::new(Code::Unavailable, "The main window is not open."))?;
    window
        .set_content_protected(on)
        .map_err(|e| CoreError::new(Code::Io, format!("Could not change the window's protection: {e}.")))
}

// ── quick capture ─────────────────────────────────────────────────────────

/// Shows the capture window, making it the first time.
fn show_capture(app: &AppHandle) {
    let window = app.get_webview_window(CAPTURE).or_else(|| {
        WebviewWindowBuilder::new(app, CAPTURE, WebviewUrl::App("index.html#capture".into()))
            .title("Quick capture")
            .inner_size(560.0, 180.0)
            .center()
            .decorations(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .build()
            .ok()
    });
    if let Some(window) = window {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Asks the system for `shortcut` as a key that opens quick capture.
fn listen_for_capture(app: &AppHandle, shortcut: &str) -> std::result::Result<(), tauri_plugin_global_shortcut::Error> {
    app.global_shortcut().on_shortcut(shortcut, |app, _, event| {
        if event.state == ShortcutState::Pressed {
            // Windows are made on the main thread.
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || show_capture(&handle));
        }
    })
}

/// As the app starts: makes the stored `shortcut` the system-wide key that
/// opens quick capture; empty: none. A shortcut the system refuses is said
/// on the console and the app goes on without it.
pub fn register_capture(app: &AppHandle, shortcut: &str) {
    let _ = app.global_shortcut().unregister_all();
    if shortcut.trim().is_empty() {
        return;
    }
    if let Err(e) = listen_for_capture(app, shortcut.trim()) {
        eprintln!("WNotes: the quick-capture shortcut \"{shortcut}\" could not be registered: {e}");
    }
}

fn hide_capture(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(CAPTURE) {
        let _ = window.hide();
    }
}

#[tauri::command(async)]
pub fn capture_submit(app: AppHandle, text: String) -> Result<()> {
    hide_capture(&app);
    app.emit_to(MAIN, CAPTURED, text)
        .map_err(|e| CoreError::new(Code::Io, format!("Could not hand the capture to the main window: {e}.")))
}

#[tauri::command(async)]
pub fn capture_cancel(app: AppHandle) -> Result<()> {
    hide_capture(&app);
    Ok(())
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
    fn a_window_only_goes_to_the_apps_own_pages() {
        let url = |text: &str| tauri::Url::parse(text).unwrap();
        let dev = url("http://localhost:1420");
        for home in ["tauri://localhost/index.html#capture", "http://tauri.localhost/", "https://tauri.localhost/a", "about:blank", "about:srcdoc"] {
            assert!(stays_home(&url(home), None), "{home}");
        }
        for away in [
            "https://example.com/?notes=everything",
            "http://localhost:1420/",
            "tauri://example.com/",
            "http://tauri.localhost.example.com/",
            "wnblob://localhost/an-attachment",
            "file:///etc/passwd",
            "data:text/html,x",
            "about:config",
        ] {
            assert!(!stays_home(&url(away), None), "{away}");
        }
        // The page a dev window is served from, in a debug build only.
        assert_eq!(stays_home(&url("http://localhost:1420/selftest.html"), Some(&dev)), cfg!(debug_assertions));
        assert!(!stays_home(&url("http://localhost:9999/"), Some(&dev)));
    }

    #[test]
    fn the_pages_policy_lets_nothing_be_sent_or_embedded_elsewhere() {
        let policy = |file: &str| -> String {
            let config: Value = serde_json::from_str(file).unwrap();
            config["app"]["security"]["csp"].as_str().expect("the file has its own policy").to_string()
        };
        let everywhere = policy(include_str!("../tauri.conf.json"));
        let on_windows = policy(include_str!("../tauri.windows.conf.json"));
        for csp in [&everywhere, &on_windows] {
            for directive in ["default-src 'self'", "form-action 'none'", "base-uri 'none'", "object-src 'none'", "frame-src 'self'"] {
                assert!(csp.split(';').any(|part| part.trim() == directive), "{directive}");
            }
            // The scheme forms of the attachments' and the commands' addresses, on every system.
            assert!(csp.contains("img-src 'self' data: wnblob:") && csp.contains("connect-src 'self' ipc:"));
        }
        // Their http forms are the app's own only on Windows. Anywhere else
        // they are hosts like any other: a picture addressed to one would be
        // asked of whatever listens there.
        assert!(!everywhere.contains("http"), "{everywhere}");
        let hosts: Vec<&str> = on_windows.split([' ', ';']).filter(|word| word.starts_with("http")).collect();
        assert_eq!(hosts, ["http://ipc.localhost", "http://wnblob.localhost", "http://wnblob.localhost"]);
        // Nothing else differs between the two.
        assert_eq!(on_windows.replace(" http://ipc.localhost", "").replace(" http://wnblob.localhost", ""), everywhere);
    }

    #[test]
    fn a_patch_of_settings_is_checked_before_any_of_it_is_stored() {
        let patch = |value: Value| value.as_object().unwrap().clone();
        let mut picked = Grants::default();
        let refused = |picked: &Grants, value: Value| check_patch(picked, &patch(value)).unwrap_err();

        // The model's address: on this computer, as `ai.rs` asks before every request.
        let err = refused(&picked, serde_json::json!({ "aiEndpoint": "http://example.com:11434" }));
        assert_eq!(err.code, Code::Invalid);
        assert!(err.message.contains("on this computer"));
        assert_eq!(refused(&picked, serde_json::json!({ "aiEndpoint": "http://localhost:11434/?x=" })).code, Code::Invalid);
        check_patch(&picked, &patch(serde_json::json!({ "aiEndpoint": "http://127.0.0.1:11434" }))).unwrap();

        // The shortcut: one the system can read; empty is none.
        for unreadable in ["Space+Space+Nothing", "CommandOrControl+", "not a key"] {
            let err = refused(&picked, serde_json::json!({ "captureShortcut": unreadable }));
            assert_eq!(err.code, Code::Invalid, "{unreadable}");
        }
        for fine in ["CommandOrControl+Shift+Space", "Alt+N", ""] {
            check_patch(&picked, &patch(serde_json::json!({ "captureShortcut": fine }))).unwrap();
        }

        // The backup folder: one the person picked; none is the app's own.
        let dir = if cfg!(windows) { "C:\\Backups" } else { "/Backups" };
        let err = refused(&picked, serde_json::json!({ "backupDir": dir }));
        assert!(err.message.contains("dialog"));
        picked.folder(Path::new(dir));
        check_patch(&picked, &patch(serde_json::json!({ "backupDir": dir, "editorSize": 18 }))).unwrap();
        check_patch(&picked, &patch(serde_json::json!({ "backupDir": null }))).unwrap();
    }

    #[test]
    fn a_notifications_words_are_not_markup() {
        assert_eq!(unmarked("<b>Call</b> Tom & Jerry <a href=\"https://example.com\">now</a>"), "&lt;b&gt;Call&lt;/b&gt; Tom &amp; Jerry &lt;a href=\"https://example.com\"&gt;now&lt;/a&gt;");
        // What already looks escaped is text too: it comes back out as it went in.
        assert_eq!(unmarked("&lt;"), "&amp;lt;");
        assert_eq!(unmarked("plain words, 100%"), "plain words, 100%");
    }

    #[test]
    fn only_web_and_mail_links_are_opened_outside() {
        for fine in ["https://example.com/a?b=c", "http://example.com", "mailto:someone@example.com"] {
            assert!(opens_outside(fine), "{fine}");
        }
        for refused in ["file:///etc/passwd", "javascript:alert(1)", "smb://server/share", "wnblob://localhost/x", "/Applications/Calculator.app", "example.com", ""] {
            assert!(!opens_outside(refused), "{refused}");
        }
    }

    #[test]
    fn a_build_with_the_placeholder_key_has_no_updates_and_neither_has_a_debug_one() {
        let with_key = |key: &str| {
            let updater = serde_json::json!({ "pubkey": key });
            PluginConfig(std::collections::HashMap::from([("updater".to_string(), updater)]))
        };
        assert!(updates_set_up(&with_key("any other text"), false));
        assert!(!updates_set_up(&with_key(NO_UPDATE_KEY), false));
        assert!(!updates_set_up(&with_key("any other text"), true));
        assert!(!updates_set_up(&PluginConfig::default(), false));
    }

    #[test]
    fn the_shipped_config_starts_the_updater() {
        use base64::Engine;
        // The plugin reads this as the app starts: a config it cannot read stops the app.
        let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater: tauri_plugin_updater::Config =
            serde_json::from_value(config["plugins"]["updater"].clone()).unwrap();
        assert_eq!(
            updater.endpoints[0].as_str(),
            "https://github.com/walberh96/wnotes/releases/latest/download/latest.json"
        );
        assert!(updater.require_signed_version);
        // Either the placeholder, spelled as the core knows it, or a key as Tauri writes one.
        let key = &updater.pubkey;
        assert!(key == NO_UPDATE_KEY || base64::engine::general_purpose::STANDARD.decode(key).is_ok());
    }

    #[test]
    fn installing_before_a_check_found_an_update_is_invalid() {
        let err = FoundUpdate::default().last().err().unwrap();
        assert_eq!(err.code, Code::Invalid);
    }

    #[test]
    fn an_updaters_failure_is_said_with_the_contracts_codes() {
        use tauri_plugin_updater::Error;
        let no_feed = check_failed(Error::ReleaseNotFound);
        assert_eq!(no_feed.code, Code::Unavailable);
        assert!(no_feed.message.starts_with("Could not check for updates. "), "{}", no_feed.message);
        assert_eq!(install_failed(Error::Network("503".into())).code, Code::Unavailable);
        assert_eq!(install_failed(Error::MissingSignedVersion).code, Code::Damaged);
        assert_eq!(install_failed(Error::TempDirNotFound).code, Code::Io);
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
