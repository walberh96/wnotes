# WNotes: architecture

What the redesign builds on. The core (Rust, `src-tauri/`) owns passwords, keys and the disk.
The UI (React, `src/`) draws decrypted data and never sees a key. The two meet at one contract:
`src/core/types.ts` and `src/core/backend.ts` on the UI side, `src-tauri/src/model.rs` and
`src-tauri/src/commands.rs` on the core side. Change both sides together.

## 1. The data

Everything a person writes is one of four records. Field names are camelCase on both sides;
times are Unix milliseconds.

- **Note**: `id`, `folder` (id or null), `title`, `body` (Markdown), `icon`, `color`, `pinned`,
  `archived`, `template`, `daily` (`YYYY-MM-DD` when it is a day's note), `created`, `updated`,
  `deleted` (when it went to the trash, or null).
- **Folder**: `id`, `name`, `parent` (id or null), `order`, `icon`, `color`.
- **Blob**: an attachment's description: `id`, `name`, `mime`, `size`, `created`. Its bytes
  live apart.
- **VaultSettings**: one record per vault with what should follow the vault to another
  computer: sort, density, the view of each folder, the daily note's template.

There is one kind of note. A task is a list line of the note's Markdown:
`- [ ] to do`, `- [/] doing`, `- [x] done`, with an optional due date written as
`@due(2026-12-20)` or `@due(2026-12-20 09:00)`. Tags are `#words` in the body. A link to
another note is `[[Its title]]` or `[[Its title|shown text]]`. An attachment is
`![name](wn-blob:<blob id>)` for images and `[name](wn-blob:<blob id>)` for files. Tasks, tags,
links and the outline are read from the body by the UI (`src/core/markdown.ts`); nothing about
them is stored twice.

What belongs to the computer and not to a vault (fonts, lock timings, shortcuts, the backup
folder) is **AppSettings**, one JSON file in the app's config folder, read and written by the
core.

## 2. A vault on disk (format 2)

```
<vault>/
  vault.json            its description, in clear text
  log/<device id>.wnl   one append-only log per computer that has written to the vault
  blobs/<blob id>       one file per attachment
```

**Why logs, and one per computer.** Whoever sees the folder (the service that syncs it) learns
from a log how many revisions that computer wrote, the size of each rounded up to a kilobyte,
and when each was appended. It does not learn which note a revision belongs to, its title or
its text, nor how many notes there are: a note, a folder, a setting and a computer's name are
all frames, and a short one of any kind is one kilobyte. Attachments are a file each, so their
number and their sizes show. A save appends one small frame instead of rewriting the vault. The history of a note is already there. And because a
log has a single writer, a folder synced by iCloud, Dropbox, OneDrive or Syncthing never has two
computers writing the same file, so the sync service has nothing to conflict on.

**`vault.json`**: `format: 2`, `id`, `name`, `color`, `icon`, `created`, `protected`, and for a
protected vault `kdf` (the Argon2id parameters) and `slots`. Names stay in clear text so the
list of vaults can be drawn before any password is typed.

**Keys.** A protected vault has a random 32-byte data key. It is never derived from the
password; it is *wrapped* (XChaCha20-Poly1305) once per slot:

- `slots.password`: by a key derived from the password (Argon2id, its own salt).
- `slots.recovery`: by a key derived from the recovery key (Argon2id, its own salt). The
  recovery key is 24 characters of Crockford base32 in six groups, made by the core and shown
  once.

Changing the password rewraps the data key: no data is rewritten, and the key itself does not
change. So an older copy of `vault.json` (a backup, the sync service's history) still opens
with the password it was written under, and with it everything written since: a changed
password keeps out whoever learns only the new state of the folder, not someone who kept an
old description and knows the old password. Replacing the key would mean rewriting every
computer's log from one of them, which is not safe while another may be writing its own.
Opening with the recovery key asks for a new password and makes a new recovery key. A vault without a password has no
slots and its frames are plain JSON.

**A log file** starts with the line `WNLOG2 <vault id> <device id> <epoch>\n`. After it come
frames, each `u32 length (LE) | payload`. In a protected vault the payload is
`nonce (24 bytes) | ciphertext and tag` of the frame's JSON padded with spaces to a multiple
of 1024 bytes, with the vault id, the device id, the epoch and the frame's index as
associated data, so a frame cannot be moved, repeated or taken from another log. The epoch is
random and new each time a log is rewritten whole (compacting, a change of protection): a
frame of the file as it was before does not read in the file that replaced it. In an
unprotected vault the payload is the JSON itself.

What the folder cannot show is a log cut back to an earlier frame, or one that is gone: every
frame left still reads. So each computer keeps, in its config folder, the highest clock it
has seen in each log; a log that ends lower, or is missing, opens with a warning to the
person, on what is there.

**A frame's JSON** is one revision of one record:

```json
{ "t": 1766000000000, "clock": 412, "kind": "note", "id": "…",
  "base": [398, "<device id>"], "data": { …the whole record… } }
```

`kind` is `note`, `folder`, `blob`, `settings` or `purge` (the record is gone for good).
`clock` is a Lamport clock: one more than the highest clock the writer has seen. `base` names
the revision this one was made from.

**Reading a vault** is reading every log and keeping, for each record, the revision with the
highest `(clock, device id)`. When a note has two revisions that are not one on top of the
other (two computers edited the same note without seeing each other), the higher one stays
and the other becomes a new note titled `… (conflict)`, whose id is derived from the
revision it came from, so every computer makes the same one.

**History** is the older revisions of a note. **The trash** is a note with `deleted` set;
thirty days later the core writes its `purge`. **Compacting** rewrites a computer's own log
without what nothing needs any more (revisions closer than ten minutes to a kept one, purged
records, history older than thirty days), atomically, when the vault closes.

**A torn tail** (the app died in the middle of an append) fails its length or its tag: the
core drops it from its own log and ignores it in another computer's, which may still be
arriving.

**Blobs** are encrypted whole with the data key (nonce, ciphertext, tag), with the blob id as
associated data. The WebView reads them through a URL the core serves, never through a path.

**Older formats** are converted when opened, and the old file is kept beside the new one:
format 1 (`meta.json` with `vault.wnotes` or `vault.json`, a whole vault in one file) and the
first version's single `vault.wnotes` in the app's data folder, which the list shows as a
vault from an older version.

**Where vaults are.** The default folder is `<data dir>/WNotes/vaults/`. A vault may live
anywhere else; `vaults.json` beside the default folder remembers those paths. A debug build
uses `<data dir>/WNotes-dev/`, so trying the app never touches real vaults.

## 3. The contract

The UI calls the core through `Backend` (`src/core/backend.ts`). There are two
implementations: `tauri.ts`, which invokes the commands, and `memory.ts`, an in-browser stand-in
with sample notes. `pnpm dev` in a plain browser uses the second, and so do the tests: the
whole UI can be built and checked without the native window.

The commands, by area (the exact signatures are the `Backend` interface):

- **Vaults**: list, create, open, open with the recovery key, close, describe (name, color,
  icon), set or remove the password, make a new recovery key, add one from a folder, move,
  forget, delete.
- **Records of the open vault**: put notes, put folders, delete a folder, purge a note, put
  the vault's settings, list a note's versions, read one version.
- **Blobs**: add one from bytes; the URL of one.
- **The computer**: read and write AppSettings; make, list and restore backups; read a folder
  or file to import; write files to export; ask the local model.
- **Events from the core**: `vault-changed` (records another computer wrote, already merged),
  `lock` (the core closed the vault).

No command returns a key, a salt or a path inside a vault.

## 4. The UI

```
src/core/      the contract, the store, and what is read from Markdown (tasks, tags, links)
src/ui/        the design system: tokens, type, icons, motion, small components
src/shell/     the window: vault picker, dock, board and list, the note's sheet, palette, settings
src/editor/    the editor: CodeMirror with live Markdown and everything that happens in a note
src/features/  what is more than a screen of the shell: tasks, calendar, map, history, import…
```

- **The store** (`src/core/store.ts`, zustand) holds the open vault's records and which notes
  are open. A changed record is marked dirty and written a moment later; a record that changes
  again while its write is in flight stays dirty. Nothing is written as a whole vault.
- **Colors, type and motion live in `src/ui/`.** No component writes a hex value or a duration
  by hand.
- **The look is Prism**: a graphite ground, a color per vault and per notebook, a board of
  cards that grow into the note, springs. Dark only.
