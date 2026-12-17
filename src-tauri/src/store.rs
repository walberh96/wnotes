//! An open vault: every log's revisions in memory, and this computer's own
//! log to append to. Nothing here knows about passwords: it is handed the
//! data key, or none for an unprotected vault.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use zeroize::Zeroizing;

use crate::clocks::Marks;
use crate::crypto::{self, Key};
use crate::disk::{self, with_suffix};
use crate::error::{Code, CoreError, Result};
use crate::fold::{
    self, conflict_copies, device_name, key, note_of, record_of, revisions_of, Index, RecordKey,
    Rev, BLOB, DEVICE, FOLDER, NOTE, PURGE, SETTINGS, SETTINGS_ID,
};
use crate::log::{self, Frame, Tail};
use crate::model::{
    new_id, Attachment, Changes, Folder, Note, Saved, VaultSettings, VaultState, VersionMeta,
};
use crate::vault_json::{self, Description};

const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// How long a note stays in the trash before the core purges it.
pub const TRASH_MS: i64 = 30 * DAY_MS;
/// How long a note's older revisions are kept.
pub const HISTORY_MS: i64 = 30 * DAY_MS;
/// Compacting keeps one revision of a note per this much time.
pub const THIN_MS: i64 = 10 * 60 * 1000;
pub const MAX_BLOB: usize = 50 * 1024 * 1024;
/// An attachment's file: its bytes, and when sealed its nonce and tag.
const STORED_BLOB: u64 = (MAX_BLOB + crypto::NONCE_LEN + crypto::TAG_LEN) as u64;
/// How long an attachment no note refers to is kept.
pub const UNUSED_BLOB_MS: i64 = 30 * DAY_MS;
/// A session compacts its log once it has written this much over its own
/// revisions, or as much as the log held before, whichever is more.
pub const COMPACT_AFTER: u64 = 4 * 1024 * 1024;

/// How a note's body names an attachment: `wn-blob:<blob id>`.
pub const BLOB_LINK: &str = "wn-blob:";
pub const LOG_DIR: &str = "log";
pub const BLOB_DIR: &str = "blobs";
/// A file rewritten for a change of protection waits under one of these
/// until `vault.json` says the change happened.
const NEXT_SEALED: &str = "sealed-next";
const NEXT_PLAIN: &str = "plain-next";

/// This computer, as a vault's logs know it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Device {
    pub id: String,
    pub name: String,
}

pub struct Store {
    dir: PathBuf,
    vault: String,
    key: Option<Key>,
    device: Device,
    /// Every log's frames; each device's in the order its log holds them.
    revs: Vec<Rev>,
    index: Index,
    /// The highest clock seen in any log.
    clock: u64,
    /// This computer's log as this store left it: how many frames, how many
    /// bytes, and the epoch its header names. A file of another length is no
    /// longer the one it left.
    own_frames: u64,
    own_len: u64,
    own_epoch: String,
    /// Bytes this session wrote over revisions of its own: roughly what the
    /// log holds that nothing needs. Past `compact_after` the log is compacted.
    stale: u64,
    pub compact_after: u64,
    /// Each other computer's log as last read: its size and time, to tell
    /// when there is something new in it.
    seen: HashMap<String, (u64, Option<SystemTime>)>,
    /// The vault's description as this store last saw it. Another computer
    /// may rewrite it while the vault is open here.
    described: Option<Description>,
}

/// What became of the vault's description since this store last looked.
#[derive(Debug, PartialEq, Eq)]
pub enum Redescribed {
    No,
    /// Its name, color or icon: the session goes on.
    Harmlessly(Description),
    /// Its protection, its id or its slots: this session's key, or its lack
    /// of one, is no longer the vault's. Nothing more may be written.
    Wrongly,
}

/// The attachments a note's body refers to: the id after each `wn-blob:`.
pub fn blob_ids(body: &str) -> impl Iterator<Item = &str> {
    body.match_indices(BLOB_LINK).map(|(found, _)| {
        let id = &body[found + BLOB_LINK.len()..];
        let end = id.find(|c: char| !c.is_ascii_hexdigit() && c != '-').unwrap_or(id.len());
        &id[..end]
    })
}

fn files_in(dir: &Path) -> Result<Vec<PathBuf>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(CoreError::io("read the vault's folder")(e)),
    };
    let mut files: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
    files.sort();
    Ok(files)
}

fn extension(path: &Path) -> Option<&str> {
    path.extension().and_then(|e| e.to_str())
}

/// Ids from the WebView end up in frames, never in paths; this only keeps
/// nonsense out of the log.
fn check_id(id: &str) -> Result<()> {
    if id.is_empty() || id.len() > 128 || id.chars().any(char::is_control) {
        return Err(CoreError::invalid("That record has no usable id."));
    }
    Ok(())
}

/// A revision as the page names it, `<clock>-<device>`, back into its stamp.
fn stamp_of(rev: &str) -> Option<(u64, String)> {
    let (clock, device) = rev.split_once('-')?;
    Some((clock.parse().ok()?, device.to_string()))
}

fn value<T: Serialize>(record: &T) -> Result<Value> {
    serde_json::to_value(record).map_err(|_| CoreError::invalid("That record cannot be saved."))
}

/// Finishes or undoes a change of protection the app did not finish: files
/// rewritten for what `vault.json` now says go in place, and files rewritten
/// for a change that was never committed go away.
fn settle(dir: &Path, protected: bool) -> Result<()> {
    let (wanted, stale) = if protected {
        (NEXT_SEALED, NEXT_PLAIN)
    } else {
        (NEXT_PLAIN, NEXT_SEALED)
    };
    let io = CoreError::io("finish changing the vault's protection");
    for folder in [LOG_DIR, BLOB_DIR] {
        for path in files_in(&dir.join(folder))? {
            if extension(&path) == Some(wanted) {
                fs::rename(&path, path.with_extension("")).map_err(&io)?;
            } else if extension(&path) == Some(stale) {
                disk::remove_if_exists(&path).map_err(&io)?;
            }
        }
    }
    Ok(())
}

impl Store {
    /// Reads every log and folds them. `now` decides which trashed notes
    /// have had their thirty days.
    pub fn open(
        dir: &Path,
        vault: &str,
        key: Option<Key>,
        device: Device,
        now: i64,
    ) -> Result<Self> {
        for folder in [LOG_DIR, BLOB_DIR] {
            // A link in its place would have the vault read and written somewhere else.
            if fs::symlink_metadata(dir.join(folder)).is_ok_and(|found| !found.is_dir()) {
                return Err(CoreError::damaged("A folder of this vault was replaced by something that is not a folder."));
            }
        }
        settle(dir, key.is_some())?;
        let mut store = Self {
            dir: dir.to_path_buf(),
            vault: vault.to_string(),
            key,
            device,
            revs: vec![],
            index: Index::default(),
            clock: 0,
            own_frames: 0,
            own_len: 0,
            own_epoch: String::new(),
            stale: 0,
            compact_after: COMPACT_AFTER,
            seen: HashMap::new(),
            described: vault_json::read(dir),
        };
        for path in files_in(&dir.join(LOG_DIR))? {
            let Some(writer) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if extension(&path) != Some(log::EXTENSION) {
                continue;
            }
            let stamp = file_stamp(&path);
            let bytes = disk::read_file(&path, disk::MAX_LOG).map_err(CoreError::io("read the vault's log"))?;
            let own = writer == store.device.id;
            let read = log::read(&bytes, store.key.as_ref(), vault, writer);
            // A vault without a password holds only plain JSON. A frame that
            // is not, or a log that names another vault, means its description
            // was swapped for one that says "no password": opening it would
            // show an empty vault and write the next notes in clear text.
            let sealed = read.as_ref().is_some_and(|r| r.tail == Tail::Unreadable);
            if store.key.is_none() && (sealed || log::headed_elsewhere(&bytes, vault)) {
                return Err(disagreement());
            }
            if !own {
                store.seen.insert(writer.to_string(), stamp);
            }
            let Some(read) = read else {
                if own {
                    return Err(CoreError::damaged(
                        "This computer's log in the vault is not one the app wrote. Restore the vault from a backup.",
                    ));
                }
                // Another computer's file that is not its log: nothing to trust in it.
                continue;
            };
            if own {
                // Another computer's tail may still be arriving: only our own is cut.
                mend(&path, &bytes, &read, now)?;
                store.own_frames = read.frames.len() as u64;
                store.own_len = read.good as u64;
                store.own_epoch = read.epoch.clone();
            }
            store.revs.extend(read.frames.into_iter().map(|frame| Rev {
                device: writer.to_string(),
                frame,
            }));
        }
        store.clock = store.revs.iter().map(|r| r.frame.clock).max().unwrap_or(0);
        store.index = Index::of(&store.revs);

        let expired: Vec<String> = store
            .state()
            .notes
            .into_iter()
            .filter(|n| n.deleted.is_some_and(|at| now - at >= TRASH_MS))
            .map(|n| n.id)
            .collect();
        if !expired.is_empty() {
            store.purge_notes(now, &expired)?;
        }
        Ok(store)
    }

