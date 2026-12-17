import { motion } from "motion/react";
import { useMemo } from "react";
import { useFolders } from "../../core/hooks";
import { descendantIds } from "../../core/select";
import { spring } from "../../ui/motion";
import { Board } from "./Board";
import { ByDue } from "./ByDue";
import { ByNote } from "./ByNote";
import { Empty } from "./Empty";
import { Header } from "./Header";
import { useEntries, useHeld, useNow } from "./hooks";
import { filter, sections, tagsOf } from "./model";
import { hash, usePrefs } from "./prefs";
import "./screen.css";

/** Every task of the open vault, as a list or as a board. */
export function TasksScreen() {
  const all = useEntries();
  const folders = useFolders();
  const prefs = usePrefs();
  const now = useNow();
  const { place, change } = useHeld();

  // the layout keeps a notebook and a tag as numbers: the ones of another vault match nothing here
  const folder = useMemo(() => folders.find((f) => hash(f.id) === prefs.folder) ?? null, [folders, prefs.folder]);
  const tags = useMemo(() => tagsOf(all), [all]);
  const tag = tags.find((t) => hash(t.toLowerCase()) === prefs.tag) ?? null;
  const entries = useMemo(() => filter(all, folder && descendantIds(folders, folder.id), tag), [all, folders, folder, tag]);

  const counts = useMemo(() => {
    const s = sections(entries, now, place);
    return { overdue: s.overdue.length, today: s.today.length, open: entries.length - s.done.length, done: s.done.length };
  }, [entries, now, place]);

  const view = prefs.board ? "board" : prefs.byNote ? "note" : "due";
  const none = all.length === 0 ? "vault" : entries.length === 0 ? "filter" : !prefs.board && !prefs.done && counts.open === 0 ? "done" : null;

  return (
    <section className="tk" aria-label="Tasks">
      <Header prefs={prefs} counts={counts} folders={folders} folder={folder} tags={tags} tag={tag} />
      {none ? (
        <Empty key={none} kind={none} />
      ) : (
        // a view arrives at its top (the key); layoutScroll: a row that slides to its new place
        // counts from where the list is scrolled to
        <motion.div key={view} layoutScroll className="tk-scroll" data-view={view} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={spring.pop}>
          {view === "board" ? (
            <Board entries={entries} now={now} place={place} onState={change} />
          ) : view === "note" ? (
            <ByNote entries={entries} now={now} place={place} showDone={prefs.done} onState={change} />
          ) : (
            <ByDue entries={entries} now={now} place={place} showDone={prefs.done} doneOpen={prefs.doneOpen} onState={change} />
          )}
        </motion.div>
      )}
    </section>
  );
}
