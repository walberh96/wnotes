//! Folding every log's revisions into the vault's state. Pure: the same
//! revisions give the same state in whatever order the logs are read.

use std::collections::{BTreeMap, HashMap, HashSet};

use crate::log::Frame;
use crate::model::{Attachment, Folder, Note, VaultState};

pub const NOTE: &str = "note";
pub const FOLDER: &str = "folder";
pub const BLOB: &str = "blob";
pub const SETTINGS: &str = "settings";
pub const PURGE: &str = "purge";
/// Not in the design's list: a computer's name, so history can say who wrote
/// a revision. One record per device, its id the device's.
pub const DEVICE: &str = "device";

/// The one settings record's id.
pub const SETTINGS_ID: &str = "settings";

/// A frame and the log it was read from.
#[derive(Debug, Clone, PartialEq)]
pub struct Rev {
    pub device: String,
    pub frame: Frame,
}

impl Rev {
    /// What orders revisions and names one: unique, since a device never
    /// writes the same clock twice.
    pub fn stamp(&self) -> (u64, &str) {
        (self.frame.clock, self.device.as_str())
    }

    /// The stamp as the page is given it, and gives it back.
    pub fn name(&self) -> String {
        format!("{}-{}", self.frame.clock, self.device)
    }
}

/// A record's kind and id.
pub type RecordKey = (String, String);

pub fn key(kind: &str, id: &str) -> RecordKey {
    (kind.to_string(), id.to_string())
}

/// The record a frame speaks of. `None`: a kind this version does not know.
pub fn record_of(frame: &Frame) -> Option<RecordKey> {
    match frame.kind.as_str() {
        NOTE | FOLDER | BLOB | SETTINGS | DEVICE => Some(key(&frame.kind, &frame.id)),
        PURGE => Some(key(frame.data.get("of")?.as_str()?, &frame.id)),
        _ => None,
    }
}

/// Where each living record's highest revision is, and which records are gone.
#[derive(Debug, Default)]
pub struct Index {
    /// Positions in the revisions the index was built over.
    pub heads: BTreeMap<RecordKey, usize>,
    /// A purge is final whatever the clocks say: no revision brings a record back.
    pub purged: HashSet<RecordKey>,
}

impl Index {
    pub fn of(revs: &[Rev]) -> Self {
        let mut index = Self::default();
        for at in 0..revs.len() {
            index.add(revs, at);
        }
        index
    }

    /// Takes in `revs[at]`.
    pub fn add(&mut self, revs: &[Rev], at: usize) {
        let rev = &revs[at];
        let Some(record) = record_of(&rev.frame) else {
            return;
        };
        if rev.frame.kind == PURGE {
            self.heads.remove(&record);
            self.purged.insert(record);
        } else if !self.purged.contains(&record) {
            let higher = self
                .heads
                .get(&record)
                .map_or(true, |&head| revs[head].stamp() < rev.stamp());
            if higher {
                self.heads.insert(record, at);
            }
        }
    }
}

/// The frame names the record: a `data.id` that disagrees is not believed.
pub fn note_of(rev: &Rev) -> Option<Note> {
    let mut note: Note = serde_json::from_value(rev.frame.data.clone()).ok()?;
    note.id = rev.frame.id.clone();
    Some(note)
}

/// The same on every computer, because it is made only from the revision the
/// copy comes from.
fn conflict_id(note: &str, clock: u64, device: &str) -> String {
    let name = format!("{note}\n{clock}\n{device}");
    uuid::Uuid::new_v5(&uuid::Uuid::NAMESPACE_OID, name.as_bytes()).to_string()
}

/// `group` is every revision of one note. Its highest revision is the note;
/// each other revision nothing was made from (two computers edited without
/// seeing each other) becomes a `… (conflict)` note. A copy is left out once
/// a real record has its id, or it was purged.
pub fn conflict_copies(group: &[&Rev], index: &Index) -> Vec<Note> {
    let Some(head) = group.iter().map(|r| r.stamp()).max() else {
        return vec![];
    };
    let bases: HashSet<(u64, &str)> = group
        .iter()
        .filter_map(|r| r.frame.base.as_ref())
        .map(|(clock, device)| (*clock, device.as_str()))
        .collect();
    group
        .iter()
        .filter(|r| r.stamp() != head && !bases.contains(&r.stamp()))
        // The same content in a later revision is not a conflict: nothing is lost.
        .filter(|r| !group.iter().any(|o| o.stamp() > r.stamp() && o.frame.data == r.frame.data))
        .filter_map(|r| {
            let mut note = note_of(r)?;
            note.id = conflict_id(&r.frame.id, r.frame.clock, &r.device);
            note.title = format!("{} (conflict)", note.title);
            let record = key(NOTE, &note.id);
            (!index.purged.contains(&record) && !index.heads.contains_key(&record)).then_some(note)
        })
        .collect()
}

