import "./controls.css";

interface Props {
  done: number;
  total: number;
  /** "2 of 4" instead of "2/4". */
  long?: boolean;
  /** Only the ring. */
  bare?: boolean;
}

/** How many of a note's tasks are done, in the hue of where it stands. */
export function ProgressRing({ done, total, long, bare }: Props) {
  const left = total ? 100 - (done / total) * 100 : 100;
  return (
    <span className="ring" role="img" aria-label={`${done} of ${total} tasks done`}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle className="ring-track" cx="12" cy="12" r="9" />
        <circle className="ring-arc" cx="12" cy="12" r="9" pathLength={100} style={{ strokeDashoffset: left }} />
      </svg>
      {!bare && (
        <b aria-hidden="true">
          <span className="ring-done">{done}</span>
          {long ? " of " : "/"}
          {total}
        </b>
      )}
    </span>
  );
}
