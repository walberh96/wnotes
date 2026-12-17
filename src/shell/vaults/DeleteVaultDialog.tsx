import { TriangleAlert } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useStore } from "../../core/store";
import { errorText, type VaultEntry } from "../../core/types";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { TextField } from "../../ui/TextField";
import { toast } from "../../ui/toastState";
import { ui } from "../ui";
import "./vaults.css";

/** Deleting a vault needs no password, so it asks for the vault's name instead. */
export function DeleteVaultDialog({ open, vault, onClose }: { open: boolean; vault: VaultEntry; onClose(): void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().toLowerCase() === vault.name.trim().toLowerCase();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!matches || busy) return;
    setBusy(true);
    try {
      await useStore.getState().deleteVault(vault.id);
      ui({ picked: null });
      toast(`“${vault.name}” was deleted`);
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title={`Delete “${vault.name}”?`}>
      <form className="form" onSubmit={submit}>
        <p className="notice bad">
          <TriangleAlert />
          <span>
            Every note, notebook and attachment of this vault is removed from this computer. This cannot be undone, and no password brings it back.
          </span>
        </p>
        <TextField
          label={`Type the vault's name to confirm: ${vault.name}`}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          error={error}
          data-autofocus
        />
        <footer className="form-foot">
          <Button variant="quiet" onClick={onClose}>
            Keep the vault
          </Button>
          <Button type="submit" variant="danger" disabled={!matches} loading={busy}>
            Delete forever
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
