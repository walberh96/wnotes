import { describe, expect, it } from "vitest";
import { SearchIndex, parseQuery, snippet } from "./search";
import type { Folder, Note } from "./types";

let seq = 0;
const note = (over: Partial<Note> = {}): Note => ({
  id: `n${++seq}`,
  folder: null,
  title: "",
  body: "",
  icon: null,
  color: null,
  pinned: false,
  archived: false,
  template: false,
  daily: null,
  created: seq,
  updated: seq,
  deleted: null,
  ...over,
});
const folders: Folder[] = [
  { id: "work", name: "Work", parent: null, order: 0, icon: null, color: null },
  { id: "atlas", name: "Atlas", parent: "work", order: 0, icon: null, color: null },
];

const runbook = note({ title: "Rollback runbook", folder: "atlas", body: "Who to call. #release" });
const plan = note({ title: "Atlas release plan", folder: "atlas", body: "Follow the rollback runbook.\n- [ ] ship @due(2026-12-20)", pinned: true });
const garden = note({ title: "Jardín de año nuevo", body: "Tomatoes by the door. #someday" });
const trashed = note({ title: "Old rollback notes", deleted: 3 });
const archived = note({ title: "Archived rollback", archived: true });
const all = [runbook, plan, garden, trashed, archived];

const index = () => {
  const i = new SearchIndex();
  i.sync(all);
  return i;
};
const ids = (q: string, i = index()) => i.search(q, folders).map((h) => h.id);

describe("the query", () => {
  it("splits filters from the words", () => {
    expect(parseQuery('roll tag:#release in:"My work" is:Pinned has:task back')).toEqual({
      text: "roll back",
      tags: ["release"],
      folder: "My work",
      is: ["pinned"],
      has: ["task"],
    });
  });
});

describe("search", () => {
  it("ranks a title match above a body match, and leaves the trash and the archive out", () => {
    expect(ids("rollback")).toEqual([runbook.id, plan.id]);
  });

  it("matches a prefix, a typo and a word without its accents", () => {
    expect(ids("roll")).toContain(runbook.id);
    expect(ids("rolback")).toContain(runbook.id);
    expect(ids("jardin ano")).toEqual([garden.id]);
  });

  it("needs every word", () => {
    expect(ids("rollback tomatoes")).toEqual([]);
  });

  it("applies filters, alone or with words", () => {
    expect(ids("tag:release")).toEqual([runbook.id]);
    expect(ids("in:work")).toEqual([plan.id, runbook.id]);
    expect(ids("is:pinned")).toEqual([plan.id]);
    expect(ids("has:due")).toEqual([plan.id]);
    expect(ids("is:todo rollback")).toEqual([plan.id]);
    expect(ids("is:trash rollback")).toEqual([trashed.id]);
    expect(ids("is:archived")).toEqual([archived.id]);
  });

  it("returns nothing for an empty query", () => {
    expect(ids("  ")).toEqual([]);
  });

  it("follows the notes: a changed one is read again, a removed one is gone", () => {
    const i = index();
    const edited = { ...garden, body: "Now about rollback too." };
    i.sync([runbook, plan, edited]);
    expect(ids("rollback", i)).toContain(garden.id);
    i.sync([plan, edited]);
    expect(ids("rollback", i)).not.toContain(runbook.id);
  });
});

describe("the snippet", () => {
  it("shows the first matched word with some words around it", () => {
    const text = "If it goes wrong, follow the Rollback runbook and tell support before anything else happens today.";
    expect(snippet(text, ["roll"], 12)).toEqual({ before: "…follow the ", match: "Rollback", after: " runbook…" });
  });

  it("keeps the whole text when it is short, and finds a word by its unaccented form", () => {
    expect(snippet("Año nuevo", ["ano"])).toEqual({ before: "", match: "Año", after: " nuevo" });
    expect(snippet("nothing here", ["zzz"])).toBeNull();
  });
});
