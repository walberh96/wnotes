import { useRef, useState } from "react";
import { backend } from "../../../core/backend";
import { useStore } from "../../../core/store";
import { errorText, type BackupMeta } from "../../../core/types";
import { whenFull } from "../../../shell/when";
import { Button } from "../../../ui/Button";
import { Dialog } from "../../../ui/Dialog";
import { Said } from "../parts/Row";
import { useLast } from "../parts/useLast";
import { useFocusKept } from "../parts/useModalKeys";

interface Props {
  /** The backup asked about; `null`: closed. */
  backup: BackupMeta | null;
  onClose(): void;
  /** What to say in the list once the backup is in place. */
  onDone(said: string): void;
}

/** Says what restoring does, and does it once the person agrees. */
export function RestoreDialog({ backup, onClose, onDone }: Props) {
  const shown = useLast(backup);
  const isOpen = useStore((s) => s.status === "open" && s.current?.id === shown?.vault);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const body = useRef<HTMLParagraphElement>(null);
  useFocusKept(body, error, busy);

  const close = () => {
    setError(null);
    onClose();
  };

  const restore = async () => {
    if (!backup) return;
    setBusy(true);
    setError(null);
    let closed = false;
    try {
      const s = useStore.getState();
      if (s.status === "open" && s.current?.id === backup.vault) {
        // refuses when a save failed: the vault then stays open, and nothing is restored
        await s.closeVault();
        closed = true;
      }
      const entry = await (await backend()).restoreBackup(backup.id);
      await useStore.getState().refreshVaults();
      onDone(`“${entry.name}” is back as it was on ${whenFull(backup.at)}. The folder it replaced is kept beside it. Open the vault from the list of vaults.`);
      onClose();
    } catch (e) {
      setError(closed ? `The vault was closed, but the backup was not restored: ${errorText(e)}` : errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={backup !== null}
      onClose={() => !busy && close()}
      title={shown ? `Restore “${shown.vaultName}”?` : ""}
      size="md"
      footer={
        <>
          <Button variant="quiet" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void restore()} data-autofocus>
            Restore this backup
          </Button>
        </>
      }
    >
      {shown && (
        <>
          <p ref={body}>
            The vault goes back to how it was on <strong>{whenFull(shown.at)}</strong>.
          </p>
          <ul className="bk-steps">
            <li>{isOpen ? "The vault is open: it is closed first, once its latest changes are saved." : "The vault stays closed while this happens."}</li>
            <li>The backup takes the vault's place.</li>
            <li>
              <strong>The folder it replaces is kept beside it</strong>, so what the vault holds now is not deleted.
            </li>
          </ul>
        </>
      )}
      <Said tone="bad">{error}</Said>
    </Dialog>
  );
}
