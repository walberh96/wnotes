import { LoaderCircle } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { backend } from "../../../core/backend";
import { useStore } from "../../../core/store";
import { errorText } from "../../../core/types";
import { convert } from "../../exchange/import";
import type { Converted } from "../../exchange/shared";
import { Button } from "../../../ui/Button";
import { reduced, spring } from "../../../ui/motion";
import { useSettings } from "../context";
import { count } from "../parts/format";
import { Said } from "../parts/Row";
import { SOURCES, type Source, type Way } from "./sources";
import { landing, summarize, tally } from "./summary";

type Step =
  | { at: "choose"; error?: string }
  | { at: "reading"; source: Source; path: string }
  | { at: "review"; source: Source; path: string; converted: Converted }
  | { at: "done"; converted: Converted };

const ORDER: Record<Step["at"], number> = { choose: 0, reading: 1, review: 2, done: 3 };

/** A step comes from the right going on, from the left going back. */
const STEP = {
  from: (dir: number) => ({ opacity: 0, x: reduced ? 0 : dir * 28 }),
  rest: { opacity: 1, x: 0, transition: spring.soft },
  to: (dir: number) => ({ opacity: 0, x: reduced ? 0 : dir * -20, transition: spring.fade }),
};

/** Import, in place: where from, what will come in, then the notes are added. Nothing is
 *  added before the person has seen what it is. */
export function ImportFlow() {
  const { close } = useSettings();
  // the step and the side it arrives from change together
  const [{ step, dir }, setFlow] = useState<{ step: Step; dir: number }>({ step: { at: "choose" }, dir: 1 });
  const go = (next: Step) => setFlow((now) => ({ step: next, dir: ORDER[next.at] >= ORDER[now.step.at] ? 1 : -1 }));
  const box = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  /** A step that arrives is brought into view from its top, and takes the focus that the
   *  button of the step before gave up when it went. */
  const settle = () => {
    const el = box.current;
    if (!el || !moved.current) return;
    const scroller = el.closest<HTMLElement>(".set-pane");
    // its group's own top margin comes with it: the heading clears the title above
    const top = (el.closest(".set-group") ?? el).getBoundingClientRect().top - 24;
    if (scroller && top < scroller.getBoundingClientRect().top) scroller.scrollTop -= scroller.getBoundingClientRect().top - top;
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
  };
  useEffect(() => {
    moved.current = true;
  }, []);

  const pick = async (source: Source, way: Way) => {
    try {
      const b = await backend();
      const path = way.ext ? await b.pickFile(way.title, [way.ext]) : await b.pickFolder(way.title);
      // the dialog was closed: nothing was chosen, and nothing changes
      if (!path) return;
      go({ at: "reading", source, path });
      const read = await b.readImport(path, source.kind);
      go({ at: "review", source, path, converted: convert(read, Date.now()) });
    } catch (e) {
      go({ at: "choose", error: errorText(e) });
    }
  };

  const add = (converted: Converted) => {
    useStore.getState().addRecords({ folders: converted.folders, notes: converted.notes });
    go({ at: "done", converted });
  };

  const show = (converted: Converted) => {
    useStore.getState().setScope(landing(converted));
    close();
  };

  return (
    <div ref={box} className="im-flow" role="group" aria-label="Import" tabIndex={-1}>
      <AnimatePresence mode="wait" initial={false} custom={dir}>
        <motion.div key={step.at} custom={dir} variants={STEP} initial="from" animate="rest" exit="to" onAnimationStart={settle}>
          {step.at === "choose" && (
            <>
              <ul className="im-sources">
                {SOURCES.map((source) => (
                  <li key={source.kind} className="im-source">
                    <span className="im-icon">
                      <source.icon />
                    </span>
                    <div className="im-source-text">
                      <b>{source.name}</b>
                      <span>{source.what}</span>
                    </div>
                    <div className="set-buttons">
                      {source.ways.map((way) => (
                        <Button key={way.label} size="sm" onClick={() => void pick(source, way)} aria-label={`${source.name}: ${way.label}`}>
                          {way.label}
                        </Button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
              <Said tone="bad">{step.error}</Said>
            </>
          )}

          {step.at === "reading" && (
            <p className="im-reading" role="status">
              <LoaderCircle className="spin" />
              <span>
                Reading <code className="set-code">{step.path}</code>…
              </span>
            </p>
          )}

          {step.at === "review" && <Review step={step} onCancel={() => go({ at: "choose" })} onAdd={() => add(step.converted)} />}

          {step.at === "done" && (
            <div className="im-done">
              <Said>{tally(summarize(step.converted))} came in.</Said>
              <div className="set-buttons">
                <Button variant="primary" onClick={() => show(step.converted)}>
                  Go see them
                </Button>
                <Button variant="quiet" onClick={() => go({ at: "choose" })}>
                  Import something else
                </Button>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Review({ step, onCancel, onAdd }: { step: Extract<Step, { at: "review" }>; onCancel(): void; onAdd(): void }) {
  const s = summarize(step.converted);
  return (
    <section className="im-review" aria-label="What will come in">
      <p className="im-from">
        <step.source.icon />
        <span>
          From <b>{step.source.name}</b>: <code className="set-code selectable">{step.path}</code>
        </span>
      </p>

      <dl className="im-counts">
        <div>
          <dd>{s.notes}</dd>
          <dt>{s.notes === 1 ? "note" : "notes"}</dt>
        </div>
        <div>
          <dd>{s.notebooks}</dd>
          <dt>{s.notebooks === 1 ? "notebook" : "notebooks"}</dt>
        </div>
        <div data-quiet={s.skipped.length === 0 || undefined}>
          <dd>{s.skipped.length}</dd>
          <dt>left out</dt>
        </div>
      </dl>

      {s.notes > 0 ? (
        <ul className="im-titles" aria-label="The first notes">
          {s.titles.map((title, i) => (
            <li key={i} className="clip" title={title}>
              {title}
            </li>
          ))}
          {s.more > 0 && <li className="im-more">and {count(s.more, "more note")}</li>}
        </ul>
      ) : (
        <p className="set-text">No note was found there, so there is nothing to add.</p>
      )}

      {s.skipped.length > 0 && (
        <section className="im-skipped" aria-label="Left out, and why">
          <h5 className="eyebrow">Left out, and why</h5>
          <ul>
            {s.skipped.map((skipped, i) => (
              <li key={i}>
                <code className="set-code selectable">{skipped.path}</code>
                <span>{skipped.why}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="im-foot">
        <span>Nothing has been added yet.</span>
        <Button variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" disabled={s.notes === 0} onClick={onAdd}>
          Add {count(s.notes, "note")}
        </Button>
      </footer>
    </section>
  );
}
