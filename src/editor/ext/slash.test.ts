import { filterSlash, rank, score, slashItems } from "./slash";

const names = (query: string, templates: { id: string; title: string; body: string }[] = []) =>
  filterSlash(slashItems(templates), query).map((item) => item.name);

describe("score", () => {
  it("ranks a prefix over a word's start, a part of a word, and letters in order", () => {
    expect(score("he", "Heading 1")).toBeGreaterThan(score("li", "Bullet list"));
    expect(score("li", "Bullet list")).toBeGreaterThan(score("is", "Bullet list"));
    expect(score("is", "Bullet list")).toBeGreaterThan(score("blt", "Bullet list"));
    expect(score("xyz", "Bullet list")).toBe(0);
    expect(score("", "anything")).toBeGreaterThan(0);
  });
});

describe("the slash filter", () => {
  it("lists everything with no query, the templates last", () => {
    const all = names("", [{ id: "t", title: "Meeting notes", body: "" }]);
    expect(all.slice(0, 3)).toEqual(["Heading 1", "Heading 2", "Heading 3"]);
    expect(all).toContain("Decision");
    expect(all).toContain("Diagram");
    expect(all.at(-1)).toBe("Meeting notes");
  });
  it("filters by name as you type", () => {
    expect(names("hea")).toEqual(["Heading 1", "Heading 2", "Heading 3"]);
    expect(names("code")).toEqual(["Code block"]);
    expect(names("code b")).toEqual(["Code block"]);
  });
  it("finds an item by its other words", () => {
    expect(names("h2")).toEqual(["Heading 2"]);
    expect(names("todo")).toEqual(["Task"]);
    expect(names("mermaid")).toEqual(["Diagram"]);
    expect(names("callout")).toEqual(["Note", "Tip", "Warning", "Decision"]);
  });
  it("puts the closest match first", () => {
    expect(names("ta")[0]).toBe("Task");
    expect(names("ta")).toContain("Table");
    expect(names("d")[0]).toBe("Divider");
  });
  it("finds templates by their title, and nothing for nonsense", () => {
    expect(names("meet", [{ id: "t", title: "Meeting notes", body: "" }])).toEqual(["Meeting notes"]);
    expect(names("zzz")).toEqual([]);
  });
});

describe("rank", () => {
  it("is fuzzy on a title and keeps the given order between equals", () => {
    const titles = ["Atlas 2.0 release plan", "Rollback runbook", "Weekly sync", "Reading list"];
    expect(rank(titles, "rlbk", (t) => t)).toEqual(["Rollback runbook"]);
    expect(rank(titles, "r", (t) => t)).toEqual(["Rollback runbook", "Reading list", "Atlas 2.0 release plan"]);
    expect(rank(titles, "", (t) => t)).toEqual(titles);
  });
});
