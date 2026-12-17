import { Check, Copy, CornerDownLeft, FileDown, ListCollapse, ShieldCheck, Sparkles, Square, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { backend } from "../../core/backend";
import { useSearch } from "../../core/hooks";
import { useStore } from "../../core/store";
import { errorText, isCoreError, type ChatMessage, type Note } from "../../core/types";
import { askMessages, summaryMessages } from "../../features/ai/prompts";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { spring, wait } from "../../ui/motion";
import { openDialog, ui, useUi } from "../ui";
import { bestOf, keywords } from "./sources";
import "./assistant.css";

/** The assistant: a summary of the note in front, and questions answered from the vault's
 *  notes, by a model that runs on this computer. */
export function Assistant() {
  const open = useUi((s) => s.assistant);
  return <AnimatePresence>{open && <Panel key="assistant" />}</AnimatePresence>;
}

type Trouble = "no-model" | "unavailable" | { message: string };

function Panel() {
  const noteId = useStore((s) => s.active);
  const note = useStore((s) => (s.active ? s.notes[s.active] : undefined));
  const model = useStore((s) => s.app.aiModel);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  /** What the model was given: the answer can name nothing else. */
  const [given, setGiven] = useState<{ what: "summary" | "question"; notes: Note[] } | null>(null);
  const [copied, setCopied] = useState(false);
  const run = useRef(0);

  // the search wants every word in one note: each word of the question is searched alone
  const words = keywords(question);
  const results = [
    useSearch(words[0] ?? ""),
    useSearch(words[1] ?? ""),
    useSearch(words[2] ?? ""),
    useSearch(words[3] ?? ""),
    useSearch(words[4] ?? ""),
    useSearch(words[5] ?? ""),
  ];

  const stop = () => {
    run.current += 1;
    setBusy(false);
    void backend().then((b) => b.aiStop());
  };
  // closing the panel stops the model
  useEffect(() => () => void backend().then((b) => b.aiStop()), []);

  const start = async (messages: ChatMessage[], what: "summary" | "question", notes: Note[]) => {
    if (!model) return setTrouble("no-model");
    const mine = ++run.current;
    setAnswer("");
    setTrouble(null);
    setGiven({ what, notes });
    setBusy(true);
    try {
      const b = await backend();
      await b.aiChat(model, messages, (token) => run.current === mine && setAnswer((a) => a + token));
    } catch (e) {
      if (run.current === mine) setTrouble(isCoreError(e) && e.code === "unavailable" ? "unavailable" : { message: errorText(e) });
    } finally {
      if (run.current === mine) setBusy(false);
    }
  };

  const ask = () => {
    const q = question.trim();
    if (!q || busy) return;
    const all = useStore.getState().notes;
    const notes = bestOf(results).flatMap((id) => (all[id] ? [all[id]] : []));
    void start(askMessages(q, notes), "question", notes);
  };

  const key = (e: KeyboardEvent) => {
    // a key typed here is the assistant's: Esc closes it, not the note behind
    e.stopPropagation();
    if (e.key === "Escape") ui({ assistant: false });
    else if (e.key === "Enter" && !e.shiftKey && (e.target as Element).tagName === "TEXTAREA") {
      e.preventDefault();
      ask();
    }
  };

  const copy = async () => {
    await navigator.clipboard.writeText(answer.trim()).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), wait.copied);
  };
  const insert = () => {
    const s = useStore.getState();
    const now = noteId ? s.notes[noteId] : undefined;
    if (!now) return;
    s.updateNote(now.id, { body: `${now.body.trimEnd()}\n\n${answer.trim()}\n` });
  };

  const setup = trouble === "no-model" || trouble === "unavailable" || !model;
  return (
    <motion.aside
      className="assistant"
      aria-label="Ask your notes"
      initial={{ opacity: 0, x: 40 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24, transition: spring.fade }}
      transition={spring.pop}
      onKeyDown={key}
    >
      <header>
        <Sparkles />
        <h3>Ask your notes</h3>
        <IconButton icon={X} label="Close the assistant" size="sm" onClick={() => ui({ assistant: false })} />
      </header>
      <p className="assistant-private">
        <ShieldCheck />
        Your notes are sent only to a model that runs on this computer. Nothing leaves it.
      </p>

      {setup && (
        <div className="assistant-setup" role={trouble ? "alert" : undefined}>
          <b>{trouble === "unavailable" ? "The model on this computer does not answer." : "No model is chosen yet."}</b>
          <p>The assistant uses a model that runs here, through Ollama: install it and download a model.</p>
          <p>Then choose the model in Settings, under Assistant.</p>
          <Button size="sm" onClick={() => openDialog({ kind: "settings", section: "assistant" })}>
            Open Settings
          </Button>
        </div>
      )}

      <div className="assistant-ask">
        {note && note.deleted === null && (
          <Button size="sm" icon={ListCollapse} disabled={busy} onClick={() => void start(summaryMessages(note), "summary", [note])}>
            Summarize this note
          </Button>
        )}
        <div className="assistant-box">
          <textarea
            rows={2}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask something your notes can answer"
            aria-label="Your question"
            autoFocus
          />
          <button type="button" className="assistant-send" aria-label="Ask" data-tip="Ask" data-keys="Enter" disabled={busy || !question.trim()} onClick={ask}>
            <CornerDownLeft />
          </button>
        </div>
      </div>

      {(given || trouble) && (
        <div className="assistant-answer" aria-live="polite" aria-busy={busy}>
          {given && (
            <p className="assistant-from">
              {given.what === "summary"
                ? `From this note only: “${given.notes[0]?.title || "Untitled"}”.`
                : given.notes.length === 0
                  ? "No note matched the question, so the model was given none: it can only say so."
                  : `From ${given.notes.length === 1 ? "1 note" : `${given.notes.length} notes`}: `}
              {given.what === "question" &&
                given.notes.map((n, i) => (
                  <span key={n.id}>
                    {i > 0 && ", "}
                    <button type="button" className="linkbtn" onClick={() => useStore.getState().openNote(n.id)}>
                      {n.title || "Untitled"}
                    </button>
                  </span>
                ))}
            </p>
          )}
          {trouble && typeof trouble === "object" && (
            <p className="assistant-error" role="alert">
              {trouble.message}
            </p>
          )}
          {(answer || busy) && (
            <div className="assistant-text selectable">
              {answer}
              {busy && <i className="assistant-caret" />}
            </div>
          )}
          {busy ? (
            <Button size="sm" icon={Square} onClick={stop}>
              Stop
            </Button>
          ) : (
            answer && (
              <div className="assistant-actions">
                <Button size="sm" icon={copied ? Check : Copy} onClick={() => void copy()}>
                  {copied ? "Copied" : "Copy"}
                </Button>
                {note && note.deleted === null && (
                  <Button size="sm" icon={FileDown} onClick={insert}>
                    Insert at the end of the note
                  </Button>
                )}
              </div>
            )
          )}
        </div>
      )}
    </motion.aside>
  );
}
