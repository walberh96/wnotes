import { Component, type ReactNode } from "react";
import { useStore } from "../core/store";
import { Button } from "../ui/Button";
import "./frame/frame.css";

/** Whether what was pending when the window broke reached the vault. */
type Saved = "writing" | "saved" | "not-saved" | "nothing";

interface State {
  error: Error | null;
  saved: Saved;
  why: string | null;
}

/**
 * When drawing the window fails: what is pending is written first, then the person is told
 * what happened and whether the notes were saved. "Saved" is said only after the store says
 * so; when it could not be written, reloading would lose it, and that is said instead.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, saved: "writing", why: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error, saved: "writing", why: null };
  }

  componentDidCatch() {
    void this.write();
  }

  write = async () => {
    if (useStore.getState().status !== "open") return this.setState({ saved: "nothing" });
    this.setState({ saved: "writing" });
    try {
      await useStore.getState().flush();
    } catch {
      // the store reports a failed write in `save`; anything thrown here reads as not saved too
    }
    const now = useStore.getState();
    this.setState(now.save === "idle" ? { saved: "saved", why: null } : { saved: "not-saved", why: now.saveError });
  };

  render() {
    const { error, saved, why } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="crash" role="alert" data-tauri-drag-region>
        <h1>WNotes ran into a problem and had to stop</h1>
        <p>Something failed while drawing the window. It is a fault in the app, not in your notes or your vault.</p>
        <p className={`crash-saved ${saved}`} data-saved={saved}>
          {saved === "writing" && "Writing your latest changes…"}
          {saved === "saved" && "Your notes are saved: everything you wrote is in the vault. Reload to go on."}
          {saved === "nothing" && "No vault was open, so there was nothing to lose. Reload to go on."}
          {saved === "not-saved" && (
            <>
              <b>Your latest changes are not saved yet{why ? `: ${why}` : "."}</b> Reloading now would lose them. Try saving again first; if it
              keeps failing, make room on the disk or reconnect the vault's folder, then try again.
            </>
          )}
        </p>
        <div className="crash-actions">
          {saved === "not-saved" && (
            <Button variant="primary" onClick={() => void this.write()}>
              Try saving again
            </Button>
          )}
          <Button variant={saved === "not-saved" ? "danger" : "primary"} disabled={saved === "writing"} onClick={() => location.reload()}>
            {saved === "not-saved" ? "Reload without saving" : "Reload"}
          </Button>
        </div>
        <code className="crash-error selectable">{error.message || String(error)}</code>
      </div>
    );
  }
}
