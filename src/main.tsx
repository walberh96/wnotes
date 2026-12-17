import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/onest";
import "@fontsource-variable/jetbrains-mono";
import "./ui/tokens.css";
import "./ui/base.css";

import React from "react";
import ReactDOM from "react-dom/client";
import { useStore } from "./core/store";
import { Shell } from "./shell/Shell";

// in development the store is at hand, to look at and to drive from a check script
if (import.meta.env.DEV) (window as unknown as { __wn: typeof useStore }).__wn = useStore;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Shell />
  </React.StrictMode>,
);
