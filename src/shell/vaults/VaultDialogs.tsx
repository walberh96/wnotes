import { useRef } from "react";
import { useStore } from "../../core/store";
import { closeDialog, useUi } from "../ui";
import { DeleteVaultDialog } from "./DeleteVaultDialog";
import { EditVaultDialog } from "./EditVaultDialog";
import { ForgotDialog } from "./ForgotDialog";
import { NewVaultDialog } from "./NewVaultDialog";

/** The dialogs about vaults, whichever the picker or a menu asked for. */
export function VaultDialogs() {
  const dialog = useUi((s) => s.dialog);
  const vaults = useStore((s) => s.vaults);
  // the one that just closed stays while it leaves; each opening is a new form
  const last = useRef({ dialog, serial: 0 });
  if (dialog && dialog !== last.current.dialog) last.current = { dialog, serial: last.current.serial + 1 };
  const shown = last.current.dialog;
  const key = last.current.serial;
  const open = dialog !== null;
  if (!shown) return null;
  if (shown.kind === "new-vault") return <NewVaultDialog key={key} open={open} onClose={closeDialog} />;
  const vault = "id" in shown ? vaults.find((v) => v.id === shown.id) : undefined;
  if (!vault) return null;
  if (shown.kind === "edit-vault") return <EditVaultDialog key={key} open={open} vault={vault} onClose={closeDialog} />;
  if (shown.kind === "delete-vault") return <DeleteVaultDialog key={key} open={open} vault={vault} onClose={closeDialog} />;
  if (shown.kind === "forgot") return <ForgotDialog key={key} open={open} vault={vault} onClose={closeDialog} />;
  return null;
}
