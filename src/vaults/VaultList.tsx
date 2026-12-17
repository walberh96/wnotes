import { useEffect, useState } from "react";
import { useStore } from "../vault/store";
import { NewVaultDialog } from "./NewVaultDialog";
import { VaultRow } from "./VaultRow";

/** The home screen: every vault on this computer. No password to get here. */
export function VaultList() {
  const vaults = useStore((s) => s.vaults);
  const refreshVaults = useStore((s) => s.refreshVaults);
  const [creating, setCreating] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    refreshVaults().catch((e) => setLoadError(String(e)));
  }, [refreshVaults]);

  return (
    <div className="auth">
      <div className="auth-glow" />
      <div className="vault-home">
        <div className="auth-title">
          W<span>Notes</span>
        </div>
        <div className="auth-sub">{vaults.length ? "Pick a vault" : "No vaults yet"}</div>

        {vaults.length === 0 ? (
          <button className="auth-btn" onClick={() => setCreating(true)}>
            Create your first vault
          </button>
        ) : (
          <>
            <div className="vault-list">
              {vaults.map((v) => (
                <VaultRow
                  key={v.id}
                  entry={v}
                  expanded={expanded === v.id}
                  onExpand={(open) => setExpanded(open ? v.id : null)}
                />
              ))}
            </div>
            <button className="auth-ghost" onClick={() => setCreating(true)}>
              + New vault
            </button>
          </>
        )}

        <div className="auth-error">{loadError}</div>
        <div className="auth-foot">Stored locally · never online</div>
      </div>

      {creating && <NewVaultDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
