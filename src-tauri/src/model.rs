//! The contract's shapes: `src/core/types.ts`, field by field. camelCase,
//! times in Unix milliseconds. Change both together.

use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Deserializer, Serialize};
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

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VaultState {
    pub notes: Vec<Note>,
    pub folders: Vec<Folder>,
    pub attachments: Vec<Attachment>,
    pub settings: VaultSettings,
}

/// Records another computer wrote to the open vault, already merged.
#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Changes {
    pub notes: Vec<Note>,
    pub folders: Vec<Folder>,
    pub attachments: Vec<Attachment>,
    pub settings: Option<VaultSettings>,
    pub purged_notes: Vec<String>,
    pub removed_folders: Vec<String>,
}

impl Changes {
    /// What is new or different in `after`, and what is no longer in it.
    pub fn between(before: &VaultState, after: &VaultState) -> Self {
        Self {
            notes: after.notes.iter().filter(|n| !before.notes.contains(n)).cloned().collect(),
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
}
