import { motion } from "motion/react";
import type { ReactNode } from "react";
import { spring, stagger } from "./motion";

interface Props {
  /** Where it comes from, in pixels off its place. */
  x?: number;
  y?: number;
  /** Its turn among the parts that arrive together. */
  order?: number;
  /** Seconds before the first part moves. */
  delay?: number;
  className?: string;
  children: ReactNode;
}

/** A part of a screen that arrives with it: it lands on its place a moment after its neighbour. */
export function Enter({ x = 0, y = 0, order = 0, delay = 0, className, children }: Props) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, x, y }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      transition={{ ...spring.pop, delay: delay + order * stagger.bar }}
    >
      {children}
    </motion.div>
  );
}
