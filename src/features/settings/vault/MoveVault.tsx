import { FolderInput } from "lucide-react";
import { useRef, useState } from "react";
import { backend } from "../../../core/backend";
import { useStore } from "../../../core/store";
import { errorText, type VaultEntry } from "../../../core/types";
import { Button } from "../../../ui/Button";
import { Dialog } from "../../../ui/Dialog";
import { toast } from "../../../ui/toastState";
import { useSettings } from "../context";
import { Said } from "../parts/Row";
import { useLast } from "../parts/useLast";
import { useFocusKept } from "../parts/useModalKeys";

/** "Move…": asks for a folder, says the vault will close, then moves it. */
export function MoveVault({ vault }: { vault: VaultEntry }) {
  const { close } = useSettings();
  const [to, setTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = useLast(to);
  const body = useRef<HTMLParagraphElement>(null);
  useFocusKept(body, error, busy);

  const pick = async () => {
    setError(null);
    try {
      // `null`: the person closed the dialog, and nothing is asked
      setTo(await (await backend()).pickFolder(`Move “${vault.name}” to…`));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const move = async () => {
    if (!to) return;
    setBusy(true);
    setError(null);
    try {
      await useStore.getState().moveVault(vault.id, to);
      const now = useStore.getState().vaults.find((v) => v.id === vault.id);
      toast(`“${vault.name}” now lives in ${now?.path ?? to}. Open it from the list of vaults.`, { tone: "ok" });
      close();
    } catch (e) {
      if (useStore.getState().current?.id === vault.id) {
        // it never closed (a save had failed): the dialog says why, and nothing moved
        setError(errorText(e));
        setBusy(false);
      } else {
        // closed and not moved: this section is gone with the vault, so the window says it
        toast(`“${vault.name}” was closed but could not be moved: ${errorText(e)} It is still in ${vault.path}.`, { tone: "bad", sticky: true });
        close();
      }
    }
  };

  return (
    <>
      <Button icon={FolderInput} onClick={() => void pick()}>
        Move…
      </Button>
      {/* a failure of the folder dialog itself: there is no confirmation open to say it in */}
      {to === null && <Said tone="bad">{error}</Said>}
      <Dialog
        open={to !== null}
        onClose={() => !busy && setTo(null)}
        title={`Move “${vault.name}”?`}
        size="md"
        footer={
          <>
            <Button variant="quiet" onClick={() => setTo(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void move()} data-autofocus>
              Close and move
            </Button>
          </>
        }
      >
        <p ref={body}>
          The vault's folder moves into <code className="set-code selectable">{shown}</code>.
        </p>
        <p>
          <strong>The vault closes while its folder is moved.</strong> Nothing in it changes: when it is done, open it again from the list of vaults.
        </p>
        <Said tone="bad">{to !== null ? error : null}</Said>
      </Dialog>
    </>
  );
}
