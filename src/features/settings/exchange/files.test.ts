import type { ExportFile } from "../../../core/types";
import { attachment, blobId } from "../../exchange/testing";
import { exportFiles, printable } from "./files";
import { folder, note } from "./testing";

const folders = [folder("Projects"), folder("Atlas", "Projects")];
const attachments = [attachment(1, "image.png"), attachment(2, "image.png"), attachment(3, "report.pdf")];
const paths = (files: ExportFile[]) => files.map((f) => f.path);
const text = (files: ExportFile[], path: string) => {
  const file = files.find((f) => f.path === path);
  if (!file || !("text" in file)) throw new Error(`no text file ${path}: ${paths(files).join(", ")}`);
  return file.text;
};

describe("an export's files", () => {
  const plain = [note("Plan", { folder: "Atlas", body: "Ship it. #release" }), note("Loose", { body: "Alone." })];

  it("writes Markdown under the notebooks' path, with front matter when asked", () => {
    const withFront = exportFiles(plain, folders, attachments, "markdown-front");
    expect(paths(withFront)).toEqual(["Projects/Atlas/Plan.md", "Loose.md"]);
    expect(text(withFront, "Projects/Atlas/Plan.md")).toMatch(/^---\ntitle: "Plan"\n/);
    const bare = exportFiles(plain, folders, attachments, "markdown");
    expect(text(bare, "Projects/Atlas/Plan.md")).toBe("Ship it. #release\n");
  });

  it("writes one HTML page per note under the notebooks' path", () => {
    const files = exportFiles(plain, folders, attachments, "html");
    expect(paths(files)).toEqual(["Projects/Atlas/Plan.html", "Loose.html"]);
    expect(text(files, "Loose.html")).toContain("<title>Loose</title>");
  });

  it("gives a page with attachments a folder of its own, its files beside it", () => {
    const files = exportFiles(
      [
        note("One", { folder: "Atlas", body: `![a](wn-blob:${blobId(1)})` }),
        note("Two", { folder: "Atlas", body: `![b](wn-blob:${blobId(2)}) and [r](wn-blob:${blobId(3)})` }),
      ],
      folders,
      attachments,
      "html",
    );
    // two different pictures of one name: each stays beside its own page
    expect(paths(files)).toEqual([
      "Projects/Atlas/One/One.html",
      "Projects/Atlas/One/attachments/image.png",
      "Projects/Atlas/Two/Two.html",
      "Projects/Atlas/Two/attachments/image.png",
      "Projects/Atlas/Two/attachments/report.pdf",
    ]);
    expect(files[1]).toEqual({ path: "Projects/Atlas/One/attachments/image.png", attachment: blobId(1) });
    expect(files[3]).toEqual({ path: "Projects/Atlas/Two/attachments/image.png", attachment: blobId(2) });
    expect(text(files, "Projects/Atlas/One/One.html")).toContain('src="attachments/image.png"');
  });

  it("never writes two files to one path", () => {
    const files = exportFiles(
      [
        note("a", { title: "Same" }),
        note("b", { title: "Same" }),
        note("c", { title: "same", body: `![a](wn-blob:${blobId(1)})` }),
        // a note named as a notebook is, and one named as the notebook above it
        note("d", { title: "Atlas", folder: "Projects", body: `![a](wn-blob:${blobId(1)})` }),
        note("e", { title: "Projects", body: `![a](wn-blob:${blobId(2)})` }),
        note("f", { title: "In Atlas", folder: "Atlas" }),
      ],
      folders,
      attachments,
      "html",
    );
    const all = paths(files).map((p) => p.toLowerCase());
    expect(new Set(all).size).toBe(all.length);
    expect(all).toContain("projects/atlas 2/atlas.html");
    expect(all).toContain("projects 2/projects.html");
    expect(all).toContain("projects/atlas/in atlas.html");
  });
});

describe("the page that prints", () => {
  it("points its pictures at the vault's attachments", () => {
    const html = printable(note("Plan", { body: `![a](wn-blob:${blobId(1)}) [r](wn-blob:${blobId(3)})` }), attachments, (id) => `blob:demo/${id}?a=1&b=2`);
    expect(html).toContain(`src="blob:demo/${blobId(1)}?a=1&amp;b=2"`);
    expect(html).toContain(`href="blob:demo/${blobId(3)}?a=1&amp;b=2"`);
    expect(html).not.toContain('"attachments/');
    expect(html).toContain('<h1 class="title">Plan</h1>');
  });

  it("leaves a note without attachments as it is", () => {
    const html = printable(note("Plan", { body: 'He said "attachments/image.png" aloud.' }), attachments, () => "nowhere");
    expect(html).toContain("He said &quot;attachments/image.png&quot; aloud.");
    expect(html).not.toContain("nowhere");
  });
});
