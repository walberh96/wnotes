import { bestOf, keywords } from "./sources";

const hit = (id: string, score: number) => ({ id, score, terms: [] });

describe("the notes a question is answered from", () => {
  it("keeps the words that carry the question", () => {
    expect(keywords("What is the plan for the Atlas rollout?")).toEqual(["rollout", "atlas", "plan"]);
    expect(keywords("  ")).toEqual([]);
  });

  it("keeps at most six words, each once", () => {
    expect(keywords("alpha alpha bravo charlie delta echoes foxtrot golfing hotel").length).toBe(6);
  });

  it("prefers the notes that match more of the words", () => {
    const best = bestOf([
      [hit("a", 9), hit("b", 3)],
      [hit("b", 2), hit("c", 1)],
      [hit("b", 5)],
    ]);
    expect(best).toEqual(["b", "a", "c"]);
  });

  it("gives at most eight", () => {
    const many = Array.from({ length: 20 }, (_, i) => hit(`n${i}`, 20 - i));
    expect(bestOf([many]).length).toBe(8);
    expect(bestOf([])).toEqual([]);
  });
});
