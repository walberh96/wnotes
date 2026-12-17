//! One computer's log in a vault: the line `WNLOG2 <vault id> <device id>
//! <epoch>`, then frames, each `u32 length (LE) | payload`.
//!
//! In a protected vault a payload is `nonce | ciphertext and tag`, sealed for
//! this vault, this device, this epoch and this position, so a frame cannot
//! be moved, repeated or taken from another log. The epoch is random and new
//! each time a log is rewritten whole (a compaction, a change of protection):
//! a frame of the file as it was before does not read in the one that
//! replaced it. In an unprotected vault a payload is the JSON.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use zeroize::Zeroizing;

use crate::crypto::{self, Key};
use crate::error::{Code, CoreError, Result};

pub const EXTENSION: &str = "wnl";

/// A sealed frame's JSON is padded with spaces to a multiple of this, so a
/// log shows which kilobyte each revision fits in and not its length. One
/// kilobyte: most records (a short note, a folder, a computer's name) then
/// look alike, and no revision costs more than a kilobyte over its size.
pub const BUCKET: usize = 1024;

/// A Lamport clock grows by one a write. Past this no computer got there by
/// writing: the frame is not believed, since every later edit, counted from
/// it, would wrap around and be taken for an older one.
pub const MAX_CLOCK: u64 = 1 << 53;

/// One revision of one record. Every field has a default, so a frame written
/// by a later version still reads: an unreadable frame would cut its log.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Frame {
    /// When it was written, in Unix milliseconds.
    pub t: i64,
    /// Lamport clock: one more than the highest its writer had seen.
    pub clock: u64,
    pub kind: String,
    pub id: String,
    /// The revision this one was made from: its clock and its device.
    pub base: Option<(u64, String)>,
    pub data: Value,
}

/// The header the first builds wrote, with no epoch: still read, and
/// replaced by one with an epoch the next time its log is rewritten.
pub fn header(vault: &str, device: &str) -> Vec<u8> {
    header_in(vault, device, "")
}

pub fn header_in(vault: &str, device: &str, epoch: &str) -> Vec<u8> {
    let epoch = if epoch.is_empty() { String::new() } else { format!(" {epoch}") };
    format!("WNLOG2 {vault} {device}{epoch}\n").into_bytes()
}

/// A name for one writing of a log, never used before.
pub fn new_epoch() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

fn is_epoch(bytes: &[u8]) -> bool {
    bytes.iter().all(u8::is_ascii_alphanumeric)
}

/// Whether these bytes begin as a log of some other vault's.
pub fn headed_elsewhere(bytes: &[u8], vault: &str) -> bool {
    let ours = format!("WNLOG2 {vault} ").into_bytes();
    // A header still arriving is not yet another vault's.
    bytes.starts_with(b"WNLOG2 ") && !bytes.starts_with(&ours) && !ours.starts_with(bytes)
}

fn aad(vault: &str, device: &str, epoch: &str, index: u64) -> Vec<u8> {
    if epoch.is_empty() {
        return format!("{vault}\n{device}\n{index}").into_bytes();
    }
    format!("{vault}\n{device}\n{epoch}\n{index}").into_bytes()
}

/// A frame of a log with no epoch, as the first builds wrote them.
pub fn encode(key: Option<&Key>, vault: &str, device: &str, index: u64, frame: &Frame) -> Result<Vec<u8>> {
    encode_in(key, vault, device, "", index, frame)
}

/// The bytes of the frame at position `index` of this log, in this epoch.
pub fn encode_in(
    key: Option<&Key>,
    vault: &str,
    device: &str,
    epoch: &str,
    index: u64,
    frame: &Frame,
) -> Result<Vec<u8>> {
    let failed = || CoreError::new(Code::Io, "Could not prepare the change to be saved.");
    let mut json = Zeroizing::new(serde_json::to_vec(frame).map_err(|_| failed())?);
    let payload = match key {
        Some(key) => {
            // Trailing spaces: still the same JSON to whoever reads it.
            let padded = json.len().div_ceil(BUCKET) * BUCKET;
            json.resize(padded, b' ');
            crypto::seal(key, &aad(vault, device, epoch, index), &json).map_err(|_| failed())?
        }
        None => json.to_vec(),
    };
    let length = u32::try_from(payload.len())
        .map_err(|_| CoreError::invalid("That is too large to save in one piece."))?;
    let mut out = Vec::with_capacity(4 + payload.len());
    out.extend_from_slice(&length.to_le_bytes());
    out.extend_from_slice(&payload);
    Ok(out)
}

