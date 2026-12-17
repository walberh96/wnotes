import { invoke } from "@tauri-apps/api/core";
import { useState, type KeyboardEvent } from "react";
import "./capture.css";

/** Inside the app the page talks to the core; in a plain browser it is only looked at. */
const native = "__TAURI_INTERNALS__" in window;

/**
 * Quick capture: the whole content of a small window of its own, always on top. One field:
 * Enter saves, Shift+Enter is a new line, Esc cancels; after either it is empty again. It has
 * no vault and no store: the text goes to the core, which hands it to the main window.
 */
export function Capture() {
  const [text, setText] = useState("");

  const cancel = () => {
    setText("");
    if (native) void invoke("capture_cancel");
  };
  const save = () => {
    const words = text.trim();
    if (!words) return cancel();
    setText("");
    if (native) void invoke("capture_submit", { text: words });
  };

  const key = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  };

  return (
    <main className="capture" data-tauri-drag-region>
      <textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={key}
        placeholder="A thought to keep…"
        aria-label="Quick capture"
        spellCheck={false}
      />
      <footer data-tauri-drag-region>
        <span>
          <kbd className="kbd">Enter</kbd> Save to Inbox
        </span>
        <span>
          <kbd className="kbd">Shift Enter</kbd> New line
        </span>
        <span>
          <kbd className="kbd">Esc</kbd> Cancel
        </span>
      </footer>
    </main>
  );
}
