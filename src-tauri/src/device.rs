//! This computer's identity: an id that names its log in every vault, and
//! the host name people know it by. Kept in the app's config folder.

use std::fs;
use std::path::Path;

use crate::disk;
use crate::error::{CoreError, Result};
use crate::model::new_id;
use crate::store::Device;

pub const FILE: &str = "device.json";

/// Reads the identity, making it the first time.
pub fn load(config: &Path) -> Result<Device> {
    let path = config.join(FILE);
    let known = fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Device>(&bytes).ok())
        // The id becomes a file name in every vault: only one this app made is used.
        .filter(|device| uuid::Uuid::parse_str(&device.id).is_ok());
    if let Some(device) = known {
        return Ok(device);
    }
    let name = gethostname::gethostname().to_string_lossy().trim().to_string();
    let device = Device {
        id: new_id(),
        name: if name.is_empty() { "This computer".into() } else { name },
    };
    let json = serde_json::to_vec_pretty(&device).expect("a device serializes");
    disk::write_atomic(&path, &json).map_err(CoreError::io("save this computer's identity"))?;
    Ok(device)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_identity_is_made_once_and_kept() {
        let d = tempfile::tempdir().unwrap();
        let first = load(d.path()).unwrap();
        assert!(uuid::Uuid::parse_str(&first.id).is_ok());
        assert!(!first.name.is_empty());
        assert_eq!(load(d.path()).unwrap(), first);
    }

    #[test]
    fn an_unreadable_identity_is_replaced() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join(FILE), br#"{"id":"../elsewhere","name":"x"}"#).unwrap();
        let device = load(d.path()).unwrap();
        assert!(uuid::Uuid::parse_str(&device.id).is_ok());
        assert_eq!(load(d.path()).unwrap(), device);
    }
}