    pub fn vault_id(&self) -> &str {
        &self.vault
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn is_protected(&self) -> bool {
        self.key.is_some()
    }

    /// Whether `now`, the description on disk, is still the one this session
    /// was opened under: the same vault, protected the same way by the same slots.
    fn stands(&self, now: &Description) -> bool {
        match &self.described {
            Some(was) => (&was.id, was.protected, &was.kdf, &was.slots) == (&now.id, now.protected, &now.kdf, &now.slots),
            // Opened before it had a description (a conversion writes it last).
            None => now.id == self.vault && now.protected == self.key.is_some(),
        }
    }

    /// Looks at the description again, and takes a harmless change as seen.
    /// No description (it is being replaced, or has not arrived) is no change.
    pub fn redescribed(&mut self) -> Redescribed {
        match vault_json::read(&self.dir) {
            Some(now) if !self.stands(&now) => Redescribed::Wrongly,
            Some(now) if self.described.as_ref() != Some(&now) => {
                self.described = Some(now.clone());
                Redescribed::Harmlessly(now)
            }
            _ => Redescribed::No,
        }
    }

    /// The description as it is now is this session's: whoever opened the
    /// store just wrote it themselves (a new password, a conversion's last step).
    pub fn describe_again(&mut self) {
        self.described = vault_json::read(&self.dir);
    }

    pub fn state(&self) -> VaultState {
        fold::fold(&self.revs, &self.index)
    }

    /// The highest clock each log holds now.
    pub fn marks(&self) -> Marks {
        let mut marks = Marks::new();
        for rev in &self.revs {
            let mark = marks.entry(rev.device.clone()).or_default();
            *mark = (*mark).max(rev.frame.clock);
        }
        marks
    }

    /// What to tell the person of each log that ends lower than `seen`, the
    /// marks this computer kept, or that is gone. The vault opens all the
    /// same, on what is there: they are told, not locked out of their notes.
    pub fn cut_back_since(&self, seen: &Marks) -> Vec<String> {
        let now = self.marks();
        seen.iter()
            .filter(|(device, clock)| now.get(*device).map_or(true, |mark| mark < *clock))
            .map(|(device, _)| self.cut_back(device, !now.contains_key(device)))
            .collect()
    }

    fn cut_back(&self, device: &str, gone: bool) -> String {
        let who = if device == self.device.id {
            "this computer".to_string()
        } else {
            format!("the computer \u{201c}{}\u{201d}", device_name(&self.revs, &self.index, device))
        };
        let what = if gone { "is no longer in its folder" } else { "ends earlier than it did when this computer last read it" };
        format!("What {who} wrote to this vault {what}: changes may be missing. If you did not put an older copy there yourself, restore a backup.")
    }

    fn log_path(&self, device: &str) -> PathBuf {
        self.dir.join(LOG_DIR).join(format!("{device}.{}", log::EXTENSION))
    }

    /// A blob's id names a file, and it can come from another computer's log
    /// or from the WebView: only the ids this app makes are followed.
    fn blob_path(&self, id: &str) -> Result<PathBuf> {
        if uuid::Uuid::parse_str(id).is_err() {
            return Err(CoreError::missing("There is no such attachment."));
        }
        Ok(self.dir.join(BLOB_DIR).join(id))
    }

    /// Appends one revision for each record that changed, in a single write.
    /// A record that was purged stays gone, and one that did not change
    /// writes nothing.
    fn write(&mut self, now: i64, records: Vec<(&str, String, Value)>) -> Result<()> {
        self.write_from(now, records, &HashMap::new())
    }

    /// `write`, where `from` names the revision some of the records were
    /// edited from: the page's, which may no longer be the highest.
    fn write_from(
        &mut self,
        now: i64,
        records: Vec<(&str, String, Value)>,
        from: &HashMap<RecordKey, (u64, String)>,
    ) -> Result<()> {
        self.write_now(now, records, from)?;
        if self.stale >= self.compact_after.max(self.own_len / 2) {
            // The save is already on disk: a compaction that fails leaves the
            // log as it was, and is tried again when the vault closes.
            let _ = self.compact(now);
        }
        Ok(())
    }

    fn write_now(
        &mut self,
        now: i64,
        records: Vec<(&str, String, Value)>,
        from: &HashMap<RecordKey, (u64, String)>,
    ) -> Result<()> {
        let mut frames: Vec<Frame> = vec![];
        let mut pending: HashMap<RecordKey, usize> = HashMap::new();
        for (kind, id, data) in records {
            let mut frame = Frame {
                t: now,
                clock: 0,
                kind: kind.to_string(),
                id,
                base: None,
                data,
            };
            let Some(record) = record_of(&frame) else {
                continue;
            };
            if self.index.purged.contains(&record) {
                continue;
            }
            // The same record twice in one call: the last one is the revision.
            if let Some(&at) = pending.get(&record) {
                frames[at].kind = frame.kind;
                frames[at].data = frame.data;
                continue;
            }
            let head = self.index.heads.get(&record).map(|&at| &self.revs[at]);
            if head.is_some_and(|h| h.frame.data == frame.data) {
                continue;
            }
            // Made from what the page says it was made from: when that is no
            // longer the highest revision, the one it did not see stays
            // beside it as a conflict copy instead of being written over.
            frame.base = from.get(&record).cloned().or_else(|| head.map(|h| (h.frame.clock, h.device.clone())));
            pending.insert(record, frames.len());
            frames.push(frame);
        }
        if frames.is_empty() {
            return Ok(());
        }
        // The first thing a computer writes to a vault is its own name.
        let name = json!({ "name": self.device.name });
        let known = self.index.heads.get(&key(DEVICE, &self.device.id)).map(|&at| &self.revs[at]);
        if known.map_or(true, |k| k.frame.data != name) {
            frames.insert(
                0,
                Frame {
                    t: now,
                    clock: 0,
                    kind: DEVICE.to_string(),
                    id: self.device.id.clone(),
                    base: known.map(|k| (k.frame.clock, k.device.clone())),
                    data: name,
                },
            );
        }
        for (n, frame) in frames.iter_mut().enumerate() {
            frame.clock = self.clock + 1 + n as u64;
        }
        self.append(frames)
    }

    /// Whether this computer's log is still the file this store left: not
    /// replaced by a sync service, nor written by another window of the app.
    fn log_is_ours(&self) -> bool {
        let on_disk = fs::metadata(self.log_path(&self.device.id)).map(|m| m.len()).unwrap_or(0);
        on_disk == self.own_len
    }

    fn append(&mut self, frames: Vec<Frame>) -> Result<()> {
        let me = self.device.id.clone();
        // Appending to a file that is not the one read would bury its frames
        // or ours: the save is refused, and reopening reads what is there.
        if !self.log_is_ours() {
            return Err(changed_on_disk());
        }
        // Another computer gave the vault a password, or took it away, or
        // changed its key: what this session would write is no longer right.
        if vault_json::read(&self.dir).is_some_and(|now| !self.stands(&now)) {
            return Err(CoreError::new(
                Code::Io,
                "The vault's password or protection was changed on another computer while it was open here. Close the vault and open it again.",
            ));
        }
        let mut bytes = vec![];
        if self.own_len == 0 {
            self.own_epoch = log::new_epoch();
            bytes = log::header_in(&self.vault, &me, &self.own_epoch);
        }
        let mut stale = 0;
        for (n, frame) in frames.iter().enumerate() {
            let index = self.own_frames + n as u64;
            let encoded = log::encode_in(self.key.as_ref(), &self.vault, &me, &self.own_epoch, index, frame)?;
            if frame.base.as_ref().is_some_and(|(_, device)| *device == me) {
                stale += encoded.len() as u64;
            }
            bytes.extend(encoded);
        }

        let io = CoreError::io("save to the vault");
        fs::create_dir_all(self.dir.join(LOG_DIR)).map_err(&io)?;
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(false)
            .open(self.log_path(&me))
            .map_err(&io)?;
        let written = file
            .seek(SeekFrom::Start(self.own_len))
            .and_then(|_| file.write_all(&bytes))
            .and_then(|_| file.sync_data());
        if let Err(e) = written {
            // Half an append would hide every later one behind it.
            let _ = file.set_len(self.own_len);
            return Err(io(e));
        }

        self.own_len += bytes.len() as u64;
        self.own_frames += frames.len() as u64;
        self.stale += stale;
        for frame in frames {
            self.clock = self.clock.max(frame.clock);
            self.revs.push(Rev {
                device: me.clone(),
                frame,
            });
            self.index.add(&self.revs, self.revs.len() - 1);
        }
        Ok(())
    }

    pub fn put_notes(&mut self, now: i64, notes: &[Note]) -> Result<()> {
        self.put_edits(now, notes.iter().map(|note| (note, None))).map(|_| ())
    }

    /// Saves notes, each with the revision the page edited it from (none:
    /// the note as it is now). Answers with the revision each now stands at
    /// and the conflict copies the save made.
    pub fn put_edits<'a>(
        &mut self,
        now: i64,
        edits: impl IntoIterator<Item = (&'a Note, Option<&'a str>)>,
    ) -> Result<Saved> {
        let (mut records, mut from, mut ids) = (vec![], HashMap::new(), vec![]);
        for (note, rev) in edits {
            check_id(&note.id)?;
            if let Some(rev) = rev {
                let stamp = stamp_of(rev)
                    .ok_or_else(|| CoreError::invalid("That note's revision is not one a vault gives."))?;
                from.insert(key(NOTE, &note.id), stamp);
            }
            records.push((NOTE, note.id.clone(), value(note)?));
            ids.push(note.id.as_str());
        }
        let copies = |store: &Self| -> Vec<Note> {
            let of = |id: &&str| conflict_copies(&revisions_of(&store.revs, id), &store.index);
            ids.iter().flat_map(of).collect()
        };
        let before: HashSet<String> = copies(self).into_iter().map(|copy| copy.id).collect();
        self.write_from(now, records, &from)?;
        let conflicts = copies(self).into_iter().filter(|copy| !before.contains(&copy.id)).collect();
        let head = |id: &&str| Some((id.to_string(), self.revs[*self.index.heads.get(&key(NOTE, id))?].name()));
        Ok(Saved {
            revs: ids.iter().filter_map(head).collect(),
            conflicts,
        })
    }

    pub fn put_folders(&mut self, now: i64, folders: &[Folder]) -> Result<()> {
        let mut records = vec![];
        for folder in folders {
            check_id(&folder.id)?;
            records.push((FOLDER, folder.id.clone(), value(folder)?));
        }
        self.write(now, records)
    }

    pub fn put_settings(&mut self, now: i64, settings: &VaultSettings) -> Result<()> {
        self.write(now, vec![(SETTINGS, SETTINGS_ID.to_string(), value(settings)?)])
    }

    pub fn remove_folders(&mut self, now: i64, ids: &[String]) -> Result<()> {
        let mut records = vec![];
        for id in ids {
            check_id(id)?;
            records.push((PURGE, id.clone(), json!({ "of": FOLDER })));
        }
        self.write(now, records)
    }

    /// Gone for good, history included: compacting drops what the logs hold.
    pub fn purge_notes(&mut self, now: i64, ids: &[String]) -> Result<()> {
        let mut records = vec![];
        for id in ids {
            check_id(id)?;
            if !self.index.purged.contains(&key(NOTE, id)) {
                // A conflict copy exists only through this note's revisions:
                // it becomes a note of its own before they go.
                for copy in conflict_copies(&revisions_of(&self.revs, id), &self.index) {
                    records.push((NOTE, copy.id.clone(), value(&copy)?));
                }
            }
            records.push((PURGE, id.clone(), json!({ "of": NOTE })));
        }
        self.write(now, records)
    }

    /// A note's older revisions, newest first, without the current one.
    pub fn versions(&self, note: &str) -> Vec<VersionMeta> {
        if self.index.purged.contains(&key(NOTE, note)) {
            return vec![];
        }
        let mut revisions = revisions_of(&self.revs, note);
        revisions.sort_by(|a, b| b.stamp().cmp(&a.stamp()));
        revisions
            .into_iter()
            .skip(1)
            .filter_map(|rev| {
                let old = note_of(rev)?;
                Some(VersionMeta {
                    rev: rev.name(),
                    at: rev.frame.t,
                    device: device_name(&self.revs, &self.index, &rev.device),
                    title: old.title,
                    size: old.body.chars().count() as u64,
                })
            })
            .collect()
    }

