# CLAUDE.md — WNotes

Encrypted notes and task lists kept in local vaults: no account, no cloud. Tauri v2, with a Rust
core (`src-tauri/`) that owns the password, the key and the disk, and a React UI (`src/`) that
only draws. The README is the map.

- **Commands:** `dev up wnotes` opens the app in a dev window (`pnpm dev:app`). `pnpm test`
  (the UI's tests, Vitest), `pnpm test:core` (the Rust core's tests), `pnpm build` (type-check
  and bundle the UI), `pnpm build:app` (the installer).
- **The boundary:** the key never crosses into the WebView. The UI gets decrypted data through
  the commands in `src-tauri/src/commands.rs` and nothing else; no command returns a key or a
  salt.
- **The contract** between the core and the UI is `src-tauri/src/model.rs`, mirrored by hand in
  `src/vault/types.ts`. Change both together.
- **Colors live only in `src/ui/tokens.css`.** No component writes a hex value.
- **Never discard the user's work without saying so** (the design's one rule about errors): a
  failed save stays on screen until it is resolved.

## Commits

- No `Co-Authored-By` line in this repo's commits. The author is the only name on a commit.
  (Asked on 2026-12-17.)
- Commits are made as the personal account, `walberh96`, never the work account, and carry the
  date they were made. This repo starts from zero on 2026-12-17; the app as it was before is
  `walberh96/WNotes-legacy`.
