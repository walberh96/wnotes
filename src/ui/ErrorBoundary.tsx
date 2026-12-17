import { Component, type ReactNode } from "react";
import { useStore } from "../vault/store";

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
}

/**
 * A render failure must not take the user's work with it. Before showing
 * anything, it tries to save what is in memory.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch() {
    void useStore.getState().flush();
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash">
        <div>
          <h3>Something broke in the interface</h3>
          <p>
            Your notes are safe: WNotes tried to save them the moment it caught the
            failure. Close the app and open it again.
          </p>
          <pre>{this.state.error.message}</pre>
        </div>
      </div>
    );
  }
}
