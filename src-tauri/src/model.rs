//! Shapes of the vault data.
//!
//! Serialized in camelCase so the TypeScript side consumes them without any
//! translation. Timestamps are Unix milliseconds.

use serde::{Deserialize, Serialize};

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: String,
    pub name: String,
    /// `None` at the root. Allows arbitrary nesting.
    pub parent: Option<String>,
    pub order: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoItem {
    pub id: String,
    pub text: String,
    pub done: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NoteKind {
    Note,
    Todo,
}

/// `body` is used only when `kind == Note`; `items` only when `kind == Todo`.
/// Both fields always exist so the JSON shape stays stable and an older vault
/// keeps deserializing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub folder: Option<String>,
    pub kind: NoteKind,
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub items: Vec<TodoItem>,
    pub created: i64,
    pub updated: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Vault {
    pub folders: Vec<Folder>,
    pub notes: Vec<Note>,
}

impl Vault {
    pub fn new_empty() -> Self {
        Self::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn empty_vault_has_no_folders_or_notes() {
        let v = Vault::new_empty();
        assert!(v.folders.is_empty());
        assert!(v.notes.is_empty());
    }

    #[test]
    fn note_kind_serializes_lowercase() {
        assert_eq!(serde_json::to_string(&NoteKind::Note).unwrap(), "\"note\"");
        assert_eq!(serde_json::to_string(&NoteKind::Todo).unwrap(), "\"todo\"");
    }

    #[test]
    fn fields_serialize_in_camel_case() {
        let v = Vault {
            folders: vec![Folder {
                id: "f".into(),
                name: "Work".into(),
                parent: None,
                order: 0,
            }],
            notes: vec![],
        };
        let json = serde_json::to_string(&v).unwrap();
        assert!(json.contains("\"folders\""));
        assert!(json.contains("\"parent\":null"));
    }

    #[test]
    fn vault_survives_a_json_round_trip() {
        let mut v = Vault::new_empty();
        v.folders.push(Folder {
            id: new_id(),
            name: "Work".into(),
            parent: None,
            order: 0,
        });
        v.notes.push(Note {
            id: new_id(),
            folder: Some(v.folders[0].id.clone()),
            kind: NoteKind::Todo,
            title: "Checklist".into(),
            body: String::new(),
            items: vec![TodoItem {
                id: new_id(),
                text: "Sign".into(),
                done: true,
            }],
            created: 1,
            updated: 2,
        });
        let json = serde_json::to_vec(&v).unwrap();
        let back: Vault = serde_json::from_slice(&json).unwrap();
        assert_eq!(v, back);
    }

    #[test]
    fn a_note_without_body_or_items_still_deserializes() {
        let json = r#"{"id":"a","folder":null,"kind":"note","title":"T",
                       "created":1,"updated":1}"#;
        let n: Note = serde_json::from_str(json).unwrap();
        assert_eq!(n.body, "");
        assert!(n.items.is_empty());
    }

    #[test]
    fn ids_are_unique() {
        let ids: HashSet<_> = (0..500).map(|_| new_id()).collect();
        assert_eq!(ids.len(), 500);
    }
}
