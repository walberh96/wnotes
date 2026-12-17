import { expect, it } from "vitest";
import { askMessages, summaryMessages } from "./prompts";
import type { Note } from "../../core/types";

const note = (title: string, body: string): Note => ({
  id: title, folder: null, title, body, icon: null, color: null, pinned: false, archived: false,
  template: false, daily: null, created: 0, updated: 0, deleted: null,
});

it("summarizes one note, with its title", () => {
  const [, user] = summaryMessages(note("Plan", "Ship it."));
  expect(user.content).toBe("# Plan\n\nShip it.");
});

it("gives the best notes whole and cuts or leaves out the rest", () => {
  const messages = askMessages("when?", [note("A", "a".repeat(300)), note("B", "b".repeat(300)), note("C", "c".repeat(300))], 520);
  const text = messages[1].content;
  expect(text).toContain("a".repeat(300));
  expect(text).toContain(`## B\n${"b".repeat(220)}\n[…cut]`);
  expect(text).not.toContain("## C");
  expect(text.endsWith("Question: when?")).toBe(true);
});

it("says so when no note matched", () => {
  expect(askMessages("x", [])[1].content).toContain("(no note matched)");
});
