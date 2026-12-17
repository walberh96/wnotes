/**
 * The notes on the map and where the layout has them: the simulation of the linked ones, the
 * ring of the others, the bloom that opens the map, and how lit each note is. No canvas and no
 * camera here: the engine draws what this holds.
 */
import type { Simulation } from "d3-force";
import type { Id } from "../../core/types";
import { reduced } from "../../ui/motion";
import { boundsOf, spring, type Bounds } from "./camera";
import { litBy, type Near } from "./focus";
import { moving, ring, settle, simulate, type Orbit } from "./layout";
import { radiusOf, type MapModel } from "./model";
import { LOOKS, type Dot, type Link } from "./scene";
import type { Theme } from "./theme";

/** Milliseconds. Lighting and dimming; a note's way out from the middle; how far behind the last one starts. */
const FADE = 150;
const BLOOM = 860;
const STAGGER = 180;
/** Steps of the layout a frame: while it forms (its 230 steps in under a second), and after a note is let go. */
const FORMING = 5;
const COOLING = 3;
/** Milliseconds of a frame the layout may take: a large vault forms slower instead of dropping frames. */
const BUDGET = 7;

type Disc = { x: number; y: number; r: number };

const short = (title: string) => (title.length > 30 ? `${title.slice(0, 29).trimEnd()}…` : title);

interface Options {
  /** The small map beside a note: its own note stands in the middle, with no ring. */
  local: boolean;
  theme: Theme;
  /** A title's width as the canvas draws it. */
  width(text: string): number;
}