    pub fn version(&self, note: &str, rev: &str) -> Result<Note> {
        let gone = || CoreError::missing("That version of the note is no longer kept.");
        if self.index.purged.contains(&key(NOTE, note)) {
            return Err(gone());
        }
        let (clock, device) = stamp_of(rev).ok_or_else(gone)?;
        revisions_of(&self.revs, note)
            .into_iter()
            .find(|r| r.stamp() == (clock, device.as_str()))
            .and_then(note_of)
            .ok_or_else(gone)
    }

    pub fn add_attachment(
        &mut self,
        now: i64,
        name: &str,
        mime: &str,
        bytes: &[u8],
    ) -> Result<Attachment> {
        // shortcut: a blob is sealed and opened whole in memory, so it stops at 50 MB; seal it in chunks when larger files matter.
        if bytes.len() > MAX_BLOB {
            return Err(CoreError::invalid(
                "That file is larger than 50 MB, the most an attachment can be.",
            ));
        }
        let attachment = Attachment {
            id: new_id(),
            name: name.to_string(),
            mime: mime.to_string(),
            size: bytes.len() as u64,
            created: now,
        };
        let io = CoreError::io("save the attachment");
        let path = self.blob_path(&attachment.id)?;
        match &self.key {
            Some(key) => {
                let sealed = crypto::seal(key, attachment.id.as_bytes(), bytes)
                    .map_err(|_| CoreError::new(Code::Io, "Could not encrypt the attachment."))?;
                disk::write_atomic(&path, &sealed).map_err(&io)?;
            }
            None => disk::write_atomic(&path, bytes).map_err(&io)?,
        }
        // The file first: a record never names bytes that are not there.
        self.write(now, vec![(BLOB, attachment.id.clone(), value(&attachment)?)])?;
        Ok(attachment)
    }

    /// An attachment's description and its bytes, decrypted.
    pub fn attachment(&self, id: &str) -> Result<(Attachment, Vec<u8>)> {
        let missing = || CoreError::missing("There is no such attachment.");
        let at = *self.index.heads.get(&key(BLOB, id)).ok_or_else(missing)?;
        let attachment: Attachment =
            serde_json::from_value(self.revs[at].frame.data.clone()).map_err(|_| missing())?;
        let stored = disk::read_file(&self.blob_path(id)?, STORED_BLOB).map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => {
                CoreError::missing("The attachment's file is not in the vault's folder.")
            }
            _ => CoreError::io("read the attachment")(e),
        })?;
        let bytes = match &self.key {
            Some(key) => crypto::open(key, id.as_bytes(), &stored)
                .map_err(|_| CoreError::damaged("The attachment's file is damaged."))?
                .to_vec(),
            None => stored,
        };
        Ok((attachment, bytes))
    }

    /// Rewrites every log and blob for `key` beside the originals, runs
    /// `commit` (which writes the `vault.json` that says so), then puts the
    /// new files in place. Until `commit` nothing has changed; after it,
    /// `settle` finishes the job at the next open if the app dies first.
    pub fn recode(&mut self, key: Option<Key>, commit: impl FnOnce() -> Result<()>) -> Result<()> {
        if !self.log_is_ours() {
            return Err(changed_on_disk());
        }
        let suffix = if key.is_some() { NEXT_SEALED } else { NEXT_PLAIN };
        let io = CoreError::io("rewrite the vault");
        let mut own_epoch = self.own_epoch.clone();

        // Each log is read again from the disk, not taken from memory:
        // another computer may have written to its own since this one read it.
        for path in files_in(&self.dir.join(LOG_DIR))? {
            let Some(device) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if extension(&path) != Some(log::EXTENSION) {
                continue;
            }
            let old = disk::read_file(&path, disk::MAX_LOG).map_err(&io)?;
            let Some(read) = log::read(&old, self.key.as_ref(), &self.vault, device) else {
                continue;
            };
            let epoch = log::new_epoch();
            let mut bytes = log::header_in(&self.vault, device, &epoch);
            for (n, frame) in read.frames.iter().enumerate() {
                bytes.extend(log::encode_in(key.as_ref(), &self.vault, device, &epoch, n as u64, frame)?);
            }
            if device == self.device.id {
                own_epoch = epoch;
            }
            disk::write_atomic(&with_suffix(&path, suffix), &bytes).map_err(&io)?;
        }

        for path in files_in(&self.dir.join(BLOB_DIR))? {
            let Some(id) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if uuid::Uuid::parse_str(id).is_err() {
                continue;
            }
            let stored = disk::read_file(&path, STORED_BLOB).map_err(&io)?;
            let plain = match &self.key {
                // A blob that does not open now would not open later either.
                Some(old) => match crypto::open(old, id.as_bytes(), &stored) {
                    Ok(plain) => plain,
                    Err(_) => continue,
                },
                None => Zeroizing::new(stored),
            };
            let next = match &key {
                Some(new) => crypto::seal(new, id.as_bytes(), &plain)
                    .map_err(|_| CoreError::new(Code::Io, "Could not encrypt an attachment."))?,
                None => plain.to_vec(),
            };
            disk::write_atomic(&with_suffix(&path, suffix), &next).map_err(&io)?;
        }

        commit()?;
        settle(&self.dir, key.is_some())?;
        if key.is_some() && self.key.is_none() {
            // What `mend` set aside is readable text: it must not outlive the
            // moment the vault gets a password.
            for path in files_in(&self.dir.join(LOG_DIR))? {
                if extension(&path).is_some_and(|e| e.starts_with("damaged-")) {
                    disk::remove_if_exists(&path).map_err(&io)?;
                }
            }
        }
        self.key = key;
        self.own_epoch = own_epoch;
        self.own_len = fs::metadata(self.log_path(&self.device.id)).map(|m| m.len()).unwrap_or(0);
        self.describe_again();
        Ok(())
    }

    /// Which of this computer's revisions a compaction keeps: their
    /// positions in `revs`, in log order, each with its verdict. Dropped: the
    /// revisions of purged records, a note's revisions less than ten minutes
    /// after a kept one or older than thirty days, and a superseded revision
    /// of anything else.
    fn plan(&self, now: i64) -> Vec<(usize, bool)> {
        let me = self.device.id.as_str();
        // A revision something was made from is history; one nothing was made
        // from is a head, or a conflict's other side, and always stays. What
        // another computer's revision was made from stays too: its log cannot
        // be told to point elsewhere.
        let mut built_on: HashSet<(u64, &str)> = HashSet::new();
        let mut built_on_elsewhere: HashSet<(u64, &str)> = HashSet::new();
        for rev in &self.revs {
            if let Some((clock, device)) = &rev.frame.base {
                built_on.insert((*clock, device.as_str()));
                if rev.device != me {
                    built_on_elsewhere.insert((*clock, device.as_str()));
                }
            }
        }

        // Oldest first, each note's history measured from the last revision
        // kept before it: what one compaction keeps the next keeps too,
        // however often a session compacts.
        let mut older_kept: HashMap<RecordKey, i64> = HashMap::new();
        let mut purges: HashSet<RecordKey> = HashSet::new();
        let mut plan: Vec<(usize, bool)> = Vec::new();
        for (at, rev) in self.revs.iter().enumerate().filter(|(_, r)| r.device == me) {
            let frame = &rev.frame;
            let keep = match record_of(frame) {
                // A later version's kind: not this one's to judge.
                None => true,
                // The purge itself stays for ever: another log may still hold the record.
                Some(record) if frame.kind == PURGE => purges.insert(record),
                Some(record) if self.index.purged.contains(&record) => false,
                Some(record) => {
                    let keep = !built_on.contains(&rev.stamp())
                        || built_on_elsewhere.contains(&rev.stamp())
                        || (frame.kind == NOTE
                            && now - frame.t <= HISTORY_MS
                            && older_kept.get(&record).map_or(true, |&older| frame.t - older >= THIN_MS));
                    if keep {
                        older_kept.insert(record, frame.t);
                    }
                    keep
                }
            };
            plan.push((at, keep));
        }
        plan
    }

    /// Purges the attachments no note refers to any more, once they are
    /// thirty days old, and removes the file of every purged attachment.
    /// "Refers to" is a `wn-blob:<id>` in the body of any revision the logs
    /// will still hold after this compaction.
    fn drop_unused_blobs(&mut self, now: i64) -> Result<()> {
        let old: Vec<String> = self
            .state()
            .attachments
            .into_iter()
            .filter(|a| now - a.created >= UNUSED_BLOB_MS)
            .map(|a| a.id)
            .collect();
        if !old.is_empty() {
            let dropped: HashSet<usize> =
                self.plan(now).into_iter().filter(|(_, keep)| !keep).map(|(at, _)| at).collect();
            let mut referred: HashSet<&str> = HashSet::new();
            for (at, rev) in self.revs.iter().enumerate() {
                let live = rev.frame.kind == NOTE
                    && !dropped.contains(&at)
                    && !self.index.purged.contains(&key(NOTE, &rev.frame.id));
                let body = rev.frame.data.get("body").and_then(Value::as_str).unwrap_or_default();
                if live {
                    referred.extend(blob_ids(body));
                }
            }
            let unused: Vec<(&str, String, Value)> = old
                .into_iter()
                .filter(|id| !referred.contains(id.as_str()))
                .map(|id| (PURGE, id, json!({ "of": BLOB })))
                .collect();
            self.write_now(now, unused, &HashMap::new())?;
        }
        let io = CoreError::io("remove an unused attachment");
        for (_, id) in self.index.purged.iter().filter(|(kind, _)| kind == BLOB) {
            if let Ok(path) = self.blob_path(id) {
                disk::remove_if_exists(&path).map_err(&io)?;
            }
        }
        Ok(())
    }

    /// Rewrites this computer's log without what nothing needs any more, and
    /// forgets it in memory too. Atomic on disk: the old log or the new one.
    /// Runs when the vault closes, and during a long session once enough has
    /// been written over.
    pub fn compact(&mut self, now: i64) -> Result<()> {
        self.stale = 0;
        // A log that is no longer the file this store left is not replaced.
        if !self.log_is_ours() {
            return Ok(());
        }
        self.drop_unused_blobs(now)?;
        let plan = self.plan(now);
        if plan.iter().all(|(_, keep)| *keep) {
            return Ok(());
        }
        let me = self.device.id.clone();

        // A kept revision made from a dropped one now names what that one was made from.
        let dropped: HashMap<(u64, &str), &Option<(u64, String)>> = plan
            .iter()
            .filter(|(_, keep)| !keep)
            .map(|(at, _)| (self.revs[*at].stamp(), &self.revs[*at].frame.base))
            .collect();
        let mut frames: Vec<Frame> = plan
            .iter()
            .filter(|(_, keep)| *keep)
            .map(|(at, _)| {
                let mut frame = self.revs[*at].frame.clone();
                for _ in 0..plan.len() {
                    let older = frame.base.as_ref().and_then(|(c, d)| dropped.get(&(*c, d.as_str())));
                    match older {
                        Some(older) => frame.base = (*older).clone(),
                        None => break,
                    }
                }
                frame
            })
            .collect();

        // A clock is never used twice, and the next one is counted from what
        // the logs hold: this log must still end above every clock it ever held.
        let highest = plan.iter().map(|(at, _)| self.revs[*at].frame.clock).max().unwrap_or(0);
        if frames.last().map_or(true, |last| last.clock < highest) {
            let known = self.index.heads.get(&key(DEVICE, &me)).map(|&at| &self.revs[at]);
            frames.push(Frame {
                t: now,
                clock: self.clock + 1,
                kind: DEVICE.to_string(),
                id: me.clone(),
                base: known.map(|k| (k.frame.clock, k.device.clone())),
                data: json!({ "name": self.device.name }),
            });
        }

        let epoch = log::new_epoch();
        let mut bytes = log::header_in(&self.vault, &me, &epoch);
        for (n, frame) in frames.iter().enumerate() {
            bytes.extend(log::encode_in(self.key.as_ref(), &self.vault, &me, &epoch, n as u64, frame)?);
        }
        disk::write_atomic(&self.log_path(&me), &bytes).map_err(CoreError::io("tidy the vault's log"))?;

        self.own_epoch = epoch;
        self.own_len = bytes.len() as u64;
        self.own_frames = frames.len() as u64;
        self.revs.retain(|rev| rev.device != me);
        self.revs.extend(frames.into_iter().map(|frame| Rev {
            device: me.clone(),
            frame,
        }));
        self.reindex();
        Ok(())
    }

    fn reindex(&mut self) {
        self.clock = self.clock.max(self.revs.iter().map(|r| r.frame.clock).max().unwrap_or(0));
        self.index = Index::of(&self.revs);
    }

    /// Closing compacts.
    pub fn close(mut self, now: i64) -> Result<()> {
        self.compact(now)
    }

    /// Reads what other computers' logs gained since they were last read,
    /// and answers with what that changed. A log that reads shorter than
    /// before, or not to its end, is a file still arriving (a sync service
    /// writes in pieces): what was read of it before stays, and the next
    /// change to the folder tries again. Never an error, never damage.
    pub fn refresh(&mut self) -> Result<Changes> {
        let before = self.state();
        let mut changed = false;
        let mut warnings = vec![];
        for path in files_in(&self.dir.join(LOG_DIR))? {
            let Some(writer) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if extension(&path) != Some(log::EXTENSION) || writer == self.device.id {
                continue;
            }
            let stamp = file_stamp(&path);
            if self.seen.get(writer) == Some(&stamp) {
                continue;
            }
            let Ok(bytes) = disk::read_file(&path, disk::MAX_LOG) else {
                continue;
            };
            let Some(read) = log::read(&bytes, self.key.as_ref(), &self.vault, writer) else {
                continue;
            };
            let known: Vec<&Frame> =
                self.revs.iter().filter(|r| r.device == writer).map(|r| &r.frame).collect();
            let gained = read.frames.len() >= known.len()
                && known.iter().zip(&read.frames).all(|(old, new)| *old == new);
            // Not what was known plus more: its computer compacted it, which
            // is only believed of a file that reads to its end.
            if !gained && read.tail != Tail::Clean {
                continue;
            }
            self.seen.insert(writer.to_string(), stamp);
            if read.frames.len() == known.len() && gained {
                continue;
            }
            let writer = writer.to_string();
            let top = |frames: &mut dyn Iterator<Item = &Frame>| frames.map(|f| f.clock).max();
            // A compaction keeps a log's last clock: one that ends lower was cut back.
            if top(&mut read.frames.iter()) < top(&mut known.into_iter()) {
                warnings.push(self.cut_back(&writer, false));
            }
            self.revs.retain(|rev| rev.device != writer);
            self.revs.extend(read.frames.into_iter().map(|frame| Rev {
                device: writer.clone(),
                frame,
            }));
            changed = true;
        }
        if !changed {
            return Ok(Changes::default());
        }
        self.reindex();
        Ok(Changes {
            warnings,
            ..Changes::between(&before, &self.state())
        })
    }
}

