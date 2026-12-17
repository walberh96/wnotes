import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";
import { useStore } from "../core/store";
import { openDialog } from "./ui";

/** Inside the app's window: closing it writes what is pending first. When that save fails
 *  the window asks "Close without saving?" instead of closing, or of staying open for ever. */
export function useCloseGuard() {
  const platform = useStore((s) => s.platform);
  useEffect(() => {
    if (platform === "browser" || !("__TAURI_INTERNALS__" in window)) return;
    let off: (() => void) | undefined;
    let gone = false;
    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        const s = useStore.getState();
        if (s.status !== "open") return;
        await s.flush();
        if (useStore.getState().save !== "error") return;
        event.preventDefault();
        openDialog({ kind: "quit" });
      })
      .then((unlisten) => (gone ? unlisten() : (off = unlisten)));
    return () => {
      gone = true;
      off?.();
    };
  }, [platform]);
}

/** The answer to "Close without saving?": the window goes, the unsaved changes with it. */
export const closeWindowNow = () => getCurrentWindow().destroy();
