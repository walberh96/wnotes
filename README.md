# WNotes

Notes, tasks and attachments in encrypted vaults on your own computers.

There is no account and no server. A vault is a folder: it can stay on one computer, or live in
a folder you already sync, and then it is the same vault on all of them.

![The board of a vault: its notes as cards](docs/screenshots/board.webp)

## Download

Installers for Windows, macOS (Apple Silicon) and Linux are on the
[releases page](https://github.com/walberh96/wnotes/releases/latest).
The app does not update itself yet: a new version is a new download from that page.

| System | File | First launch |
| --- | --- | --- |
| Windows | the `.exe` installer | Windows SmartScreen asks once: "More info", then "Run anyway". |
| macOS | the `.dmg` | The app is not notarized by Apple: after the first try, open System Settings, Privacy & Security, and choose "Open Anyway". |
| Linux | the `.AppImage` or the `.deb` | Make the AppImage executable (`chmod +x`), or install the `.deb`. |

## What it does

### Vaults

As many as you like, each with its own color, each with a password or without one. Opening a
vault is the moment its notes are decrypted.

![Choosing a vault](docs/screenshots/vaults.webp)
![Unlocking it](docs/screenshots/unlock.webp)

- A vault made with a password also gets a **recovery key**, shown once. With it, a forgotten
  password is not the end: the key opens the vault and sets a new password.
- With neither, nobody can read the vault, and the app says so plainly and offers the only way
  out there is: delete that vault and start over.
- A vault can live anywhere: the app's own folder, an external disk, a synced folder.

### Notes

A vault opens on a board of its notes. A card grows into the note; the note can be read in
focus mode, beside another one, or in tabs.

![A note, with its outline, the notes that link to it, and its map](docs/screenshots/note.webp)

The editor is Markdown that reads as formatted text while you write it:

- Headings, lists, tables, quotes, callouts, code with colors by language, formulas and
  diagrams.
- Tasks with three states (to do, doing, done) and due dates.
- `[[Links]]` to other notes, with the notes that link back listed beside each note, and `#tags`.
- Images and files, pasted or dropped, kept encrypted in the vault.
- A menu of blocks on `/`, a toolbar over the selection, find and replace, folding.
- Every note keeps its history: older versions can be read, compared and restored.

### Finding

`Ctrl K` (`⌘K` on a Mac) searches the whole vault, ranks what it finds, forgives a typo, and
runs any command of the app.

![The palette](docs/screenshots/palette.webp)

Filters narrow a search: `tag:release`, `in:Atlas`, `is:todo`, `has:due`.

### Tasks

Every task of the vault in one place, by due date or by note, and as a board of three columns.
A task with a time raises a notification when it is due.

![Tasks by due date](docs/screenshots/tasks.webp)
![Tasks as a board](docs/screenshots/kanban.webp)

### Days

A note for each day, made from a template of yours, on a calendar that also shows what is due.

![The calendar](docs/screenshots/calendar.webp)

### The map

The notes as a graph of their links.

![The map of notes](docs/screenshots/map.webp)

### And

- **Notebooks** that nest, are dragged into order, and carry a color; an icon and a color for
  any note; pinned notes; an archive; a trash that keeps what was deleted for thirty days.
- **Templates**, with the date, the time and the title filled in.
- **Import** from a folder of Markdown or an Obsidian vault, from Notion, Evernote and Joplin,
  with a review of what will come in before anything is added. **Export** to Markdown or
  HTML, print or save as PDF.
- **Share** notes in one file encrypted with a password of its own.
- **Backups**, made by themselves, kept by a schedule, restored without overwriting anything.
- **Quick capture**: a shortcut that works from any app opens a small window to jot something
  into the open vault's inbox.
- **An assistant** that summarizes a note or answers from your notes, with a model that runs
  on your computer ([Ollama](https://ollama.com)). Notes are never sent anywhere else.

![Settings](docs/screenshots/settings.webp)

## The same vault on several computers

Put the vault in a folder that iCloud Drive, Dropbox, OneDrive or Syncthing already syncs
(Settings, This vault, Move), and on the other computer choose "Add a vault from a folder".

Each computer writes its own file in the vault, so the sync service never has two computers
writing the same one. When two computers change the same note without having seen each other,
the newer text stays and the other is kept beside it as a note titled `… (conflict)`.

## How a vault keeps your notes

| | |
| --- | --- |
| The key | A random 256-bit key per vault. It is never derived from the password. |
| The password | Argon2id (64 MiB, 3 passes) derives a key that wraps the vault's key. The recovery key wraps it a second time. |
| The notes | XChaCha20-Poly1305, a fresh nonce for every write, each write bound to its vault, its computer and its place in the file. |
| Wrong passwords | Counted per vault, slowed, and remembered across restarts. |
| Where keys live | Only in the app's Rust core, wiped when the vault closes. The window that draws the notes never receives a key. |

What someone who can see a vault's folder learns, a sync service for instance: how many times
each computer saved, when, and the size of each save rounded up to a kilobyte; the number and
sizes of the attachments; the vault's name. Not which note was saved, nor its title, its text,
or how many notes there are.

What they cannot do without the password: read a note, make the app write one in clear, or
hand it a forged one. If they remove what a computer wrote or roll it back, the app notices
and says so when the vault opens.

Two limits, stated plainly:

- **Changing the password does not lock out someone who kept an old copy of the vault's folder
  and knows the old password.** The vault's key stays the same.
- **A vault without a password is not encrypted.** Anyone who can open its folder can read it.

The design in full is in [docs/architecture.md](docs/architecture.md).

## Shortcuts

`Ctrl` on Windows and Linux, `⌘` on a Mac. Every one can be changed in Settings, and `?` lists
them all.

| | |
| --- | --- |
| `Ctrl K` | Search notes and commands |
| `Ctrl N` | New note |
| `Ctrl Shift N` | New note from a template |
| `Ctrl D` | Today's note |
| `Ctrl .` | Focus mode |
| `Ctrl J` | Ask your notes |
| `Ctrl \` | The navigator |
| `Ctrl Shift L` | Board or list |
| `Ctrl L` | Lock the vault |
| `Ctrl ,` | Settings |

## Development

Tauri v2: a Rust core (`src-tauri/`) that owns passwords, keys and the disk, and a React UI
(`src/`) that draws. Requirements: Node 24, pnpm 11, stable Rust.

```bash
pnpm install
pnpm dev:app      # the app in a development window
pnpm dev          # the UI alone in a browser, on a stand-in for the core with sample vaults
pnpm test         # the UI's tests
pnpm test:core    # the core's tests
pnpm e2e          # the built UI walked in Chromium and in WebKit
pnpm selftest     # the real core driven from inside the app's window
pnpm build:app    # this system's installer
```

A development build keeps its vaults apart from the real ones, in `WNotes-dev`.

```
src-tauri/src/   the core: keys, the vault's logs, the library of vaults, the commands
src/core/        the contract with the core, the store, what is read from a note's Markdown
src/ui/          the design system
src/shell/       the window: vaults, the board, the note, the palette
src/editor/      the editor
src/features/    tasks, calendar, map, settings, import and export
```

`docs/architecture.md` is the map of how the two halves meet and how a vault is laid out on
disk.
