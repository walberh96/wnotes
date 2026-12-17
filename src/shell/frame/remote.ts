import { useEffect, useRef } from "react";
import { useStore } from "../../core/store";
import { wait } from "../../ui/motion";
import { toast } from "../../ui/toastState";

/** Says, quietly, that another computer changed notes of this vault: at most one toast every
 *  few seconds, and none while the person is typing in the very note that changed. */
export function useRemoteToast() {
  const remote = useStore((s) => s.remote);
  const waiting = useRef(0);
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!remote.count) return;
    const pane = document.activeElement?.closest<HTMLElement>("[data-pane]")?.dataset.pane;
    if (pane && remote.ids.includes(pane)) return;
    waiting.current += remote.count;
    const say = () => {
      const n = waiting.current;
      waiting.current = 0;
      last.current = Date.now();
      if (n) toast(n === 1 ? "1 note updated from another computer" : `${n} notes updated from another computer`, { id: "remote" });
    };
    clearTimeout(timer.current);
    const due = last.current + wait.remote - Date.now();
    if (due <= 0) say();
    else timer.current = setTimeout(say, due);
  }, [remote]);

  useEffect(() => () => clearTimeout(timer.current), []);
}
