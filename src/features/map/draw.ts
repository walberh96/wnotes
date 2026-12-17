/** Paints one frame of the map: links, discs, rings and titles, and only what is in view. */
import { lerp } from "../../ui/motion";
import { boxOf, titlesOf, type Tag } from "./labels";
import type { Dot, Scene } from "./scene";

const TAU = Math.PI * 2;
/** What is left of a dimmed note, of its links and of its title. */
const DIM = 0.2;
const DIM_LINK = 0.16;
const DIM_TITLE = 0.3;
/** A link at rest: thin and quiet, so the discs lead. */
const LINK = 0.5;
/** A note with no link, parked on the ring: quieter than the graph it goes around. */
const QUIET = 0.62;
/** The ring those notes wait on. */
const ORBIT = 0.14;
/** The ground kept clear around a disc, so links stop short of it. */
const RIM = 1.5;
/** Links are stroked in this many strengths, each in one path. */
const STEPS = 8;
/** How far outside the view a disc may be and still be drawn: its halo and rings reach that far. */
const EDGE = 60;

/** Discs grow with the zoom, but less than the distances between them. */
export const growth = (k: number) => Math.max(0.55, Math.min(k, 2.2));

let steps = new Uint8Array(0);

/** Returns true while a title is still fading in or out. */
export function draw(ctx: CanvasRenderingContext2D, s: Scene): boolean {
  const { cam, size } = s;
  ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
  ctx.clearRect(0, 0, size.w, size.h);
  const grow = growth(cam.k);
  // how much of the notes with no link is on show: their ring is as strong
  let parked = 0;
  for (const d of s.dots) {
    if (!d.links && d.fx == null) parked = Math.max(parked, d.now.shown * Math.min(1, d.bloom * 2));
    d.sx = d.px * cam.k + cam.x;
    d.sy = d.py * cam.k + cam.y;
    // it pops as it leaves the middle, and swells a little under the pointer
    d.sr = d.r * grow * (0.35 + 0.65 * Math.min(1, d.bloom * 2.5)) * (1 + 0.16 * d.now.hot);
    d.seen =
      d.now.shown > 0.01 && d.bloom > 0 && d.sx > -EDGE && d.sx < size.w + EDGE && d.sy > -EDGE && d.sy < size.h + EDGE;
  }
  orbits(ctx, s, parked);
  links(ctx, s);
  discs(ctx, s);
  rings(ctx, s);
  ctx.globalAlpha = 1;
  return titles(ctx, s);
}

/** The ring the notes with no link wait on: a hairline, so a few of them still read as a ring. */
function orbits(ctx: CanvasRenderingContext2D, s: Scene, strength: number) {
  if (strength <= 0.01) return;
  ctx.globalAlpha = ORBIT * strength;
  ctx.strokeStyle = s.theme.link;
  ctx.lineWidth = 1;
  for (const o of s.orbits) {
    ctx.beginPath();
    ctx.ellipse(o.cx * s.cam.k + s.cam.x, o.cy * s.cam.k + s.cam.y, o.rx * s.cam.k, o.ry * s.cam.k, 0, 0, TAU);
    ctx.stroke();
  }
}

