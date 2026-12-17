import { dueLabel, dueState, formatDue, monthGrid, parseDue, parseTime, shiftDate } from "./due";

const now = new Date(2026, 11, 17, 10, 30); // Thursday, December 17, 2026, 10:30

describe("the date chip's state", () => {
  it("is past due before today, today on the day, upcoming after", () => {
    expect(dueState({ date: "2026-12-16", time: null }, false, now)).toBe("overdue");
    expect(dueState({ date: "2026-12-17", time: null }, false, now)).toBe("today");
    expect(dueState({ date: "2026-12-18", time: null }, false, now)).toBe("upcoming");
    expect(dueState({ date: "2025-12-31", time: null }, false, now)).toBe("overdue");
  });
  it("counts the time on the day itself", () => {
    expect(dueState({ date: "2026-12-17", time: "09:00" }, false, now)).toBe("overdue");
    expect(dueState({ date: "2026-12-17", time: "10:30" }, false, now)).toBe("today");
    expect(dueState({ date: "2026-12-17", time: "18:00" }, false, now)).toBe("today");
  });
  it("is never red or amber on a done task", () => {
    expect(dueState({ date: "2026-01-05", time: null }, true, now)).toBe("done");
    expect(dueState({ date: "2026-12-17", time: null }, true, now)).toBe("done");
  });
});

describe("the date chip's words", () => {
  it("names the days around today", () => {
    expect(dueLabel({ date: "2026-12-16", time: null }, now)).toBe("Yesterday");
    expect(dueLabel({ date: "2026-12-17", time: "09:00" }, now)).toBe("Today, 09:00");
    expect(dueLabel({ date: "2026-12-18", time: null }, now)).toBe("Tomorrow");
  });
  it("writes other days short, with the year when it is another one", () => {
    expect(dueLabel({ date: "2026-12-20", time: null }, now)).toBe("Dec 20");
    expect(dueLabel({ date: "2027-01-05", time: "14:30" }, now)).toBe("Jan 5, 2027, 14:30");
  });
});

describe("the mark", () => {
  it("is read and written both ways", () => {
    expect(parseDue("@due(2026-12-20)")).toEqual({ date: "2026-12-20", time: null });
    expect(parseDue("@due(2026-12-20 09:00)")).toEqual({ date: "2026-12-20", time: "09:00" });
    expect(parseDue("@due(soon)")).toBeNull();
    expect(formatDue({ date: "2026-12-20", time: null })).toBe("@due(2026-12-20)");
    expect(formatDue({ date: "2026-12-20", time: "09:00" })).toBe("@due(2026-12-20 09:00)");
  });
  it("reads a time however it is typed", () => {
    expect(parseTime("9")).toBe("09:00");
    expect(parseTime("930")).toBe("09:30");
    expect(parseTime("14:05")).toBe("14:05");
    expect(parseTime("25:00")).toBeNull();
    expect(parseTime("soon")).toBeNull();
  });
});

describe("the picker's month", () => {
  it("is whole weeks, completed by the days around the month", () => {
    const december = monthGrid(2026, 11, 1); // weeks from Monday
    expect(december[0]).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(december.at(-1)!.at(-1)).toBe("2027-01-03");
    expect(december).toHaveLength(5);
    expect(december.every((week) => week.length === 7)).toBe(true);
  });
  it("starts the week where it is told", () => {
    expect(monthGrid(2026, 11, 0)[0][0]).toBe("2026-11-29"); // from Sunday
    expect(monthGrid(2026, 1, 0)).toHaveLength(4); // February 2026 starts on a Sunday
  });
  it("shifts a date across a month and a year", () => {
    expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDate("2026-03-01", -1)).toBe("2026-02-28");
  });
});
