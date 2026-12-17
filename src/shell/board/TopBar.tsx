import { ArrowUpDown, CalendarCheck, ChevronDown, LayoutDashboard, LayoutTemplate, Plus, Rows3, Search, SquarePlus } from "lucide-react";
import { useMemo } from "react";
import { useFolders, useNotes } from "../../core/hooks";
import { alive, buildTree, countByFolder } from "../../core/select";
import { useStore } from "../../core/store";
import type { Sort } from "../../core/types";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { Enter } from "../../ui/Enter";
import { IconButton } from "../../ui/IconButton";
import { Kbd } from "../../ui/Kbd";
import { openMenu } from "../../ui/menuState";
import { newNote, setView, viewOf } from "../actions";
import { keysOf, useKeysOf } from "../commands";
import { useArrival } from "../frame/arrival";
import { ui } from "../ui";
import { DropChip } from "./DropChip";
import "./board.css";

export const SORTS: { sort: Sort; label: string }[] = [
  { sort: "updated", label: "Last edited" },
  { sort: "created", label: "Created" },
  { sort: "title", label: "Title" },
  { sort: "manual", label: "By hand" },
];

function sortMenu(at: Element) {
  const s = useStore.getState();
  openMenu(
    at,
    [
      { heading: "Sort by" },
      ...SORTS.map(({ sort, label }) => ({ label, checked: s.settings.sort === sort, run: () => useStore.getState().setVaultSettings({ sort }) })),
      { separator: true as const },
      { heading: "Density" },
      { label: "Comfortable", checked: s.settings.density === "comfortable", run: () => useStore.getState().setVaultSettings({ density: "comfortable" }) },
      { label: "Compact", checked: s.settings.density === "compact", run: () => useStore.getState().setVaultSettings({ density: "compact" }) },
    ],
    "Sort and density",
    "bottom-end",
  );
}

/** The ways to start a note, beside the New note button. */
function newMenu(at: Element) {
  const keymap = useStore.getState().app.keymap;
  openMenu(
    at,
    [
      { label: "New note", icon: SquarePlus, keys: keysOf("note.new", keymap) ?? undefined, run: newNote },
      { label: "New note from template…", icon: LayoutTemplate, keys: keysOf("note.from-template", keymap) ?? undefined, run: () => ui({ palette: "templates" }) },
      { label: "Today's note", icon: CalendarCheck, keys: keysOf("note.today", keymap) ?? undefined, run: () => void useStore.getState().openDaily() },
    ],
    "Ways to start a note",
    "bottom-end",
  );
}

/** Over the board: the vault's name, where to look (all, pinned, each notebook), search,
 *  how the notes are ordered and drawn, and a new note. */
export function TopBar() {
  const name = useStore((s) => s.current?.name ?? "");
  const scope = useStore((s) => s.scope);
  const view = useStore((s) => viewOf(s.settings.views, s.scope));
  const notes = useNotes();
  const folders = useFolders();
  const delay = useArrival();
  const searchKeys = useKeysOf("search");
  const newKeys = useKeysOf("note.new");
  const viewKeys = useKeysOf("view.toggle");

  const roots = useMemo(() => buildTree(folders), [folders]);
  const counts = useMemo(() => countByFolder(notes, folders), [notes, folders]);
  const living = useMemo(() => notes.filter(alive), [notes]);
  const go = useStore.getState().setScope;

  return (
    <header className="bar">
      <Enter y={-10} order={0} delay={delay} className="bar-name">
        <h1 className="vname clip" title={name}>
          {name}
        </h1>
      </Enter>
      <Enter y={-10} order={2} delay={delay} className="bar-chips">
        <Chip on={scope.kind === "all"} count={living.length} onClick={() => go({ kind: "all" })}>
          All
        </Chip>
        <Chip on={scope.kind === "pinned"} count={living.filter((n) => n.pinned).length} onClick={() => go({ kind: "pinned" })}>
          Pinned
        </Chip>
        {roots.map((f) => (
          <DropChip
            key={f.id}
            folder={f}
            on={scope.kind === "folder" && scope.id === f.id}
            count={counts.get(f.id) ?? 0}
            onClick={() => go({ kind: "folder", id: f.id })}
          />
        ))}
      </Enter>
      <Enter y={-10} order={5} delay={delay} className="bar-tools">
        <button type="button" className="find" onClick={() => ui({ palette: "all" })} aria-label="Search notes and commands">
          <Search />
          <span>Search</span>
          {searchKeys && <Kbd keys={searchKeys} />}
        </button>
        <IconButton icon={ArrowUpDown} label="Sort and density" aria-haspopup="menu" onClick={(e) => sortMenu(e.currentTarget)} />
        <div className="seg" role="group" aria-label="View">
          <IconButton icon={LayoutDashboard} label="Board" keys={viewKeys} active={view === "board"} onClick={() => setView("board")} />
          <IconButton icon={Rows3} label="List" keys={viewKeys} active={view === "list"} onClick={() => setView("list")} />
        </div>
        <div className="bar-new-group">
          <Button variant="primary" icon={Plus} onClick={newNote} data-tip="New note" data-keys={newKeys} className="bar-new">
            New note
          </Button>
          <button type="button" className="bar-new-more" aria-label="More ways to start a note" aria-haspopup="menu" data-tip="From a template, or today's note" onClick={(e) => newMenu(e.currentTarget)}>
            <ChevronDown />
          </button>
        </div>
      </Enter>
    </header>
  );
}
