/** What the map draws: its notes and links as they are right now. The engine moves them, `draw` paints them. */
import type { Id } from "../../core/types";
import type { Camera, Size } from "./camera";
import type { Side } from "./labels";
import type { Body, Orbit, Tie } from "./layout";
import type { MapNode } from "./model";
import type { Theme } from "./theme";

/** A note on the map. `x` and `y` are where the layout has it; the rest is how it is drawn. */
export interface Dot extends Body, MapNode {
  /** Its hue as a color the canvas takes. */
  color: string;
  /** Its title as drawn, shortened, and that text's width. */
  label: string;
  labelW: number;
  /** Where its title is: under it or over it. */
  side: Side;
  /** Where it is drawn, in the graph's space: on its way out from the middle while the map blooms. */
  px: number;
  py: number;
  /** How far along its own bloom it is, 0 to 1; a note that came later starts at 1. */
  bloom: number;
  /** Milliseconds it waits behind the first note to bloom. */
  wait: number;
  /** Eased toward their targets a little every frame, 0 to 1. */
  now: Look;
  to: Look;
  /** Set by `draw`: where it is on the screen, its radius there, and whether it is in view. */
  sx: number;
  sy: number;
  sr: number;
  seen: boolean;
}

/** How a note looks. Each value eases, so nothing switches. */
export interface Look {
  /** Shown by the filter. */
  shown: number;
  /** Bright, against dimmed. */
  lit: number;
  /** Among the hovered note and its neighbours: its links take the hue. */
  near: number;
  /** The hovered note itself. */
  hot: number;
  /** Its title. */
  title: number;
}

export const LOOKS = ["shown", "lit", "near", "hot", "title"] as const;

export type Link = Tie<Dot>;

export interface Scene {
  size: Size;
  /** Device pixels per CSS pixel. */
  dpr: number;
  cam: Camera;
  theme: Theme;
  dots: Dot[];
  links: Link[];
  /** The hovered note's color: the links among it and its neighbours take it. */
  glow: string;
  /** The note open in the app. */
  active: Id | null;
  matches: Set<Id> | null;
  /** The rings the notes with no link wait on, as drawn: each on its way out while the map blooms. */
  orbits: Orbit[];
  /** A ring that grows out of a note the camera just flew to: the note and how far along, 0 to 1. */
  ping: { dot: Dot; p: number } | null;
  /** Every note wants its title, whatever the zoom. */
  allTitles: boolean;
}
