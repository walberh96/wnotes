import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import {
  blockOf, continueMarkup, deleteMarker, indentItems, insertBlock, insertCodeBlock, insertDate, insertLink, insertTable, insertTemplate,
  replaceSpec, setBlock, taskChange, toggleInline, toggleTasks,
} from "./commands";
import { syntax } from "./syntax";

/** A state from text where `|` marks the caret, or two of them the selection. */
function at(text: string): EditorState {
  const anchor = text.indexOf("|");
  const head = text.indexOf("|", anchor + 1);
  const doc = text.replace(/\|/g, "");
  return EditorState.create({
    doc,
    selection: head < 0 ? EditorSelection.cursor(anchor) : EditorSelection.range(anchor, head - 1),
    extensions: [syntax],
  });
}
/** The text after a transaction, with the caret or selection marked the same way. */
function after(state: EditorState, spec: TransactionSpec | null): string | null {
  if (!spec) return null;
  const next = state.update(spec).state;
  const { from, to } = next.selection.main;
  const doc = next.doc.toString();
  return from === to ? `${doc.slice(0, from)}|${doc.slice(from)}` : `${doc.slice(0, from)}|${doc.slice(from, to)}|${doc.slice(to)}`;
}
const run = (text: string, command: (state: EditorState) => TransactionSpec | null) => {
  const state = at(text);
  return after(state, command(state));
};

describe("toggleInline", () => {
  const bold = (text: string) => run(text, (s) => toggleInline(s, "**"));
  const italic = (text: string) => run(text, (s) => toggleInline(s, "*"));

  it("wraps and unwraps a selection, keeping it selected", () => {
    expect(bold("hello |world|")).toBe("hello **|world|**");
    expect(bold("hello **|world|**")).toBe("hello |world|");
    expect(bold("hello |**world**|")).toBe("hello |world|");
  });
  it("leaves the spaces at the selection's ends outside the marks", () => {
    expect(bold("|hello |world")).toBe("**|hello|** world");
  });
  it("tells italic from bold by the run of stars", () => {
    expect(italic("**|bold|**")).toBe("***|bold|***");
    expect(italic("***|both|***")).toBe("**|both|**");
    expect(bold("***|both|***")).toBe("*|both|*");
    expect(italic("*|it|*")).toBe("|it|");
  });
  it("with no selection: a pair to type in, taken away when left empty, stepped over when closing", () => {
    expect(bold("say |")).toBe("say **|**");
    expect(bold("say **|**")).toBe("say |");
    expect(bold("say **x|**")).toBe("say **x**|");
  });
  it("works for the other marks", () => {
    expect(run("a |b| c", (s) => toggleInline(s, "~~"))).toBe("a ~~|b|~~ c");
    expect(run("a |b| c", (s) => toggleInline(s, "`"))).toBe("a `|b|` c");
    expect(run("a ==|b|== c", (s) => toggleInline(s, "=="))).toBe("a |b| c");
  });
});

describe("insertLink", () => {
  it("wraps the selection and waits for the address", () => {
    expect(run("see |the docs|", insertLink)).toBe("see [the docs](|)");
    expect(run("see |", insertLink)).toBe("see [|]()");
  });
  it("uses a selected address as the target", () => {
    expect(run("|https://example.com|", insertLink)).toBe("[|](https://example.com)");
  });
});

