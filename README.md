# WNotes

Encrypted notes and task lists, kept only on your own computer.

No account, no cloud, no sync. Notes live in local vaults; each vault can have
its own password, or none.

---

## What it does

- **Two kinds of note.** A *Note* is markdown with live preview: the syntax
  only appears on the line holding the cursor. A *Todo* is a list of checkboxes
  and nothing more — no due dates, no priorities, no subtasks.
- **Nestable folders**, with drag and drop.
- **Instant search** across titles, bodies, and task text.
- **Command palette** on `Ctrl+K`.
- **Saves automatically** 800 ms after you stop typing, plus a guaranteed save
  when the window closes and when you lock.
- **Several vaults.** Create as many as you like; each opens on its own, with
  or without a password, and the password can be added, changed or removed.
- **Closes itself.** A password-protected vault closes after 15 minutes of
  inactivity.

And nothing else. That is deliberate.

## Where your notes live

```
%APPDATA%\WNotes\vaults\<id>\meta.json          name and whether it has a password
%APPDATA%\WNotes\vaults\<id>\vault.wnotes       a protected vault (encrypted)
%APPDATA%\WNotes\vaults\<id>\vault.json         an unprotected vault (plain text)
%APPDATA%\WNotes\vaults\<id>\*.bak              the previous version
```

Each vault is a single file, not one file per note, on purpose: with loose
files, anyone with disk access could tell **how many notes you have, how big
they are, and when you last touched each one**, even with the contents
encrypted. Vault **names** are stored in clear text so the list can show them
before you type a password.

A vault without a password is plain JSON: anyone with access to your Windows
account can read it.

## If you lose a vault's password

**That vault's notes are gone.** You can still delete it from the vault list.
There is no recovery, no backup key, no security question, and no one to write
to. That is the trade-off of encryption that actually works.

| Piece | Choice |
|---|---|
| Key derivation | Argon2id — 64 MiB, 3 passes, parallelism 4 |
| Encryption | XChaCha20-Poly1305 (AEAD), fresh nonce on every write |
| Password check | Try to decrypt. **No password hash is stored.** |
| Key in memory | `zeroize` buffer, wiped when the vault closes and on exit |
| Failed attempts | Backoff of 1, 2, 4, 8, 16 s, capped at 30 |

The key never crosses into the WebView: it lives only in the Rust core.

## Shortcuts

| | |
|---|---|
| `Ctrl+K` | Command palette |
| `Ctrl+N` | New note |
| `Ctrl+Shift+N` | New todo |
| `Ctrl+F` | Search |
| `Enter` (in a todo) | New task below |
| `Backspace` (empty task) | Delete the task |

## Development

Requirements: Node 20+, stable Rust with the MSVC toolchain, and the Visual
Studio C++ build tools.

```bash
pnpm install
pnpm dev:app        # dev window with hot reload
pnpm test           # frontend tests (Vitest)
pnpm test:core      # Rust core tests
pnpm build:app      # MSI installer
```

The MSI lands in `src-tauri/target/release/bundle/msi/`.

### A note on Smart App Control

Windows 11's **Smart App Control**, when set to enforcement, blocks Rust build
scripts with `An Application Control policy has blocked this file (os error
4551)`. Measured on this machine: of 39 build scripts, 37 ran and 2 were
permanently blocked — `crossbeam-utils` and WNotes' own, which is unique by
definition and will never earn a reputation.

Turning Smart App Control off (Windows Security → App & browser control) is the
only fix, and it is irreversible: re-enabling it requires reinstalling Windows.
It is what Microsoft recommends for development machines.

## Layout

```
src-tauri/src/
  crypto.rs      Derive the key, encrypt, decrypt. Pure function, no I/O.
  vault_file.rs  File format, atomic write, backup.
  session.rs     Open vault, its key in RAM, failed-attempt backoff.
  model.rs       Folder, Note, serialization.
  commands.rs    The surface exposed to the frontend.
  vaults.rs      The vaults folder: one directory per vault, meta.json.
  library.rs     Create, open, save, protect, rename, delete, recover.

src/
  vault/    Command client, store, and pure selectors
  auth/     Recovery of a damaged vault
  folders/  Folder tree
  notes/    List and search
  editor/   CodeMirror with live markdown
  todo/     Checkbox editor
  palette/  Ctrl+K
  ui/       Primitives and design tokens
  vaults/   Vault list, new vault, password dialog
```

Colors live only in `src/ui/tokens.css`. No component writes a hex value by
hand.
