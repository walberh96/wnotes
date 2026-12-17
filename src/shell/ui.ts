/** What is on screen that is not the vault's: the palette, the picked vault, the dialogs. */
import { create } from "zustand";
import type { Hue, Id } from "../core/types";

export type DialogKind =
  | { kind: "new-vault" }
  | { kind: "edit-vault"; id: Id }
  | { kind: "delete-vault"; id: Id }
  | { kind: "forgot"; id: Id }
  | { kind: "delete-folder"; id: Id }
  | { kind: "settings" }
  /** The window was asked to close while a save had failed. */
  | { kind: "quit" };

export interface FloodOrigin {
  /** The orb's center and size, in the window. */
  x: number;
  y: number;
  size: number;
  hue: Hue;
  icon: string | null;
  /** Without the pulse: a vault with no password. */
  short: boolean;
}

interface Ui {
  /** `templates`: the palette lists the templates to make a note from. */
  palette: null | "all" | "templates";
  /** The vault chosen in the picker. */
  picked: Id | null;
  /** Where the unlock's flood starts: set by the picker right before a vault opens. */
  flood: FloodOrigin | null;
  /** The workspace is fading because the vault is closing. */
  leaving: boolean;
  /** A lock was refused because a save failed: the error bar offers to close anyway. */
  closeBlocked: boolean;
  dialog: DialogKind | null;
  /** A notebook whose name is being edited in the navigator. */
  renaming: Id | null;
  /** The note the sheet is drawing: its card on the board is hidden, the sheet is the card. */
  sheetNote: Id | null;
  /** The palette opens what is picked in a new tab. */
  paletteTab: boolean;
}

export const useUi = create<Ui>(() => ({
  palette: null,
  picked: null,
  flood: null,
  leaving: false,
  closeBlocked: false,
  dialog: null,
  renaming: null,
  sheetNote: null,
  paletteTab: false,
}));

export const ui = useUi.setState;
export const openDialog = (dialog: DialogKind) => ui({ dialog });
export const closeDialog = () => ui({ dialog: null });