fn decode(
    payload: &[u8],
    key: Option<&Key>,
    vault: &str,
    device: &str,
    epoch: &str,
    index: u64,
) -> Option<Frame> {
    let frame: Frame = match key {
        Some(key) => {
            let json = crypto::open(key, &aad(vault, device, epoch, index), payload).ok()?;
            serde_json::from_slice(&json).ok()?
        }
        None => serde_json::from_slice(payload).ok()?,
    };
    (frame.clock <= MAX_CLOCK).then_some(frame)
}

/// What follows the frames that read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tail {
    Clean,
    /// A frame cut short by the end of the file: an append that did not finish.
    Torn,
    /// A frame that is all there and fails its tag (or is not JSON): an
    /// append the disk did not finish, damage, tampering, or a log written
    /// for another key. Reading stops there all the same.
    Unreadable,
}

#[derive(Debug)]
pub struct Read {
    /// The frames that read, in order. Reading stops at the first that does not.
    pub frames: Vec<Frame>,
    /// How many bytes the header and those frames take.
    pub good: usize,
    pub tail: Tail,
    /// The epoch its header names; empty for a log of the first builds.
    pub epoch: String,
}

/// Reads a log's bytes. `None`: this is not the log of this device in this
/// vault (another header), so nothing in it can be trusted.
pub fn read(bytes: &[u8], key: Option<&Key>, vault: &str, device: &str) -> Option<Read> {
    let head = format!("WNLOG2 {vault} {device}").into_bytes();
    let Some(end) = bytes.iter().position(|b| *b == b'\n') else {
        // A header cut short is a log whose first write did not finish.
        let begun = head.starts_with(bytes)
            || bytes.strip_prefix(&head[..]).is_some_and(|rest| rest.first() == Some(&b' ') && is_epoch(&rest[1..]));
        return begun.then(|| Read {
            frames: vec![],
            good: 0,
            tail: if bytes.is_empty() { Tail::Clean } else { Tail::Torn },
            epoch: String::new(),
        });
    };
    let epoch = match bytes[..end].strip_prefix(&head[..])? {
        [] => "",
        [b' ', epoch @ ..] if is_epoch(epoch) => std::str::from_utf8(epoch).ok()?,
        _ => return None,
    };
    let mut frames = Vec::new();
    let mut at = end + 1;
    let tail = loop {
        let rest = &bytes[at..];
        if rest.is_empty() {
            break Tail::Clean;
        }
        if rest.len() < 4 {
            break Tail::Torn;
        }
        let length = u32::from_le_bytes(rest[..4].try_into().expect("four bytes")) as usize;
        if length > rest.len() - 4 {
            // Without a key a frame cut short still begins as JSON. One that
            // does not was never a plain frame: it is sealed, under a length
            // someone rewrote to make it pass for an append that did not finish.
            let begun = &rest[4..];
            let plain = begun.is_empty()
                || serde_json::from_slice::<Value>(begun).is_err_and(|e| e.is_eof());
            break if key.is_some() || plain { Tail::Torn } else { Tail::Unreadable };
        }
        match decode(&rest[4..4 + length], key, vault, device, epoch, frames.len() as u64) {
            Some(frame) => {
                frames.push(frame);
                at += 4 + length;
            }
            None => break Tail::Unreadable,
        }
    };
    Some(Read {
        frames,
        good: at,
        tail,
        epoch: epoch.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::random_key;
    use serde_json::json;

    fn frame(n: u64) -> Frame {
        Frame {
            t: 1_000 + n as i64,
            clock: n,
            kind: "note".into(),
            id: format!("note-{n}"),
            base: None,
            data: json!({ "title": format!("Title {n}") }),
        }
    }

    /// A log of `count` frames, and where each frame starts.
    fn log(key: Option<&Key>, vault: &str, device: &str, count: u64) -> (Vec<u8>, Vec<usize>) {
        let mut bytes = header(vault, device);
        let mut starts = vec![];
        for n in 0..count {
            starts.push(bytes.len());
            bytes.extend(encode(key, vault, device, n, &frame(n)).unwrap());
        }
        starts.push(bytes.len());
        (bytes, starts)
    }

    fn ids(read: &Read) -> Vec<&str> {
        read.frames.iter().map(|f| f.id.as_str()).collect()
    }

    #[test]
    fn frames_round_trip_protected_and_plain() {
        let key = random_key();
        for key in [Some(&key), None] {
            let (bytes, _) = log(key, "v", "d", 3);
            let read = read(&bytes, key, "v", "d").unwrap();
            assert_eq!(read.frames, vec![frame(0), frame(1), frame(2)]);
            assert_eq!(read.good, bytes.len());
            assert_eq!(read.tail, Tail::Clean);
        }
    }

    #[test]
    fn a_frame_is_one_revision_as_the_design_writes_it() {
        let f = Frame {
            base: Some((398, "dev".into())),
            ..frame(412)
        };
        assert_eq!(
            serde_json::to_value(&f).unwrap(),
            json!({ "t": 1412, "clock": 412, "kind": "note", "id": "note-412",
                    "base": [398, "dev"], "data": { "title": "Title 412" } })
        );
    }

    #[test]
    fn a_plain_log_is_readable_json_and_a_protected_one_shows_nothing() {
        let (plain, _) = log(None, "v", "d", 1);
        assert!(plain.windows(7).any(|w| w == b"Title 0"));
        let key = random_key();
        let (sealed, _) = log(Some(&key), "v", "d", 1);
        assert!(!sealed.windows(5).any(|w| w == b"Title"));
        assert!(!sealed.windows(4).any(|w| w == b"note"));
    }

    #[test]
    fn frames_cannot_be_reordered() {
        let key = random_key();
        let (bytes, at) = log(Some(&key), "v", "d", 4);
        let mut swapped = bytes[..at[1]].to_vec();
        swapped.extend_from_slice(&bytes[at[2]..at[3]]);
        swapped.extend_from_slice(&bytes[at[1]..at[2]]);
        swapped.extend_from_slice(&bytes[at[3]..]);
        let read = read(&swapped, Some(&key), "v", "d").unwrap();
        assert_eq!(ids(&read), vec!["note-0"]);
        assert_eq!(read.tail, Tail::Unreadable);
    }

    #[test]
    fn a_frame_cannot_be_repeated() {
        let key = random_key();
        let (mut bytes, at) = log(Some(&key), "v", "d", 3);
        let copy = bytes[at[1]..at[2]].to_vec();
        bytes.extend_from_slice(&copy);
        let read = read(&bytes, Some(&key), "v", "d").unwrap();
        assert_eq!(ids(&read), vec!["note-0", "note-1", "note-2"]);
        assert_eq!(read.tail, Tail::Unreadable);
    }

    #[test]
    fn a_frame_cannot_be_dropped_from_the_middle() {
        let key = random_key();
        let (bytes, at) = log(Some(&key), "v", "d", 3);
        let mut cut = bytes[..at[1]].to_vec();
        cut.extend_from_slice(&bytes[at[2]..]);
        let read = read(&cut, Some(&key), "v", "d").unwrap();
        assert_eq!(ids(&read), vec!["note-0"]);
    }

    #[test]
    fn a_frame_cannot_be_moved_to_another_log() {
        let key = random_key();
        let (one, at) = log(Some(&key), "v", "device-1", 2);
        // The same position in another device's log, and in another vault's.
        for (vault, device) in [("v", "device-2"), ("w", "device-1")] {
            let mut other = header(vault, device);
            other.extend_from_slice(&one[at[0]..at[1]]);
            let read = read(&other, Some(&key), vault, device).unwrap();
            assert!(read.frames.is_empty());
        }
        // The whole file under another device's name.
        assert!(read(&one, Some(&key), "v", "device-2").is_none());
    }

    #[test]
    fn a_torn_tail_is_left_out_and_the_rest_reads() {
        let key = random_key();
        for key in [Some(&key), None] {
            let (bytes, at) = log(key, "v", "d", 3);
            // Cut inside the last frame's payload, and inside its length.
            for cut in [bytes.len() - 5, at[2] + 2] {
                let read = read(&bytes[..cut], key, "v", "d").unwrap();
                assert_eq!(ids(&read), vec!["note-0", "note-1"]);
                assert_eq!(read.good, at[2]);
                assert_eq!(read.tail, Tail::Torn);
            }
        }
    }

    #[test]
    fn a_whole_frame_that_fails_its_tag_is_left_out_and_told_from_a_torn_one() {
        let key = random_key();
        let (mut bytes, at) = log(Some(&key), "v", "d", 2);
        let last = bytes.len() - 1;
        bytes[last] ^= 0xFF;
        let read = read(&bytes, Some(&key), "v", "d").unwrap();
        assert_eq!(ids(&read), vec!["note-0"]);
        assert_eq!(read.good, at[1]);
        assert_eq!(read.tail, Tail::Unreadable);
    }

    #[test]
    fn the_wrong_key_reads_nothing() {
        let (bytes, _) = log(Some(&random_key()), "v", "d", 2);
        let read = read(&bytes, Some(&random_key()), "v", "d").unwrap();
        assert!(read.frames.is_empty());
        assert_eq!(read.tail, Tail::Unreadable);
    }

    #[test]
    fn a_header_cut_short_is_an_empty_log_and_another_header_is_no_log() {
        let head = header("v", "d");
        let short = read(&head[..5], None, "v", "d").unwrap();
        assert_eq!((short.good, short.tail), (0, Tail::Torn));
        let empty = read(b"", None, "v", "d").unwrap();
        assert_eq!((empty.good, empty.tail), (0, Tail::Clean));
        assert!(read(b"something else entirely\n", None, "v", "d").is_none());
    }

    #[test]
    fn a_frame_from_a_later_version_still_reads() {
        let mut bytes = header("v", "d");
        let json = br#"{"t":5,"clock":9,"kind":"sticker","id":"x","shape":"star"}"#;
        bytes.extend_from_slice(&(json.len() as u32).to_le_bytes());
        bytes.extend_from_slice(json);
        let read = read(&bytes, None, "v", "d").unwrap();
        assert_eq!(read.frames[0].kind, "sticker");
        assert_eq!(read.tail, Tail::Clean);
    }

    #[test]
    fn a_frame_reads_only_in_the_epoch_it_was_written_in() {
        let key = random_key();
        let written = |epoch: &str| {
            let mut bytes = header_in("v", "d", epoch);
            bytes.extend(encode_in(Some(&key), "v", "d", epoch, 0, &frame(0)).unwrap());
            bytes
        };
        let (one, other) = (new_epoch(), new_epoch());
        assert_ne!(one, other);
        let log = written(&one);
        let whole = read(&log, Some(&key), "v", "d").unwrap();
        assert_eq!((ids(&whole), whole.epoch.as_str(), whole.tail), (vec!["note-0"], one.as_str(), Tail::Clean));

        // The same frame under another epoch's header, and under none.
        let frame_bytes = &log[header_in("v", "d", &one).len()..];
        for head in [header_in("v", "d", &other), header("v", "d")] {
            let moved = [&head[..], frame_bytes].concat();
            let read = read(&moved, Some(&key), "v", "d").unwrap();
            assert!(read.frames.is_empty());
            assert_eq!(read.tail, Tail::Unreadable);
        }
        // A header still arriving is an empty log; one that says something else is none.
        let head = header_in("v", "d", &one);
        assert_eq!(read(&head[..head.len() - 3], None, "v", "d").unwrap().tail, Tail::Torn);
        assert!(read(b"WNLOG2 v d not/an/epoch\n", None, "v", "d").is_none());
        assert!(read(b"WNLOG2 v d2\n", None, "v", "d").is_none());
    }

    #[test]
    fn a_sealed_frame_shows_which_kilobyte_its_record_fits_in_and_no_more() {
        let key = random_key();
        let sized = |body: usize, key: Option<&Key>| {
            let frame = Frame {
                data: json!({ "body": "x".repeat(body) }),
                ..frame(1)
            };
            let bytes = encode(key, "v", "d", 0, &frame).unwrap();
            // And it still reads back as it was written.
            let log = [&header("v", "d")[..], &bytes[..]].concat();
            assert_eq!(read(&log, key, "v", "d").unwrap().frames, vec![frame]);
            bytes.len()
        };
        let sealed = |body| sized(body, Some(&key));
        assert_eq!(sealed(0), sealed(700));
        assert_eq!(sealed(1100), sealed(1900));
        assert_eq!(sealed(1100) - sealed(700), 1024);
        // In a vault without a password there is nothing to hide: the JSON as it is.
        assert_eq!(sized(700, None) - sized(0, None), 700);
    }

    #[test]
    fn a_clock_no_computer_could_have_reached_is_not_believed() {
        let far = Frame {
            clock: u64::MAX,
            ..frame(1)
        };
        for key in [Some(random_key()), None] {
            let mut bytes = header("v", "d");
            bytes.extend(encode(key.as_ref(), "v", "d", 0, &frame(0)).unwrap());
            bytes.extend(encode(key.as_ref(), "v", "d", 1, &far).unwrap());
            let read = read(&bytes, key.as_ref(), "v", "d").unwrap();
            assert_eq!(ids(&read), vec!["note-0"]);
            assert_eq!(read.tail, Tail::Unreadable);
        }
    }
}
