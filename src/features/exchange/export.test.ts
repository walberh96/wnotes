import { describe, expect, it } from "vitest";
import { alive } from "../../core/select";
import type { Attachment, ExportFile, Folder, Note } from "../../core/types";
import { copyText, toMarkdown } from "./export";
import { safeName } from "./fileNames";
import { convert } from "./import";
import { attachment, blobId, row } from "./testing";

const NOW = Date.UTC(2026, 11, 17, 12);
const lines = (...all: string[]) => all.join("\n");

const folder = (id: string, name: string, parent: string | null = null): Folder => ({
  id,
  name,
  parent,
  order: 0,
  icon: null,
  color: null,
});

const note = (fields: Partial<Note> & Pick<Note, "title" | "body">): Note => ({
  id: crypto.randomUUID(),
  folder: null,
  icon: null,
  color: null,
  pinned: false,
  archived: false,
  template: false,
  daily: null,
  created: Date.UTC(2026, 10, 30, 8),
  updated: Date.UTC(2026, 11, 2, 9, 30, 15, 250),
  deleted: null,
  ...fields,
});

const folders = [folder("work", "Work"), folder("projects", "Projects", "work"), folder("ideas", "Ideas")];
const attachments: Attachment[] = [attachment(1, "photo.png"), attachment(2, "photo.png"), attachment(3, "spec (v2).pdf")];

const plan = note({
  title: "Release plan",
  folder: "projects",
  pinned: true,
  body: lines(
    "Ship it. #release #atlas",
    "- [/] Migrate @due(2026-12-20)",
    "See [[Rollback runbook|the runbook]] and [[Q&A: what/why?]].",
    `![photo.png](wn-blob:${blobId(1)}) ![photo.png](wn-blob:${blobId(2)})`,
    `[spec (v2).pdf](wn-blob:${blobId(3)})`,
  ),
});
const notes: Note[] = [
  plan,
  note({ title: "Release plan", folder: "projects", body: "The other one.\n" }),
  note({
    title: "Q&A: what/why?",
    folder: "work",
    body: `\nStarts with a blank line. ![again](wn-blob:${blobId(1)}) and a missing ![x](wn-blob:deadbeef-0000)`,
  }),
  note({ title: "CON", body: "" }),
  note({ title: "Ends with dot.", folder: "ideas", body: `From below: ![p](wn-blob:${blobId(1)})\n\n---\n\nAfter a rule.` }),
  note({ title: "x".repeat(200), body: "Long.", created: 1, updated: 2 }),
  note({ title: "Gone", body: "In the trash.", deleted: NOW }),
];

const text = (files: ExportFile[], path: string): string => {
  const file = files.find((f) => f.path === path);
  if (!file || !("text" in file)) throw new Error(`no text file at ${path}`);
  return file.text;
};

/** What the core would hand back after reading the exported folder. */
function reimport(files: ExportFile[]) {
  const byId = new Map(attachments.map((a) => [a.id, a]));
  return convert(
    {
      kind: "markdown",
      files: files.flatMap((f) => ("text" in f ? [{ path: f.path, text: f.text }] : [])),
      assets: files.flatMap((f) => ("attachment" in f ? [{ path: f.path, attachment: byId.get(f.attachment)! }] : [])),
    },
    NOW,
  );
}

