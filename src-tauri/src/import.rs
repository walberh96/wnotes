//! `readImport`: reads what another app exported. Text files come back as
//! text, for the UI's converters; every other file becomes an attachment of
//! the open vault. Nothing here understands the formats beyond finding the
//! files in them.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Seek};
use std::path::Path;

use base64::Engine;
use md5::{Digest, Md5};
use serde::{Deserialize, Serialize};

use crate::error::{CoreError, Result};
use crate::model::Attachment;
use crate::store::{Store, MAX_BLOB};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImportKind {
    Markdown,
    Notion,
    Evernote,
    Joplin,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct TextFile {
    /// Relative to what was picked, with `/`.
    pub path: String,
    pub text: String,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Asset {
    pub path: String,
    pub attachment: Attachment,
}

#[derive(Debug, Serialize)]
pub struct ImportSource {
    pub kind: ImportKind,
    pub files: Vec<TextFile>,
    pub assets: Vec<Asset>,
}

/// Called with each file found: its relative path, its size, its content.
type Visit<'a> = &'a mut dyn FnMut(&str, u64, &mut dyn Read) -> Result<()>;

/// A zip in a zip is unpacked, and one in that; no deeper.
const MAX_NESTING: u8 = 3;

/// The most one import takes in: its files once unpacked, and how many. An
/// archive made to unpack into far more than it weighs stops here, not at a
/// full disk: what is not text becomes attachments as it is read.
pub const MAX_IMPORT_BYTES: u64 = 2 << 30;
pub const MAX_IMPORT_FILES: u32 = 50_000;

/// What is left of one import's allowance.
pub struct Budget {
    bytes: u64,
    files: u32,
    /// The bytes it started with: the most a zip inside the zip may unpack to.
    whole: u64,
}

impl Budget {
    pub fn new(bytes: u64, files: u32) -> Self {
        Self {
            bytes,
            files,
            whole: bytes,
        }
    }

    /// One more file, of `bytes` kept.
    fn spend(&mut self, bytes: u64) -> Result<()> {
        if self.files == 0 || bytes > self.bytes {
            return Err(CoreError::invalid(
                "That export holds more than one import takes in (2 GB, 50,000 files). Import it in parts.",
            ));
        }
        self.files -= 1;
        self.bytes -= bytes;
        Ok(())
    }
}

fn unreadable() -> CoreError {
    CoreError::damaged("That export cannot be read: it is damaged or of another kind.")
}

fn extension(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.rsplit_once('.').map(|(_, e)| e.to_lowercase()).unwrap_or_default()
}

/// Dot-files and dot-folders are an app's or a system's own, not the person's notes.
fn hidden(path: &str) -> bool {
    path.split('/').any(|part| part.starts_with('.') || part == "__MACOSX")
}

fn mime_of(path: &str) -> &'static str {
    match extension(path).as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "heic" => "image/heic",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "tif" | "tiff" => "image/tiff",
        "pdf" => "application/pdf",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "flac" => "audio/flac",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "txt" | "md" | "markdown" => "text/plain",
        "csv" => "text/csv",
        "html" | "htm" => "text/html",
        "json" => "application/json",
        "xml" => "application/xml",
        "zip" => "application/zip",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "application/octet-stream",
    }
}

fn each_in_folder(root: &Path, dir: &Path, visit: Visit) -> Result<()> {
    let io = CoreError::io("read the folder to import");
    let mut items: Vec<_> = fs::read_dir(dir).map_err(&io)?.flatten().collect();
    items.sort_by_key(|item| item.file_name());
    for item in items {
        let path = item.path();
        let relative: Vec<String> = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .components()
            .map(|part| part.as_os_str().to_string_lossy().into_owned())
            .collect();
        let relative = relative.join("/");
        if hidden(&relative) {
            continue;
        }
        let kind = item.file_type().map_err(&io)?;
        if kind.is_dir() {
            each_in_folder(root, &path, visit)?;
        } else if kind.is_file() {
            let size = item.metadata().map_err(&io)?.len();
            visit(&relative, size, &mut fs::File::open(&path).map_err(&io)?)?;
        }
    }
    Ok(())
}

