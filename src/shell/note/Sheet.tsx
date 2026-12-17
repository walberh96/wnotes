import { Minimize2 } from "lucide-react";
import { animate, AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFolders } from "../../core/hooks";
import { hueOf } from "../../core/select";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { Kbd } from "../../ui/Kbd";
import { spring } from "../../ui/motion";
import { closeSheet } from "../actions";
import { useLayout } from "../layout";
import { ui, useUi } from "../ui";
import { History } from "./history/History";
import { faceOf, fallbackOf, ghost, homeOf, nudge, unnudge } from "./home";
import { morph, rest, type Parts, type Rect } from "./morph";
import { NotePane } from "./NotePane";
import { SheetFoot } from "./SheetFoot";
import { SheetHead } from "./SheetHead";
import { Strip } from "./Strip";
import "./note.css";

/** The open note. It is there while a note is in front, and a moment longer while it
 *  shrinks back into its card. */
export function Sheet() {
  const active = useStore((s) => s.active);
  const [before, setBefore] = useState(active);
  const [closing, setClosing] = useState<Id | null>(null);
  if (before !== active) {
    setBefore(active);
    setClosing(active === null ? before : null);
  }
  const id = active ?? closing;
  if (!id) return null;
  return <SheetBox id={id} closing={active === null} onClosed={() => setClosing(null)} />;
}

interface Props {
  id: Id;
  closing: boolean;
  onClosed(): void;
}

function SheetBox({ id, closing, onClosed }: Props) {
  const note = useStore((s) => s.notes[id]);
  const split = useStore((s) => s.split);
  const focus = useStore((s) => s.focus);
  const folders = useFolders();
  const strip = useLayout().strip;
  const view = useUi((u) => u.sheetView);
  const board = useUi((u) => u.sheetBoard);
  const assisted = useUi((u) => u.assistant);
  const [selection, setSelection] = useState<{ words: number; chars: number } | null>(null);
  const sheet = useRef<HTMLElement>(null);
  const shadow = useRef<HTMLDivElement>(null);
  const clip = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const panes = useRef<HTMLDivElement>(null);
  const first = useRef(id);
  const mounted = useRef(false);
  const stop = useRef<() => void>(() => {});

  const host = () => sheet.current!.parentElement!;
  const parts = (): Parts => ({ sheet: sheet.current!, shadow: shadow.current!, clip: clip.current!, inner: inner.current! });
  /** The sheet's box by layout, whatever is moving. */
  const own = (): Rect => {
    const el = sheet.current!;
    return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
  };
  const radiusOf = (el: HTMLElement | null) => (el ? parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 : 20);

  // focus mode, the split and the assistant beside it change the sheet's box: it is drawn from the old box to the new
  // one, and the text column travels from where it was
  useLayoutEffect(() => {
    const el = sheet.current!;
    const wide = split !== null && split !== id;
    const was = { focus: el.classList.contains("focus"), wide: el.dataset.split === "true", assisted: el.dataset.assisted === "true" };
    if (closing || (was.focus === focus && was.wide === wide && was.assisted === assisted)) return;
    const moving = mounted.current;
    const a = own();
    const colA = panes.current!.getBoundingClientRect();
    const boxA = el.getBoundingClientRect();
    el.classList.toggle("focus", focus);
    el.dataset.split = String(wide);
    el.dataset.assisted = String(assisted);
    if (!moving) return;
    const b = own();
    const colB = panes.current!.getBoundingClientRect();
    const boxB = el.getBoundingClientRect();
    stop.current();
    stop.current = morph(parts(), a, b, b, [was.focus ? 0 : 20, focus ? 0 : 20], spring.soft, 0);
    void animate(
      panes.current!,
      { x: [colA.left - boxA.left - (colB.left - boxB.left), 0], y: [colA.top - boxA.top - (colB.top - boxB.top), 0] },
      spring.soft,
    );
  }, [focus, split, id, closing, assisted]);

  // the card grows into the sheet
  useLayoutEffect(() => {
    mounted.current = true;
    const h = host();
    const to = own();
    const from = homeOf(h, id);
    const face = faceOf(h, id);
    const unghost = from ? ghost(h, id, from, to, spring.soft, false) : () => {};
    ui({ sheetNote: id });
    nudge(h, id);
    if (!from) void animate(sheet.current!, { opacity: [0, 1] }, spring.fade);
    stop.current = morph(parts(), from ?? fallbackOf(to), to, to, [from ? radiusOf(face) : 20, focus ? 0 : 20], spring.soft, 1);
    return () => {
      stop.current();
      unghost();
      rest(parts());
    };
    // only when the sheet appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // another note takes the sheet (a tab, a link): its card is the hidden one now
  useEffect(() => {
    if (closing || id === first.current) return;
    first.current = "";
    ui({ sheetNote: id });
    unnudge(host());
    nudge(host(), id);
  }, [id, closing]);

  // the sheet shrinks back into its card, once the board behind has taken its new order
  useEffect(() => {
    if (!closing) return;
    let unghost = () => {};
    const frame = requestAnimationFrame(() => {
      const h = host();
      const from = own();
      const to = homeOf(h, id);
      unnudge(h);
      stop.current();
      if (to) unghost = ghost(h, id, from, to, spring.mid, true);
      else void animate(sheet.current!, { opacity: 0 }, spring.fade);
      const done = () => {
        ui({ sheetNote: null });
        onClosed();
      };
      stop.current = morph(parts(), from, to ?? fallbackOf(from), from, [focus ? 0 : 20, to ? radiusOf(faceOf(h, id)) : 20], spring.mid, -1, done, true);
    });
    return () => {
      cancelAnimationFrame(frame);
      stop.current();
      unghost();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing]);

  // gone without closing (the vault was locked): nothing stays hidden on the board
  useEffect(() => () => ui({ sheetNote: null }), []);

  // another note, or none: the sheet shows the note again, as text
  useEffect(() => () => ui({ sheetView: "note", sheetBoard: false }), [id]);

  const beside = split !== null && split !== id ? split : null;
  return (
    <>
      {!closing && <div className="sheet-scrim" onClick={closeSheet} />}
      <section
        ref={sheet}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={note?.title || "Untitled"}
        data-hue={(note && hueOf(note, folders)) ?? "none"}
        data-closing={closing || undefined}
      >
        <div ref={shadow} className="sheet-shadow" />
        <div ref={clip} className="sheet-clip">
          <div ref={inner} className="sheet-in">
            <SheetHead id={id} />
            {view === "history" && note && <History id={id} />}
            <div className="sheet-body" hidden={view === "history" && !!note}>
              <div ref={panes} className="panes">
                <motion.div
                  key={id}
                  className="pane-wrap"
                  initial={id === first.current ? false : { opacity: 0, y: 22 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={spring.pop}
                >
                  <NotePane id={id} side="main" onSelection={setSelection} board={board} />
                </motion.div>
                {beside && (
                  <motion.div key={beside} className="pane-wrap" initial={{ opacity: 0, x: 22 }} animate={{ opacity: 1, x: 0 }} transition={spring.pop}>
                    <NotePane id={beside} side="split" />
                  </motion.div>
                )}
              </div>
              <AnimatePresence initial={false}>{strip && <Strip key="strip" id={id} />}</AnimatePresence>
            </div>
            <SheetFoot id={id} selection={selection} />
            <button type="button" className="sheet-exit" onClick={() => useStore.getState().setFocus(false)}>
              <Minimize2 />
              Exit focus
              <Kbd keys="Escape" />
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
