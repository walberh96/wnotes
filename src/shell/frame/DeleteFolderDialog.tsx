import { descendantIds } from "../../core/select";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { toast } from "../../ui/toastState";

/** Deleting a notebook that has notes: they lose their notebook, or go to the trash with it. */
export function DeleteFolderDialog({ open, id, onClose }: { open: boolean; id: Id; onClose(): void }) {
  const folder = useStore((s) => s.folders[id]);
  const count = useStore((s) => {
    const inside = new Set(descendantIds(Object.values(s.folders), id));
    return Object.values(s.notes).filter((n) => n.folder && inside.has(n.folder) && n.deleted === null).length;
  });
  const name = folder?.name ?? "";
  const go = (notes: "keep" | "trash") => {
    useStore.getState().deleteFolder(id, notes);
    toast(notes === "keep" ? `“${name}” was deleted; its notes have no notebook now` : `“${name}” was deleted; its notes are in the trash`);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Delete “${name}”?`}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => go("trash")}>
            Move its notes to the trash
          </Button>
          <Button variant="primary" onClick={() => go("keep")} data-autofocus>
            Keep its notes
          </Button>
        </>
      }
    >
      <p>
        The notebook and the notebooks inside it go away. <strong>{count === 1 ? "Its 1 note" : `Its ${count} notes`}</strong> can stay in the vault
        without a notebook, or go to the trash, where they wait 30 days.
      </p>
    </Dialog>
  );
}
