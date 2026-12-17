/**
 * The map's engine: it owns the canvas, the camera and the pointer, apart from React, and draws
 * a frame only while something moves. When everything is at rest it asks for no frame at all.
 * The notes and their layout are the stage's (`stage.ts`).
 */
import type { Id } from "../../core/types";
import { reduced } from "../../ui/motion";
import { centerOn, fit, toWorld, zoomAt, type Camera, type Pad } from "./camera";
import { draw } from "./draw";
import { createGlide } from "./glide";
import { hit } from "./hit";
import { listen } from "./input";
import { ALL_AT, boxOf } from "./labels";
import type { MapModel } from "./model";
import type { Dot, Scene } from "./scene";
import { createStage } from "./stage";
import { readTheme } from "./theme";

export interface MapOptions {
  /** A small map beside a note: every title shows, and the ground does not move. */
  local?: boolean;
  /** The room kept free around what is framed. */
  pad: Pad;
  /** The lit note changed: the one under the pointer, or the one the keyboard is on. */
  onPoint(id: Id | null): void;
  onOpen(id: Id, tab: boolean): void;
  /** A frame was drawn: what follows a note on the screen moves now. */
  onFrame?(): void;
}

export interface MapEngine {
  setModel(model: MapModel): void;
  /** The notes the filter leaves; `null` for all. */
  setShown(ids: Set<Id> | null): void;
  /** The notes a search found; `null` when nothing is searched. */
  setMatches(ids: Set<Id> | null): void;
  /** The note open in the app. */
  setActive(id: Id | null): void;
  /** Lights a note as hovering does, and brings it into view: the keyboard's hover. */
  focus(id: Id | null): void;
  fit(): void;
  /** Lets go of every moved note and lays the map out again. */
  reset(): void;
  flyTo(id: Id): void;
  pan(dx: number, dy: number): void;
  zoom(factor: number): void;
  /** Moves a note by pixels of the screen and leaves it there: the keyboard's drag. */
  nudge(id: Id, dx: number, dy: number): void;
  /** Where a note is on the screen. */
  spot(id: Id): { x: number; y: number; r: number } | null;
  /** What a note's card should not cover: its lit neighbours' discs and every lit title, as boxes of the screen. */
  around(id: Id): { x: number; y: number; w: number; h: number }[];
  /** Where the middle of the layout is on the screen. */
  middle(): { x: number; y: number };
  /** For checks: what the map is showing right now. */
  snapshot(): Snapshot;
  destroy(): void;
}

export interface Snapshot {
  camera: Camera;
  /** Frames drawn so far: it stops growing when nothing moves. */
  frames: number;
  /** A frame is on its way. */
  running: boolean;
  hover: Id | null;
  /** The notes at full strength while others are dimmed; empty when none is. */
  lit: Id[];
  /** Each note as drawn: where, how large, how bright (1 lit, 0 dimmed), and whether its title shows. */
  dots: { id: Id; title: string; x: number; y: number; r: number; color: string; bright: number; shown: boolean; titled: boolean; held: boolean }[];
}

/** Milliseconds a ring takes to grow out of the note the camera flew to, and how long it waits for the flight. */
const PING = 700;
const PING_AFTER = 320;
/** A small note is not a small target. */
const REACH = 4;

