//! The contract's shapes: `src/core/types.ts`, field by field. camelCase,
//! times in Unix milliseconds. Change both together.

use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Deserializer, Serialize, Serializer};
use zeroize::Zeroizing;

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Hue {
    Coral,
    Mint,
    Sky,
    Amber,
    Orchid,
    Lime,
    Rose,
    #[default]
    Slate,
}

/// A record read from a log may come from another version of the app: a
/// field it lacks takes its default instead of failing the read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Note {
    pub id: String,
    pub folder: Option<String>,
    pub title: String,
    pub body: String,
    pub icon: Option<String>,
    pub color: Option<Hue>,
    pub pinned: bool,
    pub archived: bool,
    pub template: bool,
    pub daily: Option<String>,
    pub created: i64,
    pub updated: i64,
    pub deleted: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Folder {
    pub id: String,
    pub name: String,
    pub parent: Option<String>,
    pub order: f64,
    pub icon: Option<String>,
    pub color: Option<Hue>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Attachment {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub size: u64,
    pub created: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Sort {
    #[default]
    Updated,
    Created,
    Title,
    Manual,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum View {
    #[default]
    Board,
    List,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Density {
    #[default]
    Comfortable,
    Compact,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct VaultSettings {
    pub sort: Sort,
    pub density: Density,
    pub views: BTreeMap<String, View>,
    pub manual_order: Vec<String>,
    pub daily_template: Option<String>,
    pub daily_folder: Option<String>,
    pub inbox: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VaultStatus {
    Ok,
    Legacy,
    Damaged,
    Missing,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultEntry {
    pub id: String,
    pub name: String,
    pub color: Hue,
    pub icon: Option<String>,
    pub protected: bool,
    pub created: i64,
    pub status: VaultStatus,
    pub path: String,
    pub external: bool,
}

/// A note as the page sees it: the record, and the revision it stands at.
/// A conflict copy has none: it is not a record until it is saved.
#[derive(Serialize)]
struct Seen<'a> {
    #[serde(flatten)]
    note: &'a Note,
    #[serde(skip_serializing_if = "Option::is_none")]
    rev: Option<&'a String>,
}

fn seen<'a>(notes: &'a [Note], revs: &'a BTreeMap<String, String>) -> Vec<Seen<'a>> {
    notes.iter().map(|note| Seen { note, rev: revs.get(&note.id) }).collect()
}

/// A note as the page saves it: the record, and the revision it was edited
/// from. Without one, the save is taken as made from the note as it is now.
#[derive(Debug, Deserialize)]
pub struct Edited {
    #[serde(flatten)]
    pub note: Note,
    #[serde(default)]
    pub rev: Option<String>,
}

/// What saving notes answers.
#[derive(Debug, Clone, PartialEq, Serialize, Default)]
pub struct Saved {
    /// By note id: the revision each saved note now stands at.
    pub revs: BTreeMap<String, String>,
    /// The copies the save made of what it did not see: a note saved from a
    /// revision another computer had since written over.
    pub conflicts: Vec<Note>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct VaultState {
    pub notes: Vec<Note>,
    pub folders: Vec<Folder>,
    pub attachments: Vec<Attachment>,
    pub settings: VaultSettings,
    /// By note id: the revision the note stands at. The page sees it as
    /// each note's `rev`.
    pub revs: BTreeMap<String, String>,
}

impl Serialize for VaultState {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        struct Wire<'a> {
            notes: Vec<Seen<'a>>,
            folders: &'a [Folder],
            attachments: &'a [Attachment],
            settings: &'a VaultSettings,
        }
        let wire = Wire {
            notes: seen(&self.notes, &self.revs),
            folders: &self.folders,
            attachments: &self.attachments,
            settings: &self.settings,
        };
        wire.serialize(serializer)
    }
}

/// Records another computer wrote to the open vault, already merged.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Changes {
    pub notes: Vec<Note>,
    /// The revision each of `notes` stands at: the page sees it as its `rev`.
    pub revs: BTreeMap<String, String>,
    pub folders: Vec<Folder>,
    pub attachments: Vec<Attachment>,
    pub settings: Option<VaultSettings>,
    pub purged_notes: Vec<String>,
    pub removed_folders: Vec<String>,
    /// For the person: a log that was cut back while the vault was open.
    pub warnings: Vec<String>,
}

impl Serialize for Changes {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Wire<'a> {
            notes: Vec<Seen<'a>>,
            folders: &'a [Folder],
            attachments: &'a [Attachment],
            settings: &'a Option<VaultSettings>,
            purged_notes: &'a [String],
            removed_folders: &'a [String],
            warnings: &'a [String],
        }
        let wire = Wire {
            notes: seen(&self.notes, &self.revs),
            folders: &self.folders,
            attachments: &self.attachments,
            settings: &self.settings,
            purged_notes: &self.purged_notes,
            removed_folders: &self.removed_folders,
            warnings: &self.warnings,
        };
        wire.serialize(serializer)
    }
}

impl Changes {
    /// What is new or different in `after`, and what is no longer in it. A
    /// note at another revision is different even when it reads the same:
    /// the page's next save says which revision it was made from.
    pub fn between(before: &VaultState, after: &VaultState) -> Self {
        let moved = |n: &&Note| !before.notes.contains(n) || before.revs.get(&n.id) != after.revs.get(&n.id);
        let notes: Vec<Note> = after.notes.iter().filter(moved).cloned().collect();
        Self {
            revs: notes.iter().filter_map(|n| Some((n.id.clone(), after.revs.get(&n.id)?.clone()))).collect(),
            notes,
            folders: after.folders.iter().filter(|f| !before.folders.contains(f)).cloned().collect(),
            attachments: after
                .attachments
                .iter()
                .filter(|a| !before.attachments.contains(a))
                .cloned()
                .collect(),
            settings: (before.settings != after.settings).then(|| after.settings.clone()),
            purged_notes: gone(&before.notes, &after.notes, |n| &n.id),
            removed_folders: gone(&before.folders, &after.folders, |f| &f.id),
            warnings: vec![],
        }
    }

    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

fn gone<T>(before: &[T], after: &[T], id: impl Fn(&T) -> &String) -> Vec<String> {
    before
        .iter()
        .map(&id)
        .filter(|old| !after.iter().any(|new| id(new) == *old))
        .cloned()
        .collect()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    pub entry: VaultEntry,
    pub state: VaultState,
    pub recovery_key: Option<Zeroizing<String>>,
    /// For the person: what this computer once read from the vault and no
    /// longer finds there. The vault is open all the same.
    pub warnings: Vec<String>,
}

/// What `setPassword` answers.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasswordSet {
    pub entry: VaultEntry,
    pub recovery_key: Option<Zeroizing<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionMeta {
    pub rev: String,
    pub at: i64,
    pub device: String,
    pub title: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupMeta {
    /// Names the backup for `restoreBackup`: `<vault id>/<when, in ms>`.
    pub id: String,
    pub vault: String,
    pub vault_name: String,
    pub at: i64,
    pub size: u64,
}

/// A newer version of the app, as the release feed describes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Update {
    pub version: String,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

/// `describeVault`'s patch. `icon` tells "leave it" (absent) from "none" (`null`).
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct VaultPatch {
    pub name: Option<String>,
    pub color: Option<Hue>,
    #[serde(deserialize_with = "present")]
    pub icon: Option<Option<String>>,
}

fn present<'de, T: Deserialize<'de>, D: Deserializer<'de>>(d: D) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum EditorFont {
    #[default]
    Sans,
    Serif,
    Mono,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum BackupEvery {
    Never,
    #[default]
    Daily,
    Weekly,
}

/// Its `Default` is `DEFAULT_APP_SETTINGS` in `types.ts`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub editor_font: EditorFont,
    pub editor_size: f64,
    pub editor_width: f64,
    pub spellcheck: bool,
    pub auto_lock_minutes: f64,
    pub lock_on_sleep: bool,
    pub privacy_screen: bool,
    pub backup_dir: Option<String>,
    pub backup_every: BackupEvery,
    pub ai_endpoint: String,
    pub ai_model: Option<String>,
    pub keymap: BTreeMap<String, String>,
    pub capture_shortcut: String,
    pub layout: BTreeMap<String, serde_json::Value>,
    pub last_vault: Option<String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            editor_font: EditorFont::Sans,
            editor_size: 16.0,
            editor_width: 72.0,
            spellcheck: false,
            auto_lock_minutes: 15.0,
            lock_on_sleep: true,
            privacy_screen: false,
            backup_dir: None,
            backup_every: BackupEvery::Daily,
            ai_endpoint: "http://localhost:11434".into(),
            ai_model: None,
            keymap: BTreeMap::new(),
            capture_shortcut: "CommandOrControl+Shift+Space".into(),
            layout: BTreeMap::new(),
            last_vault: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::collections::HashSet;

    #[test]
    fn a_note_serializes_with_the_contracts_field_names() {
        let note = Note {
            id: "n".into(),
            color: Some(Hue::Coral),
            deleted: Some(5),
            ..Note::default()
        };
        assert_eq!(
            serde_json::to_value(&note).unwrap(),
            json!({
                "id": "n", "folder": null, "title": "", "body": "", "icon": null,
                "color": "coral", "pinned": false, "archived": false, "template": false,
                "daily": null, "created": 0, "updated": 0, "deleted": 5
            })
        );
    }

    #[test]
    fn a_record_missing_fields_still_reads() {
        let note: Note = serde_json::from_value(json!({ "id": "n", "title": "T" })).unwrap();
        assert_eq!(note.title, "T");
        assert_eq!(note.deleted, None);
        let settings: VaultSettings = serde_json::from_value(json!({ "sort": "title" })).unwrap();
        assert_eq!(settings.sort, Sort::Title);
        assert_eq!(settings.density, Density::Comfortable);
    }

    #[test]
    fn the_default_vault_settings_are_the_contracts() {
        assert_eq!(
            serde_json::to_value(VaultSettings::default()).unwrap(),
            json!({
                "sort": "updated", "density": "comfortable", "views": {}, "manualOrder": [],
                "dailyTemplate": null, "dailyFolder": null, "inbox": null
            })
        );
    }

    #[test]
    fn the_default_app_settings_are_the_contracts() {
        assert_eq!(
            serde_json::to_value(AppSettings::default()).unwrap(),
            json!({
                "editorFont": "sans", "editorSize": 16.0, "editorWidth": 72.0,
                "spellcheck": false, "autoLockMinutes": 15.0, "lockOnSleep": true,
                "privacyScreen": false, "backupDir": null, "backupEvery": "daily",
                "aiEndpoint": "http://localhost:11434", "aiModel": null, "keymap": {},
                "captureShortcut": "CommandOrControl+Shift+Space", "layout": {},
                "lastVault": null
            })
        );
    }

    #[test]
    fn a_patch_tells_no_icon_from_an_untouched_icon() {
        let untouched: VaultPatch = serde_json::from_value(json!({ "name": "A" })).unwrap();
        assert_eq!(untouched.icon, None);
        let cleared: VaultPatch = serde_json::from_value(json!({ "icon": null })).unwrap();
        assert_eq!(cleared.icon, Some(None));
        let set: VaultPatch = serde_json::from_value(json!({ "icon": "star" })).unwrap();
        assert_eq!(set.icon, Some(Some("star".into())));
    }

    #[test]
    fn ids_are_unique() {
        let ids: HashSet<_> = (0..500).map(|_| new_id()).collect();
        assert_eq!(ids.len(), 500);
    }

    #[test]
    fn the_page_sees_each_notes_revision_on_the_note_and_gives_it_back() {
        let note = Note {
            id: "n".into(),
            title: "T".into(),
            ..Note::default()
        };
        let copy = Note {
            id: "c".into(),
            ..Note::default()
        };
        let state = VaultState {
            notes: vec![note.clone(), copy],
            revs: BTreeMap::from([("n".to_string(), "7-device".to_string())]),
            ..VaultState::default()
        };
        let wire = serde_json::to_value(&state).unwrap();
        assert_eq!(wire["notes"][0]["rev"], json!("7-device"));
        assert_eq!(wire["notes"][0]["title"], json!("T"));
        assert!(wire["notes"][1].get("rev").is_none());
        assert!(wire.get("revs").is_none());
        let fields: Vec<&String> = wire.as_object().unwrap().keys().collect();
        assert_eq!(fields, ["attachments", "folders", "notes", "settings"]);

        // What the page sends to be saved is what it was given, edited.
        let edited: Edited = serde_json::from_value(json!({ "id": "n", "title": "T2", "rev": "7-device" })).unwrap();
        assert_eq!((edited.note.title.as_str(), edited.rev.as_deref()), ("T2", Some("7-device")));
        let unseen: Edited = serde_json::from_value(json!({ "id": "new", "title": "N" })).unwrap();
        assert_eq!(unseen.rev, None);

        // The same note at another revision is a change, with the page's field names.
        let later = VaultState {
            revs: BTreeMap::from([("n".to_string(), "9-other".to_string())]),
            ..state.clone()
        };
        let changes = Changes::between(&state, &later);
        assert_eq!(changes.notes, vec![note]);
        let wire = serde_json::to_value(&changes).unwrap();
        assert_eq!(wire["notes"][0]["rev"], json!("9-other"));
        for field in ["purgedNotes", "removedFolders", "warnings", "settings", "folders", "attachments"] {
            assert!(wire.get(field).is_some(), "{field}");
        }
        assert!(Changes::between(&state, &state).is_empty());
    }
}