describe("blocks", () => {
  it("reads what a line is", () => {
    expect(blockOf("  - [x] done")).toEqual({ indent: 2, kind: "task", text: 8 });
    expect(blockOf("## Title").kind).toBe("h2");
    expect(blockOf("12. step")).toEqual({ indent: 0, kind: "numbered", text: 4 });
    expect(blockOf("> said").kind).toBe("quote");
    expect(blockOf("plain").kind).toBe("text");
  });
  it("turns a line into another kind, and back into text when it already is", () => {
    expect(run("hel|lo", (s) => setBlock(s, "h2"))).toBe("## hel|lo");
    expect(run("## hel|lo", (s) => setBlock(s, "h2"))).toBe("hel|lo");
    expect(run("## hel|lo", (s) => setBlock(s, "task"))).toBe("- [ ] hel|lo");
    expect(run("- [x] hel|lo", (s) => setBlock(s, "bullet"))).toBe("- hel|lo");
    expect(run("|", (s) => setBlock(s, "h1"))).toBe("# |");
  });
  it("numbers several lines in order and skips the blank ones", () => {
    expect(run("|one\n\ntwo\nthree|", (s) => setBlock(s, "numbered"))).toBe("1. |one\n\n2. two\n3. three|");
  });
  it("keeps the indentation of a nested item", () => {
    expect(run("    - nes|ted", (s) => setBlock(s, "task"))).toBe("    - [ ] nes|ted");
  });
});

describe("inserting blocks", () => {
  it("puts a block a blank line under the text above", () => {
    expect(run("text|", (s) => insertBlock(s, "---"))).toBe("text\n\n---|");
    expect(run("text\n|", (s) => insertBlock(s, "---"))).toBe("text\n\n---|");
    expect(run("|", (s) => insertBlock(s, "---"))).toBe("---|");
    expect(run("|\nbelow", (s) => insertBlock(s, "---"))).toBe("---|\n\nbelow");
  });
  it("a table, with its first header selected", () => {
    expect(run("|", insertTable)).toBe("| |Column 1| | Column 2 |\n| --- | --- |\n|  |  |");
  });
  it("a code block around the selected lines, or an empty one", () => {
    expect(run("a\n|b\nc|\nd", insertCodeBlock)).toBe("a\n```|\nb\nc\n```\nd");
    expect(run("|", insertCodeBlock)).toBe("```\n|\n```");
  });
  it("today's date and templates", () => {
    expect(run("on |", (s) => insertDate(s, new Date(2026, 11, 31)))).toBe("on 2026-12-31|");
    expect(run("say |", (s) => insertTemplate(s, "hi"))).toBe("say hi|");
    expect(run("text|", (s) => insertTemplate(s, "## A\n\n- \n"))).toBe("text\n\n## A\n\n- |");
  });
});

describe("lists", () => {
  it("Enter continues a list", () => {
    expect(run("- one|", continueMarkup)).toBe("- one\n- |");
    expect(run("  * one|", continueMarkup)).toBe("  * one\n  * |");
    expect(run("- on|e", continueMarkup)).toBe("- on\n- |e");
    expect(run("- [x] done|", continueMarkup)).toBe("- [x] done\n- [ ] |");
    expect(run("- [/] doing|", continueMarkup)).toBe("- [/] doing\n- [ ] |");
  });
  it("Enter counts on in a numbered list and renumbers what follows", () => {
    expect(run("1. a|\n2. b\n3. c", continueMarkup)).toBe("1. a\n2. |\n3. b\n4. c");
    expect(run("9) nine|", continueMarkup)).toBe("9) nine\n10) |");
    expect(run("1. a|\n    - nested\n2. b\n\n2. apart", continueMarkup)).toBe("1. a\n2. |\n    - nested\n3. b\n\n2. apart");
  });
  it("Enter on an empty item ends the list, a nested one steps out first", () => {
    expect(run("- one\n- |", continueMarkup)).toBe("- one\n\n|");
    expect(run("- one\n    - |", continueMarkup)).toBe("- one\n- |");
    expect(run("- [ ] |", continueMarkup)).toBe("|");
    expect(run("text\n\n- |", continueMarkup)).toBe("text\n\n|");
  });
  it("Enter continues and ends a quote", () => {
    expect(run("> said|", continueMarkup)).toBe("> said\n> |");
    expect(run("> said\n> |", continueMarkup)).toBe("> said\n\n|");
    expect(run("> - item\n> - |", continueMarkup)).toBe("> - item\n> |");
    expect(run("> - item|", continueMarkup)).toBe("> - item\n> - |");
  });
  it("leaves Enter alone outside lists, before the marker, and in code", () => {
    expect(run("plain|", continueMarkup)).toBeNull();
    expect(run("|- one", continueMarkup)).toBeNull();
    expect(run("```\n- one|\n```", continueMarkup)).toBeNull();
  });
  it("Tab and Shift+Tab move items a level", () => {
    expect(run("- a\n- b|", (s) => indentItems(s, 1))).toBe("- a\n    - b|");
    expect(run("- a\n    - b|", (s) => indentItems(s, -1))).toBe("- a\n- b|");
    expect(run("- a\n\t- b|", (s) => indentItems(s, -1))).toBe("- a\n- b|");
    expect(run("|- a\n- b|", (s) => indentItems(s, 1))).toBe("    |- a\n    - b|");
    expect(run("plain|", (s) => indentItems(s, 1))).toBeNull();
  });
  it("Backspace after the marker takes the marker", () => {
    expect(run("- |item", deleteMarker)).toBe("|item");
    expect(run("    - [ ] |item", deleteMarker)).toBe("    |item");
    expect(run("- it|em", deleteMarker)).toBeNull();
  });
});

