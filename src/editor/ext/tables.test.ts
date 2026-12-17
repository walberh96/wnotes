import { parseTable } from "./tables";

describe("parseTable", () => {
  it("reads the header, the alignment and the rows", () => {
    const table = parseTable("| Step | Share | Owner |\n| :--- | ---: | :---: |\n| Canary | 10% | Ana |\n| Half | 50% | Marco |")!;
    expect(table.head.map((c) => c.text)).toEqual(["Step", "Share", "Owner"]);
    expect(table.align).toEqual(["left", "right", "center"]);
    expect(table.rows.map((r) => r.map((c) => c.text))).toEqual([
      ["Canary", "10%", "Ana"],
      ["Half", "50%", "Marco"],
    ]);
  });
  it("knows where each cell's text starts in the source", () => {
    const source = "| a | b |\n| - | - |\n| one |  two |";
    const table = parseTable(source)!;
    expect(source.slice(table.head[1].from, table.head[1].from + 1)).toBe("b");
    expect(source.slice(table.rows[0][0].from).startsWith("one")).toBe(true);
    expect(source.slice(table.rows[0][1].from).startsWith("two")).toBe(true);
  });
  it("works without the outer pipes and with no alignment", () => {
    const table = parseTable("a | b\n--- | ---\n1 | 2")!;
    expect(table.align).toEqual([null, null]);
    expect(table.rows[0].map((c) => c.text)).toEqual(["1", "2"]);
  });
  it("keeps a pipe that is escaped or inside code in its cell", () => {
    const table = parseTable("| a | b |\n| - | - |\n| x \\| y | `p | q` |")!;
    expect(table.rows[0].map((c) => c.text)).toEqual(["x | y", "`p | q`"]);
  });
  it("fills a short row and cuts a long one", () => {
    const table = parseTable("| a | b |\n| - | - |\n| 1 |\n| 1 | 2 | 3 |")!;
    expect(table.rows.map((r) => r.map((c) => c.text))).toEqual([
      ["1", ""],
      ["1", "2"],
    ]);
  });
  it("refuses what is not a table", () => {
    expect(parseTable("| a | b |")).toBeNull();
    expect(parseTable("| a | b |\n| - |")).toBeNull();
    expect(parseTable("| a | b |\n| x | y |")).toBeNull();
  });
});
