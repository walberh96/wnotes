/** What the main window says when a quick capture arrives from its little window. */
import { useEffect } from "react";
import { backend } from "../../core/backend";
import { useStore } from "../../core/store";
import { toast } from "../../ui/toastState";

/** Captures the store is keeping because no vault was open. */
let kept = 0;

/** A capture landed: say where, and offer to open it. */
function landed(count: number) {
  const s = useStore.getState();
  const inbox = s.settings.inbox;
  const newest = Object.values(s.notes)
    .filter((n) => n.folder === inbox && n.deleted === null)
    .sort((a, b) => b.created - a.created)[0];
  toast(count > 1 ? `${count} captures are in the Inbox` : "Captured to Inbox", {
    tone: "ok",
    action: newest ? { label: "Open", run: () => useStore.getState().openNote(newest.id) } : undefined,
  });
}

/** Call after the store took the text (`store.capture`). With no vault open the store keeps
 *  it until one is; then it lands. */
export function captured() {
  if (useStore.getState().status === "open") return landed(1);
  kept += 1;
  toast(kept > 1 ? `${kept} captures kept for when you open a vault` : "Kept for when you open a vault", { id: "capture-kept" });
}

/** Mounted once in the main window. */
export function useCaptureToasts() {
  const open = useStore((s) => s.status === "open");
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    // the store listens too, and first: by now it has the text
    void backend().then((b) => {
      if (!gone) off = b.onCapture(() => captured());
    });
    return () => {
      gone = true;
      off?.();
    };
  }, []);
  // the vault opened and the store handed over what it kept
  useEffect(() => {
    if (!open || !kept) return;
    const count = kept;
    kept = 0;
    landed(count);
  }, [open]);
}
