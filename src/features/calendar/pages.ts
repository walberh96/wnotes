/**
 * The months on the table while a page turns. Each page lies in a slot of one strip, the next
 * month one slot to the right; the strip slides until the slot in front (`at`) is in the middle.
 * A month keeps its page while it is in flight, so going back and forth reuses what is drawn,
 * and at rest one page is left. Pure functions.
 */
export interface Page {
  slot: number;
  /** Year × 12 + month. */
  month: number;
}

export interface Deck {
  /** By slot. Months grow with slots, so a month has one page. */
  pages: Page[];
  /** The slot the strip is going to. */
  at: number;
}

/** How far from the strip's position a page can still be seen, in slots. */
const SIGHT = 1.5;

export const start = (month: number): Deck => ({ pages: [{ slot: 0, month }], at: 0 });

export const front = (deck: Deck): Page => deck.pages.find((p) => p.slot === deck.at)!;

/**
 * Turns to `month`: always one slot over in the direction of travel, however many months away
 * it is. `pos` is where the strip is now, between slots while it moves.
 */
export function turn(deck: Deck, month: number, pos: number): Deck {
  const from = front(deck).month;
  if (month === from) return deck;
  const dir = month > from ? 1 : -1;
  const at = deck.at + dir;
  // a page already lying ahead stays only when it is the month asked for: otherwise what lies
  // that way belongs to another journey
  const same = deck.pages.some((p) => p.slot === at && p.month === month);
  const ahead = (p: Page) => (p.slot - deck.at) * dir > 0;
  const seen = (p: Page) => Math.abs(p.slot - pos) < SIGHT || (p.slot - pos) * (at - p.slot) >= 0;
  const pages = deck.pages.filter((p) => p.slot !== at && (same || !ahead(p)) && seen(p));
  return { at, pages: [...pages, { slot: at, month }].sort((a, b) => a.slot - b.slot) };
}

/** The strip came to rest: only the page in front is left. */
export const settle = (deck: Deck): Deck => (deck.pages.length === 1 ? deck : { at: deck.at, pages: [front(deck)] });
