import { KeyRound, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useStore } from "../../core/store";
import { errorText, isCoreError, type VaultEntry } from "../../core/types";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { TextField } from "../../ui/TextField";
import { openDialog, ui } from "../ui";
import { floodFromCenter } from "./open";
import { passwordProblem } from "./rules";
import { useCountdown } from "./useCountdown";
import "./vaults.css";

/** The way out of a locked vault: its recovery key and a new password, or deleting it. */
export function ForgotDialog({ open, vault, onClose }: { open: boolean; vault: VaultEntry; onClose(): void }) {
  const [key, setKey] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [until, setUntil] = useState(0);
  const left = useCountdown(until);
  const problem = passwordProblem(password, again);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!key.trim() || problem || busy || left > 0) return;
    setBusy(true);
    setError(null);
    floodFromCenter(vault);
    try {
      await useStore.getState().openWithRecoveryKey(vault.id, key.trim(), password);
      onClose();
    } catch (e) {
      ui({ flood: null });
      setBusy(false);
      if (isCoreError(e) && e.code === "too-many-attempts") setUntil(Date.now() + (e.wait ?? 30) * 1000);
      setError(isCoreError(e) && e.code === "wrong-password" ? "That recovery key does not open this vault." : errorText(e));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Forgot the password?" size="md">
      <p>
        <strong>“{vault.name}” is encrypted with its password.</strong> Nobody can read it without the password or the recovery key: not WNotes, not
        anyone with this computer. There are two ways out.
      </p>
      <form className="form way" onSubmit={submit}>
        <h3>
          <KeyRound />
          Use the recovery key
        </h3>
        <p>It was shown once, when the vault got its password. Enter it and set a new password; the vault opens and gets a new recovery key.</p>
        <TextField
          label="Recovery key"
          value={key}
          onChange={(e) => {
            setKey(e.target.value);
            setError(null);
          }}
          placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
          className="mono"
          error={left > 0 ? `Too many attempts. Try again in ${left} s.` : error || (tried && !key.trim() ? "Enter the recovery key." : null)}
          data-autofocus
        />
        <div className="form-two">
          <TextField label="New password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} hint="At least 8 characters" autoComplete="new-password" />
          <TextField
            label="Repeat it"
            type="password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            error={tried || again ? problem : null}
            autoComplete="new-password"
          />
        </div>
        <footer className="form-foot">
          <Button type="submit" variant="primary" loading={busy} disabled={left > 0}>
            Open and set the password
          </Button>
        </footer>
      </form>
      <div className="way">
        <h3>
          <Trash2 />
          Delete this vault and start over
        </h3>
        <p>Without the password and without the recovery key its notes cannot be recovered. Deleting it frees the name for a new vault.</p>
        <footer className="form-foot">
          <Button variant="danger" onClick={() => openDialog({ kind: "delete-vault", id: vault.id })}>
            Delete this vault…
          </Button>
        </footer>
      </div>
    </Dialog>
  );
}
