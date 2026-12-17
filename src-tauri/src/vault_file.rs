//! Reading and writing the vault file.
//!
//! Knows only encrypted bytes; it has no idea what a note is.
//!
//! On-disk layout (little-endian):
//!
//! | Offset | Bytes | Field                    |
//! |--------|-------|--------------------------|
//! | 0      | 7     | magic `WNOTES1`          |
//! | 7      | 1     | format version           |
//! | 8      | 4     | Argon2 `m_cost`          |
//! | 12     | 4     | Argon2 `t_cost`          |
//! | 16     | 4     | Argon2 `p_cost`          |
//! | 20     | 16    | salt                     |
//! | 36     | 24    | nonce                    |
//! | 60     | ..    | ciphertext + tag (16 B)  |
//!
//! The salt is stable for the life of the vault; the nonce is regenerated on
//! **every** write.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use zeroize::Zeroizing;

use crate::crypto::{decrypt, encrypt, random_nonce, KdfParams, Key, NONCE_LEN, SALT_LEN};

const MAGIC: &[u8; 7] = b"WNOTES1";
const VERSION: u8 = 1;
pub const HEADER_LEN: usize = 60;

#[derive(Debug, thiserror::Error)]
pub enum VaultFileError {
    #[error("the vault does not exist")]
    NotFound,
    #[error("the file is not a WNotes vault")]
    BadMagic,
    #[error("unsupported format version: {0}")]
    UnsupportedVersion(u8),
    #[error("the file is incomplete")]
    Truncated,
    #[error("could not decrypt")]
    Decrypt,
    #[error("disk error: {0}")]
    Io(String),
}

#[derive(Debug, Clone)]
pub struct Header {
    pub version: u8,
    pub kdf: KdfParams,
    pub salt: [u8; SALT_LEN],
    pub nonce: [u8; NONCE_LEN],
}

/// Appends `.suffix` to the whole file name: `vault.json` -> `vault.json.bak`.
/// Appending (rather than swapping the extension) works for every file in a
/// vault directory and keeps the historical `vault.wnotes.bak` name.
fn with_suffix(p: &Path, suffix: &str) -> PathBuf {
    let mut s = p.as_os_str().to_owned();
    s.push(".");
    s.push(suffix);
    PathBuf::from(s)
}

pub fn tmp_path(p: &Path) -> PathBuf {
    with_suffix(p, "tmp")
}

pub fn bak_path(p: &Path) -> PathBuf {
    with_suffix(p, "bak")
}

pub fn corrupt_path(p: &Path) -> PathBuf {
    with_suffix(p, "corrupt")
}

fn io(e: std::io::Error) -> VaultFileError {
    VaultFileError::Io(e.to_string())
}

/// temp -> sync -> (backup) -> rename. It never truncates `path` in place, so
/// losing power mid-write cannot leave an invalid file.
///
/// If `backup` is true, creates a `.bak` copy before renaming (standard behaviour).
/// If false, does not create a backup (used when the old version is untrustworthy,
/// e.g. a password change must not leave a copy readable with the old password).
fn write_file(path: &Path, bytes: &[u8], backup: bool) -> Result<(), VaultFileError> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(io)?;
    }
    let tmp = tmp_path(path);
    {
        let mut f = fs::File::create(&tmp).map_err(io)?;
        f.write_all(bytes).map_err(io)?;
        f.sync_all().map_err(io)?;
    }
    if backup && path.exists() {
        fs::copy(path, bak_path(path)).map_err(io)?;
    }
    fs::rename(&tmp, path).map_err(io)?;
    Ok(())
}

/// temp -> sync -> backup -> rename. It never truncates `path` in place, so
/// losing power mid-write cannot leave an invalid file.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), VaultFileError> {
    write_file(path, bytes, true)
}

/// temp -> sync -> rename WITHOUT creating a backup. Use when the old file is
/// untrustworthy, e.g. encrypted with a key the writer wants to retire.
pub fn replace_atomic(path: &Path, bytes: &[u8]) -> Result<(), VaultFileError> {
    write_file(path, bytes, false)
}

pub fn remove_if_exists(path: &Path) -> Result<(), VaultFileError> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(io(e)),
    }
}

