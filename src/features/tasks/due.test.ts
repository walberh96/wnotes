import { daysAway, dueLabel, joinDue, monthGrid, parseTime, quickDays, shiftDay, shiftMonth, splitDue } from "./due";

const NOW = new Date("2026-12-17T10:00:00").getTime(); // a Thursday

describe("a due mark", () => {
  it("comes apart and goes back together", () => {
    expect(splitDue("2026-12-20 09:00")).toEqual({ day: "2026-12-20", time: "09:00" });
    expect(splitDue("2026-12-20")).toEqual({ day: "2026-12-20", time: "" });
    expect(splitDue(null)).toEqual({ day: null, time: "" });
    expect(joinDue("2026-12-20", "09:00")).toBe("2026-12-20 09:00");
    expect(joinDue("2026-12-20", "")).toBe("2026-12-20");
  });

  it("reads in words", () => {
    expect(dueLabel("2026-12-17", NOW)).toBe("Today");
    expect(dueLabel("2026-12-17 09:00", NOW)).toBe("Today 09:00");
    expect(dueLabel("2026-12-18", NOW)).toBe("Tomorrow");
    expect(dueLabel("2026-12-16 18:30", NOW)).toBe("Yesterday 18:30");
    expect(dueLabel("2026-12-21", NOW)).toBe("Mon");
    expect(dueLabel("2026-12-24", NOW)).toBe("Dec 24");
    expect(dueLabel("2026-12-01", NOW)).toBe("Dec 1");
    expect(dueLabel("2027-01-05", NOW)).toBe("Jan 5, 2027");
  });
});

describe("a typed time", () => {
  it("is read in the ways people write one", () => {
    expect(parseTime("9")).toBe("09:00");
    expect(parseTime("9:30")).toBe("09:30");
    expect(parseTime("930")).toBe("09:30");
    expect(parseTime("1430")).toBe("14:30");
    expect(parseTime("14.05")).toBe("14:05");
    expect(parseTime("2pm")).toBe("14:00");
    expect(parseTime(" 9:30 PM ")).toBe("21:30");
    expect(parseTime("12am")).toBe("00:00");
    expect(parseTime("12 p.m.")).toBe("12:00");
  });

  it("is none when empty, and refused when it is not a time", () => {
    expect(parseTime("  ")).toBe("");
    for (const bad of ["24", "9:75", "13pm", "0am", "soon", "9m", "1:2:3"]) expect(parseTime(bad)).toBeNull();
  });
});

describe("days and months", () => {
  it("shifts a day across months and years", () => {
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDay("2026-12-17", 7)).toBe("2026-12-24");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("counts whole days from today", () => {
    expect(daysAway("2026-12-17", NOW)).toBe(0);
    expect(daysAway("2026-12-10", NOW)).toBe(-7);
    expect(daysAway("2027-01-01", NOW)).toBe(15);
  });

  it("lays a month out as six weeks from the week's first day", () => {
    const sunday = monthGrid("2026-12", 0);
    expect(sunday).toHaveLength(6);
    expect(sunday[0]).toEqual(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(sunday[5][6]).toBe("2027-01-09");
    const monday = monthGrid("2026-12", 1);
    expect(monday[0][0]).toBe("2026-11-30");
    expect(monthGrid("2026-11", 0)[0][0]).toBe("2026-11-01"); // a month that starts on the first weekday
  });

  it("offers today, tomorrow and the coming Monday", () => {
    expect(quickDays("2026-12-17").map((q) => q.day)).toEqual(["2026-12-17", "2026-12-18", "2026-12-21"]);
    expect(quickDays("2026-12-21")[2].day).toBe("2026-12-28"); // on a Monday, the next one
    expect(quickDays("2026-12-20")[2].day).toBe("2026-12-21"); // on a Sunday
  });
});
