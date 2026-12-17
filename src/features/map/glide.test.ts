import { same, toScreen, toWorld, zoomAt } from "./camera";
import { createGlide } from "./glide";

const view = { w: 800, h: 600 };
/** Steps at 60 frames a second until the camera rests; returns how many frames it took. */
function run(g: ReturnType<typeof createGlide>, each?: () => void): number {
  let frames = 0;
  for (let now = 0; g.step(now, 1000 / 60, view) && frames < 600; now += 1000 / 60) {
    frames++;
    each?.();
  }
  return frames;
}

describe("the camera in motion", () => {
  it("glides to where it is sent and comes to rest there", () => {
    const g = createGlide(false);
    g.glide({ k: 2, x: 100, y: -50 });
    expect(g.cam.k).toBe(1);
    const frames = run(g);
    expect(frames).toBeGreaterThan(5);
    expect(frames).toBeLessThan(60);
    expect(g.cam).toEqual({ k: 2, x: 100, y: -50 });
    expect(g.step(0, 16, view)).toBe(false);
  });

  it("keeps the point under the pointer still all the way through a zoom", () => {
    const g = createGlide(false);
    g.jump({ k: 1, x: 40, y: 20 });
    const under = toWorld(g.cam, 300, 200);
    g.glide(zoomAt(g.target, 300, 200, 1.5));
    let worst = 0;
    run(g, () => {
      const at = toScreen(g.cam, under.x, under.y);
      worst = Math.max(worst, Math.hypot(at.x - 300, at.y - 200));
      // the wheel turns again before the last glide has ended
      if (g.cam.k < 1.2) g.glide(zoomAt(g.target, 300, 200, 1.1));
    });
    expect(worst).toBeLessThan(0.01);
  });

  it("flies with a spring: a little past, then exactly there, in well under a second", () => {
    const g = createGlide(false);
    g.fly({ k: 2, x: 0, y: 0 });
    let peak = 0;
    const frames = run(g, () => (peak = Math.max(peak, g.cam.k)));
    expect(peak).toBeGreaterThan(2);
    expect(same(g.cam, { k: 2, x: 0, y: 0 })).toBe(true);
    expect(frames).toBeLessThan(45);
  });

  it("coasts after the ground is thrown, slows, and stops", () => {
    const g = createGlide(false);
    g.toss(900, 0);
    const first = (g.step(0, 16, view), g.cam.x);
    const frames = run(g);
    expect(first).toBeGreaterThan(10);
    expect(g.cam.x).toBeGreaterThan(100);
    expect(g.cam.x).toBeLessThan(900 * 0.3);
    expect(frames).toBeLessThan(90);
  });

  it("jumps instead of gliding when less motion is asked for", () => {
    const g = createGlide(true);
    g.fly({ k: 2, x: 5, y: 5 });
    expect(g.cam).toEqual({ k: 2, x: 5, y: 5 });
    g.glide({ k: 3, x: 0, y: 0 });
    expect(g.cam.k).toBe(3);
    g.toss(500, 500);
    expect(run(g)).toBeLessThanOrEqual(1);
    expect(g.cam).toEqual({ k: 3, x: 0, y: 0 });
  });
});
