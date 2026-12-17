import { describe, expect, it } from "vitest";
import type { ImportSource } from "../../core/types";
import { convert } from "./import";
import { asset, blobId, notebooks, titled } from "./testing";

const NOW = Date.UTC(2026, 11, 17, 12);
const lines = (...all: string[]) => all.join("\n");

/** A Joplin id: 32 hex characters. */
const id = (char: string) => char.repeat(32);
const WORK = id("1");
const PROJECTS = id("2");
const CHECKLIST = id("a");
const RETRO = id("b");
const DOMAIN = id("c");
const BANNER = id("d");
const SHOT = id("e");
const SPEC = id("f");
const LAUNCH = id("5");
const BIG_WIN = id("6");
const LOST = id("0");

/** One item of a RAW export: its text, a blank line, its metadata. */
const raw = (key: string, head: string, meta: Record<string, string | number>) => ({
  path: `${key}.md`,
  text: [head, Object.entries({ id: key, ...meta }).map(([k, v]) => `${k}: ${v}`).join("\n")].filter(Boolean).join("\n\n"),
});

/** A due time written in this computer's own time, so the mark reads the same anywhere. */
const DUE = new Date(2026, 11, 20, 9, 0).getTime();

const jex: ImportSource = {
  kind: "joplin",
  files: [
    raw(PROJECTS, "Projects", { parent_id: WORK, type_: 2 }),
    raw(WORK, "Work", { parent_id: "", type_: 2 }),
    raw(
      CHECKLIST,
      lines(
        "Launch checklist",
        "",
        "Before launch:",
        "",
        "- [ ] DNS",
        "- [x] TLS",
        "",
        `![shot](:/${SHOT}) and [](:/${SPEC})`,
        `See [the retro](:/${RETRO}) or [Launch retro](:/${RETRO}); [lost](:/${LOST}) stays.`,
        `\`[code](:/${RETRO})\` stays too.`,
      ),
      {
        parent_id: PROJECTS,
        created_time: "2026-11-01T09:00:00.000Z",
        updated_time: "2026-11-05T10:11:12.000Z",
        user_created_time: "2026-10-31T08:00:00.000Z",
        user_updated_time: "2026-11-04T07:00:00.000Z",
        is_todo: 0,
        todo_due: 0,
        todo_completed: 0,
        markup_language: 1,
        type_: 1,
      },
    ),
    raw(RETRO, lines("Launch retro", "", "What went well."), {
      parent_id: WORK,
      created_time: "2026-11-10T09:00:00.000Z",
      updated_time: "2026-11-11T09:00:00.000Z",
      is_todo: 0,
      type_: 1,
    }),
    raw(DOMAIN, lines("Buy domain", "", "From the usual registrar."), {
      parent_id: id("9"),
      created_time: "2026-11-12T09:00:00.000Z",
      updated_time: "2026-11-12T09:00:00.000Z",
      is_todo: 1,
      todo_due: DUE,
      todo_completed: 1765000000000,
      type_: 1,
    }),
    raw(BANNER, "Design the banner", {
      parent_id: PROJECTS,
      created_time: "2026-11-13T09:00:00.000Z",
      updated_time: "2026-11-13T09:00:00.000Z",
      is_todo: 1,
      todo_due: 0,
      todo_completed: 0,
      type_: 1,
    }),
    raw(SHOT, "shot.png", { mime: "image/png", file_extension: "png", type_: 4 }),
    raw(SPEC, "spec.pdf", { mime: "application/pdf", file_extension: "pdf", type_: 4 }),
    raw(LAUNCH, "launch", { type_: 5 }),
    raw(BIG_WIN, "big win", { type_: 5 }),
    raw(id("7"), "", { note_id: CHECKLIST, tag_id: LAUNCH, type_: 6 }),
    raw(id("8"), "", { note_id: CHECKLIST, tag_id: BIG_WIN, type_: 6 }),
    raw(id("3"), "", { note_id: RETRO, tag_id: LAUNCH, type_: 6 }),
    raw(id("4"), "", { encryption_cipher_text: "JED01000022abc", encryption_applied: 1, type_: 1 }),
    raw("1234567890abcdef1234567890abcdef", "", { item_type: 1, title_diff: "[]", type_: 13 }),
    { path: "README.md", text: "Exported from Joplin." },
  ],
  assets: [asset(`resources/${SHOT}.png`, 1, "shot.png"), asset(`resources/${SPEC}.pdf`, 2, "spec.pdf")],
};

