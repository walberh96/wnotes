import { AnimatePresence, motion } from "motion/react";
import { useRef } from "react";
import { spring } from "../../ui/motion";

/** A number that ticks: the old one leaves upward as a larger one arrives from below. Both
 *  stand in the same cell meanwhile (screen.css), so nothing has to be taken out of the flow. */
export function Count({ n }: { n: number }) {
  const last = useRef(n);
  const up = n >= last.current ? 1 : -1;
  last.current = n;
  return (
    <span className="tk-count">
      <AnimatePresence initial={false} custom={up}>
        <motion.span
          key={n}
          custom={up}
          variants={{ from: (d: number) => ({ y: d * 9, opacity: 0 }), at: { y: 0, opacity: 1 }, to: (d: number) => ({ y: d * -9, opacity: 0 }) }}
          initial="from"
          animate="at"
          exit="to"
          transition={spring.snap}
        >
          {n}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
