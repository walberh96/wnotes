/** The shared-element morph: the sheet is drawn from one box to another (FLIP), its content
 *  never stretched. A card grows into the sheet, the sheet shrinks back, focus mode opens. */
import { animate } from "motion/react";
import type { Transition } from "motion/react";
import { lerp } from "../../ui/motion";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Frame {
  /** The sheet: moved and scaled from its own box to the box drawn. */
  sheet: string;
  /** Its clip's rounding, undone for the scale so the corners stay round. */
  clip: string;
  /** Its content, scaled back so it is never stretched. */
  inner: string;
  /** How much of the content and of the shadow shows. */
  contentOpacity: number;
  shadowOpacity: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * One frame of the morph at progress `p` (0 at box `a`, 1 at box `b`; a spring goes a little
 * past 1). `own` is the box the sheet has by layout. `fade`: 1 the content comes in (opening),
 * -1 it goes out early (closing), 0 it stays (focus mode).
 */
export function morphFrame(a: Rect, b: Rect, own: Rect, radiusA: number, radiusB: number, p: number, fade: -1 | 0 | 1): Frame {
  const sx = Math.max(0.001, lerp(a.w, b.w, p) / own.w);
  const sy = Math.max(0.001, lerp(a.h, b.h, p) / own.h);
  const r = Math.max(0, lerp(radiusA, radiusB, p));
  const t = clamp01(p);
  return {
    sheet: `translate(${lerp(a.x, b.x, p) - own.x}px, ${lerp(a.y, b.y, p) - own.y}px) scale(${sx}, ${sy})`,
    clip: `inset(0 round ${r / sx}px / ${r / sy}px)`,
    inner: `scale(${1 / sx}, ${1 / sy})`,
    contentOpacity: fade > 0 ? clamp01((t - 0.16) / 0.34) : fade < 0 ? clamp01(1 - t / 0.24) : 1,
    shadowOpacity: fade > 0 ? t : fade < 0 ? 1 - t : 1,
  };
}

export interface Parts {
  sheet: HTMLElement;
  clip: HTMLElement;
  inner: HTMLElement;
  shadow: HTMLElement;
}

function paint(parts: Parts, f: Frame) {
  parts.sheet.style.transform = f.sheet;
  parts.clip.style.clipPath = f.clip;
  parts.inner.style.transform = f.inner;
  parts.inner.style.opacity = String(f.contentOpacity);
  parts.shadow.style.opacity = String(f.shadowOpacity);
}

/** The sheet as its stylesheet draws it, with nothing of a morph left on it. */
export function rest(parts: Parts) {
  parts.sheet.style.transform = "";
  parts.clip.style.clipPath = "";
  parts.inner.style.transform = "";
  parts.inner.style.opacity = "";
  parts.shadow.style.opacity = "";
}

/** Plays the morph; returns how to stop it. `done` runs when it arrives, not when stopped.
 *  `keep`: the last frame stays painted (a sheet that closed is about to be removed). */
export function morph(
  parts: Parts,
  a: Rect,
  b: Rect,
  own: Rect,
  radius: [number, number],
  transition: Transition,
  fade: -1 | 0 | 1,
  done?: () => void,
  keep = false,
): () => void {
  paint(parts, morphFrame(a, b, own, radius[0], radius[1], 0, fade));
  const run = animate(0, 1, {
    ...transition,
    onUpdate: (p) => paint(parts, morphFrame(a, b, own, radius[0], radius[1], p, fade)),
    onComplete: () => {
      if (!keep) rest(parts);
      done?.();
    },
  });
  return () => run.stop();
}