/// Every revision of one note, purged or not.
pub fn revisions_of<'a>(revs: &'a [Rev], note: &str) -> Vec<&'a Rev> {
    revs.iter()
        .filter(|r| r.frame.kind == NOTE && r.frame.id == note)
        .collect()
}

pub fn fold(revs: &[Rev], index: &Index) -> VaultState {
    let mut state = VaultState::default();
    for ((kind, id), &at) in &index.heads {
        let rev = &revs[at];
        let data = rev.frame.data.clone();
        match kind.as_str() {
            NOTE => {
                state.notes.extend(note_of(rev));
                state.revs.insert(id.clone(), rev.name());
            }
            FOLDER => state.folders.extend(
                serde_json::from_value(data).ok().map(|f| Folder { id: id.clone(), ..f }),
            ),
            BLOB => state.attachments.extend(
                serde_json::from_value(data).ok().map(|a| Attachment { id: id.clone(), ..a }),
            ),
            SETTINGS if id == SETTINGS_ID => {
                state.settings = serde_json::from_value(data).unwrap_or_default();
            }
            _ => {}
        }
    }

    let mut by_note: HashMap<&str, Vec<&Rev>> = HashMap::new();
    for rev in revs.iter().filter(|r| r.frame.kind == NOTE) {
        by_note.entry(&rev.frame.id).or_default().push(rev);
    }
    for (id, group) in by_note {
        if group.len() > 1 && !index.purged.contains(&key(NOTE, id)) {
            state.notes.extend(conflict_copies(&group, index));
        }
    }
    state.notes.sort_by(|a, b| a.id.cmp(&b.id));
    state
}

