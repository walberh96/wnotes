import { boundsOf, centerOn, fit, FIT_MAX_K, MAX_K, MIN_K, mix, same, spring, toScreen, toWorld, zoomAt } from "./camera";

const view = { w: 1000, h: 600 };
const pad = { top: 60, right: 20, bottom: 40, left: 20 };

describe("the camera", () => {
  it("goes to the screen and back", () => {
    const c = { k: 2, x: 30, y: -10 };
    const s = toScreen(c, 5, 7);
    expect(s).toEqual({ x: 40, y: 4 });
    expect(toWorld(c, s.x, s.y)).toEqual({ x: 5, y: 7 });
  });

  it("zooms toward the pointer: the point under it stays under it", () => {
    const c = { k: 1, x: 100, y: 50 };
    const under = toWorld(c, 400, 300);
    const z = zoomAt(c, 400, 300, 1.7);
    expect(z.k).toBeCloseTo(1.7);
    expect(toScreen(z, under.x, under.y).x).toBeCloseTo(400);
    expect(toScreen(z, under.x, under.y).y).toBeCloseTo(300);
  });

  it("stops zooming at its limits, still anchored", () => {
    const c = { k: 1, x: 0, y: 0 };
    expect(zoomAt(c, 10, 10, 1000).k).toBe(MAX_K);
    const out = zoomAt(c, 10, 10, 0.0001);
    expect(out.k).toBe(MIN_K);
    expect(toScreen(out, 10, 10).x).toBeCloseTo(10);
  });

  it("frames a box inside the padding, centered", () => {
    const b = { x0: -400, y0: -100, x1: 400, y1: 100 };
    const c = fit(b, view, pad);
    // 960 wide of room for 800: the width decides
    expect(c.k).toBeCloseTo(1.2);
    const a = toScreen(c, b.x0, b.y0);
    const z = toScreen(c, b.x1, b.y1);
    expect(a.x).toBeCloseTo(20);
    expect(z.x).toBeCloseTo(980);
    expect((a.y + z.y) / 2).toBeCloseTo(60 + 500 / 2);
  });

  it("does not blow a few notes up to the whole window", () => {
    expect(fit({ x0: 0, y0: 0, x1: 10, y1: 10 }, view, pad).k).toBe(FIT_MAX_K);
  });

  it("finds the box around discs, radius included", () => {
    expect(boundsOf([])).toBeNull();
    expect(boundsOf([{ x: 0, y: 0, r: 5 }, { x: 100, y: -20, r: 10 }])).toEqual({ x0: -5, y0: -30, x1: 110, y1: 5 });
  });

  it("centers on a point of the graph", () => {
    const c = centerOn(50, 80, 2, view, pad);
    expect(toScreen(c, 50, 80)).toEqual({ x: 500, y: 310 });
  });

  it("mixes two cameras from one to the other", () => {
    const a = { k: 0.5, x: 0, y: 0 };
    const b = { k: 2, x: -300, y: 120 };
    expect(same(mix(a, b, 0, view), a)).toBe(true);
    expect(same(mix(a, b, 1, view), b)).toBe(true);
    expect(mix(a, b, 0.5, view).k).toBeCloseTo(1);
  });

  it("springs a little past the end and lands on it", () => {
    expect(spring(0)).toBe(0);
    expect(spring(1)).toBe(1);
    const peak = Math.max(...Array.from({ length: 100 }, (_, i) => spring(i / 100)));
    expect(peak).toBeGreaterThan(1.01);
    expect(peak).toBeLessThan(1.06);
    expect(Math.abs(spring(0.99) - 1)).toBeLessThan(0.01);
  });
});
