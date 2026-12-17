import { Check, Copy, KeyRound } from "lucide-react";
import { useEffect, useState } from "react";
import { useStore } from "../../core/store";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { wait } from "../../ui/motion";
import { useUi } from "../ui";
import "./vaults.css";

/** The recovery key, shown once: when a vault is created with a password, gets one, or is
 *  recovered. It must be acknowledged; it is never stored by the window. */
export function RecoveryKeyDialog() {
  const key = useStore((s) => s.recoveryKey);
  const name = useStore((s) => s.current?.name);
  // it waits for the unlock's flood to end, so it lands on the open vault
  const flooding = useUi((s) => s.flood !== null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSaved(false);
    setCopied(false);
  }, [key]);

  const copy = async () => {
    if (!key) return;
    await navigator.clipboard.writeText(key).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), wait.copied);
  };

  return (
    <Dialog
      open={key !== null && !flooding}
      onClose={() => {}}
      title="Keep this recovery key"
      size="md"
      persistent
      footer={
        <Button variant="primary" disabled={!saved} onClick={() => useStore.getState().dismissRecoveryKey()}>
          Done
        </Button>
      }
    >
      <p>
        <strong>This key is the only way back into “{name}” if the password is lost.</strong> It is shown this once and kept nowhere. Write it down or
        save it in a password manager, away from this computer.
      </p>
      <div className="rkey">
        <KeyRound />
        <code className="selectable" data-testid="recovery-key">
          {key}
        </code>
        <Button size="sm" icon={copied ? Check : Copy} onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} data-autofocus />
        <span>I saved it somewhere safe</span>
      </label>
    </Dialog>
  );
}
