/** A development page: the editor alone, with sample notes, so it can be driven in a browser
 *  without the rest of the app (editor-demo.html). */
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/onest";
import { EditorView } from "@codemirror/view";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "../ui/tokens.css";
import { excerptOf, statsOf, tagsOf } from "../core/markdown";
import { Editor, type EditorCommand, type EditorHandle, type EditorProps } from "./index";

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const IMAGE = "0a1b2c3d-1111-4222-8333-444455556666";
const FILE = "0a1b2c3d-1111-4222-8333-777788889999";
const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="420"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7a66"/><stop offset="1" stop-color="#c68bff"/></linearGradient></defs><rect width="960" height="420" fill="url(#g)"/><circle cx="720" cy="140" r="90" fill="#fff" fill-opacity=".25"/><path d="M0 420 280 190l190 150 130-90 360 170z" fill="#14161a" fill-opacity=".45"/></svg>',
)}`;

const ATLAS = `Ship the new sync engine behind a flag, then widen it in three steps. Nothing ships on a Friday.

## Before the rollout

- [x] Freeze the API surface
- [x] Migrate the staging data
- [ ] Write the rollback runbook
- [ ] Dry run with the support team

## Rollout

\`\`\`bash
$ atlas deploy --env production --flag sync-v2=10%
$ atlas watch errors --threshold 0.5% --for 5m
\`\`\`

> [!decision] Decision
> The rollout pauses on its own if the error rate stays above 0.5% for five minutes.

If it goes wrong, follow the [[Rollback runbook]].
`;

