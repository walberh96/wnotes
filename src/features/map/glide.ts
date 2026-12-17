/** The camera in motion: it glides to where it is sent, coasts when the ground is thrown, springs when it flies. */
import { mix, same, spring, type Camera, type Size } from "./camera";

/** Milliseconds: how soon a glide closes most of its way, how long a flight takes, how soon a throw dies. */
const GLIDE = 70;
const FLIGHT = 620;
const FRICTION = 240;
/** Pixels a second under which a thrown ground is at rest. */
const STILL = 14;

/** With `still` (the person asked for less motion) every move is a jump. */
export function createGlide(still: boolean) {
  let cam: Camera = { k: 1, x: 0, y: 0 };
  let target = cam;
  let flight: { from: Camera; to: Camera; at: number } | null = null;
  let vx = 0;
  let vy = 0;

  const jump = (c: Camera) => {
    cam = target = c;
    flight = null;
    vx = vy = 0;
  };

  return {
    /** Where the camera is now. */
    get cam() {
      return cam;
    },
    /** Where it is going. */
    get target() {
      return flight?.to ?? target;
    },
    /** There at once: a drag of the ground, a resize. */
    jump,
    /** Eases there: the wheel, the keys. */
    glide(c: Camera) {
      if (still) return jump(c);
      target = c;
      flight = null;
      vx = vy = 0;
    },
    /** Springs there, a little past and back: fitting, flying to a note. */
    fly(c: Camera) {
      if (still) return jump(c);
      flight = { from: cam, to: c, at: -1 };
      vx = vy = 0;
    },
    /** Lets the ground go at this speed, in pixels a second: it coasts and slows. */
    toss(x: number, y: number) {
      if (still) return;
      vx = x;
      vy = y;
    },
    /** Moves one frame on; `dt` in milliseconds. False once the camera is at rest. */
    step(now: number, dt: number, view: Size): boolean {
      if (flight) {
        // the flight starts with the first frame that draws it, however late that frame comes
        if (flight.at < 0) flight.at = now;
        const p = (now - flight.at) / FLIGHT;
        cam = target = p >= 1 ? flight.to : mix(flight.from, flight.to, spring(p), view);
        if (p >= 1) flight = null;
        return true;
      }
      if (vx || vy) {
        cam = target = { k: cam.k, x: cam.x + (vx * dt) / 1000, y: cam.y + (vy * dt) / 1000 };
        const slow = Math.exp(-dt / FRICTION);
        vx *= slow;
        vy *= slow;
        if (Math.hypot(vx, vy) < STILL) vx = vy = 0;
        return true;
      }
      if (same(cam, target)) {
        const moved = cam !== target;
        cam = target;
        return moved;
      }
      const a = 1 - Math.exp(-dt / GLIDE);
      cam = { k: cam.k + (target.k - cam.k) * a, x: cam.x + (target.x - cam.x) * a, y: cam.y + (target.y - cam.y) * a };
      return true;
    },
  };
}

export type Glide = ReturnType<typeof createGlide>;
