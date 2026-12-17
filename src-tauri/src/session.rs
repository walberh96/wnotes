//! Live session state: which vault is open, with its key in RAM, and the
//! defence against guessing.
//!
//! The key never leaves the core for the WebView.

use std::time::{Duration, Instant};

use crate::error::{Code, CoreError, Result};
use crate::model::now_ms;
use crate::store::Store;

/// Delay after `n` failed attempts: 1, 2, 4, 8, 16, capped at 30 s.
pub fn backoff_seconds(failed_attempts: u32) -> u64 {
    if failed_attempts == 0 {
        return 0;
    }
    let shift = (failed_attempts - 1).min(20);
    (1u64 << shift).min(30)
}

/// One vault open at a time. The backoff is global, so switching vaults, or
/// from the password to the recovery key, does not reset it.
#[derive(Default)]
pub struct Session {
    open: Option<Store>,
    pub failed_attempts: u32,
    pub locked_until: Option<Instant>,
}

impl Session {
    pub fn is_open(&self) -> bool {
        self.open.is_some()
    }

    pub fn current(&self) -> Option<&Store> {
        self.open.as_ref()
    }

    /// The open vault, to read or write its records.
    pub fn store(&mut self) -> Result<&mut Store> {
        self.open.as_mut().ok_or_else(CoreError::not_open)
    }

    /// Opening does NOT reset the backoff: that would let it be sidestepped
    /// by switching to (or creating) an unprotected vault. Only a verified
    /// password does, via `guarded`.
    pub fn open(&mut self, store: Store) {
        self.close();
        self.open = Some(store);
    }

    /// Closes the vault: its log is compacted, and `Zeroizing` wipes the key
    /// from RAM as the store drops. A compaction that fails changes nothing
    /// on disk, so it does not keep the vault from closing.
    pub fn close(&mut self) {
        if let Some(store) = self.open.take() {
            let _ = store.close(now_ms());
        }
    }

    /// Drops the vault without touching its files: they are being deleted.
    pub fn discard(&mut self) {
        self.open = None;
    }

    pub fn remaining_lockout(&self) -> Option<Duration> {
        self.locked_until
            .and_then(|t| t.checked_duration_since(Instant::now()))
    }

    pub fn check_lockout(&self) -> Result<()> {
        match self.remaining_lockout() {
            Some(left) => {
                let wait = left.as_secs() + 1;
                Err(CoreError {
                    wait: Some(wait),
                    ..CoreError::new(
                        Code::TooManyAttempts,
                        format!("Too many attempts. Wait {wait} s and try again."),
                    )
                })
            }
            None => Ok(()),
        }
    }

    pub fn record_success(&mut self) {
        self.failed_attempts = 0;
        self.locked_until = None;
    }

    pub fn record_failure(&mut self) {
        self.failed_attempts += 1;
        self.locked_until =
            Some(Instant::now() + Duration::from_secs(backoff_seconds(self.failed_attempts)));
    }

    /// Runs a check of a password or a recovery key behind the backoff:
    /// refused during a lockout (before any key is derived), a wrong one
    /// counts as a failure, and a right one resets the count.
    pub fn guarded<T>(&mut self, check: impl FnOnce() -> Result<T>) -> Result<T> {
        self.check_lockout()?;
        let result = check();
        match &result {
            Ok(_) => self.record_success(),
            Err(e) if e.code == Code::WrongPassword => self.record_failure(),
            Err(_) => {}
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::tests::device;

    fn store(dir: &std::path::Path) -> Store {
        Store::open(dir, "v", None, device("d"), 0).unwrap()
    }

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

    #[test]
    fn a_new_session_has_nothing_open() {
        let mut s = Session::default();
        assert!(!s.is_open());
        assert!(s.current().is_none());
        assert_eq!(s.store().err().unwrap().code, Code::NotOpen);
    }

    #[test]
    fn closing_drops_the_vault() {
        let d = tempfile::tempdir().unwrap();
        let mut s = Session::default();
        s.open(store(d.path()));
        assert_eq!(s.current().unwrap().vault_id(), "v");
        s.close();
        assert!(!s.is_open());
    }

    #[test]
    fn failures_accumulate_block_and_only_a_right_answer_resets_them() {
        let d = tempfile::tempdir().unwrap();
        let mut s = Session::default();
        let wrong = || Err::<(), _>(CoreError::new(Code::WrongPassword, "Wrong password."));
        assert_eq!(s.guarded(wrong).unwrap_err().code, Code::WrongPassword);
        assert_eq!(s.failed_attempts, 1);

        // During the lockout nothing is even tried.
        let refused = s.guarded(|| -> Result<()> { panic!("must not run") }).unwrap_err();
        assert_eq!(refused.code, Code::TooManyAttempts);
        assert_eq!(refused.wait, Some(1));

        // Opening alone (an unprotected vault) does NOT reset the backoff.
        s.open(store(d.path()));
        assert_eq!(s.failed_attempts, 1);
        assert!(s.check_lockout().is_err());

        // Nor does a failure that is not a wrong answer count as one.
        s.locked_until = None;
        assert!(s.guarded(|| Err::<(), _>(CoreError::damaged("x"))).is_err());
        assert_eq!(s.failed_attempts, 1);

        s.guarded(|| Ok(())).unwrap();
        assert_eq!(s.failed_attempts, 0);
        assert!(s.check_lockout().is_ok());
    }
}
