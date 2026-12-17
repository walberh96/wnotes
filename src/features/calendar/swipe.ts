/** A horizontal swipe on a trackpad, read from its wheel events: one swipe turns one page,
 *  however long it coasts afterwards. Pure functions. */

export interface Swipe {
  /** Horizontal travel since the swipe began, in pixels. */
  sum: number;
  /** The page has turned: the rest of this swipe is its coasting. */
  turned: boolean;
  /** When the last event came. */
  last: number;
}

export const still: Swipe = { sum: 0, turned: false, last: 0 };

/** Pixels of travel that turn the page. */
const TRAVEL = 64;
/** Milliseconds without an event after which the next one starts a new swipe. */
const QUIET = 140;

/**
 * Takes one wheel event. `step`: 1 for the next month, -1 for the previous, 0 for none yet.
 * shortcut: a second swipe made while the first still coasts is taken for its coasting and
 * ignored; telling them apart needs the gesture's phases, which the web's wheel event lacks.
 */
export function swipe(s: Swipe, dx: number, dy: number, time: number): { next: Swipe; step: -1 | 0 | 1 } {
  // a vertical scroll is not ours
  if (Math.abs(dx) <= Math.abs(dy)) return { next: s, step: 0 };
  const from = time - s.last > QUIET ? still : s;
  if (from.turned) return { next: { ...from, last: time }, step: 0 };
  const sum = from.sum + dx;
  if (Math.abs(sum) < TRAVEL) return { next: { sum, turned: false, last: time }, step: 0 };
  return { next: { sum: 0, turned: true, last: time }, step: sum > 0 ? 1 : -1 };
}
