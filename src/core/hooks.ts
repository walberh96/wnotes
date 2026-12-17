/** The store's records as the screens want them. Each hook recomputes only when what it reads changes. */
import { useEffect, useMemo, useRef, useState } from "react";
import { SearchIndex, type Hit } from "./search";
import { inScope, sortNotes, tagCounts } from "./select";
import { backend } from "./backend";
import { useStore } from "./store";
import type { Folder, Note } from "./types";

export function useNotes(): Note[] {
  const notes = useStore((s) => s.notes);
  return useMemo(() => Object.values(notes), [notes]);
}

export function useFolders(): Folder[] {
  const folders = useStore((s) => s.folders);
  return useMemo(() => Object.values(folders), [folders]);
}

/** One index for the open vault, kept up to date with its notes. */
const index = new SearchIndex();

/** The hits of a query over the whole vault, best first; empty for an empty query. */
export function useSearch(query: string): Hit[] {
  const notes = useNotes();
  const folders = useFolders();
  return useMemo(() => {
    if (!query.trim()) return [];
    index.sync(notes);
    return index.search(query, folders);
  }, [query, notes, folders]);
}

/** The notes of the scope on screen, in the vault's order; with a query, its hits instead. */
export function useVisibleNotes(): Note[] {
  const notes = useNotes();
  const folders = useFolders();
  const byId = useStore((s) => s.notes);
  const scope = useStore((s) => s.scope);
  const query = useStore((s) => s.query);
  const sort = useStore((s) => s.settings.sort);
  const manualOrder = useStore((s) => s.settings.manualOrder);
  const hits = useSearch(query);
  return useMemo(() => {
    if (query.trim()) return hits.flatMap((h) => (byId[h.id] ? [byId[h.id]] : []));
    return sortNotes(notes.filter((n) => inScope(n, scope, folders)), scope.kind === "trash" ? "updated" : sort, manualOrder);
  }, [query, hits, byId, notes, folders, scope, sort, manualOrder]);
}

export function useTags(): [tag: string, count: number][] {
  const notes = useNotes();
  return useMemo(() => tagCounts(notes), [notes]);
}

const ACTIVITY = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
/** How long before closing the vault the warning shows. */
const WARN_SECONDS = 30;

/**
 * Closes a protected vault after the minutes of quiet the settings ask for, and at once when
 * the computer wakes from sleep. Returns the seconds left once the warning is due, else null;
 * any activity starts the count again.
 */
export function useAutoLock(): number | null {
  const isProtected = useStore((s) => s.status === "open" && (s.current?.protected ?? false));
  const minutes = useStore((s) => s.app.autoLockMinutes);
  const onSleep = useStore((s) => s.app.lockOnSleep);
  const [left, setLeft] = useState<number | null>(null);
  const last = useRef(Date.now());

  useEffect(() => {
    if (!isProtected) {
      setLeft(null);
      return;
    }
    last.current = Date.now();
    let tick = Date.now();
    const lock = () => void useStore.getState().closeVault().catch(() => {});
    const active = () => {
      last.current = Date.now();
      setLeft(null);
    };
    const timer = setInterval(() => {
      const now = Date.now();
      // a tick that comes far too late means the computer slept in between
      const slept = now - tick > 60_000;
      tick = now;
      if (slept && onSleep) return lock();
      if (!minutes) return;
      const remaining = Math.ceil((last.current + minutes * 60_000 - now) / 1000);
      if (remaining <= 0) lock();
      else setLeft(remaining <= WARN_SECONDS ? remaining : null);
    }, 1000);
    ACTIVITY.forEach((e) => window.addEventListener(e, active, { passive: true }));
    return () => {
      clearInterval(timer);
      ACTIVITY.forEach((e) => window.removeEventListener(e, active));
    };
  }, [isProtected, minutes, onSleep]);

  return left;
}

/**
 * The privacy screen: while the setting is on, the window is kept out of screen captures, and
 * this returns true when the window is not in front, for the notes to be blurred.
 */
export function usePrivacyScreen(): boolean {
  const on = useStore((s) => s.app.privacyScreen);
  const [away, setAway] = useState(false);
  useEffect(() => {
    void backend().then((b) => b.setContentProtected(on)).catch(() => {});
    if (!on) {
      setAway(false);
      return;
    }
    const leave = () => setAway(true);
    const back = () => setAway(false);
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    return () => {
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
    };
  }, [on]);
  return on && away;
}