fn each_in_zip<R: Read + Seek>(reader: R, depth: u8, budget: &RefCell<Budget>, visit: Visit) -> Result<()> {
    let mut archive = zip::ZipArchive::new(reader).map_err(|_| unreadable())?;
    for index in 0..archive.len() {
        let mut file = archive.by_index(index).map_err(|_| unreadable())?;
        // `enclosed_name` is the entry's name only when it stays inside the archive.
        let Some(name) = file.enclosed_name() else {
            continue;
        };
        let relative: Vec<String> =
            name.components().map(|part| part.as_os_str().to_string_lossy().into_owned()).collect();
        let relative = relative.join("/");
        if file.is_dir() || hidden(&relative) {
            continue;
        }
        if extension(&relative) == "zip" && depth < MAX_NESTING {
            // Notion puts a large export's parts in zips inside the zip.
            let io = CoreError::io("unpack the export");
            let mut inner = tempfile::tempfile().map_err(&io)?;
            // Unpacked to disk before it is read, and only that far: its files
            // are counted as they are read, the zip itself as one more file.
            let whole = budget.borrow().whole;
            let unpacked = std::io::copy(&mut (&mut file).take(whole + 1), &mut inner).map_err(&io)?;
            budget.borrow_mut().spend(if unpacked > whole { u64::MAX } else { 0 })?;
            each_in_zip(inner, depth + 1, budget, visit)?;
        } else {
            let size = file.size();
            visit(&relative, size, &mut file)?;
        }
    }
    Ok(())
}

fn each_in_tar(file: fs::File, visit: Visit) -> Result<()> {
    let mut archive = tar::Archive::new(file);
    for entry in archive.entries().map_err(|_| unreadable())? {
        let mut entry = entry.map_err(|_| unreadable())?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let relative: Vec<String> = entry
            .path()
            .map_err(|_| unreadable())?
            .components()
            .filter(|part| matches!(part, std::path::Component::Normal(_)))
            .map(|part| part.as_os_str().to_string_lossy().into_owned())
            .collect();
        let relative = relative.join("/");
        if !hidden(&relative) {
            let size = entry.size();
            visit(&relative, size, &mut entry)?;
        }
    }
    Ok(())
}

/// Visits every file of what was picked: a folder, or the archive `kind` comes in.
fn each(path: &Path, kind: ImportKind, budget: &RefCell<Budget>, visit: Visit) -> Result<()> {
    let open = || fs::File::open(path).map_err(CoreError::io("open the export"));
    if path.is_dir() {
        each_in_folder(path, path, visit)
    } else if !path.is_file() {
        Err(CoreError::missing("That file or folder is not there any more."))
    } else if kind == ImportKind::Notion {
        each_in_zip(open()?, 1, budget, visit)
    } else if kind == ImportKind::Joplin {
        each_in_tar(open()?, visit)
    } else {
        Err(CoreError::invalid("Choose the folder that holds the notes."))
    }
}

