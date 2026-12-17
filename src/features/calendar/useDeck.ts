import { animate, useMotionValue, type MotionValue } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { reduced, spring } from "../../ui/motion";
import { front, settle, start, turn, type Deck } from "./pages";

export interface DeckState {
  deck: Deck;
  /** Where the strip is, in slots: between two while a page turns. */
  pos: MotionValue<number>;
  /** The month in front. */
  month: number;
  /** Turns to a month, or to the one a step away from the month in front. */
  go(to: number | ((month: number) => number)): void;
}

/**
 * The month on screen and the pages in flight around it. Turning slides the strip one slot on a
 * spring; a turn made while it still moves starts from its speed, and when it comes to rest
 * only the month in front is left.
 */
export function useDeck(first: number): DeckState {
  const pos = useMotionValue(0);
  const [deck, setDeck] = useState(() => start(first));
  const go = useCallback<DeckState["go"]>(
    (to) => setDeck((d) => turn(d, typeof to === "function" ? to(front(d).month) : to, pos.get())),
    [pos],
  );

  useEffect(() => {
    // a turn asked for in the very moment the strip arrives must not lose the page it leaves from
    const rest = () => setDeck((d) => (pos.get() === d.at ? settle(d) : d));
    if (reduced) {
      // no slide for a person who asked for less motion: the month is simply there
      pos.jump(deck.at);
      rest();
      return;
    }
    const flight = animate(pos, deck.at, { ...spring.mid, onComplete: rest });
    return () => flight.stop();
  }, [deck.at, pos]);

  return { deck, pos, month: front(deck).month, go };
}
