import { columnsFor, masonry } from "./masonry";

describe("masonry", () => {
  it("fits as many columns as the width allows, at least one", () => {
    expect(columnsFor(1172, 260, 14)).toBe(4);
    expect(columnsFor(1492, 260, 14)).toBe(5);
    expect(columnsFor(200, 260, 14)).toBe(1);
    expect(columnsFor(534, 260, 14)).toBe(2);
  });

  it("puts each card in the shortest column, the leftmost on a tie", () => {
    const { at, height } = masonry(
      [
        { id: "a", span: 1, height: 100 },
        { id: "b", span: 1, height: 50 },
        { id: "c", span: 1, height: 80 },
        { id: "d", span: 1, height: 10 },
      ],
      3,
      320,
      10,
    );
    expect(at.a).toEqual({ x: 0, y: 0, w: 100 });
    expect(at.b).toEqual({ x: 110, y: 0, w: 100 });
    expect(at.c).toEqual({ x: 220, y: 0, w: 100 });
    // under b, the shortest
    expect(at.d).toEqual({ x: 110, y: 60, w: 100 });
    expect(height).toBe(100);
  });

  it("lets a pinned card span two columns, on top of the taller of the two", () => {
    const { at } = masonry(
      [
        { id: "a", span: 1, height: 100 },
        { id: "b", span: 1, height: 40 },
        { id: "p", span: 2, height: 60 },
        { id: "c", span: 1, height: 20 },
      ],
      3,
      320,
      10,
    );
    // columns 1 and 2 (heights 50 and 0) beat columns 0 and 1 (110 and 50)
    expect(at.p).toEqual({ x: 110, y: 50, w: 210 });
    // column 0 (110) against 1 and 2 (120): c goes under a
    expect(at.c).toEqual({ x: 0, y: 110, w: 100 });
  });

  it("narrows a span to the columns there are", () => {
    const { at } = masonry([{ id: "p", span: 2, height: 60 }], 1, 300, 10);
    expect(at.p).toEqual({ x: 0, y: 0, w: 300 });
  });

  it("is empty for no cards", () => {
    expect(masonry([], 4, 1000, 14)).toEqual({ at: {}, height: 0 });
  });
});
