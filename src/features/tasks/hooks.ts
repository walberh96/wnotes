/** The vault's tasks as the screen wants them, and the beat between a check and its move. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFolders, useNotes } from "../../core/hooks";
import type { TaskState } from "../../core/markdown";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { entriesOf, noteEntries, sign, type Entry, type Place } from "./model";
import { ms } from "./token";

/** The same array while what it draws is the same, so that typing in a note redraws nothing here. */
function useStable(entries: Entry[]): Entry[] {
  const kept = useRef<{ entries: Entry[]; sign: string } | null>(null);
  if (kept.current?.entries !== entries) {
    const next = sign(entries);
    if (next !== kept.current?.sign) kept.current = { entries, sign: next };
  }
  return kept.current!.entries;
}

/** Every task of the open vault. */
export function useEntries(): Entry[] {
  const notes = useNotes();
  const folders = useFolders();
  return useStable(useMemo(() => entriesOf(notes, folders), [notes, folders]));
}

/** One note's tasks, whatever state the note is in. */
export function useNoteEntries(id: Id): Entry[] {
  const note = useStore((s) => s.notes[id]);
  const folders = useFolders();
  return useStable(useMemo(() => (note ? noteEntries(note, folders) : []), [note, folders]));
}

/** The time, read again every minute: a task turns overdue while the screen is open. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * Changing a task's state from its box: the note changes at once, and the task stays where it
 * is drawn while its box fills (`--t-snap`), then goes where it now belongs.
 */
export function useHeld(): { place: Place; change(entry: Entry, state: TaskState): void } {
  const [held, setHeld] = useState<ReadonlyMap<string, TaskState>>(new Map());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const change = useCallback((entry: Entry, state: TaskState) => {
    if (state === entry.task.state) return;
    // a second click before the first has settled keeps the first place, and waits again
    setHeld((m) => (m.has(entry.key) ? m : new Map(m).set(entry.key, entry.task.state)));
    useStore.getState().setTask(entry.note.id, entry.task.line, state);
    clearTimeout(timers.current.get(entry.key));
    const settle = () =>
      setHeld((m) => {
        const next = new Map(m);
        next.delete(entry.key);
        return next;
      });
    timers.current.set(entry.key, setTimeout(settle, ms("--t-snap")));
  }, []);
  const place = useMemo<Place>(() => (e) => held.get(e.key) ?? e.task.state, [held]);
  return { place, change };
}
