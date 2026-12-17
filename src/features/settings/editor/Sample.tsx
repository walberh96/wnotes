import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { AppSettings } from "../../../core/types";
import "./editor.css";

const FACE: Record<AppSettings["editorFont"], string> = {
  sans: "var(--f-ui)",
  serif: "var(--f-serif)",
  mono: "var(--f-mono)",
};

interface Props {
  font: AppSettings["editorFont"];
  size: number;
  width: number;
}

/** A paragraph set as the editor sets it: the real face, size and column, so its lines break
 *  where a note's would. A column wider than this sheet is shown smaller, and says so. */
export function Sample({ font, size, width }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  useLayoutEffect(() => {
    const fit = () => {
      if (stage.current && column.current) setZoom(Math.min(1, stage.current.clientWidth / column.current.offsetWidth));
    };
    fit();
    // the column is measured in characters: its width changes when a face finishes loading
    const seen = new ResizeObserver(fit);
    seen.observe(column.current!);
    seen.observe(stage.current!);
    return () => seen.disconnect();
  }, []);

  return (
    <figure className="ed-sample" aria-label="Sample of a note's text">
      <div
        ref={stage}
        className="ed-stage"
        style={{ "--editor-font": FACE[font], "--editor-size": `${size}px`, "--editor-width": `${width}ch`, "--zoom": zoom } as CSSProperties}
      >
        <div ref={column} className="ed-column">
          <p>
            Ship the new sync engine behind a flag, then widen it in three steps. Nothing ships on a Friday. The rollout pauses on its own if the
            error rate stays above half a percent for five minutes, and support hears about it before anyone else does.
          </p>
          <p>If it goes wrong, the runbook says who to call, what to switch off, and in what order.</p>
        </div>
      </div>
      <figcaption className="ed-caption" data-shown={zoom < 0.995 || undefined} aria-hidden={zoom >= 0.995}>
        Shown at {Math.round(zoom * 100)}% to fit here
      </figcaption>
    </figure>
  );
}
