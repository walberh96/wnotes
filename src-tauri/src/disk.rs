//! Writing a whole file so that a crash leaves the old one or the new one,
//! never half of either.

use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

/// The most a vault's description and one of its logs can be: past these a
/// file in a vault's folder is not one the app wrote, and is not read.
pub const MAX_DESCRIPTION: u64 = 1 << 20;
pub const MAX_LOG: u64 = 1 << 30;

/// `vault.json` -> `vault.json.tmp`: appended, so it works for any file name.
pub fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(".");
    s.push(suffix);
    PathBuf::from(s)
}

/// temp -> sync -> rename. Never truncates `path` in place. The temp file is
/// made new under a random name, so a link planted where one would go (in a
/// folder someone else can write to) is never written through.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let dir = path.parent().filter(|d| !d.as_os_str().is_empty()).unwrap_or(Path::new("."));
    fs::create_dir_all(dir)?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let mut tmp = tempfile::Builder::new().prefix(&format!("{name}.")).suffix(".tmp").tempfile_in(dir)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path).map(|_| ()).map_err(|e| e.error)
}

fn not_ours(why: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, why)
}

/// Reads a file of a vault's folder, which someone else may write to: only
/// a regular file (a link would be read through to whatever it points at),
/// and of at most `max` bytes.
pub fn read_file(path: &Path, max: u64) -> io::Result<Vec<u8>> {
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_file() {
        return Err(not_ours("it is not a regular file"));
    }
    let mut bytes = Vec::new();
    // `take`: the file may have grown since its length was read.
    if meta.len() > max || fs::File::open(path)?.take(max + 1).read_to_end(&mut bytes)? as u64 > max {
        return Err(not_ours("it is larger than anything the app writes there"));
    }
    Ok(bytes)
}

pub fn remove_if_exists(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_replaces_the_file_and_leaves_no_temp() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("sub").join("vault.json");
        write_atomic(&p, b"one").unwrap();
        write_atomic(&p, b"two").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"two");
        assert!(!with_suffix(&p, "tmp").exists());
    }

    #[test]
    fn an_abandoned_temp_file_does_not_touch_the_real_one() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("vault.json");
        write_atomic(&p, b"good").unwrap();
        fs::write(with_suffix(&p, "tmp"), b"half-written").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"good");
    }

    #[test]
    fn removing_what_is_not_there_is_not_an_error() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("x");
        remove_if_exists(&p).unwrap();
        fs::write(&p, b"a").unwrap();
        remove_if_exists(&p).unwrap();
        assert!(!p.exists());
    }
}