export function createStage({ local, theme, width }: Options) {
  let dots: Dot[] = [];
  let byId = new Map<Id, Dot>();
  let links: Link[] = [];
  let near: Near = new Map();
  let sim: Simulation<Dot, Link> = simulate<Dot>([], []);
  /** The notes the filter shows: what the pointer can touch and what is framed. */
  let live: Dot[] = [];
  let shown: Set<Id> | null = null;
  let matches: Set<Id> | null = null;
  let focus: Dot | null = null;
  let glow = "";
  /** The rings the notes with no link wait on: where the layout has them, and as drawn. */
  let parked: Orbit[] = [];
  let orbits: Orbit[] = [];
  let held: Dot | null = null;
  /** When the bloom began; -1: with the next frame; null: not blooming. */
  let bloomAt: number | null = null;
  /** The layout is still finding its shape: the ring goes with it, and the camera may. */
  let forming = false;

  /** Takes the vault's notes: the ones it had keep their place, new ones come in beside a neighbour. */
  function setModel(model: MapModel, aspect?: number) {
    const first = dots.length === 0;
    const before = byId;
    byId = new Map();
    dots = model.nodes.map((n) => {
      const d: Dot = before.get(n.id) ?? {
        ...n,
        r: 0,
        color: "",
        label: "",
        labelW: 0,
        side: "below",
        px: 0,
        py: 0,
        bloom: first ? 0 : 1,
        wait: 0,
        // a note that comes later fades in where the layout puts it
        now: { shown: first ? 1 : 0, lit: 1, near: 0, hot: 0, title: 0 },
        to: { shown: 1, lit: 1, near: 0, hot: 0, title: 0 },
        sx: 0,
        sy: 0,
        sr: 0,
        seen: false,
      };
      Object.assign(d, n, { r: radiusOf(n.links), label: short(n.title), color: n.hue ? theme.hues[n.hue] : theme.neutral });
      byId.set(d.id, d);
      return d;
    });
    // by color, so a run of discs is one path; then by title, so the ring's order is steady
    dots.sort((a, b) => (a.color < b.color ? -1 : a.color > b.color ? 1 : a.title.localeCompare(b.title)));
    links = model.edges.flatMap((e) => {
      const source = byId.get(e.from);
      const target = byId.get(e.to);
      return source && target ? [{ source, target }] : [];
    });
    near = model.near;
    if (focus && byId.get(focus.id) !== focus) focus = null;
    measure();

    const linked = dots.filter((d) => d.links > 0);
    if (!first) {
      // a note that just got its first link starts beside the one it is linked to
      for (const d of linked) {
        if (d.x !== undefined) continue;
        const mate = [...(near.get(d.id) ?? [])].map((id) => byId.get(id)).find((o) => o?.x !== undefined);
        d.x = (mate?.x ?? 0) + 12;
        d.y = (mate?.y ?? 0) + 12;
      }
    }
    sim.stop();
    sim = simulate(linked, links, aspect);
    retarget();
    if (first) return begin();
    forming = true;
    sim.alpha(0.4);
    if (reduced) rest();
  }

  function measure() {
    for (const d of dots) d.labelW = width(d.label);
  }

  /** Which notes are shown, lit and hot from here on; the frames ease toward it. */
  function retarget() {
    const lit = focus ? litBy(focus.id, near) : null;
    live = [];
    for (const d of dots) {
      d.to.shown = !shown || shown.has(d.id) ? 1 : 0;
      d.to.near = lit?.has(d.id) ? 1 : 0;
      d.to.hot = d === focus ? 1 : 0;
      d.to.lit = lit ? d.to.near : matches ? Number(matches.has(d.id)) : 1;
      if (d.to.shown) live.push(d);
    }
    if (focus) glow = focus.color;
  }

  /** Puts the notes with no link on their ring, but for the ones the person moved. */
  function park() {
    const free = dots.filter((d) => d.links === 0 && d.fx == null);
    const around = local ? { spots: free.map(() => ({ x: 0, y: 0 })), orbits: [] } : ring(free.length, sim.nodes() as Disc[]);
    free.forEach((d, i) => {
      d.x = around.spots[i].x;
      d.y = around.spots[i].y;
    });
    parked = around.orbits;
  }

  /** The layout at rest at once, nothing drawn in between: for a person who asked for less motion. */
  function rest() {
    settle(sim);
    park();
    forming = false;
    bloomAt = null;
    for (const d of dots) d.bloom = 1;
    place(0);
  }

  /** The map opens: the notes leave the middle, hubs first, while the layout cools. */
  function begin() {
    forming = true;
    if (reduced) return rest();
    const most = Math.max(1, ...dots.map((d) => d.links));
    for (const d of dots) {
      d.bloom = 0;
      d.now.title = 0;
      d.wait = d.links ? STAGGER * (1 - Math.sqrt(d.links / most)) : STAGGER;
    }
    bloomAt = -1;
  }

  /** Where each note is drawn: where the layout has it, or on its way there from the middle. */
  function place(now: number): boolean {
    if (bloomAt === null) {
      for (const d of dots) {
        d.px = d.x!;
        d.py = d.y!;
      }
      orbits = parked;
      return false;
    }
    if (bloomAt < 0) bloomAt = now;
    const b = boundsOf(sim.nodes() as Disc[]);
    const cx = b ? (b.x0 + b.x1) / 2 : 0;
    const cy = b ? (b.y0 + b.y1) / 2 : 0;
    let going = false;
    for (const d of dots) {
      const p = (now - bloomAt - d.wait) / BLOOM;
      d.bloom = Math.max(0, Math.min(p, 1));
      const out = spring(p);
      d.px = cx + (d.x! - cx) * out;
      d.py = cy + (d.y! - cy) * out;
      going ||= p < 1;
    }
    // the rings open with the notes on them, which all leave together
    const open = spring((now - bloomAt - STAGGER) / BLOOM);
    orbits = parked.map((o) => ({ cx, cy, rx: o.rx * open, ry: o.ry * open }));
    if (!going) bloomAt = null;
    return true;
  }

  return {
    get dots() {
      return dots;
    },
    get links() {
      return links;
    },
    get live() {
      return live;
    },
    get orbits() {
      return orbits;
    },
    /** The lit note's color, kept after it stops being lit so its links can fade in it. */
    get glow() {
      return glow;
    },
    get forming() {
      return forming;
    },
    get: (id: Id) => byId.get(id),
    neighbours: (id: Id) => [...(near.get(id) ?? [])].flatMap((n) => byId.get(n) ?? []),
    setModel,
    measure,
    /** The notes the filter leaves; `null` for all. */
    setShown(ids: Set<Id> | null) {
      shown = ids;
      retarget();
    },
    /** The notes a search found; `null` when nothing is searched. */
    setMatches(ids: Set<Id> | null) {
      matches = ids;
      retarget();
    },
    /** Lights a note and its neighbours and dims the rest; `null` lights all again. */
    light(d: Dot | null) {
      focus = d;
      retarget();
    },
    /** Lets go of every moved note and opens the map again. */
    reset(aspect?: number) {
      for (const d of dots) {
        d.fx = d.fy = null;
        d.x = d.y = d.vx = d.vy = undefined;
      }
      sim.stop();
      sim = simulate(
        dots.filter((d) => d.links > 0),
        links,
        aspect,
      );
      begin();
    },
    /** The box around the notes on show, where the layout has them. */
    bounds(): Bounds | null {
      // a note that just came has no place until the next frame parks it
      return boundsOf(live.filter((d) => d.x !== undefined) as Disc[]);
    },
    /** A frame of layout: the simulation's steps, the ring, the bloom. False once all of it is at rest. */
    step(now: number, dt: number): boolean {
      const hot = !reduced && moving(sim);
      if (hot) {
        // the last frame came late: the layout takes half its time in this one
        const until = performance.now() + (dt > 18 ? BUDGET / 2 : BUDGET);
        // by the clock, not by the frame: a faster screen gets fewer steps a frame, not a faster bloom
        let steps = Math.max(1, Math.round(((held ? 1 : forming ? FORMING : COOLING) * dt) / (1000 / 60)));
        do sim.tick();
        while (--steps > 0 && moving(sim) && performance.now() < until);
        if (forming) park();
      }
      const going = place(now);
      if (!hot && !going) forming = false;
      return hot || going;
    },
    /** A frame of fading: every note a little nearer to how it should look. False once all are there. */
    ease(dt: number): boolean {
      const step = dt / FADE;
      let busy = false;
      for (const d of dots) {
        for (const look of LOOKS) {
          const gap = d.to[look] - d.now[look];
          if (!gap) continue;
          d.now[look] += Math.max(-step, Math.min(gap, step));
          busy = true;
        }
      }
      return busy;
    },
    /** A note is picked up: the rest follows it with the simulation. */
    hold(d: Dot) {
      held = d;
      // picked up mid-bloom: the rest arrives at once
      bloomAt = null;
      forming = false;
      for (const o of dots) o.bloom = 1;
      if (d.links && !reduced) sim.alphaTarget(0.3).alpha(Math.max(sim.alpha(), 0.1));
    },
    /** The held note goes to a point of the graph, and stays there until the layout is reset. */
    carry(x: number, y: number) {
      if (!held) return;
      held.fx = held.x = x;
      held.fy = held.y = y;
    },
    drop() {
      if (held?.links) {
        sim.alphaTarget(0);
        // with less motion the others waited: they take their places in one step
        if (reduced) settle(sim.alpha(0.3));
      }
      held = null;
    },
    /** Moves a note by this much of the graph and leaves it there: the keyboard's drag. */
    nudge(d: Dot, dx: number, dy: number) {
      d.fx = d.x = d.x! + dx;
      d.fy = d.y = d.y! + dy;
      if (!d.links) return;
      sim.alpha(Math.max(sim.alpha(), 0.3));
      if (reduced) settle(sim);
    },
  };
}

export type Stage = ReturnType<typeof createStage>;
