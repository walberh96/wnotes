import { AnimatePresence } from "motion/react";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import type { Pad } from "./camera";
import { cardAt, cardSide, type CardSide } from "./card";
import { createMap, type MapEngine } from "./engine";
import { HoverCard } from "./HoverCard";
import type { MapModel } from "./model";

/** What a bar or a list can ask of the map. */
export type MapHandle = Pick<MapEngine, "fit" | "reset" | "flyTo" | "pan" | "zoom" | "focus" | "nudge">;

interface Props {
  model: MapModel;
  /** The notes a filter leaves; `null` for all. */
  shown?: Set<Id> | null;
  /** The notes a search found; `null` when nothing is searched. */
  matches?: Set<Id> | null;
  /** The note that carries the ring. */
  active?: Id | null;
  /** The small map beside a note: every title, no card, and the ground does not move. */
  local?: boolean;
  /** The room kept free around what is framed. Read once. */
  pad: Pad;
  /** What a screen reader hears for the canvas. */
  label: string;
  /** Kept on the middle of the layout: the message of a vault with no links. */
  children?: ReactNode;
  ref?: Ref<MapHandle>;
}

/** The graph on a canvas. React hands the engine its data and hears which note is lit;
 *  nothing here runs once per frame but the two writes that keep the card beside its note. */
export function MapCanvas({ model, shown = null, matches = null, active = null, local = false, pad, label, children, ref }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const middle = useRef<HTMLDivElement>(null);
  const engine = useRef<MapEngine | null>(null);
  const lit = useRef<Id | null>(null);
  /** The side of its note the card is on: chosen when the note lights, kept while it stays lit. */
  const side = useRef<CardSide>("right");
  const fresh = useRef(false);
  const [pointed, setPointed] = useState<Id | null>(null);

  // a card that is leaving must not take the ref of the one that came: only an element is ever kept
  const keep = (el: HTMLDivElement | null) => {
    if (el) card.current = el;
  };

  /** Puts the card beside its note and the message on the middle, as they are on the screen now. */
  const follow = (choose = false) => {
    const map = engine.current;
    const box = canvas.current;
    if (!map || !box) return;
    const at = lit.current && card.current ? map.spot(lit.current) : null;
    if (at && card.current) {
      const size = { w: card.current.offsetWidth, h: card.current.offsetHeight };
      const view = { w: box.clientWidth, h: box.clientHeight };
      if (choose) side.current = cardSide(at, size, view, map.around(lit.current!));
      const to = cardAt(at, size, view, side.current);
      card.current.style.left = `${to.x}px`;
      card.current.style.top = `${to.y}px`;
    }
    if (middle.current) {
      const mid = map.middle();
      middle.current.style.transform = `translate(${mid.x}px, ${mid.y}px) translate(-50%, -50%)`;
    }
  };

  useEffect(() => {
    const map = createMap(canvas.current!, {
      local,
      pad,
      onPoint: (id) => {
        lit.current = id;
        setPointed(id);
      },
      onOpen: (id, tab) => useStore.getState().openNote(id, tab ? "tab" : "here"),
      onFrame: () => {
        // the first frame after a note lights has put its neighbours' titles in place: the card's side is chosen again
        follow(fresh.current);
        fresh.current = false;
      },
    });
    engine.current = map;
    return () => {
      map.destroy();
      engine.current = null;
    };
    // the engine is made once: its options do not change while the map is up
  }, []);
  useEffect(() => engine.current?.setModel(model), [model]);
  useEffect(() => engine.current?.setShown(shown), [shown]);
  useEffect(() => engine.current?.setMatches(matches), [matches]);
  useEffect(() => engine.current?.setActive(active), [active]);
  // another note is lit: its card picks its side and goes there before it is seen
  useLayoutEffect(() => {
    fresh.current = true;
    follow(true);
  }, [pointed]);

  useImperativeHandle(
    ref,
    () => ({
      fit: () => engine.current?.fit(),
      reset: () => engine.current?.reset(),
      flyTo: (id) => engine.current?.flyTo(id),
      pan: (dx, dy) => engine.current?.pan(dx, dy),
      zoom: (factor) => engine.current?.zoom(factor),
      focus: (id) => engine.current?.focus(id),
      nudge: (id, dx, dy) => engine.current?.nudge(id, dx, dy),
    }),
    [],
  );

  return (
    <div className="map-stage">
      <canvas ref={canvas} className="map-canvas" tabIndex={local ? undefined : 0} role="img" aria-label={label} />
      {children && (
        <div ref={middle} className="map-middle">
          {children}
        </div>
      )}
      {!local && <AnimatePresence>{pointed && <HoverCard key={pointed} id={pointed} ref={keep} />}</AnimatePresence>}
    </div>
  );
}
