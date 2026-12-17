/** Where the card of a lit note goes: beside it, on the side where it covers the least of what is lit. */

/** A note on the screen: its center and radius, in pixels. */
export interface Spot {
  x: number;
  y: number;
  r: number;
}

interface Size {
  w: number;
  h: number;
}

export type CardSide = "right" | "left" | "below" | "above";
/** Tried in this order: a card is expected to the right of what it describes. */
const SIDES: readonly CardSide[] = ["right", "left", "below", "above"];

/** Between the note and its card, and between the card and the map's edge. */
const GAP = 14;
const MARGIN = 8;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));
const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The card's top left corner on that side of the note, pushed inside the map. */
export function cardAt(at: Spot, size: Size, view: Size, side: CardSide): { x: number; y: number } {
  const away = at.r + GAP;
  const x = side === "right" ? at.x + away : side === "left" ? at.x - away - size.w : at.x - size.w / 2;
  const y = side === "below" ? at.y + away : side === "above" ? at.y - away - size.h : at.y - size.h / 2;
  return { x: clamp(x, MARGIN, view.w - size.w - MARGIN), y: clamp(y, MARGIN, view.h - size.h - MARGIN) };
}

/** The side where the card covers the least of what is lit (`lit`: the boxes of the neighbours'
 *  discs and of every lit title), and never the note itself. */
export function cardSide(at: Spot, size: Size, view: Size, lit: readonly Box[]): CardSide {
  const own = { x: at.x - at.r, y: at.y - at.r, w: at.r * 2, h: at.r * 2 };
  let best: CardSide = "right";
  let least = Infinity;
  for (const side of SIDES) {
    const card = { ...cardAt(at, size, view, side), ...size };
    // pushed back over its own note by the map's edge: the worst place there is
    const cost = (meet(card, own) ? 1000 : 0) + lit.filter((b) => meet(card, b)).length;
    if (cost < least) {
      least = cost;
      best = side;
    }
  }
  return best;
}
