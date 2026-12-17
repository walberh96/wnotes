//! Vault-level operations over the `vaults\` directory: create, open, save,
//! change protection, rename, delete, recover.
//!
//! Plain functions over a root path and a `Session`, so the whole behaviour
//! is testable without Tauri. `commands.rs` only wraps them.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::crypto::{derive_key, random_salt, KdfParams};
use crate::model::{new_id, Vault};
use crate::session::{OpenVault, Protection, Session};
use crate::vault_file::{self, VaultFileError};
use crate::vaults::{self, VaultEntry, VaultMeta, ENCRYPTED_FILE, PLAIN_FILE};

/// The frontend matches on this exact text.
pub const WRONG_PASSWORD: &str = "Incorrect password";
pub const MIN_PASSWORD: usize = 8;
const NOT_OPEN: &str = "No vault is open.";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    pub entry: VaultEntry,
    pub vault: Vault,
}

pub struct Library {
    pub root: PathBuf,
    pub kdf: KdfParams,
}

fn human(e: VaultFileError) -> String {
    match e {
        VaultFileError::Decrypt => WRONG_PASSWORD.into(),
        other => other.to_string(),
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn check_new_password(pw: &str) -> Result<(), String> {
    if pw.chars().count() < MIN_PASSWORD {
        return Err(format!("The password must be at least {MIN_PASSWORD} characters."));
    }
    Ok(())
}

fn data_file(dir: &Path, protected: bool) -> PathBuf {
    dir.join(if protected { ENCRYPTED_FILE } else { PLAIN_FILE })
}

fn read_encrypted(file: &Path, password: &str) -> Result<(Vault, Protection), String> {
    let header = vault_file::read_header(file).map_err(human)?;
    let key = derive_key(password, &header.salt, &header.kdf).map_err(|e| e.to_string())?;
    let body = vault_file::read_body(file, &key, &header).map_err(human)?;
    let vault = serde_json::from_slice(&body)
        .map_err(|_| "The vault decrypted but its contents are unreadable.".to_string())?;
    Ok((
        vault,
        Protection {
            key,
            salt: header.salt,
            kdf: header.kdf,
        },
    ))
}

fn read_plain(file: &Path) -> Result<Vault, String> {
    let bytes = fs::read(file).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => "The vault's data file is missing.".to_string(),
        _ => format!("disk error: {e}"),
    })?;
    serde_json::from_slice(&bytes).map_err(|_| "The vault's contents are unreadable.".to_string())
}

/// Writes `vault` in the format `protection` implies.
/// When `backup` is false (used during password changes), does not create a `.bak`
/// of the old file, preventing the old password from being recoverable.
fn write_contents(
    dir: &Path,
    vault: &Vault,
    protection: Option<&Protection>,
    backup: bool,
) -> Result<(), String> {
    let json = serde_json::to_vec(vault).map_err(|e| e.to_string())?;
    match protection {
        Some(p) => {
            let path = &dir.join(ENCRYPTED_FILE);
            if backup {
                vault_file::write(path, &p.key, &p.kdf, &p.salt, &json).map_err(human)
            } else {
                vault_file::replace(path, &p.key, &p.kdf, &p.salt, &json).map_err(human)
            }
        }
        None => {
            let path = &dir.join(PLAIN_FILE);
            if backup {
                vault_file::write_atomic(path, &json).map_err(human)
            } else {
                vault_file::replace_atomic(path, &json).map_err(human)
            }
        }
    }
}

/// Removes the data file of the format the vault is NOT in, with its backup,
/// temp and `.corrupt`. Leaving a plain `vault.json.bak` (or a `.corrupt`
/// left by `restore_backup`) next to an encrypted vault would defeat the
/// password.
fn remove_other_format(dir: &Path, protected: bool) -> Result<(), String> {
    let other = data_file(dir, !protected);
    vault_file::remove_all_versions(&other).map_err(human)?;
    vault_file::remove_if_exists(&vault_file::corrupt_path(&other)).map_err(human)
}

