import { FolderOpen, TriangleAlert } from "lucide-react";
import { useState, type FormEvent } from "react";
import { backend } from "../../core/backend";
import { useStore } from "../../core/store";
import { errorText, type Hue } from "../../core/types";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { HuePicker } from "../../ui/HuePicker";
import { IconPicker } from "../../ui/IconPicker";
import { TextField } from "../../ui/TextField";
import { Toggle } from "../../ui/Toggle";
import { ui } from "../ui";
import { floodFromCenter, sayNoPassword } from "./open";
import { passwordProblem } from "./rules";
import "./vaults.css";

/** A new vault: its name, its color and icon, its password if it has one, and where it lives. */
export function NewVaultDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<Hue>("coral");
  const [icon, setIcon] = useState<string | null>(null);
  const [protect, setProtect] = useState(true);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [dir, setDir] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameProblem = !name.trim() ? "The vault needs a name." : [...name.trim()].length > 60 ? "The name can be at most 60 characters." : null;
  const problem = protect ? passwordProblem(password, again) : null;

  const choose = async () => {
    const picked = await (await backend()).pickFolder("Where should the vault live?");
    if (picked) setDir(picked);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (nameProblem || problem || busy) return;
    setBusy(true);
    setError(null);
    floodFromCenter({ color, icon });
    try {
      await useStore.getState().createVault({ name: name.trim(), password: protect ? password : null, color, icon, dir });
      if (!protect) sayNoPassword();
      onClose();
    } catch (e) {
      ui({ flood: null });
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="New vault" size="md">
      <form className="form" onSubmit={submit} data-hue={color}>
        <TextField
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Personal, Work, Journal…"
          maxLength={80}
          error={(tried && nameProblem) || error}
          data-autofocus
        />
        <div className="form-row">
          <span className="field-label">Color</span>
          <HuePicker value={color} onChange={setColor} label="Color" />
        </div>
        <div className="form-row">
          <span className="field-label">Icon</span>
          <IconPicker value={icon} onChange={setIcon} label="Icon" />
        </div>
        <Toggle checked={protect} onChange={setProtect}>
          Protect with a password
        </Toggle>
        {protect && (
          <>
            <div className="form-two">
              <TextField label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} hint="At least 8 characters" autoComplete="new-password" />
              <TextField
                label="Repeat it"
                type="password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                error={tried || again ? problem : null}
                autoComplete="new-password"
              />
            </div>
            <p className="notice">
              <TriangleAlert />
              <span>
                Nobody can reset this password. If you lose it, the notes are lost too, unless you keep the recovery key shown after the vault is
                created.
              </span>
            </p>
          </>
        )}
        <div className="form-row">
          <span className="field-label">Where it lives</span>
          <div className="form-place">
            <span className="clip selectable" title={dir ?? undefined}>
              {dir ?? "In the app's folder on this computer"}
            </span>
            {dir && (
              <Button size="sm" variant="quiet" onClick={() => setDir(null)}>
                Use the app's folder
              </Button>
            )}
            <Button size="sm" icon={FolderOpen} onClick={() => void choose()}>
              Choose a folder…
            </Button>
          </div>
        </div>
        <footer className="form-foot">
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={busy}>
            Create vault
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
