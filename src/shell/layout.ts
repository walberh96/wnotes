/** Panel sizes and what is collapsed: kept in the computer's settings, as the person left them. */
import { useMemo } from "react";
import { useStore } from "../core/store";

/** What they are before the person changes them. The navigator starts collapsed: the board
 *  with its chips is the whole first screen, as the design shows it. */
export const LAYOUT = { navigator: false, navigatorWidth: 232, strip: true };
export const NAVIGATOR_MIN = 184;
export const NAVIGATOR_MAX = 380;
/** The note's side strip. */
export const STRIP_WIDTH = 216;

export type Layout = typeof LAYOUT;

export const layoutOf = (stored: Record<string, number | boolean>): Layout => ({ ...LAYOUT, ...stored }) as Layout;

export function useLayout(): Layout {
  const stored = useStore((s) => s.app.layout);
  return useMemo(() => layoutOf(stored), [stored]);
}

export function setLayout(patch: Record<string, number | boolean>) {
  const s = useStore.getState();
  void s.setAppSettings({ layout: { ...s.app.layout, ...patch } });
}
