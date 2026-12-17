//! The vault library: where the vaults are, and everything done to a vault
//! as a whole (create, open, convert, protect, describe, move, delete).
//!
//! Plain functions over two folders and a `Session`, so all of it is tested
//! without Tauri. `commands.rs` only wraps them.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::backup;
use crate::clocks;
use crate::crypto::{random_key, KdfParams, Key};
use crate::device;
use crate::disk::{self, with_suffix};
use crate::error::{Code, CoreError, Result};
use crate::format1::{self, Converted};
use crate::keys::{self, Slots};
use crate::model::{
    new_id, now_ms, BackupMeta, Hue, Opened, PasswordSet, VaultEntry, VaultPatch, VaultStatus,
};
use crate::settings;
use crate::session::Session;
use crate::store::{self, Store, BLOB_DIR, LOG_DIR};
use crate::vault_json::{self, Description};

pub const MIN_PASSWORD: usize = 8;
pub const MAX_NAME: usize = 60;
/// The id the list gives the first version's lone `vault.wnotes`.
pub const LEGACY_ID: &str = "legacy";
const LEGACY_NAME: &str = "My notes";
const VAULTS_DIR: &str = "vaults";
/// Beside the default folder: the vaults that live anywhere else.
const REGISTRY_FILE: &str = "vaults.json";
/// In the config folder: the vaults this computer has seen with a password,
/// each by its id and by the folder it was in. A description cannot talk one
/// of them out of having it, nor pass another vault off in its folder.
const PROTECTED_FILE: &str = "protected.json";
/// In the config folder: by vault id, how many wrong passwords in a row and
/// until when (Unix ms) the next try must wait.
const ATTEMPTS_FILE: &str = "attempts.json";

/// A vault this computer has seen with a password.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Seen {
    id: String,
    /// Empty: remembered by a build that kept the id alone.
    #[serde(default)]
    dir: String,
}

pub struct Library {
    /// `<data dir>/WNotes/`: the default `vaults/` folder, `vaults.json`,
    /// and the first version's `vault.wnotes`.
    pub home: PathBuf,
    /// The app's config folder: this computer's identity and settings.
    pub config: PathBuf,
    pub kdf: KdfParams,
}

/// What `createVault` is asked for.
pub struct NewVault<'a> {
    pub name: &'a str,
    pub password: Option<&'a str>,
    pub color: Hue,
    pub icon: Option<String>,
    /// The folder to create the vault's folder in; `None`: the app's own.
    pub dir: Option<&'a Path>,
}

/// What a folder turned out to hold.
enum Shape {
    Format2(Description),
    Format1(format1::Meta),
    /// The first version's file, in the app's folder and not in a vault's.
    Legacy,
    Damaged,
    Missing,
}

struct Found {
    entry: VaultEntry,
    dir: PathBuf,
    shape: Shape,
}

/// Characters Windows forbids in a path segment.
const FORBIDDEN_CHARS: &[char] = &['<', '>', ':', '"', '/', '\\', '|', '?', '*'];

/// Windows device names: reserved whatever the case and the extension.
const RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// A folder name for a vault created outside the app's folder: its name, as
/// far as every file system takes it, or its id.
fn folder_name(name: &str, id: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || FORBIDDEN_CHARS.contains(&c) { '_' } else { c })
        .collect();
    // Windows drops trailing dots and spaces from a segment.
    let cleaned = cleaned.trim().trim_end_matches('.').to_string();
    let stem = cleaned.split('.').next().unwrap_or_default();
    if cleaned.is_empty() || RESERVED_NAMES.iter().any(|r| r.eq_ignore_ascii_case(stem)) {
        return id.to_string();
    }
    cleaned
}

fn check_new_password(password: &str) -> Result<()> {
    if password.chars().count() < MIN_PASSWORD {
        return Err(CoreError::invalid(format!(
            "The password must be at least {MIN_PASSWORD} characters."
        )));
    }
    Ok(())
}

fn needs_password() -> CoreError {
    CoreError::new(Code::WrongPassword, "This vault needs its password.")
}

fn text(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

/// A folder as the memory of a vault's protection names it: resolved, so
/// that a link to it or another spelling of its path is the same place.
fn place(dir: &Path) -> String {
    text(&fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf()))
}

fn gave_password() -> CoreError {
    CoreError::damaged(
        "A password was given for this vault, and its description says it has none: the two disagree. If you expected a password here, do not open it: restore the vault's description or a backup.",
    )
}

/// Reads what `dir` holds and describes it for the list. `cached` is what
/// the list last knew of a vault outside the app's folder: all there is to
/// show when its folder cannot be read.
fn look(dir: PathBuf, external: bool, cached: Option<&VaultEntry>) -> Found {
    let shape = if let Some(description) = vault_json::read(&dir) {
        Shape::Format2(description)
    } else if let Some(meta) = format1::read_meta(&dir) {
        Shape::Format1(meta)
    } else if dir.is_dir() {
        Shape::Damaged
    } else {
        Shape::Missing
    };
    let folder = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let unreadable = |status| match cached {
        Some(cached) => VaultEntry {
            status,
            ..cached.clone()
        },
        None => VaultEntry {
            id: folder.clone(),
            name: folder.clone(),
            color: Hue::default(),
            icon: None,
            protected: false,
            created: 0,
            status,
            path: text(&dir),
            external,
        },
    };
    let entry = match &shape {
        Shape::Format2(d) => VaultEntry {
            id: d.id.clone(),
            name: d.name.clone(),
            color: d.color,
            icon: d.icon.clone(),
            protected: d.protected,
            created: d.created,
            status: VaultStatus::Ok,
            path: text(&dir),
            external,
        },
        // Format 1 named a vault by its folder.
        Shape::Format1(meta) => VaultEntry {
            id: folder.clone(),
            name: meta.name.clone(),
            color: Hue::default(),
            icon: None,
            protected: meta.protected,
            created: meta.created,
            status: VaultStatus::Ok,
            path: text(&dir),
            external,
        },
        Shape::Missing => unreadable(VaultStatus::Missing),
        _ => unreadable(VaultStatus::Damaged),
    };
    Found { entry, dir, shape }
}

/// Copies a folder's files and folders. A link is left out: copying it
/// would carry whatever it points at into the vault's new folder.
fn copy_tree(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir(to)?;
    for item in fs::read_dir(from)? {
        let item = item?;
        let (kind, target) = (item.file_type()?, to.join(item.file_name()));
        if kind.is_dir() {
            copy_tree(&item.path(), &target)?;
        } else if kind.is_file() {
            fs::copy(item.path(), target)?;
        }
    }
    Ok(())
}

/// Moves a folder: a rename, or across disks a copy that removes the
/// original only once the copy is whole.
fn relocate(from: &Path, to: &Path) -> Result<()> {
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    let io = CoreError::io("move the vault");
    if let Err(e) = copy_tree(from, to) {
        // `to` did not exist before this call: only the half copy goes.
        let _ = fs::remove_dir_all(to);
        return Err(io(e));
    }
    fs::remove_dir_all(from).map_err(io)
}

/// Removes a vault's own files from a folder outside the app's, and the
/// folder only if nothing else is in it: it may hold what is not ours.
fn remove_vault_files(dir: &Path) -> Result<()> {
    let io = CoreError::io("delete the vault");
    for folder in [LOG_DIR, BLOB_DIR] {
        match fs::remove_dir_all(dir.join(folder)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(io(e)),
            _ => {}
        }
    }
    for file in [
        vault_json::FILE,
        format1::META_FILE,
        format1::KEPT_META_FILE,
        format1::KEPT_PLAIN_FILE,
        format1::ENCRYPTED_FILE,
    ] {
        let file = dir.join(file);
        disk::remove_if_exists(&file).map_err(&io)?;
        for suffix in ["tmp", "bak", "corrupt"] {
            disk::remove_if_exists(&with_suffix(&file, suffix)).map_err(&io)?;
        }
    }
    let _ = fs::remove_dir(dir);
    Ok(())
}

/// Leaves `store` as the open vault and answers with what it holds.
fn opened(
    s: &mut Session,
    store: Store,
    entry: VaultEntry,
    recovery_key: Option<Zeroizing<String>>,
) -> Opened {
    let state = store.state();
    s.open(store);
    Opened {
        entry,
        state,
        recovery_key,
        warnings: vec![],
    }
}

impl Library {
    /// The default folder: every folder in it is a vault of the app's own.
    pub fn root(&self) -> PathBuf {
        self.home.join(VAULTS_DIR)
    }

    fn legacy_file(&self) -> PathBuf {
        self.home.join(format1::ENCRYPTED_FILE)
    }

    fn in_root(&self, dir: &Path) -> bool {
        match (fs::canonicalize(dir), fs::canonicalize(self.root())) {
            (Ok(dir), Ok(root)) => dir.parent() == Some(root.as_path()),
            _ => false,
        }
    }

