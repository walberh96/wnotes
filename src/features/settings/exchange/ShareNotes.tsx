import { FileLock2, FileUp } from "lucide-react";
import { motion, useAnimationControls } from "motion/react";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { backend } from "../../../core/backend";
import { useStore } from "../../../core/store";
import { errorText, isCoreError, type Note } from "../../../core/types";
import { safeName } from "../../exchange/fileNames";
import { passwordProblem } from "../../../shell/vaults/rules";
import { Button } from "../../../ui/Button";
import { Dialog } from "../../../ui/Dialog";
import { shake } from "../../../ui/motion";
import { TextField } from "../../../ui/TextField";
import { useSettings } from "../context";
import { count } from "../parts/format";
import { Group, Row, Said } from "../parts/Row";
import { useLast } from "../parts/useLast";
import { useFocusKept } from "../parts/useModalKeys";
import { notesAtHand } from "./scope";

const titleOf = (note: Note) => note.title.trim() || "Untitled";

/** Notes in one encrypted file, for someone else's WNotes: writing one, and opening one. */
export function ShareNotes() {
  const { close } = useSettings();
  const notes = useStore((s) => s.notes);
  const selected = useStore((s) => s.selected);
  const active = useStore((s) => s.active);
  const atHand = useMemo(() => notesAtHand({ notes, selected, active }), [notes, selected, active]);

  const [sharing, setSharing] = useState<Note[] | null>(null);
  const [shared, setShared] = useState<string | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [added, setAdded] = useState<Note[] | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  const which =
    atHand.length === 0 ? "Select notes on the board, or open one: those are the notes that are shared."
    : atHand.length === 1 ? `“${titleOf(atHand[0])}”, in a file only its password opens.`
    : `The ${count(atHand.length, "selected note")}, in a file only its password opens.`;

  const pick = async () => {
    setPickError(null);
    try {
      // `null`: the dialog was closed, and no password is asked
      setFile(await (await backend()).pickFile("Open a shared file", ["wnote"]));
    } catch (e) {
      setPickError(errorText(e));
    }
  };

  const show = (list: Note[]) => {
    const s = useStore.getState();
    s.setScope({ kind: "all" });
    if (list.length === 1) s.openNote(list[0].id);
    close();
  };

  return (
    <Group title="Share">
      <Row label="Share notes" hint={which}>
        <Button icon={FileLock2} disabled={atHand.length === 0} onClick={() => setSharing(atHand)}>
          Share notes in an encrypted file…
        </Button>
        <Said>{shared}</Said>
      </Row>
      <Row label="Receive notes" hint="A .wnote file someone sent you. Its notes are added to this vault." error={pickError}>
        <Button icon={FileUp} onClick={() => void pick()}>
          Open a shared file…
        </Button>
        <Said>
          {added && `${count(added.length, "note")} added to this vault: ${added.slice(0, 3).map((n) => `“${titleOf(n)}”`).join(", ")}${added.length > 3 ? "…" : ""}.`}
        </Said>
        {added && (
          <Button size="sm" variant="quiet" onClick={() => show(added)}>
            {added.length === 1 ? "Open it" : "Go see them"}
          </Button>
        )}
      </Row>

      <ShareDialog notes={sharing} onClose={() => setSharing(null)} onDone={setShared} />
      <OpenDialog file={file} onClose={() => setFile(null)} onDone={setAdded} />
    </Group>
  );
}

function ShareDialog({ notes, onClose, onDone }: { notes: Note[] | null; onClose(): void; onDone(said: string): void }) {
  const shown = useLast(notes);
  const one = shown?.length === 1 ? shown[0] : null;
  return (
    <Dialog open={notes !== null} onClose={onClose} title={one ? `Share “${titleOf(one)}”` : `Share ${count(shown?.length ?? 0, "note")}`}>
      {shown && <ShareForm notes={shown} onClose={onClose} onDone={onDone} />}
    </Dialog>
  );
}

function ShareForm({ notes, onClose, onDone }: { notes: Note[]; onClose(): void; onDone(said: string): void }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ at: "password" | "form"; text: string } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useFocusKept(form, error, busy);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(password, again);
    if (problem) return setError({ at: "password", text: problem });
    setBusy(true);
    setError(null);
    try {
      const b = await backend();
      const name = `${safeName(notes.length === 1 ? titleOf(notes[0]) : "Shared notes")}.wnote`;
      const path = await b.pickSave("Save the encrypted file", name);
      // the save dialog was closed: the form stays, its password still typed
      if (!path) return;
      await b.writeShared(path, password, notes);
      onDone(`${count(notes.length, "note")} saved, encrypted, in ${path}. Whoever opens the file needs its password: send it some other way than the file.`);
      onClose();
    } catch (e) {
      setError({ at: "form", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form ref={form} className="form" onSubmit={submit}>
      <p>
        The {notes.length === 1 ? "note and its attachments are" : "notes and their attachments are"} written to one file that only this password opens.
        It is a password for the file alone, not the vault's.
      </p>
      <TextField
        label="Password for the file"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        hint="At least 8 characters."
        error={error?.at === "password" ? error.text : null}
        autoComplete="new-password"
        data-autofocus
      />
      <TextField label="Password, again" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
      <Said tone="bad">{error?.at === "form" ? error.text : null}</Said>
      <footer className="form-foot">
        <Button variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          Choose where to save…
        </Button>
      </footer>
    </form>
  );
}

function OpenDialog({ file, onClose, onDone }: { file: string | null; onClose(): void; onDone(added: Note[]): void }) {
  const shown = useLast(file);
  return (
    <Dialog open={file !== null} onClose={onClose} title="Open a shared file">
      {shown && <OpenForm file={shown} onClose={onClose} onDone={onDone} />}
    </Dialog>
  );
}

function OpenForm({ file, onClose, onDone }: { file: string; onClose(): void; onDone(added: Note[]): void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const no = useAnimationControls();
  const form = useRef<HTMLFormElement>(null);
  useFocusKept(form, error, busy);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) return setError("Type the password of the file.");
    setBusy(true);
    setError(null);
    try {
      const notes = await (await backend()).readShared(file, password);
      useStore.getState().addRecords({ notes });
      onDone(notes);
      onClose();
    } catch (e) {
      setError(errorText(e));
      if (isCoreError(e) && (e.code === "wrong-password" || e.code === "too-many-attempts")) void no.start(shake);
      setBusy(false);
    }
  };

  return (
    <form ref={form} className="form" onSubmit={submit}>
      <p>
        <code className="set-code selectable">{file}</code>
      </p>
      <motion.div animate={no}>
        <TextField
          label="Password of the file"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="The one its sender chose. Its notes are added to this vault."
          error={error}
          autoComplete="off"
          data-autofocus
        />
      </motion.div>
      <footer className="form-foot">
        <Button variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          Open and add its notes
        </Button>
      </footer>
    </form>
  );
}
