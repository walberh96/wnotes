/** Opening a vault from the picker: the flood starts where its orb is. */
import { useStore } from "../../core/store";
import type { VaultEntry } from "../../core/types";
import { ui } from "../ui";

/** Rejects with the core's error, having called the flood off. */
export async function openFromPicker(vault: VaultEntry, password: string | null) {
  const orb = document.querySelector(`[data-vault="${vault.id}"] .orb`)?.getBoundingClientRect();
  ui({
    flood: orb
      ? { x: orb.left + orb.width / 2, y: orb.top + orb.height / 2, size: orb.width, hue: vault.color, icon: vault.icon, short: password === null }
      : null,
  });
  try {
    await useStore.getState().openVault(vault.id, password);
  } catch (e) {
    ui({ flood: null });
    throw e;
  }
}

/** A flood from the middle of the window: a vault that was just made or recovered has no orb yet. */
export function floodFromCenter(vault: Pick<VaultEntry, "color" | "icon">) {
  ui({ flood: { x: innerWidth / 2, y: innerHeight / 2, size: 96, hue: vault.color, icon: vault.icon, short: true } });
}
