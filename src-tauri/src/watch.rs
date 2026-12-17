//! Watching a vault's folder and its `log/` for what other computers write
//! to them: their logs, and the vault's description.

use std::path::Path;
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

use notify::{RecursiveMode, Watcher};

use crate::error::{Code, CoreError, Result};

/// A sync service writes a file in pieces: a change is acted on once the
/// folder has been quiet this long.
pub const QUIET: Duration = Duration::from_secs(1);

/// Dropping it stops the watching.
pub struct Watching {
    _watcher: notify::RecommendedWatcher,
}

/// Calls `changed` after something in one of `dirs` changed and `quiet` then
/// passed without another change.
pub fn watch(dirs: &[&Path], quiet: Duration, changed: impl Fn() + Send + 'static) -> Result<Watching> {
    let failed = |e: notify::Error| {
        CoreError::new(Code::Io, format!("Could not watch the vault's folder for changes: {e}."))
    };
    let (events, heard) = mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |_| {
        let _ = events.send(());
    })
    .map_err(failed)?;
    for dir in dirs {
        watcher.watch(dir, RecursiveMode::NonRecursive).map_err(failed)?;
    }
    thread::spawn(move || {
        // Ends when the watcher, and with it the sender, is dropped.
        while heard.recv().is_ok() {
            while heard.recv_timeout(quiet).is_ok() {}
            changed();
        }
    });
    Ok(Watching { _watcher: watcher })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::time::Instant;

    #[test]
    fn a_burst_of_writes_is_reported_once_it_is_quiet() {
        let d = tempfile::tempdir().unwrap();
        let calls = Arc::new(AtomicUsize::new(0));
        let counted = calls.clone();
        let watching = watch(&[d.path()], Duration::from_millis(300), move || {
            counted.fetch_add(1, Ordering::SeqCst);
        })
        .unwrap();

        for piece in 0..5 {
            std::fs::write(d.path().join("other.wnl"), vec![0u8; piece * 100]).unwrap();
            thread::sleep(Duration::from_millis(20));
        }
        let waited = Instant::now();
        while calls.load(Ordering::SeqCst) == 0 && waited.elapsed() < Duration::from_secs(20) {
            thread::sleep(Duration::from_millis(50));
        }
        thread::sleep(Duration::from_millis(600));
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        drop(watching);
    }
}