/// At most `MAX_BLOB` bytes of `reader`, taken from the import's allowance;
/// `None` when it holds more: a file that large is left out.
fn bounded(reader: &mut dyn Read, budget: &RefCell<Budget>) -> Result<Option<Vec<u8>>> {
    let mut bytes = Vec::new();
    reader
        .take(MAX_BLOB as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(CoreError::io("read a file of the export"))?;
    let kept = (bytes.len() <= MAX_BLOB).then_some(bytes);
    budget.borrow_mut().spend(kept.as_ref().map_or(0, |bytes| bytes.len() as u64))?;
    Ok(kept)
}

/// Joplin's raw export describes each resource in an item of its own: the
/// title on its first line, then `mime:` and `type_: 4` among its fields.
/// By resource id: the name and the type to give its attachment.
fn joplin_resources(files: &[TextFile]) -> HashMap<String, (String, String)> {
    let mut described = HashMap::new();
    for file in files {
        let Some(id) = file.path.strip_suffix(".md") else {
            continue;
        };
        let field = |name: &str| file.text.lines().rev().find_map(|line| line.strip_prefix(name));
        if id.len() != 32 || field("type_: ") != Some("4") {
            continue;
        }
        let title = file.text.lines().next().unwrap_or_default().trim().to_string();
        let mime = field("mime: ").unwrap_or_default().trim().to_string();
        described.insert(id.to_string(), (title, mime));
    }
    described
}

pub fn read(store: &mut Store, path: &Path, kind: ImportKind, now: i64) -> Result<ImportSource> {
    read_within(store, path, kind, now, Budget::new(MAX_IMPORT_BYTES, MAX_IMPORT_FILES))
}

pub fn read_within(store: &mut Store, path: &Path, kind: ImportKind, now: i64, budget: Budget) -> Result<ImportSource> {
    let budget = RefCell::new(budget);
    if kind == ImportKind::Evernote {
        return enex(store, path, now, &budget);
    }
    let text: &[&str] = match kind {
        ImportKind::Notion => &["md", "csv"],
        _ => &["md", "markdown", "txt"],
    };
    let is_text = |path: &str| text.contains(&extension(path).as_str());
    let mut files = Vec::new();
    let mut assets = Vec::new();

    // Text first: what names a Joplin resource is in an item read as text.
    each(path, kind, &budget, &mut |relative, size, reader| {
        if is_text(relative) && size <= MAX_BLOB as u64 {
            if let Some(bytes) = bounded(reader, &budget)? {
                files.push(TextFile {
                    path: relative.to_string(),
                    text: String::from_utf8_lossy(&bytes).into_owned(),
                });
            }
        }
        Ok(())
    })?;
    let described = match kind {
        ImportKind::Joplin => joplin_resources(&files),
        _ => HashMap::new(),
    };
    each(path, kind, &budget, &mut |relative, size, reader| {
        // A file over the limit is left out: an attachment cannot be that large.
        if is_text(relative) || size > MAX_BLOB as u64 {
            return Ok(());
        }
        let Some(bytes) = bounded(reader, &budget)? else {
            return Ok(());
        };
        let file_name = relative.rsplit('/').next().unwrap_or(relative);
        let id = file_name.split('.').next().unwrap_or_default();
        let (name, mime) = match described.get(id).filter(|_| relative.starts_with("resources/")) {
            Some((title, mime)) => (
                if title.is_empty() { file_name } else { title.as_str() },
                if mime.is_empty() { mime_of(relative) } else { mime.as_str() },
            ),
            None => (file_name, mime_of(relative)),
        };
        let attachment = store.add_attachment(now, name, mime, &bytes)?;
        assets.push(Asset {
            path: relative.to_string(),
            attachment,
        });
        Ok(())
    })?;
    Ok(ImportSource { kind, files, assets })
}

struct Resource {
    bytes: Vec<u8>,
    mime: Option<String>,
    file_name: Option<String>,
}

/// Where the content of the first `<tag …>…</tag>` in `block` is.
fn element(block: &str, tag: &str) -> Option<std::ops::Range<usize>> {
    let open = block.find(&format!("<{tag}"))?;
    let start = open + block[open..].find('>')? + 1;
    let end = start + block[start..].find(&format!("</{tag}>"))?;
    Some(start..end)
}

fn unescape(text: &str) -> String {
    text.trim()
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

/// An `.enex` file's XML without the base64 inside each `<resource>`'s
/// `<data>`, and those resources decoded. The rest of the XML is untouched.
fn strip_resources(xml: &str) -> (String, Vec<Resource>) {
    let mut text = String::new();
    let mut resources = Vec::new();
    let mut rest = xml;
    while let Some(open) = rest.find("<resource>") {
        let Some(length) = rest[open..].find("</resource>") else {
            break;
        };
        let block = &rest[open..open + length];
        match element(block, "data") {
            Some(data) => {
                text.push_str(&rest[..open + data.start]);
                text.push_str(&block[data.end..]);
                let encoded: Vec<u8> =
                    block[data].bytes().filter(|b| !b.is_ascii_whitespace()).collect();
                if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(encoded) {
                    resources.push(Resource {
                        bytes,
                        mime: element(block, "mime").map(|at| unescape(&block[at])),
                        file_name: element(block, "file-name").map(|at| unescape(&block[at])),
                    });
                }
            }
            None => text.push_str(&rest[..open + length]),
        }
        rest = &rest[open + length..];
    }
    text.push_str(rest);
    (text, resources)
}

/// Evernote: one file, the XML; each resource an attachment found by the
/// MD5 of its bytes, which is how the notes' `<en-media hash="…">` names it.
fn enex(store: &mut Store, path: &Path, now: i64, budget: &RefCell<Budget>) -> Result<ImportSource> {
    // shortcut: the whole export is read into memory before its resources are cut out, read it as a stream when exports outgrow memory.
    let io = CoreError::io("read the Evernote export");
    budget.borrow_mut().spend(fs::metadata(path).map_err(&io)?.len())?;
    let bytes = fs::read(path).map_err(&io)?;
    let (text, resources) = strip_resources(&String::from_utf8_lossy(&bytes));
    drop(bytes);
    let mut assets = Vec::new();
    let mut seen = HashSet::new();
    for resource in resources {
        let hash: String = Md5::digest(&resource.bytes).iter().map(|b| format!("{b:02x}")).collect();
        // The same picture in two notes is one resource, twice in the file.
        if resource.bytes.len() > MAX_BLOB || !seen.insert(hash.clone()) {
            continue;
        }
        budget.borrow_mut().spend(0)?;
        let name = resource.file_name.filter(|n| !n.is_empty()).unwrap_or_else(|| hash.clone());
        let mime = resource.mime.filter(|m| !m.is_empty()).unwrap_or_else(|| mime_of(&name).to_string());
        let attachment = store.add_attachment(now, &name, &mime, &resource.bytes)?;
        assets.push(Asset {
            path: hash,
            attachment,
        });
    }
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    Ok(ImportSource {
        kind: ImportKind::Evernote,
        files: vec![TextFile { path: name, text }],
        assets,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::tests::device;
    use std::io::Write;

    fn vault(root: &Path) -> Store {
        Store::open(&root.join("vault"), "v", None, device("d"), 0).unwrap()
    }

    fn put(root: &Path, path: &str, bytes: &[u8]) {
        let path = root.join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    fn paths(source: &ImportSource) -> (Vec<&str>, Vec<&str>) {
        (
            source.files.iter().map(|f| f.path.as_str()).collect(),
            source.assets.iter().map(|a| a.path.as_str()).collect(),
        )
    }

    fn zipped(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        for (name, bytes) in files {
            writer.start_file(*name, options).unwrap();
            writer.write_all(bytes).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn a_markdown_folder_gives_its_text_files_and_everything_else_as_attachments() {
        let d = tempfile::tempdir().unwrap();
        let picked = d.path().join("Notes");
        put(&picked, "a.md", b"# A\n![](img/pic one.png)");
        put(&picked, "Work/b.markdown", b"B");
        put(&picked, "Work/c.TXT", b"C");
        put(&picked, "img/pic one.png", b"png bytes");
        put(&picked, "Work/table.csv", b"a,b");
        put(&picked, "Work/drawing.svg", b"<svg/>");
        put(&picked, ".obsidian/workspace.json", b"{}");
        put(&picked, "Work/.DS_Store", b"junk");
        let mut store = vault(d.path());

        let source = read(&mut store, &picked, ImportKind::Markdown, 7).unwrap();
        let (files, assets) = paths(&source);
        assert_eq!(files, vec!["Work/b.markdown", "Work/c.TXT", "a.md"]);
        assert_eq!(assets, vec!["Work/drawing.svg", "Work/table.csv", "img/pic one.png"]);
        assert_eq!(source.files[2].text, "# A\n![](img/pic one.png)");

        let picture = &source.assets[2].attachment;
        assert_eq!((picture.name.as_str(), picture.mime.as_str()), ("pic one.png", "image/png"));
        assert_eq!((picture.size, picture.created), (9, 7));
        assert_eq!(store.attachment(&picture.id).unwrap().1, b"png bytes");
        assert_eq!(source.assets[0].attachment.mime, "image/svg+xml");
        assert_eq!(source.assets[1].attachment.mime, "text/csv");
        assert_eq!(store.state().attachments.len(), 3);
        assert_eq!(
            serde_json::to_value(&source).unwrap()["kind"],
            serde_json::json!("markdown")
        );

        // A single file is not a folder of notes.
        let err = read(&mut store, &picked.join("a.md"), ImportKind::Markdown, 7).unwrap_err();
        assert_eq!(err.code, crate::error::Code::Invalid);
    }

    #[test]
    fn a_notion_zip_is_unpacked_with_the_zips_inside_it() {
        let d = tempfile::tempdir().unwrap();
        let part = zipped(&[
            ("Export/Trip 1a2b.md", b"# Trip"),
            ("Export/Trip 1a2b/photo.jpg", b"jpg bytes"),
            ("Export/Tasks 3c4d.csv", b"Name,Done"),
            ("Export/notes.txt", b"an asset here"),
        ]);
        let outer = zipped(&[("Export-Part-1.zip", &part), ("index.html", b"<html/>")]);
        let path = d.path().join("export.zip");
        fs::write(&path, outer).unwrap();
        let mut store = vault(d.path());

        let source = read(&mut store, &path, ImportKind::Notion, 1).unwrap();
        let (files, assets) = paths(&source);
        assert_eq!(files, vec!["Export/Trip 1a2b.md", "Export/Tasks 3c4d.csv"]);
        assert_eq!(assets, vec!["Export/Trip 1a2b/photo.jpg", "Export/notes.txt", "index.html"]);
        assert_eq!(source.files[1].text, "Name,Done");
        let photo = &source.assets[0].attachment;
        assert_eq!((photo.name.as_str(), photo.mime.as_str()), ("photo.jpg", "image/jpeg"));
        assert_eq!(store.attachment(&photo.id).unwrap().1, b"jpg bytes");

        // The same export unpacked into a folder reads the same.
        let folder = d.path().join("unpacked");
        put(&folder, "Export/Trip 1a2b.md", b"# Trip");
        put(&folder, "Export/Trip 1a2b/photo.jpg", b"jpg bytes");
        let source = read(&mut store, &folder, ImportKind::Notion, 1).unwrap();
        assert_eq!(paths(&source), (vec!["Export/Trip 1a2b.md"], vec!["Export/Trip 1a2b/photo.jpg"]));

        fs::write(&path, b"not a zip").unwrap();
        let err = read(&mut store, &path, ImportKind::Notion, 1).unwrap_err();
        assert_eq!(err.code, crate::error::Code::Damaged);
    }

    #[test]
    fn an_evernote_export_gives_its_xml_without_the_base64_and_each_resource_by_its_md5() {
        let d = tempfile::tempdir().unwrap();
        let picture = b"the bytes of a picture";
        let encoded = base64::engine::general_purpose::STANDARD.encode(picture);
        // As Evernote writes it: the base64 broken into lines.
        let (first, second) = encoded.split_at(10);
        let resource = format!(
            "<resource><data encoding=\"base64\">\n{first}\n{second}\n</data><mime>image/png</mime>\
             <resource-attributes><file-name>Tom &amp; Jerry.png</file-name></resource-attributes></resource>"
        );
        let unnamed = format!(
            "<resource><data encoding=\"base64\">{}</data><mime>application/pdf</mime></resource>",
            base64::engine::general_purpose::STANDARD.encode(b"pdf bytes")
        );
        let xml = format!(
            "<?xml version=\"1.0\"?><en-export><note><title>One</title>\
             <content><![CDATA[<en-note><en-media hash=\"x\"/></en-note>]]></content>{resource}{unnamed}</note>\
             <note><title>Two</title>{resource}</note></en-export>"
        );
        let path = d.path().join("My Notebook.enex");
        fs::write(&path, &xml).unwrap();
        let mut store = vault(d.path());

        let source = read(&mut store, &path, ImportKind::Evernote, 3).unwrap();
        assert_eq!(source.files.len(), 1);
        assert_eq!(source.files[0].path, "My Notebook.enex");
        let text = &source.files[0].text;
        assert!(!text.contains(first) && !text.contains(second));
        assert!(text.contains("<title>One</title>") && text.contains("<title>Two</title>"));
        assert!(text.contains("<en-media hash=\"x\"/>"));
        assert!(text.contains("<data encoding=\"base64\"></data><mime>image/png</mime>"));
        assert_eq!(text.matches("<resource>").count(), 3);

        // The picture is in two notes and stored once.
        assert_eq!(source.assets.len(), 2);
        let hash: String = Md5::digest(picture).iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(source.assets[0].path, hash);
        assert_eq!(hash.len(), 32);
        let stored = &source.assets[0].attachment;
        assert_eq!((stored.name.as_str(), stored.mime.as_str()), ("Tom & Jerry.png", "image/png"));
        assert_eq!(store.attachment(&stored.id).unwrap().1, picture);
        let pdf = &source.assets[1].attachment;
        assert_eq!((pdf.name.as_str(), pdf.mime.as_str()), (source.assets[1].path.as_str(), "application/pdf"));
    }

    const NOTE_ID: &str = "0123456789abcdef0123456789abcdef";
    const RESOURCE_ID: &str = "fedcba9876543210fedcba9876543210";

    fn joplin_items() -> Vec<(String, Vec<u8>)> {
        let note = format!("Trip\n\n![photo](:/{RESOURCE_ID})\n\nid: {NOTE_ID}\ntype_: 1");
        let resource = format!("photo of the beach.png\n\nid: {RESOURCE_ID}\nmime: image/png\nfile_extension: png\ntype_: 4");
        vec![
            (format!("resources/{RESOURCE_ID}.png"), b"png bytes".to_vec()),
            (format!("{NOTE_ID}.md"), note.into_bytes()),
            (format!("{RESOURCE_ID}.md"), resource.into_bytes()),
        ]
    }

    #[test]
    fn a_joplin_jex_gives_its_items_and_names_each_resource_from_its_item() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("export.jex");
        let mut archive = tar::Builder::new(fs::File::create(&path).unwrap());
        for (name, bytes) in joplin_items() {
            let mut header = tar::Header::new_gnu();
            header.set_size(bytes.len() as u64);
            header.set_mode(0o644);
            header.set_cksum();
            archive.append_data(&mut header, &name, bytes.as_slice()).unwrap();
        }
        archive.finish().unwrap();
        drop(archive);

        // The same items as a RAW folder.
        let folder = d.path().join("raw");
        for (name, bytes) in joplin_items() {
            put(&folder, &name, &bytes);
        }

        for picked in [path, folder] {
            let mut store = vault(&d.path().join(picked.file_name().unwrap()).with_extension("vault"));
            let source = read(&mut store, &picked, ImportKind::Joplin, 1).unwrap();
            let (mut files, assets) = paths(&source);
            files.sort();
            assert_eq!(files, vec![format!("{NOTE_ID}.md"), format!("{RESOURCE_ID}.md")]);
            assert_eq!(assets, vec![format!("resources/{RESOURCE_ID}.png")]);
            let photo = &source.assets[0].attachment;
            assert_eq!(photo.name, "photo of the beach.png");
            assert_eq!(photo.mime, "image/png");
            assert_eq!(store.attachment(&photo.id).unwrap().1, b"png bytes");
        }
    }

    #[test]
    fn a_joplin_markdown_export_gives_its_resources_with_their_paths() {
        let d = tempfile::tempdir().unwrap();
        let picked = d.path().join("export");
        put(&picked, "Notebook/Trip.md", b"---\ntitle: Trip\n---\n![](../_resources/beach.jpg)");
        put(&picked, "_resources/beach.jpg", b"jpg bytes");
        let mut store = vault(d.path());
        let source = read(&mut store, &picked, ImportKind::Joplin, 1).unwrap();
        assert_eq!(paths(&source), (vec!["Notebook/Trip.md"], vec!["_resources/beach.jpg"]));
        let photo = &source.assets[0].attachment;
        assert_eq!((photo.name.as_str(), photo.mime.as_str()), ("beach.jpg", "image/jpeg"));
    }

    #[test]
    fn what_is_not_there_is_missing() {
        let d = tempfile::tempdir().unwrap();
        let mut store = vault(d.path());
        let err = read(&mut store, &d.path().join("nowhere"), ImportKind::Markdown, 1).unwrap_err();
        assert_eq!(err.code, crate::error::Code::Missing);
    }

    #[test]
    fn an_import_stops_at_its_allowance_of_files_and_of_bytes() {
        let d = tempfile::tempdir().unwrap();
        let mut store = vault(d.path());
        let within = |store: &mut Store, path: &Path, kind, bytes, files| {
            read_within(store, path, kind, 1, Budget::new(bytes, files)).map(|source| source.files.len() + source.assets.len())
        };
        let picked = d.path().join("Notes");
        put(&picked, "a.md", b"0123456789");
        put(&picked, "b.md", b"0123456789");
        put(&picked, "c.png", b"0123456789");
        assert_eq!(within(&mut store, &picked, ImportKind::Markdown, 30, 3).unwrap(), 3);
        for (bytes, files) in [(29, 3), (30, 2)] {
            let err = within(&mut store, &picked, ImportKind::Markdown, bytes, files).unwrap_err();
            assert_eq!(err.code, crate::error::Code::Invalid);
            assert!(err.message.contains("in parts"));
        }

        // A zip in a zip is not unpacked past what is left, however small it is packed.
        let inner = zipped(&[("deep.md", &[b'x'; 4096])]);
        let path = d.path().join("export.zip");
        fs::write(&path, zipped(&[("part.zip", &inner)])).unwrap();
        assert_eq!(within(&mut store, &path, ImportKind::Notion, 4096, 9).unwrap(), 1);
        assert!(within(&mut store, &path, ImportKind::Notion, 4095, 9).is_err());
        assert!(within(&mut store, &path, ImportKind::Notion, (inner.len() - 1) as u64, 9).is_err());
        // The zip inside counts as a file each time it is unpacked: once for its text, once for the rest.
        assert!(within(&mut store, &path, ImportKind::Notion, 4096, 2).is_err());

        // An Evernote file's own size counts.
        let enex = d.path().join("n.enex");
        fs::write(&enex, "<en-export><note><title>One</title></note></en-export>").unwrap();
        assert_eq!(within(&mut store, &enex, ImportKind::Evernote, 1 << 20, 9).unwrap(), 1);
        assert!(within(&mut store, &enex, ImportKind::Evernote, 10, 9).is_err());
    }
}
