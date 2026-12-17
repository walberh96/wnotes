import type { Note } from "../../core/types";
import { leadOf, openingOf, withoutLooseTags } from "./lead";

const note = (body: string): Note => ({
  id: "n", folder: null, title: "T", body, icon: null, color: null, pinned: false, archived: false,
  template: false, daily: null, created: 0, updated: 0, deleted: null,
});

describe("a card's words", () => {
  it("drops tags that stand alone after a sentence, and keeps one inside it", () => {
    expect(withoutLooseTags("Nothing ships on a Friday. #release #atlas")).toBe("Nothing ships on a Friday.");
    expect(withoutLooseTags("#idea A value has one owner.")).toBe("A value has one owner.");
    expect(withoutLooseTags("Tell support in #atlas-launch.")).toBe("Tell support in #atlas-launch.");
  });

  it("stops at the first heading or task", () => {
    expect(leadOf(note("Ship it behind a flag. #release\n\n## Before\n\n- [ ] Freeze the API"))).toBe("Ship it behind a flag.");
    expect(leadOf(note("Attendees: Ana.\n\n- [x] done\nMore words"))).toBe("Attendees: Ana.");
  });

  it("has no opening when the note starts with a heading or a task, and falls back to its first words", () => {
    expect(openingOf(note("## Plan\n\nFirst we wait."))).toBe("");
    expect(leadOf(note("## Plan\n\nFirst we wait."))).toBe("Plan First we wait.");
    expect(openingOf(note("#research\n\n- [ ] Crafting Interpreters\n- [x] Shape Up"))).toBe("");
    expect(openingOf(note("- [ ] Crafting Interpreters"))).toBe("");
    expect(openingOf(note("Words first.\n- [ ] then a task"))).toBe("Words first.");
    expect(leadOf(note(""))).toBe("");
  });

  it("leaves table rows and a callout's mark out", () => {
    expect(leadOf(note("One promise, one button. #design\n\n| Section | State |\n| --- | --- |\n| Hero | rewritten |"))).toBe("One promise, one button.");
    expect(leadOf(note("> [!decision] Decision\n> The rollout pauses on its own."))).toBe("Decision The rollout pauses on its own.");
  });
});
