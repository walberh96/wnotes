import { useCallback, useRef } from "react";
import { Settings, ShortcutSheet, useShortcutSheetKey } from "../../features/settings";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { closeDialog, ui, useUi } from "../ui";
import { closeWindowNow } from "../useCloseGuard";
import { DeleteFolderDialog } from "./DeleteFolderDialog";

/** What opens over the open vault: deleting a notebook, the settings, the list of shortcuts,
 *  closing with a failed save. */
export function WorkspaceDialogs() {
  const dialog = useUi((s) => s.dialog);
  const shortcuts = useUi((s) => s.shortcuts);
  const hideShortcuts = useCallback(() => ui({ shortcuts: false }), []);
  // `?` opens the list of shortcuts
  useShortcutSheetKey(useCallback(() => ui({ shortcuts: true }), []));
  // the notebook being asked about stays named while its dialog leaves
  const folder = useRef("");
  if (dialog?.kind === "delete-folder") folder.current = dialog.id;
  return (
    <>
      {folder.current && <DeleteFolderDialog open={dialog?.kind === "delete-folder"} id={folder.current} onClose={closeDialog} />}
      <Settings open={dialog?.kind === "settings"} onClose={closeDialog} section={dialog?.kind === "settings" ? dialog.section : undefined} />
      <ShortcutSheet open={shortcuts} onClose={hideShortcuts} />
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
