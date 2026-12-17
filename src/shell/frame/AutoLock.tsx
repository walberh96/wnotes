import { useEffect } from "react";
import { useAutoLock } from "../../core/hooks";
import { dismissToast, toast } from "../../ui/toastState";

const ID = "autolock";

/** A protected vault about to close for inactivity says so, counting down; any movement,
 *  or "Stay", keeps it open. */
export function AutoLock() {
  const left = useAutoLock();
  useEffect(() => {
    if (left === null) dismissToast(ID);
    // the press on "Stay" is itself the activity that starts the count again
    else toast(`No activity: this vault locks in ${left} s`, { id: ID, sticky: true, action: { label: "Stay", run: () => {} } });
  }, [left]);
  useEffect(() => () => dismissToast(ID), []);
  return null;
}
