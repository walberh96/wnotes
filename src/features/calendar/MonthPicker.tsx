import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { IconButton } from "../../ui/IconButton";
import type { Box } from "../../ui/place";
import { Popover } from "../../ui/Popover";
import { monthName, monthShort, yearOf } from "./month";
import "./popover.css";

interface Props {
  /** Where it opens from; `null` closes it. */
  anchor: Box | null;
  /** The month on screen. */
  month: number;
  /** Today's month. */
  thisMonth: number;
  onPick(month: number): void;
  onClose(): void;
}

/** Under the month's name: the twelve months of a year, and the years one step away. */
export function MonthPicker({ anchor, onClose, ...rest }: Props) {
  return (
    <Popover anchor={anchor} onClose={onClose} className="cal-picker" label="Choose a month">
      <Months {...rest} />
    </Popover>
  );
}

const STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };

function Months({ month, thisMonth, onPick }: Omit<Props, "anchor" | "onClose">) {
  const [year, setYear] = useState(yearOf(month));
  const grid = useRef<HTMLDivElement>(null);
  const items = () => [...(grid.current?.querySelectorAll<HTMLElement>("button") ?? [])];

  useEffect(() => {
    // as it opens, the month on screen takes the focus
    items()[month % 12]?.focus({ preventScroll: true });
  }, [month]);

  // the arrows walk the months; past either end they go on into the next year
  const onKeyDown = (e: KeyboardEvent) => {
    const step = STEP[e.key];
    const at = items().indexOf(document.activeElement as HTMLElement);
    if (!step || at < 0) return;
    e.preventDefault();
    const to = at + step;
    if (to < 0 || to > 11) setYear((y) => y + Math.sign(step));
    items()[(to + 12) % 12].focus();
  };

  return (
    <>
      <div className="cal-picker-head">
        <IconButton size="sm" icon={ChevronLeft} label="Previous year" onClick={() => setYear((y) => y - 1)} />
        <b aria-live="polite">{year}</b>
        <IconButton size="sm" icon={ChevronRight} label="Next year" onClick={() => setYear((y) => y + 1)} />
      </div>
      <div ref={grid} className="cal-picker-months" role="group" aria-label={`Months of ${year}`} onKeyDown={onKeyDown}>
        {Array.from({ length: 12 }, (_, i) => {
          const m = year * 12 + i;
          return (
            <button
              key={i}
              type="button"
              className="cal-picker-month"
              aria-pressed={m === month}
              aria-label={`${monthName(m)} ${year}`}
              data-now={m === thisMonth || undefined}
              onClick={() => onPick(m)}
            >
              {monthShort(m)}
            </button>
          );
        })}
      </div>
    </>
  );
}
