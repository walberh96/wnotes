import { describe, expect, it } from "vitest";
import {
  attachmentsOf,
  excerptOf,
  linksOf,
  moveTask,
  outlineOf,
  renameLinks,
  setTaskDue,
  setTaskState,
  sinkDone,
  statsOf,
  tagsOf,
  tasksOf,
} from "./markdown";

const note = [
  "# Atlas 2.0 release plan", //                       0
  "", //                                                1
  "Ship it behind a flag. #release (see #atlas)", //    2
  "- [x] Freeze the API surface", //                    3
  "- [/] Migrate the staging data @due(2026-12-20)", // 4
  "- [ ] Write the rollback runbook @due(2026-12-21 09:00)", // 5
  "  - [ ] Ask Priya", //                               6
  "```sh", //                                           7
  "- [ ] not a task #not-a-tag [[not a link]]", //      8
  "```", //                                             9
  "Follow the [[Rollback runbook]] or `#code` and [[Weekly sync|the sync]].", // 10
  "## Rollout", //                                      11
].join("\n");

describe("tasks", () => {
  it("reads state, indent, due date and text, and skips code", () => {
    expect(tasksOf(note)).toEqual([
      { line: 3, indent: 0, state: "done", text: "Freeze the API surface", due: null },
      { line: 4, indent: 0, state: "doing", text: "Migrate the staging data", due: "2026-12-20" },
      { line: 5, indent: 0, state: "todo", text: "Write the rollback runbook", due: "2026-12-21 09:00" },
      { line: 6, indent: 2, state: "todo", text: "Ask Priya", due: null },
    ]);
  });

  it("changes one task's state and nothing else", () => {
    const next = setTaskState(note, 5, "done");
    expect(tasksOf(next).map((t) => t.state)).toEqual(["done", "doing", "done", "todo"]);
    expect(next.split("\n").filter((_, i) => i !== 5)).toEqual(note.split("\n").filter((_, i) => i !== 5));
    expect(setTaskState(note, 2, "done")).toBe(note); // not a task: untouched
  });

  it("sets, replaces and removes a due date", () => {
    expect(tasksOf(setTaskDue(note, 3, "2027-01-02"))[0].due).toBe("2027-01-02");
    expect(tasksOf(setTaskDue(note, 4, "2027-01-03"))[1].due).toBe("2027-01-03");
    const cleared = setTaskDue(note, 4, null);
    expect(tasksOf(cleared)[1].due).toBeNull();
    expect(cleared.split("\n")[4]).toBe("- [/] Migrate the staging data");
  });

  it("moves a task with its subtasks, in both directions", () => {
    const down = moveTask(note, 3, 5).split("\n");
    expect(down.slice(3, 7)).toEqual([
      "- [/] Migrate the staging data @due(2026-12-20)",
      "- [ ] Write the rollback runbook @due(2026-12-21 09:00)",
      "  - [ ] Ask Priya",
      "- [x] Freeze the API surface",
    ]);
    const up = moveTask(note, 5, 3).split("\n");
    expect(up.slice(3, 7)).toEqual([
      "- [ ] Write the rollback runbook @due(2026-12-21 09:00)",
      "  - [ ] Ask Priya",
      "- [x] Freeze the API surface",
      "- [/] Migrate the staging data @due(2026-12-20)",
    ]);
    expect(moveTask(note, 5, 6)).toBe(note); // into its own subtasks: refused
  });

  it("sinks done tasks below the open ones of the same list", () => {
    expect(sinkDone(note).split("\n").slice(3, 7)).toEqual([
      "- [/] Migrate the staging data @due(2026-12-20)",
      "- [ ] Write the rollback runbook @due(2026-12-21 09:00)",
      "  - [ ] Ask Priya",
      "- [x] Freeze the API surface",
    ]);
    expect(sinkDone(sinkDone(note))).toBe(sinkDone(note));
  });
});

describe("tags, links, attachments", () => {
  it("reads tags once each, never from code, headings or numbers", () => {
    expect(tagsOf(note)).toEqual(["release", "atlas"]);
    expect(tagsOf("# Title\n#1 is not, #Año is, #año again, a#b is not")).toEqual(["Año"]);
  });

  it("reads links with their shown text", () => {
    expect(linksOf(note)).toEqual([
      { title: "Rollback runbook", alias: null },
      { title: "Weekly sync", alias: "the sync" },
    ]);
  });

  it("renames a note's links, keeping the shown text", () => {
    const next = renameLinks("[[weekly sync|the sync]] and [[Weekly sync]] and [[Other]]", "Weekly sync", "Sync");
    expect(next).toBe("[[Sync|the sync]] and [[Sync]] and [[Other]]");
  });

  it("lists the attachments a body uses", () => {
    const id = "b6f1c1a2-2d3e-4a5b-8c9d-0e1f2a3b4c5d";
    expect(attachmentsOf(`![a](wn-blob:${id}) [b](wn-blob:${id})`)).toEqual([id]);
  });
});

describe("outline, excerpt, counts", () => {
  it("lists headings with their lines", () => {
    expect(outlineOf(note)).toEqual([
      { level: 1, text: "Atlas 2.0 release plan", line: 0 },
      { level: 2, text: "Rollout", line: 11 },
    ]);
  });

  it("gives the first words without marks or code", () => {
    expect(excerptOf("# Title\n\n**Bold** and [a link](http://x) and [[Note|shown]].\n```\ncode\n```\n- [ ] task")).toBe(
      "Title Bold and a link and shown. task",
    );
    expect(excerptOf("word ".repeat(100), 20)).toBe("word word word word…");
  });

  it("counts words, characters and reading time", () => {
    expect(statsOf("")).toEqual({ words: 0, chars: 0, minutes: 0 });
    expect(statsOf("It's a well-made año.")).toEqual({ words: 4, chars: 21, minutes: 1 });
    expect(statsOf("word ".repeat(660)).minutes).toBe(3);
  });
});
