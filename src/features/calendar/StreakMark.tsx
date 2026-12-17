import { Flame } from "lucide-react";
import { motion } from "motion/react";
import { spring } from "../../ui/motion";
import type { Streak } from "./holds";
import "./calendar.css";

/** How many days in a row have a daily note. Nothing at all when there is no streak; its flame
 *  is lit only once today's note is written. */
export function StreakMark({ streak }: { streak: Streak }) {
  if (!streak.days) return null;
  const days = `${streak.days} ${streak.days === 1 ? "day" : "days"}`;
  const tip = streak.today ? `${days} in a row with a daily note` : `${days} in a row up to yesterday: today's note keeps it going`;
  return (
    <p className="cal-streak" data-lit={streak.today || undefined} data-tip={tip}>
      <Flame />
      {/* a new count lands in the old one's place */}
      <motion.b key={streak.days} aria-hidden="true" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={spring.pop}>
        {streak.days}
      </motion.b>
      <span aria-hidden="true">{streak.days === 1 ? "day" : "days"} in a row</span>
      <span className="sr-only">{tip}</span>
    </p>
  );
}
