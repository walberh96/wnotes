import { hash, prefsOf } from "./prefs";

describe("the screen's settings", () => {
  it("start as the list by due date, with nothing filtered", () => {
    expect(prefsOf({})).toEqual({ board: false, byNote: false, done: false, doneOpen: false, folder: 0, tag: 0 });
  });

  it("are read from the layout, beside what else it holds", () => {
    expect(prefsOf({ navigator: true, tasksBoard: true, tasksFolder: 42, tasksDone: true })).toMatchObject({ board: true, folder: 42, done: true, byNote: false });
  });

  it("ignore a value of the wrong kind", () => {
    expect(prefsOf({ tasksBoard: 1, tasksFolder: true })).toMatchObject({ board: false, folder: 0 });
  });

  it("name a notebook or a tag by a number that is never 0", () => {
    expect(hash("a1b2")).toBe(hash("a1b2"));
    expect(hash("a1b2")).not.toBe(hash("a1b3"));
    expect(Number.isInteger(hash("release"))).toBe(true);
    expect(hash("")).not.toBe(0);
  });
});
