import { clickSelection } from "./selection";

const order = ["a", "b", "c", "d", "e"];
const plain = { toggle: false, range: false };
const toggle = { toggle: true, range: false };
const range = { toggle: false, range: true };

describe("selecting notes", () => {
  it("leaves a plain click to open the note", () => {
    expect(clickSelection(order, ["a"], "a", "c", plain)).toBeNull();
  });

  it("adds and takes off one note with Ctrl or Cmd", () => {
    expect(clickSelection(order, [], null, "b", toggle)).toEqual(["b"]);
    expect(clickSelection(order, ["b"], "b", "d", toggle)).toEqual(["b", "d"]);
    expect(clickSelection(order, ["b", "d"], "d", "b", toggle)).toEqual(["d"]);
  });

  it("selects the range from the last note clicked, in either direction", () => {
    expect(clickSelection(order, ["b"], "b", "d", range)).toEqual(["b", "c", "d"]);
    expect(clickSelection(order, ["d"], "d", "b", range)).toEqual(["b", "c", "d"]);
    expect(clickSelection(order, ["c"], "c", "c", range)).toEqual(["c"]);
  });

  it("starts a range at the note itself when nothing was clicked before", () => {
    expect(clickSelection(order, [], null, "c", range)).toEqual(["c"]);
  });

  it("falls back to the last selected note when the anchor is no longer shown", () => {
    expect(clickSelection(order, ["a", "b"], "gone", "d", range)).toEqual(["b", "c", "d"]);
  });

  it("adds a range to the selection with both keys", () => {
    expect(clickSelection(order, ["a"], "c", "e", { toggle: true, range: true })).toEqual(["a", "c", "d", "e"]);
  });
});
