import { MotionConfig } from "motion/react";
import { useEffect, useRef } from "react";
import { useStore } from "../core/store";
import { Menu } from "../ui/Menu";
import { motionConfig } from "../ui/motion";
import { Toasts } from "../ui/Toast";
import { Tooltips } from "../ui/Tooltip";
import { useCaptureToasts } from "./capture/captured";
import { ErrorBoundary } from "./ErrorBoundary";
import { Flood } from "./frame/Flood";
import { TitleBar } from "./frame/TitleBar";
import { Workspace } from "./frame/Workspace";
import { useUi } from "./ui";
import { useUpdateCheck } from "./updates";
import { useCloseGuard } from "./useCloseGuard";
import { useShortcuts } from "./useShortcuts";
import { Picker } from "./vaults/Picker";
import { RecoveryKeyDialog } from "./vaults/RecoveryKeyDialog";
import { VaultDialogs } from "./vaults/VaultDialogs";
import "./frame/frame.css";

// React's strict mode mounts twice in development: the core is asked once
let booted = false;

/** The window: its bar, then the vault picker or the open vault. */
export function Shell() {
  const open = useStore((s) => s.status === "open");
  const current = useStore((s) => s.current);
  const vaults = useStore((s) => s.vaults);
  const picked = useUi((s) => s.picked);
  const origin = useUi((s) => s.flood);
  const flooding = open && origin !== null;
  const workspace = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (booted) return;
    booted = true;
    void useStore.getState().boot();
  }, []);

  // color is identity: the open vault's hue, or the picked one's while it is being unlocked
  const hue = current?.color ?? vaults.find((v) => v.id === picked)?.color;
  useEffect(() => {
    if (hue) document.documentElement.dataset.vaultHue = hue;
    else delete document.documentElement.dataset.vaultHue;
  }, [hue]);

  useShortcuts();
  useCaptureToasts();
  useUpdateCheck();
  useCloseGuard();

  return (
    <MotionConfig {...motionConfig}>
      <div className="window">
        <TitleBar />
        {/* the title bar stays when the app under it breaks: the window can still be moved and closed */}
        <ErrorBoundary>
          <div className="app">
            {(!open || flooding) && <Picker leaving={flooding} />}
            {flooding && <Flood origin={origin} target={workspace} />}
            {open && <Workspace ref={workspace} />}
          </div>
          <VaultDialogs />
          <RecoveryKeyDialog />
        </ErrorBoundary>
      </div>
      <Menu />
      <Tooltips />
      <Toasts />
    </MotionConfig>
  );
}
