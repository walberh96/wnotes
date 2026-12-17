import { diffWords } from "./diff";

const text = (pieces: ReturnType<typeof diffWords>, ...kinds: string[]) => pieces.filter((p) => kinds.includes(p.kind)).map((p) => p.text).join("");

describe("what differs between two texts", () => {
  it("is nothing for the same text", () => {
    expect(diffWords("One two three.", "One two three.")).toEqual([{ kind: "same", text: "One two three." }]);
    expect(diffWords("", "")).toEqual([]);
  });

  it("marks the words added and the words removed", () => {
    expect(diffWords("Ship it on Friday.", "Ship it on Monday, carefully.")).toEqual([
      { kind: "same", text: "Ship it on " },
      { kind: "removed", text: "Friday." },
      { kind: "added", text: "Monday, carefully." },
    ]);
  });

  it("keeps what is shared in the middle", () => {
    const d = diffWords("alpha beta gamma delta", "alpha gamma delta epsilon");
    expect(text(d, "removed").trim()).toBe("beta");
    expect(text(d, "added").trim()).toBe("epsilon");
  });

  it("gives back each text whole: what is the same plus its own side", () => {
    const from = "- [ ] Write the runbook\n- [x] Freeze the API\n\nNotes go here.";
    const to = "- [x] Write the runbook\n- [x] Freeze the API\n\nNew notes go here, with more.";
    const d = diffWords(from, to);
    expect(text(d, "same", "removed")).toBe(from);
    expect(text(d, "same", "added")).toBe(to);
  });

  it("handles a text that was empty", () => {
    expect(diffWords("", "new words")).toEqual([{ kind: "added", text: "new words" }]);
    expect(diffWords("old words", "")).toEqual([{ kind: "removed", text: "old words" }]);
  });
});
