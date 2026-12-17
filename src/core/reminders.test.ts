import { expect, it } from "vitest";
import { dueReminders } from "./reminders";
import { allTasks } from "./select";
import type { Note } from "./types";

const note = (body: string): Note => ({
  id: "n1", folder: null, title: "Plan", body, icon: null, color: null, pinned: false, archived: false,
  template: false, daily: null, created: 0, updated: 0, deleted: null,
});
const at = (s: string) => new Date(s).getTime();
const tasks = allTasks([
  note(
    [
      "- [ ] call the bank @due(2026-12-17 14:30)",
      "- [ ] pay rent @due(2026-12-17)",
      "- [x] done already @due(2026-12-17 08:00)",
      "- [ ] next week @due(2026-12-24)",
      "- [ ] no date",
    ].join("\n"),
  ),
]);
const titles = (now: string, raised: string[] = []) => dueReminders(tasks, at(now), new Set(raised)).map((r) => r.title);

it("raises a timed task at its time and a dated one at nine", () => {
  expect(titles("2026-12-17T08:59:00")).toEqual([]);
  expect(titles("2026-12-17T09:00:00")).toEqual(["pay rent"]);
  expect(titles("2026-12-17T14:30:00")).toEqual(["call the bank", "pay rent"]);
});

it("raises each once, and nothing that is more than a day late", () => {
  const first = dueReminders(tasks, at("2026-12-17T15:00:00"), new Set());
  expect(titles("2026-12-17T15:01:00", first.map((r) => r.key))).toEqual([]);
  expect(titles("2026-12-18T14:29:00")).toEqual(["call the bank"]);
  expect(titles("2026-12-18T14:30:00")).toEqual([]);
});
