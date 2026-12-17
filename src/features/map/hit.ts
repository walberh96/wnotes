/** Which note is under the pointer. */

/** A disc as it is on the screen: its center and radius, in pixels. */
interface Disc {
  sx: number;
  sy: number;
  sr: number;
}

/** The disc that holds the point, the nearest center when several do. `reach` widens each disc,
 *  so a small note is not a small target. */
export function hit<T extends Disc>(discs: readonly T[], x: number, y: number, reach = 0): T | null {
  let found: T | null = null;
  let best = Infinity;
  for (const d of discs) {
    const dx = d.sx - x;
    const dy = d.sy - y;
    const far = dx * dx + dy * dy;
    const r = d.sr + reach;
    if (far <= r * r && far < best) {
      best = far;
      found = d;
    }
  }
  return found;
}
