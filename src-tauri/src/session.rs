//! Live session state: which vault is open, its key in RAM, and the access
//! defenses.
//!
//! The key never leaves this module for the WebView.

use std::time::{Duration, Instant};

use crate::crypto::{Key, KdfParams, SALT_LEN};

/// Delay after `n` failed attempts: 1, 2, 4, 8, 16, capped at 30 s.
pub fn backoff_seconds(failed_attempts: u32) -> u64 {
    if failed_attempts == 0 {
        return 0;
    }
    let shift = (failed_attempts - 1).min(20);
    (1u64 << shift).min(30)
}

/// Present only for a password-protected vault.
pub struct Protection {
    pub key: Key,
    pub salt: [u8; SALT_LEN],
    pub kdf: KdfParams,
}

pub struct OpenVault {
    pub id: String,
    pub protection: Option<Protection>,
}

/// One vault open at a time. The backoff is global so switching vaults does
/// not reset it.
#[derive(Default)]
pub struct Session {
    open: Option<OpenVault>,
    pub failed_attempts: u32,
    pub locked_until: Option<Instant>,
}

impl Session {
    pub fn is_open(&self) -> bool {
        self.open.is_some()
    }

    pub fn current(&self) -> Option<&OpenVault> {
        self.open.as_ref()
    }

    /// Opening does NOT reset the backoff: that would let it be sidestepped
    /// by switching to (or creating) an unprotected vault. Only a verified
    /// password does, via `record_success`.
    pub fn open(&mut self, v: OpenVault) {
        self.open = Some(v);
    }

    /// Drops the vault. `Zeroizing` wipes the key from RAM on drop.
    pub fn close(&mut self) {
        self.open = None;
    }

    /// A verified password: resets the backoff.
    pub fn record_success(&mut self) {
        self.failed_attempts = 0;
        self.locked_until = None;
    }

    pub fn remaining_lockout(&self) -> Option<Duration> {
        self.locked_until
            .and_then(|t| t.checked_duration_since(Instant::now()))
    }

    pub fn check_lockout(&self) -> Result<(), String> {
        match self.remaining_lockout() {
            Some(left) => Err(format!("Too many attempts. Wait {} s.", left.as_secs() + 1)),
            None => Ok(()),
        }
    }

    pub fn record_failure(&mut self) {
        self.failed_attempts += 1;
        self.locked_until =
            Some(Instant::now() + Duration::from_secs(backoff_seconds(self.failed_attempts)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::{derive_key, KdfParams};

    const TEST_KDF: KdfParams = KdfParams {
        m_cost: 1024,
        t_cost: 1,
        p_cost: 1,
    };

    #[test]
    fn backoff_grows_and_caps_at_thirty_seconds() {
        assert_eq!(backoff_seconds(0), 0);
        assert_eq!(backoff_seconds(1), 1);
        assert_eq!(backoff_seconds(2), 2);
        assert_eq!(backoff_seconds(3), 4);
        assert_eq!(backoff_seconds(4), 8);
        assert_eq!(backoff_seconds(5), 16);
        assert_eq!(backoff_seconds(6), 30);
        assert_eq!(backoff_seconds(99), 30);
    }

    fn protected(id: &str) -> OpenVault {
        let salt = [0u8; SALT_LEN];
        OpenVault {
            id: id.into(),
            protection: Some(Protection {
                key: derive_key("pw", &salt, &TEST_KDF).unwrap(),
                salt,
                kdf: TEST_KDF,
            }),
        }
    }

    #[test]
    fn a_new_session_has_nothing_open() {
        let s = Session::default();
        assert!(!s.is_open());
        assert!(s.current().is_none());
    }

    #[test]
    fn closing_drops_the_vault_and_its_key() {
        let mut s = Session::default();
        s.open(protected("a"));
        assert_eq!(s.current().unwrap().id, "a");
        s.close();
        assert!(!s.is_open());
    }

    #[test]
    fn an_unprotected_vault_opens_without_a_key() {
        let mut s = Session::default();
        s.open(OpenVault { id: "p".into(), protection: None });
        assert!(s.is_open());
        assert!(s.current().unwrap().protection.is_none());
    }

    #[test]
    fn failures_accumulate_block_and_a_success_resets_them() {
        let mut s = Session::default();
        s.record_failure();
        s.record_failure();
        assert_eq!(s.failed_attempts, 2);
        assert!(s.check_lockout().unwrap_err().starts_with("Too many attempts"));

        // Opening alone (e.g. switching to an unprotected vault) does NOT
        // reset the backoff: only a verified password does.
        s.open(protected("a"));
        assert_eq!(s.failed_attempts, 2);
        assert!(s.check_lockout().is_err());

        s.record_success();
        assert_eq!(s.failed_attempts, 0);
        assert!(s.check_lockout().is_ok());
    }
}
