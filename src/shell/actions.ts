/** What several controls do: the dock, the menus, the palette and the shortcuts call these. */
import { sortNotes, type Scope } from "../core/select";
import { useStore } from "../core/store";
import type { Id, View } from "../core/types";
import { toast } from "../ui/toastState";
import { placeNotes } from "./board/order";
import { layoutOf, setLayout } from "./layout";
import { ui } from "./ui";

const store = () => useStore.getState();

/** Closes the vault; the workspace fades while its last changes are written. With a failed
 *  save the vault stays open and the error bar offers to close without saving. */
export async function lock(then: Id | null = null) {
  if (store().status !== "open") return;
  ui({ leaving: true, palette: null });
  try {
    await store().closeVault();
    ui({ leaving: false, closeBlocked: false, picked: then });
  } catch {
    ui({ leaving: false, closeBlocked: true });
  }
}

export async function closeWithoutSaving() {
  await store().closeVault({ discard: true });
  ui({ closeBlocked: false, leaving: false });
}

/** Back to the board: the sheet shrinks into its card. A note left empty is not kept. */
export function closeSheet() {
  const s = store();
  const id = s.active;
  if (id === null) return;
  if (s.tabs.length > 1) return s.showBoard();
  if (s.split) s.closeNote(s.split);
  s.closeNote();
  const note = s.notes[id];
  if (note && !note.title.trim() && !note.body.trim() && note.deleted === null) s.purgeNotes([id]);
}

/** The key of a scope's view in the vault's settings: a notebook's own, else the vault's. */
export const viewKey = (scope: Scope) => (scope.kind === "folder" ? scope.id : "all");

export const viewOf = (views: Record<string, View>, scope: Scope): View => views[viewKey(scope)] ?? "board";

export function setView(view: View) {
  const s = store();
  s.setVaultSettings({ views: { ...s.settings.views, [viewKey(s.scope)]: view } });
}

export const toggleView = () => setView(viewOf(store().settings.views, store().scope) === "board" ? "list" : "board");

export const toggleNavigator = () => setLayout({ navigator: !layoutOf(store().app.layout).navigator });
export const toggleStrip = () => setLayout({ strip: !layoutOf(store().app.layout).strip });

const count = (n: number) => (n === 1 ? "1 note" : `${n} notes`);

/** Pins them all, or unpins them when every one already is. */
export function togglePin(ids: Id[]) {
  const s = store();
  const pinned = ids.every((id) => s.notes[id]?.pinned);
  ids.forEach((id) => s.updateNote(id, { pinned: !pinned }));
}

export function archive(ids: Id[], on = true) {
  const s = store();
  if (s.active && ids.includes(s.active)) closeSheet();
  ids.forEach((id) => s.updateNote(id, { archived: on, pinned: false }));
  s.select([]);
  toast(on ? `${count(ids.length)} archived` : `${count(ids.length)} back from the archive`, {
    action: { label: "Undo", run: () => ids.forEach((id) => store().updateNote(id, { archived: !on })) },
  });
}

export function trash(ids: Id[]) {
  store().trashNotes(ids);
  toast(`${count(ids.length)} moved to the trash`, { action: { label: "Undo", run: () => store().restoreNotes(ids) } });
}

export function moveTo(ids: Id[], folder: Id | null) {
  const s = store();
  s.moveNotes(ids, folder);
  toast(`${count(ids.length)} moved to ${folder ? (s.folders[folder]?.name ?? "the notebook") : "no notebook"}`);
}

export const newNote = () => store().createNote();

/** The note in front as Markdown, with its title as the first heading. */
export function markdownOf(id: Id): string {
  const note = store().notes[id];
  if (!note) return "";
  return note.title.trim() ? `# ${note.title.trim()}\n\n${note.body}` : note.body;
}

/** Puts notes beside another in the order kept by hand (`settings.manualOrder`). The order
 *  starts from what the board shows now, so notes never placed keep their place. */
export function reorderNotes(ids: Id[], target: Id, after: boolean) {
  const s = store();
  const order = sortNotes(Object.values(s.notes), "manual", s.settings.manualOrder).map((n) => n.id);
  s.setVaultSettings({ manualOrder: placeNotes(order, ids, target, after) });
}