/// Removes `path` together with its backup and temp file.
pub fn remove_all_versions(path: &Path) -> Result<(), VaultFileError> {
    remove_if_exists(path)?;
    remove_if_exists(&bak_path(path))?;
    remove_if_exists(&tmp_path(path))
}

fn read_all(path: &Path) -> Result<Vec<u8>, VaultFileError> {
    match fs::read(path) {
        Ok(b) => Ok(b),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(VaultFileError::NotFound),
        Err(e) => Err(VaultFileError::Io(e.to_string())),
    }
}

pub fn read_header(path: &Path) -> Result<Header, VaultFileError> {
    let bytes = read_all(path)?;
    if bytes.len() >= MAGIC.len() && &bytes[..MAGIC.len()] != MAGIC {
        return Err(VaultFileError::BadMagic);
    }
    if bytes.len() < HEADER_LEN {
        return Err(VaultFileError::Truncated);
    }
    let version = bytes[7];
    if version != VERSION {
        return Err(VaultFileError::UnsupportedVersion(version));
    }
    let u32_at = |o: usize| u32::from_le_bytes(bytes[o..o + 4].try_into().unwrap());
    let mut salt = [0u8; SALT_LEN];
    salt.copy_from_slice(&bytes[20..36]);
    let mut nonce = [0u8; NONCE_LEN];
    nonce.copy_from_slice(&bytes[36..60]);
    Ok(Header {
        version,
        kdf: KdfParams {
            m_cost: u32_at(8),
            t_cost: u32_at(12),
            p_cost: u32_at(16),
        },
        salt,
        nonce,
    })
}

pub fn read_body(
    path: &Path,
    key: &Key,
    header: &Header,
) -> Result<Zeroizing<Vec<u8>>, VaultFileError> {
    let bytes = read_all(path)?;
    if bytes.len() < HEADER_LEN {
        return Err(VaultFileError::Truncated);
    }
    decrypt(key, &header.nonce, &bytes[HEADER_LEN..]).map_err(|_| VaultFileError::Decrypt)
}

/// Builds the encrypted file buffer (header + ciphertext).
fn encrypted_bytes(
    key: &Key,
    kdf: &KdfParams,
    salt: &[u8; SALT_LEN],
    plaintext: &[u8],
) -> Result<Vec<u8>, VaultFileError> {
    let nonce = random_nonce();
    let ciphertext = encrypt(key, &nonce, plaintext).map_err(|_| VaultFileError::Decrypt)?;

    let mut buf = Vec::with_capacity(HEADER_LEN + ciphertext.len());
    buf.extend_from_slice(MAGIC);
    buf.push(VERSION);
    buf.extend_from_slice(&kdf.m_cost.to_le_bytes());
    buf.extend_from_slice(&kdf.t_cost.to_le_bytes());
    buf.extend_from_slice(&kdf.p_cost.to_le_bytes());
    buf.extend_from_slice(salt);
    buf.extend_from_slice(&nonce);
    debug_assert_eq!(buf.len(), HEADER_LEN);
    buf.extend_from_slice(&ciphertext);

    Ok(buf)
}

/// Encrypts and writes the vault through `write_atomic`.
pub fn write(
    path: &Path,
    key: &Key,
    kdf: &KdfParams,
    salt: &[u8; SALT_LEN],
    plaintext: &[u8],
) -> Result<(), VaultFileError> {
    let buf = encrypted_bytes(key, kdf, salt, plaintext)?;
    write_atomic(path, &buf)
}

/// Encrypts and writes the vault WITHOUT creating a backup. Use when the old
/// file is untrustworthy, e.g. encrypted with a key the writer wants to retire.
pub fn replace(
    path: &Path,
    key: &Key,
    kdf: &KdfParams,
    salt: &[u8; SALT_LEN],
    plaintext: &[u8],
) -> Result<(), VaultFileError> {
    let buf = encrypted_bytes(key, kdf, salt, plaintext)?;
    replace_atomic(path, &buf)
}

