import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Kbd } from "./Kbd";
import { wait } from "./motion";
import { boxOf, type Box, type Side } from "./place";
import { usePlaced } from "./usePlaced";
import "./overlays.css";

interface Tip {
  box: Box;
  label: string;
  keys?: string;
  side: Side;
}

/** The window's tooltip. Mounted once: any element with `data-tip` (and `data-keys`,
 *  `data-tip-side`) gets one on hover and on keyboard focus. */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: Element | null = null;
    const hide = () => {
      clearTimeout(timer);
      current = null;
      setTip(null);
    };
    const show = (el: Element | null, now = false) => {
      if (el === current) return;
      hide();
      if (!(el instanceof HTMLElement) || !el.dataset.tip) return;
      current = el;
      const open = () =>
        el.isConnected &&
        setTip({ box: boxOf(el), label: el.dataset.tip!, keys: el.dataset.keys, side: (el.dataset.tipSide as Side) ?? "top" });
      if (now) open();
      else timer = setTimeout(open, wait.tooltip);
    };
    const over = (e: PointerEvent) => e.pointerType !== "touch" && show((e.target as Element).closest?.("[data-tip]"));
    const focus = (e: FocusEvent) => {
      const el = e.target as Element;
      if (el.matches?.("[data-tip]:focus-visible")) show(el, true);
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", hide, true);
    document.addEventListener("scroll", hide, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", hide, true);
      document.removeEventListener("scroll", hide, true);
    };
  }, []);

  return tip ? createPortal(<Bubble tip={tip} />, document.body) : null;
}

function Bubble({ tip }: { tip: Tip }) {
  const ref = useRef<HTMLDivElement>(null);
  const at = usePlaced(ref, tip.box, tip.side, 8);
  return (
    <div ref={ref} role="tooltip" className="tooltip" style={{ left: at?.x ?? -9999, top: at?.y ?? -9999 }}>
      {tip.label}
      {tip.keys && <Kbd keys={tip.keys} />}
    </div>
  );
}
