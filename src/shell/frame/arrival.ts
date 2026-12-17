import { useState } from "react";
import { flood, floodShort } from "../../ui/motion";
import { useUi } from "../ui";

/** Seconds the workspace's parts wait before they arrive: while the unlock's flood is on,
 *  they land as the flood opens. Read once, when the part mounts. */
export function useArrival(): number {
  const [delay] = useState(() => {
    const f = useUi.getState().flood;
    return f ? (f.short ? floodShort : flood).dealAt : 0;
  });
  return delay;
}