/// Runs `f` behind the backoff: refused during a lockout, a wrong password
/// counts as a failure, and a verified password resets the backoff (only a
/// verified password does — see `Session::open`).
fn guarded<T>(s: &mut Session, f: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    s.check_lockout()?;
    let r = f();
    match &r {
        Ok(_) => s.record_success(),
        Err(e) if e == WRONG_PASSWORD => s.record_failure(),
        Err(_) => {}
    }
    r
}

/// Reads a vault's contents from `file` in the format `protected` implies.
fn read_contents(
    s: &mut Session,
    file: &Path,
    protected: bool,
    password: Option<&str>,
) -> Result<(Vault, Option<Protection>), String> {
    if !protected {
        return Ok((read_plain(file)?, None));
    }
    let pw = password.ok_or_else(|| "This vault needs its password.".to_string())?;
    let (vault, p) = guarded(s, || read_encrypted(file, pw))?;
    Ok((vault, Some(p)))
}

impl Library {
    fn dir(&self, id: &str) -> Result<PathBuf, String> {
        vaults::vault_dir(&self.root, id)
    }

    fn protect(&self, password: &str) -> Result<Protection, String> {
        let salt = random_salt();
        let key = derive_key(password, &salt, &self.kdf).map_err(|e| e.to_string())?;
        Ok(Protection {
            key,
            salt,
            kdf: self.kdf,
        })
    }

    pub fn list(&self) -> Result<Vec<VaultEntry>, String> {
        vaults::list(&self.root)
    }

    /// Creates the vault and leaves it open. `meta.json` is written last, so a
    /// crash midway leaves a directory the list shows as damaged, never a
    /// vault that claims contents it does not have.
    pub fn create(
        &self,
        s: &mut Session,
        name: &str,
        password: Option<&str>,
    ) -> Result<Opened, String> {
        let name = vaults::validate_name(name, &self.list()?, None)?;
        let protection = match password {
            Some(pw) => {
                check_new_password(pw)?;
                Some(self.protect(pw)?)
            }
            None => None,
        };
        let id = new_id();
        let dir = self.dir(&id)?;
        let vault = Vault::new_empty();
        write_contents(&dir, &vault, protection.as_ref(), true)?;
        let meta = VaultMeta {
            id: id.clone(),
            name,
            protected: protection.is_some(),
            created: now_ms(),
        };
        vaults::write_meta(&dir, &meta)?;
        s.open(OpenVault { id, protection });
        Ok(Opened {
            entry: meta.into(),
            vault,
        })
    }

    pub fn open(&self, s: &mut Session, id: &str, password: Option<&str>) -> Result<Vault, String> {
        // A failed open must never leave the previous vault open in the
        // backend (spec: open_vault "closes any open vault").
        s.close();
        let dir = self.dir(id)?;
        let meta = vaults::read_meta(&dir)?;
        let (vault, protection) =
            read_contents(s, &data_file(&dir, meta.protected), meta.protected, password)?;
        s.open(OpenVault {
            id: id.to_string(),
            protection,
        });
        // An interrupted protection change can leave both formats on disk;
        // meta.json decides which one is real. Best-effort: a cleanup
        // failure (e.g. the stray file is locked by antivirus) must not turn
        // a successful open into an error that routes to the recovery
        // screen. The next open retries the cleanup.
        let _ = remove_other_format(&dir, meta.protected);
        Ok(vault)
    }

    pub fn save(&self, s: &Session, vault: &Vault) -> Result<(), String> {
        let open = s.current().ok_or_else(|| NOT_OPEN.to_string())?;
        write_contents(&self.dir(&open.id)?, vault, open.protection.as_ref(), true)
    }

