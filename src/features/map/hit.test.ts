import { hit } from "./hit";

const discs = [
  { id: "a", sx: 0, sy: 0, sr: 10 },
  { id: "b", sx: 30, sy: 0, sr: 4 },
  { id: "c", sx: 12, sy: 0, sr: 10 },
];

describe("the note under the pointer", () => {
  it("is the disc that holds the point", () => {
    expect(hit(discs, -8, 0)?.id).toBe("a");
    expect(hit(discs, 31, 3)?.id).toBe("b");
  });

  it("is none on the ground", () => {
    expect(hit(discs, 60, 60)).toBeNull();
    expect(hit(discs, 30, 5)).toBeNull();
  });

  it("is the nearest center where two discs overlap", () => {
    expect(hit(discs, 5, 0)?.id).toBe("a");
    expect(hit(discs, 7, 0)?.id).toBe("c");
  });

  it("reaches a little past a small disc", () => {
    expect(hit(discs, 30, 7, 4)?.id).toBe("b");
    expect(hit(discs, 30, 9, 4)).toBeNull();
  });
});
