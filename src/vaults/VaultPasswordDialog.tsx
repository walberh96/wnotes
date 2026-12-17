import { useEffect, useState } from "react";
import { useStore } from "../vault/store";
import { MIN_PASSWORD, passwordError } from "./validation";

/** Add a password to an open vault, or change / remove the one it has. */
export function VaultPasswordDialog() {
  const open = useStore((s) => s.passwordDialogOpen);
  const current = useStore((s) => s.current);
  const setPasswordDialog = useStore((s) => s.setPasswordDialog);
  const setPassword = useStore((s) => s.setPassword);

  const [mode, setMode] = useState<"change" | "remove">("change");
  const [old, setOld] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode("change");
    setOld("");
    setNext("");
    setConfirm("");
    setError("");
  }, [open]);

  if (!open || !current) return null;

  const isProtected = current.protected;
  const removing = isProtected && mode === "remove";
  const pwError = removing ? null : passwordError(next, confirm);
  const canSubmit = !busy && (!isProtected || old.length > 0) && !pwError;
  const typed = next.length > 0 || confirm.length > 0;
  const close = () => setPasswordDialog(false);

  const title = !isProtected ? "Add a password" : removing ? "Remove password" : "Change password";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    try {
      await setPassword(isProtected ? old : null, removing ? null : next);
      close();
    } catch (err) {
      setError(String(err));
      setOld("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-scrim" onMouseDown={close}>
      <form
        className="modal"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
      >
        <div className="modal-title">{title}</div>

        {isProtected && (
          <div className="modal-tabs">
            <button
              type="button"
              className={mode === "change" ? "on" : ""}
              onClick={() => setMode("change")}
            >
              Change
            </button>
            <button
              type="button"
              className={mode === "remove" ? "on" : ""}
              onClick={() => setMode("remove")}
            >
              Remove
            </button>
          </div>
        )}

        {isProtected && (
          <div className="auth-field">
            <input
              autoFocus
              type="password"
              value={old}
              placeholder="Current password"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setOld(e.target.value)}
            />
          </div>
        )}

        {removing ? (
          <p className="modal-note">
            Without a password, this vault's notes are stored as plain text on this computer.
          </p>
        ) : (
          <>
            <div className="auth-field">
              <input
                autoFocus={!isProtected}
                type="password"
                value={next}
                placeholder="New password"
                autoComplete="new-password"
                spellCheck={false}
                onChange={(e) => setNext(e.target.value)}
              />
            </div>
            <div className="auth-field">
              <input
                type="password"
                value={confirm}
                placeholder="Type it again"
                autoComplete="new-password"
                spellCheck={false}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>
            <div className={`auth-hint${typed && pwError ? " bad" : ""}`}>
              {typed ? (pwError ?? "Passwords match.") : `At least ${MIN_PASSWORD} characters.`}
            </div>
            <p className="modal-note">
              If you lose this password, this vault's notes are gone for good.
            </p>
          </>
        )}

        <button className="auth-btn" type="submit" disabled={!canSubmit}>
          {busy ? "Working…" : title}
        </button>
        <button type="button" className="auth-ghost" onClick={close}>
          Cancel
        </button>
        <div className="auth-error">{error}</div>
      </form>
    </div>
  );
}
