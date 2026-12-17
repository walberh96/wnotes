import { useEffect } from "react";
import { useStore } from "../core/store";
import { closeSheet } from "./actions";
import { commandFor } from "./commands";
import { useUi } from "./ui";

/** The window's key handler: a shortcut runs its command from wherever the focus is, and Esc
 *  steps back one layer (selection, focus mode, the open note). */
export function useShortcuts() {
  useEffect(() => {
    // before the editor sees the key: the window's shortcuts hold everywhere
    const command = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (s.status !== "open" || useUi.getState().flood) return;
      // a dialog asks a question: nothing else runs until it is answered
      if (document.querySelector(".dialog-scrim:not([data-leaving])")) return;
      const found = commandFor(e, s.app.keymap, s.platform);
      if (!found) return;
      e.preventDefault();
      e.stopPropagation();
      found.run();
    };
    // after everything else had its chance to use Esc
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const s = useStore.getState();
      if (s.status !== "open" || useUi.getState().palette) return;
      if (s.selected.length) s.select([]);
      else if (s.active && s.focus) s.setFocus(false);
      else if (s.active) closeSheet();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", command, true);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", command, true);
      window.removeEventListener("keydown", escape);
    };
  }, []);
}
