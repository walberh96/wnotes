import { useState } from "react";
import { useStore } from "../vault/store";

/** Shown when a vault exists but its contents cannot be read. It never
 *  offers to delete anything; that lives on the vault list. */
export function RecoveryScreen() {
  const current = useStore((s) => s.current);
  const restore = useStore((s) => s.restore);
  const closeVault = useStore((s) => s.closeVault);
  const bootError = useStore((s) => s.bootError);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const needsPassword = current?.protected ?? false;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || (needsPassword && !password)) return;
    setBusy(true);
    setError("");
    try {
      await restore(needsPassword ? password : null);
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="auth-glow" />
      <form className="auth-card wide" onSubmit={submit}>
        <div className="auth-title" style={{ marginBottom: 16 }}>
          Could not open {current ? `“${current.name}”` : "this vault"}
        </div>

        <div className="auth-warning">
          <h4>&#9888; The file is damaged</h4>
          <p>
            WNotes found the vault but could not read it{bootError ? `: ${bootError}` : "."}
            {" "}The damaged file is kept untouched. You can try the automatic backup, which
            holds the version from before the last save.
          </p>
        </div>

        {needsPassword && (
          <div className="auth-field">
            <input
              type="password"
              value={password}
              placeholder="Vault password"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        )}

        <button
          className="auth-btn"
          type="submit"
          disabled={busy || (needsPassword && !password)}
        >
          {busy ? "Restoring…" : "Restore from backup"}
        </button>
        <button type="button" className="auth-ghost" onClick={() => void closeVault()}>
          Back to vaults
        </button>

        <div className="auth-error">{error}</div>
      </form>
    </div>
  );
}
