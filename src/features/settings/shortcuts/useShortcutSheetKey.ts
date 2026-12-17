import { useEffect } from "react";

/** `?` opens the list of shortcuts: anywhere but where a `?` is being typed, and not over a
 *  dialog, which is asking something else. */
export function useShortcutSheetKey(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      if (document.querySelector(".dialog-scrim:not([data-leaving])")) return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}
