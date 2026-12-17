import { EditorState } from "@codemirror/state";
import { search, SearchQuery, setSearchQuery } from "@codemirror/search";
import { countMatches } from "./find";
import { attachmentMarkdown } from "./media";

describe("attachmentMarkdown", () => {
  it("draws an image and links any other file", () => {
    expect(attachmentMarkdown("shot.png", "wn-blob:1234abcd", true)).toBe("![shot.png](wn-blob:1234abcd)");
    expect(attachmentMarkdown("spec.pdf", "wn-blob:1234abcd", false)).toBe("[spec.pdf](wn-blob:1234abcd)");
  });
  it("escapes the brackets of a name", () => {
    expect(attachmentMarkdown("a [draft].pdf", "wn-blob:1234abcd", false)).toBe("[a \\[draft\\].pdf](wn-blob:1234abcd)");
  });
});

describe("countMatches", () => {
  const state = (query: string, anchor = 0, head = 0) =>
    EditorState.create({ doc: "one two one Two one", selection: { anchor, head }, extensions: [search()] }).update({
      effects: setSearchQuery.of(new SearchQuery({ search: query })),
    }).state;
  it("counts the matches and finds the one selected", () => {
    expect(countMatches(state("one"))).toEqual({ total: 3, current: 0 });
    expect(countMatches(state("one", 8, 11))).toEqual({ total: 3, current: 2 });
    expect(countMatches(state("two"))).toEqual({ total: 2, current: 0 });
    expect(countMatches(state("zzz"))).toEqual({ total: 0, current: 0 });
    expect(countMatches(state(""))).toEqual({ total: 0, current: 0 });
  });
});
