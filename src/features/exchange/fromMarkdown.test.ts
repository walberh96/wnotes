import { describe, expect, it } from "vitest";
import type { ImportSource } from "../../core/types";
import { convert } from "./import";
import { asset, blobId, notebooks, titled } from "./testing";

const NOW = Date.UTC(2026, 11, 17, 12);
const lines = (...all: string[]) => all.join("\n");

/** An Obsidian vault as the core hands it over: text files, and binary files as attachments. */
const vault: ImportSource = {
  kind: "markdown",
  files: [
    {
      path: "Inbox.md",
      text: lines(
        "---",
        "title: Inbox note",
        "tags: [capture, Work]",
        "aliases:",
        "  - Capture",
        "created: 2026-11-30T08:00:00Z",
        "updated: 2026-12-02T09:30:00Z",
        "pinned: true",
        "cssclass: wide",
        "---",
        "",
        "# Inbox note",
        "",
        "Loose thoughts. #capture",
        "",
        "![[photo one.png|300]]",
        "",
        "- [-] cancelled idea",
        "- [>] pushed back",
        "- [/] half done",
        "- [x] shipped",
        "- [ ] call Ana 📅 2026-12-20",
        "",
      ),
    },
    {
      path: "Projects/Atlas/Release plan.md",
      text: lines(
        "# Release plan",
        "",
        "See [[Inbox#Tasks]], [[Kickoff^abc123|the kickoff]] and [[Capture]].",
        'The [roadmap](../Roadmap.md) and [the same](../Roadmap.md#q1 "Roadmap").',
        "",
        "![flow](img/flow.png)",
        "The spec: ![[spec.pdf]] and again [[spec.pdf|the spec]].",
        "Lost: ![[missing.png]] and ![gone](img/gone.png)",
        "Web: ![logo](https://example.com/logo.png) [site](https://example.com)",
        "",
        "- [ ] ship it 📅 2026-12-24 ⏳ 2026-12-22 🛫 2026-12-21",
        "* [?] open question",
        "",
        "```md",
        "- [-] stays [[Inbox#Tasks]] ![[spec.pdf]] 📅 2026-12-24",
        "```",
        "Inline `[[Inbox#Tasks]]` stays.",
        "",
      ),
    },
    {
      path: "Projects/Atlas/Kickoff.md",
      text: lines(
        "---",
        "tags: meeting, Q4 planning, 2026",
        "date: 2026-12-01",
        "---",
        "Agenda for #meeting, with ![](../../assets/photo%20one.png)",
        "",
        "- [ ] book a room",
        "",
      ),
    },
    { path: "Projects/Roadmap.md", text: "Q1: finish [[Release plan]].\r\n![the team](<../assets/photo one.png>)\r\n" },
    { path: "Journal/2026-12-01.txt", text: "Walked to the lake.\nSaw the [[Kickoff]] notes.\n" },
    { path: "Projects/Atlas/board.canvas", text: '{"nodes":[]}' },
    { path: ".obsidian/app.json", text: "{}" },
    { path: ".obsidian/plugins/tasks/main.js", text: "/* plugin */" },
    { path: ".trash/Old.md", text: "# Old\n" },
  ],
  assets: [
    asset("assets/photo one.png", 1),
    asset("Projects/Atlas/img/flow.png", 2),
    asset("assets/spec.pdf", 3),
    asset("assets/unused.png", 4),
    asset(".obsidian/icon.png", 5),
  ],
};

