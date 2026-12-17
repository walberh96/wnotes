import { fold, linksAmong, litBy, matchesOf, nearOf, NONE, shownOf } from "./focus";

// a — b — c in the notebook "x"; c — d, with d in "y"; e alone in "x"; f alone outside every notebook
const nodes = [
  { id: "a", title: "Alpha", folder: "x", links: 1 },
  { id: "b", title: "Beta plan", folder: "x", links: 2 },
  { id: "c", title: "Café notes", folder: "x", links: 2 },
  { id: "d", title: "Plan B", folder: "y", links: 1 },
  { id: "e", title: "Echo", folder: "x", links: 0 },
  { id: "f", title: "Planets", folder: null, links: 0 },
];
const edges = [
  { from: "a", to: "b" },
  { from: "c", to: "b" },
  { from: "c", to: "d" },
];
const near = nearOf(edges);

describe("neighbours", () => {
  it("are the notes one link away, whichever way the link points", () => {
    expect([...near.get("b")!].sort()).toEqual(["a", "c"]);
    expect([...near.get("d")!]).toEqual(["c"]);
    expect(near.get("e")).toBeUndefined();
  });

  it("light a note with them", () => {
    expect([...litBy("c", near)].sort()).toEqual(["b", "c", "d"]);
    expect([...litBy("e", near)]).toEqual(["e"]);
  });
});

describe("the legend's filter", () => {
  it("shows everything by default", () => {
    expect(shownOf(nodes, near, { notebook: null, loose: true }).size).toBe(6);
  });

  it("hides the notes with no link when asked", () => {
    expect([...shownOf(nodes, near, { notebook: null, loose: false })].sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("shows only a notebook and what it links to", () => {
    expect([...shownOf(nodes, near, { notebook: "y", loose: true })].sort()).toEqual(["c", "d"]);
    // x holds a, b, c, e and reaches d through c
    expect([...shownOf(nodes, near, { notebook: "x", loose: true })].sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect([...shownOf(nodes, near, { notebook: "x", loose: false })].sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("has an entry for the notes outside every notebook", () => {
    expect([...shownOf(nodes, near, { notebook: NONE, loose: true })]).toEqual(["f"]);
    expect(shownOf(nodes, near, { notebook: NONE, loose: false }).size).toBe(0);
  });

  it("counts the links between the notes shown", () => {
    expect(linksAmong(edges, new Set(["a", "b", "c", "d"]))).toBe(3);
    expect(linksAmong(edges, new Set(["c", "d"]))).toBe(1);
    expect(linksAmong(edges, new Set(["a", "d"]))).toBe(0);
  });
});

describe("the search", () => {
  it("matches titles without minding case or accents", () => {
    expect(fold("Café")).toBe("cafe");
    expect(matchesOf(nodes, "CAFE").map((n) => n.id)).toEqual(["c"]);
  });

  it("puts a title that starts with the query first, then the most linked", () => {
    expect(matchesOf(nodes, "plan").map((n) => n.id)).toEqual(["d", "f", "b"]);
  });

  it("matches nothing for an empty query", () => {
    expect(matchesOf(nodes, "  ")).toEqual([]);
  });
});
