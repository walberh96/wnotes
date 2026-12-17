import { useState } from "react";
import { useStore } from "../vault/store";
import { MAX_NAME, MIN_PASSWORD, nameError, passwordError } from "./validation";

export function NewVaultDialog({ onClose }: { onClose: () => void }) {
  const createVault = useStore((s) => s.createVault);
  const [name, setName] = useState("");
  const [protect, setProtect] = useState(true);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const pwError = protect ? passwordError(password, confirm) : null;
  const canCreate = !busy && !nameError(name) && !pwError;
  const typed = password.length > 0 || confirm.length > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canCreate) return;
    setBusy(true);
    setError("");
    try {
      await createVault(name.trim(), protect ? password : null);
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  }

  return (
    <div className="modal-scrim" onMouseDown={onClose}>
      <form
        className="modal"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
      >
        <div className="modal-title">New vault</div>

        <div className="auth-field">
          <input
            autoFocus
            value={name}
            placeholder="Name"
            maxLength={MAX_NAME}
            spellCheck={false}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <label className="modal-check">
          <input
            type="checkbox"
            checked={protect}
            onChange={(e) => setProtect(e.target.checked)}
          />
          Protect with a password
        </label>

        {protect ? (
          <>
            <div className="auth-field">
              <input
                type="password"
                value={password}
                placeholder="Password"
                autoComplete="new-password"
                spellCheck={false}
                onChange={(e) => setPassword(e.target.value)}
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
              If you lose this password, this vault's notes are gone for good. There is no
              recovery.
            </p>
          </>
        ) : (
          <p className="modal-note">
            Without a password, this vault's notes are stored as plain text on this computer.
          </p>
        )}

        <button className="auth-btn" type="submit" disabled={!canCreate}>
          {busy ? "Creating…" : "Create vault"}
        </button>
        <button type="button" className="auth-ghost" onClick={onClose}>
          Cancel
        </button>
        <div className="auth-error">{error}</div>
      </form>
    </div>
  );
}
