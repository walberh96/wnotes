/** Which titles the map shows: the ones that matter at this zoom, and never two on top of each other. */

/** Where a title sits by its disc. */
export type Side = "below" | "above" | "right" | "left";
/** Tried in this order: under the disc is where a title is expected. */
const SIDES: readonly Side[] = ["below", "above", "right", "left"];

/** A note in view, as it is on the screen: it may carry its title, and its disc is in the way of others'. */
export interface Tag {
  id: string;
  /** The disc's center and radius, in pixels. */
  x: number;
  y: number;
  r: number;
  /** The title's width, in pixels. */
  w: number;
  /** The more it matters the higher: its links, raised for a lit or matched note. */
  rank: number;
  /** Shown whatever the zoom: the hovered note, its neighbours, a match, the open note. */
  must: boolean;
  /** Where its title was last, tried first so a title does not hop about. */
  side?: Side;
}

export const LABEL_H = 14;
/** Between a disc and its title. */
export const LABEL_GAP = 4;
/** From this zoom on, every note wants its title. */
export const ALL_AT = 1.6;
/** A disc this large on the screen wants its title at any zoom. */
const LARGE = 8.5;
/** The most linked notes in view want theirs too, so an overview is never bare: one in six, up to ten. */
const LEADERS = 10;
/** A title keeps this much clear of the next one. */
const CLEAR = 3;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The title's box: centered under the disc or over it, or beside it. */
export function boxOf(t: Pick<Tag, "x" | "y" | "r" | "w">, side: Side = "below"): Box {
  const away = t.r + LABEL_GAP;
  if (side === "right" || side === "left") return { x: side === "right" ? t.x + away : t.x - away - t.w, y: t.y - LABEL_H / 2, w: t.w, h: LABEL_H };
  return { x: t.x - t.w / 2, y: side === "below" ? t.y + away : t.y - away - LABEL_H, w: t.w, h: LABEL_H };
}

/**
 * The notes that want their title at this zoom, the most important first. `firm`: it wants it
 * for what it is (lit, large, among the most linked), not only because the zoom is close.
 */
export function wanting(tags: readonly Tag[], k: number, all = k >= ALL_AT): { tag: Tag; firm: boolean }[] {
  const sorted = [...tags].sort((a, b) => Number(b.must) - Number(a.must) || b.rank - a.rank || (a.id < b.id ? -1 : 1));
  let leaders = Math.min(LEADERS, Math.ceil(tags.length / 6));
  return sorted.flatMap((tag) => {
    const firm = tag.must || tag.r >= LARGE || (tag.rank >= 2 && leaders-- > 0);
    return firm || all ? [{ tag, firm }] : [];
  });
}

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.w + CLEAR && b.x < a.x + a.w + CLEAR && a.y < b.y + b.h + CLEAR && b.y < a.y + a.h + CLEAR;

/** How many other notes' discs a title's box would cover. */
function covered(box: Box, own: Tag, tags: readonly Tag[]): number {
  let n = 0;
  for (const t of tags) {
    if (t === own) continue;
    const dx = t.x - Math.max(box.x, Math.min(t.x, box.x + box.w));
    const dy = t.y - Math.max(box.y, Math.min(t.y, box.y + box.h));
    if (dx * dx + dy * dy < t.r * t.r) n++;
  }
  return n;
}

/** What going past the view's edge costs a place, in covered notes: a cut title is worse than a covered disc. */
const CUT = 3;

/**
 * The titles to draw and where: taken in order of importance, each kept only when it lands on
 * none of those kept before it. Of the free places around its disc, the one that covers the
 * fewest other notes and stays inside the view (`view`, in pixels). A title that matters for
 * what its note is may cover a disc when it must; one that shows only because the zoom is
 * close needs a clean place, or it is dropped.
 */
export function titlesOf(tags: readonly Tag[], k: number, all?: boolean, view?: { w: number; h: number }): Map<string, Side> {
  const kept: Box[] = [];
  const out = new Map<string, Side>();
  for (const { tag: t, firm } of wanting(tags, k, all)) {
    let best: { side: Side; box: Box; cost: number } | null = null;
    for (const side of t.side ? [t.side, ...SIDES.filter((x) => x !== t.side)] : SIDES) {
      const box = boxOf(t, side);
      if (kept.some((o) => overlap(box, o))) continue;
      const cut = view && (box.x < 0 || box.y < 0 || box.x + box.w > view.w || box.y + box.h > view.h);
      const cost = covered(box, t, tags) + (cut ? CUT : 0);
      if (!best || cost < best.cost) best = { side, box, cost };
      if (!cost) break;
    }
    if (!best || (best.cost && !firm)) continue;
    kept.push(best.box);
    out.set(t.id, best.side);
  }
  return out;
}
