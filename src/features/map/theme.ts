/** The design's colors and face as the canvas needs them: read from the tokens, never written here. */
import { HUES, type Hue } from "../../core/types";

export interface Theme {
  hues: Record<Hue, string>;
  /** A note with no hue. */
  neutral: string;
  /** The ground the map lies on. */
  ground: string;
  link: string;
  title: string;
  titleLit: string;
  /** The open note's ring. */
  ring: string;
  /** The open vault's hue: a match's ring. */
  vault: string;
  font: string;
}

export function readTheme(el: Element): Theme {
  const css = getComputedStyle(el);
  const token = (name: string) => css.getPropertyValue(name).trim();
  return {
    hues: Object.fromEntries(HUES.map((h) => [h, token(`--hue-${h}`)])) as Record<Hue, string>,
    neutral: token("--tx-3"),
    ground: token("--board"),
    link: token("--tx-3"),
    title: token("--tx-2"),
    titleLit: token("--tx"),
    ring: token("--tx"),
    vault: token("--vault"),
    font: `500 ${token("--fs-xs")} ${token("--f-ui")}`,
  };
}
