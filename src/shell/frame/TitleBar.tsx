import { Lock } from "lucide-react";
import { useStore } from "../../core/store";
import { WindowButtons } from "./WindowButtons";
import "./frame.css";

/** The window's bar: a drag region with the vault's name. macOS draws its own buttons at the
 *  left (78px are left free for them); Windows and Linux get theirs at the right; a browser none. */
export function TitleBar() {
  const platform = useStore((s) => s.platform);
  const name = useStore((s) => s.current?.name);
  return (
    <header className="titlebar" data-platform={platform} data-tauri-drag-region>
      <div className="titlebar-title">
        <Lock />
        <span className="clip">{name ?? "WNotes"}</span>
      </div>
      {(platform === "windows" || platform === "linux") && <WindowButtons />}
    </header>
  );
}
