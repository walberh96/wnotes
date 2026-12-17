/** What the pointer, the wheel and two fingers mean on the map. */
import type { Id } from "../../core/types";

/** What the map does when asked; every point is in the canvas' own pixels. */
export interface Hands {
  /** The note under a point. */
  at(x: number, y: number): Id | null;
  /** The pointer is over this note, or over none. */
  point(id: Id | null): void;
  /** A note is picked up, carried, and put down. */
  hold(id: Id): void;
  carry(id: Id, x: number, y: number): void;
  drop(id: Id): void;
  open(id: Id, tab: boolean): void;
  panBy(dx: number, dy: number): void;
  /** The ground is let go while moving, in pixels a second. */
  toss(vx: number, vy: number): void;
  zoomAt(x: number, y: number, factor: number): void;
  fit(): void;
}

/** A press that moves less than this is a click. */
const SLOP = 4;
/** The throw's speed is read over this many milliseconds before the release. */
const RECENT = 90;

/** Listens on the canvas; returns how to stop. With `camera` off, the ground does not move. */
export function listen(canvas: HTMLCanvasElement, hands: Hands, camera: boolean): () => void {
  const fingers = new Map<number, { x: number; y: number }>();
  let press: { id: Id | null; x: number; y: number; moved: boolean } | null = null;
  let trail: { t: number; x: number; y: number }[] = [];
  let spread = 0;
  let scale = 1;

  const at = (e: { clientX: number; clientY: number }) => {
    const box = canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const apart = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const p = at(e);
    fingers.set(e.pointerId, p);
    canvas.setPointerCapture(e.pointerId);
    if (fingers.size === 2) {
      // a second finger: the press becomes a pinch
      if (press?.id && press.moved) hands.drop(press.id);
      press = null;
      spread = apart();
      return;
    }
    press = { id: hands.at(p.x, p.y), x: p.x, y: p.y, moved: false };
    trail = [{ t: e.timeStamp, ...p }];
  };

  const move = (e: PointerEvent) => {
    const p = at(e);
    const before = fingers.get(e.pointerId);
    if (before) fingers.set(e.pointerId, p);
    if (fingers.size === 2) {
      if (!camera || !before) return;
      const [a, b] = [...fingers.values()];
      const now = apart();
      if (spread > 0) hands.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, now / spread);
      spread = now;
      return;
    }
    if (!press || !before) {
      if (e.pointerType !== "touch") hands.point(hands.at(p.x, p.y));
      return;
    }
    if (!press.moved) {
      if (Math.hypot(p.x - press.x, p.y - press.y) < SLOP) return;
      press.moved = true;
      if (press.id) hands.hold(press.id);
      else if (camera) canvas.style.cursor = "grabbing";
    }
    if (press.id) hands.carry(press.id, p.x, p.y);
    else if (camera) {
      hands.panBy(p.x - before.x, p.y - before.y);
      trail.push({ t: e.timeStamp, ...p });
      if (trail.length > 8) trail.shift();
    }
  };

  const up = (e: PointerEvent) => {
    const p = at(e);
    fingers.delete(e.pointerId);
    const was = press;
    press = null;
    if (was?.id && was.moved) hands.drop(was.id);
    else if (was?.id && e.type === "pointerup") hands.open(was.id, e.ctrlKey || e.metaKey);
    else if (was?.moved && camera) {
      // thrown only if it was still moving when let go
      const from = trail.find((s) => e.timeStamp - s.t <= RECENT);
      const last = trail[trail.length - 1];
      if (from && last !== from && e.timeStamp - last.t < 40) {
        const dt = (last.t - from.t) / 1000;
        hands.toss((last.x - from.x) / dt, (last.y - from.y) / dt);
      }
    }
    hands.point(e.pointerType === "touch" ? null : hands.at(p.x, p.y));
  };

  const leave = () => {
    if (!press) hands.point(null);
  };

  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = at(e);
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    // a busy frame gets several notches of the wheel in one event: room for three, and no wild jump
    const delta = Math.max(-360, Math.min(360, e.deltaY * unit));
    // a pinch on a trackpad comes as a wheel with Ctrl held, in much finer steps
    hands.zoomAt(p.x, p.y, Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0022)));
  };

  // WebKit tells a trackpad's pinch this way, and not as a wheel
  type Gesture = Event & { scale: number; clientX: number; clientY: number };
  const pinchStart = (e: Event) => {
    e.preventDefault();
    scale = 1;
  };
  const pinch = (e: Event) => {
    e.preventDefault();
    const g = e as Gesture;
    const p = at(g);
    hands.zoomAt(p.x, p.y, g.scale / scale);
    scale = g.scale;
  };

  const twice = (e: MouseEvent) => {
    const p = at(e);
    if (!hands.at(p.x, p.y)) hands.fit();
  };

  const on = <E extends Event>(type: string, fn: (e: E) => void, options?: AddEventListenerOptions) => {
    canvas.addEventListener(type, fn as EventListener, options);
    return () => canvas.removeEventListener(type, fn as EventListener, options);
  };
  const off = [
    on("pointerdown", down),
    on("pointermove", move),
    on("pointerup", up),
    on("pointercancel", up),
    on("pointerleave", leave),
    ...(camera
      ? [on("wheel", wheel, { passive: false }), on("gesturestart", pinchStart), on("gesturechange", pinch), on("dblclick", twice)]
      : []),
  ];
  return () => off.forEach((stop) => stop());
}
