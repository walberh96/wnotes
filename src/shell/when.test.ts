import { whenLong, whenShort } from "./when";

const now = new Date(2026, 11, 17, 15, 0).getTime();
const at = (y: number, m: number, d: number, h = 14, min = 32) => new Date(y, m, d, h, min).getTime();

describe("when", () => {
  it("says the time for today", () => {
    expect(whenShort(at(2026, 11, 17), now)).toMatch(/^2:32\sPM$/);
    expect(whenLong(at(2026, 11, 17), now)).toMatch(/^today at 2:32\sPM$/);
  });

  it("says yesterday by the calendar, not by 24 hours", () => {
    expect(whenShort(at(2026, 11, 16, 23, 50), now)).toBe("Yesterday");
    expect(whenShort(at(2026, 11, 16, 0, 5), now)).toBe("Yesterday");
    expect(whenLong(at(2026, 11, 16, 16, 10), now)).toMatch(/^yesterday at 4:10\sPM$/);
  });

  it("says the day, with the year only when it is another one", () => {
    expect(whenShort(at(2026, 11, 12), now)).toBe("Dec 12");
    expect(whenShort(at(2025, 11, 12), now)).toBe("Dec 12, 2025");
    expect(whenLong(at(2026, 10, 20), now)).toBe("Nov 20");
  });
});
