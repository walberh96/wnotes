import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, X } from "lucide-react";
import "./frame.css";

/** Minimize, maximize and close, in the order Windows and Linux desktops put them. Close asks
 *  the window to close, so what is unsaved is written first (`useCloseGuard`). */
export function WindowButtons() {
  // asked for when a button is pressed: the window is only there inside the app
  const win = () => getCurrentWindow();
  return (
    <div className="winbtns">
      <button type="button" aria-label="Minimize" onClick={() => void win().minimize()}>
        <Minus />
      </button>
      <button type="button" aria-label="Maximize" onClick={() => void win().toggleMaximize()}>
        <Square />
      </button>
      <button type="button" aria-label="Close" className="winbtn-close" onClick={() => void win().close()}>
        <X />
      </button>
    </div>
  );
}
