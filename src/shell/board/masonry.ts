/** The board's layout: each card goes to the shortest column; a pinned one spans two. */

export interface Tile {
  id: string;
  /** Columns it takes. */
  span: number;
  height: number;
}

export interface Placed {
  x: number;
  y: number;
  w: number;
}

/** As many columns of at least `min` as fit in `width`, never fewer than one. */
export function columnsFor(width: number, min: number, gap: number): number {
  return Math.max(1, Math.floor((width + gap) / (min + gap)));
}

export function masonry(tiles: Tile[], cols: number, width: number, gap: number): { at: Record<string, Placed>; height: number } {
  const colW = (width - gap * (cols - 1)) / cols;
  const heights = Array.from({ length: cols }, () => 0);
  const at: Record<string, Placed> = {};
  for (const tile of tiles) {
    const span = Math.max(1, Math.min(tile.span, cols));
    // the leftmost place where the tile sits highest
    let col = 0;
    let top = Infinity;
    for (let c = 0; c <= cols - span; c++) {
      const y = Math.max(...heights.slice(c, c + span));
      if (y < top) {
        top = y;
        col = c;
      }
    }
    at[tile.id] = { x: col * (colW + gap), y: top, w: colW * span + gap * (span - 1) };
    for (let c = col; c < col + span; c++) heights[c] = top + tile.height + gap;
  }
  return { at, height: Math.max(0, Math.max(...heights) - gap) };
}
