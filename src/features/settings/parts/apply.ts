import { useCallback, useState } from "react";
import { useStore } from "../../../core/store";
import { errorText, type AppSettings } from "../../../core/types";

/** Changes the computer's settings at once. Answers with the core's message when it refuses,
 *  `null` when it took them. */
export async function applySettings(patch: Partial<AppSettings>): Promise<string | null> {
  const before = useStore.getState().app;
  try {
    await useStore.getState().setAppSettings(patch);
    return null;
  } catch (e) {
    // the store shows a patch before the core answers and keeps it when the core refuses:
    // what the core still holds goes back on screen, unless a later change already replaced it
    useStore.setState((s) => {
      const app = { ...s.app };
      for (const key of Object.keys(patch) as (keyof AppSettings)[]) {
        if (s.app[key] === patch[key]) Object.assign(app, { [key]: before[key] });
      }
      return { app };
    });
    return errorText(e);
  }
}

/** One setting: its change, and the failure to show under it. */
export function useApply() {
  const [error, setError] = useState<string | null>(null);
  const apply = useCallback(async (patch: Partial<AppSettings>) => {
    const failed = await applySettings(patch);
    setError(failed);
    return failed === null;
  }, []);
  return [error, apply] as const;
}
