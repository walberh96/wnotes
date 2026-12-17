import { motion } from "motion/react";
import { memo, useState, type MouseEvent } from "react";
import type { Hue, Note } from "../../core/types";
import { reduced, spring } from "../../ui/motion";
import { Card } from "./Card";
import "./board.css";

interface Props {
  note: Note;
  hue: Hue | null;
  notebook: string | null;
  selected: boolean;
  wide: boolean;
  x: number;
  y: number;
  w: number;
  /** Its height is known: until then it is laid out but not shown. */
  placed: boolean;
  /** Seconds before it is dealt, read when it first shows: the cards there when the board
   *  arrives come one after another, a later one just lands. `null`: it is simply there. */
  deal: number | null;
  /** A little rotation it lands from, so the hand is not a grid. */
  tilt: number;
  onClick(e: MouseEvent, id: string): void;
}

/** A card's place on the board: where the layout puts it and how it is dealt. It can be
 *  dragged onto a notebook (`data-drag`). */
export const CardSlot = memo(function CardSlot({ note, x, y, w, placed, deal, tilt, ...card }: Props) {
  const [wait] = useState(deal);
  return (
    <div
      className="slot"
      data-id={note.id}
      data-drag={`note:${note.id}`}
      data-order={note.id}
      data-x={x}
      data-y={y}
      style={{ width: w, transform: `translate(${x}px, ${y}px)`, visibility: placed ? "visible" : "hidden" }}
    >
      {wait === null || reduced ? (
        // not one of the cards that are dealt: it needs nothing that moves it
        <div>
          <Card note={note} {...card} />
        </div>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: -40, rotate: tilt, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, rotate: 0, scale: 1 }}
          transition={{ ...spring.pop, delay: wait }}
        >
          <Card note={note} {...card} />
        </motion.div>
      )}
    </div>
  );
});
