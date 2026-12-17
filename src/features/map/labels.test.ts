import { ALL_AT, boxOf, titlesOf, wanting, type Tag } from "./labels";

const tag = (id: string, x: number, y: number, over: Partial<Tag> = {}): Tag => ({ id, x, y, r: 5, w: 60, rank: 1, must: false, ...over });
const shown = (tags: Tag[], k: number) => Object.fromEntries(titlesOf(tags, k));

describe("which titles show", () => {
  it("puts a title under its disc or over it, centered, or beside it", () => {
    const t = tag("a", 100, 50, { r: 10, w: 40 });
    expect(boxOf(t)).toEqual({ x: 80, y: 64, w: 40, h: 14 });
    expect(boxOf(t, "above")).toEqual({ x: 80, y: 22, w: 40, h: 14 });
    expect(boxOf(t, "right")).toEqual({ x: 114, y: 43, w: 40, h: 14 });
    expect(boxOf(t, "left")).toEqual({ x: 46, y: 43, w: 40, h: 14 });
  });

  it("shows the larger notes at an overview and leaves the small ones bare", () => {
    const tags = [tag("hub", 0, 0, { r: 12, rank: 9 }), tag("leaf", 300, 0), tag("other", 600, 0)];
    expect(shown(tags, 0.8)).toEqual({ hub: "below" });
  });

  it("never leaves an overview bare: the most linked notes in view show", () => {
    const tags = Array.from({ length: 80 }, (_, i) => tag(`n${i}`, i * 200, 0, { rank: 2 + i }));
    const titles = titlesOf(tags, 0.3);
    expect(titles.size).toBe(10);
    expect(titles.has("n79")).toBe(true);
    expect(titles.has("n0")).toBe(false);
    // in a small map, fewer: one in six
    expect(titlesOf(tags.slice(0, 12), 0.3).size).toBe(2);
  });

  it("shows every title once zoomed in", () => {
    const tags = [tag("a", 0, 0), tag("b", 300, 0), tag("c", 600, 0, { rank: 0 })];
    expect(titlesOf(tags, ALL_AT).size).toBe(3);
  });

  it("always shows the hovered note and its neighbours", () => {
    const tags = [tag("lit", 0, 0, { must: true, rank: 0 }), tag("dim", 300, 0)];
    expect(shown(tags, 0.5)).toEqual({ lit: "below" });
  });

  it("moves a title over its disc when the place under it is taken", () => {
    const tags = [tag("small", 0, 0, { rank: 1 }), tag("big", 30, 4, { rank: 8 })];
    expect(shown(tags, 2)).toEqual({ big: "below", small: "above" });
  });

  it("drops the less important title when no place is free", () => {
    // five notes on one spot: a title on each side of it, and none left for the fifth
    const tags = [1, 2, 3, 4, 5].map((rank) => tag(`n${rank}`, 0, 0, { rank, r: 8 }));
    expect(shown(tags, 2)).toEqual({ n5: "below", n4: "above", n3: "right", n2: "left" });
  });

  it("gives a lit note's title its place first, whatever the size of the note beside it", () => {
    const tags = [tag("hub", 0, 0, { rank: 40, r: 14 }), tag("hovered", 20, 0, { rank: 1, must: true })];
    // under and over, the hovered note's title would cover the hub
    expect(shown(tags, 1)).toEqual({ hovered: "right", hub: "below" });
  });

  it("goes to the side where it covers fewer notes, and never drops a title for a disc", () => {
    const hub = tag("hub", 0, 0, { r: 12, rank: 9 });
    const around = [tag("s", 0, 30), tag("n", 0, -30), tag("e", 40, 0), tag("w", -40, 0)].map((t) => ({ ...t, rank: 0 }));
    expect(shown([hub, around[0]], 0.8)).toEqual({ hub: "above" });
    expect(shown([hub, around[0], around[1]], 0.8)).toEqual({ hub: "right" });
    expect(shown([hub, ...around], 0.8)).toEqual({ hub: "below" });
  });

  it("drops a title that shows only for the zoom rather than cover a note or be cut", () => {
    // notes on every side of "leaf": no clean place for its title
    const crowd = [tag("s", 0, 16), tag("n", 0, -16), tag("e", 30, 0), tag("w", -30, 0)].map((t) => ({ ...t, w: 1 }));
    expect(titlesOf([tag("leaf", 0, 0), ...crowd], 2).has("leaf")).toBe(false);
    expect(titlesOf([tag("leaf", 0, 0, { must: true }), ...crowd], 2).has("leaf")).toBe(true);
    // in a view too small for it on any side
    expect(titlesOf([tag("leaf", 30, 10)], 2, undefined, { w: 60, h: 20 }).size).toBe(0);
  });

  it("keeps a title inside the view when a place there is free", () => {
    const view = { w: 200, h: 100 };
    const at = (x: number, y: number) => Object.fromEntries(titlesOf([tag("a", x, y)], 2, undefined, view));
    expect(at(100, 50)).toEqual({ a: "below" });
    // under the note at the bottom edge the title would be cut: it goes over it
    expect(at(100, 90)).toEqual({ a: "above" });
    // at the left edge a centered title would be cut: it goes to the right
    expect(at(10, 50)).toEqual({ a: "right" });
    expect(at(190, 50)).toEqual({ a: "left" });
  });

  it("keeps a title on the side it was", () => {
    expect(shown([tag("a", 0, 0, { side: "above" })], 2)).toEqual({ a: "above" });
  });

  it("keeps a title clear of the next one", () => {
    // 60 wide each, centers 70 apart: 10 pixels between them
    expect(shown([tag("a", 0, 0), tag("b", 70, 0)], 2)).toEqual({ a: "below", b: "below" });
    expect(shown([tag("a", 0, 0), tag("b", 62, 0)], 2)).toEqual({ a: "below", b: "above" });
  });

  it("orders the same notes the same way every time", () => {
    const tags = [tag("b", 0, 0), tag("a", 10, 0)];
    expect(wanting(tags, 2).map((w) => w.tag.id)).toEqual(["a", "b"]);
    expect(shown(tags, 2)).toEqual({ a: "below", b: "above" });
  });
});
