import { LockOpen } from "lucide-react";
import { animate } from "motion/react";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { flood, floodShort, spring } from "../../ui/motion";
import { Orb } from "../../ui/Orb";
import { ui, type FloodOrigin } from "../ui";
import "./frame.css";

interface Props {
  origin: FloodOrigin;
  /** The workspace, opened through the flood as a growing circle. */
  target: RefObject<HTMLElement | null>;
}

const EASE = [0.5, 0, 0.2, 1] as const;

/** The unlock: the vault's orb pulses, its color floods the window as a circle, and the
 *  workspace opens through it while the orb flies to its place in the dock. */
export function Flood({ origin, target }: Props) {
  const color = useRef<HTMLDivElement>(null);
  const fly = useRef<HTMLDivElement>(null);
  const icon = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = color.current!;
    const work = target.current;
    const orb = fly.current!;
    const box = el.getBoundingClientRect();
    const t = origin.short ? floodShort : flood;
    const x = origin.x - box.left;
    const y = origin.y - box.top;
    const far = Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y)) + 8;
    const circle = (r: number) => `circle(${r}px at ${x}px ${y}px)`;
    const end = t.revealAt + t.reveal;

    el.style.clipPath = circle(0);
    if (work) work.style.clipPath = circle(0);
    const runs = [animate(el, { clipPath: [circle(0), circle(far)] }, { duration: t.grow, delay: t.growAt, ease: EASE })];
    if (work) {
      runs.push(animate(work, { clipPath: [circle(0), circle(far)] }, { duration: t.reveal, delay: t.revealAt, ease: EASE }));
    }
    if (t.pulse) {
      runs.push(animate(orb, { scale: [1, 0.84, 1.18, 1] }, { duration: t.pulse, ease: "easeInOut" }));
      runs.push(animate(icon.current!, { opacity: [0, 1, 1, 0] }, { duration: end, times: [0, 0.16, 0.6, 1] }));
    }
    // the orb lands on the dock's marker for this vault, which shows when it arrives
    const home = work?.querySelector<HTMLElement>(".vorb.on")?.getBoundingClientRect();
    if (home) {
      runs.push(
        animate(
          orb,
          { x: home.left + home.width / 2 - origin.x, y: home.top + home.height / 2 - origin.y, scale: home.width / origin.size },
          { ...spring.soft, delay: t.revealAt },
        ),
      );
    }
    const done = setTimeout(() => ui({ flood: null, picked: null }), end * 1000 + 60);
    return () => {
      clearTimeout(done);
      runs.forEach((r) => r.stop());
      if (work) work.style.clipPath = "";
    };
  }, [origin, target]);

  return (
    <>
      <div ref={color} className="flood" data-hue={origin.hue} />
      <div
        ref={fly}
        className="flood-orb"
        style={{ left: origin.x - origin.size / 2, top: origin.y - origin.size / 2, ["--orb" as string]: `${origin.size}px` }}
      >
        <Orb hue={origin.hue} icon={origin.icon} />
        <span ref={icon} className="flood-icon">
          <LockOpen />
        </span>
      </div>
    </>
  );
}
