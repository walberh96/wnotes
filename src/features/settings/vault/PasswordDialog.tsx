import { KeyRound, LockOpen } from "lucide-react";
import { motion, useAnimationControls } from "motion/react";
import { useRef, useState, type FormEvent } from "react";
import { useStore } from "../../../core/store";
import { errorText, isCoreError } from "../../../core/types";
import { passwordProblem } from "../../../shell/vaults/rules";
import { Button } from "../../../ui/Button";
import { Dialog } from "../../../ui/Dialog";
import { shake } from "../../../ui/motion";
import { TextField } from "../../../ui/TextField";
import { Said } from "../parts/Row";
import { useLast } from "../parts/useLast";
import { useFocusKept } from "../parts/useModalKeys";

/** What can be done to the open vault's password. */
export type PasswordTask = "add" | "change" | "remove" | "recovery";

const TEXT: Record<PasswordTask, { title: string; go: string; done: string }> = {
  add: { title: "Add a password", go: "Add password", done: "The vault now has a password, and its notes are encrypted." },
  change: { title: "Change the password", go: "Change password", done: "The password was changed. The recovery key is the same as before." },
  remove: { title: "Remove the password", go: "Remove password", done: "The password was removed: the vault opens without one." },
  recovery: { title: "Make a new recovery key", go: "Make a new key", done: "A new recovery key was made. The old one no longer works." },
};

interface Props {
  /** `null`: closed. */
  task: PasswordTask | null;
  onClose(): void;
  /** What to say in the section once it is done. */
  onDone(said: string): void;
}

/** Adds, changes or removes the open vault's password, or makes a new recovery key. Each says
 *  what will happen before it does it. */
export function PasswordDialog({ task, onClose, onDone }: Props) {
  const shown = useLast(task);
  return (
    <Dialog open={task !== null} onClose={onClose} title={shown ? TEXT[shown].title : ""}>
      {shown && <Form task={shown} onClose={onClose} onDone={onDone} />}
    </Dialog>
  );
}

function Form({ task, onClose, onDone }: { task: PasswordTask; onClose(): void; onDone(said: string): void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ at: "current" | "next" | "form"; text: string } | null>(null);
  const no = useAnimationControls();
  const form = useRef<HTMLFormElement>(null);
  useFocusKept(form, error, busy);
  const asksCurrent = task !== "add";
  const setsNew = task === "add" || task === "change";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (asksCurrent && !current) return setError({ at: "current", text: "Type the vault's password." });
    const problem = setsNew ? passwordProblem(next, again) : null;
    if (problem) return setError({ at: "next", text: problem });
    setBusy(true);
    setError(null);
    try {
      const s = useStore.getState();
      if (task === "recovery") await s.newRecoveryKey(current);
      else await s.setPassword(asksCurrent ? current : null, setsNew ? next : null);
      onDone(TEXT[task].done);
      onClose();
    } catch (e) {
      const wrong = isCoreError(e) && (e.code === "wrong-password" || e.code === "too-many-attempts");
      setError({ at: wrong ? "current" : "form", text: errorText(e) });
      if (wrong) void no.start(shake);
      setBusy(false);
    }
  };

  const at = (where: "current" | "next") => (error?.at === where ? error.text : null);

  return (
    <form ref={form} className="form" onSubmit={submit}>
      {task === "add" && (
        <p className="notice">
          <KeyRound />
          <span>
            If this password is lost, the notes can only be opened with the recovery key, which is shown once, right after this step. Keep it: without
            the password and without the key, nobody can read these notes.
          </span>
        </p>
      )}
      {task === "add" && <p>Adding a password also deletes this vault's earlier backups, which were not encrypted, and makes a new one.</p>}
      {task === "change" && <p>The notes are not rewritten, and the recovery key stays the same.</p>}
      {task === "change" && (
        <p>Changing the password does not lock out someone who kept an old copy of this vault's folder and the old password.</p>
      )}
      {task === "remove" && (
        <p className="notice">
          <LockOpen />
          <span>
            The notes will be kept on this computer without encryption: anyone who can open the vault's folder can read them. The recovery key stops
            working, because there is nothing left to unlock. A password can be added again at any time.
          </span>
        </p>
      )}
      {task === "recovery" && <p>The new key replaces the one you have, which stops working. It is shown once, right after this step.</p>}

      {asksCurrent && (
        <motion.div animate={no}>
          <TextField
            label={setsNew ? "Current password" : "Password"}
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            error={at("current")}
            autoComplete="current-password"
            data-autofocus
          />
        </motion.div>
      )}
      {setsNew && (
        <>
          <TextField
            label="New password"
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            hint="At least 8 characters."
            error={at("next")}
            autoComplete="new-password"
            data-autofocus={asksCurrent ? undefined : ""}
          />
          <TextField label="New password, again" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        </>
      )}
      <Said tone="bad">{error?.at === "form" ? error.text : null}</Said>
      <footer className="form-foot">
        <Button variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant={task === "remove" ? "danger" : "primary"} loading={busy}>
          {TEXT[task].go}
        </Button>
      </footer>
    </form>
  );
}
