import { ArrowLeft, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { backend } from "../../../core/backend";
import { statsOf } from "../../../core/markdown";
import { useStore } from "../../../core/store";
import { errorText, type Id, type Note, type VersionMeta } from "../../../core/types";
import { Button } from "../../../ui/Button";
import { IconButton } from "../../../ui/IconButton";
import { toast } from "../../../ui/toastState";
import { Toggle } from "../../../ui/Toggle";
import { ui } from "../../ui";
import { whenFull, whenLong } from "../../when";
import { EditorSlot } from "../EditorSlot";
import { diffWords } from "./diff";
import "./history.css";

const size = (chars: number) => (chars === 1 ? "1 character" : `${chars.toLocaleString("en")} characters`);

/** The note's kept versions, inside the sheet: the list, the one chosen read in the editor,
 *  what it differs in from the current text, and the way to put it back. */
export function History({ id }: { id: Id }) {
  const note = useStore((s) => s.notes[id]);
  const [versions, setVersions] = useState<VersionMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The version chosen; `null` is the current text. */
  const [rev, setRev] = useState<string | null>(null);
  const [version, setVersion] = useState<Note | null>(null);
  const [changes, setChanges] = useState(false);
  const updated = note?.updated;

  // the list is read again when the note changes: a restore adds the text it replaced
  useEffect(() => {
    let live = true;
    backend()
      .then((b) => b.listVersions(id))
      .then((list) => live && setVersions(list))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [id, updated]);

  useEffect(() => {
    setVersion(null);
    if (rev === null) return;
    let live = true;
    backend()
      .then((b) => b.readVersion(id, rev))
      .then((v) => live && setVersion(v))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [id, rev]);

  const body = note?.body ?? "";
  // what restoring would change: the words that come back, and the words that go
  const pieces = useMemo(() => (changes && version ? diffWords(body, version.body) : []), [changes, version, body]);
  if (!note) return null;
  const meta = versions?.find((v) => v.rev === rev);

  const restore = () => {
    if (!version) return;
    useStore.getState().restoreVersion(version);
    toast("Version restored. The text it replaced is kept in the history.", { tone: "ok" });
    ui({ sheetView: "note" });
  };

  return (
    <div className="history">
      <aside className="history-list">
        <header>
          <IconButton icon={ArrowLeft} label="Back to the note" onClick={() => ui({ sheetView: "note" })} />
          <h3>History</h3>
        </header>
        <div role="listbox" aria-label="Versions of this note" className="history-rows">
          <button type="button" role="option" aria-selected={rev === null} className={`history-row ${rev === null ? "on" : ""}`} onClick={() => setRev(null)}>
            <b>Current text</b>
            <small>
              Edited {whenLong(note.updated)} · {size(statsOf(note.body).chars)}
            </small>
          </button>
          {versions?.map((v) => (
            <button
              key={v.rev}
              type="button"
              role="option"
              aria-selected={rev === v.rev}
              className={`history-row ${rev === v.rev ? "on" : ""}`}
              onClick={() => setRev(v.rev)}
            >
              <b>{whenFull(v.at)}</b>
              <small className="clip" title={v.device}>
                {v.device} · {size(v.size)}
              </small>
              {v.title !== note.title && (
                <small className="clip" title={v.title}>
                  Titled “{v.title || "Untitled"}”
                </small>
              )}
            </button>
          ))}
        </div>
        {versions === null && !error && <p className="history-none pulse">Reading the history…</p>}
        {versions?.length === 0 && (
          <p className="history-none">
            No earlier version yet. As you write, WNotes keeps one about every ten minutes, for thirty days: an hour of work is a handful of
            versions to come back to.
          </p>
        )}
        {error && (
          <p className="history-none bad" role="alert">
            {error}
          </p>
        )}
      </aside>

      <section className="history-view" aria-label={rev === null ? "The current text" : "The chosen version"}>
        <header>
          <div className="history-what">
            <b className="clip">{rev === null ? "Current text" : meta ? whenFull(meta.at) : "…"}</b>
            <small>{rev === null ? "This is the note as it is now." : "Read only. Restoring it keeps the current text in the history."}</small>
          </div>
          {rev !== null && (
            <>
              <Toggle checked={changes} onChange={setChanges}>
                Changes
              </Toggle>
              <Button variant="primary" icon={RotateCcw} disabled={!version} onClick={restore}>
                Restore this version
              </Button>
            </>
          )}
        </header>
        {rev !== null && changes && version ? (
          <div className="history-diff selectable">
            <p className="history-legend">
              <ins>Comes back</ins> with this version · <del>Goes</del> from the current text
            </p>
            {pieces.length === 1 && pieces[0].kind === "same" ? (
              <p className="history-none">This version has the same text as the note now.</p>
            ) : (
              <pre>
                {pieces.map((p, i) => (p.kind === "same" ? p.text : p.kind === "added" ? <ins key={i}>{p.text}</ins> : <del key={i}>{p.text}</del>))}
              </pre>
            )}
          </div>
        ) : rev !== null && !version ? (
          <p className="history-none pulse">Reading the version…</p>
        ) : (
          <div className="history-text">
            <EditorSlot key={rev ?? "now"} id={id} frozen={{ key: `${id}@${rev ?? "now"}`, body: version?.body ?? note.body }} />
          </div>
        )}
      </section>
    </div>
  );
}
