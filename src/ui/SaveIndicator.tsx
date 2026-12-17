import { useStore } from "../vault/store";

const LABEL = {
  idle: "Saves automatically",
  dirty: "Unsaved",
  saving: "Saving…",
  saved: "Saved",
  error: "Could not save",
} as const;

export function SaveIndicator() {
  const saveState = useStore((s) => s.saveState);
  return (
    <span className="right">
      <span className={`save-dot ${saveState}`} />
      {LABEL[saveState]}
    </span>
  );
}
