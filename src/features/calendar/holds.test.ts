import { describe, expect, it } from "vitest";
import type { Folder, Note } from "../../core/types";
import { dayLabel, daysOf, notesOn, openFirst, streakOf, toneOf, worstTone } from "./holds";

const at = (day: string, time = "12:00") => new Date(`${day}T${time}:00`).getTime();
const NOW = at("2026-12-17", "10:00");

let n = 0;
const note = (over: Partial<Note>): Note => ({
  id: `n${++n}`,
  folder: null,
  title: "",
  body: "",
  icon: null,
  color: null,
  pinned: false,
  archived: false,
  template: false,
  daily: null,
  created: NOW,
  updated: NOW,
  deleted: null,
  ...over,
});
const folder = (id: string, color: Folder["color"], parent: string | null = null): Folder => ({ id, name: id, parent, order: 0, icon: null, color });

describe("what a day holds", () => {
  const folders = [folder("journal", "sky"), folder("atlas", "coral")];

  it("finds each day's note with its hue", () => {
    const days = daysOf(
      [note({ daily: "2026-12-16", folder: "journal" }), note({ daily: "2026-12-15", color: "rose", folder: "journal" }), note({ daily: "2026-12-14" })],
      folders,
    );
    expect(days.get("2026-12-16")?.hue).toBe("sky");
    expect(days.get("2026-12-15")?.hue).toBe("rose");
    expect(days.get("2026-12-14")?.daily).not.toBeNull();
    expect(days.get("2026-12-14")?.hue).toBeNull();
    expect(days.has("2026-12-13")).toBe(false);
  });

  it("takes the note the store would open: the first living one, never a trashed one", () => {
    const first = note({ daily: "2026-12-16", title: "first" });
    const days = daysOf([note({ daily: "2026-12-16", title: "trashed", deleted: NOW }), first, note({ daily: "2026-12-16", title: "second" })], []);
    expect(days.get("2026-12-16")?.daily).toBe(first);
    expect(daysOf([note({ daily: "2026-12-10", deleted: NOW })], []).has("2026-12-10")).toBe(false);
  });

  it("puts each task on the day it is due, with its note's hue, in the order of the clock", () => {
    const plan = note({
      title: "Plan",
      folder: "atlas",
      body: ["- [ ] late @due(2026-12-17 16:30)", "- [x] early @due(2026-12-17 09:00)", "- [ ] any time @due(2026-12-17)", "- [ ] no date", "- [/] next year @due(2027-01-02)"].join("\n"),
    });
    const days = daysOf([plan], folders);
    expect(days.get("2026-12-17")?.tasks.map((t) => t.task.text)).toEqual(["any time", "early", "late"]);
    expect(days.get("2026-12-17")?.tasks[0].hue).toBe("coral");
    expect(days.get("2026-12-17")?.daily).toBeNull();
    expect(days.get("2027-01-02")?.tasks).toHaveLength(1);
    expect(days.size).toBe(2);
  });

  it("leaves out the tasks of trashed and archived notes and of templates", () => {
    const body = "- [ ] hidden @due(2026-12-17)";
    expect(daysOf([note({ body, deleted: NOW }), note({ body, archived: true }), note({ body, template: true })], []).size).toBe(0);
  });

  it("shows the open tasks before the done ones in a cell", () => {
    const days = daysOf([note({ body: "- [x] a @due(2026-12-17)\n- [ ] b @due(2026-12-17)\n- [x] c @due(2026-12-17)\n- [/] d @due(2026-12-17)" })], []);
    expect(openFirst(days.get("2026-12-17")!.tasks).map((t) => t.task.text)).toEqual(["b", "d", "a", "c"]);
  });
});

