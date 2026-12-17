import { CornerDownLeft, FilePlus2, LayoutTemplate, Plus, Search } from "lucide-react";
import { AnimatePresence, motion, useIsPresent } from "motion/react";
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useFolders, useNotes, useSearch } from "../../core/hooks";
import { excerptOf } from "../../core/markdown";
import type { Snippet } from "../../core/search";
import { alive, hueOf } from "../../core/select";
import { useStore } from "../../core/store";
import type { Id, Note } from "../../core/types";
import { Kbd } from "../../ui/Kbd";
import { matchKeys } from "../../ui/keys";
import { spring } from "../../ui/motion";
import { useFocusBack } from "../../ui/useFocusBack";
import { COMMANDS, keysOf, type Command } from "../commands";
import { ui, useUi } from "../ui";
import { whenShort } from "../when";
import { highlight, markTitle, matchCommands } from "./results";
import "./palette.css";

type Item =
  | { kind: "note"; key: string; note: Note; title: Snippet | null; text: Snippet | null }
  | { kind: "command"; key: string; command: Command }
  | { kind: "template"; key: string; note: Note }
  | { kind: "create"; key: string; title: string };

interface Section {
  label: string;
  items: Item[];
}

const NOTES = 6;
const RECENT = 5;
const FOUND_COMMANDS = 4;

const close = () => ui({ palette: null, paletteTab: false });

/** The command palette: search the vault, run a command, make a note. */
export function Palette() {
  const mode = useUi((s) => s.palette);
  return <AnimatePresence>{mode && <Panel key="palette" mode={mode} />}</AnimatePresence>;
}

const Marked = ({ at, fallback }: { at: Snippet | null; fallback: string }): ReactNode =>
  at ? (
    <>
      {at.before}
      <u>{at.match}</u>
      {at.after}
    </>
  ) : (
    fallback
  );