    fn registry(&self) -> Vec<VaultEntry> {
        fs::read(self.home.join(REGISTRY_FILE))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    fn save_registry(&self, entries: &[VaultEntry]) -> Result<()> {
        let json = serde_json::to_vec_pretty(entries).expect("entries serialize");
        disk::write_atomic(&self.home.join(REGISTRY_FILE), &json)
            .map_err(CoreError::io("save the list of vaults"))
    }

    /// Lists a vault outside the app's folder, in place of whatever was
    /// listed for its id or at its path.
    fn register(&self, entry: &VaultEntry) -> Result<()> {
        let mut entries = self.registry();
        entries.retain(|e| e.id != entry.id && e.path != entry.path);
        entries.push(entry.clone());
        self.save_registry(&entries)
    }

    fn unregister(&self, path: &str) -> Result<()> {
        let mut entries = self.registry();
        entries.retain(|e| e.path != path);
        self.save_registry(&entries)
    }

    fn seen_protected(&self) -> Vec<Seen> {
        let Ok(bytes) = fs::read(self.config.join(PROTECTED_FILE)) else {
            return vec![];
        };
        serde_json::from_slice::<Vec<Seen>>(&bytes)
            .or_else(|_| {
                serde_json::from_slice::<Vec<String>>(&bytes).map(|ids| {
                    ids.into_iter().map(|id| Seen { id, dir: String::new() }).collect()
                })
            })
            .unwrap_or_default()
    }

    fn save_protected(&self, seen: &[Seen]) -> Result<()> {
        let json = serde_json::to_vec_pretty(seen).expect("ids serialize");
        disk::write_atomic(&self.config.join(PROTECTED_FILE), &json)
            .map_err(CoreError::io("note the vault's protection"))
    }

    /// Notes that this computer has seen the vault in `dir` with a password,
    /// or, when the person removes it themselves, that it no longer has one.
    fn remember_protected(&self, vault: &str, dir: &Path, protected: bool) -> Result<()> {
        let mut seen = self.seen_protected();
        let here = Seen {
            id: vault.to_string(),
            dir: place(dir),
        };
        let known = seen.iter().any(|s| s.id == here.id || s.dir == here.dir);
        if (protected && seen.contains(&here)) || (!protected && !known) {
            return Ok(());
        }
        seen.retain(|s| s.id != here.id && s.dir != here.dir);
        if protected {
            seen.push(here);
        }
        self.save_protected(&seen)
    }

    /// A vault that was deleted: its folder no longer holds one to remember.
    /// By its folder alone: the id is whatever its description claimed.
    fn forget_protected(&self, dir: &Path) -> Result<()> {
        let (mut seen, here) = (self.seen_protected(), place(dir));
        if !seen.iter().any(|s| s.dir == here) {
            return Ok(());
        }
        seen.retain(|s| s.dir != here);
        self.save_protected(&seen)
    }

    /// A vault the person moved is remembered where it now is.
    fn follow_protected(&self, from: &str, to: &Path) -> Result<()> {
        let mut seen = self.seen_protected();
        if !seen.iter().any(|s| s.dir == from) {
            return Ok(());
        }
        for s in seen.iter_mut().filter(|s| s.dir == from) {
            s.dir = place(to);
        }
        self.save_protected(&seen)
    }

    /// What this computer remembers must still hold. A folder it knew with a
    /// password holds that same vault, with its password; a vault it knew
    /// with one has it wherever its folder went. Anything else was not done
    /// by its owner here: the description was replaced.
    fn refuse_downgrade(&self, dir: &Path, vault: &str, protected: bool) -> Result<()> {
        let here = place(dir);
        let replaced = self.seen_protected().iter().any(|s| {
            if s.dir == here {
                s.id != vault || !protected
            } else {
                s.id == vault && !protected
            }
        });
        if replaced {
            return Err(CoreError::damaged(
                "This vault had a password on this computer, and its description now says it has none, or that it is another vault: the description and the data disagree. Restore the vault's description or a backup.",
            ));
        }
        Ok(())
    }

    fn attempts(&self) -> BTreeMap<String, (u32, i64)> {
        fs::read(self.config.join(ATTEMPTS_FILE))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// Checks a password or a recovery key of `what` (a vault's id) behind
    /// that vault's own backoff, which is kept across restarts: quitting the
    /// app does not buy another guess.
    fn guarded<T>(&self, s: &mut Session, what: &str, check: impl FnOnce() -> Result<T>) -> Result<T> {
        let mut kept = self.attempts();
        if !s.knows(what) {
            if let Some(&(failed, until)) = kept.get(what) {
                s.recall(what, failed, u64::try_from(until - now_ms()).unwrap_or(0));
            }
        }
        let result = s.guarded(what, check);
        let now = match s.remaining_lockout() {
            _ if s.failed_attempts == 0 => None,
            left => Some((s.failed_attempts, now_ms() + left.map_or(0, |left| left.as_millis() as i64))),
        };
        if kept.get(what).copied() != now {
            match now {
                Some(now) => kept.insert(what.to_string(), now),
                None => kept.remove(what),
            };
            let json = serde_json::to_vec_pretty(&kept).expect("attempts serialize");
            disk::write_atomic(&self.config.join(ATTEMPTS_FILE), &json)
                .map_err(CoreError::io("note the wrong password"))?;
        }
        result
    }

    fn scan(&self) -> Result<Vec<Found>> {
        let mut all = Vec::new();
        match fs::read_dir(self.root()) {
            Ok(items) => {
                for item in items.flatten() {
                    // A link is not followed: what it points at is not the app's.
                    // What a restore set aside is kept, and is not a vault to list.
                    let set_aside = backup::is_set_aside(&item.file_name().to_string_lossy());
                    if item.file_type().map(|t| t.is_dir()).unwrap_or(false) && !set_aside {
                        all.push(look(item.path(), false, None));
                    }
                }
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(CoreError::io("read the vaults folder")(e)),
        }
        for cached in self.registry() {
            all.push(look(PathBuf::from(&cached.path), true, Some(&cached)));
        }
        // An id is one vault's. A later folder whose description claims one
        // already listed (a description is whatever its folder's writers say)
        // is not believed, and is named by its path: acting on it, to forget
        // it or delete it, never reaches the vault whose id it took.
        let mut claimed = std::collections::HashSet::from([LEGACY_ID.to_string()]);
        for found in &mut all {
            if !claimed.insert(found.entry.id.clone()) {
                found.entry.id = text(&found.dir);
                found.entry.status = VaultStatus::Damaged;
                found.shape = Shape::Damaged;
            }
        }
        all.sort_by_key(|f| f.entry.name.to_lowercase());
        let legacy = self.legacy_file();
        if legacy.is_file() {
            all.push(Found {
                entry: VaultEntry {
                    id: LEGACY_ID.to_string(),
                    name: LEGACY_NAME.to_string(),
                    color: Hue::default(),
                    icon: None,
                    protected: true,
                    created: 0,
                    status: VaultStatus::Legacy,
                    path: text(&legacy),
                    external: false,
                },
                dir: self.home.clone(),
                shape: Shape::Legacy,
            });
        }
        Ok(all)
    }

    /// The id comes from the WebView: it is only ever compared with the ids
    /// of the vaults found, never made into a path.
    fn find(&self, id: &str) -> Result<Found> {
        self.scan()?
            .into_iter()
            .find(|f| f.entry.id == id)
            .ok_or_else(|| CoreError::missing("That vault is not in the list any more."))
    }

    /// The names taken, in lower case, by vaults other than `except`. The
    /// first version's file has no name of its own to take.
    fn names(&self, except: Option<&str>) -> Result<Vec<String>> {
        Ok(self
            .list()?
            .iter()
            .filter(|v| v.status != VaultStatus::Legacy && Some(v.id.as_str()) != except)
            .map(|v| v.name.to_lowercase())
            .collect())
    }

    fn valid_name(&self, name: &str, except: Option<&str>) -> Result<String> {
        let name = name.trim();
        if name.is_empty() {
            return Err(CoreError::invalid("The vault needs a name."));
        }
        if name.chars().count() > MAX_NAME {
            return Err(CoreError::invalid(format!(
                "The name can be at most {MAX_NAME} characters."
            )));
        }
        let lower = name.to_lowercase();
        let taken = self.names(except)?.contains(&lower);
        if taken {
            return Err(CoreError::invalid("A vault with that name already exists."));
        }
        Ok(name.to_string())
    }

    /// A new data key and the slots that wrap it. The recovery key comes
    /// back to be shown once.
    fn protect(&self, vault: &str, password: &str) -> Result<(Key, Slots, Zeroizing<String>)> {
        let key = random_key();
        let (recovery, shown) = keys::recovery_slot(&key, &self.kdf, vault)?;
        let password = keys::password_slot(&key, password, &self.kdf, vault)?;
        Ok((key, Slots { password, recovery }, shown))
    }

    pub fn entry(&self, description: &Description, dir: &Path) -> VaultEntry {
        VaultEntry {
            id: description.id.clone(),
            name: description.name.clone(),
            color: description.color,
            icon: description.icon.clone(),
            protected: description.protected,
            created: description.created,
            status: VaultStatus::Ok,
            path: text(dir),
            external: !self.in_root(dir),
        }
    }

    /// Reads the vault's logs and leaves it open.
    fn enter(
        &self,
        s: &mut Session,
        entry: VaultEntry,
        dir: &Path,
        key: Option<Key>,
        recovery_key: Option<Zeroizing<String>>,
        now: i64,
    ) -> Result<Opened> {
        let store = Store::open(dir, &entry.id, key, device::load(&self.config)?, now)?;
        // Told once: from here on, what the logs hold now is what was seen.
        let warnings = store.cut_back_since(&clocks::load(&self.config, &entry.id));
        clocks::save(&self.config, &entry.id, &store.marks())?;
        Ok(Opened {
            warnings,
            ..opened(s, store, entry, recovery_key)
        })
    }

    pub fn list(&self) -> Result<Vec<VaultEntry>> {
        Ok(self.scan()?.into_iter().map(|f| f.entry).collect())
    }

    /// Creates the vault and leaves it open. With a password, the answer
    /// carries its recovery key.
    pub fn create(&self, s: &mut Session, new: NewVault) -> Result<Opened> {
        let name = self.valid_name(new.name, None)?;
        if let Some(password) = new.password {
            check_new_password(password)?;
        }
        let io = CoreError::io("create the vault's folder");
        let id = new_id();
        let dir = match new.dir {
            None => {
                fs::create_dir_all(self.root()).map_err(&io)?;
                self.root().join(&id)
            }
            Some(parent) if parent.is_absolute() && parent.is_dir() => {
                parent.join(folder_name(&name, &id))
            }
            Some(_) => return Err(CoreError::invalid("That folder does not exist.")),
        };
        // Never into a folder that is already there: it could hold anything.
        fs::create_dir(&dir).map_err(|e| match e.kind() {
            io::ErrorKind::AlreadyExists => CoreError::invalid(format!(
                "That folder already holds something named \"{}\".",
                folder_name(&name, &id)
            )),
            _ => io(e),
        })?;

        let mut description = Description {
            format: vault_json::FORMAT,
            id,
            name,
            color: new.color,
            icon: new.icon,
            created: now_ms(),
            protected: false,
            kdf: None,
            slots: None,
        };
        let (key, shown) = match new.password {
            Some(password) => {
                let (key, slots, shown) = self.protect(&description.id, password)?;
                description.protected = true;
                description.kdf = Some(self.kdf);
                description.slots = Some(slots);
                (Some(key), Some(shown))
            }
            None => (None, None),
        };
        vault_json::write(&dir, &description)?;
        let entry = self.entry(&description, &dir);
        if entry.external {
            self.register(&entry)?;
        }
        if entry.protected {
            self.remember_protected(&entry.id, &dir, true)?;
        }
        self.close(s);
        self.enter(s, entry, &dir, key, shown, description.created)
    }

    /// Opens a vault, converting an older format first. Any vault that was
    /// open is closed, whether this open succeeds or not.
    pub fn open(&self, s: &mut Session, id: &str, password: Option<&str>) -> Result<Opened> {
        self.close(s);
        let found = self.find(id)?;
        let now = now_ms();
        match found.shape {
            Shape::Format2(description) => {
                self.refuse_downgrade(&found.dir, &description.id, description.protected)?;
                let key = match description.protection()? {
                    None if password.is_some() => return Err(gave_password()),
                    None => None,
                    Some((kdf, slots)) => {
                        keys::check_kdf(kdf, &self.kdf)?;
                        let password = password.ok_or_else(needs_password)?;
                        let key = self.guarded(s, &description.id, || {
                            keys::open_with_password(&slots.password, password, kdf, &description.id)
                        })?;
                        self.remember_protected(&description.id, &found.dir, true)?;
                        Some(key)
                    }
                };
                // A conversion that stopped before tidying up: finished here,
                // and harmless when there is nothing to finish.
                let _ = fs::rename(
                    found.dir.join(format1::META_FILE),
                    found.dir.join(format1::KEPT_META_FILE),
                );
                self.enter(s, found.entry, &found.dir, key, None, now)
            }
            Shape::Format1(meta) => self.convert_format1(s, found.entry, &found.dir, meta, password, now),
            Shape::Legacy => self.convert_legacy(s, password, now),
            Shape::Damaged => Err(CoreError::damaged("This vault's description cannot be read.")),
            Shape::Missing => Err(CoreError::missing(
                "This vault's folder cannot be reached. Connect the disk or the folder it lives in.",
            )),
        }
    }

    /// Writes a converted vault's records, then its description. Only that
    /// last write makes the folder a format-2 vault: a conversion that stops
    /// before it starts over at the next open, from the old file.
    fn write_converted(
        &self,
        dir: &Path,
        description: &Description,
        key: Option<Key>,
        converted: &Converted,
        now: i64,
    ) -> Result<Store> {
        let device = device::load(&self.config)?;
        store::set_log_aside(dir, &device.id, now)?;
        let mut store = Store::open(dir, &description.id, key, device, now)?;
        store.put_folders(now, &converted.folders)?;
        store.put_notes(now, &converted.notes)?;
        vault_json::write(dir, description)?;
        store.describe_again();
        Ok(store)
    }

    /// Format 1, converted where it is. The old files stay in the folder:
    /// `vault.wnotes` as it was, the plain `vault.json` as `vault.v1.json`.
    fn convert_format1(
        &self,
        s: &mut Session,
        entry: VaultEntry,
        dir: &Path,
        meta: format1::Meta,
        password: Option<&str>,
        now: i64,
    ) -> Result<Opened> {
        // A vault this computer knew in today's format never goes back to the old one.
        self.refuse_downgrade(dir, &entry.id, false)?;
        if !meta.protected && password.is_some() {
            return Err(gave_password());
        }
        let mut description = Description {
            format: vault_json::FORMAT,
            id: entry.id,
            name: meta.name,
            color: entry.color,
            icon: None,
            created: meta.created,
            protected: meta.protected,
            kdf: None,
            slots: None,
        };
        let (store, shown) = if meta.protected {
            let password = password.ok_or_else(needs_password)?;
            let file = dir.join(format1::ENCRYPTED_FILE);
            let converted = self.guarded(s, &description.id, || format1::read_encrypted(&file, password, &self.kdf))?;
            let (key, slots, shown) = self.protect(&description.id, password)?;
            description.kdf = Some(self.kdf);
            description.slots = Some(slots);
            let store = self.write_converted(dir, &description, Some(key), &converted, now)?;
            self.remember_protected(&description.id, dir, true)?;
            (store, Some(shown))
        } else {
            // Format 2 needs the old plain file's name. Moved aside first: a
            // conversion that stops here finds it under its new name.
            let (plain, kept) = (dir.join(format1::PLAIN_FILE), dir.join(format1::KEPT_PLAIN_FILE));
            if !kept.exists() {
                fs::rename(&plain, &kept).map_err(CoreError::io("keep the old vault's file"))?;
            }
            let converted = format1::read_plain(&kept)?;
            (self.write_converted(dir, &description, None, &converted, now)?, None)
        };
        // `meta.json` is what marks a folder as format 1: under another name
        // the folder is never converted (and its log rewritten) a second time.
        let _ = fs::rename(dir.join(format1::META_FILE), dir.join(format1::KEPT_META_FILE));
        Ok(opened(s, store, self.entry(&description, dir), shown))
    }

    /// The first version's lone file becomes a vault of the app's own, with
    /// the same password. The file moves into the new vault's folder: kept,
    /// and no longer listed as a vault from an older version.
    fn convert_legacy(&self, s: &mut Session, password: Option<&str>, now: i64) -> Result<Opened> {
        let password = password.ok_or_else(needs_password)?;
        let file = self.legacy_file();
        let converted = self.guarded(s, LEGACY_ID, || format1::read_encrypted(&file, password, &self.kdf))?;

        let taken = self.names(None)?;
        let name = (1..)
            .map(|n| if n == 1 { LEGACY_NAME.to_string() } else { format!("{LEGACY_NAME} {n}") })
            .find(|name| !taken.contains(&name.to_lowercase()))
            .expect("some number is free");
        let id = new_id();
        let dir = self.root().join(&id);
        fs::create_dir_all(&dir).map_err(CoreError::io("create the vault's folder"))?;
        let (key, slots, shown) = self.protect(&id, password)?;
        let description = Description {
            format: vault_json::FORMAT,
            id,
            name,
            color: Hue::default(),
            icon: None,
            created: now,
            protected: true,
            kdf: Some(self.kdf),
            slots: Some(slots),
        };
        let store = self.write_converted(&dir, &description, Some(key), &converted, now)?;
        self.remember_protected(&description.id, &dir, true)?;
        let kept = dir.join(format1::ENCRYPTED_FILE);
        let _ = fs::rename(with_suffix(&file, "bak"), with_suffix(&kept, "bak"));
        let _ = fs::rename(&file, &kept);
        Ok(opened(s, store, self.entry(&description, &dir), Some(shown)))
    }

    /// Opens with the recovery key, sets `new_password` and replaces the
    /// recovery key: the answer carries the new one.
    pub fn open_with_recovery_key(
        &self,
        s: &mut Session,
        id: &str,
        recovery_key: &str,
        new_password: &str,
    ) -> Result<Opened> {
        self.close(s);
        check_new_password(new_password)?;
        let found = self.find(id)?;
        let no_key = || CoreError::invalid("This vault has no recovery key.");
        let mut description = match found.shape {
            Shape::Format2(description) => description,
            Shape::Damaged => return Err(CoreError::damaged("This vault's description cannot be read.")),
            Shape::Missing => return Err(CoreError::missing("This vault's folder cannot be reached.")),
            _ => return Err(no_key()),
        };
        let vault = description.id.clone();
        self.refuse_downgrade(&found.dir, &vault, description.protected)?;
        let (kdf, slots) = description.protection()?.ok_or_else(no_key)?;
        keys::check_kdf(kdf, &self.kdf)?;
        let key = self.guarded(s, &vault, || keys::open_with_recovery_key(&slots.recovery, recovery_key, kdf, &vault))?;

        let (recovery, shown) = keys::recovery_slot(&key, &self.kdf, &vault)?;
        let password = keys::password_slot(&key, new_password, &self.kdf, &vault)?;
        description.kdf = Some(self.kdf);
        description.slots = Some(Slots { password, recovery });
        vault_json::write(&found.dir, &description)?;
        format1::remove_kept(&found.dir)?;
        self.remember_protected(&vault, &found.dir, true)?;
        self.enter(s, found.entry, &found.dir, Some(key), Some(shown), now_ms())
    }

    /// Closes the open vault: its log is compacted, its key dropped, and it
    /// is backed up if its schedule says one is due. A backup that fails does
    /// not keep the vault from closing.
    pub fn close(&self, s: &mut Session) {
        let dir = s.current().map(|open| open.dir().to_path_buf());
        if let Some(open) = s.current() {
            // Not kept from closing by it: the marks of the last open still stand.
            let _ = clocks::save(&self.config, open.vault_id(), &open.marks());
        }
        s.close();
        if let Some(dir) = dir {
            let _ = self.back_up_if_due(&dir, now_ms());
        }
    }

    /// `AppSettings.backupDir`, or `backups/` beside the default vaults folder.
    pub fn backups_root(&self) -> PathBuf {
        match settings::get(&self.config).backup_dir {
            Some(dir) if !dir.trim().is_empty() => PathBuf::from(dir),
            _ => self.home.join("backups"),
        }
    }

    fn back_up_if_due(&self, dir: &Path, now: i64) -> Result<()> {
        let root = self.backups_root();
        let Some(description) = vault_json::read(dir) else {
            return Ok(());
        };
        let newest = backup::list(&root).iter().filter(|b| b.vault == description.id).map(|b| b.at).max();
        if backup::due(settings::get(&self.config).backup_every, newest, now) {
            backup::create(dir, &root, now)?;
            backup::prune(&root, &description.id, now)?;
        }
        Ok(())
    }

    /// Copies the open vault into the backup folder now.
    pub fn backup_now(&self, s: &mut Session) -> Result<BackupMeta> {
        let dir = s.store()?.dir().to_path_buf();
        let (root, now) = (self.backups_root(), now_ms());
        let made = backup::create(&dir, &root, now)?;
        backup::prune(&root, &made.vault, now)?;
        Ok(made)
    }

    pub fn list_backups(&self) -> Vec<BackupMeta> {
        backup::list(&self.backups_root())
    }

    /// Puts a backup in the place of its vault, which must be closed. The
    /// folder it replaces is set aside beside it, never deleted. A vault no
    /// longer in the list comes back in the app's own folder.
    pub fn restore_backup(&self, s: &Session, id: &str) -> Result<VaultEntry> {
        let root = self.backups_root();
        let chosen = backup::list(&root)
            .into_iter()
            .find(|b| b.id == id)
            .ok_or_else(|| CoreError::missing("That backup is not there any more."))?;
        let listed = self.scan()?.into_iter().find(|f| f.entry.id == chosen.vault);
        let (target, external) = match listed {
            Some(found) if found.entry.status == VaultStatus::Missing => {
                return Err(CoreError::missing(
                    "This vault's folder cannot be reached. Connect the disk or the folder it lives in.",
                ))
            }
            Some(found) if !matches!(found.shape, Shape::Legacy) => (found.dir, found.entry.external),
            None if backup::safe_segment(&chosen.vault) => (self.root().join(&chosen.vault), false),
            _ => return Err(CoreError::invalid("That backup cannot be put back.")),
        };
        if s.current().is_some_and(|open| open.dir() == target) {
            return Err(CoreError::invalid("Close the vault before restoring a backup of it."));
        }
        backup::restore(&root, &chosen, &target, now_ms())?;
        let restored = look(target.clone(), external, None).entry;
        // The person put this description here themselves: it is what this
        // computer now knows of the vault's protection.
        self.remember_protected(&restored.id, &target, restored.protected)?;
        // And its logs are older than the ones this computer last read, by their owner's doing.
        clocks::forget(&self.config, &restored.id)?;
        if external {
            self.register(&restored)?;
        }
        Ok(restored)
    }

    /// Name, color and icon. Only `vault.json` changes, so it works on a
    /// closed vault and needs no password.
    pub fn describe(&self, id: &str, patch: VaultPatch) -> Result<VaultEntry> {
        let found = self.find(id)?;
        let mut description = match found.shape {
            Shape::Format2(description) => description,
            Shape::Damaged => return Err(CoreError::damaged("This vault's description cannot be read.")),
            Shape::Missing => return Err(CoreError::missing("This vault's folder cannot be reached.")),
            _ => {
                return Err(CoreError::invalid(
                    "Open this vault once before changing its name, color or icon.",
                ))
            }
        };
        if let Some(name) = &patch.name {
            description.name = self.valid_name(name, Some(id))?;
        }
        if let Some(color) = patch.color {
            description.color = color;
        }
        if let Some(icon) = patch.icon {
            description.icon = icon;
        }
        vault_json::write(&found.dir, &description)?;
        let entry = VaultEntry {
            name: description.name,
            color: description.color,
            icon: description.icon,
            ..found.entry
        };
        if entry.external {
            self.register(&entry)?;
        }
        Ok(entry)
    }

    /// On the open vault: adds (`current` none), changes, or removes (`next`
    /// none) its password. Changing rewraps the data key and rewrites no
    /// data; adding and removing rewrite every log and blob. Adding answers
    /// with the vault's recovery key.
    pub fn set_password(
        &self,
        s: &mut Session,
        current: Option<&str>,
        next: Option<&str>,
    ) -> Result<PasswordSet> {
        let (id, dir) = {
            let store = s.store()?;
            (store.vault_id().to_string(), store.dir().to_path_buf())
        };
        if let Some(next) = next {
            check_new_password(next)?;
        }
        let mut description = vault_json::read(&dir)
            .ok_or_else(|| CoreError::damaged("This vault's description cannot be read."))?;
        let protection = description.protection()?.map(|(kdf, slots)| (*kdf, slots.clone()));
        let mut shown = None;
        match (protection, next) {
            (None, None) => {
                return Ok(PasswordSet {
                    entry: self.entry(&description, &dir),
                    recovery_key: None,
                })
            }
            (None, Some(next)) => {
                let (key, slots, recovery) = self.protect(&id, next)?;
                description.protected = true;
                description.kdf = Some(self.kdf);
                description.slots = Some(slots);
                s.store()?.recode(Some(key), || vault_json::write(&dir, &description))?;
                self.remember_protected(&id, &dir, true)?;
                // The copies of before are clear text: they go, and a backup
                // of the vault as it now is takes the place of those that went.
                let backups = self.backups_root();
                if backup::drop_clear_copies(&backups, &id, &dir)? {
                    backup::create(&dir, &backups, now_ms())?;
                }
                shown = Some(recovery);
            }
            (Some((kdf, slots)), next) => {
                keys::check_kdf(&kdf, &self.kdf)?;
                let current = current.ok_or_else(|| {
                    CoreError::new(Code::WrongPassword, "Enter the current password.")
                })?;
                let key = self.guarded(s, &id, || keys::open_with_password(&slots.password, current, &kdf, &id))?;
                match next {
                    Some(next) => {
                        description.slots = Some(Slots {
                            password: keys::password_slot(&key, next, &kdf, &id)?,
                            recovery: slots.recovery,
                        });
                        vault_json::write(&dir, &description)?;
                        s.store()?.describe_again();
                    }
                    None => {
                        description.protected = false;
                        description.kdf = None;
                        description.slots = None;
                        // First, or the vault its owner just unprotected
                        // would be refused at the next open.
                        self.remember_protected(&id, &dir, false)?;
                        s.store()?.recode(None, || vault_json::write(&dir, &description))?;
                    }
                }
            }
        }
        // What a conversion kept answers to the old password, or to none.
        format1::remove_kept(&dir)?;
        let entry = self.entry(&description, &dir);
        if entry.external {
            self.register(&entry)?;
        }
        Ok(PasswordSet {
            entry,
            recovery_key: shown,
        })
    }

    /// A new recovery key for the open vault; the old one stops working.
    pub fn new_recovery_key(&self, s: &mut Session, password: &str) -> Result<Zeroizing<String>> {
        let (id, dir) = {
            let store = s.store()?;
            (store.vault_id().to_string(), store.dir().to_path_buf())
        };
        let mut description = vault_json::read(&dir)
            .ok_or_else(|| CoreError::damaged("This vault's description cannot be read."))?;
        let (kdf, slots) = description
            .protection()?
            .map(|(kdf, slots)| (*kdf, slots.clone()))
            .ok_or_else(|| CoreError::invalid("Only a vault with a password has a recovery key."))?;
        keys::check_kdf(&kdf, &self.kdf)?;
        let key = self.guarded(s, &id, || keys::open_with_password(&slots.password, password, &kdf, &id))?;
        let (recovery, shown) = keys::recovery_slot(&key, &kdf, &id)?;
        description.slots = Some(Slots {
            password: slots.password,
            recovery,
        });
        vault_json::write(&dir, &description)?;
        s.store()?.describe_again();
        Ok(shown)
    }

    /// Adds a vault that already exists in `dir` to the list.
    pub fn add(&self, dir: &Path) -> Result<VaultEntry> {
        let not_a_vault = || CoreError::invalid("That folder does not hold a WNotes vault.");
        if !dir.is_absolute() {
            return Err(not_a_vault());
        }
        let added = look(dir.to_path_buf(), true, None);
        if !matches!(added.shape, Shape::Format2(_)) {
            return Err(not_a_vault());
        }
        if let Some(listed) = self.scan()?.into_iter().find(|f| f.entry.id == added.entry.id) {
            let same_place = match (fs::canonicalize(&listed.dir), fs::canonicalize(dir)) {
                (Ok(a), Ok(b)) => a == b,
                _ => false,
            };
            if same_place {
                return Ok(listed.entry);
            }
            // A listed vault that went missing and turned up here is the same one.
            if listed.entry.status != VaultStatus::Missing {
                return Err(CoreError::invalid(
                    "This vault is already in the list, from another folder.",
                ));
            }
        }
        self.register(&added.entry)?;
        Ok(added.entry)
    }

    /// Moves a closed vault's folder into `to`.
    pub fn move_vault(&self, s: &Session, id: &str, to: &Path) -> Result<VaultEntry> {
        let found = self.find(id)?;
        match found.shape {
            Shape::Format2(_) | Shape::Format1(_) => {}
            Shape::Legacy => return Err(CoreError::invalid("Open this vault once before moving it.")),
            Shape::Damaged => return Err(CoreError::damaged("This vault's description cannot be read.")),
            Shape::Missing => return Err(CoreError::missing("This vault's folder cannot be reached.")),
        }
        if s.current().is_some_and(|open| open.dir() == found.dir) {
            return Err(CoreError::invalid("Close the vault before moving it."));
        }
        let inside_itself = match (fs::canonicalize(to), fs::canonicalize(&found.dir)) {
            (Ok(to), Ok(from)) => to.starts_with(from),
            _ => false,
        };
        if !to.is_absolute() || !to.is_dir() || inside_itself {
            return Err(CoreError::invalid("Choose an existing folder outside the vault."));
        }
        let name = found.dir.file_name().unwrap_or_default();
        let target = to.join(name);
        if target.exists() {
            return Err(CoreError::invalid(format!(
                "That folder already holds something named \"{}\".",
                name.to_string_lossy()
            )));
        }
        let was = place(&found.dir);
        relocate(&found.dir, &target)?;
        self.follow_protected(&was, &target)?;
        if found.entry.external {
            self.unregister(&found.entry.path)?;
        }
        let moved = look(target.clone(), !self.in_root(&target), None);
        if moved.entry.external {
            self.register(&moved.entry)?;
        }
        Ok(moved.entry)
    }

    /// Takes a vault outside the app's folder off the list. Its files stay.
    pub fn forget(&self, s: &mut Session, id: &str) -> Result<()> {
        let found = self.find(id)?;
        if !found.entry.external {
            return Err(CoreError::invalid(
                "Only a vault outside the app's folder can be taken off the list.",
            ));
        }
        if s.current().is_some_and(|open| open.dir() == found.dir) {
            self.close(s);
        }
        self.unregister(&found.entry.path)
    }

    /// Deletes a vault's folder. Needs no password: it is how a vault whose
    /// password was forgotten gets cleared away.
    pub fn delete(&self, s: &mut Session, id: &str) -> Result<()> {
        // Deleting what is already gone is not an error.
        let Some(found) = self.scan()?.into_iter().find(|f| f.entry.id == id) else {
            return Ok(());
        };
        if s.current().is_some_and(|open| open.dir() == found.dir) {
            s.discard();
        }
        self.forget_protected(&found.dir)?;
        clocks::forget(&self.config, &found.entry.id)?;
        let io = CoreError::io("delete the vault");
        match found.shape {
            Shape::Legacy => {
                let file = self.legacy_file();
                for suffix in ["tmp", "bak", "corrupt"] {
                    disk::remove_if_exists(&with_suffix(&file, suffix)).map_err(&io)?;
                }
                disk::remove_if_exists(&file).map_err(&io)
            }
            _ if !found.entry.external => {
                // Defence in depth: whatever the scan said, never remove
                // anything that does not resolve to a direct child of the
                // vaults folder.
                let dir = fs::canonicalize(&found.dir).map_err(&io)?;
                let root = fs::canonicalize(self.root()).map_err(&io)?;
                if dir.parent() != Some(root.as_path()) {
                    return Err(CoreError::invalid("That is not a vault's folder."));
                }
                fs::remove_dir_all(&found.dir).map_err(&io)
            }
            Shape::Format2(_) | Shape::Format1(_) => {
                remove_vault_files(&found.dir)?;
                self.unregister(&found.entry.path)
            }
            // Out of reach, or no longer recognizably a vault: it leaves the
            // list and nothing in that folder is removed.
            _ => self.unregister(&found.entry.path),
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::format1::tests::{assert_converted, encrypted_file, OLD_JSON};
    use crate::model::Note;
    use crate::store::tests::{contains, note};

    pub const TEST_KDF: KdfParams = KdfParams {
        m_cost: 1024,
        t_cost: 1,
        p_cost: 1,
    };

    pub fn library() -> (tempfile::TempDir, Library) {
        let d = tempfile::tempdir().unwrap();
        let lib = Library {
            home: d.path().join("WNotes"),
            config: d.path().join("config"),
            kdf: TEST_KDF,
        };
        (d, lib)
    }

    pub fn new<'a>(name: &'a str, password: Option<&'a str>) -> NewVault<'a> {
        NewVault {
            name,
            password,
            color: Hue::Coral,
            icon: None,
            dir: None,
        }
    }

    fn put(s: &mut Session, notes: &[Note]) {
        s.store().unwrap().put_notes(now_ms(), notes).unwrap();
    }

    fn titles(opened: &Opened) -> Vec<&str> {
        opened.state.notes.iter().map(|n| n.title.as_str()).collect()
    }

    /// Every byte of every file in a vault's `log/`.
    fn logs(dir: &Path) -> Vec<u8> {
        let mut files: Vec<PathBuf> =
            fs::read_dir(dir.join(LOG_DIR)).unwrap().map(|e| e.unwrap().path()).collect();
        files.sort();
        files.iter().flat_map(|f| fs::read(f).unwrap()).collect()
    }

    fn code<T>(result: Result<T>) -> Code {
        result.err().expect("an error").code
    }

    #[test]
    fn an_unprotected_vault_is_readable_json_and_opens_without_a_password() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let opened = lib.create(&mut s, new("Scratch", None)).unwrap();
        assert!(!opened.entry.protected);
        assert_eq!(opened.recovery_key, None);
        assert_eq!(opened.entry.status, VaultStatus::Ok);
        assert!(!opened.entry.external);
        put(&mut s, &[note("n", "Groceries")]);

        let dir = lib.root().join(&opened.entry.id);
        assert_eq!(Path::new(&opened.entry.path), dir);
        assert!(contains(&logs(&dir), br#""title":"Groceries""#));
        let description = fs::read_to_string(dir.join(vault_json::FILE)).unwrap();
        assert!(!description.contains("slots"));

        lib.close(&mut s);
        assert!(!s.is_open());
        let again = lib.open(&mut s, &opened.entry.id, None).unwrap();
        assert_eq!(titles(&again), vec!["Groceries"]);
        assert_eq!(again.entry, opened.entry);
    }

    #[test]
    fn a_protected_vault_writes_no_plaintext_and_needs_its_password() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let opened = lib.create(&mut s, new("Work", Some("long password"))).unwrap();
        assert!(opened.entry.protected);
        assert!(opened.recovery_key.is_some());
        let id = opened.entry.id;
        put(&mut s, &[note("n", "Mendoza meeting")]);
        lib.close(&mut s);

        let dir = lib.root().join(&id);
        assert!(!contains(&logs(&dir), b"Mendoza"));
        let description = fs::read(dir.join(vault_json::FILE)).unwrap();
        assert!(!contains(&description, b"long password"));
        assert!(!contains(&description, opened.recovery_key.unwrap().as_bytes()));

        // No password is not an attempt; a wrong one is, and is counted.
        assert_eq!(code(lib.open(&mut s, &id, None)), Code::WrongPassword);
        assert_eq!(s.failed_attempts, 0);
        assert_eq!(code(lib.open(&mut s, &id, Some("wrong one"))), Code::WrongPassword);
        assert_eq!(s.failed_attempts, 1);
        let refused = lib.open(&mut s, &id, Some("long password")).unwrap_err();
        assert_eq!(refused.code, Code::TooManyAttempts);
        assert_eq!(refused.wait, Some(1));

        s.locked_until = None; // skip the backoff wait
        let again = lib.open(&mut s, &id, Some("long password")).unwrap();
        assert_eq!(titles(&again), vec!["Mendoza meeting"]);
        assert_eq!(again.recovery_key, None);
        assert_eq!(s.failed_attempts, 0);
    }

    #[test]
    fn create_validates_name_and_password() {
        let (_d, lib) = library();
        let mut s = Session::default();
        assert_eq!(code(lib.create(&mut s, new("Work", Some("short")))), Code::Invalid);
        assert_eq!(code(lib.create(&mut s, new("   ", None))), Code::Invalid);
        assert_eq!(code(lib.create(&mut s, new(&"x".repeat(MAX_NAME + 1), None))), Code::Invalid);
        lib.create(&mut s, new(" Work ", None)).unwrap();
        assert_eq!(code(lib.create(&mut s, new("work", None))), Code::Invalid);
        let names: Vec<String> = lib.list().unwrap().into_iter().map(|v| v.name).collect();
        assert_eq!(names, vec!["Work"]);
    }

    #[test]
    fn the_list_is_sorted_by_name_and_shows_a_damaged_folder() {
        let (_d, lib) = library();
        let mut s = Session::default();
        lib.create(&mut s, new("zeta", None)).unwrap();
        lib.create(&mut s, new("Alpha", Some("long password"))).unwrap();
        fs::create_dir_all(lib.root().join("broken")).unwrap();
        fs::write(lib.root().join("broken").join(vault_json::FILE), b"{ not json").unwrap();
        fs::write(lib.root().join("stray.txt"), b"x").unwrap();

        let listed: Vec<(String, bool, VaultStatus)> =
            lib.list().unwrap().into_iter().map(|v| (v.name, v.protected, v.status)).collect();
        assert_eq!(
            listed,
            vec![
                ("Alpha".to_string(), true, VaultStatus::Ok),
                ("broken".to_string(), false, VaultStatus::Damaged),
                ("zeta".to_string(), false, VaultStatus::Ok),
            ]
        );
        assert_eq!(code(lib.open(&mut s, "broken", None)), Code::Damaged);
        assert_eq!(code(lib.open(&mut s, "no such vault", None)), Code::Missing);
    }

    #[test]
    fn a_missing_default_folder_lists_nothing() {
        let (_d, lib) = library();
        assert!(lib.list().unwrap().is_empty());
    }

    #[test]
    fn opening_during_a_lockout_is_refused_without_deriving() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Work", Some("long password"))).unwrap().entry.id;
        lib.close(&mut s);
        s.record_failure();
        assert_eq!(code(lib.open(&mut s, &id, Some("long password"))), Code::TooManyAttempts);
    }

    #[test]
    fn opening_an_unprotected_vault_does_not_reset_the_backoff() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let protected = lib.create(&mut s, new("Work", Some("long password"))).unwrap().entry.id;
        let scratch = lib.create(&mut s, new("Scratch", None)).unwrap().entry.id;
        assert_eq!(code(lib.open(&mut s, &protected, Some("wrong one"))), Code::WrongPassword);
        // Well past the test's own running time.
        s.locked_until = Some(std::time::Instant::now() + std::time::Duration::from_secs(30));

        lib.open(&mut s, &scratch, None).unwrap();
        assert_eq!(s.failed_attempts, 1);
        assert!(s.check_lockout().is_err());
    }

    #[test]
    fn a_failed_open_closes_the_previously_open_vault() {
        let (_d, lib) = library();
        let mut s = Session::default();
        lib.create(&mut s, new("A", None)).unwrap();
        assert!(s.is_open());
        assert!(lib.open(&mut s, "missing-id", None).is_err());
        assert!(!s.is_open());
    }

    #[test]
    fn records_need_an_open_vault() {
        let mut s = Session::default();
        assert_eq!(s.store().err().unwrap().code, Code::NotOpen);
        let (_d, lib) = library();
        assert_eq!(code(lib.set_password(&mut s, None, Some("long password"))), Code::NotOpen);
        assert_eq!(code(lib.new_recovery_key(&mut s, "long password")), Code::NotOpen);
    }

    #[test]
    fn changing_the_password_rewrites_no_log_and_retires_the_old_one() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Work", Some("first password"))).unwrap().entry.id;
        put(&mut s, &[note("n", "kept")]);
        let dir = lib.root().join(&id);
        let before = logs(&dir);

        // The current password is asked for, and a wrong one is counted.
        assert_eq!(code(lib.set_password(&mut s, None, Some("second password"))), Code::WrongPassword);
        assert_eq!(
            code(lib.set_password(&mut s, Some("not it at all"), Some("second password"))),
            Code::WrongPassword
        );
        assert_eq!(s.failed_attempts, 1);
        s.locked_until = None;

        let set = lib.set_password(&mut s, Some("first password"), Some("second password")).unwrap();
        assert!(set.entry.protected);
        // The recovery key did not change, so none is shown.
        assert_eq!(set.recovery_key, None);
        assert_eq!(logs(&dir), before);

        lib.close(&mut s);
        assert_eq!(code(lib.open(&mut s, &id, Some("first password"))), Code::WrongPassword);
        s.locked_until = None;
        let again = lib.open(&mut s, &id, Some("second password")).unwrap();
        assert_eq!(titles(&again), vec!["kept"]);
    }

    #[test]
    fn the_recovery_key_opens_sets_a_new_password_and_is_replaced() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let created = lib.create(&mut s, new("Work", Some("first password"))).unwrap();
        let (id, old_key) = (created.entry.id, created.recovery_key.unwrap());
        put(&mut s, &[note("n", "kept")]);
        let before = logs(&lib.root().join(&id));

        // A wrong recovery key is refused, and counted like a wrong password.
        let wrong = "0000-0000-0000-0000-0000-0000";
        assert_eq!(
            code(lib.open_with_recovery_key(&mut s, &id, wrong, "second password")),
            Code::WrongPassword
        );
        assert_eq!(s.failed_attempts, 1);
        assert!(!s.is_open());
        assert_eq!(
            code(lib.open_with_recovery_key(&mut s, &id, &old_key, "second password")),
            Code::TooManyAttempts
        );
        s.locked_until = None;
        assert_eq!(code(lib.open_with_recovery_key(&mut s, &id, &old_key, "short")), Code::Invalid);

        let opened = lib.open_with_recovery_key(&mut s, &id, &old_key, "second password").unwrap();
        assert_eq!(titles(&opened), vec!["kept"]);
        let new_key = opened.recovery_key.unwrap();
        assert_ne!(new_key, old_key);
        assert_eq!(s.failed_attempts, 0);
        // The data key is the same: nothing was rewritten.
        assert_eq!(logs(&lib.root().join(&id)), before);

        // The old password and the old recovery key are both retired.
        assert_eq!(code(lib.open(&mut s, &id, Some("first password"))), Code::WrongPassword);
        s.locked_until = None;
        assert_eq!(
            code(lib.open_with_recovery_key(&mut s, &id, &old_key, "third password")),
            Code::WrongPassword
        );
        s.locked_until = None;
        assert_eq!(titles(&lib.open(&mut s, &id, Some("second password")).unwrap()), vec!["kept"]);
        lib.open_with_recovery_key(&mut s, &id, &new_key, "third password").unwrap();
    }

    #[test]
    fn a_new_recovery_key_retires_the_old_one_and_needs_the_password() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let created = lib.create(&mut s, new("Work", Some("long password"))).unwrap();
        let (id, old_key) = (created.entry.id, created.recovery_key.unwrap());

        assert_eq!(code(lib.new_recovery_key(&mut s, "not the password")), Code::WrongPassword);
        s.locked_until = None;
        let new_key = lib.new_recovery_key(&mut s, "long password").unwrap();
        assert_ne!(new_key, old_key);

        assert_eq!(
            code(lib.open_with_recovery_key(&mut s, &id, &old_key, "another password")),
            Code::WrongPassword
        );
        s.locked_until = None;
        lib.open_with_recovery_key(&mut s, &id, &new_key, "another password").unwrap();

        let scratch = lib.create(&mut s, new("Scratch", None)).unwrap().entry.id;
        assert_eq!(code(lib.new_recovery_key(&mut s, "long password")), Code::Invalid);
        assert_eq!(
            code(lib.open_with_recovery_key(&mut s, &scratch, &new_key, "another password")),
            Code::Invalid
        );
    }

