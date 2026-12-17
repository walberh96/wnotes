import { Files, Folder, StickyNote } from "lucide-react";
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { moveTo, reorderNotes } from "../actions";
import { useDrag } from "./dragState";
import { dropZone, folderDrop, type Zone } from "./folderDrop";
import "./frame.css";

const idle = { drag: null, over: null, zone: "inside" as Zone };

/** `data-drop` of the place that means "no notebook" for a note and "the top level" for a notebook. */
export const ROOT = "root";
/** A press that moves less than this many pixels is a click. */
const SLOP = 6;

/**
 * Dragging across the workspace: a card or a row onto a notebook moves the note (or the
 * selection it belongs to); a notebook onto another reorders it or puts it inside.
 *
 * One listener for all of it: what can be dragged is marked `data-drag="note:<id>"` or
 * `"folder:<id>"`, where it can land `data-drop="<notebook id>"` (`data-drop-notes` when only
 * notes land there); a card or row is `data-order="<note id>"`, and when the vault is ordered
 * by hand a note dropped on one goes beside it. Nothing is registered per card, so a board
 * of hundreds costs nothing.
 */
export function Drag({ children }: { children: ReactNode }) {
  const drag = useDrag((s) => s.drag);
  const chip = useRef<HTMLDivElement>(null);
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);

  const down = (e: ReactPointerEvent) => {
    const target = e.target as Element;
    const source = target.closest<HTMLElement>("[data-drag]");
    // a button or a field inside a card is pressed, not dragged
    if (e.button !== 0 || !source || target.closest("button, input, textarea, a")) return;
    const [kind, id] = source.dataset.drag!.split(":") as ["note" | "folder", Id];
    const from = { x: e.clientX, y: e.clientY };
    let moving = false;

    // ordering by hand: the card or row the pointer is over, and the side the note would go
    let beside: { el: HTMLElement; after: boolean } | null = null;
    const mark = (next: typeof beside) => {
      beside?.el.classList.remove("order-before", "order-after");
      beside = next;
      beside?.el.classList.add(beside.after ? "order-after" : "order-before");
    };

    const place = (x: number, y: number) => {
      if (chip.current) chip.current.style.transform = `translate(${x + 12}px, ${y + 10}px)`;
    };

    const move = (ev: PointerEvent) => {
      if (!moving) {
        if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < SLOP) return;
        moving = true;
        const s = useStore.getState();
        const count = kind === "note" && s.selected.includes(id) ? s.selected.length : 1;
        const label = kind === "folder" ? (s.folders[id]?.name ?? "") : s.notes[id]?.title || "Untitled";
        source.classList.add("drag-source");
        useDrag.setState({ ...idle, drag: { kind, id, label, count } });
      }
      place(ev.clientX, ev.clientY);
      // what is under the pointer is asked of the page itself: a row, a chip, the tree's end
      const el = document
        .elementsFromPoint(ev.clientX, ev.clientY)
        .map((n) => n.closest<HTMLElement>("[data-drop]"))
        .find((n) => n && (kind === "note" || n.dataset.dropNotes === undefined));
      const over = el?.dataset.drop ?? null;
      let zone: Zone = "inside";
      if (el && over !== ROOT && kind === "folder") {
        const r = el.getBoundingClientRect();
        zone = dropZone(ev.clientY, r.top, r.height);
      }
      const now = useDrag.getState();
      if (over !== now.over || zone !== now.zone) useDrag.setState({ over, zone });
      const s = useStore.getState();
      const other =
        kind === "note" && !over && s.settings.sort === "manual" && s.scope.kind !== "trash"
          ? document
              .elementsFromPoint(ev.clientX, ev.clientY)
              .map((n) => n.closest<HTMLElement>("[data-order]"))
              .find((n) => n && n.dataset.order !== id && !s.selected.includes(n.dataset.order!))
          : null;
      if (!other) return mark(null);
      const r = other.getBoundingClientRect();
      const after = ev.clientY > r.top + r.height / 2;
      if (beside?.el !== other || beside.after !== after) mark({ el: other, after });
    };

    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", key, true);
      source.classList.remove("drag-source");
      mark(null);
      useDrag.setState(idle);
      stop.current = () => {};
    };

    const up = () => {
      const { over, zone } = useDrag.getState();
      const spot = beside && { target: beside.el.dataset.order!, after: beside.after };
      end();
      if (!moving) return;
      // the click that follows a drag is not a click on the card
      const swallow = (ev: MouseEvent) => ev.stopPropagation();
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true));
      const s = useStore.getState();
      if (!over && spot && kind === "note") return reorderNotes(s.selected.includes(id) ? s.selected : [id], spot.target, spot.after);
      if (!over) return;
      if (kind === "note") return moveTo(s.selected.includes(id) ? s.selected : [id], over === ROOT ? null : over);
      if (over === ROOT) return s.moveFolder(id, null, Number.MAX_SAFE_INTEGER);
      const to = folderDrop(Object.values(s.folders), id, over, zone);
      if (to) s.moveFolder(id, to.parent, to.index);
    };

    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !moving) return;
      ev.preventDefault();
      ev.stopPropagation();
      moving = false;
      end();
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", key, true);
    stop.current = end;
  };

  const Icon = drag?.kind === "folder" ? Folder : drag && drag.count > 1 ? Files : StickyNote;
  return (
    <div className="drag-root" onPointerDown={down}>
      {children}
      {drag &&
        createPortal(
          <div ref={chip} className="drag-chip" style={{ transform: "translate(-999px, -999px)" }}>
            <Icon />
            <span className="clip">{drag.count > 1 ? `${drag.count} notes` : drag.label}</span>
          </div>,
          document.body,
        )}
    </div>
  );
}
