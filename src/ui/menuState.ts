/** The one menu of the window: any control opens it at itself or at the pointer. */
import type { LucideIcon } from "lucide-react";
import { create } from "zustand";
import type { Hue } from "../core/types";
import { boxOf, type Box, type Side } from "./place";

export type MenuItem =
  | {
      label: string;
      icon?: LucideIcon;
      /** A shortcut, as "Mod+K". */
      keys?: string;
      /** A notebook's color before the label; `null` for one without a color. */
      hue?: Hue | null;
      danger?: boolean;
      disabled?: boolean;
      /** A mark for the choice in force. */
      checked?: boolean;
      /** `anchor`: where this menu was opened, for an item that opens the next menu there. */
      run(anchor: Box): void;
    }
  | { separator: true }
  | { heading: string }
  /** A row of the eight colors. */
  | { hues: Hue | null; pick(hue: Hue): void };

interface MenuState {
  open: { anchor: Box; side: Side; items: MenuItem[]; label: string; opener: HTMLElement | null } | null;
}

export const useMenu = create<MenuState>(() => ({ open: null }));

export function openMenu(at: Element | { x: number; y: number } | Box, items: MenuItem[], label = "Menu", side: Side = "bottom-start") {
  // what the focus goes back to when the menu closes: the control it opened from, or the one
  // under the pointer (WebKit does not focus a button that is clicked, so the focus cannot say)
  const anchor = boxOf(at);
  const under = at instanceof HTMLElement ? at : document.elementFromPoint(anchor.x, anchor.y)?.closest<HTMLElement>("button, [tabindex], a, input");
  useMenu.setState({ open: { anchor, side, items, label, opener: under ?? null } });
}

export const closeMenu = () => useMenu.setState({ open: null });