const EVERYTHING = `# Everything the editor draws

A paragraph with **bold**, *italic*, ~~strikethrough~~, \`inline code\`, ==a highlight== and a [link to the docs](https://example.com/docs). A bare address too: https://codemirror.net. Tags sit in the text: #release and #atlas/sync.

## Lists

- A bullet
- Another, long enough to wrap onto a second line so the hanging indent can be seen under the first one, and then some more
    - A nested bullet
    - And its sibling
- The last one

1. First step
2. Second step
3. Third step

## Tasks

- [ ] To do, due long ago @due(2026-01-05)
- [/] Doing, due today @due(${day(0)})
- [ ] To do, due tomorrow morning @due(${day(1)} 09:00)
- [x] Done, due long ago @due(2026-01-05)
    - [ ] A subtask

## A quote, a rule

> The best code is the code never written.
> It also has no bugs.

---

## A table

| Step | Share | Owner |
| :--- | ---: | :---: |
| Canary | 10% | **Ana** |
| Half | 50% | Marco |
| Everyone | 100% | \`priya\` |

## Code

\`\`\`ts
export function fib(n: number): number {
  // the slow one
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}
\`\`\`

\`\`\`python
def greet(name: str) -> str:
    return f"hello, {name}"
\`\`\`

## Callouts

> [!note] Worth knowing
> A note sits quietly.

> [!tip]
> A tip without a title is named after its kind.

> [!warning] Careful
> Nothing ships on a Friday.

> [!decision] Decision
> The rollout pauses on its own above 0.5% errors.

## Links and tags

See [[Rollback runbook]] and [[Weekly sync · Dec 14|the weekly sync]]; a note that does not exist yet: [[Postmortem template]].

## Images and files

![A coral dawn](wn-blob:${IMAGE})

The spec is attached: [atlas-spec.pdf](wn-blob:${FILE}).

## Math

Euler wrote $e^{i\\pi} + 1 = 0$, and a wrong one: $\\frac{1}{$.

$$
\\int_0^1 x^2 \\, dx = \\frac{1}{3}
$$

## A diagram

\`\`\`mermaid
flowchart LR
  Flag --> Canary --> Half --> Everyone
\`\`\`

\`\`\`mermaid
flowchart LR
  A -->
\`\`\`

## The end

${Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of the long tail, so the note scrolls.`).join("\n\n")}
`;

const NOTES = [
  { id: "atlas", title: "Atlas 2.0 release plan", hue: "coral", body: ATLAS },
  { id: "everything", title: "Everything", hue: "sky", body: EVERYTHING },
  { id: "empty", title: "Empty", hue: "mint", body: "" },
  { id: "rollback", title: "Rollback runbook", hue: "coral", body: "Who to call, what to switch off, in what order.\n\n1. Set the flag `sync-v2` to 0%.\n2. Confirm the queue drains.\n3. Tell support in #atlas-launch.\n" },
  { id: "weekly", title: "Weekly sync · Dec 14", hue: "mint", body: "Attendees: Ana, Marco, Priya.\n\n## Decisions\n\n- Launch moves to January 12.\n- Support gets the dry run a week before.\n" },
];
const TEMPLATES = [
  { id: "meeting", title: "Meeting notes", body: "## Attendees\n\n- \n\n## Decisions\n\n- \n\n## Actions\n\n- [ ] " },
  { id: "standup", title: "Daily standup", body: "**Yesterday** \n**Today** \n**Blocked** " },
];
const COMMANDS: EditorCommand[] = [
  "bold", "italic", "strike", "code", "highlight", "link", "h1", "h2", "h3", "bullet", "numbered", "task", "quote",
  "codeblock", "table", "divider", "callout", "math", "date", "find", "foldAll", "unfoldAll",
];

interface Wn {
  handle: EditorHandle | null;
  events: string[];
  body(): string;
  open(id: string): void;
  set(patch: Partial<Settings>): void;
  /** For the scripts that drive this page: put the caret by offsets, read it back. */
  caret(anchor: number, head?: number): void;
  selection(): { anchor: number; head: number };
  /** The editor's own text: `replace` changes it without telling the page. */
  text(): string;
}
declare global {
  interface Window {
    wn: Wn;
  }
}
interface Settings {
  readOnly: boolean;
  focusMode: boolean;
  spellcheck: boolean;
  font: "sans" | "serif" | "mono";
  size: number;
  width: number;
  /** How long `attach` takes, and whether it fails. */
  attachMs: number;
  attachFails: boolean;
}

function Demo() {
  const [noteId, setNoteId] = useState("atlas");
  const [bodies, setBodies] = useState(() => new Map(NOTES.map((n) => [n.id, n.body])));
  const [settings, setSettings] = useState<Settings>({
    readOnly: false, focusMode: false, spellcheck: false, font: "sans", size: 16, width: 72, attachMs: 700, attachFails: false,
  });
  const [events, setEvents] = useState<string[]>([]);
  const [selection, setSelection] = useState<{ words: number; chars: number } | null>(null);
  const handle = useRef<EditorHandle>(null);
  const blobs = useRef(new Map<string, string>([[IMAGE, PICTURE]]));
  const live = useRef({ bodies, noteId, settings });
  live.current = { bodies, noteId, settings };

  const log = useCallback((line: string) => {
    window.wn.events.push(line);
    setEvents((all) => [line, ...all].slice(0, 12));
  }, []);

  if (!window.wn) window.wn = { handle: null, events: [] } as unknown as Wn;
  useEffect(() => {
    const view = () => EditorView.findFromDOM(document.querySelector<HTMLElement>(".cm-editor")!)!;
    Object.assign(window.wn, {
      caret(anchor: number, head = anchor) {
        view().dispatch({ selection: { anchor, head } });
        view().focus();
      },
      selection: () => ({ anchor: view().state.selection.main.anchor, head: view().state.selection.main.head }),
      text: () => view().state.doc.toString(),
      body: () => live.current.bodies.get(live.current.noteId) ?? "",
      open: setNoteId,
      set: (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })),
    });
  }, []);
  useEffect(() => {
    window.wn.handle = handle.current;
  });

  const body = bodies.get(noteId) ?? "";
  const notes = useMemo(() => NOTES.map((n) => ({ id: n.id, title: n.title, excerpt: excerptOf(bodies.get(n.id) ?? "") })), [bodies]);
  const tags = useMemo(() => [...new Set([...bodies.values()].flatMap(tagsOf).concat("research", "release"))].sort(), [bodies]);
  const stats = statsOf(body);

  const props: EditorProps = {
    noteId,
    value: body,
    onChange: useCallback((text: string) => setBodies((all) => new Map(all).set(live.current.noteId, text)), []),
    readOnly: settings.readOnly,
    focusMode: settings.focusMode,
    typography: useMemo(() => ({ font: settings.font, size: settings.size, width: settings.width }), [settings.font, settings.size, settings.width]),
    spellcheck: settings.spellcheck,
    notes,
    tags,
    templates: TEMPLATES,
    onOpenNote: useCallback(
      (title: string, where: "here" | "tab") => {
        log(`onOpenNote ${JSON.stringify(title)} ${where}`);
        const note = NOTES.find((n) => n.title.toLowerCase() === title.toLowerCase());
        if (note && where === "here") setNoteId(note.id);
      },
      [log],
    ),
    onOpenTag: useCallback((tag: string) => log(`onOpenTag ${tag}`), [log]),
    onOpenUrl: useCallback((url: string) => log(`onOpenUrl ${url}`), [log]),
    attach: useCallback(
      async (file: File) => {
        await new Promise((done) => setTimeout(done, live.current.settings.attachMs));
        if (live.current.settings.attachFails) throw new Error("The vault is locked");
        const id = crypto.randomUUID();
        blobs.current.set(id, URL.createObjectURL(file));
        log(`attach ${file.name} ${file.type}`);
        return `wn-blob:${id}`;
      },
      [log],
    ),
    resolveUrl: useCallback((url: string) => (url.startsWith("wn-blob:") ? (blobs.current.get(url.slice(8)) ?? "") : url), []),
    onSelection: setSelection,
  };

  const toggle = (key: "readOnly" | "focusMode" | "spellcheck") => (
    <label>
      <input type="checkbox" data-set={key} checked={settings[key]} onChange={(e) => setSettings((s) => ({ ...s, [key]: e.target.checked }))} />
      {key}
    </label>
  );

  return (
    <div className="demo">
      <aside className="demo-side">
        <h4>Notes</h4>
        {NOTES.slice(0, 3).map((n) => (
          <button type="button" key={n.id} data-note={n.id} className={n.id === noteId ? "on" : ""} onClick={() => setNoteId(n.id)}>
            {n.title}
          </button>
        ))}
        <h4>Props</h4>
        {toggle("readOnly")}
        {toggle("focusMode")}
        {toggle("spellcheck")}
        <label>
          font
          <select data-set="font" value={settings.font} onChange={(e) => setSettings((s) => ({ ...s, font: e.target.value as Settings["font"] }))}>
            <option>sans</option>
            <option>serif</option>
            <option>mono</option>
          </select>
        </label>
        <label>
          size
          <input type="number" data-set="size" value={settings.size} min={12} max={24} onChange={(e) => setSettings((s) => ({ ...s, size: +e.target.value }))} />
        </label>
        <label>
          width
          <input type="number" data-set="width" value={settings.width} min={40} max={120} onChange={(e) => setSettings((s) => ({ ...s, width: +e.target.value }))} />
        </label>
        <h4>Commands</h4>
        <div className="demo-cmds">
          {COMMANDS.map((c) => (
            <button type="button" key={c} data-cmd={c} onMouseDown={(e) => e.preventDefault()} onClick={() => handle.current?.run(c)}>
              {c}
            </button>
          ))}
        </div>
      </aside>
      <main className="demo-sheet" data-hue={NOTES.find((n) => n.id === noteId)?.hue}>
        <header className="demo-head">
          <h1 className="demo-title">{NOTES.find((n) => n.id === noteId)?.title ?? noteId}</h1>
        </header>
        <div className="demo-editor">
          <Editor ref={handle} {...props} />
        </div>
        <footer className="demo-foot" data-foot>
          {selection ? `${selection.words} words · ${selection.chars} characters selected` : `${stats.words} words · ${stats.chars} characters`}
        </footer>
      </main>
      <aside className="demo-log">
        <h4>Events</h4>
        {events.map((e, i) => (
          <div key={`${i}${e}`}>{e}</div>
        ))}
      </aside>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Demo />);
