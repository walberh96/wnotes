//! One computer's log in a vault: the line `WNLOG2 <vault id> <device id>`,
//! then frames, each `u32 length (LE) | payload`.
//!
//! In a protected vault a payload is `nonce | ciphertext and tag`, sealed for
//! this vault, this device and this position, so a frame cannot be moved,
//! repeated or taken from another log. In an unprotected vault it is the JSON.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use zeroize::Zeroizing;

use crate::crypto::{self, Key};
use crate::error::{Code, CoreError, Result};

pub const EXTENSION: &str = "wnl";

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

pub fn header(vault: &str, device: &str) -> Vec<u8> {
    format!("WNLOG2 {vault} {device}\n").into_bytes()
}

fn aad(vault: &str, device: &str, index: u64) -> Vec<u8> {
    format!("{vault}\n{device}\n{index}").into_bytes()
}

/// The bytes of the frame at position `index` of this log.
pub fn encode(
    key: Option<&Key>,
    vault: &str,
    device: &str,
    index: u64,
    frame: &Frame,
) -> Result<Vec<u8>> {
    let failed = || CoreError::new(Code::Io, "Could not prepare the change to be saved.");
    let json = Zeroizing::new(serde_json::to_vec(frame).map_err(|_| failed())?);
    let payload = match key {
        Some(key) => crypto::seal(key, &aad(vault, device, index), &json).map_err(|_| failed())?,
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
    index: u64,
) -> Option<Frame> {
    match key {
        Some(key) => {
            let json = crypto::open(key, &aad(vault, device, index), payload).ok()?;
            serde_json::from_slice(&json).ok()
        }
        None => serde_json::from_slice(payload).ok(),
    }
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
}

/// Reads a log's bytes. `None`: this is not the log of this device in this
/// vault (another header), so nothing in it can be trusted.
pub fn read(bytes: &[u8], key: Option<&Key>, vault: &str, device: &str) -> Option<Read> {
    let head = header(vault, device);
    if !bytes.starts_with(&head) {
        // A header cut short is a log whose first write did not finish.
        return head.starts_with(bytes).then(|| Read {
            frames: vec![],
            good: 0,
            tail: if bytes.is_empty() { Tail::Clean } else { Tail::Torn },
        });
    }
    let mut frames = Vec::new();
    let mut at = head.len();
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
            break Tail::Torn;
        }
        match decode(&rest[4..4 + length], key, vault, device, frames.len() as u64) {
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
}
