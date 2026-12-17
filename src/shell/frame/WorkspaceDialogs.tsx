import { SlidersHorizontal } from "lucide-react";
import { useRef } from "react";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { closeDialog, useUi } from "../ui";
import { closeWindowNow } from "../useCloseGuard";
import { DeleteFolderDialog } from "./DeleteFolderDialog";

/** The dialogs of the open vault: deleting a notebook, settings, closing with a failed save. */
export function WorkspaceDialogs() {
  const dialog = useUi((s) => s.dialog);
  // the notebook being asked about stays named while its dialog leaves
  const folder = useRef("");
  if (dialog?.kind === "delete-folder") folder.current = dialog.id;
  return (
    <>
      {folder.current && <DeleteFolderDialog open={dialog?.kind === "delete-folder"} id={folder.current} onClose={closeDialog} />}
      <Dialog
        open={dialog?.kind === "settings"}
        onClose={closeDialog}
        title="Settings"
        footer={
          <Button variant="primary" onClick={closeDialog} data-autofocus>
            Close
          </Button>
        }
      >
        <p className="soon-line">
          <SlidersHorizontal />
          <span>
            The editor's type, the lock timings, backups and shortcuts will be set here. <strong>Coming in this version.</strong>
          </span>
        </p>
      </Dialog>
      <Dialog
        open={dialog?.kind === "quit"}
        onClose={closeDialog}
        title="Close without saving?"
        footer={
          <>
            <Button variant="danger" onClick={() => void closeWindowNow()}>
              Close without saving
            </Button>
            <Button variant="primary" onClick={closeDialog} data-autofocus>
              Keep the window open
            </Button>
          </>
        }
      >
        <p>
          <strong>Your latest changes could not be saved.</strong> If the window closes now they are lost. Keep it open to try again from the bar at
          the bottom.
        </p>
      </Dialog>
    </>
  );
}
