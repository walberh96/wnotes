import { useEffect, useReducer } from "react";

/** The whole seconds left until `until` (a time in ms), counting down; 0 once it has passed. */
export function useCountdown(until: number): number {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => {
      tick();
      if (until <= Date.now()) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [until]);
  // read from the clock on every render: never a second behind the time it was given
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}
