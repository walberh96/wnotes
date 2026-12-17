import { describe, expect, it } from "vitest";
import { front, settle, start, turn, type Deck } from "./pages";

const DEC = 2026 * 12 + 11;
const months = (deck: Deck) => deck.pages.map((p) => p.month);
const ordered = (deck: Deck) => deck.pages.every((p, i) => i === 0 || (p.slot > deck.pages[i - 1].slot && p.month > deck.pages[i - 1].month));

describe("the months in flight", () => {
  it("starts with one page", () => {
    expect(start(DEC)).toEqual({ at: 0, pages: [{ slot: 0, month: DEC }] });
  });

  it("lays the next month one slot to the right, the previous one to the left", () => {
    const next = turn(start(DEC), DEC + 1, 0);
    expect(next).toEqual({ at: 1, pages: [{ slot: 0, month: DEC }, { slot: 1, month: DEC + 1 }] });
    const prev = turn(start(DEC), DEC - 1, 0);
    expect(prev).toEqual({ at: -1, pages: [{ slot: -1, month: DEC - 1 }, { slot: 0, month: DEC }] });
  });

  it("does nothing when asked for the month in front", () => {
    const deck = start(DEC);
    expect(turn(deck, DEC, 0)).toBe(deck);
  });

  it("travels one slot however far the month is", () => {
    const far = turn(start(DEC), DEC + 15, 0);
    expect(far.at).toBe(1);
    expect(months(far)).toEqual([DEC, DEC + 15]);
  });

  it("reuses a month's page when going back and forth before it has landed", () => {
    let deck = turn(start(DEC), DEC + 1, 0);
    deck = turn(deck, DEC, 0.4);
    expect(deck).toEqual({ at: 0, pages: [{ slot: 0, month: DEC }, { slot: 1, month: DEC + 1 }] });
    deck = turn(deck, DEC + 1, 0.2);
    expect(deck.at).toBe(1);
    expect(months(deck)).toEqual([DEC, DEC + 1]);
  });

  it("keeps the months between the strip and where it is going, so none is missing as they fly by", () => {
    let deck = start(DEC);
    for (let i = 1; i <= 5; i++) deck = turn(deck, DEC + i, 0.2);
    expect(months(deck)).toEqual([DEC, DEC + 1, DEC + 2, DEC + 3, DEC + 4, DEC + 5]);
    expect(deck.at).toBe(5);
  });

  it("drops what the strip has left behind", () => {
    let deck = start(DEC);
    for (let i = 1; i <= 5; i++) deck = turn(deck, DEC + i, i - 0.5);
    // at 4.5 the pages before slot 4 are out of sight
    expect(months(deck)).toEqual([DEC + 4, DEC + 5]);
  });

  it("replaces a page lying ahead that is another month", () => {
    // from December a jump to March 2028, then one month back from there
    let deck = turn(start(DEC), DEC + 15, 0);
    deck = turn(deck, DEC + 14, 0.8);
    expect(deck.at).toBe(0);
    expect(deck.pages).toEqual([{ slot: 0, month: DEC + 14 }, { slot: 1, month: DEC + 15 }]);
  });

  it("never holds a month twice, whatever the journey", () => {
    let deck = start(DEC);
    const journey = [1, 2, 1, 15, 14, 0, -3, -2, 9, 8, 9, 0];
    journey.forEach((step, i) => {
      deck = turn(deck, DEC + step, deck.at - (i % 3) * 0.4);
      expect(ordered(deck)).toBe(true);
      expect(front(deck).month).toBe(DEC + step);
    });
  });

  it("leaves one page at rest", () => {
    let deck = turn(turn(start(DEC), DEC + 1, 0), DEC + 2, 0.5);
    deck = settle(deck);
    expect(deck).toEqual({ at: 2, pages: [{ slot: 2, month: DEC + 2 }] });
    expect(settle(deck)).toBe(deck);
  });
});
