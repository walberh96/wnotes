import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/onest";
import "@fontsource-variable/jetbrains-mono";
import "./ui/tokens.css";
import "./ui/base.css";

import { getCurrentWindow } from "@tauri-apps/api/window";
import React from "react";
import ReactDOM from "react-dom/client";
import { backend } from "./core/backend";
import { useStore } from "./core/store";
import { Capture } from "./shell/capture/Capture";
import { isCaptureWindow } from "./shell/capture/where";
import { captured } from "./shell/capture/captured";
import { guardDrops } from "./shell/dropGuard";
import { ErrorBoundary } from "./shell/ErrorBoundary";
import { Shell } from "./shell/Shell";

// in development the store is at hand, to look at and to drive from a check script; and a
// capture can be played as the core would send it (the stand-in has no capture window)
if (import.meta.env.DEV) {
  Object.assign(window, {
    __wn: useStore,
    __wnBackend: backend,
    __wnCapture: (text: string) => {
      useStore.getState().capture(text);
      captured();
    },
  });
}

// the quick-capture window loads this same page: only that window gets the capture field
const native = "__TAURI_INTERNALS__" in window;
const capture = isCaptureWindow(native, native ? getCurrentWindow().label : null, location.hash);

guardDrops();

ReactDOM.createRoot(document.getElementById("root")!).render(<React.StrictMode><ErrorBoundary>{capture ? <Capture /> : <Shell />}</ErrorBoundary></React.StrictMode>);
