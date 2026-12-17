import { place } from "./place";

const win = { w: 1280, h: 800 };
const size = { w: 200, h: 300 };

describe("place", () => {
  it("opens under the anchor, aligned to its start", () => {
    expect(place({ x: 100, y: 40, w: 80, h: 30 }, size, win)).toEqual({ x: 100, y: 76 });
  });

  it("aligns to the anchor's end when asked", () => {
    expect(place({ x: 600, y: 40, w: 80, h: 30 }, size, win, "bottom-end")).toEqual({ x: 480, y: 76 });
  });

  it("flips above when there is no room below", () => {
    expect(place({ x: 100, y: 700, w: 80, h: 30 }, size, win).y).toBe(700 - 6 - 300);
  });

  it("stays inside the window at its edges", () => {
    const p = place({ x: 1250, y: 780, w: 0, h: 0 }, size, win);
    expect(p.x).toBe(1280 - 200 - 8);
    expect(p.y + size.h).toBeLessThanOrEqual(800 - 8);
    expect(place({ x: -40, y: 10, w: 10, h: 10 }, size, win).x).toBe(8);
  });

  it("keeps a box taller than the window at the top margin", () => {
    expect(place({ x: 10, y: 400, w: 10, h: 10 }, { w: 100, h: 900 }, win).y).toBe(8);
  });

  it("puts a tooltip above, centered, and below when the top has no room", () => {
    expect(place({ x: 300, y: 400, w: 40, h: 40 }, { w: 100, h: 24 }, win, "top")).toEqual({ x: 270, y: 370 });
    expect(place({ x: 300, y: 4, w: 40, h: 40 }, { w: 100, h: 24 }, win, "top").y).toBe(50);
  });

  it("puts a box to the right, centered on the anchor, and flips left at the edge", () => {
    expect(place({ x: 12, y: 100, w: 40, h: 40 }, { w: 100, h: 24 }, win, "right")).toEqual({ x: 58, y: 108 });
    expect(place({ x: 1220, y: 100, w: 40, h: 40 }, { w: 100, h: 24 }, win, "right").x).toBe(1220 - 6 - 100);
  });
});