export function createMap(canvas: HTMLCanvasElement, options: MapOptions): MapEngine {
  const ctx = canvas.getContext("2d")!;
  const local = options.local ?? false;
  const theme = readTheme(canvas);
  const glide = createGlide(reduced);
  const stage = createStage({
    local,
    theme,
    width(text) {
      ctx.font = theme.font;
      return ctx.measureText(text).width;
    },
  });
  const scene: Scene = {
    size: { w: 0, h: 0 },
    dpr: 1,
    cam: glide.cam,
    theme,
    dots: stage.dots,
    links: stage.links,
    glow: "",
    active: null,
    matches: null,
    orbits: [],
    ping: null,
    allTitles: local,
  };

  /** The note under the pointer, and the one the keyboard is on. */
  let hover: Dot | null = null;
  let keyed: Dot | null = null;
  let carrying = false;
  /** Where the pointer rests, to find the note under it again when the map moves. */
  let pointer: { x: number; y: number } | null = null;
  let ping: { dot: Dot; at: number } | null = null;
  /** The person has not moved the camera: it keeps everything framed. */
  let framed = true;
  let raf = 0;
  let last = 0;
  let frames = 0;
  let dead = false;

  const wake = () => {
    if (!raf && !dead) raf = requestAnimationFrame(frame);
  };

  /** The shape of the room the graph is framed in: its width over its height. */
  function aspect() {
    const { w, h } = scene.size;
    const { pad } = options;
    return w && h ? (w - pad.left - pad.right) / Math.max(1, h - pad.top - pad.bottom) : undefined;
  }

  /** Sends the camera to where every shown note is in view. */
  function frameAll(go: (c: Camera) => void) {
    const b = stage.bounds();
    if (b && scene.size.w) go(fit(b, scene.size, options.pad));
  }

  /** The person moved the camera: it no longer follows the layout. */
  const mine = () => {
    framed = false;
  };

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    const { size } = scene;
    if (!w || !h || (w === size.w && h === size.h && dpr === scene.dpr)) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    scene.dpr = dpr;
    scene.size = { w, h };
    if (framed || !size.w) frameAll((c) => glide.jump(c));
    // otherwise what was in the middle stays in the middle
    else glide.jump({ ...glide.cam, x: glide.cam.x + (w - size.w) / 2, y: glide.cam.y + (h - size.h) / 2 });
    scene.cam = glide.cam;
    // a canvas is wiped when it is sized: paint again now, not a frame later
    draw(ctx, scene);
    wake();
  }

  function frame(now: number) {
    raf = 0;
    frames++;
    const dt = last ? Math.min(now - last, 50) : 1000 / 60;
    last = now;

    const forming = stage.forming;
    let busy = stage.step(now, dt);
    // while the layout finds its shape, the camera keeps all of it framed
    if (forming && framed) frameAll((c) => glide.jump(c));
    busy = glide.step(now, dt, scene.size) || busy;
    busy = stage.ease(dt) || busy;

    scene.cam = glide.cam;
    scene.dots = stage.dots;
    scene.links = stage.links;
    scene.orbits = stage.orbits;
    scene.glow = stage.glow;
    scene.ping = null;
    if (ping) {
      const p = (now - ping.at) / PING;
      if (p >= 1) ping = null;
      else if (p > 0) scene.ping = { dot: ping.dot, p };
      busy = true;
    }
    busy = draw(ctx, scene) || busy;

    // the map may have moved under a pointer that did not
    if (pointer && !carrying && busy) point(at(pointer.x, pointer.y));
    options.onFrame?.();
    if (busy) wake();
    else last = 0;
  }

  /* ── the pointer ───────────────────────────────────────────────────────── */

  const at = (x: number, y: number) => hit(stage.live, x, y, REACH);
  const lit = () => (hover ?? keyed)?.id ?? null;

  function point(d: Dot | null) {
    canvas.style.cursor = d ? "pointer" : local ? "" : "grab";
    if (d === hover) return;
    hover = d;
    stage.light(hover ?? keyed);
    options.onPoint(lit());
    wake();
  }

  const stop = listen(
    canvas,
    {
      at: (x, y) => at(x, y)?.id ?? null,
      point: (id) => point(id ? (stage.get(id) ?? null) : null),
      hold(id) {
        const d = stage.get(id);
        if (!d) return;
        carrying = true;
        stage.hold(d);
        canvas.style.cursor = "grabbing";
        // its card would only be in the way of where it is being taken
        options.onPoint(null);
      },
      carry(_, x, y) {
        const to = toWorld(glide.cam, x, y);
        stage.carry(to.x, to.y);
        wake();
      },
      drop() {
        carrying = false;
        stage.drop();
        options.onPoint(lit());
        wake();
      },
      open: options.onOpen,
      panBy(dx, dy) {
        mine();
        glide.jump({ ...glide.cam, x: glide.cam.x + dx, y: glide.cam.y + dy });
        wake();
      },
      toss(vx, vy) {
        glide.toss(vx, vy);
        wake();
      },
      zoomAt(x, y, factor) {
        mine();
        glide.glide(zoomAt(glide.target, x, y, factor));
        wake();
      },
      fit: () => api.fit(),
    },
    !local,
  );
  const track = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    pointer = e.pointerType === "touch" ? null : { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const forget = () => {
    pointer = null;
  };
  canvas.addEventListener("pointermove", track);
  canvas.addEventListener("pointerleave", forget);

  /* ── the canvas ────────────────────────────────────────────────────────── */

  const sized = new ResizeObserver(resize);
  sized.observe(canvas);
  // a window dragged to a screen of another density changes no size, only the pixels in it
  let density: MediaQueryList | null = null;
  const dense = () => {
    density?.removeEventListener("change", dense);
    density = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    density.addEventListener("change", dense);
    resize();
  };
  dense();
  // titles are measured in the face of the design, once it has loaded
  void document.fonts.load(theme.font).then(() => {
    if (dead) return;
    stage.measure();
    wake();
  });

  /** After the notes were laid out at once (less motion was asked for), the camera goes to them at once. */
  const settled = () => {
    if (!stage.forming && framed) frameAll((c) => glide.jump(c));
    wake();
  };

  const api: MapEngine = {
    setModel(model) {
      stage.setModel(model, aspect());
      // a note that is gone is not under the pointer, nor under the keyboard
      if (hover && stage.get(hover.id) !== hover) hover = null;
      if (keyed && stage.get(keyed.id) !== keyed) keyed = null;
      stage.light(hover ?? keyed);
      options.onPoint(lit());
      settled();
    },
    setShown(ids) {
      stage.setShown(ids);
      wake();
    },
    setMatches(ids) {
      scene.matches = ids;
      stage.setMatches(ids);
      wake();
    },
    setActive(id) {
      scene.active = id;
      wake();
    },
    focus(id) {
      keyed = id ? (stage.get(id) ?? null) : null;
      stage.light(hover ?? keyed);
      options.onPoint(lit());
      if (keyed && !local) {
        const { w, h } = scene.size;
        const { pad } = options;
        const inside = keyed.sx > pad.left && keyed.sx < w - pad.right && keyed.sy > pad.top && keyed.sy < h - pad.bottom;
        if (!inside) {
          mine();
          glide.fly(centerOn(keyed.x!, keyed.y!, glide.target.k, scene.size, pad));
        }
      }
      wake();
    },
    fit() {
      framed = true;
      frameAll((c) => glide.fly(c));
      wake();
    },
    reset() {
      framed = true;
      stage.reset(aspect());
      settled();
    },
    flyTo(id) {
      const d = stage.get(id);
      if (!d) return;
      mine();
      // close enough for its title and its neighbours' to show
      glide.fly(centerOn(d.x!, d.y!, Math.max(glide.target.k, ALL_AT + 0.1), scene.size, options.pad));
      ping = { dot: d, at: performance.now() + (reduced ? 0 : PING_AFTER) };
      wake();
    },
    pan(dx, dy) {
      mine();
      glide.glide({ ...glide.target, x: glide.target.x + dx, y: glide.target.y + dy });
      wake();
    },
    zoom(factor) {
      mine();
      const { w, h } = scene.size;
      const { pad } = options;
      glide.glide(zoomAt(glide.target, (pad.left + w - pad.right) / 2, (pad.top + h - pad.bottom) / 2, factor));
      wake();
    },
    nudge(id, dx, dy) {
      const d = stage.get(id);
      if (d) stage.nudge(d, dx / glide.cam.k, dy / glide.cam.k);
      wake();
    },
    spot(id) {
      const d = stage.get(id);
      return d ? { x: d.sx, y: d.sy, r: d.sr } : null;
    },
    around(id) {
      const own = stage.get(id);
      if (!own) return [];
      return [own, ...stage.neighbours(id)].flatMap((d) => [
        ...(d === own || !d.to.shown ? [] : [{ x: d.sx - d.sr, y: d.sy - d.sr, w: d.sr * 2, h: d.sr * 2 }]),
        ...(d.to.shown ? [boxOf({ x: d.sx, y: d.sy, r: d.sr, w: d.labelW }, d.side)] : []),
      ]);
    },
    middle() {
      const b = stage.bounds();
      const c = glide.cam;
      return { x: (b ? (b.x0 + b.x1) / 2 : 0) * c.k + c.x, y: (b ? (b.y0 + b.y1) / 2 : 0) * c.k + c.y };
    },
    snapshot: () => ({
      camera: { ...glide.cam },
      frames,
      running: raf !== 0,
      hover: hover?.id ?? null,
      lit: stage.dots.some((d) => d.to.shown && !d.to.lit) ? stage.dots.filter((d) => d.to.shown && d.to.lit).map((d) => d.id) : [],
      dots: stage.dots.map((d) => ({
        id: d.id,
        title: d.title,
        x: d.sx,
        y: d.sy,
        r: d.sr,
        color: d.color,
        bright: d.now.lit,
        shown: d.to.shown === 1,
        titled: d.to.title === 1 && d.seen,
        held: d.fx != null,
      })),
    }),
    destroy() {
      dead = true;
      cancelAnimationFrame(raf);
      stop();
      canvas.removeEventListener("pointermove", track);
      canvas.removeEventListener("pointerleave", forget);
      sized.disconnect();
      density?.removeEventListener("change", dense);
    },
  };
  // in development the engine is at hand on its canvas, for a check script to read
  if (import.meta.env.DEV) (canvas as unknown as { __map: MapEngine }).__map = api;
  return api;
}
