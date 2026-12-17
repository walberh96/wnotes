/** Where the notes go: linked notes by a force simulation, the notes with no link on a ring around them. */
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import { boundsOf } from "./camera";

export interface Body extends SimulationNodeDatum {
  id: string;
  r: number;
  links: number;
}

export type Tie<B extends Body> = SimulationLinkDatum<B> & { source: B; target: B };

/** Below this heat nothing moves a pixel any more: the layout is at rest. */
const REST = 0.005;

/** How hard the notes are pulled to the middle. */
const PULL = 0.05;

/**
 * The simulation of the linked notes, stopped: whoever draws decides when it ticks.
 * `aspect` is the width of the room over its height: the pull is weaker along the longer side,
 * so the graph takes the window's shape instead of a round one.
 */
export function simulate<B extends Body>(bodies: B[], ties: Tie<B>[], aspect = 1.5): Simulation<B, Tie<B>> {
  const stretch = Math.pow(Math.max(0.6, Math.min(aspect, 2.2)), 0.8);
  return (
    forceSimulation(bodies)
      .force(
        "link",
        forceLink<B, Tie<B>>(ties).distance((t) => 34 + t.source.r + t.target.r),
      )
      // a hub pushes harder, so its leaves fan out around it
      .force("charge", forceManyBody<B>().strength((b) => -90 - b.r * 6).distanceMax(520))
      .force("x", forceX<B>(0).strength(PULL / stretch))
      .force("y", forceY<B>(0).strength(PULL * stretch))
      .force("collide", forceCollide<B>((b) => b.r + 5).strength(0.8))
      .alphaMin(REST)
      .stop()
  );
}

interface Heat {
  alpha(): number;
  alphaMin(): number;
  alphaTarget(): number;
  tick(): unknown;
}

/** Still warm, or kept warm by a note that is being carried. */
export const moving = (sim: Heat) => sim.alpha() >= sim.alphaMin() || sim.alphaTarget() >= sim.alphaMin();

/** Runs the simulation to rest at once, with nothing drawn in between. */
export function settle(sim: Heat) {
  // the heat falls every tick, so this ends; the cap is for a held note, which keeps it up
  for (let i = 0; i < 400 && moving(sim); i++) sim.tick();
}

/** Between two parked notes, along the ring. */
const SPACE = 26;
/** Between the graph and the ring, and between one ring and the next. */
const AWAY = 36;
const NEXT = 24;

export interface Orbit {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/**
 * Where `count` notes with no link wait: evenly on an ellipse around the linked notes, on as
 * many rings as they need. With nothing to go around, the ring is `bare` wide and tall, which
 * leaves its middle free for a message. `orbits` are the rings themselves, to draw them.
 */
export function ring(
  count: number,
  around: readonly { x: number; y: number; r: number }[],
  bare = { rx: 250, ry: 140 },
): { spots: { x: number; y: number }[]; orbits: Orbit[] } {
  const b = boundsOf(around);
  const cx = b ? (b.x0 + b.x1) / 2 : 0;
  const cy = b ? (b.y0 + b.y1) / 2 : 0;
  let rx = bare.rx;
  let ry = bare.ry;
  if (b) {
    const hw = Math.max((b.x1 - b.x0) / 2, 40);
    const hh = Math.max((b.y1 - b.y0) / 2, 30);
    // the ellipse through the note that reaches furthest, not the one inside the box
    const reach = Math.max(1, ...around.map((d) => Math.hypot((d.x - cx) / hw, (d.y - cy) / hh)));
    rx = hw * reach + AWAY;
    ry = hh * reach + AWAY;
  }
  const spots: { x: number; y: number }[] = [];
  const orbits: Orbit[] = [];
  for (let left = count; left > 0; rx += NEXT, ry += NEXT) {
    // Ramanujan's length of an ellipse
    const length = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
    const n = Math.min(left, Math.max(1, Math.floor(length / SPACE)));
    for (let i = 0; i < n; i++) {
      const t = -Math.PI / 2 + (i / n) * 2 * Math.PI;
      spots.push({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) });
    }
    orbits.push({ cx, cy, rx, ry });
    left -= n;
  }
  return { spots, orbits };
}
