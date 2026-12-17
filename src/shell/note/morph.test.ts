import { morphFrame } from "./morph";

const card = { x: 100, y: 200, w: 300, h: 150 };
const sheet = { x: 210, y: 12, w: 860, h: 740 };

describe("the card-to-sheet morph", () => {
  it("starts as the card: the sheet's own box drawn at the card's place and size", () => {
    const f = morphFrame(card, sheet, sheet, 16, 20, 0, 1);
    expect(f.sheet).toBe(`translate(-110px, 188px) scale(${300 / 860}, ${150 / 740})`);
    // the content is scaled back, so it is not stretched
    expect(f.inner).toBe(`scale(${1 / (300 / 860)}, ${1 / (150 / 740)})`);
    // the corner stays a 16px circle under the uneven scale
    expect(f.clip).toBe(`inset(0 round ${16 / (300 / 860)}px / ${16 / (150 / 740)}px)`);
    expect(f.contentOpacity).toBe(0);
    expect(f.shadowOpacity).toBe(0);
  });

  it("ends as the sheet, untransformed", () => {
    const f = morphFrame(card, sheet, sheet, 16, 20, 1, 1);
    expect(f.sheet).toBe("translate(0px, 0px) scale(1, 1)");
    expect(f.inner).toBe("scale(1, 1)");
    expect(f.clip).toBe("inset(0 round 20px / 20px)");
    expect(f.contentOpacity).toBe(1);
    expect(f.shadowOpacity).toBe(1);
  });

  it("lets the content go early when closing, and keeps it for focus mode", () => {
    expect(morphFrame(sheet, card, sheet, 20, 16, 0.24, -1).contentOpacity).toBe(0);
    expect(morphFrame(sheet, card, sheet, 20, 16, 0, -1).contentOpacity).toBe(1);
    expect(morphFrame(sheet, card, sheet, 20, 0, 0.5, 0).contentOpacity).toBe(1);
  });

  it("follows a spring past its end without breaking", () => {
    const f = morphFrame(card, sheet, sheet, 16, 20, 1.04, 1);
    expect(f.contentOpacity).toBe(1);
    expect(f.shadowOpacity).toBe(1);
    expect(f.sheet).toMatch(/^translate\(.+\) scale\(1\.0\d+, 1\.0\d+\)$/);
  });
});
