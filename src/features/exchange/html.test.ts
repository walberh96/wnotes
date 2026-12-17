// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { Note } from "../../core/types";
import { toHtml } from "./export";
import { attachment, blobId } from "./testing";

const lines = (...all: string[]) => all.join("\n");

const note = (title: string, body: string): Note => ({
  id: crypto.randomUUID(),
  folder: null,
  title,
  body,
  icon: null,
  color: null,
  pinned: false,
  archived: false,
  template: false,
  daily: null,
  created: 0,
  updated: 0,
  deleted: null,
});

const attachments = [attachment(1, "photo.png"), attachment(2, "photo.png"), attachment(3, "spec (v2).pdf")];

/** What is between the document's `<article>` tags. */
const article = (html: string) => /<article>\n([\s\S]*)<\/article>/.exec(html)![1];

describe("toHtml", () => {
  const plan = note(
    "Release plan",
    lines(
      "Intro with ~~old~~ text, a #tag (#second/level) and [[Other note|shown]] or [[Plain]].",
      "Second line, same paragraph.",
      "",
      "- [ ] todo item @due(2026-12-20)",
      "- [/] doing item",
      "- [x] done item",
      "  - [ ] a subtask",
      "- plain item [ ] not a box",
      "",
      "| A | B |",
      "|---|---|",
      "| 1 | 2 |",
      "",
      "> [!warning] Mind the **gap**",
      "> Stand back.",
      "",
      "> [!note]",
      "",
      "> An ordinary quote.",
      "",
      "```js",
      'const a = "<b>"; // #not-a-tag [[not a link]]',
      "```",
      "",
      `![photo.png](wn-blob:${blobId(1)}) and [the spec](wn-blob:${blobId(3)}), ![photo.png](wn-blob:${blobId(2)}) and again ![one](wn-blob:${blobId(1)})`,
      "A lost one: ![lost](wn-blob:deadbeef-0000)",
    ),
  );
  const out = toHtml(plan, attachments, { title: true });
  const body = article(out.html);

  it("is one document with its own stylesheet and nothing to fetch", () => {
    expect(out.html.startsWith("<!doctype html>")).toBe(true);
    expect(out.html).toContain("<title>Release plan</title>");
    expect(out.html).toContain("<style>");
    expect(out.html).not.toMatch(/<link|<script|@import|url\(/i);
    expect(body.startsWith('<h1 class="title">Release plan</h1>\n')).toBe(true);
  });

  it("leaves the title out when asked to", () => {
    const bare = toHtml(plan, attachments, { title: false }).html;
    expect(bare).toContain("<title>Release plan</title>");
    expect(bare).not.toContain("<h1");
  });

  it("draws strikethrough, tags as chips, [[links]] as emphasised text, and line ends as line ends", () => {
    expect(body).toContain(
      '<p>Intro with <s>old</s> text, a <span class="tag">#tag</span> (<span class="tag">#second/level</span>) and <em class="link">shown</em> or <em class="link">Plain</em>.<br>\nSecond line, same paragraph.</p>',
    );
  });

  it("draws tasks as boxes in their three states", () => {
    expect(body).toContain('<li class="task task-todo">todo item @due(2026-12-20)</li>');
    expect(body).toContain('<li class="task task-doing">doing item</li>');
    expect(body).toContain('<li class="task task-done">done item\n<ul>\n<li class="task task-todo">a subtask</li>\n</ul>\n</li>');
    expect(body).toContain("<li>plain item [ ] not a box</li>");
    expect(out.html).toMatch(/li\.task::before \{[^}]*border:/);
  });

  it("draws tables, callouts as titled blocks, and code in mono", () => {
    expect(body).toContain("<table>\n<thead>\n<tr>\n<th>A</th>\n<th>B</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>1</td>\n<td>2</td>\n</tr>\n</tbody>\n</table>");
    expect(body).toContain(
      '<div class="callout callout-warning">\n<p class="callout-title">Mind the <strong>gap</strong></p>\n<p>Stand back.</p>\n</div>',
    );
    expect(body).toContain('<div class="callout callout-note">\n<p class="callout-title">Note</p>\n</div>');
    expect(body).toContain("<blockquote>\n<p>An ordinary quote.</p>\n</blockquote>");
    expect(body).toContain('<pre><code class="language-js">const a = &quot;&lt;b&gt;&quot;; // #not-a-tag [[not a link]]\n</code></pre>');
    expect(out.html).toMatch(/pre, code \{ font-family: ui-monospace/);
  });

  it("points images and files at attachments/<name> and lists each once", () => {
    expect(body).toContain(
      '<p><img src="attachments/photo.png" alt="photo.png"> and <a href="attachments/spec%20%28v2%29.pdf">the spec</a>, <img src="attachments/photo%202.png" alt="photo.png"> and again <img src="attachments/photo.png" alt="one"><br>',
    );
    expect(body).toContain('<img src="wn-blob:deadbeef-0000" alt="lost">');
    expect(out.files).toEqual([
      { path: "attachments/photo.png", attachment: blobId(1) },
      { path: "attachments/spec (v2).pdf", attachment: blobId(3) },
      { path: "attachments/photo 2.png", attachment: blobId(2) },
    ]);
  });
});

describe("toHtml with a note that tries to run something", () => {
  const hostile = note(
    '</title><script>alert("title")</script>',
    lines(
      '<script>alert("body")</script>',
      "",
      '<img src=x onerror="alert(1)"> <svg onload=alert(1)> <iframe src="javascript:alert(1)"></iframe>',
      "",
      "[click](javascript:alert(1)) [click](JaVaScRiPt:alert(1)) [click](vbscript:msgbox(1)) [data](data:text/html;base64,PHNjcmlwdD4=)",
      "",
      "<javascript:alert(1)> and ![img](javascript:alert(1))",
      "",
      '[ref]: javascript:alert(1) "t"',
      "[ref] and [quote](https://example.com/\"onmouseover=\"alert(1)) and ![alt\" onerror=\"alert(1)](https://example.com/a.png \"t\\\" onload=\\\"x\")",
      "",
      '#tag<script>alert(1)</script> [[Link<img src=x onerror=alert(1)>|<b onclick="x">shown</b>]] [[<script>alert(1)</script>]]',
      "",
      '> [!note"onclick="alert(1)] Title <img src=x onerror=alert(1)>',
      "",
      "> [!x] <script>alert(1)</script>",
      '> <b onclick="x">inside</b>',
      "",
      '```js" onload="alert(1)',
      "</code></pre><script>alert(1)</script>",
      "```",
      "",
      '- [x] done <b onclick="alert(1)">bold</b>',
      "",
      "| <script>alert(1)</script> |",
      "|---|",
      "| <a href=\"javascript:alert(1)\">x</a> |",
    ),
  );
  const { html } = toHtml(hostile, [], { title: true });
  const doc = new DOMParser().parseFromString(html, "text/html");
  const all = [...doc.querySelectorAll("*")];

  it("makes no element out of the note's markup", () => {
    expect(doc.querySelectorAll("script, iframe, svg, object, embed, form, input, button, base, link").length).toBe(0);
    // the only tags in the article are the ones the Markdown itself asks for
    const tags = new Set([...doc.querySelectorAll("article *")].map((el) => el.localName));
    expect([...tags].sort()).toEqual(
      ["a", "blockquote", "br", "code", "div", "em", "h1", "img", "li", "p", "pre", "span", "table", "tbody", "td", "th", "thead", "tr", "ul"].sort(),
    );
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("&lt;script&gt;alert(&quot;body&quot;)&lt;/script&gt;");
    expect(html).toContain("<title>&lt;/title&gt;&lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt;</title>");
  });

  it("gives no element an event attribute", () => {
    const events = all.flatMap((el) => [...el.attributes].filter((a) => /^on/i.test(a.name)).map((a) => `${el.localName}[${a.name}]`));
    expect(events).toEqual([]);
    const names = new Set(all.flatMap((el) => [...el.attributes].map((a) => a.name)));
    expect([...names].sort()).toEqual(["alt", "charset", "class", "content", "href", "http-equiv", "name", "src", "title"]);
  });

  it("leaves no address that runs", () => {
    const addresses = all.flatMap((el) => [el.getAttribute("href"), el.getAttribute("src")]).filter((v): v is string => v !== null);
    expect(addresses.filter((v) => /^\s*(javascript|vbscript|data|file):/i.test(v))).toEqual([]);
    expect(addresses.length).toBeGreaterThan(0);
  });

  it("takes no markup nor a way out of its folder from an attachment's name", () => {
    const named = [attachment(1, 'x" onerror="alert(1)<script>.png'), attachment(2, "../../evil.png"), attachment(3, "javascript:alert(1)")];
    const out = toHtml(note("T", named.map((a) => `![i](wn-blob:${a.id}) [f](wn-blob:${a.id})`).join("\n")), named, { title: false });
    expect(out.files.map((f) => f.path)).toEqual([
      "attachments/x- onerror=-alert(1)-script-.png",
      "attachments/_.-..-evil.png",
      "attachments/javascript-alert(1)",
    ]);
    const parsed = new DOMParser().parseFromString(out.html, "text/html");
    expect([...parsed.querySelectorAll("article img")].map((el) => [...el.attributes].map((a) => a.name))).toEqual([
      ["src", "alt"],
      ["src", "alt"],
      ["src", "alt"],
    ]);
    expect([...parsed.querySelectorAll("article img, article a")].map((el) => el.getAttribute("src") ?? el.getAttribute("href"))).toEqual([
      "attachments/x-%20onerror%3D-alert%281%29-script-.png",
      "attachments/x-%20onerror%3D-alert%281%29-script-.png",
      "attachments/_.-..-evil.png",
      "attachments/_.-..-evil.png",
      "attachments/javascript-alert%281%29",
      "attachments/javascript-alert%281%29",
    ]);
  });

  it("forbids scripts in the document itself, as a second lock", () => {
    expect(doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content")).toBe("script-src 'none'; object-src 'none'");
  });
});

describe("what an exported page reaches for", () => {
  it("asks for no picture that is not one of the note's own files", () => {
    const a = attachment(1, "chart.png");
    const { html } = toHtml(
      note("T", `![mine](wn-blob:${a.id}) ![theirs](https://evil.example/beacon.png) ![share](//evil.example/share/x.png)`),
      [a],
      { title: false },
    );
    expect(html).toContain('src="attachments/chart.png"');
    expect(html).not.toContain("evil.example/beacon.png");
    expect(html).not.toMatch(/src="[^"]*evil\.example/);
  });

  it("keeps links to the web, to mail and to files beside it, and no other scheme", () => {
    const { html } = toHtml(
      note("T", "[web](https://example.com/a) [mail](mailto:a@example.com) [near](other/page.html) [odd](ms-msdt:/id) [share](//evil.example/x)"),
      [],
      { title: false },
    );
    expect(html).toContain('href="https://example.com/a"');
    expect(html).toContain('href="mailto:a@example.com"');
    expect(html).toContain('href="other/page.html"');
    expect(html).not.toContain('href="ms-msdt:');
    expect(html).not.toContain('href="//evil.example');
  });
});
