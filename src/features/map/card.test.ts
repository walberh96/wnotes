import { cardAt, cardSide } from "./card";

const view = { w: 1000, h: 600 };
const size = { w: 200, h: 80 };
const at = { x: 500, y: 300, r: 10 };

describe("the card of a lit note", () => {
  it("goes beside the note, clear of it", () => {
    expect(cardAt(at, size, view, "right")).toEqual({ x: 524, y: 260 });
    expect(cardAt(at, size, view, "left")).toEqual({ x: 276, y: 260 });
    expect(cardAt(at, size, view, "below")).toEqual({ x: 400, y: 324 });
    expect(cardAt(at, size, view, "above")).toEqual({ x: 400, y: 196 });
  });

  it("stays inside the map", () => {
    expect(cardAt({ x: 990, y: 590, r: 10 }, size, view, "below")).toEqual({ x: 792, y: 512 });
  });

  it("goes to the right when nothing is in the way", () => {
    expect(cardSide(at, size, view, [])).toBe("right");
    expect(cardSide(at, size, view, [{ x: 290, y: 290, w: 20, h: 20 }])).toBe("right");
  });

  it("goes where it covers the least of what is lit", () => {
    const right = { x: 670, y: 290, w: 20, h: 20 };
    const left = { x: 310, y: 290, w: 20, h: 20 };
    const under = { x: 490, y: 370, w: 20, h: 20 };
    expect(cardSide(at, size, view, [right])).toBe("left");
    expect(cardSide(at, size, view, [right, left])).toBe("below");
    expect(cardSide(at, size, view, [right, left, under])).toBe("above");
    // one lit thing to the right, two to the left, one under, one over: the right is the lesser harm
    expect(cardSide(at, size, view, [right, left, { x: 290, y: 320, w: 60, h: 14 }, under, { x: 480, y: 210, w: 60, h: 14 }])).toBe("right");
  });

  it("minds a long title as much as a disc", () => {
    // a neighbour to the left whose title reaches under where the card would be on the left
    expect(cardSide(at, size, view, [{ x: 540, y: 250, w: 150, h: 14 }])).toBe("left");
    expect(cardSide(at, size, view, [{ x: 540, y: 250, w: 150, h: 14 }, { x: 330, y: 300, w: 160, h: 14 }])).toBe("below");
  });

  it("never lands on its own note for lack of room", () => {
    // in the corner: to the right and below, the map's edge would push it back over the note
    expect(cardSide({ x: 950, y: 560, r: 10 }, size, view, [])).toBe("left");
  });
});
