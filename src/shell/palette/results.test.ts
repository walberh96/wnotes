import { ArrowRight } from "lucide-react";
import type { Command } from "../commands";
import { highlight, markTitle, matchCommands } from "./results";

const cmd = (id: string, title: string): Command => ({ id, title, keys: null, icon: ArrowRight, run: () => {} });

describe("the palette's results", () => {
  it("marks only what was typed when it begins the matched word", () => {
    expect(highlight("Rollback runbook", ["rollback"], "roll", 200)).toEqual({ before: "", match: "Roll", after: "back runbook" });
  });

  it("marks the whole word when the match is a correction of a typo", () => {
    // the index matched "runbook" for "runbok": no prefix of the word was typed whole
    expect(highlight("Rollback runbook", ["runbook"], "runbok", 200)).toEqual({ before: "Rollback ", match: "runbook", after: "" });
  });

  it("gives the words around a match in the text", () => {
    const h = highlight("If it goes wrong, follow the Rollback runbook. Then tell support what happened in the channel.", ["rollback"], "roll", 16);
    expect(h?.match).toBe("Roll");
    expect(h?.before.endsWith("follow the ")).toBe(true);
    expect(h?.before.startsWith("…")).toBe(true);
    expect(h?.after.startsWith("back runbook")).toBe(true);
  });

  it("is null when the words are not in the text", () => {
    expect(highlight("Weekly sync", ["rollback"], "roll")).toBeNull();
  });

  it("ignores filters and accents in the query", () => {
    expect(highlight("Año nuevo", ["ano"], "tag:x an", 200)).toEqual({ before: "", match: "Añ", after: "o nuevo" });
  });

  it("filters commands by every word, the ones that start with the query first", () => {
    const all = [cmd("a", "Go to Trash"), cmd("b", "Toggle focus mode"), cmd("c", "Today's note"), cmd("d", "New note")];
    expect(matchCommands(all, "to").map((c) => c.id)).toEqual(["b", "c", "a"]);
    expect(matchCommands(all, "note new").map((c) => c.id)).toEqual(["d"]);
    expect(matchCommands(all, "")).toEqual(all);
    expect(matchCommands(all, "zzz")).toEqual([]);
  });

  it("marks the query in a command's title", () => {
    expect(markTitle("Toggle focus mode", "foc")).toEqual({ before: "Toggle ", match: "foc", after: "us mode" });
    expect(markTitle("New note", "zzz")).toBeNull();
  });
});
