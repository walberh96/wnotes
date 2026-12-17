# CLAUDE.md — WNotes

Notes, tasks and attachments in encrypted vaults on the person's own computers: no account, no
server. Tauri v2, with a Rust core (`src-tauri/`) that owns the password, the keys and the
disk, and a React UI (`src/`) that only draws. The README says what the app does;
`docs/architecture.md` is the map of how it is built and how a vault is kept on disk.

- **Commands:** `dev up wnotes` opens the app in a dev window (`pnpm dev:app`). `pnpm dev` is
  the UI alone in a browser, on `src/core/memory.ts`, a stand-in for the core with sample
  vaults (password `open sesame`). `pnpm test` (the UI), `pnpm test:core` (the core),
  `pnpm e2e` (the built UI walked in Chromium and WebKit), `pnpm selftest` (the real core
  driven from inside the app's window; it opens the window for a few seconds), `pnpm build`
  (type-check and bundle), `pnpm build:app` (this system's installer).
- **A second dev server** of this project needs `--bypass-lock` (Vite refuses it otherwise).
- **The boundary:** a key never crosses into the WebView. The UI talks to the core only through
  `Backend` (`src/core/backend.ts`); no command returns a key or a salt; a path from the page
  is taken only when the person picked it in the core's own dialog; every command is a
  permission (`src-tauri/build.rs`, `src-tauri/capabilities/`), and `tests/surface.rs` fails
  when the command list, the permissions and `src/core/tauri.ts` disagree.
- **The contract** is `src/core/types.ts` and `src/core/backend.ts` on one side,
  `src-tauri/src/model.rs` and `src-tauri/src/commands.rs` on the other, with
  `src/core/memory.ts` as the stand-in. Change all of them together.
- **One kind of note.** Tasks, tags, links and attachments are read from a note's Markdown
  (`src/core/markdown.ts` holds the syntax, once); nothing about them is stored apart.
- **Records are written one by one**, never a whole vault, and a save names the revision it
  was made from (`Note.rev`). Do not add a path that writes without going through the store.
- **Colors, type, radii and motion live only in `src/ui/tokens.css` and `src/ui/motion.ts`.**
  No component writes a hex value or a duration.
- **The window is WebKit on macOS and Linux and WebView2 on Windows.** Check UI changes in
  both engines (`scripts/look.mjs <url> <png> webkit|chromium`); several defects of the
  redesign showed only in WebKit.
- **Never discard the person's work without saying so:** a failed save stays on screen until
  it is resolved, and what is deleted goes to the trash first.
- **Anything a note can carry is hostile until shown otherwise** (it may be imported, or come
  in a shared file): it is drawn as text, a drawn diagram is disarmed, an export fetches
  nothing remote. A new way of drawing a note's content gets a test with hostile input.

## Releasing

- Run the "App" workflow by hand on `main` first, and tag only a commit that passed on the
  three systems. A release that came out wrong is marked as superseded, never deleted, and its
  tag is never moved.
- Updates inside the app are off, by the owner's choice (2026-12-17): a build carries a
  placeholder key and says they are not set up. The updater, the workflow's signing branch and
  its `feed` job are in place and have never run with a key. Turning them on means a key pair
  whose private half is a GitHub secret (`TAURI_SIGNING_PRIVATE_KEY`, with its password);
  losing that key means installed apps can never update again. Do not make one unasked.

## Commits

- No `Co-Authored-By` line in this repo's commits. The author is the only name on a commit.
  (Asked on 2026-12-17.)
- Commits are made as the personal account, `walberh96`, never the work account, and carry the
  date they were made. This repo starts from zero on 2026-12-17; the app as it was before is
  `walberh96/WNotes-legacy`.
