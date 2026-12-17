import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";
import { reduced, spring } from "../../../ui/motion";
import "./parts.css";

/** How far a digit rolls; not at all for a person who asked for less motion. */
const FAR = reduced ? "0%" : "70%";
const NEAR = reduced ? "0%" : "-70%";

/** A digit rolls up when the number grows and down when it shrinks. */
const ROLL = {
  from: (up: boolean) => ({ y: up ? FAR : NEAR, opacity: 0 }),
  rest: { y: "0%", opacity: 1 },
  // gone with a plain fade: a spring would keep the old digit about while it settles
  to: (up: boolean) => ({ y: up ? NEAR : FAR, opacity: 0, transition: spring.fade }),
};

/** A number that ticks: only the digits that change move. For the eye; the control beside it
 *  says the value to a screen reader. */
export function Ticker({ value }: { value: number }) {
  const before = useRef(value);
  const up = value >= before.current;
  useEffect(() => {
    before.current = value;
  }, [value]);
  const digits = String(value).split("");
  return (
    <span className="set-tick" aria-hidden="true">
      {digits.map((digit, i) => (
        // counted from the right: the units stay the units when a digit is added in front
        <span key={digits.length - i} className="set-tick-cell">
          <AnimatePresence initial={false} custom={up}>
            <motion.span key={digit} custom={up} variants={ROLL} initial="from" animate="rest" exit="to" transition={spring.snap}>
              {digit}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}