describe("tasks", () => {
  const change = (text: string, next: "todo" | "doing" | "done" | null) => {
    const state = EditorState.create({ doc: text });
    const spec = taskChange(state.doc.line(1), next);
    return spec ? state.update({ changes: spec }).state.doc.toString() : null;
  };
  it("a click goes between to do and done; doing is set and taken off", () => {
    expect(change("- [ ] a", null)).toBe("- [x] a");
    expect(change("- [x] a", null)).toBe("- [ ] a");
    expect(change("- [/] a", null)).toBe("- [x] a");
    expect(change("- [ ] a", "doing")).toBe("- [/] a");
    expect(change("- [/] a", "doing")).toBe("- [ ] a");
    expect(change("not a task", null)).toBeNull();
  });
  it("toggles every task in the selection", () => {
    expect(run("|- [ ] a\ntext\n- [x] b|", toggleTasks)).toBe("|- [x] a\ntext\n- [ ] b|");
  });
});

describe("replaceSpec", () => {
  const replaced = (text: string, body: string) => {
    const state = at(text);
    return after(state, replaceSpec(state, body));
  };
  it("turns the text into the new one", () => {
    for (const [from, to] of [["a\nb\nc", "a\nc"], ["", "x\ny"], ["x\ny\n", ""], ["one", "one\n"], ["a\nb", "b\na"], ["same", "same"]])
      expect(replaced(`|${from}`, to)!.replace("|", "")).toBe(to);
  });
  it("changes only what differs, so the caret stays", () => {
    expect(replaced("one two| three", "one two three four")).toBe("one two| three four");
    expect(replaced("one two| three", "zero one two three")).toBe("zero one two| three");
    const state = at("keep THIS keep|");
    expect(state.update(replaceSpec(state, "keep that keep")).changes.toJSON()).toEqual([5, [4, "that"], 5]);
  });
  it("keeps the caret in its line when the text changed above and below it", () => {
    expect(replaced("top\nmy li|ne\nend", "new top\nadded\nmy line\nnew end\nmore")).toBe("new top\nadded\nmy li|ne\nnew end\nmore");
  });
  it("touches nothing between two changes far apart", () => {
    const state = at("a\nb\nc\nd\ne|");
    expect(state.update(replaceSpec(state, "A\nb\nc\nd\nE")).changes.toJSON()).toEqual([[1, "A"], 7, [1, "E"]]);
  });
  it("puts a caret whose line is gone at the start of what replaced it", () => {
    expect(replaced("a\nmi|ne\nb", "x\ny\nz")).toBe("|x\ny\nz");
    expect(replaced("keep\nmi|ne\nkeep too", "keep\nother\nkeep too")).toBe("keep\n|other\nkeep too");
    expect(replaced("aa|", "aaaa")).toBe("aa|aa");
  });
});
