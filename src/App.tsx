import { useEffect } from "react";
import { RecoveryScreen } from "./auth/RecoveryScreen";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { TitleBar } from "./ui/TitleBar";
import { useStore } from "./vault/store";
import { VaultList } from "./vaults/VaultList";
import { Workspace } from "./workspace/Workspace";

export default function App() {
  const status = useStore((s) => s.status);
  const boot = useStore((s) => s.boot);

  useEffect(() => {
    void boot();
  }, [boot]);

  return (
    <div className="app-shell">
      <TitleBar />
      <ErrorBoundary>
        {status === "checking" && <div className="auth" />}
        {status === "home" && <VaultList />}
        {status === "corrupt" && <RecoveryScreen />}
        {status === "open" && <Workspace />}
      </ErrorBoundary>
    </div>
  );
}
