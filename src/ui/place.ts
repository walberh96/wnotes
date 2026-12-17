/** Where a menu, a popover or a tooltip goes so that all of it stays inside the window. */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Side = "bottom-start" | "bottom-end" | "top" | "right";

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));

/** The top left corner of a box of `size` beside `anchor`; it flips to the other side when
 *  that one has more room, and is then pushed inside the window's margin. */
export function place(
  anchor: Box,
  size: { w: number; h: number },
  win: { w: number; h: number },
  side: Side = "bottom-start",
  gap = 6,
  margin = 8,
): { x: number; y: number } {
  let x: number;
  let y: number;
  if (side === "right") {
    const fits = anchor.x + anchor.w + gap + size.w <= win.w - margin;
    x = fits || anchor.x < win.w - anchor.x - anchor.w ? anchor.x + anchor.w + gap : anchor.x - gap - size.w;
    y = anchor.y + anchor.h / 2 - size.h / 2;
  } else {
    const below = win.h - margin - (anchor.y + anchor.h + gap);
    const above = anchor.y - gap - margin;
    const wantsTop = side === "top";
    const top = wantsTop ? above >= size.h || above >= below : below < size.h && above > below;
    y = top ? anchor.y - gap - size.h : anchor.y + anchor.h + gap;
    x =
      side === "bottom-end"
        ? anchor.x + anchor.w - size.w
        : wantsTop
          ? anchor.x + anchor.w / 2 - size.w / 2
          : anchor.x;
  }
  return { x: clamp(x, margin, win.w - size.w - margin), y: clamp(y, margin, win.h - size.h - margin) };
}

/** An element's box, or a point as a box of no size. */
export function boxOf(at: Element | { x: number; y: number } | Box): Box {
  if (at instanceof Element) {
    const r = at.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  return { w: 0, h: 0, ...at };
}
