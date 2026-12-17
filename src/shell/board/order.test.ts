import { placeNotes } from "./order";

const order = ["a", "b", "c", "d", "e"];

describe("notes ordered by hand", () => {
  it("puts a note before or after another", () => {
    expect(placeNotes(order, ["d"], "b", false)).toEqual(["a", "d", "b", "c", "e"]);
    expect(placeNotes(order, ["a"], "c", true)).toEqual(["b", "c", "a", "d", "e"]);
    expect(placeNotes(order, ["e"], "a", false)).toEqual(["e", "a", "b", "c", "d"]);
  });

  it("moves a selection together, in the order it had", () => {
    expect(placeNotes(order, ["d", "a"], "c", false)).toEqual(["b", "a", "d", "c", "e"]);
  });

  it("changes nothing when dropped on itself or on a note that is not there", () => {
    expect(placeNotes(order, ["b"], "b", true)).toBe(order);
    expect(placeNotes(order, ["b"], "zz", true)).toBe(order);
  });

  it("takes in a note the order did not know", () => {
    expect(placeNotes(order, ["new"], "a", true)).toEqual(["a", "new", "b", "c", "d", "e"]);
  });
});
