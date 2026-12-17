/** Every spring and every wait of the window, and the one place reduced motion is honoured. */
import type { Transition } from "motion/react";

export const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** What a spring becomes for a person who asked for less motion: a short fade. */
const quick: Transition = { duration: 0.12, ease: "easeOut" };

/** `seconds`: when it first arrives; `bounce`: how far past it goes (0 none). */
const s = (seconds: number, bounce: number): Transition =>
  reduced ? quick : { type: "spring", visualDuration: seconds, bounce };

export const spring = {
  /** Things that land: a dealt card, the palette, a menu, an orb. */
  pop: s(0.24, 0.42),
  /** The sheet coming back to its card. */
  mid: s(0.24, 0.28),
  /** The card growing into the sheet, focus mode. */
  soft: s(0.26, 0.2),
  /** The selection ring, a row sliding to its place. */
  snap: s(0.18, 0.3),
  /** Things that only appear or go. */
  fade: { duration: 0.16, ease: "easeOut" } as Transition,
  /** A card's face coming back over the sheet as it closes: late, so the sheet's text goes first. */
  late: { duration: reduced ? 0.12 : 0.3, ease: "easeOut", times: [0, 0.35, 1] } as Transition,
};

/** Seconds between neighbours that arrive one after another. */
export const stagger = reduced ? { deal: 0, bar: 0, orb: 0 } : { deal: 0.035, bar: 0.028, orb: 0.07 };

/** Seconds the first card waits after the bar above it has started to arrive. */
export const DEAL_AFTER = reduced ? 0 : 0.06;

/** How many cards are dealt one by one; the rest are simply there. */
export const DEAL_MAX = 24;

/** The unlock: the orb pulses, its color floods the window, the workspace opens through it. Seconds. */
export const flood = reduced
  ? { pulse: 0, grow: 0.12, growAt: 0, reveal: 0.12, revealAt: 0.1, dealAt: 0.1 }
  : { pulse: 0.36, grow: 0.46, growAt: 0.26, reveal: 0.58, revealAt: 0.62, dealAt: 0.74 };
/** The same without the pulse, for a vault that has no password. */
export const floodShort = reduced
  ? flood
  : { pulse: 0, grow: 0.36, growAt: 0, reveal: 0.5, revealAt: 0.28, dealAt: 0.38 };

/** Waits, in milliseconds. */
export const wait = {
  tooltip: 450,
  toast: 4200,
  /** The beat between picking an unprotected vault and its opening. */
  pick: reduced ? 0 : 260,
  /** How long the copied mark stays. */
  copied: 1600,
  /** After a board is dealt, before the cards further down start to be made; then between batches. */
  settle: 1100,
  trickle: 90,
  /** The least time between two toasts about another computer's changes. */
  remote: 5000,
};

/** For `<MotionConfig>`: transforms stop and fades stay when the system asks for less motion. */
export const motionConfig = { reducedMotion: "user" as const };

export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

/** A wrong password: the field says no. */
export const shake = {
  x: reduced ? [0, 0] : [0, -9, 8, -6, 5, -2, 0],
  transition: { duration: 0.42, ease: "easeOut" } as Transition,
};
