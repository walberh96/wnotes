//! What the person picked. The page may name a path only after one of the
//! app's own dialogs gave it out, so a page that runs someone else's script
//! cannot read, write or move anything the person did not choose.

use std::path::{Component, Path, PathBuf};

use crate::error::{CoreError, Result};

/// A debug build reads this once as it starts: a folder the development
/// scripts may use without a dialog. A release build never reads it.
pub const DEV_GRANT: &str = "WNOTES_DEV_GRANT";

#[derive(Debug, Default)]
pub struct Grants {
    folders: Vec<PathBuf>,
    files: Vec<PathBuf>,
}

impl Grants {
    /// What a session starts with: nothing, or in a debug build the folder
    /// the environment names.
    pub fn at_start(debug: bool, named: Option<String>) -> Self {
        let mut grants = Self::default();
        if let Some(dir) = named.filter(|dir| debug && !dir.trim().is_empty()) {
            grants.folder(Path::new(&dir));
        }
        grants
    }

    /// A folder grants itself and what is under it.
    pub fn folder(&mut self, path: &Path) {
        self.folders.push(path.to_path_buf());
    }

    /// A file, or the place to save one, grants itself.
    pub fn file(&mut self, path: &Path) {
        self.files.push(path.to_path_buf());
    }

    pub fn check(&self, path: &Path) -> Result<()> {
        // `..` would climb out of a folder that was picked.
        let plain = path.is_absolute() && path.components().all(|part| part != Component::ParentDir);
        let picked = self.files.iter().any(|file| file == path)
            || self.folders.iter().any(|dir| path.starts_with(dir));
        if plain && picked {
            Ok(())
        } else {
            Err(CoreError::invalid("Choose it with the app's own dialog first."))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::Code;

    #[test]
    fn a_folder_grants_what_is_under_it_and_a_file_only_itself() {
        let mut grants = Grants::default();
        let root = if cfg!(windows) { "C:\\picked" } else { "/picked" };
        let at = |rest: &str| Path::new(root).join(rest);
        assert_eq!(grants.check(&at("Notes")).unwrap_err().code, Code::Invalid);

        grants.folder(&at("Notes"));
        grants.file(&at("shared.wnote"));
        for fine in [at("Notes"), at("Notes/Work/a.md"), at("shared.wnote")] {
            grants.check(&fine).unwrap();
        }
        for refused in [
            at("Notes/../secret"),
            at("Notes/Work/../../secret"),
            at("Notes and more"),
            at("shared.wnote.bak"),
            at("shared.wnote/inside"),
            at(""),
            PathBuf::from("Notes"),
            PathBuf::from(""),
        ] {
            let err = grants.check(&refused).unwrap_err();
            assert_eq!(err.code, Code::Invalid, "{refused:?}");
            assert!(err.message.contains("dialog"));
        }
    }

    #[test]
    fn only_a_debug_build_starts_with_the_folder_the_environment_names() {
        // a path is absolute only with a drive on Windows
        let root = if cfg!(windows) { "C:\\tmp\\selftest" } else { "/tmp/selftest" };
        let named = || Some(root.to_string());
        let inside = Path::new(root).join("out").join("report.json");
        assert!(Grants::at_start(true, named()).check(&inside).is_ok());
        assert!(Grants::at_start(false, named()).check(&inside).is_err());
        assert!(Grants::at_start(true, None).check(&inside).is_err());
        assert!(Grants::at_start(true, Some("  ".into())).check(Path::new(root)).is_err());
    }
}
