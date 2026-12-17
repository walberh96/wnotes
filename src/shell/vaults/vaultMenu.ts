import { FolderInput, Palette, Pencil, Trash2, Unplug } from "lucide-react";
import { backend } from "../../core/backend";
import { useStore } from "../../core/store";
import { errorText, type VaultEntry } from "../../core/types";
import { openMenu, type MenuItem } from "../../ui/menuState";
import { toast } from "../../ui/toastState";
import { openDialog } from "../ui";

async function move(vault: VaultEntry) {
  try {
    const dir = await (await backend()).pickFolder(`Move “${vault.name}” to…`);
    if (!dir) return;
    await useStore.getState().moveVault(vault.id, dir);
    toast(`“${vault.name}” moved to ${dir}`, { tone: "ok" });
  } catch (e) {
    toast(errorText(e), { tone: "bad" });
  }
}

async function forget(vault: VaultEntry) {
  try {
    await useStore.getState().forgetVault(vault.id);
    toast(`“${vault.name}” is off the list. Its files are still in ${vault.path}`);
  } catch (e) {
    toast(errorText(e), { tone: "bad" });
  }
}

/** A vault's menu, at a control or at the pointer. */
export function vaultMenu(at: Element | { x: number; y: number }, vault: VaultEntry) {
  const usable = vault.status === "ok" || vault.status === "legacy";
  const items: MenuItem[] = [
    { label: "Rename…", icon: Pencil, disabled: !usable, run: () => openDialog({ kind: "edit-vault", id: vault.id }) },
    { label: "Color and icon…", icon: Palette, disabled: !usable, run: () => openDialog({ kind: "edit-vault", id: vault.id }) },
    { label: "Move to another folder…", icon: FolderInput, disabled: vault.status !== "ok", run: () => void move(vault) },
  ];
  if (vault.external) items.push({ label: "Forget this vault", icon: Unplug, run: () => void forget(vault) });
  items.push({ separator: true }, { label: "Delete…", icon: Trash2, danger: true, run: () => openDialog({ kind: "delete-vault", id: vault.id }) });
  openMenu(at, items, `${vault.name}: options`);
}