describe("a folder of Markdown files", () => {
  const out = convert(vault, NOW);

  it("makes a notebook of every folder that holds notes, nested as on disk", () => {
    expect(notebooks(out)).toEqual([
      ["Journal", 0],
      ["Projects", 1],
      ["Projects/Atlas", 0],
    ]);
    expect(out.notes.map((n) => n.title).sort()).toEqual(["2026-12-01", "Inbox note", "Kickoff", "Release plan", "Roadmap"]);
    expect(new Set(out.notes.map((n) => n.id)).size).toBe(5);
  });

  it("reads the front matter, then takes it and the repeated heading off the body", () => {
    expect(titled(out, "Inbox note")).toEqual({
      notebook: "",
      title: "Inbox note",
      body: lines(
        "Loose thoughts. #capture",
        "",
        `![photo one.png](wn-blob:${blobId(1)})`,
        "",
        "- [ ] cancelled idea",
        "- [ ] pushed back",
        "- [/] half done",
        "- [x] shipped",
        "- [ ] call Ana @due(2026-12-20)",
        "",
        "#Work",
      ),
      tags: ["capture", "Work"],
      created: Date.UTC(2026, 10, 30, 8),
      updated: Date.UTC(2026, 11, 2, 9, 30),
      pinned: true,
    });
  });

  it("points links at titles, embeds at attachments, and leaves code alone", () => {
    expect(titled(out, "Release plan")).toMatchObject({
      notebook: "Projects/Atlas",
      body: lines(
        "See [[Inbox note|Inbox]], [[Kickoff|the kickoff]] and [[Inbox note|Capture]].",
        "The [[Roadmap]] and [[Roadmap|the same]].",
        "",
        `![flow](wn-blob:${blobId(2)})`,
        `The spec: [spec.pdf](wn-blob:${blobId(3)}) and again [the spec](wn-blob:${blobId(3)}).`,
        "Lost: ![[missing.png]] and ![gone](img/gone.png)",
        "Web: ![logo](https://example.com/logo.png) [site](https://example.com)",
        "",
        "- [ ] ship it @due(2026-12-24)",
        "* [ ] open question",
        "",
        "```md",
        "- [-] stays [[Inbox#Tasks]] ![[spec.pdf]] 📅 2026-12-24",
        "```",
        "Inline `[[Inbox#Tasks]]` stays.",
      ),
      created: NOW,
      updated: NOW,
      pinned: false,
    });
  });

  it("reads tags written as a comma string and a bare day as that day here", () => {
    expect(titled(out, "Kickoff")).toMatchObject({
      notebook: "Projects/Atlas",
      body: lines(`Agenda for #meeting, with ![photo one.png](wn-blob:${blobId(1)})`, "", "- [ ] book a room", "", "#Q4-planning"),
      tags: ["meeting", "Q4-planning"],
      created: new Date(2026, 11, 1).getTime(),
      updated: new Date(2026, 11, 1).getTime(),
    });
  });

  it("imports text files, and Windows line ends as plain ones", () => {
    expect(titled(out, "2026-12-01")).toMatchObject({ notebook: "Journal", body: "Walked to the lake.\nSaw the [[Kickoff]] notes." });
    expect(titled(out, "Roadmap")).toMatchObject({
      notebook: "Projects",
      body: `Q1: finish [[Release plan]].\n![the team](wn-blob:${blobId(1)})`,
    });
  });

  it("says everything it left out", () => {
    expect(out.skipped).toEqual([
      { path: "Projects/Atlas/board.canvas", why: "Not a Markdown or text file" },
      { path: "Inbox.md", why: "Properties not imported: cssclass" },
      {
        path: "Projects/Atlas/Kickoff.md",
        why: 'The tag "2026" was not kept: a tag starts with a letter and has only letters, digits, "-", "_" and "/"',
      },
      {
        path: "Projects/Atlas/Release plan.md",
        why: "The start and scheduled dates of 1 task were left out: a task here has only a due date",
      },
      { path: "Projects/Atlas/Release plan.md", why: "Points at a file that was not imported: missing.png" },
      { path: "Projects/Atlas/Release plan.md", why: "Points at a file that was not imported: img/gone.png" },
      { path: ".obsidian", why: "A hidden folder: not imported (3 files)" },
      { path: ".trash", why: "A hidden folder: not imported (1 file)" },
      { path: "assets/unused.png", why: "No note uses this file (unused.png): it is not attached anywhere" },
    ]);
  });
});

describe("the odd cases of a Markdown file", () => {
  const one = (text: string, path = "Note.md") => {
    const out = convert({ kind: "markdown", files: [{ path, text }], assets: [] }, NOW);
    return { ...out, note: out.notes[0] };
  };

  it("takes a note that opens with a rule as it is: that is not front matter", () => {
    const text = "---\nNot a key, just prose under a rule.\n---\nMore.";
    expect(one(text).note).toMatchObject({ title: "Note", body: text });
  });

  it("reads quoted values and lists of items", () => {
    const out = one('---\ntitle: "Plan: \\"v2\\""\ntags:\n- a\n- \'b c\'\npinned: yes\n---\nBody\n');
    expect(out.note).toMatchObject({ title: 'Plan: "v2"', body: "Body\n\n#a #b-c", pinned: true });
    expect(out.skipped).toEqual([]);
  });

  it("does not import a hidden file, and says so", () => {
    const out = one("Draft", "Projects/.draft.md");
    expect(out.notes).toEqual([]);
    expect(out.folders).toEqual([]);
    expect(out.skipped).toEqual([{ path: "Projects/.draft.md", why: "A hidden file: not imported" }]);
  });

  it("keeps a first heading that says something else than the title", () => {
    expect(one("# Another heading\n\nText\n").note.body).toBe("# Another heading\n\nText");
  });

  it("makes an embedded note a link, and keeps the name of a note that did not come", () => {
    const out = convert(
      {
        kind: "markdown",
        files: [
          { path: "A/One.md", text: "![[Two]] ![[Two#Part|see two]] [[C# notes]] [[Deep/Missing#h]] [[Missing|shown]] [[#Top]] [[two.md]]" },
          { path: "B/Two.md", text: "Second." },
          { path: "B/C# notes.md", text: "A title may hold a #." },
        ],
        assets: [],
      },
      NOW,
    );
    expect(out.notes.find((n) => n.title === "One")?.body).toBe(
      "[[Two]] [[Two|see two]] [[C# notes]] [[Deep/Missing]] [[Missing|shown]] [[#Top]] [[Two]]",
    );
    expect(out.skipped).toEqual([]);
  });

  it("gives an empty file an empty note", () => {
    expect(one("").note).toMatchObject({ title: "Note", body: "", created: NOW, updated: NOW });
  });
});
