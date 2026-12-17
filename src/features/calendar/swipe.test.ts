import { describe, expect, it } from "vitest";
import { still, swipe, type Swipe } from "./swipe";

/** Plays wheel events 16 ms apart from `t0`; returns the steps they gave and where it ended. */
function play(dxs: number[], from: Swipe = still, t0 = 1000) {
  let s = from;
  const steps: number[] = [];
  dxs.forEach((dx, i) => {
    const r = swipe(s, dx, 0, t0 + i * 16);
    s = r.next;
    if (r.step) steps.push(r.step);
  });
  return { steps, s, end: t0 + dxs.length * 16 };
}

describe("a swipe on the trackpad", () => {
  it("turns one page once it has travelled far enough", () => {
    expect(play([10, 20]).steps).toEqual([]);
    expect(play([10, 20, 30, 40]).steps).toEqual([1]);
    expect(play([-10, -20, -30, -40]).steps).toEqual([-1]);
  });

  it("turns one page only, however long it coasts", () => {
    const coasting = [40, 60, 80, 70, 55, 40, 30, 22, 16, 11, 8, 5, 3, 2, 1, 1];
    expect(play(coasting).steps).toEqual([1]);
  });

  it("starts again after a quiet moment", () => {
    const first = play([40, 60, 30, 10, 3]);
    expect(first.steps).toEqual([1]);
    expect(play([-40, -60], first.s, first.end + 300).steps).toEqual([-1]);
  });

  it("is not turned twice by a swipe that starts slowly and then speeds up", () => {
    expect(play([10, 12, 14, 16, 18, 80, 120, 100, 60, 30, 5, 40]).steps).toEqual([1]);
  });

  it("forgets a travel that stopped short", () => {
    const short = play([20, 20]);
    expect(play([20, 20], short.s, short.end + 300).steps).toEqual([]);
  });

  it("leaves a vertical scroll alone", () => {
    const r = swipe(still, 30, 80, 1000);
    expect(r.step).toBe(0);
    expect(r.next).toBe(still);
  });
});
