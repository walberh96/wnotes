/** A new version of the app: found, offered, installed. */
import { useEffect } from "react";
import { backend } from "../core/backend";
import { useStore } from "../core/store";
import { errorText, type Update } from "../core/types";
import { toast } from "../ui/toastState";

const ID = "update";

/** Writes what is pending, then installs and restarts. With a failed save nothing is installed. */
async function install() {
  await useStore.getState().flush();
  const { save, saveError } = useStore.getState();
  if (save === "error") {
    toast(`The update was not installed: your latest changes could not be saved (${saveError ?? "unknown error"}).`, { id: ID, tone: "bad", sticky: true });
    return;
  }
  try {
    await (await backend()).installUpdate();
  } catch (e) {
    toast(`The update could not be installed: ${errorText(e)}`, { id: ID, tone: "bad" });
  }
}

const offer = (update: Update) =>
  toast(`WNotes ${update.version} is ready`, {
    id: ID,
    sticky: true,
    actions: [
      { label: "Install and restart", run: () => void install() },
      { label: "Later", run: () => {}, quiet: true },
    ],
  });

/** Asks the core for a new version. `say`: also say when there is none, or why it could not ask. */
export async function checkForUpdates(say: boolean) {
  try {
    const found = await (await backend()).checkUpdate();
    if (found) offer(found);
    else if (say) toast("WNotes is up to date", { tone: "ok" });
  } catch (e) {
    if (say) toast(`Could not check for updates: ${errorText(e)}`, { tone: "bad" });
  }
}

let asked = false;

/** Once after boot, inside the app's window: a silent check. */
export function useUpdateCheck() {
  const ready = useStore((s) => s.status !== "booting" && s.platform !== "browser");
  useEffect(() => {
    if (!ready || asked) return;
    asked = true;
    void checkForUpdates(false);
  }, [ready]);
}
