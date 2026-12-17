import { useStore } from "../vault/store";

/** Persistent on purpose: failing silently is the worst thing a notes app can
 *  do. It does not dismiss itself. */
export function ErrorBanner() {
  const saveState = useStore((s) => s.saveState);
  const saveError = useStore((s) => s.saveError);
  const retrySave = useStore((s) => s.retrySave);

  if (saveState !== "error") return null;

  return (
    <div className="error-banner" role="alert">
      <span>
        <strong>Could not save.</strong> {saveError} Your changes are still in memory — do
        not close the app until this is resolved.
      </span>
      <button onClick={() => void retrySave()}>Try again</button>
    </div>
  );
}
