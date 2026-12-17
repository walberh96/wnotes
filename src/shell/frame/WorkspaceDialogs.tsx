import { useCallback, useRef } from "react";
import { useStore } from "../../core/store";
import { Settings, ShortcutSheet, useShortcutSheetKey } from "../../features/settings";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { closeDialog, ui, useUi } from "../ui";
import { closeWindowNow } from "../useCloseGuard";
import { DeleteFolderDialog } from "./DeleteFolderDialog";

/** What opens over the open vault: deleting a notebook, the settings, the list of shortcuts,
 *  what the core found on disk, closing with a failed save. */
export function WorkspaceDialogs() {
  const dialog = useUi((s) => s.dialog);
  const shortcuts = useUi((s) => s.shortcuts);
  const warnings = useStore((s) => s.warnings);
  // it waits for the unlock's flood to end, so it lands on the open vault
  const flooding = useUi((s) => s.flood !== null);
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
        open={warnings.length > 0 && !flooding}
        onClose={() => {}}
        title="Something on disk is not as this computer last saw it"
        size="md"
        persistent
        footer={
          <Button variant="primary" onClick={() => useStore.getState().dismissWarnings()} data-autofocus>
            I understand
          </Button>
        }
      >
        <div className="warnings">
          {warnings.map((text) => (
            <p key={text} className="selectable">
              {text}
            </p>
          ))}
        </div>
        <p>
          This can mean a sync that has not finished, a backup that was restored, or someone changing the vault's files. The vault is open on
          what is there now; nothing else was changed.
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
