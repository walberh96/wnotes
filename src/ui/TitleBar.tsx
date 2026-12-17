import { getCurrentWindow } from "@tauri-apps/api/window";

export function TitleBar() {
  const win = getCurrentWindow();
  return (
    <div className="titlebar" data-tauri-drag-region>
      <div className="titlebar-brand" data-tauri-drag-region>
        W<span>Notes</span>
      </div>
      <div className="titlebar-controls">
        <button onClick={() => void win.minimize()} aria-label="Minimize" title="Minimize">
          &#8211;
        </button>
        <button
          onClick={() => void win.toggleMaximize()}
          aria-label="Maximize"
          title="Maximize"
        >
          &#9723;
        </button>
        <button
          className="close"
          onClick={() => void win.close()}
          aria-label="Close"
          title="Close"
        >
          &#10005;
        </button>
      </div>
    </div>
  );
}
