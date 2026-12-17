import { useState, type FormEvent } from "react";
import { useStore } from "../../core/store";
import { errorText, type VaultEntry } from "../../core/types";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { HuePicker } from "../../ui/HuePicker";
import { IconPicker } from "../../ui/IconPicker";
import { TextField } from "../../ui/TextField";
import "./vaults.css";

/** A vault's name, color and icon. */
export function EditVaultDialog({ open, vault, onClose }: { open: boolean; vault: VaultEntry; onClose(): void }) {
  const [name, setName] = useState(vault.name);
  const [color, setColor] = useState(vault.color);
  const [icon, setIcon] = useState(vault.icon);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("The vault needs a name.");
    setBusy(true);
    try {
      await useStore.getState().describeVault(vault.id, { name: name.trim(), color, icon });
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title={`Edit “${vault.name}”`}>
      <form className="form" onSubmit={submit} data-hue={color}>
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} error={error} data-autofocus />
        <div className="form-row">
          <span className="field-label">Color</span>
          <HuePicker value={color} onChange={setColor} label="Color" />
        </div>
        <div className="form-row">
          <span className="field-label">Icon</span>
          <IconPicker value={icon} onChange={setIcon} label="Icon" />
        </div>
        <footer className="form-foot">
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={busy}>
            Save
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