/// The name a computer gave itself, or its id when it never said.
pub fn device_name(revs: &[Rev], index: &Index, device: &str) -> String {
    index
        .heads
        .get(&key(DEVICE, device))
        .and_then(|&at| revs[at].frame.data.get("name")?.as_str().map(str::to_string))
        .unwrap_or_else(|| device.to_string())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use serde_json::{json, Value};

    pub fn rev(device: &str, clock: u64, kind: &str, id: &str, base: Option<(u64, &str)>, data: Value) -> Rev {
        Rev {
            device: device.into(),
            frame: Frame {
                t: clock as i64,
                clock,
                kind: kind.into(),
                id: id.into(),
                base: base.map(|(c, d)| (c, d.to_string())),
                data,
            },
        }
    }

    fn note(device: &str, clock: u64, id: &str, base: Option<(u64, &str)>, title: &str) -> Rev {
        rev(device, clock, NOTE, id, base, json!({ "id": id, "title": title, "body": format!("body of {title}") }))
    }

    fn folded(revs: &[Rev]) -> VaultState {
        fold(revs, &Index::of(revs))
    }

    fn titles(state: &VaultState) -> Vec<&str> {
        let mut titles: Vec<&str> = state.notes.iter().map(|n| n.title.as_str()).collect();
        titles.sort();
        titles
    }

    #[test]
    fn the_highest_clock_then_device_wins_for_every_kind_of_record() {
        let revs = vec![
            note("a", 1, "n", None, "first"),
            note("a", 2, "n", Some((1, "a")), "second"),
            rev("a", 3, FOLDER, "f", None, json!({ "name": "Old" })),
            rev("b", 3, FOLDER, "f", None, json!({ "name": "New" })),
            rev("a", 4, BLOB, "x", None, json!({ "name": "a.png", "mime": "image/png", "size": 3 })),
            rev("a", 5, SETTINGS, SETTINGS_ID, None, json!({ "sort": "title" })),
        ];
        let state = folded(&revs);
        assert_eq!(titles(&state), vec!["second"]);
        // Equal clocks: the higher device id.
        assert_eq!(state.folders[0].name, "New");
        assert_eq!(state.folders[0].id, "f");
        assert_eq!(state.attachments[0].id, "x");
        assert_eq!(state.settings.sort, crate::model::Sort::Title);
    }

    #[test]
    fn an_empty_vault_has_the_default_settings() {
        assert_eq!(folded(&[]), VaultState::default());
    }

    #[test]
    fn two_devices_logs_fold_to_the_same_state_in_either_order() {
        let a = vec![
            note("a", 1, "n1", None, "one"),
            rev("a", 2, FOLDER, "f", None, json!({ "name": "Work" })),
            note("a", 5, "n2", Some((4, "b")), "two, edited on a"),
            rev("a", 6, PURGE, "n3", None, json!({ "of": NOTE })),
        ];
        let b = vec![
            note("b", 2, "n1", Some((1, "a")), "one, edited on b"),
            note("b", 4, "n2", None, "two"),
            note("b", 9, "n3", None, "three"),
            note("b", 3, "n1", Some((1, "a")), "one, edited on b again"),
        ];
        let ab: Vec<Rev> = a.iter().chain(&b).cloned().collect();
        let ba: Vec<Rev> = b.iter().chain(&a).cloned().collect();
        let mut shuffled = ab.clone();
        shuffled.reverse();

        let state = folded(&ab);
        assert_eq!(state, folded(&ba));
        assert_eq!(state, folded(&shuffled));
        assert!(titles(&state).contains(&"two, edited on a"));
    }

    #[test]
    fn a_purge_is_final_whatever_the_clocks_say() {
        let revs = vec![
            rev("a", 2, PURGE, "n", None, json!({ "of": NOTE })),
            note("b", 9, "n", None, "written later elsewhere"),
            rev("a", 3, PURGE, "f", None, json!({ "of": FOLDER })),
            rev("b", 1, FOLDER, "f", None, json!({ "name": "Gone" })),
            rev("b", 4, NOTE, "f", None, json!({ "title": "a note that shares a folder's id" })),
        ];
        let state = folded(&revs);
        assert_eq!(titles(&state), vec!["a note that shares a folder's id"]);
        assert!(state.folders.is_empty());
    }

    #[test]
    fn concurrent_edits_give_every_device_the_same_conflict_copy() {
        let a = vec![
            note("a", 1, "n", None, "draft"),
            note("a", 2, "n", Some((1, "a")), "edited on a"),
        ];
        let b = vec![note("b", 2, "n", Some((1, "a")), "edited on b")];
        let on_a = folded(&a.iter().chain(&b).cloned().collect::<Vec<_>>());
        let on_b = folded(&b.iter().chain(&a).cloned().collect::<Vec<_>>());
        assert_eq!(on_a, on_b);

        // Equal clocks: device b is the higher, so a's edit is the copy.
        assert_eq!(titles(&on_a), vec!["edited on a (conflict)", "edited on b"]);
        let copy = on_a.notes.iter().find(|n| n.title.ends_with("(conflict)")).unwrap();
        assert_eq!(copy.body, "body of edited on a");
        assert_eq!(copy.id, conflict_id("n", 2, "a"));
        assert_ne!(copy.id, "n");
    }

    #[test]
    fn edits_made_one_on_top_of_the_other_are_not_a_conflict() {
        let revs = vec![
            note("a", 1, "n", None, "draft"),
            note("b", 2, "n", Some((1, "a")), "b saw a"),
            note("a", 3, "n", Some((2, "b")), "a saw b"),
        ];
        assert_eq!(titles(&folded(&revs)), vec!["a saw b"]);
    }

    #[test]
    fn the_same_change_made_twice_is_not_a_conflict() {
        let revs = vec![
            note("a", 1, "n", None, "draft"),
            note("a", 2, "n", Some((1, "a")), "same"),
            note("b", 2, "n", Some((1, "a")), "same"),
        ];
        assert_eq!(titles(&folded(&revs)), vec!["same"]);
    }

    #[test]
    fn a_conflict_copy_gives_way_to_a_real_record_and_to_its_purge() {
        let mut revs = vec![
            note("a", 1, "n", None, "draft"),
            note("a", 2, "n", Some((1, "a")), "edited on a"),
            note("b", 2, "n", Some((1, "a")), "edited on b"),
        ];
        let copy = conflict_id("n", 2, "a");

        let mut edited = revs.clone();
        edited.push(note("b", 3, &copy, None, "the copy, reworked"));
        assert_eq!(titles(&folded(&edited)), vec!["edited on b", "the copy, reworked"]);

        revs.push(rev("b", 3, PURGE, &copy, None, json!({ "of": NOTE })));
        assert_eq!(titles(&folded(&revs)), vec!["edited on b"]);
    }

    #[test]
    fn a_purged_note_leaves_no_conflict_copy() {
        let revs = vec![
            note("a", 2, "n", None, "edited on a"),
            note("b", 2, "n", None, "edited on b"),
            rev("a", 3, PURGE, "n", None, json!({ "of": NOTE })),
        ];
        assert!(folded(&revs).notes.is_empty());
    }

    #[test]
    fn a_kind_this_version_does_not_know_is_left_alone() {
        let revs = vec![
            rev("a", 1, "sticker", "s", None, json!({})),
            rev("a", 2, PURGE, "s", None, json!({})),
            note("a", 3, "n", None, "kept"),
        ];
        assert_eq!(titles(&folded(&revs)), vec!["kept"]);
    }

    #[test]
    fn a_device_is_named_by_its_own_record() {
        let revs = vec![rev("a", 1, DEVICE, "a", None, json!({ "name": "Studio" }))];
        let index = Index::of(&revs);
        assert_eq!(device_name(&revs, &index, "a"), "Studio");
        assert_eq!(device_name(&revs, &index, "b"), "b");
    }
}
