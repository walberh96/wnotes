import { TriangleAlert } from "lucide-react";
import { useStore } from "../../core/store";
import type { VaultEntry } from "../../core/types";
import { Button } from "../../ui/Button";
import { toast } from "../../ui/toastState";
import { openDialog, ui } from "../ui";
import "./vaults.css";

/** A vault that cannot be opened: what happened and what can be done about it. */
export function VaultTrouble({ vault }: { vault: VaultEntry }) {
  const damaged = vault.status === "damaged";
  const retry = async () => {
    await useStore.getState().refreshVaults();
    const now = useStore.getState().vaults.find((v) => v.id === vault.id);
    if (now && now.status !== vault.status) toast(`“${vault.name}” is back`, { tone: "ok" });
    else toast(damaged ? "It still cannot be read." : "Its folder is still not reachable.", { tone: "bad" });
  };
  const forget = async () => {
    await useStore.getState().forgetVault(vault.id);
    ui({ picked: null });
  };
  return (
    <div className="pv-trouble" role="alert">
      <b>
        <TriangleAlert />
        {damaged ? "This vault is damaged" : "This vault was not found"}
      </b>
      <p className="selectable">
        {damaged
          ? "Its description cannot be read, so it cannot be opened. Put its folder back from a backup and try again, or take it off this list."
          : `Its folder is not reachable: ${vault.path}. Connect the drive or put the folder back, then try again.`}
      </p>
      <div className="pv-trouble-actions">
        <Button size="sm" onClick={() => void retry()}>
          Try again
        </Button>
        {vault.external && (
          <Button size="sm" onClick={() => void forget()}>
            Take it off the list
          </Button>
        )}
        <Button size="sm" variant="danger" onClick={() => openDialog({ kind: "delete-vault", id: vault.id })}>
          Delete…
        </Button>
      </div>
    </div>
  );
}
