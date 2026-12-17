//! Writing a whole file so that a crash leaves the old one or the new one,
//! never half of either.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

/// `vault.json` -> `vault.json.tmp`: appended, so it works for any file name.
pub fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(".");
    s.push(suffix);
    PathBuf::from(s)
}

/// temp -> sync -> rename. Never truncates `path` in place.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = with_suffix(path, "tmp");
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path)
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