/// A file's size and time: enough to tell that it changed.
fn file_stamp(path: &Path) -> (u64, Option<SystemTime>) {
    fs::metadata(path).map(|m| (m.len(), m.modified().ok())).unwrap_or((0, None))
}

fn disagreement() -> CoreError {
    CoreError::damaged(
        "This vault's description says it has no password, but its data is not readable without one: the two disagree. If the vault is in a synced folder, wait for it to finish syncing; otherwise restore a backup.",
    )
}

fn changed_on_disk() -> CoreError {
    CoreError::new(
        Code::Io,
        "The vault's files changed on disk while it was open. Close the vault and open it again.",
    )
}

/// Where a log, or the part of one that did not read, is set aside: beside
/// it, under a name no reader takes for a log.
fn aside(path: &Path, now: i64) -> PathBuf {
    path.with_extension(format!("damaged-{now}"))
}

/// Sets this computer's log aside, whole. For a conversion starting over:
/// the log its first try left was written for a key that was never saved.
pub fn set_log_aside(dir: &Path, device: &str, now: i64) -> Result<()> {
    let path = dir.join(LOG_DIR).join(format!("{device}.{}", log::EXTENSION));
    match fs::rename(&path, aside(&path, now)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err(CoreError::io("set aside an unfinished conversion")(e))
        }
        _ => Ok(()),
    }
}