    #[test]
    fn adding_a_password_seals_what_was_written_and_gives_a_recovery_key() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Scratch", None)).unwrap().entry.id;
        put(&mut s, &[note("n", "first draft")]);
        let blob =
            s.store().unwrap().add_attachment(now_ms(), "a.txt", "text/plain", b"attached words").unwrap();
        let dir = lib.root().join(&id);

        assert_eq!(code(lib.set_password(&mut s, None, Some("short"))), Code::Invalid);
        let set = lib.set_password(&mut s, None, Some("long password")).unwrap();
        assert!(set.entry.protected);
        let recovery_key = set.recovery_key.unwrap();
        assert!(!contains(&logs(&dir), b"first draft"));
        assert!(!contains(&fs::read(dir.join(BLOB_DIR).join(&blob.id)).unwrap(), b"attached"));

        // Still open, and what is written next is sealed too.
        put(&mut s, &[note("m", "second draft")]);
        assert!(!contains(&logs(&dir), b"second draft"));
        lib.close(&mut s);

        assert_eq!(code(lib.open(&mut s, &id, None)), Code::WrongPassword);
        let again = lib.open(&mut s, &id, Some("long password")).unwrap();
        assert_eq!(again.state.notes.len(), 2);
        assert_eq!(s.store().unwrap().attachment(&blob.id).unwrap().1, b"attached words");
        lib.open_with_recovery_key(&mut s, &id, &recovery_key, "another password").unwrap();
    }

    #[test]
    fn removing_the_password_writes_readable_json_again() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Work", Some("long password"))).unwrap().entry.id;
        put(&mut s, &[note("n", "kept")]);
        let dir = lib.root().join(&id);

        let set = lib.set_password(&mut s, Some("long password"), None).unwrap();
        assert!(!set.entry.protected);
        assert_eq!(set.recovery_key, None);
        assert!(contains(&logs(&dir), br#""title":"kept""#));
        assert!(!fs::read_to_string(dir.join(vault_json::FILE)).unwrap().contains("slots"));

        lib.close(&mut s);
        assert_eq!(titles(&lib.open(&mut s, &id, None).unwrap()), vec!["kept"]);
        // Removing it from a vault that has none changes nothing.
        assert!(!lib.set_password(&mut s, None, None).unwrap().entry.protected);
    }

    fn never_back_up(lib: &Library) {
        let patch = serde_json::json!({ "backupEvery": "never" });
        settings::set(&lib.config, patch.as_object().unwrap()).unwrap();
    }

    #[test]
    fn a_backup_is_listed_and_restoring_it_puts_the_old_notes_back() {
        for password in [None, Some("long password")] {
            let (_d, lib) = library();
            never_back_up(&lib);
            let mut s = Session::default();
            let entry = lib.create(&mut s, new("Work", password)).unwrap().entry;
            put(&mut s, &[note("n1", "as it was"), note("n2", "to be lost")]);
            let blob = s.store().unwrap().add_attachment(now_ms(), "a.txt", "text/plain", b"attached").unwrap();
            assert!(lib.list_backups().is_empty());

            let made = lib.backup_now(&mut s).unwrap();
            assert_eq!((made.vault.as_str(), made.vault_name.as_str()), (entry.id.as_str(), "Work"));
            assert!(made.size > 0 && made.at > 0);
            assert_eq!(lib.list_backups(), vec![made.clone()]);
            if password.is_some() {
                let copy = lib.backups_root().join(&entry.id).join(made.at.to_string());
                assert!(!contains(&logs(&copy), b"as it was"));
            }

            // Then things go wrong in the vault.
            put(&mut s, &[note("n1", "overwritten")]);
            s.store().unwrap().purge_notes(now_ms(), &["n2".to_string()]).unwrap();
            assert_eq!(code(lib.restore_backup(&s, &made.id)), Code::Invalid);
            lib.close(&mut s);

            let restored = lib.restore_backup(&s, &made.id).unwrap();
            assert_eq!(restored, entry);
            let opened = lib.open(&mut s, &entry.id, password).unwrap();
            assert_eq!(titles(&opened), vec!["as it was", "to be lost"]);
            assert_eq!(s.store().unwrap().attachment(&blob.id).unwrap().1, b"attached");

            // What the backup replaced is still there, beside the vault, and
            // is not listed as a vault.
            let beside: Vec<PathBuf> = fs::read_dir(lib.root())
                .unwrap()
                .map(|e| e.unwrap().path())
                .filter(|p| p.to_string_lossy().contains(".replaced-"))
                .collect();
            assert_eq!(beside.len(), 1);
            assert!(beside[0].join(vault_json::FILE).exists() && beside[0].join(LOG_DIR).exists());
            assert_eq!(lib.list().unwrap().len(), 1);
            assert_eq!(code(lib.restore_backup(&s, "no such backup")), Code::Missing);
            assert_eq!(code(lib.restore_backup(&s, "../../etc/1")), Code::Missing);
        }
    }

    #[test]
    fn a_backup_brings_back_a_vault_that_was_deleted() {
        let (_d, lib) = library();
        never_back_up(&lib);
        let mut s = Session::default();
        let entry = lib.create(&mut s, new("Work", Some("long password"))).unwrap().entry;
        put(&mut s, &[note("n", "kept by the backup")]);
        let made = lib.backup_now(&mut s).unwrap();
        lib.delete(&mut s, &entry.id).unwrap();
        assert!(lib.list().unwrap().is_empty());

        assert_eq!(lib.restore_backup(&s, &made.id).unwrap(), entry);
        let opened = lib.open(&mut s, &entry.id, Some("long password")).unwrap();
        assert_eq!(titles(&opened), vec!["kept by the backup"]);
    }

    #[test]
    fn a_backup_of_another_protection_is_the_persons_own_doing() {
        let (_d, lib) = library();
        never_back_up(&lib);
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Work", None)).unwrap().entry.id;
        put(&mut s, &[note("n", "plain then")]);
        let plain = lib.backup_now(&mut s).unwrap();
        // A password is added: the backup in clear text gives way to one of the vault as it now is.
        lib.set_password(&mut s, None, Some("long password")).unwrap();
        let sealed = lib.list_backups();
        assert_eq!(sealed.len(), 1);
        assert_ne!(sealed[0].id, plain.id);
        lib.set_password(&mut s, Some("long password"), None).unwrap();
        lib.close(&mut s);

        // Known here without a password, the vault comes back with one
        // because the person restored it so: it opens, and is remembered so.
        assert!(lib.restore_backup(&s, &sealed[0].id).unwrap().protected);
        assert_eq!(titles(&lib.open(&mut s, &id, Some("long password")).unwrap()), vec!["plain then"]);
        lib.close(&mut s);
        strip_protection(&lib.root().join(&id));
        assert_eq!(code(lib.open(&mut s, &id, None)), Code::Damaged);
    }

    #[test]
    fn closing_backs_a_vault_up_when_its_schedule_says_so() {
        let (d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Work", None)).unwrap().entry.id;
        put(&mut s, &[note("n", "x")]);
        lib.close(&mut s);
        // Daily by default: the first close makes one, the next does not.
        assert_eq!(lib.list_backups().len(), 1);
        lib.open(&mut s, &id, None).unwrap();
        lib.close(&mut s);
        assert_eq!(lib.list_backups().len(), 1);

        // A day later it is due again; and never, when the person says never.
        let dir = lib.root().join(&id);
        let tomorrow = now_ms() + 21 * 60 * 60 * 1000;
        lib.back_up_if_due(&dir, tomorrow).unwrap();
        assert_eq!(lib.list_backups().len(), 2);
        never_back_up(&lib);
        lib.back_up_if_due(&dir, tomorrow + 30 * 24 * 60 * 60 * 1000).unwrap();
        assert_eq!(lib.list_backups().len(), 2);

        // The folder the person chose is where they go, a folder per vault.
        let chosen = d.path().join("My backups");
        let patch = serde_json::json!({ "backupDir": chosen.to_string_lossy(), "backupEvery": "weekly" });
        settings::set(&lib.config, patch.as_object().unwrap()).unwrap();
        lib.open(&mut s, &id, None).unwrap();
        lib.close(&mut s);
        let listed = lib.list_backups();
        assert_eq!(listed.len(), 1);
        assert!(chosen.join(&id).join(listed[0].at.to_string()).join(vault_json::FILE).exists());
    }

    #[test]
    fn old_backups_are_pruned_and_the_list_is_newest_first_across_vaults() {
        const DAY: i64 = 24 * 60 * 60 * 1000;
        let (_d, lib) = library();
        never_back_up(&lib);
        let mut s = Session::default();
        let work = lib.create(&mut s, new("Work", None)).unwrap().entry.id;
        put(&mut s, &[note("n", "x")]);
        let home = lib.create(&mut s, new("Home", None)).unwrap().entry.id;
        lib.close(&mut s);
        let (root, now) = (lib.backups_root(), 1000 * DAY);
        // Forty daily backups of one vault, three of the other.
        for days in 0..40 {
            backup::create(&lib.root().join(&work), &root, now - days * DAY).unwrap();
        }
        for days in [1, 3, 50] {
            backup::create(&lib.root().join(&home), &root, now - days * DAY - 1).unwrap();
        }
        backup::prune(&root, &work, now).unwrap();

        let listed = lib.list_backups();
        assert!(listed.windows(2).all(|pair| pair[0].at >= pair[1].at));
        let ages = |vault: &str| -> Vec<i64> {
            listed.iter().filter(|b| b.vault == vault).map(|b| (now - b.at) / DAY).collect()
        };
        assert_eq!(ages(&work), vec![0, 1, 2, 3, 4, 5, 6, 7, 14, 21, 28]);
        // The other vault's backups were not this prune's to judge.
        assert_eq!(ages(&home), vec![1, 3, 50]);
        assert_eq!(listed.iter().find(|b| b.vault == home).unwrap().vault_name, "Home");
    }

    /// `vault.json` as someone with access to the folder would rewrite it to
    /// talk the app out of the password.
    fn strip_protection(dir: &Path) {
        let mut description = vault_json::read(dir).unwrap();
        description.protected = false;
        description.kdf = None;
        description.slots = None;
        vault_json::write(dir, &description).unwrap();
    }

    #[test]
    fn a_description_that_drops_the_password_does_not_open_sealed_data() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Work", Some("long password"))).unwrap().entry.id;
        put(&mut s, &[note("n", "secret")]);
        lib.close(&mut s);
        let dir = lib.root().join(&id);
        strip_protection(&dir);
        let sealed = logs(&dir);

        // On a computer that never saw this vault: its logs give it away.
        let stranger = Library {
            home: lib.home.clone(),
            config: lib.config.join("another computer"),
            kdf: TEST_KDF,
        };
        let err = stranger.open(&mut s, &id, None).unwrap_err();
        assert_eq!(err.code, Code::Damaged);
        assert!(err.message.contains("disagree"));
        assert!(!s.is_open());
        assert_eq!(logs(&dir), sealed);
    }

    #[test]
    fn a_vault_seen_with_a_password_is_refused_without_one_until_its_owner_removes_it() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Work", Some("long password"))).unwrap().entry.id;
        put(&mut s, &[note("n", "secret")]);
        lib.close(&mut s);
        let dir = lib.root().join(&id);
        let honest = fs::read(dir.join(vault_json::FILE)).unwrap();

        // The description is swapped and the logs removed: the vault would
        // open empty, and take the next notes in clear text.
        strip_protection(&dir);
        let hidden = dir.with_extension("hidden");
        fs::rename(dir.join(LOG_DIR), &hidden).unwrap();
        let err = lib.open(&mut s, &id, None).unwrap_err();
        assert_eq!(err.code, Code::Damaged);
        assert!(err.message.contains("disagree"));
        assert!(!dir.join(LOG_DIR).exists());

        // Put back as it was, it opens; and once its owner removes the
        // password here, it opens without one.
        fs::rename(&hidden, dir.join(LOG_DIR)).unwrap();
        fs::write(dir.join(vault_json::FILE), honest).unwrap();
        lib.open(&mut s, &id, Some("long password")).unwrap();
        lib.set_password(&mut s, Some("long password"), None).unwrap();
        lib.close(&mut s);
        assert_eq!(titles(&lib.open(&mut s, &id, None).unwrap()), vec!["secret"]);

        // A password added again is remembered again.
        lib.set_password(&mut s, None, Some("another password")).unwrap();
        lib.close(&mut s);
        strip_protection(&dir);
        fs::remove_dir_all(dir.join(LOG_DIR)).unwrap();
        assert_eq!(code(lib.open(&mut s, &id, None)), Code::Damaged);
    }

    #[test]
    fn describing_works_on_a_closed_vault_and_rejects_a_taken_name() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let a = lib.create(&mut s, new("Work", Some("long password"))).unwrap().entry.id;
        lib.create(&mut s, new("Home", None)).unwrap();
        lib.close(&mut s);

        let patch = |json: serde_json::Value| serde_json::from_value::<VaultPatch>(json).unwrap();
        assert_eq!(code(lib.describe(&a, patch(serde_json::json!({ "name": "home" })))), Code::Invalid);
        let entry = lib
            .describe(&a, patch(serde_json::json!({ "name": " Office ", "color": "mint", "icon": "star" })))
            .unwrap();
        assert_eq!((entry.name.as_str(), entry.color, entry.icon.as_deref()), ("Office", Hue::Mint, Some("star")));
        // Its own name in another case is not "taken"; an absent field stays.
        let entry = lib.describe(&a, patch(serde_json::json!({ "name": "office", "icon": null }))).unwrap();
        assert_eq!((entry.name.as_str(), entry.color, entry.icon.as_deref()), ("office", Hue::Mint, None));

        let listed = lib.list().unwrap();
        assert_eq!(listed[1], entry);
        // The password still opens it: the slots were not touched.
        lib.open(&mut s, &a, Some("long password")).unwrap();
    }

    #[test]
    fn deleting_the_open_vault_closes_it_and_removes_its_folder() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Work", Some("long password"))).unwrap().entry.id;
        put(&mut s, &[note("n", "gone")]);
        lib.delete(&mut s, &id).unwrap();
        assert!(!s.is_open());
        assert!(!lib.root().join(&id).exists());
        assert!(lib.list().unwrap().is_empty());
        // Deleting what is already gone is not an error.
        lib.delete(&mut s, &id).unwrap();
    }

    #[test]
    fn deleting_a_damaged_vault_works() {
        let (_d, lib) = library();
        let dir = lib.root().join("broken");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(vault_json::FILE), b"garbage").unwrap();
        lib.delete(&mut Session::default(), "broken").unwrap();
        assert!(!dir.exists());
    }

    /// The id is only compared with the vaults found: nothing the WebView
    /// sends can name the vaults folder, its parent or a path.
    #[test]
    fn delete_removes_nothing_for_an_id_that_is_not_a_listed_vault() {
        let (d, lib) = library();
        let mut s = Session::default();
        let kept = lib.create(&mut s, new("Work", None)).unwrap().entry.id;
        fs::write(d.path().join("precious.txt"), b"x").unwrap();

        let outside = d.path().to_string_lossy().into_owned();
        for id in ["..", ".", "", "...", " ", "../..", "vaults", &outside, "a/b", "C:x", "nul"] {
            lib.delete(&mut s, id).unwrap();
        }
        assert!(d.path().join("precious.txt").exists());
        assert!(lib.root().exists());
        let listed: Vec<String> = lib.list().unwrap().into_iter().map(|v| v.id).collect();
        assert_eq!(listed, vec![kept]);
    }

    /// Defence in depth: a folder in the vaults folder that resolves
    /// elsewhere is neither listed nor removed.
    #[cfg(unix)]
    #[test]
    fn a_link_in_the_vaults_folder_is_never_followed() {
        let (d, lib) = library();
        let mut s = Session::default();
        lib.create(&mut s, new("Work", None)).unwrap();
        let outside = d.path().join("documents");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("thesis.txt"), b"years of work").unwrap();
        std::os::unix::fs::symlink(&outside, lib.root().join("link")).unwrap();

        assert_eq!(lib.list().unwrap().len(), 1);
        lib.delete(&mut s, "link").unwrap();
        assert!(outside.join("thesis.txt").exists());
    }

    #[test]
    fn a_vault_created_elsewhere_is_listed_as_external_under_its_name() {
        let (d, lib) = library();
        let mut s = Session::default();
        let elsewhere = d.path().join("Dropbox");
        fs::create_dir_all(&elsewhere).unwrap();
        let created = lib
            .create(&mut s, NewVault { dir: Some(&elsewhere), ..new("Shared: notes", None) })
            .unwrap();
        assert!(created.entry.external);
        assert_eq!(Path::new(&created.entry.path), elsewhere.join("Shared_ notes"));
        assert!(elsewhere.join("Shared_ notes").join(vault_json::FILE).exists());
        assert_eq!(lib.list().unwrap(), vec![created.entry.clone()]);

        // Never into a folder that is already there, nor a folder that is not.
        lib.describe(&created.entry.id, VaultPatch { name: Some("Renamed".into()), ..VaultPatch::default() })
            .unwrap();
        assert_eq!(
            code(lib.create(&mut s, NewVault { dir: Some(&elsewhere), ..new("Shared: notes", None) })),
            Code::Invalid
        );
        let nowhere = d.path().join("nowhere");
        assert_eq!(
            code(lib.create(&mut s, NewVault { dir: Some(&nowhere), ..new("Other", None) })),
            Code::Invalid
        );
    }

    #[test]
    fn an_external_vault_is_added_moved_forgotten_and_listed_as_missing() {
        let (d, lib) = library();
        let mut s = Session::default();
        // A vault made on another computer, arriving in a synced folder.
        let (_other, other_lib) = library();
        let made = other_lib.create(&mut s, new("Travel", Some("long password"))).unwrap().entry;
        put(&mut s, &[note("n", "Lisbon")]);
        other_lib.close(&mut s);
        let synced = d.path().join("Sync");
        fs::create_dir_all(&synced).unwrap();
        let arrived = synced.join("Travel");
        relocate(&other_lib.root().join(&made.id), &arrived).unwrap();

        // Added.
        assert_eq!(code(lib.add(&synced)), Code::Invalid);
        assert_eq!(code(lib.add(Path::new("relative"))), Code::Invalid);
        let added = lib.add(&arrived).unwrap();
        assert_eq!((added.id.as_str(), added.name.as_str()), (made.id.as_str(), "Travel"));
        assert!(added.external && added.protected);
        assert_eq!(added.status, VaultStatus::Ok);
        assert_eq!(lib.add(&arrived).unwrap(), added);
        assert_eq!(lib.list().unwrap(), vec![added.clone()]);
        assert_eq!(titles(&lib.open(&mut s, &made.id, Some("long password")).unwrap()), vec!["Lisbon"]);

        // Moved: not while open, not onto something, then for real.
        let drive = d.path().join("Drive");
        fs::create_dir_all(&drive).unwrap();
        assert_eq!(code(lib.move_vault(&s, &made.id, &drive)), Code::Invalid);
        lib.close(&mut s);
        assert_eq!(code(lib.move_vault(&s, &made.id, &arrived)), Code::Invalid);
        assert_eq!(code(lib.move_vault(&s, &made.id, &d.path().join("nowhere"))), Code::Invalid);
        let moved = lib.move_vault(&s, &made.id, &drive).unwrap();
        assert_eq!(Path::new(&moved.path), drive.join("Travel"));
        assert!(moved.external && !arrived.exists());
        assert_eq!(lib.list().unwrap(), vec![moved.clone()]);
        assert_eq!(titles(&lib.open(&mut s, &made.id, Some("long password")).unwrap()), vec!["Lisbon"]);
        lib.close(&mut s);

        // Its folder gone (the drive unplugged): listed as missing, by what was known of it.
        let unplugged = d.path().join("unplugged");
        fs::rename(&drive, &unplugged).unwrap();
        let missing = lib.list().unwrap();
        assert_eq!(missing, vec![VaultEntry { status: VaultStatus::Missing, ..moved.clone() }]);
        assert_eq!(code(lib.open(&mut s, &made.id, Some("long password"))), Code::Missing);
        // Plugged back in, it is there again.
        fs::rename(&unplugged, &drive).unwrap();
        assert_eq!(lib.list().unwrap(), vec![moved]);

        // Forgotten: off the list, its files where they were.
        lib.forget(&mut s, &made.id).unwrap();
        assert!(lib.list().unwrap().is_empty());
        assert!(drive.join("Travel").join(vault_json::FILE).exists());
        assert_eq!(code(lib.forget(&mut s, &made.id)), Code::Missing);

        // Moved into the app's own folder it is no longer external.
        lib.add(&drive.join("Travel")).unwrap();
        fs::create_dir_all(lib.root()).unwrap();
        let home = lib.move_vault(&s, &made.id, &lib.root()).unwrap();
        assert!(!home.external);
        assert_eq!(lib.list().unwrap(), vec![home.clone()]);
        assert_eq!(code(lib.forget(&mut s, &made.id)), Code::Invalid);
        // And back out, it is external again without being added.
        let out = lib.move_vault(&s, &made.id, &synced).unwrap();
        assert!(out.external);
        assert_eq!(lib.list().unwrap(), vec![out]);
    }

    #[test]
    fn deleting_an_external_vault_removes_its_files_and_nothing_else_in_the_folder() {
        let (d, lib) = library();
        let mut s = Session::default();
        let parent = d.path().join("Documents");
        fs::create_dir_all(&parent).unwrap();
        let created = lib.create(&mut s, NewVault { dir: Some(&parent), ..new("Notes", None) }).unwrap();
        put(&mut s, &[note("n", "x")]);
        let dir = PathBuf::from(&created.entry.path);
        fs::write(dir.join("thesis.txt"), b"not the app's").unwrap();

        lib.delete(&mut s, &created.entry.id).unwrap();
        assert!(!s.is_open());
        assert!(lib.list().unwrap().is_empty());
        assert!(!dir.join(vault_json::FILE).exists() && !dir.join(LOG_DIR).exists());
        assert_eq!(fs::read(dir.join("thesis.txt")).unwrap(), b"not the app's");

        // With nothing else in it, the folder goes too.
        let created = lib.create(&mut s, NewVault { dir: Some(&parent), ..new("Other", None) }).unwrap();
        lib.delete(&mut s, &created.entry.id).unwrap();
        assert!(!Path::new(&created.entry.path).exists());
    }

    #[test]
    fn deleting_an_external_vault_that_is_out_of_reach_removes_no_file() {
        let (d, lib) = library();
        let mut s = Session::default();
        let parent = d.path().join("Drive");
        fs::create_dir_all(&parent).unwrap();
        let created = lib.create(&mut s, NewVault { dir: Some(&parent), ..new("Notes", None) }).unwrap();
        lib.close(&mut s);
        // Where the vault was there is now something else.
        let dir = PathBuf::from(&created.entry.path);
        fs::remove_file(dir.join(vault_json::FILE)).unwrap();
        fs::create_dir_all(dir.join(LOG_DIR)).unwrap();
        fs::write(dir.join(LOG_DIR).join("server.log"), b"someone else's log").unwrap();

        assert_eq!(lib.list().unwrap()[0].status, VaultStatus::Damaged);
        lib.delete(&mut s, &created.entry.id).unwrap();
        assert!(lib.list().unwrap().is_empty());
        assert!(dir.join(LOG_DIR).join("server.log").exists());
    }

    /// A format-1 vault as the old version left it in the vaults folder.
    fn format1_vault(lib: &Library, id: &str, name: &str, password: Option<&str>) -> PathBuf {
        let dir = lib.root().join(id);
        fs::create_dir_all(&dir).unwrap();
        let meta = serde_json::json!({ "id": id, "name": name, "protected": password.is_some(), "created": 42 });
        fs::write(dir.join(format1::META_FILE), meta.to_string()).unwrap();
        match password {
            Some(password) => fs::write(
                dir.join(format1::ENCRYPTED_FILE),
                encrypted_file(password, OLD_JSON.as_bytes()),
            ),
            None => fs::write(dir.join(format1::PLAIN_FILE), OLD_JSON),
        }
        .unwrap();
        dir
    }

    #[test]
    fn an_unprotected_format_1_vault_converts_and_keeps_its_old_file() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let dir = format1_vault(&lib, "old-plain", "Casa", None);
        let listed = lib.list().unwrap();
        assert_eq!((listed[0].id.as_str(), listed[0].name.as_str()), ("old-plain", "Casa"));
        assert_eq!((listed[0].status, listed[0].protected, listed[0].created), (VaultStatus::Ok, false, 42));

        let opened = lib.open(&mut s, "old-plain", None).unwrap();
        assert_converted(&opened.state.folders, &opened.state.notes);
        assert_eq!(opened.entry, VaultEntry { ..listed[0].clone() });
        assert_eq!(opened.recovery_key, None);

        // The old file is still there, under the name format 2 left it.
        assert_eq!(fs::read(dir.join(format1::KEPT_PLAIN_FILE)).unwrap(), OLD_JSON.as_bytes());
        assert!(dir.join(format1::KEPT_META_FILE).exists());
        assert_eq!(vault_json::read(&dir).unwrap().id, "old-plain");

        // It is a format-2 vault from now on: opening again converts nothing.
        put(&mut s, &[note("new", "written after")]);
        lib.close(&mut s);
        let again = lib.open(&mut s, "old-plain", None).unwrap();
        assert_eq!(again.state.notes.len(), 3);
        assert_eq!(lib.list().unwrap().len(), 1);
    }

    #[test]
    fn a_protected_format_1_vault_converts_with_its_password_and_keeps_its_old_file() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let dir = format1_vault(&lib, "old-sealed", "Trabajo", Some("old password"));
        let old_file = fs::read(dir.join(format1::ENCRYPTED_FILE)).unwrap();

        assert_eq!(code(lib.open(&mut s, "old-sealed", None)), Code::WrongPassword);
        assert_eq!(code(lib.open(&mut s, "old-sealed", Some("not the one"))), Code::WrongPassword);
        assert_eq!(s.failed_attempts, 1);
        // A refused password converts nothing.
        assert!(!dir.join(vault_json::FILE).exists());
        s.locked_until = None;

        let opened = lib.open(&mut s, "old-sealed", Some("old password")).unwrap();
        assert_converted(&opened.state.folders, &opened.state.notes);
        assert!(opened.entry.protected);
        let recovery_key = opened.recovery_key.unwrap();
        assert_eq!(fs::read(dir.join(format1::ENCRYPTED_FILE)).unwrap(), old_file);
        assert!(!contains(&logs(&dir), b"Reunion"));
        assert!(!contains(&logs(&dir), b"Firmar"));

        // The same password opens it, and it has a working recovery key.
        lib.close(&mut s);
        let again = lib.open(&mut s, "old-sealed", Some("old password")).unwrap();
        assert_converted(&again.state.folders, &again.state.notes);
        assert_eq!(again.recovery_key, None);

        // A new password must not leave a copy the old one still opens.
        lib.open_with_recovery_key(&mut s, "old-sealed", &recovery_key, "new password").unwrap();
        assert!(!dir.join(format1::ENCRYPTED_FILE).exists());
    }

    #[test]
    fn a_conversion_that_stopped_halfway_starts_over() {
        for password in [None, Some("old password")] {
            let (_d, lib) = library();
            let mut s = Session::default();
            let dir = format1_vault(&lib, "old", "Casa", password);
            // What stopping after the log and before `vault.json` leaves.
            let opened = lib.open(&mut s, "old", password).unwrap();
            lib.close(&mut s);
            assert_eq!(opened.state.notes.len(), 2);
            fs::remove_file(dir.join(vault_json::FILE)).unwrap();
            fs::rename(dir.join(format1::KEPT_META_FILE), dir.join(format1::META_FILE)).unwrap();
            // A conversion that stopped there had not yet noted the vault's protection.
            let _ = fs::remove_file(lib.config.join(PROTECTED_FILE));

            let again = lib.open(&mut s, "old", password).unwrap();
            assert_converted(&again.state.folders, &again.state.notes);
            lib.close(&mut s);
            let third = lib.open(&mut s, "old", password).unwrap();
            assert_converted(&third.state.folders, &third.state.notes);
        }
    }

    #[test]
    fn adding_a_password_removes_the_plain_file_a_conversion_kept() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let dir = format1_vault(&lib, "old-plain", "Casa", None);
        fs::write(with_suffix(&dir.join(format1::PLAIN_FILE), "bak"), OLD_JSON).unwrap();
        lib.open(&mut s, "old-plain", None).unwrap();
        assert!(dir.join(format1::KEPT_PLAIN_FILE).exists());

        lib.set_password(&mut s, None, Some("long password")).unwrap();
        assert!(!dir.join(format1::KEPT_PLAIN_FILE).exists());
        assert!(!with_suffix(&dir.join(format1::PLAIN_FILE), "bak").exists());
        for file in fs::read_dir(&dir).unwrap().chain(fs::read_dir(dir.join(LOG_DIR)).unwrap()) {
            let path = file.unwrap().path();
            if path.is_file() {
                assert!(!contains(&fs::read(&path).unwrap(), b"Reunion"), "{path:?}");
            }
        }
    }

    #[test]
    fn the_first_versions_file_is_listed_as_legacy_and_converts_into_a_vault() {
        let (_d, lib) = library();
        let mut s = Session::default();
        fs::create_dir_all(&lib.home).unwrap();
        let legacy = lib.home.join(format1::ENCRYPTED_FILE);
        let old_file = encrypted_file("old password", OLD_JSON.as_bytes());
        fs::write(&legacy, &old_file).unwrap();
        // A vault already has the name the converted one would take.
        lib.create(&mut s, new("my notes", None)).unwrap();

        let listed = lib.list().unwrap();
        let entry = listed.last().unwrap();
        assert_eq!((entry.id.as_str(), entry.status, entry.protected), (LEGACY_ID, VaultStatus::Legacy, true));
        assert_eq!(Path::new(&entry.path), legacy);
        assert_eq!(code(lib.describe(LEGACY_ID, VaultPatch::default())), Code::Invalid);

        assert_eq!(code(lib.open(&mut s, LEGACY_ID, Some("not the one"))), Code::WrongPassword);
        assert_eq!(s.failed_attempts, 1);
        assert_eq!(fs::read(&legacy).unwrap(), old_file);
        s.locked_until = None;

        let opened = lib.open(&mut s, LEGACY_ID, Some("old password")).unwrap();
        assert_converted(&opened.state.folders, &opened.state.notes);
        assert_eq!(opened.entry.name, "My notes 2");
        assert_eq!(opened.entry.status, VaultStatus::Ok);
        assert!(opened.entry.protected && opened.recovery_key.is_some());

        // The old file is kept beside the new vault, and no longer listed.
        let dir = PathBuf::from(&opened.entry.path);
        assert_eq!(dir.parent(), Some(lib.root().as_path()));
        assert_eq!(fs::read(dir.join(format1::ENCRYPTED_FILE)).unwrap(), old_file);
        assert!(!legacy.exists());
        let listed = lib.list().unwrap();
        assert_eq!(listed.len(), 2);
        assert!(listed.iter().all(|v| v.status == VaultStatus::Ok));

        lib.close(&mut s);
        let again = lib.open(&mut s, &opened.entry.id, Some("old password")).unwrap();
        assert_converted(&again.state.folders, &again.state.notes);
    }

    #[test]
    fn deleting_the_legacy_entry_removes_only_the_old_file() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let kept = lib.create(&mut s, new("Work", None)).unwrap().entry.id;
        let legacy = lib.home.join(format1::ENCRYPTED_FILE);
        fs::write(&legacy, encrypted_file("old password", OLD_JSON.as_bytes())).unwrap();
        fs::write(with_suffix(&legacy, "bak"), b"older").unwrap();

        lib.delete(&mut s, LEGACY_ID).unwrap();
        assert!(!legacy.exists() && !with_suffix(&legacy, "bak").exists());
        let listed: Vec<String> = lib.list().unwrap().into_iter().map(|v| v.id).collect();
        assert_eq!(listed, vec![kept]);
        assert!(s.is_open());
    }

    #[test]
    fn folder_names_are_safe_on_every_file_system() {
        assert_eq!(folder_name("Work", "id"), "Work");
        assert_eq!(folder_name("a/b\\c:d", "id"), "a_b_c_d");
        assert_eq!(folder_name("dots...", "id"), "dots");
        assert_eq!(folder_name("...", "id"), "id");
        assert_eq!(folder_name("nul", "id"), "id");
        assert_eq!(folder_name("CON.txt", "id"), "id");
    }

    /// A log in clear text, as anyone who can write to the folder can make
    /// one: a note under a made-up computer's name.
    fn forge_log(dir: &Path, vault: &str, title: &str) {
        let frame = crate::log::Frame {
            clock: 1,
            kind: "note".into(),
            id: "forged".into(),
            data: serde_json::json!({ "title": title }),
            ..Default::default()
        };
        let mut bytes = crate::log::header(vault, "attacker");
        bytes.extend(crate::log::encode(None, vault, "attacker", 0, &frame).unwrap());
        fs::create_dir_all(dir.join(LOG_DIR)).unwrap();
        fs::write(dir.join(LOG_DIR).join("attacker.wnl"), bytes).unwrap();
    }

    #[test]
    fn a_remembered_vault_is_not_talked_out_of_its_password_by_another_id() {
        let (d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Work", Some("long password"))).unwrap().entry.id;
        put(&mut s, &[note("n", "secret")]);
        lib.close(&mut s);
        let dir = lib.root().join(&id);

        // The description says "no password" under another id, the sealed
        // logs are gone and a forged plain one is in their place.
        let mut description = vault_json::read(&dir).unwrap();
        description.id = "00000000-aaaa-4bbb-8ccc-000000000000".into();
        vault_json::write(&dir, &description).unwrap();
        strip_protection(&dir);
        fs::rename(dir.join(LOG_DIR), d.path().join("hidden")).unwrap();
        forge_log(&dir, &description.id, "forged");

        let listed = lib.list().unwrap();
        assert_eq!(listed.len(), 1);
        let err = lib.open(&mut s, &listed[0].id, None).unwrap_err();
        assert_eq!(err.code, Code::Damaged);
        assert!(err.message.contains("disagree"));
        assert!(!s.is_open());

        // Another vault with a password in that folder is not the one known there either.
        description.protected = true;
        vault_json::write(&dir, &description).unwrap();
        assert_eq!(code(lib.open(&mut s, &description.id, Some("long password"))), Code::Damaged);
    }

    #[test]
    fn a_remembered_vault_outside_the_apps_folder_does_not_convert_as_format_1() {
        let (d, lib) = library();
        let synced = d.path().join("Synced");
        fs::create_dir_all(&synced).unwrap();
        let mut s = Session::default();
        let outside = NewVault {
            dir: Some(&synced),
            ..new("Work", Some("long password"))
        };
        lib.create(&mut s, outside).unwrap();
        put(&mut s, &[note("n", "secret")]);
        lib.close(&mut s);
        let dir = synced.join("Work");

        // Dressed as an older, unprotected vault: its id is now its folder's name.
        fs::write(dir.join(vault_json::FILE), br#"{"folders":[],"notes":[{"id":"x","folder":null,"kind":"note","title":"forged"}]}"#).unwrap();
        fs::write(dir.join(format1::META_FILE), br#"{"name":"Work","protected":false}"#).unwrap();
        let listed = lib.list().unwrap();
        assert_eq!((listed[0].id.as_str(), listed[0].protected), ("Work", false));
        let err = lib.open(&mut s, "Work", None).unwrap_err();
        assert_eq!(err.code, Code::Damaged);
        assert!(!s.is_open());
        // Nothing was converted: the sealed log is where it was.
        assert!(!contains(&logs(&dir), b"forged"));
    }

    #[test]
    fn sealed_logs_cut_to_look_unfinished_still_give_a_swapped_description_away() {
        let (d, lib) = library();
        let synced = d.path().join("Synced");
        fs::create_dir_all(&synced).unwrap();
        let mut s = Session::default();
        let outside = NewVault {
            dir: Some(&synced),
            ..new("Work", Some("long password"))
        };
        let id = lib.create(&mut s, outside).unwrap().entry.id;
        put(&mut s, &[note("n", "secret")]);
        lib.close(&mut s);
        let dir = synced.join("Work");

        strip_protection(&dir);
        // Each sealed log's first frame is given a length past the end of the file.
        for item in fs::read_dir(dir.join(LOG_DIR)).unwrap() {
            let path = item.unwrap().path();
            let mut bytes = fs::read(&path).unwrap();
            let first = bytes.iter().position(|b| *b == b'\n').unwrap() + 1;
            bytes[first..first + 4].copy_from_slice(&u32::MAX.to_le_bytes());
            fs::write(&path, &bytes).unwrap();
        }
        forge_log(&dir, &id, "forged");
        let sealed = logs(&dir);

        // A computer that never saw this vault.
        let stranger = Library {
            home: d.path().join("another computer"),
            config: d.path().join("another computer's config"),
            kdf: TEST_KDF,
        };
        let entry = stranger.add(&dir).unwrap();
        assert!(!entry.protected);
        let err = stranger.open(&mut s, &entry.id, None).unwrap_err();
        assert_eq!(err.code, Code::Damaged);
        assert!(err.message.contains("disagree"));
        assert_eq!(logs(&dir), sealed);
    }

    #[test]
    fn a_log_headed_for_another_vault_stops_an_open_without_a_password() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Scratch", None)).unwrap().entry.id;
        lib.close(&mut s);
        let dir = lib.root().join(&id);
        // What a swapped description leaves behind: logs that name the vault it replaced.
        forge_log(&dir, "the vault this folder held before", "left behind");
        let err = lib.open(&mut s, &id, None).unwrap_err();
        assert_eq!(err.code, Code::Damaged);
        assert!(err.message.contains("disagree"));
    }

    #[test]
    fn a_password_given_for_a_vault_that_says_it_has_none_is_refused() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Scratch", None)).unwrap().entry.id;
        lib.close(&mut s);
        // The page asked for a password because the list said so a moment ago.
        let err = lib.open(&mut s, &id, Some("long password")).unwrap_err();
        assert_eq!(err.code, Code::Damaged);
        assert!(!s.is_open());
        lib.open(&mut s, &id, None).unwrap();
    }

    #[test]
    fn a_vault_the_person_moved_is_remembered_where_it_now_is() {
        let (d, lib) = library();
        let elsewhere = d.path().join("Elsewhere");
        fs::create_dir_all(&elsewhere).unwrap();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Work", Some("long password"))).unwrap().entry.id;
        lib.close(&mut s);
        lib.move_vault(&s, &id, &elsewhere).unwrap();
        let dir = elsewhere.join(&id);

        let mut description = vault_json::read(&dir).unwrap();
        description.id = "another id".into();
        vault_json::write(&dir, &description).unwrap();
        strip_protection(&dir);
        fs::remove_dir_all(dir.join(LOG_DIR)).ok();
        assert_eq!(code(lib.open(&mut s, "another id", None)), Code::Damaged);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_planted_where_a_temp_file_would_go_is_never_written_through() {
        use std::os::unix::fs::symlink;
        let (d, lib) = library();
        let synced = d.path().join("Synced");
        fs::create_dir_all(&synced).unwrap();
        let (theirs, also_theirs) = (d.path().join("their file"), d.path().join("their other file"));
        fs::write(&theirs, "the person's own").unwrap();
        fs::write(&also_theirs, "the person's own").unwrap();
        let mut s = Session::default();
        let outside = NewVault {
            dir: Some(&synced),
            ..new("Work", Some("long password"))
        };
        let id = lib.create(&mut s, outside).unwrap().entry.id;
        put(&mut s, &[note("n", "one")]);
        lib.close(&mut s);
        let dir = synced.join("Work");
        let log = fs::read_dir(dir.join(LOG_DIR)).unwrap().next().unwrap().unwrap().path();

        // Whoever syncs the folder plants links beside the files the core rewrites.
        symlink(&theirs, dir.join("vault.json.tmp")).unwrap();
        symlink(&also_theirs, disk::with_suffix(&log, "tmp")).unwrap();

        let recolored = VaultPatch {
            color: Some(Hue::Mint),
            ..VaultPatch::default()
        };
        lib.describe(&id, recolored).unwrap();
        // Three revisions in a moment: closing compacts the log.
        lib.open(&mut s, &id, Some("long password")).unwrap();
        for title in ["two", "three", "four"] {
            put(&mut s, &[note("n", title)]);
        }
        lib.close(&mut s);

        assert_eq!(fs::read_to_string(&theirs).unwrap(), "the person's own");
        assert_eq!(fs::read_to_string(&also_theirs).unwrap(), "the person's own");
        assert!(fs::symlink_metadata(dir.join(vault_json::FILE)).unwrap().is_file());
        assert_eq!(vault_json::read(&dir).unwrap().color, Hue::Mint);
    }

    #[cfg(unix)]
    #[test]
    fn a_description_a_log_or_a_blob_that_is_a_link_is_not_read() {
        use std::os::unix::fs::symlink;
        let (d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Scratch", None)).unwrap().entry.id;
        put(&mut s, &[note("n", "one")]);
        let blob = s.store().unwrap().add_attachment(now_ms(), "a.txt", "text/plain", b"attached").unwrap();
        lib.close(&mut s);
        let dir = lib.root().join(&id);
        let aside = d.path().join("aside");
        fs::create_dir_all(&aside).unwrap();

        // The attachment's file is a link to a file elsewhere: its bytes are not served.
        let file = dir.join(BLOB_DIR).join(&blob.id);
        fs::rename(&file, aside.join("blob")).unwrap();
        symlink(aside.join("blob"), &file).unwrap();
        lib.open(&mut s, &id, None).unwrap();
        assert!(s.store().unwrap().attachment(&blob.id).is_err());
        lib.close(&mut s);

        // Another computer's log is a link: the vault does not open on what it points at.
        symlink(aside.join("blob"), dir.join(LOG_DIR).join("other.wnl")).unwrap();
        assert_eq!(code(lib.open(&mut s, &id, None)), Code::Io);
        fs::remove_file(dir.join(LOG_DIR).join("other.wnl")).unwrap();
        lib.open(&mut s, &id, None).unwrap();
        lib.close(&mut s);

        // The description is a link: the folder is not a vault the list can describe.
        fs::rename(dir.join(vault_json::FILE), aside.join("vault.json")).unwrap();
        symlink(aside.join("vault.json"), dir.join(vault_json::FILE)).unwrap();
        assert_eq!(lib.list().unwrap()[0].status, VaultStatus::Damaged);
    }

    #[test]
    fn a_description_or_a_log_past_its_size_limit_is_not_read() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Scratch", None)).unwrap().entry.id;
        lib.close(&mut s);
        let dir = lib.root().join(&id);

        // A file of that length holding nothing: the limit is on what the folder claims.
        fs::create_dir_all(dir.join(LOG_DIR)).unwrap();
        let huge = fs::File::create(dir.join(LOG_DIR).join("other.wnl")).unwrap();
        huge.set_len(disk::MAX_LOG + 1).unwrap();
        assert_eq!(code(lib.open(&mut s, &id, None)), Code::Io);
        drop(huge);
        fs::remove_file(dir.join(LOG_DIR).join("other.wnl")).unwrap();

        let mut description = fs::read(dir.join(vault_json::FILE)).unwrap();
        description.resize(disk::MAX_DESCRIPTION as usize + 1, b' ');
        fs::write(dir.join(vault_json::FILE), description).unwrap();
        assert_eq!(lib.list().unwrap()[0].status, VaultStatus::Damaged);
    }

    #[cfg(unix)]
    #[test]
    fn moving_a_vault_across_disks_copies_no_link() {
        let d = tempfile::tempdir().unwrap();
        let (from, to) = (d.path().join("from"), d.path().join("to"));
        fs::create_dir_all(from.join(BLOB_DIR)).unwrap();
        fs::write(from.join(vault_json::FILE), "{}").unwrap();
        fs::write(d.path().join("their file"), "the person's own").unwrap();
        std::os::unix::fs::symlink(d.path().join("their file"), from.join(BLOB_DIR).join("planted")).unwrap();
        copy_tree(&from, &to).unwrap();
        assert!(to.join(vault_json::FILE).exists());
        assert!(fs::symlink_metadata(to.join(BLOB_DIR).join("planted")).is_err());
    }

    /// Two computers and a vault in a folder both of them sync.
    fn two_computers(d: &Path) -> (Library, Library, PathBuf) {
        let computer = |who: &str| Library {
            home: d.join(who).join("WNotes"),
            config: d.join(who).join("config"),
            kdf: TEST_KDF,
        };
        let synced = d.join("Synced");
        fs::create_dir_all(&synced).unwrap();
        (computer("a"), computer("b"), synced)
    }

    #[test]
    fn a_computer_with_the_vault_open_stops_writing_once_another_sets_a_password() {
        let d = tempfile::tempdir().unwrap();
        let (a, b, synced) = two_computers(d.path());
        let (mut sa, mut sb) = (Session::default(), Session::default());
        let shared = NewVault {
            dir: Some(&synced),
            ..new("Shared", None)
        };
        let id = a.create(&mut sa, shared).unwrap().entry.id;
        put(&mut sa, &[note("n1", "written on A")]);
        let dir = synced.join("Shared");
        // B opens the vault, to which it has written nothing yet, and leaves it open.
        b.add(&dir).unwrap();
        b.open(&mut sb, &id, None).unwrap();

        a.set_password(&mut sa, None, Some("long password")).unwrap();
        a.close(&mut sa);

        // B's next save would be clear text in a vault that now has a password.
        let refused = sb.store().unwrap().put_notes(now_ms(), &[note("n2", "written on B")]).unwrap_err();
        assert_eq!(refused.code, Code::Io);
        assert!(refused.message.contains("open it again"));
        assert!(!contains(&logs(&dir), b"written on B"));
        b.close(&mut sb);
        // Opened again with the password, B writes as the vault now asks.
        b.open(&mut sb, &id, Some("long password")).unwrap();
        put(&mut sb, &[note("n2", "written on B")]);
        assert!(!contains(&logs(&dir), b"written on B"));
        b.close(&mut sb);
        assert_eq!(titles(&a.open(&mut sa, &id, Some("long password")).unwrap()), vec!["written on A", "written on B"]);
    }

    #[test]
    fn a_log_cut_back_or_gone_is_told_once_and_the_vault_still_opens() {
        let d = tempfile::tempdir().unwrap();
        let (a, b, synced) = two_computers(d.path());
        let (mut sa, mut sb) = (Session::default(), Session::default());
        let shared = NewVault {
            dir: Some(&synced),
            ..new("Shared", Some("long password"))
        };
        let id = a.create(&mut sa, shared).unwrap().entry.id;
        a.close(&mut sa);
        let dir = synced.join("Shared");
        b.add(&dir).unwrap();
        b.open(&mut sb, &id, Some("long password")).unwrap();
        put(&mut sb, &[note("n1", "one")]);
        let early = logs(&dir);
        put(&mut sb, &[note("n2", "the correction that matters")]);
        b.close(&mut sb);
        let log = fs::read_dir(dir.join(LOG_DIR)).unwrap().next().unwrap().unwrap().path();

        // A reads it all, and remembers how far B's log went.
        let whole = a.open(&mut sa, &id, Some("long password")).unwrap();
        assert_eq!((titles(&whole).len(), whole.warnings.len()), (2, 0));
        a.close(&mut sa);

        // Whoever syncs the folder puts B's log back as it was earlier.
        fs::write(&log, early).unwrap();
        let cut = a.open(&mut sa, &id, Some("long password")).unwrap();
        assert_eq!(titles(&cut), vec!["one"]);
        assert_eq!(cut.warnings.len(), 1);
        assert!(cut.warnings[0].contains("ends earlier"), "{}", cut.warnings[0]);
        a.close(&mut sa);
        // Told once: what is there is what this computer now knows.
        assert!(a.open(&mut sa, &id, Some("long password")).unwrap().warnings.is_empty());
        a.close(&mut sa);

        // And then removes it.
        fs::remove_file(&log).unwrap();
        let gone = a.open(&mut sa, &id, Some("long password")).unwrap();
        assert!(gone.state.notes.is_empty());
        assert!(gone.warnings[0].contains("no longer in its folder"), "{}", gone.warnings[0]);
    }

    #[test]
    fn adding_a_password_leaves_no_copy_of_the_vault_in_clear_text() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Journal", None)).unwrap().entry.id;
        put(&mut s, &[note("n", "written before the password")]);
        lib.close(&mut s); // the day's backup
        let made = lib.list_backups();
        assert_eq!(made.len(), 1);
        // A restore sets what it replaced aside, beside the vault.
        lib.restore_backup(&s, &made[0].id).unwrap();
        let beside = |root: &Path| -> usize {
            fs::read_dir(root).unwrap().filter(|e| backup::is_set_aside(&e.as_ref().unwrap().file_name().to_string_lossy())).count()
        };
        assert_eq!(beside(&lib.root()), 1);

        lib.open(&mut s, &id, None).unwrap();
        lib.set_password(&mut s, None, Some("long password")).unwrap();
        lib.close(&mut s);

        fn bytes_under(dir: &Path) -> Vec<u8> {
            let mut bytes = Vec::new();
            for item in fs::read_dir(dir).into_iter().flatten().flatten() {
                let path = item.path();
                bytes.extend(if path.is_dir() { bytes_under(&path) } else { fs::read(&path).unwrap_or_default() });
            }
            bytes
        }
        assert!(!contains(&bytes_under(&lib.backups_root()), b"written before the password"));
        assert!(!contains(&bytes_under(&lib.root()), b"written before the password"));
        assert_eq!(beside(&lib.root()), 0);
        // A backup of the vault as it now is took their place.
        let backups = lib.list_backups();
        assert_eq!(backups.len(), 1);
        assert_ne!(backups[0].id, made[0].id);
    }

    #[test]
    fn a_second_folder_that_claims_a_listed_id_is_damaged_and_acted_on_alone() {
        let (d, lib) = library();
        let synced = d.path().join("Synced");
        fs::create_dir_all(&synced).unwrap();
        let mut s = Session::default();
        let diary = lib.create(&mut s, new("Diary", Some("long password"))).unwrap().entry.id;
        let outside = NewVault {
            dir: Some(&synced),
            ..new("Shared with me", None)
        };
        lib.create(&mut s, outside).unwrap();
        lib.close(&mut s);
        let hostile = synced.join("Shared with me");
        // Whoever writes to the synced folder gives their vault the diary's id.
        let mut description = vault_json::read(&hostile).unwrap();
        description.id = diary.clone();
        vault_json::write(&hostile, &description).unwrap();

        let listed = lib.list().unwrap();
        assert_eq!(listed.len(), 2);
        let second = listed.iter().find(|v| v.external).unwrap();
        assert_eq!(second.status, VaultStatus::Damaged);
        assert_ne!(second.id, diary);
        // Deleting it takes it off the list and leaves the diary alone.
        lib.delete(&mut s, &second.id).unwrap();
        assert!(lib.root().join(&diary).join(vault_json::FILE).exists());
        assert_eq!(lib.list().unwrap().len(), 1);
        lib.open(&mut s, &diary, Some("long password")).unwrap();
    }

    #[test]
    fn wrong_passwords_are_counted_per_vault_and_outlive_a_restart() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let target = lib.create(&mut s, new("Target", Some("long password"))).unwrap().entry.id;
        let mine = lib.create(&mut s, new("Mine", Some("the guesser's own"))).unwrap().entry.id;
        lib.close(&mut s);

        assert_eq!(code(lib.open(&mut s, &target, Some("first guess"))), Code::WrongPassword);
        // A vault whose password the guesser knows opens, and resets nothing of the other's.
        lib.open(&mut s, &mine, Some("the guesser's own")).unwrap();
        assert_eq!(code(lib.open(&mut s, &target, Some("second guess"))), Code::TooManyAttempts);
        s.locked_until = None;
        assert_eq!(code(lib.open(&mut s, &target, Some("second guess"))), Code::WrongPassword);
        assert_eq!(s.failed_attempts, 2);

        // The app is started again: the count and the wait are still there.
        let mut restarted = Session::default();
        let refused = lib.open(&mut restarted, &target, Some("third guess")).unwrap_err();
        assert_eq!(refused.code, Code::TooManyAttempts);
        assert_eq!(restarted.failed_attempts, 2);
        // The other vault is not held back by it, and the right password clears the count.
        lib.open(&mut restarted, &mine, Some("the guesser's own")).unwrap();
        restarted.locked_until = None;
        lib.open(&mut restarted, &target, Some("third guess")).unwrap_err();
        restarted.locked_until = None;
        lib.open(&mut restarted, &target, Some("long password")).unwrap();
        let mut again = Session::default();
        assert_eq!(code(lib.open(&mut again, &target, Some("a guess"))), Code::WrongPassword);
        assert_eq!(again.failed_attempts, 1);
    }

    #[test]
    fn a_vault_whose_protection_cannot_be_noted_does_not_open_as_if_it_had_been() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, new("Work", Some("long password"))).unwrap().entry.id;
        lib.close(&mut s);
        // The note of it is lost, and cannot be written again.
        fs::remove_file(lib.config.join(PROTECTED_FILE)).unwrap();
        fs::create_dir(lib.config.join(PROTECTED_FILE)).unwrap();
        assert_eq!(code(lib.open(&mut s, &id, Some("long password"))), Code::Io);
        assert!(!s.is_open());
    }
}