describe("how a task reads", () => {
  const tasks = daysOf(
    [
      note({
        body: [
          "- [ ] yesterday @due(2026-12-16)",
          "- [ ] earlier today @due(2026-12-17 09:00)",
          "- [ ] later today @due(2026-12-17 18:00)",
          "- [/] today @due(2026-12-17)",
          "- [ ] tomorrow @due(2026-12-18)",
          "- [x] done long ago @due(2026-12-01)",
        ].join("\n"),
      }),
    ],
    [],
  );
  const tone = (text: string) => toneOf([...tasks.values()].flatMap((h) => h.tasks).find((t) => t.task.text === text)!.task, NOW);

  it("is red once overdue and open, amber today, struck when done", () => {
    expect(tone("yesterday")).toBe("overdue");
    expect(tone("earlier today")).toBe("overdue");
    expect(tone("later today")).toBe("today");
    expect(tone("today")).toBe("today");
    expect(tone("tomorrow")).toBe("upcoming");
    expect(tone("done long ago")).toBe("done");
  });

  it("gives a count the most pressing tone among its tasks", () => {
    expect(worstTone(tasks.get("2026-12-17")!.tasks, NOW)).toBe("overdue");
    expect(worstTone(tasks.get("2026-12-18")!.tasks, NOW)).toBe("upcoming");
    expect(worstTone(tasks.get("2026-12-01")!.tasks, NOW)).toBe("done");
  });
});

describe("the streak", () => {
  const has = (...days: string[]) => (day: string) => days.includes(day);

  it("counts back from today", () => {
    expect(streakOf(has("2026-12-17", "2026-12-16", "2026-12-15"), "2026-12-17")).toEqual({ days: 3, today: true });
  });

  it("counts back from yesterday while today's note is not written", () => {
    expect(streakOf(has("2026-12-16", "2026-12-15"), "2026-12-17")).toEqual({ days: 2, today: false });
  });

  it("stops at the first day without a note", () => {
    expect(streakOf(has("2026-12-17", "2026-12-16", "2026-12-14", "2026-12-13"), "2026-12-17").days).toBe(2);
  });

  it("is nothing when neither today nor yesterday has one", () => {
    expect(streakOf(has("2026-12-15", "2026-12-14"), "2026-12-17")).toEqual({ days: 0, today: false });
    expect(streakOf(has(), "2026-12-17").days).toBe(0);
  });

  it("goes on across the end of a month and of a year", () => {
    expect(streakOf(has("2027-01-02", "2027-01-01", "2026-12-31", "2026-12-30"), "2027-01-02").days).toBe(4);
    expect(streakOf(has("2024-03-01", "2024-02-29", "2024-02-28"), "2024-03-01").days).toBe(3);
  });
});

describe("the notes of a day", () => {
  it("lists what was made or last edited that day, the latest first, without the day's own note", () => {
    const made = note({ title: "made", created: at("2026-12-17", "08:00"), updated: at("2026-12-17", "08:05") });
    const edited = note({ title: "edited", created: at("2026-12-01"), updated: at("2026-12-17", "09:30") });
    const madeThenEdited = note({ title: "made, edited later", created: at("2026-12-17", "07:00"), updated: at("2026-12-19") });
    const daily = note({ title: "the day's note", daily: "2026-12-17", created: at("2026-12-17") });
    const other = note({ title: "another day", created: at("2026-12-10"), updated: at("2026-12-11") });
    const gone = note({ title: "trashed", created: at("2026-12-17"), deleted: NOW });
    const list = notesOn([made, edited, madeThenEdited, daily, other, gone], "2026-12-17");
    expect(list.map((x) => [x.note.title, x.what])).toEqual([
      ["edited", "edited"],
      ["made", "created"],
      ["made, edited later", "created"],
    ]);
    expect(list[2].at).toBe(madeThenEdited.created);
  });
});

describe("a day's name", () => {
  it("says the date and what the day holds", () => {
    const days = daysOf(
      [note({ daily: "2026-12-17" }), note({ body: "- [ ] a @due(2026-12-17 09:00)\n- [x] b @due(2026-12-17)\n- [ ] c @due(2026-12-17 20:00)" })],
      [],
    );
    expect(dayLabel("2026-12-17", days.get("2026-12-17"), "2026-12-17", NOW)).toBe(
      "Thursday, December 17, 2026, today, daily note, 3 tasks due, 1 overdue, 1 done",
    );
    expect(dayLabel("2026-12-18", undefined, "2026-12-17", NOW)).toBe("Friday, December 18, 2026");
  });

  it("says when everything due is done", () => {
    const days = daysOf([note({ body: "- [x] a @due(2026-12-20)" })], []);
    expect(dayLabel("2026-12-20", days.get("2026-12-20"), "2026-12-17", NOW)).toBe("Sunday, December 20, 2026, 1 task due, all done");
  });
});
