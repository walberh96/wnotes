import { describe, expect, it } from "vitest";
import type { ImportSource } from "../../core/types";
import { convert } from "./import";
import { asset, blobId, notebooks, titled } from "./testing";

const NOW = Date.UTC(2026, 11, 17, 12);
const lines = (...all: string[]) => all.join("\n");

/** The ids Notion ends every name with. */
const HOME = "0a1b2c3d4e5f60718293a4b5c6d7e8f9";
const MEETING = "11111111111111111111111111111111";
const ACTIONS = "22222222222222222222222222222222";
const TASKS = "33333333333333333333333333333333";
const SPEC = "44444444444444444444444444444444";
const READING = "55555555555555555555555555555555";
const GONE = "99999999999999999999999999999999";

/** A link's address as Notion writes it. */
const url = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** Notion's "Markdown & CSV" export, unzipped. */
const exported: ImportSource = {
  kind: "notion",
  files: [
    {
      path: `Workspace ${HOME}.md`,
      text: lines(
        "# Workspace",
        "",
        `[Meeting notes](${url(`Workspace ${HOME}/Meeting notes ${MEETING}.md`)})`,
        "",
        `[Tasks](${url(`Workspace ${HOME}/Tasks ${TASKS}.csv`)})`,
        "",
        `[The reading](${url(`Workspace ${HOME}/Reading list ${READING}.md`)})`,
        "",
      ),
    },
    {
      path: `Workspace ${HOME}/Meeting notes ${MEETING}.md`,
      text: lines(
        "# Meeting notes: Q4 / review",
        "",
        `Decisions, with ![diagram.png](${url(`Meeting notes ${MEETING}/diagram.png`)}) and the [minutes](${url(`Meeting notes ${MEETING}/minutes.pdf`)}).`,
        "",
        `See [Action items](${url(`Meeting notes ${MEETING}/Action items ${ACTIONS}.md`)}) and [an old page](${url(`Gone page ${GONE}.md`)}).`,
        "",
        "- [ ] follow up",
        "- [x] send notes",
        "",
      ),
    },
    {
      path: `Workspace ${HOME}/Meeting notes ${MEETING}/Action items ${ACTIONS}.md`,
      text: lines("# Action items", "", `Back to [Meeting notes](${url(`../Meeting notes ${MEETING}.md`)}).`, ""),
    },
    { path: `Workspace ${HOME}/Tasks ${TASKS}.csv`, text: "Name,Created,Tags\nWrite the spec,\"December 1, 2026 10:00 AM\",\"writing, Deep work\"\n" },
    {
      path: `Workspace ${HOME}/Tasks ${TASKS}/Write the spec ${SPEC}.md`,
      text: lines(
        "# Write the spec",
        "",
        "Created: December 1, 2026 10:00 AM",
        "Last edited: December 3, 2026 9:30 PM",
        "Tags: writing, Deep work",
        "Status: In progress",
        "Assignee: Walber",
        "",
        "Draft it by Friday.",
        "",
      ),
    },
    {
      path: `Workspace ${HOME}/Reading list ${READING}.md`,
      text: "Note: these are borrowed.\nBooks to read, see https://example.com and [a page](https://www.notion.so/Some-Page-abcdef).\n",
    },
    { path: `Workspace ${HOME}/notes.txt`, text: "plain" },
  ],
  assets: [
    asset(`Workspace ${HOME}/Meeting notes ${MEETING}/diagram.png`, 1),
    asset(`Workspace ${HOME}/Meeting notes ${MEETING}/minutes.pdf`, 2),
  ],
};

describe("a Notion export", () => {
  const out = convert(exported, NOW);

  it("names notebooks and notes without Notion's ids, a page's subpages in a notebook under it", () => {
    expect(notebooks(out)).toEqual([
      ["Workspace", 0],
      ["Workspace/Meeting notes", 0],
      ["Workspace/Tasks", 1],
    ]);
    expect(out.notes.map((n) => n.title).sort()).toEqual([
      "Action items",
      "Meeting notes: Q4 / review",
      "Reading list",
      "Workspace",
      "Write the spec",
    ]);
  });

  it("takes the title from the first heading and turns links between pages into [[links]]", () => {
    expect(titled(out, "Workspace")).toMatchObject({
      notebook: "",
      body: lines(
        "[[Meeting notes: Q4 / review|Meeting notes]]",
        "",
        `[Tasks](${url(`Workspace ${HOME}/Tasks ${TASKS}.csv`)})`,
        "",
        "[[Reading list|The reading]]",
      ),
      created: NOW,
      updated: NOW,
    });
    expect(titled(out, "Action items")).toMatchObject({
      notebook: "Workspace/Meeting notes",
      body: "Back to [[Meeting notes: Q4 / review|Meeting notes]].",
    });
  });

  it("attaches a page's images and files, and links by name to a page that did not come", () => {
    expect(titled(out, "Meeting notes: Q4 / review")).toMatchObject({
      notebook: "Workspace",
      body: lines(
        `Decisions, with ![diagram.png](wn-blob:${blobId(1)}) and the [minutes](wn-blob:${blobId(2)}).`,
        "",
        "See [[Action items]] and [[Gone page|an old page]].",
        "",
        "- [ ] follow up",
        "- [x] send notes",
      ),
    });
  });

  it("reads the dates and tags of the property lines and keeps the other properties as text", () => {
    expect(titled(out, "Write the spec")).toEqual({
      notebook: "Workspace/Tasks",
      title: "Write the spec",
      body: lines("Status: In progress", "Assignee: Walber", "", "Draft it by Friday.", "", "#writing #Deep-work"),
      tags: ["writing", "Deep-work"],
      created: new Date(2026, 11, 1, 10, 0).getTime(),
      updated: new Date(2026, 11, 3, 21, 30).getTime(),
      pinned: false,
    });
  });

  it("names a page without a heading after its file, and leaves a first paragraph alone", () => {
    expect(titled(out, "Reading list")).toMatchObject({
      notebook: "Workspace",
      body: "Note: these are borrowed.\nBooks to read, see https://example.com and [a page](https://www.notion.so/Some-Page-abcdef).",
    });
  });

  it("lists the databases and what else it left out", () => {
    expect(out.skipped).toEqual([
      { path: `Workspace ${HOME}/notes.txt`, why: "Not a Markdown file" },
      { path: `Workspace ${HOME}/Tasks ${TASKS}.csv`, why: "A Notion database: its table is not imported, only the pages in it" },
      { path: `Workspace ${HOME}.md`, why: `Points at a file that was not imported: Workspace ${HOME}/Tasks ${TASKS}.csv` },
    ]);
  });
});