function Panel({ mode }: { mode: "all" | "templates" }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [ring, setRing] = useState<{ top: number; height: number } | null>(null);
  const notes = useNotes();
  const folders = useFolders();
  const byId = useStore((s) => s.folders);
  const keymap = useStore((s) => s.app.keymap);
  const platform = useStore((s) => s.platform);
  const toTab = useUi((s) => s.paletteTab);
  const hits = useSearch(mode === "all" ? query : "");
  const list = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const q = query.trim();

  const sections = useMemo<Section[]>(() => {
    if (mode === "templates") {
      const words = q.toLowerCase();
      const templates = notes.filter((n) => n.template && n.deleted === null && n.title.toLowerCase().includes(words));
      return [{ label: "Templates", items: templates.map((note) => ({ kind: "template", key: note.id, note })) }];
    }
    if (!q) {
      const recent = notes
        .filter(alive)
        .sort((a, b) => b.updated - a.updated)
        .slice(0, RECENT);
      return [
        { label: "Recent", items: recent.map((note) => ({ kind: "note", key: note.id, note, title: null, text: null })) },
        // with nothing typed, opening the palette again from the palette is not a choice
        { label: "Commands", items: COMMANDS.filter((c) => c.id !== "search").map((command) => ({ kind: "command", key: command.id, command })) },
      ];
    }
    const found: Item[] = hits.slice(0, NOTES).flatMap((hit) => {
      const note = useStore.getState().notes[hit.id];
      if (!note) return [];
      const title = highlight(note.title, hit.terms, q, 400);
      // the match is in the text: the words around it
      const text = title ? null : highlight(excerptOf(note.body, 100_000), hit.terms, q, 34);
      return [{ kind: "note", key: note.id, note, title, text }];
    });
    const commands: Item[] = matchCommands(COMMANDS, q)
      .slice(0, FOUND_COMMANDS)
      .map((command) => ({ kind: "command", key: command.id, command }));
    return [
      { label: "Notes", items: found },
      { label: "Commands", items: commands },
      { label: "", items: [{ kind: "create", key: "create", title: q }] },
    ];
    // `hits` follows the query and the notes
  }, [mode, q, hits, notes]);

  const items = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const at = Math.min(selected, Math.max(0, items.length - 1));

  // the ring springs to the selected row, wherever the sections put it
  useLayoutEffect(() => {
    const row = list.current?.querySelector<HTMLElement>(`[data-index="${at}"]`);
    setRing(row ? { top: row.offsetTop, height: row.offsetHeight } : null);
    row?.scrollIntoView({ block: "nearest" });
  }, [at, items]);

  // focus returns to where it was when the palette goes
  useFocusBack(panel, useIsPresent());

  const run = (item: Item | undefined, tab: boolean) => {
    if (!item) return;
    const s = useStore.getState();
    close();
    if (item.kind === "note") s.openNote(item.note.id, tab || toTab ? "tab" : "here");
    else if (item.kind === "template") s.noteFromTemplate(item.note.id);
    else if (item.kind === "create") s.createNote({ title: item.title });
    else item.command.run();
  };

  const key = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (items.length) setSelected((at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
    } else if (e.key === "Enter") run(items[at], matchKeys(e.nativeEvent, "Mod+Enter", platform));
    else if (e.key === "Escape") close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const notebook = (id: Id | null) => (id ? (byId[id]?.name ?? "") : "");
  let index = -1;

  return (
    <>
      <motion.div className="pal-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={spring.fade} onPointerDown={close} />
      <motion.div
        ref={panel}
        className="pal"
        role="dialog"
        aria-modal="true"
        aria-label={mode === "templates" ? "New note from a template" : "Search notes and commands"}
        initial={{ opacity: 0, y: -24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -12, scale: 0.98, transition: spring.fade }}
        transition={spring.pop}
        onKeyDown={key}
      >
        <div className="pal-q">
          {mode === "templates" ? <LayoutTemplate /> : <Search />}
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            placeholder={mode === "templates" ? "Pick a template" : toTab ? "Open a note in a new tab" : "Search notes or run a command"}
            aria-label="Search"
            role="combobox"
            aria-expanded="true"
            aria-controls="pal-list"
            aria-activedescendant={items[at] ? `pal-${at}` : undefined}
            spellCheck={false}
            autoComplete="off"
          />
          <Kbd keys="Escape" />
        </div>

        <div className="pal-list" id="pal-list" role="listbox" ref={list}>
          {ring && <motion.div className="pal-ring" initial={false} animate={{ y: ring.top, height: ring.height }} transition={spring.snap} />}
          {sections.map(
            (section) =>
              section.items.length > 0 && (
                <div key={section.label || "create"} role="group" aria-label={section.label || undefined}>
                  {section.label && <div className="pal-label eyebrow">{section.label}</div>}
                  {section.items.map((item) => {
                    index += 1;
                    const i = index;
                    const note = item.kind === "note" || item.kind === "template" ? item.note : null;
                    return (
                      <div
                        key={item.key}
                        id={`pal-${i}`}
                        role="option"
                        aria-selected={i === at}
                        data-index={i}
                        data-kind={item.kind}
                        data-hue={note ? (hueOf(note, folders) ?? "none") : undefined}
                        className="pr"
                        onPointerMove={() => i !== at && setSelected(i)}
                        onClick={(e) => run(item, e.metaKey || e.ctrlKey)}
                      >
                        <span className="pi">
                          {note ? (
                            item.kind === "template" ? <FilePlus2 /> : <i className="dot" />
                          ) : item.kind === "command" ? (
                            <item.command.icon />
                          ) : (
                            <Plus />
                          )}
                        </span>
                        <span className="pt">
                          {item.kind === "note" && (
                            <>
                              <b className="clip" title={item.note.title || undefined}>
                                <Marked at={item.title} fallback={item.note.title || "Untitled"} />
                              </b>
                              <small className="clip">
                                {[notebook(item.note.folder), item.text ? "" : whenShort(item.note.updated)].filter(Boolean).join(" · ")}
                                {item.text && (
                                  <>
                                    {notebook(item.note.folder) && " · "}
                                    <Marked at={item.text} fallback="" />
                                  </>
                                )}
                              </small>
                            </>
                          )}
                          {item.kind === "template" && (
                            <>
                              <b className="clip">{item.note.title || "Untitled"}</b>
                              <small className="clip">{excerptOf(item.note.body, 80) || "An empty template"}</small>
                            </>
                          )}
                          {item.kind === "command" && (
                            <b className="clip">
                              <Marked at={markTitle(item.command.title, q)} fallback={item.command.title} />
                            </b>
                          )}
                          {item.kind === "create" && <b className="clip">Create note “{item.title}”</b>}
                        </span>
                        {item.kind === "command" && keysOf(item.command.id, keymap) && <Kbd keys={keysOf(item.command.id, keymap)!} />}
                      </div>
                    );
                  })}
                </div>
              ),
          )}
          {items.length === 0 && (
            <p className="pal-none">
              {mode === "templates"
                ? "No templates yet. Save a note as a template from its menu, or make one under Templates."
                : "Nothing found."}
            </p>
          )}
        </div>

        {mode === "templates" && items[at]?.kind === "template" && (
          <div className="pal-preview" aria-label="Preview of the template">
            <b className="clip">{(items[at] as Extract<Item, { kind: "template" }>).note.title || "Untitled"}</b>
            <pre>{(items[at] as Extract<Item, { kind: "template" }>).note.body.split("\n").slice(0, 9).join("\n") || "An empty template"}</pre>
          </div>
        )}

        <div className="pal-foot">
          <Kbd keys="ArrowUp" />
          <Kbd keys="ArrowDown" />
          <span>Move</span>
          <kbd className="kbd pal-enter">
            <CornerDownLeft />
          </kbd>
          <span>{mode === "templates" ? "New note" : "Open"}</span>
          {mode === "all" && (
            <>
              <Kbd keys="Mod+Enter" />
              <span>New tab</span>
            </>
          )}
          <span className="grow" />
          <span>{items.length === 1 ? "1 result" : `${items.length} results`}</span>
        </div>
      </motion.div>
    </>
  );
}
