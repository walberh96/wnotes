import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { hueOf } from "../../core/select";
import { useFolders } from "../../core/hooks";
import { useStore } from "../../core/store";
import type { Note } from "../../core/types";
import { DEAL_AFTER, DEAL_MAX, reduced, stagger, wait } from "../../ui/motion";
import { useArrival } from "../frame/arrival";
import { CardSlot } from "./CardSlot";
import { columnsFor, masonry } from "./masonry";
import { noteClick } from "./useNoteClick";
import "./board.css";

const GAP = 14;
/** The narrowest a column gets, by density. */
const MIN = { comfortable: 264, compact: 212 };
/** How many cards are rendered at first, and how many more at a time after that. */
const FIRST = 48;
const STEP = 12;
/** Up to this many, the rest are rendered a few at a time while nothing else happens, so that
 *  scrolling never has to make cards; past it, more come only as the end nears. */
const AHEAD = 480;
/** A card's height before it is measured: it only decides where an unseen card waits. */
const GUESS = 180;
const TILTS = [3, -2.5, 2, -4, 3.5, -2, 2.5, -3];

/** The masonry board. Only the first cards are rendered; more come as the end nears. */
export const Cards = memo(function Cards({ notes }: { notes: Note[] }) {
  const folders = useFolders();
  const byId = useStore((s) => s.folders);
  const density = useStore((s) => s.settings.density);
  const selected = useStore((s) => s.selected);
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [limit, setLimit] = useState(FIRST);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [settled, setSettled] = useState(false);
  const [, remeasure] = useReducer((n: number) => n + 1, 0);
  const arrival = useArrival();

  const shown = useMemo(() => notes.slice(0, limit), [notes, limit]);
  const cols = columnsFor(width, MIN[density], GAP);
  const span = (n: Note) => (n.pinned && cols >= 2 ? 2 : 1);
  const layout = useMemo(
    () => masonry(shown.map((n) => ({ id: n.id, span: n.pinned && cols >= 2 ? 2 : 1, height: heights[n.id] ?? GUESS })), cols, width, GAP),
    [shown, cols, width, heights],
  );

  // the board's width, and the faces arriving, change every card's height
  useLayoutEffect(() => {
    const el = inner.current!;
    setWidth(el.clientWidth);
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    document.fonts.addEventListener("loadingdone", remeasure);
    return () => {
      seen.disconnect();
      document.fonts.removeEventListener("loadingdone", remeasure);
    };
  }, []);

  // after every render: read each card's height, and lay out again if one changed
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el || !width) return;
    const next: Record<string, number> = {};
    let changed = false;
    for (const slot of el.children as HTMLCollectionOf<HTMLElement>) {
      const id = slot.dataset.id;
      if (!id) continue;
      next[id] = (slot.firstElementChild as HTMLElement).offsetHeight;
      if (heights[id] !== next[id]) changed = true;
    }
    if (changed) setHeights(next);
    else if (!settled) requestAnimationFrame(() => setSettled(true));
  });

  // more cards when the end is near, or when the ones rendered do not fill the board
  const more = useCallback(() => {
    const el = scroller.current;
    if (el && el.scrollTop + el.clientHeight > el.scrollHeight - 900) setLimit((l) => (l < notes.length ? l + STEP : l));
  }, [notes.length]);
  useEffect(more, [more, layout.height]);

  // once the first hand has landed, the cards further down are made in the quiet moments
  useEffect(() => {
    if (!settled || limit >= Math.min(notes.length, AHEAD)) return;
    const timer = setTimeout(() => setLimit((l) => l + STEP), limit === FIRST ? wait.settle : wait.trickle);
    return () => clearTimeout(timer);
  }, [settled, limit, notes.length]);

  const click = useCallback((e: MouseEvent, id: string) => noteClick(e, id, notes.map((n) => n.id)), [notes]);

  // a card leans a little toward the pointer (3 degrees at most)
  const tilt = (e: PointerEvent) => {
    if (reduced || e.pointerType === "touch" || e.buttons) return;
    const card = (e.target as Element).closest<HTMLElement>(".card");
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.classList.add("tilting");
    card.style.setProperty("--ry", `${(((e.clientX - r.left) / r.width - 0.5) * 6).toFixed(2)}deg`);
    card.style.setProperty("--rx", `${((0.5 - (e.clientY - r.top) / r.height) * 6).toFixed(2)}deg`);
  };
  const level = (e: PointerEvent) => {
    const card = (e.target as Element).closest<HTMLElement>(".card");
    if (!card || card.contains(e.relatedTarget as Node)) return;
    card.classList.remove("tilting");
    card.style.removeProperty("--rx");
    card.style.removeProperty("--ry");
  };

  return (
    <div className="board-scroll" ref={scroller} onScroll={more}>
      <div
        className={`cards ${settled ? "settled" : ""} ${density}`}
        ref={inner}
        style={{ height: layout.height }}
        onPointerMove={tilt}
        onPointerOut={level}
      >
        {width > 0 &&
          shown.map((n, i) => {
            const at = layout.at[n.id];
            const folder = n.folder ? byId[n.folder] : undefined;
            return (
              <CardSlot
                key={n.id}
                note={n}
                hue={hueOf(n, folders)}
                notebook={folder?.name ?? null}
                selected={selected.includes(n.id)}
                wide={span(n) === 2}
                x={at.x}
                y={at.y}
                w={at.w}
                placed={heights[n.id] !== undefined}
                deal={i < DEAL_MAX ? (settled ? 0 : arrival + DEAL_AFTER + i * stagger.deal) : null}
                tilt={TILTS[i % TILTS.length]}
                onClick={click}
              />
            );
          })}
      </div>
    </div>
  );
});
