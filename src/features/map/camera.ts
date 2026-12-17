/** The camera's math: where a point of the graph lands on the screen, and how a view is framed. */
import { lerp } from "../../ui/motion";

/** A point of the graph `(x, y)` is drawn at `(x * k + this.x, y * k + this.y)`. */
export interface Camera {
  k: number;
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number;
}

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The room kept free around what is framed: the bar above, titles below. */
export interface Pad {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const MIN_K = 0.12;
export const MAX_K = 4;
/** Framing never zooms past this: a handful of notes should not fill the window. */
export const FIT_MAX_K = 1.5;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

export const toScreen = (c: Camera, x: number, y: number) => ({ x: x * c.k + c.x, y: y * c.k + c.y });
export const toWorld = (c: Camera, sx: number, sy: number) => ({ x: (sx - c.x) / c.k, y: (sy - c.y) / c.k });

/** Zooms by `factor` keeping the point of the graph under `(sx, sy)` where it is. */
export function zoomAt(c: Camera, sx: number, sy: number, factor: number): Camera {
  const k = clamp(c.k * factor, MIN_K, MAX_K);
  const f = k / c.k;
  return { k, x: sx - (sx - c.x) * f, y: sy - (sy - c.y) * f };
}

/** The box around discs, their radius included; `null` for none. */
export function boundsOf(discs: Iterable<{ x: number; y: number; r: number }>): Bounds | null {
  let b: Bounds | null = null;
  for (const d of discs) {
    if (!b) b = { x0: d.x - d.r, y0: d.y - d.r, x1: d.x + d.r, y1: d.y + d.r };
    else {
      b.x0 = Math.min(b.x0, d.x - d.r);
      b.y0 = Math.min(b.y0, d.y - d.r);
      b.x1 = Math.max(b.x1, d.x + d.r);
      b.y1 = Math.max(b.y1, d.y + d.r);
    }
  }
  return b;
}

/** The camera that shows all of `b`, centered in what the padding leaves of the view. */
export function fit(b: Bounds, view: Size, pad: Pad, maxK = FIT_MAX_K): Camera {
  const w = Math.max(1, view.w - pad.left - pad.right);
  const h = Math.max(1, view.h - pad.top - pad.bottom);
  const k = clamp(Math.min(w / Math.max(b.x1 - b.x0, 1), h / Math.max(b.y1 - b.y0, 1)), MIN_K, maxK);
  return { k, x: pad.left + w / 2 - ((b.x0 + b.x1) / 2) * k, y: pad.top + h / 2 - ((b.y0 + b.y1) / 2) * k };
}

/** The camera with the point `(x, y)` of the graph in the middle of what the padding leaves. */
export function centerOn(x: number, y: number, k: number, view: Size, pad: Pad): Camera {
  return { k, x: (pad.left + view.w - pad.right) / 2 - x * k, y: (pad.top + view.h - pad.bottom) / 2 - y * k };
}

/** Between two cameras: the zoom moves in ratios, the point in the view's middle in a straight line. */
export function mix(a: Camera, b: Camera, p: number, view: Size): Camera {
  const k = a.k * Math.pow(b.k / a.k, p);
  const from = toWorld(a, view.w / 2, view.h / 2);
  const to = toWorld(b, view.w / 2, view.h / 2);
  return { k, x: view.w / 2 - lerp(from.x, to.x, p) * k, y: view.h / 2 - lerp(from.y, to.y, p) * k };
}

/** A spring's travel from 0 to 1 as `p` goes from 0 to 1: about 3% past the end, then back. */
export function spring(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const damping = 0.75;
  const w = 8.3 * p;
  const wd = w * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-damping * w) * (Math.cos(wd) + (damping / Math.sqrt(1 - damping * damping)) * Math.sin(wd));
}

/** True when the two cameras draw the same picture, to less than a pixel. */
export function same(a: Camera, b: Camera): boolean {
  return Math.abs(a.x - b.x) < 0.2 && Math.abs(a.y - b.y) < 0.2 && Math.abs(a.k / b.k - 1) < 0.0005;
}