function links(ctx: CanvasRenderingContext2D, s: Scene) {
  const { w, h } = s.size;
  if (steps.length < s.links.length) steps = new Uint8Array(s.links.length);
  let lit = false;
  for (let i = 0; i < s.links.length; i++) {
    const a = s.links[i].source;
    const b = s.links[i].target;
    // both ends off the same side of the view: no part of it is in view
    const out = (a.sx < 0 && b.sx < 0) || (a.sx > w && b.sx > w) || (a.sy < 0 && b.sy < 0) || (a.sy > h && b.sy > h);
    const strength =
      Math.min(a.now.shown, b.now.shown) * Math.min(1, a.bloom * 2.5, b.bloom * 2.5) * lerp(DIM_LINK, 1, Math.min(a.now.lit, b.now.lit));
    steps[i] = out ? 0 : Math.round(strength * STEPS);
    lit ||= !out && a.now.near > 0.01 && b.now.near > 0.01;
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = s.theme.link;
  for (let step = 1; step <= STEPS; step++) {
    ctx.beginPath();
    for (let i = 0; i < s.links.length; i++) {
      if (steps[i] !== step) continue;
      ctx.moveTo(s.links[i].source.sx, s.links[i].source.sy);
      ctx.lineTo(s.links[i].target.sx, s.links[i].target.sy);
    }
    ctx.globalAlpha = (LINK * step) / STEPS;
    ctx.stroke();
  }
  if (!lit) return;
  // the links among the hovered note and its neighbours, in its hue
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = s.glow;
  for (let i = 0; i < s.links.length; i++) {
    const a = s.links[i].source;
    const b = s.links[i].target;
    const near = Math.min(a.now.near, b.now.near) * Math.min(a.now.shown, b.now.shown);
    if (!steps[i] || near <= 0.01) continue;
    ctx.globalAlpha = near * 0.9;
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.stroke();
  }
}

const disc = (ctx: CanvasRenderingContext2D, d: Dot, r: number) => {
  ctx.moveTo(d.sx + r, d.sy);
  ctx.arc(d.sx, d.sy, r, 0, TAU);
};

function discs(ctx: CanvasRenderingContext2D, s: Scene) {
  // the hovered note's light: two soft discs of its hue under it
  for (const d of s.dots) {
    if (!d.seen || d.now.hot <= 0.01) continue;
    ctx.fillStyle = d.color;
    for (const [reach, strength] of [[13, 0.1], [7, 0.16]]) {
      ctx.globalAlpha = strength * d.now.hot * d.now.shown;
      ctx.beginPath();
      disc(ctx, d, d.sr + reach * d.now.hot);
      ctx.fill();
    }
  }
  // the ground under every disc first: no link shows through a dimmed one, and none touches a lit one
  ctx.globalAlpha = 1;
  ctx.fillStyle = s.theme.ground;
  ctx.beginPath();
  for (const d of s.dots) if (d.seen && d.now.shown > 0.5) disc(ctx, d, d.sr + RIM);
  ctx.fill();
  // the dots come sorted by color: a run of the same color and strength is one path
  let color = "";
  let strength = -1;
  ctx.beginPath();
  for (const d of s.dots) {
    if (!d.seen) continue;
    const quiet = d.links ? 1 : lerp(QUIET, 1, d.now.hot);
    const a = Math.round(d.now.shown * Math.min(1, d.bloom * 4) * lerp(DIM, 1, d.now.lit) * quiet * 32) / 32;
    if (d.color !== color || a !== strength) {
      ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = color = d.color;
      ctx.globalAlpha = strength = a;
    }
    disc(ctx, d, d.sr);
  }
  ctx.fill();
}

function rings(ctx: CanvasRenderingContext2D, s: Scene) {
  const ring = (d: Dot, r: number, color: string, strength: number, width = 1.5) => {
    ctx.globalAlpha = strength;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(d.sx, d.sy, r, 0, TAU);
    ctx.stroke();
  };
  for (const d of s.dots) {
    if (!d.seen) continue;
    // a match carries the open vault's hue, the open note a white ring
    if (s.matches?.has(d.id)) ring(d, d.sr + 3.5, s.theme.vault, d.now.shown * d.now.lit);
    if (d.id === s.active) ring(d, d.sr + 4.5, s.theme.ring, d.now.shown * Math.min(1, d.bloom * 2) * lerp(DIM_TITLE, 1, d.now.lit));
  }
  // where the camera just landed: a ring that grows out of the note and fades
  if (s.ping && s.ping.dot.seen) {
    const { dot, p } = s.ping;
    ring(dot, dot.sr + 4 + 30 * p, s.theme.vault, (1 - p) * (1 - p), 2);
  }
}

function titles(ctx: CanvasRenderingContext2D, s: Scene): boolean {
  const tags: Tag[] = [];
  for (const d of s.dots) {
    // a note takes its title once it has arrived, and only while the filter shows it
    if (!d.seen || d.bloom < 1 || d.to.shown < 1) continue;
    const near = d.to.near === 1;
    const match = s.matches?.has(d.id) ?? false;
    const open = d.id === s.active;
    const raised = d.to.hot ? 4e6 : near ? 3e6 : match ? 2e6 : open ? 1e6 : 0;
    tags.push({ id: d.id, x: d.sx, y: d.sy, r: d.sr, w: d.labelW, rank: d.links + raised, must: raised > 0, side: d.side });
  }
  const show = titlesOf(tags, s.cam.k, s.allTitles, s.size);
  let fading = false;
  ctx.font = s.theme.font;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.lineJoin = "round";
  ctx.lineWidth = 3;
  ctx.strokeStyle = s.theme.ground;
  for (const d of s.dots) {
    const side = show.get(d.id);
    d.to.title = side ? 1 : 0;
    if (side) d.side = side;
    fading ||= d.now.title !== d.to.title;
    const strength = d.now.title * d.now.shown * lerp(DIM_TITLE, 1, d.now.lit);
    if (!d.seen || strength < 0.02) continue;
    const { x, y } = boxOf({ x: d.sx, y: d.sy, r: d.sr, w: d.labelW }, d.side);
    ctx.globalAlpha = strength;
    // a rim of ground around the letters keeps them readable over a link
    ctx.strokeText(d.label, x, y);
    ctx.fillStyle = d.now.near > 0.5 || s.matches?.has(d.id) ? s.theme.titleLit : s.theme.title;
    ctx.fillText(d.label, x, y);
  }
  return fading;
}
