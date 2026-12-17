import { motion, useTransform, type MotionValue } from "motion/react";
import type { ReactNode } from "react";
import type { Deck as Pages, Page } from "./pages";
import "./calendar.css";

interface Props {
  deck: Pages;
  /** Where the strip is, in slots. */
  pos: MotionValue<number>;
  /** Draws one month. */
  children(month: number): ReactNode;
}

/** The months as cards on one strip. A month keeps its page while it is in flight, so its
 *  numbers are never drawn twice; at rest there is one page. */
export function Deck({ deck, pos, children }: Props) {
  return (
    <div className="cal-deck">
      {deck.pages.map((page) => (
        <Sheet key={page.month} page={page} pos={pos} front={page.slot === deck.at}>
          {children(page.month)}
        </Sheet>
      ))}
    </div>
  );
}

interface SheetProps {
  page: Page;
  pos: MotionValue<number>;
  front: boolean;
  children: ReactNode;
}

/** One month on the strip: dealt like a card, it comes in a little smaller and dimmer and lands at full size. */
function Sheet({ page, pos, front, children }: SheetProps) {
  const x = useTransform(pos, (p) => `${(page.slot - p) * 100}%`);
  const off = useTransform(pos, (p) => Math.min(1, Math.abs(page.slot - p)));
  const scale = useTransform(off, [0, 1], [1, 0.94]);
  const opacity = useTransform(off, [0, 1], [1, 0.2]);
  return (
    // a month on its way out takes neither the focus nor a click
    <motion.div className="cal-sheet" style={{ x, scale, opacity }} inert={!front} data-front={front || undefined}>
      {children}
    </motion.div>
  );
}