const sorted = <T>(rows: T[]) => [...rows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

describe("toMarkdown", () => {
  const files = toMarkdown(notes.filter(alive), folders, attachments, { frontMatter: true });

  it("writes one file per note under its notebooks, with names every file system takes", () => {
    expect(files.map((f) => f.path)).toEqual([
      "Work/Projects/attachments/photo.png",
      "Work/Projects/attachments/photo 2.png",
      "Work/Projects/attachments/spec (v2).pdf",
      "Work/Projects/Release plan.md",
      "Work/Projects/Release plan 2.md",
      "Work/Q&A- what-why-.md",
      "_CON.md",
      "Ideas/Ends with dot.md",
      `${"x".repeat(117)}.md`,
    ]);
  });

  it("copies each attachment once, beside the first note that uses it", () => {
    expect(files.filter((f) => "attachment" in f)).toEqual([
      { path: "Work/Projects/attachments/photo.png", attachment: blobId(1) },
      { path: "Work/Projects/attachments/photo 2.png", attachment: blobId(2) },
      { path: "Work/Projects/attachments/spec (v2).pdf", attachment: blobId(3) },
    ]);
  });

  it("writes the front matter, and the body with its attachments as relative paths", () => {
    expect(text(files, "Work/Projects/Release plan.md")).toBe(
      lines(
        "---",
        'title: "Release plan"',
        "created: 2026-11-30T08:00:00.000Z",
        "updated: 2026-12-02T09:30:15.250Z",
        'tags: ["release", "atlas"]',
        "pinned: true",
        "---",
        "",
        "Ship it. #release #atlas",
        "- [/] Migrate @due(2026-12-20)",
        "See [[Rollback runbook|the runbook]] and [[Q&A: what/why?]].",
        "![photo.png](attachments/photo.png) ![photo.png](attachments/photo%202.png)",
        "[spec (v2).pdf](attachments/spec%20%28v2%29.pdf)",
        "",
      ),
    );
    expect(text(files, "Work/Q&A- what-why-.md")).toContain(
      "Starts with a blank line. ![again](Projects/attachments/photo.png) and a missing ![x](wn-blob:deadbeef-0000)\n",
    );
    expect(text(files, "Ideas/Ends with dot.md")).toContain("From below: ![p](../Work/Projects/attachments/photo.png)\n");
    expect(text(files, "_CON.md")).toBe(lines("---", 'title: "CON"', "created: 2026-11-30T08:00:00.000Z", "updated: 2026-12-02T09:30:15.250Z", "---", "", "", ""));
  });

  it("writes only the body when no front matter is asked for", () => {
    const plain = toMarkdown([plan], folders, [], { frontMatter: false });
    expect(plain).toEqual([{ path: "Work/Projects/Release plan.md", text: `${plan.body}\n` }]);
  });

  it("keeps a notebook's name from being a way out of the export's folder", () => {
    const odd = [folder("up", ".."), folder("q", "Ideas: 2026?", "up"), folder("dot", ".hidden")];
    const out = toMarkdown(
      [note({ title: "../../etc/passwd", folder: "q", body: "" }), note({ title: "A", folder: "dot", body: "" })],
      odd,
      [],
      { frontMatter: false },
    );
    expect(out.map((f) => f.path)).toEqual(["_/Ideas- 2026-/_.-..-etc-passwd.md", "_hidden/A.md"]);
  });

  it("tells apart names that differ only in case, as Windows and macOS do not", () => {
    const out = toMarkdown([note({ title: "Plan", body: "" }), note({ title: "plan", body: "" })], [], [], { frontMatter: false });
    expect(out.map((f) => f.path)).toEqual(["Plan.md", "plan 2.md"]);
  });
});

describe("what toMarkdown exports, imported again", () => {
  it("gives back the same notes: title, body, notebook, tags, dates, pin", () => {
    const living = notes.filter(alive);
    const back = reimport(toMarkdown(living, folders, attachments, { frontMatter: true }));
    expect(sorted(back.notes.map((n) => row(n, back)))).toEqual(sorted(living.map((n) => row(n, { folders }))));
    expect(back.skipped).toEqual([]);
  });

  it("gives back title, body and notebook without front matter, when the title is a file name", () => {
    const some = [plan, note({ title: "Tasks", folder: "work", body: "- [ ] one\n- [x] two @due(2026-12-20 09:00)" })];
    const back = reimport(toMarkdown(some, folders, attachments, { frontMatter: false }));
    const short = (r: ReturnType<typeof row>) => ({ notebook: r.notebook, title: r.title, body: r.body, tags: r.tags });
    expect(sorted(back.notes.map((n) => short(row(n, back))))).toEqual(sorted(some.map((n) => short(row(n, { folders })))));
    expect(back.notes.map((n) => [n.created, n.updated, n.pinned])).toEqual([
      [NOW, NOW, false],
      [NOW, NOW, false],
    ]);
  });
});

describe("safeName", () => {
  it.each([
    ['a<b>c:d"e/f\\g|h?i*j', "a-b-c-d-e-f-g-h-i-j"],
    ["trailing dots... ", "trailing dots"],
    ["  spaced  ", "spaced"],
    ["nul", "_nul"],
    ["COM1.backup", "_COM1.backup"],
    ["console", "console"],
    [".env", "_env"],
    ["..", "_"],
    ["", "Untitled"],
    ["???", "---"],
    ["tab\there", "tab-here"],
    ["Año nuevo ✨", "Año nuevo ✨"],
  ])("%j becomes %j", (name, safe) => {
    expect(safeName(name)).toBe(safe);
  });

  it("cuts at 120 characters without splitting one", () => {
    expect(safeName("é".repeat(300))).toBe("é".repeat(120));
    expect([...safeName(`${"a".repeat(119)}😀😀`)]).toHaveLength(120);
    expect(safeName(`${"a".repeat(119)}. tail`)).toBe("a".repeat(119));
  });
});

describe("copyText", () => {
  it("puts the title first as a heading", () => {
    expect(copyText(note({ title: "Plan", body: "- [ ] one\n#tag" }))).toBe("# Plan\n\n- [ ] one\n#tag");
  });

  it("does not repeat a heading the note already opens with, nor invent one", () => {
    expect(copyText(note({ title: "Plan", body: "# Plan\n\nText" }))).toBe("# Plan\n\nText");
    expect(copyText(note({ title: "  ", body: "Text" }))).toBe("Text");
    expect(copyText(note({ title: "Plan", body: "" }))).toBe("# Plan");
  });
});
