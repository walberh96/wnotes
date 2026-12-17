//! `writeExport`: files written under a folder the person chose. Nothing
//! is written outside it, and nothing already there is overwritten.

use std::fs;
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};

use serde::Deserialize;

use crate::error::{CoreError, Result};
use crate::store::Store;

/// One file of an export: text, or a copy of an attachment of the open vault.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum ExportFile {
    Text { path: String, text: String },
    Attachment { path: String, attachment: String },
}

/// Where `path` lands under `dir`. The path comes from the WebView: one
/// that is absolute, or climbs with `..`, is refused.
fn target(dir: &Path, path: &str) -> Result<PathBuf> {
    let inside = Path::new(path);
    let plain = inside.components().all(|part| matches!(part, Component::Normal(_)));
    if path.is_empty() || !plain {
        return Err(CoreError::invalid(format!(
            "\"{path}\" is not a path inside the export's folder."
        )));
    }
    Ok(dir.join(inside))
}

/// Writes to `path`, or to `name (2).ext`, `name (3).ext`… when it is taken.
fn write_new(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let stem = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let extension = path.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    for n in 1.. {
        let candidate = match n {
            1 => path.to_path_buf(),
            n => path.with_file_name(format!("{stem} ({n}){extension}")),
        };
        // `create_new` fails when the file exists: no window between looking and writing.
        match fs::OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(mut file) => return file.write_all(bytes),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    unreachable!("some number is free")
}

/// `store` is needed only for attachments: `None` when no vault is open.
pub fn write(store: Option<&Store>, dir: &Path, files: &[ExportFile]) -> Result<()> {
    if !dir.is_absolute() {
        return Err(CoreError::invalid("Choose a folder to export into."));
    }
    // Every path is checked before anything is written.
    let mut targets = Vec::new();
    for file in files {
        let (ExportFile::Text { path, .. } | ExportFile::Attachment { path, .. }) = file;
        targets.push(target(dir, path)?);
    }
    let io = CoreError::io("write the export");
    for (file, target) in files.iter().zip(targets) {
        match file {
            ExportFile::Text { text, .. } => write_new(&target, text.as_bytes()).map_err(&io)?,
            ExportFile::Attachment { attachment, .. } => {
                let store = store.ok_or_else(CoreError::not_open)?;
                write_new(&target, &store.attachment(attachment)?.1).map_err(&io)?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::random_key;
    use crate::error::Code;
    use crate::store::tests::device;

    fn text(path: &str, text: &str) -> ExportFile {
        ExportFile::Text {
            path: path.into(),
            text: text.into(),
        }
    }

    #[test]
    fn files_are_written_with_their_folders_and_attachments_decrypted() {
        let d = tempfile::tempdir().unwrap();
        let mut store = Store::open(&d.path().join("vault"), "v", Some(random_key()), device("d"), 0).unwrap();
        let blob = store.add_attachment(1, "p.png", "image/png", b"picture bytes").unwrap();
        let out = d.path().join("export");
        let files: Vec<ExportFile> = serde_json::from_value(serde_json::json!([
            { "path": "Work/Meeting.md", "text": "# Meeting" },
            { "path": "Work/assets/p.png", "attachment": blob.id },
        ]))
        .unwrap();
        write(Some(&store), &out, &files).unwrap();
        assert_eq!(fs::read_to_string(out.join("Work/Meeting.md")).unwrap(), "# Meeting");
        assert_eq!(fs::read(out.join("Work/assets/p.png")).unwrap(), b"picture bytes");

        // Text alone needs no vault; an attachment does.
        write(None, &out, &[text("alone.md", "x")]).unwrap();
        let err = write(None, &out, &files[1..]).unwrap_err();
        assert_eq!(err.code, Code::NotOpen);
    }

    #[test]
    fn nothing_existing_is_overwritten() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("Note.md"), "mine").unwrap();
        fs::write(d.path().join("README"), "mine").unwrap();
        let files = [text("Note.md", "first"), text("Note.md", "second"), text("README", "new")];
        write(None, d.path(), &files).unwrap();
        assert_eq!(fs::read_to_string(d.path().join("Note.md")).unwrap(), "mine");
        assert_eq!(fs::read_to_string(d.path().join("Note (2).md")).unwrap(), "first");
        assert_eq!(fs::read_to_string(d.path().join("Note (3).md")).unwrap(), "second");
        assert_eq!(fs::read_to_string(d.path().join("README")).unwrap(), "mine");
        assert_eq!(fs::read_to_string(d.path().join("README (2)")).unwrap(), "new");
    }

    #[test]
    fn a_path_that_leaves_the_folder_is_refused_before_anything_is_written() {
        let d = tempfile::tempdir().unwrap();
        let out = d.path().join("export");
        let outside = d.path().join("outside.md").to_string_lossy().into_owned();
        for bad in ["../outside.md", "a/../../outside.md", outside.as_str(), "", "./a.md"] {
            let err = write(None, &out, &[text("fine.md", "x"), text(bad, "x")]).unwrap_err();
            assert_eq!(err.code, Code::Invalid, "{bad:?}");
        }
        assert!(!out.exists());
        assert!(!d.path().join("outside.md").exists());
        assert_eq!(write(None, Path::new("relative"), &[]).unwrap_err().code, Code::Invalid);
    }
}