    /// Adds (`current` none), changes, or removes (`next` none) the open
    /// vault's password. Changing or removing requires the current one.
    ///
    /// Order: remove old backup -> new format (without backup) -> meta.json ->
    /// delete the old format. `open` finishes the job if a crash interrupts it.
    pub fn set_password(
        &self,
        s: &mut Session,
        current: Option<&str>,
        next: Option<&str>,
    ) -> Result<VaultEntry, String> {
        let id = s.current().ok_or_else(|| NOT_OPEN.to_string())?.id.clone();
        let dir = self.dir(&id)?;
        let mut meta = vaults::read_meta(&dir)?;
        if let Some(pw) = next {
            check_new_password(pw)?;
        }
        if !meta.protected && next.is_none() {
            return Ok(meta.into());
        }
        if meta.protected && current.is_none() {
            return Err("Enter the current password.".into());
        }

        let (vault, _) =
            read_contents(s, &data_file(&dir, meta.protected), meta.protected, current)?;
        let protection = match next {
            Some(pw) => Some(self.protect(pw)?),
            None => None,
        };
        // Remove any old backup before writing the new format, so a crash
        // cannot leave a backup readable with the old password.
        vault_file::remove_if_exists(&vault_file::bak_path(&data_file(&dir, meta.protected)))
            .map_err(human)?;
        write_contents(&dir, &vault, protection.as_ref(), false)?;
        meta.protected = protection.is_some();
        vaults::write_meta(&dir, &meta)?;
        remove_other_format(&dir, meta.protected)?;

        s.open(OpenVault { id, protection });
        Ok(meta.into())
    }

    /// Only `meta.json` changes, so it works on a closed vault.
    pub fn rename(&self, id: &str, name: &str) -> Result<VaultEntry, String> {
        let dir = self.dir(id)?;
        let name = vaults::validate_name(name, &self.list()?, Some(id))?;
        let mut meta = vaults::read_meta(&dir)?;
        meta.name = name;
        vaults::write_meta(&dir, &meta)?;
        Ok(meta.into())
    }

