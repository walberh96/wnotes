import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";
import { useStore } from "./store";

const DEBOUNCE_MS = 800;

/**
 * Saves 800 ms after you stop typing, plus a guaranteed flush when the window
 * closes. The debounce only makes it invisible; the flush on close is what
 * keeps a whole session from vanishing if Windows restarts on its own.
 */
export function useAutosave() {
  const saveState = useStore((s) => s.saveState);

  useEffect(() => {
    if (saveState !== "dirty") return;
    const t = setTimeout(() => void useStore.getState().flush(), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [saveState]);

  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;

    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        const { status, saveState: s } = useStore.getState();
        if (status !== "open" || s === "idle" || s === "saved") return;
        event.preventDefault();
        await useStore.getState().flush();
        if (useStore.getState().saveState === "error") {
          // Do not close silently and lose work: the banner stays up and the
          // user decides what to do.
          return;
        }
        await getCurrentWindow().destroy();
      })
      .then((un) => {
        if (cancelled) un();
        else dispose = un;
      });

    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);
}