/// Cuts from this computer's log what did not read, so the next append
/// follows a whole frame. A frame cut short is an append that did not finish
/// and is dropped. Whole frames that do not read are set aside first: they
/// may be all that is left of real revisions. And when not one frame reads,
/// nothing is touched: the log was written for another key or another
/// protection (a `vault.json` that has not arrived yet, or an old one).
fn mend(path: &Path, bytes: &[u8], read: &log::Read, now: i64) -> Result<()> {
    if read.tail == Tail::Clean {
        return Ok(());
    }
    let io = CoreError::io("repair this computer's log in the vault");
    if read.tail == Tail::Unreadable {
        if read.frames.is_empty() {
            return Err(CoreError::damaged(
                "This computer's part of the vault cannot be read with the vault's description. If the vault is in a synced folder, wait for it to finish syncing and open it again.",
            ));
        }
        fs::write(aside(path, now), &bytes[read.good..]).map_err(&io)?;
    }
    let file = fs::OpenOptions::new().write(true).open(path).map_err(&io)?;
    file.set_len(read.good as u64).and_then(|_| file.sync_all()).map_err(&io)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::crypto::random_key;

    pub fn device(id: &str) -> Device {
        Device {
            id: id.into(),
            name: format!("Computer {id}"),
        }
    }

    pub fn note(id: &str, title: &str) -> Note {
        Note {
            id: id.into(),
            title: title.into(),
            body: format!("body of {title}"),
            created: 1,
            updated: 1,
            ..Note::default()
        }
    }

    pub fn contains(haystack: &[u8], needle: &[u8]) -> bool {
        haystack.windows(needle.len()).any(|w| w == needle)
    }

    const VAULT: &str = "vault-1";
    const A: &str = "aaaaaaaa-0000-4000-8000-000000000001";
    const B: &str = "bbbbbbbb-0000-4000-8000-000000000002";

    fn open(dir: &Path, key: &Option<Key>, who: &str, now: i64) -> Store {
        Store::open(dir, VAULT, key.clone(), device(who), now).unwrap()
    }

    fn log_bytes(dir: &Path, who: &str) -> Vec<u8> {
        fs::read(dir.join(LOG_DIR).join(format!("{who}.wnl"))).unwrap()
    }

    fn titles(state: &VaultState) -> Vec<String> {
        let mut titles: Vec<String> = state.notes.iter().map(|n| n.title.clone()).collect();
        titles.sort();
        titles
    }

    fn both() -> [Option<Key>; 2] {
        [None, Some(random_key())]
    }

    #[test]
    fn what_is_written_is_there_when_the_vault_is_opened_again() {
        for key in both() {
            let d = tempfile::tempdir().unwrap();
            let mut store = open(d.path(), &key, A, 0);
            assert_eq!(store.state(), VaultState::default());
            let folder = Folder {
                id: "f".into(),
                name: "Work".into(),
                order: 2.0,
                ..Folder::default()
            };
            let settings = VaultSettings {
                inbox: Some("f".into()),
                ..VaultSettings::default()
            };
            store.put_folders(1, std::slice::from_ref(&folder)).unwrap();
            store.put_notes(2, &[note("n", "Mendoza meeting")]).unwrap();
            store.put_settings(3, &settings).unwrap();
            let written = store.state();

            let again = open(d.path(), &key, A, 4).state();
            assert_eq!(again, written);
            assert_eq!(again.notes, vec![note("n", "Mendoza meeting")]);
            assert_eq!(again.folders, vec![folder]);
            assert_eq!(again.settings, settings);
        }
    }

    #[test]
    fn an_unprotected_vault_writes_readable_json_and_a_protected_one_no_plaintext() {
        let [plain, sealed] = both();

        let d = tempfile::tempdir().unwrap();
        open(d.path(), &plain, A, 0).put_notes(1, &[note("n", "Mendoza meeting")]).unwrap();
        let raw = log_bytes(d.path(), A);
        assert!(raw.starts_with(format!("WNLOG2 {VAULT} {A} ").as_bytes()));
        assert!(contains(&raw, br#""title":"Mendoza meeting""#));
        assert!(contains(&raw, br#""kind":"note""#));

        let d = tempfile::tempdir().unwrap();
        open(d.path(), &sealed, A, 0).put_notes(1, &[note("n", "Mendoza meeting")]).unwrap();
        let raw = log_bytes(d.path(), A);
        assert!(raw.starts_with(format!("WNLOG2 {VAULT} {A} ").as_bytes()));
        assert!(!contains(&raw, b"Mendoza"));
        assert!(!contains(&raw, b"body of"));
        assert!(!contains(&raw, b"title"));
        assert!(!contains(&raw, b"Computer"));
    }

    #[test]
    fn a_save_appends_and_an_unchanged_record_writes_nothing() {
        let d = tempfile::tempdir().unwrap();
        let mut store = open(d.path(), &None, A, 0);
        store.put_notes(1, &[note("n", "one")]).unwrap();
        let first = log_bytes(d.path(), A);

        store.put_notes(2, &[note("n", "one")]).unwrap();
        assert_eq!(log_bytes(d.path(), A), first);

        store.put_notes(3, &[note("n", "two")]).unwrap();
        let second = log_bytes(d.path(), A);
        assert!(second.starts_with(&first));
        assert!(second.len() > first.len());
    }

    #[test]
    fn opening_a_vault_writes_nothing_to_it() {
        let d = tempfile::tempdir().unwrap();
        open(d.path(), &None, A, 0).put_notes(1, &[note("n", "one")]).unwrap();
        let other = open(d.path(), &None, B, 2);
        assert_eq!(titles(&other.state()), vec!["one"]);
        other.close(3).unwrap();
        assert!(!d.path().join(LOG_DIR).join(format!("{B}.wnl")).exists());
    }

    #[test]
    fn a_torn_tail_is_dropped_from_this_computers_log_and_the_rest_reads() {
        for key in both() {
            let d = tempfile::tempdir().unwrap();
            let mut store = open(d.path(), &key, A, 0);
            store.put_notes(1, &[note("n1", "kept")]).unwrap();
            let whole = log_bytes(d.path(), A);
            store.put_notes(2, &[note("n2", "torn")]).unwrap();
            let torn = log_bytes(d.path(), A);
            let path = d.path().join(LOG_DIR).join(format!("{A}.wnl"));
            fs::write(&path, &torn[..torn.len() - 7]).unwrap();

            let mut store = open(d.path(), &key, A, 3);
            assert_eq!(titles(&store.state()), vec!["kept"]);
            assert_eq!(log_bytes(d.path(), A), whole);

            // The next save follows the last whole frame.
            store.put_notes(4, &[note("n3", "after")]).unwrap();
            assert_eq!(titles(&open(d.path(), &key, A, 5).state()), vec!["after", "kept"]);
        }
    }

    #[test]
    fn a_torn_tail_in_another_computers_log_is_ignored_and_left_alone() {
        let d = tempfile::tempdir().unwrap();
        let mut b = open(d.path(), &None, B, 0);
        b.put_notes(1, &[note("n1", "kept")]).unwrap();
        b.put_notes(2, &[note("n2", "still arriving")]).unwrap();
        let path = d.path().join(LOG_DIR).join(format!("{B}.wnl"));
        let arriving = &log_bytes(d.path(), B)[..log_bytes(d.path(), B).len() - 7];
        fs::write(&path, arriving).unwrap();

        let a = open(d.path(), &None, A, 3);
        assert_eq!(titles(&a.state()), vec!["kept"]);
        assert_eq!(fs::read(&path).unwrap(), arriving);
    }

    #[test]
    fn damage_in_the_middle_of_this_computers_log_is_set_aside_not_thrown_away() {
        let key = Some(random_key());
        let d = tempfile::tempdir().unwrap();
        let mut store = open(d.path(), &key, A, 0);
        store.put_notes(1, &[note("n1", "one")]).unwrap();
        let good = log_bytes(d.path(), A).len();
        store.put_notes(2, &[note("n2", "two")]).unwrap();
        store.put_notes(3, &[note("n3", "three")]).unwrap();
        let path = d.path().join(LOG_DIR).join(format!("{A}.wnl"));
        let mut bytes = log_bytes(d.path(), A);
        bytes[good + 10] ^= 0xFF;
        fs::write(&path, &bytes).unwrap();

        let store = open(d.path(), &key, A, 77);
        assert_eq!(titles(&store.state()), vec!["one"]);
        let aside = fs::read(d.path().join(LOG_DIR).join(format!("{A}.damaged-77"))).unwrap();
        assert_eq!(aside, bytes[good..]);
    }

    #[test]
    fn a_log_that_does_not_read_at_all_stops_the_open_and_is_not_touched() {
        // The vault's description and its logs disagree: a synced folder
        // where one arrived before the other.
        let d = tempfile::tempdir().unwrap();
        let sealed = Some(random_key());
        open(d.path(), &sealed, A, 0).put_notes(1, &[note("n", "one")]).unwrap();
        let before = log_bytes(d.path(), A);
        for key in [None, Some(random_key())] {
            let err = Store::open(d.path(), VAULT, key, device(A), 2).err().unwrap();
            assert_eq!(err.code, Code::Damaged);
            assert_eq!(log_bytes(d.path(), A), before);
            assert_eq!(files_in(&d.path().join(LOG_DIR)).unwrap().len(), 1);
        }
        assert_eq!(titles(&open(d.path(), &sealed, A, 4).state()), vec!["one"]);
    }

    #[test]
    fn a_save_is_refused_when_the_log_is_no_longer_the_file_that_was_read() {
        let d = tempfile::tempdir().unwrap();
        let mut first = open(d.path(), &None, A, 0);
        first.put_notes(1, &[note("n1", "one")]).unwrap();
        first.put_notes(2, &[note("n1", "one, revised")]).unwrap();
        // A second window of the app on the same computer writes the same log.
        let mut second = open(d.path(), &None, A, 2);
        second.put_notes(3, &[note("n2", "two")]).unwrap();
        let on_disk = log_bytes(d.path(), A);

        let err = first.put_notes(4, &[note("n3", "three")]).unwrap_err();
        assert_eq!(err.code, Code::Io);
        assert!(err.message.contains("open it again"));
        // Nor does closing compact a log it no longer knows whole.
        first.close(5).unwrap();
        assert_eq!(log_bytes(d.path(), A), on_disk);
        assert_eq!(titles(&open(d.path(), &None, A, 6).state()), vec!["one, revised", "two"]);
    }

    #[test]
    fn a_log_set_aside_is_no_longer_read_and_is_still_there() {
        let d = tempfile::tempdir().unwrap();
        open(d.path(), &None, A, 0).put_notes(1, &[note("n", "one")]).unwrap();
        let bytes = log_bytes(d.path(), A);
        set_log_aside(d.path(), A, 9).unwrap();
        set_log_aside(d.path(), A, 10).unwrap();
        assert!(open(d.path(), &None, A, 11).state().notes.is_empty());
        assert_eq!(fs::read(d.path().join(LOG_DIR).join(format!("{A}.damaged-9"))).unwrap(), bytes);
    }

    #[test]
    fn a_log_under_another_computers_name_is_not_read() {
        let key = Some(random_key());
        let d = tempfile::tempdir().unwrap();
        open(d.path(), &key, A, 0).put_notes(1, &[note("n", "one")]).unwrap();
        let logs = d.path().join(LOG_DIR);
        fs::copy(logs.join(format!("{A}.wnl")), logs.join(format!("{B}.wnl"))).unwrap();
        // Read as another computer's it is ignored; as this one's it stops the open.
        let state = open(d.path(), &key, A, 2).state();
        assert_eq!(titles(&state), vec!["one"]);
        fs::remove_file(logs.join(format!("{A}.wnl"))).unwrap();
        assert!(open(d.path(), &key, A, 3).state().notes.is_empty());
        let err = Store::open(d.path(), VAULT, key.clone(), device(B), 3).err().unwrap();
        assert_eq!(err.code, Code::Damaged);
    }

    #[test]
    fn two_computers_read_the_same_vault() {
        for key in both() {
            let d = tempfile::tempdir().unwrap();
            let mut a = open(d.path(), &key, A, 0);
            a.put_notes(1, &[note("n1", "from a")]).unwrap();
            let mut b = open(d.path(), &key, B, 2);
            b.put_notes(3, &[note("n2", "from b"), note("n1", "from a, edited on b")]).unwrap();

            let on_a = open(d.path(), &key, A, 4).state();
            let on_b = open(d.path(), &key, B, 4).state();
            assert_eq!(on_a, on_b);
            assert_eq!(titles(&on_a), vec!["from a, edited on b", "from b"]);
        }
    }

    #[test]
    fn concurrent_edits_of_a_note_give_both_computers_the_same_conflict_copy() {
        let d = tempfile::tempdir().unwrap();
        open(d.path(), &None, A, 0).put_notes(1, &[note("n", "draft")]).unwrap();

        // Both have the vault open, and neither sees what the other writes.
        let mut a = open(d.path(), &None, A, 2);
        let mut b = open(d.path(), &None, B, 2);
        a.put_notes(3, &[note("n", "edited on a")]).unwrap();
        b.put_notes(3, &[note("n", "edited on b")]).unwrap();

        let on_a = open(d.path(), &None, A, 4).state();
        let on_b = open(d.path(), &None, B, 4).state();
        assert_eq!(on_a, on_b);
        assert_eq!(on_a.notes.len(), 2);
        let copy = on_a.notes.iter().find(|n| n.title.ends_with(" (conflict)")).unwrap();
        let kept = on_a.notes.iter().find(|n| n.id == "n").unwrap();
        assert_ne!(copy.id, "n");
        let mut both = vec![copy.title.trim_end_matches(" (conflict)"), kept.title.as_str()];
        both.sort();
        assert_eq!(both, vec!["edited on a", "edited on b"]);

        // Editing the copy makes it a note of its own, still the only copy.
        let mut a = open(d.path(), &None, A, 5);
        let mut reworked = copy.clone();
        reworked.title = "the copy, reworked".into();
        a.put_notes(6, &[reworked]).unwrap();
        let after = open(d.path(), &None, B, 7).state();
        assert_eq!(after.notes.len(), 2);
        assert!(titles(&after).contains(&"the copy, reworked".to_string()));
    }

    #[test]
    fn purging_a_note_keeps_its_conflict_copy() {
        let d = tempfile::tempdir().unwrap();
        open(d.path(), &None, A, 0).put_notes(1, &[note("n", "draft")]).unwrap();
        let mut a = open(d.path(), &None, A, 2);
        let mut b = open(d.path(), &None, B, 2);
        a.put_notes(3, &[note("n", "edited on a")]).unwrap();
        b.put_notes(3, &[note("n", "edited on b")]).unwrap();

        let mut a = open(d.path(), &None, A, 4);
        let copy = a.state().notes.into_iter().find(|n| n.id != "n").unwrap();
        a.purge_notes(5, &["n".to_string()]).unwrap();
        assert_eq!(a.state().notes, vec![copy.clone()]);
        a.close(6).unwrap();
        assert_eq!(open(d.path(), &None, B, 7).state().notes, vec![copy]);
    }

    #[test]
    fn history_lists_a_notes_older_revisions_and_reads_one() {
        for key in both() {
            let d = tempfile::tempdir().unwrap();
            let mut a = open(d.path(), &key, A, 0);
            a.put_notes(100, &[note("n", "first")]).unwrap();
            a.put_notes(200, &[note("n", "second")]).unwrap();
            let mut b = open(d.path(), &key, B, 250);
            b.put_notes(300, &[note("n", "third")]).unwrap();

            let store = open(d.path(), &key, A, 400);
            let versions = store.versions("n");
            let listed: Vec<(&str, i64, &str, u64)> = versions
                .iter()
                .map(|v| (v.title.as_str(), v.at, v.device.as_str(), v.size))
                .collect();
            let computer_a = format!("Computer {A}");
            assert_eq!(
                listed,
                vec![
                    ("second", 200, computer_a.as_str(), "body of second".len() as u64),
                    ("first", 100, computer_a.as_str(), "body of first".len() as u64),
                ]
            );
            assert_eq!(store.version("n", &versions[1].rev).unwrap(), note("n", "first"));
            assert_eq!(store.version("n", "999-nobody").unwrap_err().code, Code::Missing);
            assert!(store.versions("no such note").is_empty());
        }
    }

    #[test]
    fn a_purge_is_final_and_takes_the_history_with_it() {
        let d = tempfile::tempdir().unwrap();
        let mut store = open(d.path(), &None, A, 0);
        store.put_notes(1, &[note("n", "secret plan"), note("m", "kept")]).unwrap();
        store.put_notes(2, &[note("n", "secret plan, revised")]).unwrap();
        store.purge_notes(3, &["n".to_string()]).unwrap();
        assert!(store.versions("n").is_empty());
        assert_eq!(store.version("n", &format!("2-{A}")).unwrap_err().code, Code::Missing);

        // A write that was still on its way does not bring it back.
        store.put_notes(4, &[note("n", "secret plan, again")]).unwrap();
        assert_eq!(titles(&store.state()), vec!["kept"]);

        store.close(5).unwrap();
        assert!(!contains(&log_bytes(d.path(), A), b"secret plan"));
        assert_eq!(titles(&open(d.path(), &None, B, 6).state()), vec!["kept"]);
    }

    #[test]
    fn removing_a_folder_removes_it_for_every_computer() {
        let d = tempfile::tempdir().unwrap();
        let folder = |id: &str| Folder {
            id: id.into(),
            name: id.to_uppercase(),
            ..Folder::default()
        };
        let mut a = open(d.path(), &None, A, 0);
        a.put_folders(1, &[folder("f"), folder("g")]).unwrap();
        a.remove_folders(2, &["f".to_string()]).unwrap();
        assert_eq!(open(d.path(), &None, B, 3).state().folders, vec![folder("g")]);
    }

    #[test]
    fn a_trashed_note_is_purged_after_thirty_days_and_not_before() {
        let d = tempfile::tempdir().unwrap();
        let trashed_at = 1_000;
        let mut store = open(d.path(), &None, A, 0);
        let trashed = Note {
            deleted: Some(trashed_at),
            ..note("n", "in the trash")
        };
        store.put_notes(trashed_at, &[trashed, note("m", "alive")]).unwrap();

        let before = open(d.path(), &None, A, trashed_at + TRASH_MS - 1);
        assert_eq!(titles(&before.state()), vec!["alive", "in the trash"]);

        let after = open(d.path(), &None, A, trashed_at + TRASH_MS);
        assert_eq!(titles(&after.state()), vec!["alive"]);
        after.close(trashed_at + TRASH_MS).unwrap();
        assert!(!contains(&log_bytes(d.path(), A), b"in the trash"));
        // The purge is in the log: no clock has to agree for it to hold.
        assert_eq!(titles(&open(d.path(), &None, B, 0).state()), vec!["alive"]);
    }

    #[test]
    fn compacting_keeps_every_head_and_the_history_it_must() {
        const MIN: i64 = 60 * 1000;
        let start = 100 * DAY_MS;
        for key in both() {
            let d = tempfile::tempdir().unwrap();
            let mut store = open(d.path(), &key, A, 0);
            // History older than thirty days.
            store.put_notes(start - 31 * DAY_MS, &[note("n", "v0 ancient")]).unwrap();
            // Kept: the first the history still reaches.
            store.put_notes(start, &[note("n", "v1 kept")]).unwrap();
            // Dropped: less than ten minutes after a kept one.
            store.put_notes(start + 5 * MIN, &[note("n", "v2 close")]).unwrap();
            store.put_notes(start + 9 * MIN, &[note("n", "v3 close")]).unwrap();
            // Kept: ten minutes after it or more.
            store.put_notes(start + 13 * MIN, &[note("n", "v4 kept")]).unwrap();
            store.put_notes(start + 25 * MIN, &[note("n", "v5 head")]).unwrap();
            let folder = |name: &str| Folder {
                id: "f".into(),
                name: name.into(),
                ..Folder::default()
            };
            store.put_folders(start, &[folder("Old name")]).unwrap();
            store.put_folders(start + MIN, &[folder("New name")]).unwrap();
            store.put_notes(start + MIN, &[note("m", "another note")]).unwrap();
            let before = store.state();
            let size = log_bytes(d.path(), A).len();
            store.close(start + 30 * MIN).unwrap();

            assert!(log_bytes(d.path(), A).len() < size);
            let store = open(d.path(), &key, A, start + 31 * MIN);
            assert_eq!(store.state(), before);
            let history: Vec<String> = store.versions("n").into_iter().map(|v| v.title).collect();
            assert_eq!(history, vec!["v4 kept", "v1 kept"]);

            // Nothing left to drop: closing again leaves the file as it is.
            let compacted = log_bytes(d.path(), A);
            store.close(start + 32 * MIN).unwrap();
            assert_eq!(log_bytes(d.path(), A), compacted);
            if key.is_none() {
                assert!(!contains(&compacted, b"Old name"));
                assert!(!contains(&compacted, b"v0 ancient"));
            }
        }
    }

    #[test]
    fn compacting_keeps_what_another_computer_built_on_and_both_sides_of_a_conflict() {
        let d = tempfile::tempdir().unwrap();
        let mut a = open(d.path(), &None, A, 0);
        a.put_notes(1, &[note("n", "draft")]).unwrap();
        a.put_notes(2, &[note("n", "what b saw")]).unwrap();
        // b edits from what it saw while a goes on: a conflict.
        let mut b = open(d.path(), &None, B, 3);
        a.put_notes(4, &[note("n", "a went on")]).unwrap();
        a.put_notes(5, &[note("n", "a went on again")]).unwrap();
        b.put_notes(6, &[note("n", "b went its way")]).unwrap();
        b.close(7).unwrap();

        let before = open(d.path(), &None, A, 8);
        let state = before.state();
        assert_eq!(state.notes.len(), 2);
        before.close(9).unwrap();
        let raw = log_bytes(d.path(), A);
        assert!(contains(&raw, b"what b saw"));
        assert!(!contains(&raw, br#""a went on""#));
        assert_eq!(open(d.path(), &None, A, 10).state(), state);
        assert_eq!(open(d.path(), &None, B, 10).state(), state);
    }

    #[test]
    fn a_clock_is_never_used_twice_even_when_its_revision_was_compacted_away() {
        let d = tempfile::tempdir().unwrap();
        let mut a = open(d.path(), &None, A, 0);
        a.put_notes(1, &[note("n", "from a")]).unwrap();
        // b purges the note having seen only its first revision, so its clocks
        // stay far below the ones a goes on to use.
        let mut b = open(d.path(), &None, B, 2);
        for n in 0..8 {
            a.put_notes(3 + n, &[note("n", &format!("from a, revision {n}"))]).unwrap();
        }
        let used = a.clock;
        b.purge_notes(20, &["n".to_string()]).unwrap();
        assert!(b.clock < used);

        // a learns of the purge and compacts: every revision it wrote goes.
        open(d.path(), &None, A, 21).close(21).unwrap();
        assert!(!contains(&log_bytes(d.path(), A), b"from a"));

        let mut a = open(d.path(), &None, A, 22);
        a.put_notes(23, &[note("m", "next")]).unwrap();
        let next = a.revs.last().unwrap().frame.clock;
        assert!(next > used, "{next} must be above {used}");
    }

    #[test]
    fn an_attachment_round_trips_and_its_file_holds_no_plaintext() {
        let bytes = b"\x89PNG not really, but the bytes of a picture of Mendoza".to_vec();
        for key in both() {
            let d = tempfile::tempdir().unwrap();
            let mut store = open(d.path(), &key, A, 0);
            let added = store.add_attachment(5, "photo.png", "image/png", &bytes).unwrap();
            assert_eq!((added.size, added.created), (bytes.len() as u64, 5));
            assert_eq!(store.state().attachments, vec![added.clone()]);

            let store = open(d.path(), &key, B, 6);
            assert_eq!(store.attachment(&added.id).unwrap(), (added.clone(), bytes.clone()));

            let raw = fs::read(d.path().join(BLOB_DIR).join(&added.id)).unwrap();
            assert_eq!(contains(&raw, b"Mendoza"), key.is_none());
            if let Some(key) = &key {
                // Its id is bound to it: it does not open as another attachment.
                assert!(crypto::open(key, added.id.as_bytes(), &raw).is_ok());
                assert!(crypto::open(key, new_id().as_bytes(), &raw).is_err());
            }
        }
    }

    #[test]
    fn an_attachment_over_fifty_megabytes_is_refused() {
        let d = tempfile::tempdir().unwrap();
        let mut store = open(d.path(), &None, A, 0);
        let err = store
            .add_attachment(1, "film.mov", "video/quicktime", &vec![0u8; MAX_BLOB + 1])
            .unwrap_err();
        assert_eq!(err.code, Code::Invalid);
        assert!(err.message.contains("50 MB"));
        assert!(!d.path().join(BLOB_DIR).exists());
    }

    #[test]
    fn an_attachment_id_never_leads_outside_the_blobs_folder() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("vault.json"), b"not an attachment").unwrap();
        let mut store = open(d.path(), &None, A, 0);
        // A record another computer's log could carry.
        store
            .write(1, vec![(BLOB, "../vault.json".to_string(), json!({ "name": "x", "mime": "text/plain" }))])
            .unwrap();
        assert_eq!(store.attachment("../vault.json").unwrap_err().code, Code::Missing);
        assert_eq!(store.attachment(&new_id()).unwrap_err().code, Code::Missing);
    }

    #[test]
    fn recoding_seals_and_unseals_every_log_and_blob() {
        let d = tempfile::tempdir().unwrap();
        let mut a = open(d.path(), &None, A, 0);
        a.put_notes(1, &[note("n1", "written on a")]).unwrap();
        open(d.path(), &None, B, 2).put_notes(3, &[note("n2", "written on b")]).unwrap();
        let mut a = open(d.path(), &None, A, 4);
        let blob = a.add_attachment(5, "a.txt", "text/plain", b"attached words").unwrap();
        let state = a.state();
        let blob_file = d.path().join(BLOB_DIR).join(&blob.id);

        let key = Some(random_key());
        a.recode(key.clone(), || Ok(())).unwrap();
        for who in [A, B] {
            let raw = log_bytes(d.path(), who);
            assert!(!contains(&raw, b"written on"));
        }
        assert!(!contains(&fs::read(&blob_file).unwrap(), b"attached words"));
        // The open store goes on writing under the new key.
        a.put_notes(6, &[note("n3", "after the change")]).unwrap();
        let sealed = open(d.path(), &key, B, 7);
        assert_eq!(sealed.state().notes.len(), 3);
        assert_eq!(sealed.attachment(&blob.id).unwrap().1, b"attached words");

        let mut b = sealed;
        b.recode(None, || Ok(())).unwrap();
        assert!(contains(&log_bytes(d.path(), A), b"written on a"));
        assert_eq!(fs::read(&blob_file).unwrap(), b"attached words");
        let plain = open(d.path(), &None, A, 8).state();
        assert_eq!(plain.folders, state.folders);
        assert_eq!(plain.notes.len(), 3);
        // No rewritten file is left waiting.
        for folder in [LOG_DIR, BLOB_DIR] {
            for path in files_in(&d.path().join(folder)).unwrap() {
                assert!(!path.to_string_lossy().ends_with("-next"), "{path:?}");
            }
        }
    }

    #[test]
    fn recoding_keeps_what_another_computer_wrote_since_the_vault_was_opened() {
        let d = tempfile::tempdir().unwrap();
        let mut a = open(d.path(), &None, A, 0);
        a.put_notes(1, &[note("n1", "written on a")]).unwrap();
        let mut b = open(d.path(), &None, B, 2);
        b.put_notes(3, &[note("n2", "written on b")]).unwrap();
        // a opened before b wrote this, and never read it.
        let mut a = open(d.path(), &None, A, 4);
        b.put_notes(5, &[note("n3", "written on b later")]).unwrap();

        let key = Some(random_key());
        a.recode(key.clone(), || Ok(())).unwrap();
        assert!(!contains(&log_bytes(d.path(), B), b"written on b"));
        assert_eq!(
            titles(&open(d.path(), &key, A, 6).state()),
            vec!["written on a", "written on b", "written on b later"]
        );
    }

    #[test]
    fn a_change_of_protection_that_did_not_commit_changes_nothing() {
        let d = tempfile::tempdir().unwrap();
        let mut a = open(d.path(), &None, A, 0);
        a.put_notes(1, &[note("n", "still readable")]).unwrap();
        let before = log_bytes(d.path(), A);

        let failed = a.recode(Some(random_key()), || Err(CoreError::invalid("no")));
        assert!(failed.is_err());
        assert_eq!(log_bytes(d.path(), A), before);
        assert!(!a.is_protected());

        // The next open clears what the attempt left behind.
        let again = open(d.path(), &None, A, 2);
        assert_eq!(titles(&again.state()), vec!["still readable"]);
        assert_eq!(files_in(&d.path().join(LOG_DIR)).unwrap().len(), 1);
    }

    #[test]
    fn a_change_of_protection_that_committed_is_finished_at_the_next_open() {
        let d = tempfile::tempdir().unwrap();
        let mut a = open(d.path(), &None, A, 0);
        a.put_notes(1, &[note("n", "to be sealed")]).unwrap();
        // The app dies right after `vault.json` is written: the new files are
        // still beside the old ones.
        let key = Some(random_key());
        let logs = d.path().join(LOG_DIR);
        let mut waiting = vec![];
        let _ = a.recode(key.clone(), || {
            waiting = files_in(&logs).unwrap();
            Err(CoreError::invalid("the app stops here"))
        });
        assert_eq!(waiting.len(), 2);

        let sealed = open(d.path(), &key, A, 2);
        assert_eq!(titles(&sealed.state()), vec!["to be sealed"]);
        assert!(!contains(&log_bytes(d.path(), A), b"to be sealed"));
        assert_eq!(files_in(&logs).unwrap().len(), 1);
    }

    #[test]
    fn a_vault_said_to_have_no_password_whose_logs_are_sealed_is_refused() {
        // Someone swapped `vault.json` for one that says "no password".
        let d = tempfile::tempdir().unwrap();
        let sealed = Some(random_key());
        open(d.path(), &sealed, B, 0).put_notes(1, &[note("n", "secret")]).unwrap();
        let before = log_bytes(d.path(), B);
        // This computer has no log of its own there: the other one's is enough.
        let err = Store::open(d.path(), VAULT, None, device(A), 2).err().unwrap();
        assert_eq!(err.code, Code::Damaged);
        assert!(err.message.contains("disagree"));
        assert_eq!(log_bytes(d.path(), B), before);
        assert_eq!(files_in(&d.path().join(LOG_DIR)).unwrap().len(), 1);
        assert_eq!(titles(&open(d.path(), &sealed, A, 3).state()), vec!["secret"]);
    }

    #[test]
    fn a_long_session_compacts_its_log_and_its_memory() {
        const MIN: i64 = 60 * 1000;
        for key in both() {
            let d = tempfile::tempdir().unwrap();
            let mut store = open(d.path(), &key, A, 0);
            store.compact_after = 5_000;
            let mut largest = 0;
            // A note saved every minute for six hours.
            for minute in 0..360 {
                let body = format!("{} at minute {minute}", "words ".repeat(50));
                let saved = Note {
                    body,
                    ..note("n", "long")
                };
                store.put_notes(minute * MIN, &[saved]).unwrap();
                largest = largest.max(store.own_len);
            }
            // 360 revisions of some 500 bytes were written (180 KB, and twice
            // that sealed, where each is padded to a kilobyte); neither the
            // file nor the memory ever held them all.
            let most = if key.is_some() { 120_000 } else { 60_000 };
            assert!(largest < most, "the log reached {largest} bytes");
            assert_eq!(store.own_len, log_bytes(d.path(), A).len() as u64);
            assert!(store.revs.len() < 100, "{} revisions in memory", store.revs.len());
            assert!(store.state().notes[0].body.ends_with("minute 359"));
            // What stays is the history the rules keep: one revision per ten minutes.
            let history = store.versions("n");
            let ats: Vec<i64> = history.iter().map(|v| v.at / MIN).collect();
            assert!((35..=80).contains(&history.len()), "{} versions: {ats:?}", history.len());
            let spaced = ats.windows(2).filter(|pair| pair[0] - pair[1] >= 10).count();
            assert!(spaced >= 30, "{ats:?}");
            assert_eq!(ats.last(), Some(&0));

            // Saves after a compaction land where the next open finds them.
            store.put_notes(361 * MIN, &[note("m", "after")]).unwrap();
            let state = store.state();
            assert_eq!(open(d.path(), &key, A, 362 * MIN).state(), state);
        }
    }

    #[test]
    fn a_short_session_only_appends() {
        let d = tempfile::tempdir().unwrap();
        let mut store = open(d.path(), &None, A, 0);
        let mut before = vec![];
        for n in 0..50 {
            store.put_notes(n, &[note("n", &format!("revision {n}"))]).unwrap();
            let now = log_bytes(d.path(), A);
            assert!(now.starts_with(&before));
            before = now;
        }
        assert_eq!(store.versions("n").len(), 49);
    }

    fn linking(id: &str, blob: &str) -> Note {
        Note {
            body: format!("see ![scan]({BLOB_LINK}{blob}) here"),
            ..note(id, id)
        }
    }

    #[test]
    fn an_attachment_no_note_refers_to_goes_after_thirty_days_and_not_before() {
        let later = UNUSED_BLOB_MS + 100;
        for key in both() {
            let d = tempfile::tempdir().unwrap();
            let mut store = open(d.path(), &key, A, 0);
            let add = |store: &mut Store, at: i64, name: &str| {
                store.add_attachment(at, name, "text/plain", name.as_bytes()).unwrap().id
            };
            let in_head = add(&mut store, 0, "in a note");
            let in_trash = add(&mut store, 0, "in a trashed note");
            let in_history = add(&mut store, 0, "in a kept revision");
            let in_dropped = add(&mut store, 0, "in a dropped revision");
            let unused = add(&mut store, 0, "never linked");
            let young = add(&mut store, later - 5, "added just now");
            let trashed = Note {
                deleted: Some(later - 5),
                ..linking("t", &in_trash)
            };
            store.put_notes(later - 3, &[linking("h", &in_history), note("d", "no link yet")]).unwrap();
            store.put_notes(later - 2, &[linking("n", &in_head), trashed, linking("d", &in_dropped)]).unwrap();
            // Rewritten at once: the revision of "d" with the link comes too
            // soon after its first to be kept; the first of "h" is history.
            store.put_notes(later - 1, &[note("d", "no link"), note("h", "no link")]).unwrap();
            let file = |id: &str| d.path().join(BLOB_DIR).join(id);

            // Before the thirty days nothing goes.
            let store = open(d.path(), &key, A, UNUSED_BLOB_MS - 1);
            assert_eq!(store.state().attachments.len(), 6);
            store.close(UNUSED_BLOB_MS - 1).unwrap();
            assert!(file(&unused).exists() && file(&in_dropped).exists());

            let store = open(d.path(), &key, A, later);
            store.close(later).unwrap();
            let mut left: Vec<String> =
                open(d.path(), &key, B, later).state().attachments.into_iter().map(|a| a.id).collect();
            left.sort();
            let mut expected = vec![in_head.clone(), in_trash.clone(), in_history.clone(), young.clone()];
            expected.sort();
            assert_eq!(left, expected);
            for kept in &expected {
                assert!(file(kept).exists());
            }
            assert!(!file(&unused).exists() && !file(&in_dropped).exists());
        }
    }

    #[test]
    fn what_another_computer_writes_is_merged_while_the_vault_is_open() {
        for key in both() {
            let d = tempfile::tempdir().unwrap();
            let folder = |name: &str| Folder {
                id: name.to_lowercase(),
                name: name.into(),
                ..Folder::default()
            };
            let mut a = open(d.path(), &key, A, 0);
            a.put_notes(1, &[note("n1", "one"), note("n2", "two"), note("n3", "three")]).unwrap();
            a.put_folders(1, &[folder("Kept"), folder("Gone")]).unwrap();
            assert_eq!(a.refresh().unwrap(), Changes::default());

            let mut b = open(d.path(), &key, B, 2);
            let settings = VaultSettings {
                inbox: Some("kept".into()),
                ..VaultSettings::default()
            };
            b.put_notes(3, &[note("n1", "one, edited on b"), note("n4", "four")]).unwrap();
            b.purge_notes(3, &["n2".to_string()]).unwrap();
            b.remove_folders(3, &["gone".to_string()]).unwrap();
            b.put_folders(3, &[folder("New")]).unwrap();
            b.put_settings(3, &settings).unwrap();
            let blob = b.add_attachment(3, "a.txt", "text/plain", b"words").unwrap();

            let changes = a.refresh().unwrap();
            assert_eq!(changes.notes, vec![note("n1", "one, edited on b"), note("n4", "four")]);
            assert_eq!(changes.folders, vec![folder("New")]);
            assert_eq!(changes.attachments, vec![blob.clone()]);
            assert_eq!(changes.settings, Some(settings));
            assert_eq!(changes.purged_notes, vec!["n2"]);
            assert_eq!(changes.removed_folders, vec!["gone"]);
            assert_eq!(a.state(), open(d.path(), &key, B, 4).state());
            assert_eq!(a.attachment(&blob.id).unwrap().1, b"words");

            // Nothing new: nothing to say.
            assert!(a.refresh().unwrap().is_empty());
            // What a writes next is made from what b wrote: no conflict.
            a.put_notes(5, &[note("n1", "one, edited on a after b")]).unwrap();
            assert_eq!(open(d.path(), &key, B, 6).state().notes.len(), 3);
        }
    }

    #[test]
    fn an_edit_made_without_seeing_the_others_arrives_as_a_conflict_copy() {
        let d = tempfile::tempdir().unwrap();
        let mut a = open(d.path(), &None, A, 0);
        a.put_notes(1, &[note("n", "draft")]).unwrap();
        let mut b = open(d.path(), &None, B, 2);
        a.put_notes(3, &[note("n", "edited on a")]).unwrap();
        b.put_notes(3, &[note("n", "edited on b")]).unwrap();

        let changes = a.refresh().unwrap();
        let mut titles: Vec<&str> = changes.notes.iter().map(|n| n.title.as_str()).collect();
        titles.sort();
        assert_eq!(titles, vec!["edited on a (conflict)", "edited on b"]);
        assert!(changes.purged_notes.is_empty());
        assert_eq!(a.state(), open(d.path(), &None, B, 4).state());
    }

    #[test]
    fn a_log_still_arriving_is_tried_again_and_never_taken_for_damage() {
        for key in both() {
            let d = tempfile::tempdir().unwrap();
            let mut a = open(d.path(), &key, A, 0);
            a.put_notes(1, &[note("n0", "zero")]).unwrap();
            let mut b = open(d.path(), &key, B, 2);
            b.put_notes(3, &[note("n1", "one")]).unwrap();
            assert_eq!(a.refresh().unwrap().notes.len(), 1);
            let path = d.path().join(LOG_DIR).join(format!("{B}.wnl"));
            let first = log_bytes(d.path(), B);
            b.put_notes(4, &[note("n2", "two")]).unwrap();
            let whole = log_bytes(d.path(), B);

            // The sync service has written part of the new frame, then a
            // shorter piece of the file than was already read.
            for arriving in [&whole[..whole.len() - 9], &first[..first.len() - 9], &whole[..30]] {
                fs::write(&path, arriving).unwrap();
                assert!(a.refresh().unwrap().is_empty());
                assert_eq!(titles(&a.state()), vec!["one", "zero"]);
            }
            assert_eq!(fs::read(&path).unwrap(), &whole[..30]);

            fs::write(&path, &whole).unwrap();
            assert_eq!(a.refresh().unwrap().notes, vec![note("n2", "two")]);

            // Its computer compacts it: a rewritten log that reads to its end is believed.
            b.put_notes(5, &[note("n2", "two, revised")]).unwrap();
            b.put_notes(6, &[note("n2", "two, revised again")]).unwrap();
            assert_eq!(a.refresh().unwrap().notes.len(), 1);
            b.close(7).unwrap();
            // One revision more, not two; sealed, each is padded to a kilobyte.
            let one = 400 + if key.is_some() { log::BUCKET } else { 0 };
            assert!(log_bytes(d.path(), B).len() < whole.len() + one);
            assert!(a.refresh().unwrap().is_empty());
            // Only the first of its older revisions is history now.
            assert_eq!(a.versions("n2").len(), 1);
            assert_eq!(a.state(), open(d.path(), &key, B, 8).state());
        }
    }

    #[test]
    fn a_record_without_a_usable_id_is_refused() {
        let d = tempfile::tempdir().unwrap();
        let mut store = open(d.path(), &None, A, 0);
        assert_eq!(store.put_notes(1, &[note("", "no id")]).unwrap_err().code, Code::Invalid);
        assert_eq!(store.put_notes(1, &[note("a\nb", "odd id")]).unwrap_err().code, Code::Invalid);
        assert!(!d.path().join(LOG_DIR).exists());
    }

    #[test]
    fn a_description_rewritten_elsewhere_is_harmless_or_ends_the_session() {
        use crate::vault_json::{self, Description};
        let d = tempfile::tempdir().unwrap();
        let mut description = Description {
            format: vault_json::FORMAT,
            id: VAULT.into(),
            name: "Work".into(),
            color: Default::default(),
            icon: None,
            created: 0,
            protected: false,
            kdf: None,
            slots: None,
        };
        vault_json::write(d.path(), &description).unwrap();
        let mut store = open(d.path(), &None, A, 0);
        assert_eq!(store.redescribed(), Redescribed::No);

        // Another computer renames the vault: told once, and saving goes on.
        description.name = "Office".into();
        vault_json::write(d.path(), &description).unwrap();
        assert_eq!(store.redescribed(), Redescribed::Harmlessly(description.clone()));
        assert_eq!(store.redescribed(), Redescribed::No);
        store.put_notes(1, &[note("n1", "one")]).unwrap();

        // It gives the vault a password: this session, which has no key, is over.
        description.protected = true;
        vault_json::write(d.path(), &description).unwrap();
        assert_eq!(store.redescribed(), Redescribed::Wrongly);
        assert_eq!(store.redescribed(), Redescribed::Wrongly);
        assert_eq!(store.put_notes(2, &[note("n2", "two")]).unwrap_err().code, Code::Io);
        // And so is one opened as another vault than the folder now holds.
        description.protected = false;
        description.id = "another vault".into();
        vault_json::write(d.path(), &description).unwrap();
        assert_eq!(store.redescribed(), Redescribed::Wrongly);
        // A description that is not there for a moment is no verdict.
        fs::remove_file(d.path().join(vault_json::FILE)).unwrap();
        assert_eq!(store.redescribed(), Redescribed::No);
    }

    /// Where each frame of a log's bytes ends.
    fn frame_ends(bytes: &[u8]) -> Vec<usize> {
        let mut at = bytes.iter().position(|b| *b == b'\n').unwrap() + 1;
        let mut ends = vec![];
        while at + 4 <= bytes.len() {
            at += 4 + u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap()) as usize;
            ends.push(at);
        }
        ends
    }

    #[test]
    fn frames_from_before_a_compaction_do_not_read_in_the_log_it_left() {
        let key = Some(random_key());
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join(LOG_DIR).join(format!("{A}.wnl"));
        let mut store = open(d.path(), &key, A, 0);
        store.put_notes(1, &[note("n", "as first written")]).unwrap();
        store.put_notes(2, &[note("n", "with the mistake")]).unwrap();
        store.put_notes(3, &[note("n", "corrected")]).unwrap();
        store.put_notes(4, &[note("m", "written after the correction")]).unwrap();
        let before = log_bytes(d.path(), A);
        store.close(5).unwrap();
        let after = log_bytes(d.path(), A);
        let (old, new) = (frame_ends(&before), frame_ends(&after));
        assert_eq!((old.len(), new.len()), (5, 4));

        // The new file, with the frame at its third place taken from the old one.
        let mut spliced = after[..new[1]].to_vec();
        spliced.extend_from_slice(&before[old[1]..old[2]]);
        spliced.extend_from_slice(&after[new[2]..new[3]]);
        fs::write(&path, &spliced).unwrap();
        let state = open(d.path(), &key, A, 6).state();
        assert!(!titles(&state).contains(&"with the mistake".to_string()), "{:?}", titles(&state));
    }

    #[test]
    fn a_log_cut_back_while_the_vault_is_open_is_merged_with_a_warning() {
        let key = Some(random_key());
        let d = tempfile::tempdir().unwrap();
        let mut b = open(d.path(), &key, B, 0);
        b.put_notes(1, &[note("n1", "one")]).unwrap();
        let early = log_bytes(d.path(), B);
        b.put_notes(2, &[note("n2", "two")]).unwrap();
        let mut a = open(d.path(), &key, A, 3);
        assert_eq!(a.marks().get(B), Some(&3));

        fs::write(d.path().join(LOG_DIR).join(format!("{B}.wnl")), &early).unwrap();
        let changes = a.refresh().unwrap();
        assert_eq!(changes.purged_notes, vec!["n2"]);
        assert_eq!(changes.warnings.len(), 1);
        assert!(changes.warnings[0].contains(&format!("Computer {B}")), "{}", changes.warnings[0]);
        // B's own compaction, which keeps its last clock, is no such thing.
        let mut b = open(d.path(), &key, B, 4);
        for (now, title) in [(5, "three"), (6, "four"), (7, "five")] {
            b.put_notes(now, &[note("n1", title)]).unwrap();
        }
        assert!(a.refresh().unwrap().warnings.is_empty());
        b.close(8).unwrap();
        assert!(a.refresh().unwrap().warnings.is_empty());
    }

    #[test]
    fn a_save_made_from_a_revision_written_over_since_keeps_both() {
        let saved_from = |merge_first: bool, stale: bool| -> (Vec<String>, Saved) {
            let key = Some(random_key());
            let d = tempfile::tempdir().unwrap();
            let mut a = open(d.path(), &key, A, 0);
            a.put_notes(1, &[note("n", "draft")]).unwrap();
            // The page on A shows the draft, at this revision, and the person starts typing.
            let shown = a.state().revs["n"].clone();
            let mut b = open(d.path(), &key, B, 2);
            b.put_notes(2, &[note("n", "edited on B")]).unwrap();
            if merge_first {
                // B's log arrives, and is merged, before A's page saves.
                a.refresh().unwrap();
            }
            let from = if stale { shown } else { a.state().revs["n"].clone() };
            let edit = note("n", "edited on A");
            let saved = a.put_edits(3, [(&edit, Some(from.as_str()))]).unwrap();
            a.refresh().unwrap();
            (titles(&a.state()), saved)
        };

        // Typed from the draft and saved after B's edit was merged: B's edit is not written over.
        let (state, saved) = saved_from(true, true);
        assert_eq!(state, vec!["edited on A", "edited on B (conflict)"]);
        assert_eq!(saved.conflicts.len(), 1);
        assert_eq!(saved.conflicts[0].title, "edited on B (conflict)");
        assert!(saved.revs["n"].ends_with(&format!("-{A}")), "{}", saved.revs["n"]);

        // The person saw B's edit and typed over it: no copy.
        let (state, saved) = saved_from(true, false);
        assert_eq!(state, vec!["edited on A"]);
        assert!(saved.conflicts.is_empty());

        // B's log arrives after the save: the copy is made by the merge, as before.
        let (state, saved) = saved_from(false, true);
        assert_eq!(state.len(), 2);
        assert!(saved.conflicts.is_empty());
    }

    #[test]
    fn a_save_without_a_revision_is_made_from_the_note_as_it_is() {
        let d = tempfile::tempdir().unwrap();
        let mut store = open(d.path(), &None, A, 0);
        let first = note("n", "one");
        let saved = store.put_edits(1, [(&first, None)]).unwrap();
        assert_eq!(saved.revs["n"], store.state().revs["n"]);
        // Saved again unchanged: nothing is written, and the revision is the same.
        assert_eq!(store.put_edits(2, [(&first, None)]).unwrap(), saved);
        let second = note("n", "two");
        let err = store.put_edits(3, [(&second, Some("not a revision"))]).unwrap_err();
        assert_eq!(err.code, Code::Invalid);
        assert_eq!(titles(&store.state()), vec!["one"]);
    }
}
