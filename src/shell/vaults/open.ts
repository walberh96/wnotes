/** Opening a vault from the picker: the flood starts where its orb is. */
import { useStore } from "../../core/store";
import type { VaultEntry } from "../../core/types";
import { toast } from "../../ui/toastState";
import { ui } from "../ui";

/** Rejects with the core's error, having called the flood off. */
export async function openFromPicker(vault: VaultEntry, password: string | null) {
  // a damaged vault's id is its path: any character may be in it
  const orb = document.querySelector(`[data-vault="${CSS.escape(vault.id)}"] .orb`)?.getBoundingClientRect();
  ui({
    flood: orb
      ? { x: orb.left + orb.width / 2, y: orb.top + orb.height / 2, size: orb.width, hue: vault.color, icon: vault.icon, short: password === null }
      : null,
  });
  try {
    // the core refuses a password for a vault that has none
    await useStore.getState().openVault(vault.id, vault.protected ? password : null);
  } catch (e) {
    ui({ flood: null });
    throw e;
  }
}

/** A flood from the middle of the window: a vault that was just made or recovered has no orb yet. */
export function floodFromCenter(vault: Pick<VaultEntry, "color" | "icon">) {
  ui({ flood: { x: innerWidth / 2, y: innerHeight / 2, size: 96, hue: vault.color, icon: vault.icon, short: true } });
}

/** Said when a vault with no password is made or brought in: it stays until it is read. */
export const sayNoPassword = () =>
  toast("This vault has no password: anyone who can open its folder can read it.", {
    id: "no-password",
    sticky: true,
    actions: [{ label: "OK", run: () => {}, quiet: true }],
  });