/// Promotes the backup over the main file. The damaged file is kept as
/// `.corrupt` rather than deleted.
pub fn promote_backup(path: &Path) -> Result<(), VaultFileError> {
    let bak = bak_path(path);
    if !bak.exists() {
        return Err(VaultFileError::NotFound);
    }
    if path.exists() {
        let damaged = corrupt_path(path);
        fs::rename(path, damaged).map_err(io)?;
    }
    fs::copy(&bak, path).map_err(io)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::{derive_key, random_salt, KdfParams};
    use std::fs;

    const TEST_KDF: KdfParams = KdfParams {
        m_cost: 1024,
        t_cost: 1,
        p_cost: 1,
    };

    fn key() -> (Key, [u8; SALT_LEN]) {
        let salt = random_salt();
        (derive_key("pw", &salt, &TEST_KDF).unwrap(), salt)
    }

    fn tmpdir() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn write_then_read_returns_the_same_bytes() {
        let d = tmpdir();
        let p = d.path().join("v.wnotes");
        let (k, salt) = key();
        write(&p, &k, &TEST_KDF, &salt, b"{\"notes\":[]}").unwrap();

        let h = read_header(&p).unwrap();
        assert_eq!(h.version, 1);
        assert_eq!(h.salt, salt);
        assert_eq!(h.kdf, TEST_KDF);
        assert_eq!(&read_body(&p, &k, &h).unwrap()[..], b"{\"notes\":[]}");
    }

    #[test]
    fn header_is_exactly_sixty_bytes() {
        let d = tmpdir();
        let p = d.path().join("v.wnotes");
        let (k, salt) = key();
        write(&p, &k, &TEST_KDF, &salt, b"x").unwrap();
        // 60 header + 1 plaintext + 16 tag
        assert_eq!(fs::metadata(&p).unwrap().len(), 60 + 1 + 16);
    }

    #[test]
    fn wrong_password_is_rejected_by_the_auth_tag() {
        let d = tmpdir();
        let p = d.path().join("v.wnotes");
        let salt = random_salt();
        let good = derive_key("right", &salt, &TEST_KDF).unwrap();
        write(&p, &good, &TEST_KDF, &salt, b"secret").unwrap();

        let h = read_header(&p).unwrap();
        let bad = derive_key("wrong", &salt, &TEST_KDF).unwrap();
        assert!(matches!(
            read_body(&p, &bad, &h),
            Err(VaultFileError::Decrypt)
        ));
    }

    #[test]
    fn every_write_uses_a_fresh_nonce() {
        let d = tmpdir();
        let p = d.path().join("v.wnotes");
        let (k, salt) = key();
        write(&p, &k, &TEST_KDF, &salt, b"same").unwrap();
        let n1 = read_header(&p).unwrap().nonce;
        write(&p, &k, &TEST_KDF, &salt, b"same").unwrap();
        let n2 = read_header(&p).unwrap().nonce;
        assert_ne!(n1, n2);
    }

    #[test]
    fn second_write_leaves_the_previous_version_as_backup() {
        let d = tmpdir();
        let p = d.path().join("v.wnotes");
        let (k, salt) = key();
        write(&p, &k, &TEST_KDF, &salt, b"first").unwrap();
        write(&p, &k, &TEST_KDF, &salt, b"second").unwrap();

        let bak = bak_path(&p);
        assert!(bak.exists());
        let hb = read_header(&bak).unwrap();
        assert_eq!(&read_body(&bak, &k, &hb).unwrap()[..], b"first");
    }

    #[test]
    fn an_abandoned_tmp_file_does_not_corrupt_the_vault() {
        // Simulates a crash mid-write: a .tmp full of garbage is left behind
        // and the real file is untouched.
        let d = tmpdir();
        let p = d.path().join("v.wnotes");
        let (k, salt) = key();
        write(&p, &k, &TEST_KDF, &salt, b"good").unwrap();
        fs::write(tmp_path(&p), b"half-written garbage").unwrap();

        let h = read_header(&p).unwrap();
        assert_eq!(&read_body(&p, &k, &h).unwrap()[..], b"good");
    }

    #[test]
    fn promote_backup_restores_the_previous_version() {
        let d = tmpdir();
        let p = d.path().join("v.wnotes");
        let (k, salt) = key();
        write(&p, &k, &TEST_KDF, &salt, b"first").unwrap();
        write(&p, &k, &TEST_KDF, &salt, b"second").unwrap();

        // Break the main file.
        fs::write(&p, b"destroyed").unwrap();
        promote_backup(&p).unwrap();

        let h = read_header(&p).unwrap();
        assert_eq!(&read_body(&p, &k, &h).unwrap()[..], b"first");
        // The damaged file is kept, not deleted.
        assert!(p.with_extension("wnotes.corrupt").exists());
    }

    #[test]
    fn promote_backup_without_a_backup_reports_not_found() {
        let d = tmpdir();
        let p = d.path().join("v.wnotes");
        let (k, salt) = key();
        write(&p, &k, &TEST_KDF, &salt, b"only").unwrap();
        assert!(matches!(promote_backup(&p), Err(VaultFileError::NotFound)));
    }

    #[test]
    fn bad_magic_is_reported_clearly() {
        let d = tmpdir();
        let p = d.path().join("v.wnotes");
        fs::write(&p, vec![0u8; 200]).unwrap();
        assert!(matches!(read_header(&p), Err(VaultFileError::BadMagic)));
    }

    #[test]
    fn a_truncated_file_is_reported_as_truncated() {
        let d = tmpdir();
        let p = d.path().join("v.wnotes");
        fs::write(&p, b"WNOTES1").unwrap();
        assert!(matches!(read_header(&p), Err(VaultFileError::Truncated)));
    }

    #[test]
    fn an_unsupported_version_is_reported() {
        let d = tmpdir();
        let p = d.path().join("v.wnotes");
        let (k, salt) = key();
        write(&p, &k, &TEST_KDF, &salt, b"x").unwrap();
        let mut bytes = fs::read(&p).unwrap();
        bytes[7] = 99;
        fs::write(&p, bytes).unwrap();
        assert!(matches!(
            read_header(&p),
            Err(VaultFileError::UnsupportedVersion(99))
        ));
    }

    #[test]
    fn a_missing_file_is_reported_as_not_found() {
        let d = tmpdir();
        assert!(matches!(
            read_header(&d.path().join("nope.wnotes")),
            Err(VaultFileError::NotFound)
        ));
    }

    #[test]
    fn sibling_paths_append_to_the_full_file_name() {
        let p = Path::new("x").join("vault.json");
        assert_eq!(bak_path(&p), Path::new("x").join("vault.json.bak"));
        assert_eq!(tmp_path(&p), Path::new("x").join("vault.json.tmp"));
        assert_eq!(corrupt_path(&p), Path::new("x").join("vault.json.corrupt"));
        // Unchanged for the encrypted file, so existing backups keep their names.
        assert_eq!(bak_path(Path::new("vault.wnotes")), PathBuf::from("vault.wnotes.bak"));
    }

    #[test]
    fn write_atomic_writes_plain_bytes_and_keeps_a_backup() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("sub").join("vault.json");
        write_atomic(&p, b"one").unwrap();
        write_atomic(&p, b"two").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"two");
        assert_eq!(fs::read(bak_path(&p)).unwrap(), b"one");
        assert!(!tmp_path(&p).exists());
    }

    #[test]
    fn remove_all_versions_deletes_the_file_its_backup_and_temp() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("vault.json");
        fs::write(&p, b"a").unwrap();
        fs::write(bak_path(&p), b"b").unwrap();
        fs::write(tmp_path(&p), b"c").unwrap();
        remove_all_versions(&p).unwrap();
        assert!(!p.exists() && !bak_path(&p).exists() && !tmp_path(&p).exists());
        // Nothing left to remove is not an error.
        remove_all_versions(&p).unwrap();
    }

    #[test]
    fn replace_atomic_writes_without_a_backup() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("vault.json");
        // Fresh path: replace_atomic does not create a backup.
        replace_atomic(&p, b"one").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"one");
        assert!(!bak_path(&p).exists());
        // Replace again: still no backup created.
        replace_atomic(&p, b"two").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"two");
        assert!(!bak_path(&p).exists());
        assert!(!tmp_path(&p).exists());
    }
}
