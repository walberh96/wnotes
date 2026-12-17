import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  away,
  daysBetween,
  daysIn,
  firstDayOf,
  firstOf,
  fullDate,
  monthGrid,
  monthOf,
  monthTitle,
  moveDay,
  weekdays,
  weekStart,
} from "./month";

const DEC_2026 = 2026 * 12 + 11;

describe("months as numbers", () => {
  it("counts a month from its day and back", () => {
    expect(monthOf("2026-12-17")).toBe(DEC_2026);
    expect(firstOf(DEC_2026)).toBe("2026-12-01");
    expect(firstOf(DEC_2026 + 1)).toBe("2027-01-01");
    expect(firstOf(monthOf("2027-01-31") - 1)).toBe("2026-12-01");
    expect(monthTitle(DEC_2026)).toBe("December 2026");
  });

  it("knows a leap February", () => {
    expect(daysIn(monthOf("2024-02-01"))).toBe(29);
    expect(daysIn(monthOf("2026-02-01"))).toBe(28);
    expect(daysIn(monthOf("2100-02-01"))).toBe(28);
    expect(daysIn(monthOf("2000-02-01"))).toBe(29);
  });
});

describe("moving by days and months", () => {
  it("crosses the end of a month and of a year", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("does not lose a day when the clocks change", () => {
    // the United States moved its clocks on 2026-03-08 and 2026-11-01
    expect(addDays("2026-03-07", 2)).toBe("2026-03-09");
    expect(addDays("2026-11-02", -2)).toBe("2026-10-31");
    expect(daysBetween("2026-03-01", "2026-03-31")).toBe(30);
  });

  it("keeps the day of the month, or takes the last one of a shorter month", () => {
    expect(addMonths("2026-12-17", 1)).toBe("2027-01-17");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
  });

  it("counts whole days between two days", () => {
    expect(daysBetween("2026-12-17", "2026-12-17")).toBe(0);
    expect(daysBetween("2026-12-17", "2027-01-01")).toBe(15);
    expect(daysBetween("2026-12-17", "2026-12-10")).toBe(-7);
  });
});

describe("a month as weeks", () => {
  it("fills the first and the last week with the neighbours' days", () => {
    // December 2026 starts on a Tuesday and ends on a Thursday
    const weeks = monthGrid(DEC_2026, 0);
    expect(weeks).toHaveLength(5);
    expect(weeks[0]).toEqual(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(weeks[4][6]).toBe("2027-01-02");
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  it("starts the week where it is told to", () => {
    const monday = monthGrid(DEC_2026, 1);
    expect(monday[0][0]).toBe("2026-11-30");
    expect(monday[4][6]).toBe("2027-01-03");
    const saturday = monthGrid(DEC_2026, 6);
    expect(saturday[0][0]).toBe("2026-11-28");
  });

  it("takes four, five or six weeks as the month needs", () => {
    // February 2026 starts on a Sunday and has 28 days
    expect(monthGrid(monthOf("2026-02-01"), 0)).toHaveLength(4);
    expect(monthGrid(monthOf("2026-02-01"), 1)).toHaveLength(5);
    // August 2026 starts on a Saturday and has 31 days
    expect(monthGrid(monthOf("2026-08-01"), 0)).toHaveLength(6);
    expect(monthGrid(monthOf("2024-02-01"), 0)).toHaveLength(5);
  });

  it("gives a fixed number of weeks when asked", () => {
    const weeks = monthGrid(monthOf("2026-02-01"), 0, 6);
    expect(weeks).toHaveLength(6);
    expect(weeks[0][0]).toBe("2026-02-01");
    expect(weeks[5][6]).toBe("2026-03-14");
  });

  it("holds every day of the month once, in order", () => {
    for (const month of [monthOf("2024-02-01"), DEC_2026, monthOf("2027-01-01")]) {
      for (const start of [0, 1, 6]) {
        const days = monthGrid(month, start).flat();
        const inside = days.filter((d) => monthOf(d) === month);
        expect(inside).toHaveLength(daysIn(month));
        expect(days).toEqual([...days].sort());
        expect(new Set(days).size).toBe(days.length);
      }
    }
  });
});

describe("the first day of the week", () => {
  it("reads it from the locale, as a method or as a property", () => {
    expect(firstDayOf({ getWeekInfo: () => ({ firstDay: 1 }) })).toBe(1);
    expect(firstDayOf({ weekInfo: { firstDay: 6 } })).toBe(6);
    expect(firstDayOf({ weekInfo: { firstDay: 7 } })).toBe(0);
  });

  it("falls back to Sunday in an engine that does not say", () => {
    expect(firstDayOf({})).toBe(0);
    expect(firstDayOf({ weekInfo: {} })).toBe(0);
    expect(weekStart("not a locale")).toBe(0);
  });

  it("knows where the person lives", () => {
    expect(weekStart("en-US")).toBe(0);
    expect(weekStart("en-GB")).toBe(1);
    expect(weekStart("es-ES")).toBe(1);
  });

  it("names the columns from the week's first day", () => {
    expect(weekdays(0).map((d) => d.short)).toEqual(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
    expect(weekdays(1)[0]).toEqual({ short: "Mon", long: "Monday" });
    expect(weekdays(6)[0].long).toBe("Saturday");
  });
});

describe("the keys that move a day", () => {
  it("moves by a day and by a week", () => {
    expect(moveDay("2026-12-17", "ArrowLeft", 0)).toBe("2026-12-16");
    expect(moveDay("2026-12-17", "ArrowRight", 0)).toBe("2026-12-18");
    expect(moveDay("2026-12-17", "ArrowUp", 0)).toBe("2026-12-10");
    expect(moveDay("2026-12-28", "ArrowDown", 0)).toBe("2027-01-04");
  });

  it("goes to the ends of the week as the locale draws it", () => {
    // a Thursday
    expect(moveDay("2026-12-17", "Home", 0)).toBe("2026-12-13");
    expect(moveDay("2026-12-17", "End", 0)).toBe("2026-12-19");
    expect(moveDay("2026-12-17", "Home", 1)).toBe("2026-12-14");
    expect(moveDay("2026-12-17", "End", 1)).toBe("2026-12-20");
  });

  it("turns the page with the page keys and ignores the rest", () => {
    expect(moveDay("2026-12-31", "PageDown", 0)).toBe("2027-01-31");
    expect(moveDay("2026-03-31", "PageUp", 0)).toBe("2026-02-28");
    expect(moveDay("2026-12-17", "a", 0)).toBeNull();
    expect(moveDay("2026-12-17", "Enter", 0)).toBeNull();
  });
});

describe("a day in words", () => {
  it("writes the date out", () => {
    expect(fullDate("2026-12-17")).toBe("Thursday, December 17, 2026");
  });

  it("says how far it is from today", () => {
    expect(away("2026-12-17", "2026-12-17")).toBe("today");
    expect(away("2026-12-18", "2026-12-17")).toBe("tomorrow");
    expect(away("2026-12-16", "2026-12-17")).toBe("yesterday");
    expect(away("2026-12-22", "2026-12-17")).toBe("in 5 days");
    expect(away("2026-12-14", "2026-12-17")).toBe("3 days ago");
  });
});