describe("a Joplin RAW export", () => {
  const out = convert(jex, NOW);

  it("builds the notebooks from each item's parent", () => {
    expect(notebooks(out)).toEqual([
      ["Work", 0],
      ["Work/Projects", 0],
    ]);
    expect(out.notes.map((n) => n.title).sort()).toEqual(["Buy domain", "Design the banner", "Launch checklist", "Launch retro"]);
  });

  it("turns resource links into attachments, note links into [[links]], pairings into tags", () => {
    expect(titled(out, "Launch checklist")).toEqual({
      notebook: "Work/Projects",
      title: "Launch checklist",
      body: lines(
        "Before launch:",
        "",
        "- [ ] DNS",
        "- [x] TLS",
        "",
        `![shot](wn-blob:${blobId(1)}) and [spec.pdf](wn-blob:${blobId(2)})`,
        `See [[Launch retro|the retro]] or [[Launch retro]]; [lost](:/${LOST}) stays.`,
        `\`[code](:/${RETRO})\` stays too.`,
        "",
        "#launch #big-win",
      ),
      tags: ["launch", "big-win"],
      // the dates the person saw in Joplin, not when the item was last synced
      created: Date.UTC(2026, 9, 31, 8),
      updated: Date.UTC(2026, 10, 4, 7),
      pinned: false,
    });
    expect(titled(out, "Launch retro")).toMatchObject({
      notebook: "Work",
      body: "What went well.\n\n#launch",
      created: Date.UTC(2026, 10, 10, 9),
      updated: Date.UTC(2026, 10, 11, 9),
    });
  });

  it("makes a to-do a note that opens with a task of its title", () => {
    expect(titled(out, "Buy domain")).toMatchObject({
      notebook: "", // its notebook did not come: it goes to the top
      body: "- [x] Buy domain @due(2026-12-20 09:00)\n\nFrom the usual registrar.",
    });
    expect(titled(out, "Design the banner")).toMatchObject({ notebook: "Work/Projects", body: "- [ ] Design the banner" });
  });

  it("says what it left out", () => {
    expect(out.skipped).toEqual([
      { path: "1234567890abcdef1234567890abcdef.md", why: "Not a note, a notebook, a tag or an attachment (Joplin item of type 13)" },
      { path: `${id("4")}.md`, why: "Encrypted in Joplin: turn encryption off there and export again" },
      { path: "README.md", why: "Not a Joplin item: it does not end with Joplin's metadata" },
      { path: `${CHECKLIST}.md`, why: `Points at something that did not come with the export: :/${LOST}` },
    ]);
  });
});

/** Joplin's "Markdown + Front Matter" export. */
const folder: ImportSource = {
  kind: "joplin",
  files: [
    {
      path: "Work/Launch checklist.md",
      text: lines(
        "---",
        "title: Launch checklist",
        "updated: 2026-11-05 10:11:12Z",
        "created: 2026-11-01 09:00:00Z",
        "latitude: 0.00000000",
        "longitude: 0.00000000",
        "altitude: 0.0000",
        "tags:",
        "  - launch",
        "  - big win",
        "---",
        "",
        "Steps, with ![shot.png](../_resources/shot.png) and the [retro](../Work/Launch%20retro.md).",
        "",
      ),
    },
    {
      path: "Work/Launch retro.md",
      text: lines("---", "title: 'Launch retro: what''s next'", "updated: 2026-11-11 09:00:00Z", "created: 2026-11-10 09:00:00Z", "latitude: 28.46", "source: joplin-desktop", "---", "", "What went well.", ""),
    },
    {
      path: "Buy domain.md",
      text: lines(
        "---",
        "title: Buy domain",
        "updated: 2026-11-12 09:00:00Z",
        "created: 2026-11-12 09:00:00Z",
        "completed?: yes",
        `due: ${new Date(DUE).toISOString().replace("T", " ").replace(".000", "")}`,
        "---",
        "",
        "From the usual registrar.",
        "",
      ),
    },
    { path: "Design the banner.md", text: lines("---", "title: Design the banner", "completed?: no", "---", "") },
  ],
  assets: [asset("_resources/shot.png", 1)],
};

describe("a Joplin Markdown export", () => {
  const out = convert(folder, NOW);

  it("is a folder of Markdown files with Joplin's front matter and its _resources", () => {
    expect(notebooks(out)).toEqual([["Work", 0]]);
    expect(titled(out, "Launch checklist")).toEqual({
      notebook: "Work",
      title: "Launch checklist",
      body: lines(`Steps, with ![shot.png](wn-blob:${blobId(1)}) and the [[Launch retro: what's next|retro]].`, "", "#launch #big-win"),
      tags: ["launch", "big-win"],
      created: Date.UTC(2026, 10, 1, 9),
      updated: Date.UTC(2026, 10, 5, 10, 11, 12),
      pinned: false,
    });
    expect(titled(out, "Launch retro: what's next")).toMatchObject({ notebook: "Work", body: "What went well." });
  });

  it("makes a to-do a note that opens with a task of its title", () => {
    expect(titled(out, "Buy domain")).toMatchObject({
      notebook: "",
      body: "- [x] Buy domain @due(2026-12-20 09:00)\n\nFrom the usual registrar.",
    });
    expect(titled(out, "Design the banner")).toMatchObject({ body: "- [ ] Design the banner", created: NOW });
  });

  it("reports only the properties that say something", () => {
    expect(out.skipped).toEqual([{ path: "Work/Launch retro.md", why: "Properties not imported: latitude, source" }]);
  });
});
