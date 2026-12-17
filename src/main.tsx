import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

import "./ui/tokens.css";
import "./ui/base.css";
import "./auth/auth.css";
import "./vaults/vaults.css";
import "./workspace/workspace.css";
import "./editor/editor.css";
import "./todo/todo.css";
import "./palette/palette.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
