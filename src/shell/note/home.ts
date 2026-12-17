/** Where a note's card is on the board, for the sheet to grow from and shrink back to. */
import { animate } from "motion/react";
import type { Transition } from "motion/react";
import type { Id } from "../../core/types";
import { spring } from "../../ui/motion";
import type { Rect } from "./morph";

const NUDGE = 12;

/** The card or row of a note in the board behind the sheet, if it is rendered. */
export const faceOf = (host: HTMLElement, id: Id) => host.querySelector<HTMLElement>(`.board [data-note="${id}"]`);

/**
 * The box a note's card rests in, in the host's coordinates, or `null` when the card is not
 * on screen. The board behind the sheet is scaled while it recedes: its scale is undone, and
 * a card on its way to a new place counts as already there.
 */
export function homeOf(host: HTMLElement, id: Id): Rect | null {
  const face = faceOf(host, id);
  const main = host.querySelector<HTMLElement>(".main");
  const inner = host.querySelector<HTMLElement>(".main-in");
  if (!face || !main || !inner) return null;
  const H = host.getBoundingClientRect();
  const L = main.getBoundingClientRect();
  const s = inner.getBoundingClientRect().width / L.width || 1;
  const [ox, oy] = getComputedStyle(inner).transformOrigin.split(" ").map(parseFloat);
  // a point as drawn, back to where it is by layout
  const undo = (x: number, y: number) => ({ x: L.left + ox + (x - L.left - ox) / s - H.left, y: L.top + oy + (y - L.top - oy) / s - H.top });

  let rect: Rect;
  const slot = face.closest<HTMLElement>(".slot");
  if (slot?.parentElement) {
    const c = slot.parentElement.getBoundingClientRect();
    const at = undo(c.left, c.top);
    rect = { x: at.x + Number(slot.dataset.x), y: at.y + Number(slot.dataset.y), w: slot.offsetWidth, h: slot.offsetHeight };
  } else {
    const r = face.getBoundingClientRect();
    rect = { ...undo(r.left, r.top), w: r.width / s, h: r.height / s };
  }
  // scrolled out of the board: there is no card to see
  const top = L.top - H.top;
  if (rect.y + rect.h < top + 40 || rect.y > top + L.height - 40) return null;
  return rect;
}

/** With no card on screen the sheet comes from, and goes to, a slightly smaller self. */
export const fallbackOf = (own: Rect): Rect => ({ x: own.x + own.w * 0.04, y: own.y + own.h * 0.07, w: own.w * 0.92, h: own.h * 0.9 });

/** The neighbours make room: each card steps away from the one that opened. */
export function nudge(host: HTMLElement, id: Id) {
  const face = faceOf(host, id);
  const slot = face?.closest<HTMLElement>(".slot");
  if (!slot) return;
  const ax = Number(slot.dataset.x) + slot.offsetWidth / 2;
  const ay = Number(slot.dataset.y) + slot.offsetHeight / 2;
  for (const other of host.querySelectorAll<HTMLElement>(".board .slot")) {
    const card = other.firstElementChild?.firstElementChild as HTMLElement | null;
    if (!card || other === slot) continue;
    const dx = Number(other.dataset.x) + other.offsetWidth / 2 - ax;
    const dy = Number(other.dataset.y) + other.offsetHeight / 2 - ay;
    const far = Math.hypot(dx, dy) || 1;
    card.style.transform = `translate(${((dx / far) * NUDGE).toFixed(1)}px, ${((dy / far) * NUDGE).toFixed(1)}px)`;
  }
}

export function unnudge(host: HTMLElement) {
  for (const card of host.querySelectorAll<HTMLElement>(".board .card")) {
    card.style.transform = "";
  }
}

/**
 * The card's face over the sheet, to cross-fade with the sheet's content while one becomes
 * the other. It travels with the sheet's corner and removes itself.
 */
export function ghost(host: HTMLElement, id: Id, from: Rect, to: Rect, transition: Transition, appearing: boolean): () => void {
  const face = faceOf(host, id);
  if (!face) return () => {};
  const copy = face.cloneNode(true) as HTMLElement;
  copy.classList.remove("gone", "tilting", "selected");
  copy.removeAttribute("style");
  copy.removeAttribute("tabindex");
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  // inside the same class names its styles are written under
  const wrap = document.createElement("div");
  wrap.className = `ghost ${face.closest(".cards, .rows")?.className ?? ""}`;
  const card = appearing ? to : from;
  Object.assign(wrap.style, { left: `${card.x}px`, top: `${card.y}px`, width: `${card.w}px`, height: `${card.h}px` });
  wrap.appendChild(copy);
  host.appendChild(wrap);
  const dx = (appearing ? from.x - to.x : to.x - from.x);
  const dy = (appearing ? from.y - to.y : to.y - from.y);
  const travel = animate(wrap, { x: appearing ? [dx, 0] : [0, dx], y: appearing ? [dy, 0] : [0, dy] }, transition);
  void travel.then(() => wrap.remove());
  void animate(wrap, { opacity: appearing ? [0, 0, 1] : [1, 0] }, appearing ? spring.late : spring.fade);
  return () => {
    travel.stop();
    wrap.remove();
  };
}
