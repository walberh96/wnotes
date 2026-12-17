import { useEffect, useRef, useState } from "react";
import { useStore } from "../vault/store";
import type { VaultEntry } from "../vault/types";
import { MAX_NAME } from "./validation";

type Mode = "idle" | "menu" | "rename" | "delete";

interface Props {
  entry: VaultEntry;
  /** Protected vaults expand in place to ask for the password. */
  expanded: boolean;
  onExpand: (open: boolean) => void;
}

export function VaultRow({ entry, expanded, onExpand }: Props) {
  const openVault = useStore((s) => s.openVault);
  const renameVault = useStore((s) => s.renameVault);
  const deleteVault = useStore((s) => s.deleteVault);

  const [mode, setMode] = useState<Mode>("idle");
  const [password, setPassword] = useState("");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // A damaged vault has no trustworthy name, so it is confirmed with a word.
  const confirmWord = entry.damaged ? "delete" : entry.name;

  useEffect(() => {
    if (expanded) input.current?.focus();
    else {
      setPassword("");
      setError("");
    }
  }, [expanded]);

  async function run(action: () => Promise<void>, after?: () => void) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      after?.();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  function activate() {
    if (entry.damaged) return;
    if (entry.protected) onExpand(!expanded);
    else void run(() => openVault(entry, null));
  }

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError("");
    try {
      await openVault(entry, password);
    } catch (err) {
      setError(String(err));
      setPassword("");
      setShake(true);
      setTimeout(() => setShake(false), 420);
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  const glyph = entry.damaged ? "⚠" : entry.protected ? "\u{1F512}" : "▣";

  return (
    <div className={`vault-row${expanded ? " open" : ""}${entry.damaged ? " damaged" : ""}`}>
      <div className="vault-row-main">
        {mode === "rename" ? (
          <form
            className="vault-rename"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => renameVault(entry.id, draft), () => setMode("idle"));
            }}
          >
            <input
              autoFocus
              value={draft}
              maxLength={MAX_NAME}
              spellCheck={false}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setMode("idle");
              }}
            />
          </form>
        ) : (
          <button className="vault-open" onClick={activate} disabled={entry.damaged || busy}>
            <span className="vault-glyph">{glyph}</span>
            <span className="vault-name">
              {entry.damaged ? "Can't read this vault" : entry.name}
            </span>
          </button>
        )}
        <button
          className="vault-more"
          title="More"
          aria-label="More"
          onClick={() => setMode(mode === "menu" ? "idle" : "menu")}
        >
          &#8943;
        </button>
      </div>

      {mode === "menu" && (
        <div className="vault-menu">
          {!entry.damaged && (
            <button
              onClick={() => {
                setDraft(entry.name);
                setMode("rename");
              }}
            >
              Rename
            </button>
          )}
          <button
            className="danger"
            onClick={() => {
              setDraft("");
              setMode("delete");
            }}
          >
            Delete
          </button>
        </div>
      )}

      {mode === "delete" && (
        <form
          className="vault-confirm"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft === confirmWord) void run(() => deleteVault(entry.id));
          }}
        >
          <p>
            This deletes the vault and every note in it, for good. Type <b>{confirmWord}</b> to
            confirm.
          </p>
          <div className="auth-field">
            <input
              autoFocus
              value={draft}
              spellCheck={false}
              onChange={(e) => setDraft(e.target.value)}
            />
          </div>
          <button className="vault-danger" type="submit" disabled={draft !== confirmWord || busy}>
            Delete vault
          </button>
          <button type="button" className="auth-ghost" onClick={() => setMode("idle")}>
            Cancel
          </button>
        </form>
      )}

      {expanded && mode === "idle" && (
        <form className="vault-unlock" onSubmit={unlock}>
          <div className={`auth-field${shake ? " shake" : ""}`}>
            <input
              ref={input}
              type="password"
              value={password}
              placeholder="Password"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <button className="auth-btn" type="submit" disabled={busy || !password}>
            {busy ? "Decrypting…" : "Open"}
          </button>
        </form>
      )}

      {error && <div className="auth-error">{error}</div>}
    </div>
  );
}