    /// Removes the whole directory. Needs no password: it is how a vault
    /// whose password was forgotten gets cleared away.
    pub fn delete(&self, s: &mut Session, id: &str) -> Result<(), String> {
        let dir = self.dir(id)?;
        if s.current().is_some_and(|v| v.id == id) {
            s.close();
        }
        // Defence in depth: even if `id` somehow passed `vault_dir`'s
        // validation, never remove anything that does not resolve to a
        // direct child of the vaults root.
        if dir.exists() {
            let canon_dir = fs::canonicalize(&dir).map_err(|e| format!("Could not delete the vault: {e}"))?;
            let canon_root = fs::canonicalize(&self.root).map_err(|e| format!("Could not delete the vault: {e}"))?;
            if canon_dir.parent() != Some(canon_root.as_path()) {
                return Err("Invalid vault id.".into());
            }
        }
        match fs::remove_dir_all(&dir) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("Could not delete the vault: {e}")),
        }
    }

    /// Promotes the data file's `.bak` and opens it. The backup is verified
    /// BEFORE promotion, so the main file is never replaced with something
    /// that does not open either. The damaged file is kept as `.corrupt`.
    pub fn restore_backup(
        &self,
        s: &mut Session,
        id: &str,
        password: Option<&str>,
    ) -> Result<Vault, String> {
        // Same reasoning as `open`: a failed restore must not leave the
        // previous vault open.
        s.close();
        let dir = self.dir(id)?;
        let meta = vaults::read_meta(&dir)?;
        let file = data_file(&dir, meta.protected);
        let bak = vault_file::bak_path(&file);
        if !bak.exists() {
            return Err("There is no backup available.".into());
        }
        let (vault, protection) = read_contents(s, &bak, meta.protected, password)?;
        vault_file::promote_backup(&file).map_err(human)?;
        s.open(OpenVault {
            id: id.to_string(),
            protection,
        });
        Ok(vault)
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::model::{Note, NoteKind};

    pub const TEST_KDF: KdfParams = KdfParams {
        m_cost: 1024,
        t_cost: 1,
        p_cost: 1,
    };

    pub fn library() -> (tempfile::TempDir, Library) {
        let d = tempfile::tempdir().unwrap();
        let lib = Library {
            root: d.path().join("vaults"),
            kdf: TEST_KDF,
        };
        (d, lib)
    }

    pub fn with_note(title: &str) -> Vault {
        let mut v = Vault::new_empty();
        v.notes.push(Note {
            id: new_id(),
            folder: None,
            kind: NoteKind::Note,
            title: title.into(),
            body: "body text".into(),
            items: vec![],
            created: 1,
            updated: 1,
        });
        v
    }

    pub fn contains(haystack: &[u8], needle: &[u8]) -> bool {
        haystack.windows(needle.len()).any(|w| w == needle)
    }

    #[test]
    fn an_unprotected_vault_is_plain_json_and_opens_without_a_password() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let opened = lib.create(&mut s, "Scratch", None).unwrap();
        assert!(!opened.entry.protected);
        lib.save(&s, &with_note("Groceries")).unwrap();

        let dir = lib.root.join(&opened.entry.id);
        assert!(dir.join(PLAIN_FILE).exists());
        assert!(!dir.join(ENCRYPTED_FILE).exists());

        s.close();
        let v = lib.open(&mut s, &opened.entry.id, None).unwrap();
        assert_eq!(v.notes[0].title, "Groceries");
    }

    #[test]
    fn a_protected_vault_writes_no_plaintext_and_needs_its_password() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Work", Some("long password")).unwrap().entry.id;
        lib.save(&s, &with_note("Mendoza meeting")).unwrap();

        let dir = lib.root.join(&id);
        assert!(!dir.join(PLAIN_FILE).exists());
        let raw = std::fs::read(dir.join(ENCRYPTED_FILE)).unwrap();
        assert!(!contains(&raw, b"Mendoza meeting"));

        s.close();
        assert!(lib.open(&mut s, &id, None).is_err());
        assert_eq!(lib.open(&mut s, &id, Some("wrong one")).unwrap_err(), WRONG_PASSWORD);
        assert_eq!(s.failed_attempts, 1);

        s.locked_until = None; // skip the backoff wait
        let v = lib.open(&mut s, &id, Some("long password")).unwrap();
        assert_eq!(v.notes[0].title, "Mendoza meeting");
        assert!(s.current().unwrap().protection.is_some());
    }

    #[test]
    fn create_validates_name_and_password() {
        let (_d, lib) = library();
        let mut s = Session::default();
        assert!(lib.create(&mut s, "Work", Some("short")).is_err());
        assert!(lib.create(&mut s, "   ", None).is_err());
        lib.create(&mut s, "Work", None).unwrap();
        assert!(lib.create(&mut s, "work", None).is_err());
        assert_eq!(lib.list().unwrap().len(), 1);
    }

    #[test]
    fn saving_with_nothing_open_fails() {
        let (_d, lib) = library();
        assert!(lib.save(&Session::default(), &Vault::new_empty()).is_err());
    }

    #[test]
    fn opening_during_a_lockout_is_refused_without_deriving() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Work", Some("long password")).unwrap().entry.id;
        s.close();
        s.record_failure();
        let err = lib.open(&mut s, &id, Some("long password")).unwrap_err();
        assert!(err.starts_with("Too many attempts"));
    }

    #[test]
    fn an_interrupted_protection_change_is_resolved_on_open() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Work", Some("long password")).unwrap().entry.id;
        let dir = lib.root.join(&id);
        // What a crash between "write new format" and "delete old" leaves behind.
        std::fs::write(dir.join(PLAIN_FILE), b"{\"folders\":[],\"notes\":[]}").unwrap();
        std::fs::write(vault_file::bak_path(&dir.join(PLAIN_FILE)), b"{}").unwrap();

        s.close();
        lib.open(&mut s, &id, Some("long password")).unwrap();
        assert!(!dir.join(PLAIN_FILE).exists());
        assert!(!vault_file::bak_path(&dir.join(PLAIN_FILE)).exists());
    }

    #[test]
    fn an_id_outside_the_root_is_rejected() {
        let (_d, lib) = library();
        assert!(lib.open(&mut Session::default(), "..", None).is_err());
    }

    #[test]
    fn adding_a_password_encrypts_and_leaves_no_plain_file() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Scratch", None).unwrap().entry.id;
        lib.save(&s, &with_note("first draft")).unwrap();
        lib.save(&s, &with_note("second draft")).unwrap(); // creates vault.json.bak

        let entry = lib.set_password(&mut s, None, Some("long password")).unwrap();
        assert!(entry.protected);

        let dir = lib.root.join(&id);
        let plain = dir.join(PLAIN_FILE);
        assert!(!plain.exists());
        assert!(!vault_file::bak_path(&plain).exists());
        let raw = std::fs::read(dir.join(ENCRYPTED_FILE)).unwrap();
        assert!(!contains(&raw, b"second draft"));

        s.close();
        let v = lib.open(&mut s, &id, Some("long password")).unwrap();
        assert_eq!(v.notes[0].title, "second draft");
    }

    #[test]
    fn changing_a_password_requires_the_current_one_and_retires_the_old() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Work", Some("first password")).unwrap().entry.id;
        lib.save(&s, &with_note("kept")).unwrap();

        assert!(lib.set_password(&mut s, None, Some("second password")).is_err());
        assert_eq!(
            lib.set_password(&mut s, Some("not it at all"), Some("second password")).unwrap_err(),
            WRONG_PASSWORD
        );
        s.locked_until = None;
        lib.set_password(&mut s, Some("first password"), Some("second password")).unwrap();

        // No backup encrypted with the old password survives.
        let enc = lib.root.join(&id).join(ENCRYPTED_FILE);
        assert!(!vault_file::bak_path(&enc).exists());

        s.close();
        assert_eq!(lib.open(&mut s, &id, Some("first password")).unwrap_err(), WRONG_PASSWORD);
        s.locked_until = None;
        let v = lib.open(&mut s, &id, Some("second password")).unwrap();
        assert_eq!(v.notes[0].title, "kept");
    }

    #[test]
    fn changing_a_password_never_creates_an_old_password_backup() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Work", Some("first password")).unwrap().entry.id;
        lib.save(&s, &with_note("data")).unwrap();
        lib.save(&s, &with_note("data2")).unwrap(); // create a .bak

        let enc = lib.root.join(&id).join(ENCRYPTED_FILE);
        let enc_bak = vault_file::bak_path(&enc);
        // Verify the backup exists before the password change.
        assert!(enc_bak.exists());

        s.locked_until = None;
        lib.set_password(&mut s, Some("first password"), Some("second password")).unwrap();

        // After changing the password, no old-password backup should exist.
        assert!(!enc_bak.exists());
    }

    #[test]
    fn removing_a_password_writes_plain_json_and_drops_the_encrypted_file() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Work", Some("long password")).unwrap().entry.id;
        lib.save(&s, &with_note("kept")).unwrap();

        let entry = lib.set_password(&mut s, Some("long password"), None).unwrap();
        assert!(!entry.protected);
        assert!(s.current().unwrap().protection.is_none());

        let dir = lib.root.join(&id);
        assert!(!dir.join(ENCRYPTED_FILE).exists());
        assert!(!vault_file::bak_path(&dir.join(ENCRYPTED_FILE)).exists());
        s.close();
        assert_eq!(lib.open(&mut s, &id, None).unwrap().notes[0].title, "kept");
    }

    #[test]
    fn set_password_rejects_a_short_new_password_and_needs_an_open_vault() {
        let (_d, lib) = library();
        let mut s = Session::default();
        assert!(lib.set_password(&mut s, None, Some("long password")).is_err());
        lib.create(&mut s, "Scratch", None).unwrap();
        assert!(lib.set_password(&mut s, None, Some("short")).is_err());
    }

    #[test]
    fn renaming_works_on_a_closed_vault_and_rejects_duplicates() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let a = lib.create(&mut s, "Work", Some("long password")).unwrap().entry.id;
        lib.create(&mut s, "Home", None).unwrap();
        s.close();

        assert!(lib.rename(&a, "home").is_err());
        assert_eq!(lib.rename(&a, " Office ").unwrap().name, "Office");
        assert_eq!(lib.rename(&a, "office").unwrap().name, "office");
        let names: Vec<_> = lib.list().unwrap().into_iter().map(|v| v.name).collect();
        assert_eq!(names, vec!["Home", "office"]);

        // A rename must not leave the previous name recoverable from a backup.
        assert!(!vault_file::bak_path(&lib.root.join(&a).join(vaults::META_FILE)).exists());
    }

    #[test]
    fn deleting_the_open_vault_closes_it_and_removes_its_directory() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Work", Some("long password")).unwrap().entry.id;
        lib.delete(&mut s, &id).unwrap();
        assert!(!s.is_open());
        assert!(!lib.root.join(&id).exists());
        assert!(lib.list().unwrap().is_empty());
        // Deleting what is already gone is not an error.
        lib.delete(&mut s, &id).unwrap();
    }

    #[test]
    fn deleting_a_damaged_vault_works() {
        let (_d, lib) = library();
        let dir = lib.root.join("broken");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(vaults::META_FILE), b"garbage").unwrap();
        lib.delete(&mut Session::default(), "broken").unwrap();
        assert!(!dir.exists());
    }

    /// Defence in depth: even if an id somehow reached `delete` after passing
    /// (a future, looser) `vault_dir` validation, a directory that does not
    /// resolve to a direct child of the vaults root must never be removed.
    #[test]
    fn delete_refuses_ids_that_do_not_resolve_under_the_root() {
        let (_d, lib) = library();
        let a = lib.create(&mut Session::default(), "Work", None).unwrap().entry.id;

        for id in ["...", " "] {
            assert!(lib.delete(&mut Session::default(), id).is_err());
        }

        // Every existing vault is still there.
        let names: Vec<_> = lib.list().unwrap().into_iter().map(|v| v.id).collect();
        assert_eq!(names, vec![a]);
    }

    #[test]
    fn restore_promotes_a_verified_backup_for_both_formats() {
        for password in [None, Some("long password")] {
            let (_d, lib) = library();
            let mut s = Session::default();
            let id = lib.create(&mut s, "Work", password).unwrap().entry.id;
            lib.save(&s, &with_note("good")).unwrap();
            lib.save(&s, &with_note("newer")).unwrap(); // backup now holds "good"
            s.close();

            let file = data_file(&lib.root.join(&id), password.is_some());
            std::fs::write(&file, b"damaged").unwrap();
            assert!(lib.open(&mut s, &id, password).is_err());

            let v = lib.restore_backup(&mut s, &id, password).unwrap();
            assert_eq!(v.notes[0].title, "good");
            assert!(s.is_open());
            assert!(vault_file::corrupt_path(&file).exists());
        }
    }

    #[test]
    fn restore_without_a_backup_says_so() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Work", None).unwrap().entry.id;
        s.close();
        assert_eq!(
            lib.restore_backup(&mut s, &id, None).unwrap_err(),
            "There is no backup available."
        );
    }

    #[test]
    fn opening_an_unprotected_vault_does_not_reset_the_backoff() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let protected_id = lib.create(&mut s, "Work", Some("long password")).unwrap().entry.id;
        s.close();
        assert_eq!(
            lib.open(&mut s, &protected_id, Some("wrong one")).unwrap_err(),
            WRONG_PASSWORD
        );
        assert!(s.failed_attempts >= 1);
        // Extend the lockout well past the test's own running time so the
        // later assertion isn't at the mercy of how long the intervening
        // operations take.
        s.locked_until = Some(std::time::Instant::now() + std::time::Duration::from_secs(30));

        let unprotected_id = lib.create(&mut s, "Scratch", None).unwrap().entry.id;
        s.close();
        lib.open(&mut s, &unprotected_id, None).unwrap();

        // Switching to (or opening) an unprotected vault must not have
        // sidestepped the backoff from the earlier wrong password.
        assert!(s.failed_attempts >= 1);
        assert!(s.check_lockout().is_err());
    }

    #[test]
    fn restore_backup_is_refused_during_an_active_lockout() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Work", Some("long password")).unwrap().entry.id;
        lib.save(&s, &with_note("good")).unwrap();
        lib.save(&s, &with_note("newer")).unwrap();
        s.close();

        let file = data_file(&lib.root.join(&id), true);
        std::fs::write(&file, b"damaged").unwrap();

        s.record_failure();
        let err = lib.restore_backup(&mut s, &id, Some("long password")).unwrap_err();
        assert!(err.starts_with("Too many attempts"));
    }

    #[test]
    fn adding_a_password_removes_a_leftover_corrupt_file_of_the_old_format() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Scratch", None).unwrap().entry.id;

        // What `restore_backup` leaves behind after recovering an
        // unprotected vault: the damaged plain file kept as `.corrupt`.
        let dir = lib.root.join(&id);
        let corrupt = vault_file::corrupt_path(&dir.join(PLAIN_FILE));
        std::fs::write(&corrupt, b"stale").unwrap();

        lib.set_password(&mut s, None, Some("long password")).unwrap();
        assert!(!corrupt.exists());
    }

    #[test]
    fn removing_a_password_removes_a_leftover_corrupt_file_of_the_old_format() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Work", Some("long password")).unwrap().entry.id;

        let dir = lib.root.join(&id);
        let corrupt = vault_file::corrupt_path(&dir.join(ENCRYPTED_FILE));
        std::fs::write(&corrupt, b"stale").unwrap();

        lib.set_password(&mut s, Some("long password"), None).unwrap();
        assert!(!corrupt.exists());
    }

    #[test]
    fn set_password_still_fails_loudly_if_the_stray_format_cannot_be_removed() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Scratch", None).unwrap().entry.id;
        lib.save(&s, &with_note("kept")).unwrap();

        // Block the new `.corrupt` cleanup by putting a directory where a
        // file is expected.
        let dir = lib.root.join(&id);
        std::fs::create_dir_all(vault_file::corrupt_path(&dir.join(PLAIN_FILE))).unwrap();

        assert!(lib.set_password(&mut s, None, Some("long password")).is_err());
    }

    #[test]
    fn a_stray_format_cleanup_failure_does_not_fail_the_open() {
        let (_d, lib) = library();
        let mut s = Session::default();
        let id = lib.create(&mut s, "Scratch", None).unwrap().entry.id;
        lib.save(&s, &with_note("kept")).unwrap();
        s.close();

        // Simulate a stray file that cannot be removed (e.g. locked by
        // antivirus) by putting a directory where the cleanup expects a
        // file.
        let dir = lib.root.join(&id);
        std::fs::create_dir_all(dir.join(ENCRYPTED_FILE)).unwrap();

        let v = lib.open(&mut s, &id, None).unwrap();
        assert_eq!(v.notes[0].title, "kept");
        // The cleanup could not run, so the stray path is left in place for
        // the next open to retry.
        assert!(dir.join(ENCRYPTED_FILE).exists());
    }

    #[test]
    fn a_failed_open_closes_the_previously_open_vault() {
        let (_d, lib) = library();
        let mut s = Session::default();
        lib.create(&mut s, "A", None).unwrap();
        assert!(s.is_open());

        assert!(lib.open(&mut s, "missing-id", None).is_err());
        assert!(!s.is_open());
    }

    #[test]
    fn a_failed_restore_closes_the_previously_open_vault() {
        let (_d, lib) = library();
        let mut s = Session::default();
        lib.create(&mut s, "A", None).unwrap();
        assert!(s.is_open());

        assert!(lib.restore_backup(&mut s, "missing-id", None).is_err());
        assert!(!s.is_open());
    }
}
