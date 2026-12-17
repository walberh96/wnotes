//! AppSettings: what belongs to this computer and not to a vault. One JSON
//! file in the app's config folder, read over the defaults field by field, so
//! a field this version does not know, lacks or cannot read never breaks it.

use std::fs;
use std::path::Path;

use serde_json::{Map, Value};

use crate::disk;
use crate::error::{CoreError, Result};
use crate::model::AppSettings;

pub const FILE: &str = "settings.json";

fn stored(config: &Path) -> Map<String, Value> {
    fs::read(config.join(FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// Sets `field` when the settings still read with it; says whether it did.
fn apply(settings: &mut Value, field: &str, value: &Value) -> bool {
    let mut trial = settings.clone();
    trial[field] = value.clone();
    let fits = serde_json::from_value::<AppSettings>(trial.clone()).is_ok();
    if fits {
        *settings = trial;
    }
    fits
}

fn merged(stored: &Map<String, Value>) -> Value {
    let mut settings = serde_json::to_value(AppSettings::default()).expect("settings serialize");
    for (field, value) in stored {
        apply(&mut settings, field, value);
    }
    settings
}

fn typed(settings: Value) -> AppSettings {
    serde_json::from_value(settings).expect("every field was checked as it was applied")
}

pub fn get(config: &Path) -> AppSettings {
    typed(merged(&stored(config)))
}

/// Writes the fields of `patch` and answers with the whole. Fields the file
/// holds that this version does not know stay in it.
pub fn set(config: &Path, patch: &Map<String, Value>) -> Result<AppSettings> {
    let mut file = stored(config);
    let mut settings = merged(&file);
    for (field, value) in patch {
        if !apply(&mut settings, field, value) {
            return Err(CoreError::invalid(format!("The setting \"{field}\" cannot take that value.")));
        }
        file.insert(field.clone(), value.clone());
    }
    let json = serde_json::to_vec_pretty(&file).expect("settings serialize");
    disk::write_atomic(&config.join(FILE), &json).map_err(CoreError::io("save the settings"))?;
    Ok(typed(settings))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{BackupEvery, EditorFont};
    use serde_json::json;

    fn patch(value: Value) -> Map<String, Value> {
        value.as_object().unwrap().clone()
    }

    #[test]
    fn with_no_file_the_settings_are_the_defaults() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(get(d.path()), AppSettings::default());
    }

    #[test]
    fn a_patch_changes_only_its_fields_and_is_there_next_time() {
        let d = tempfile::tempdir().unwrap();
        let config = d.path().join("config");
        let set_to = set(&config, &patch(json!({ "editorFont": "mono", "editorSize": 18 }))).unwrap();
        assert_eq!(set_to.editor_font, EditorFont::Mono);
        assert_eq!(set_to.editor_size, 18.0);
        let again = set(&config, &patch(json!({ "lastVault": "v", "backupDir": null }))).unwrap();
        assert_eq!(again.editor_font, EditorFont::Mono);
        assert_eq!(again.last_vault.as_deref(), Some("v"));
        assert_eq!(get(&config), again);
    }

    #[test]
    fn settings_survive_unknown_missing_and_unreadable_fields() {
        let d = tempfile::tempdir().unwrap();
        fs::write(
            d.path().join(FILE),
            br#"{ "editorSize": 20, "fromALaterVersion": { "a": 1 }, "backupEvery": "hourly",
                 "spellcheck": "yes", "keymap": { "save": "Mod+S" } }"#,
        )
        .unwrap();
        let settings = get(d.path());
        assert_eq!(settings.editor_size, 20.0);
        assert_eq!(settings.keymap["save"], "Mod+S");
        // What cannot be read falls back to its default, alone.
        assert_eq!(settings.backup_every, BackupEvery::Daily);
        assert!(!settings.spellcheck);
        assert_eq!(settings.auto_lock_minutes, 15.0);

        // Writing keeps what this version does not know.
        set(d.path(), &patch(json!({ "spellcheck": true }))).unwrap();
        let file: Value = serde_json::from_slice(&fs::read(d.path().join(FILE)).unwrap()).unwrap();
        assert_eq!(file["fromALaterVersion"], json!({ "a": 1 }));
        assert_eq!(file["spellcheck"], json!(true));
        assert_eq!(get(d.path()).editor_size, 20.0);
    }

    #[test]
    fn a_file_that_is_not_json_reads_as_the_defaults() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join(FILE), b"{ not json").unwrap();
        assert_eq!(get(d.path()), AppSettings::default());
    }

    #[test]
    fn a_patch_with_a_value_of_the_wrong_kind_is_refused_and_writes_nothing() {
        let d = tempfile::tempdir().unwrap();
        let err = set(d.path(), &patch(json!({ "editorFont": "comic" }))).unwrap_err();
        assert_eq!(err.code, crate::error::Code::Invalid);
        assert!(!d.path().join(FILE).exists());
    }
}
