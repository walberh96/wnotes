// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { ImportSource } from "../../core/types";
import { convert } from "./import";
import { asset, blobId, notebooks, titled } from "./testing";

const NOW = Date.UTC(2026, 11, 17, 12);
const lines = (...all: string[]) => all.join("\n");

/** A note's content as Evernote wraps it. */
const enml = (...body: string[]) =>
  lines(
    '<content><![CDATA[<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
    '<!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd">',
    "<en-note>",
    ...body,
    "</en-note>]]></content>",
  );

const enex = lines(
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd">',
  '<en-export export-date="20261201T100000Z" application="Evernote" version="10.105.4">',
  "<note>",
  "<title>Trip plan</title>",
  "<created>20260110T093000Z</created>",
  "<updated>20260112T120000Z</updated>",
  "<tag>travel</tag>",
  "<tag>to do</tag>",
  "<note-attributes><author>Walber</author><source>desktop.mac</source></note-attributes>",
  enml(
    "<div>Flights are <b>booked</b>, hotel is <i>pending</i>, car is <s>cancelled</s>.</div>",
    '<div>See <a href="https://example.com/trip?a=1&amp;b=2">the itinerary</a> and <a href="evernote:///view/1/s1/abc/abc/">Packing list</a>.</div>',
    "<div><br/></div>",
    "<h2>To do</h2>",
    '<div><en-todo checked="true"/>Passport</div>',
    "<div><en-todo/>Travel adapter</div>",
    "<ul><li><div>Clothes</div></li><ul><li><div>Rain jacket</div></li></ul><li><div>Books</div><ol><li>Dune</li><li>Emma</li></ol></li></ul>",
    "<hr/>",
    '<div><en-media hash="AB12CD34AB12CD34AB12CD34AB12CD34" type="image/png"/></div>',
    '<div><en-media hash="ff00ff00ff00ff00ff00ff00ff00ff00" type="application/pdf"/></div>',
    '<div><en-media hash="00000000000000000000000000000000" type="image/jpeg"/></div>',
  ),
  "<resource><data encoding=\"base64\">iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk</data><mime>image/png</mime>",
  "<resource-attributes><file-name>map.png</file-name></resource-attributes></resource>",
  "</note>",
  "<note>",
  "<title>Budget &amp; costs</title>",
  "<created>20260201T080000Z</created>",
  enml(
    "<div>Totals&nbsp;&nbsp;so far (2 * 3 = 6, snake_case stays):</div>",
    "<table><tbody>",
    "<tr><td><div><b>Item</b></div></td><td><div>Cost</div></td></tr>",
    "<tr><td><div>Flights</div></td><td><div>420 | 2</div></td></tr>",
    "<tr><td><div>Hotel</div></td></tr>",
    "</tbody></table>",
    "<div>Run <code>npm test</code> then:</div>",
    "<pre>line one",
    "  line two</pre>",
    '<div style="--en-codeblock:true;box-sizing: border-box;"><div>const a = 1;</div><div><br/></div><div>const b = `x`;</div></div>',
    "<blockquote><div>Measure twice.</div><div>Cut once.</div></blockquote>",
    '<ul style="--en-todo:true;"><li style="--en-checked:true;"><div>Book flights</div></li><li style="--en-checked:false;"><div>Book hotel</div></li></ul>',
    '<div><span style="font-weight: bold;">Important</span> and <span style="font-style: italic; text-decoration: line-through;">old</span></div>',
    "<div/>",
    "<div>After an empty div.</div>",
    '<en-crypt hint="pet">NKLHX5yK1MlpzemJQijAN6C4545s2EODxQ8Bg1r==</en-crypt>',
  ),
  "</note>",
  "<note>",
  "<title>Web clip</title>",
  enml(
    "Bare text<br/>second line",
    '<span style="font-family: serif;"><div>Wrapped one</div><div>Wrapped two</div></span>',
    '<a href="https://example.com/card"><div>Card title</div><div>More</div></a>',
    '<div>See <a href="https://example.com/a (1)">parens</a>, <a href="javascript:alert(1)">no script</a>, <u>plain</u> and [brackets] in <a href="https://example.com/b">a [link]</a>.</div>',
    "<p>First paragraph.</p><p>Second paragraph.</p>",
    "<h1>Big <b>title</b></h1>",
    '<ol><li>One</li><li>Two<ul><li><en-todo checked="true"/>Sub task</li></ul></li></ol>',
    '<img src="https://example.com/pic.png" alt="pic"/>',
  ),
  "</note>",
  "<note><title>Empty</title><content><![CDATA[<en-note></en-note>]]></content></note>",
  "</en-export>",
);

const exported: ImportSource = {
  kind: "evernote",
  files: [{ path: "Travel 2026.enex", text: enex }],
  assets: [
    asset("ab12cd34ab12cd34ab12cd34ab12cd34", 1, "map.png"),
    asset("ff00ff00ff00ff00ff00ff00ff00ff00", 2, "tickets.pdf"),
    asset("77777777777777777777777777777777", 3, "orphan.zip"),
  ],
};

describe("an Evernote export", () => {
  const out = convert(exported, NOW);

  it("puts every note of the file in one notebook named after it", () => {
    expect(notebooks(out)).toEqual([["Travel 2026", 0]]);
    expect(out.notes.map((n) => n.title)).toEqual(["Trip plan", "Budget & costs", "Web clip", "Empty"]);
  });

  it("converts text, links, headings, tasks, nested lists, rules and attachments", () => {
    expect(titled(out, "Trip plan")).toEqual({
      notebook: "Travel 2026",
      title: "Trip plan",
      body: lines(
        "Flights are **booked**, hotel is *pending*, car is ~~cancelled~~.",
        "See [the itinerary](https://example.com/trip?a=1&b=2) and [[Packing list]].",
        "",
        "## To do",
        "",
        "- [x] Passport",
        "- [ ] Travel adapter",
        "",
        "- Clothes",
        "  - Rain jacket",
        "- Books",
        "  1. Dune",
        "  2. Emma",
        "",
        "---",
        "",
        `![map.png](wn-blob:${blobId(1)})`,
        `[tickets.pdf](wn-blob:${blobId(2)})`,
        "(missing attachment)",
        "",
        "#travel #to-do",
      ),
      tags: ["travel", "to-do"],
      created: Date.UTC(2026, 0, 10, 9, 30),
      updated: Date.UTC(2026, 0, 12, 12),
      pinned: false,
    });
  });

  it("converts tables, code, quotes, Evernote 10's checklists and styles, and escapes what would read as Markdown", () => {
    expect(titled(out, "Budget & costs")).toMatchObject({
      body: lines(
        "Totals so far (2 \\* 3 = 6, snake_case stays):",
        "",
        "| **Item** | Cost |",
        "| --- | --- |",
        "| Flights | 420 \\| 2 |",
        "| Hotel |  |",
        "",
        "Run `npm test` then:",
        "",
        "```",
        "line one",
        "  line two",
        "```",
        "",
        "```",
        "const a = 1;",
        "",
        "const b = `x`;",
        "```",
        "",
        "> Measure twice.",
        "> Cut once.",
        "",
        "- [x] Book flights",
        "- [ ] Book hotel",
        "",
        "**Important** and ~~*old*~~",
        "After an empty div.",
        "(encrypted text)",
      ),
      // a note with one date was last changed when it was made
      created: Date.UTC(2026, 1, 1, 8),
      updated: Date.UTC(2026, 1, 1, 8),
    });
  });

  it("reads a web clip's loose markup: bare text, wrappers around blocks, links around blocks", () => {
    expect(titled(out, "Web clip").body).toBe(
      lines(
        "Bare text",
        "second line",
        "Wrapped one",
        "Wrapped two",
        "",
        "[Card title More](https://example.com/card)",
        "",
        "See [parens](<https://example.com/a (1)>), no script, plain and [brackets] in [a \\[link\\]](https://example.com/b).",
        "",
        "First paragraph.",
        "",
        "Second paragraph.",
        "",
        "# Big **title**",
        "",
        "1. One",
        "2. Two",
        "   - [x] Sub task",
        "",
        "![pic](https://example.com/pic.png)",
      ),
    );
  });

  it("imports a note without content as an empty one, dated now", () => {
    expect(titled(out, "Empty")).toMatchObject({ body: "", created: NOW, updated: NOW });
  });

  it("says what could not come", () => {
    expect(out.skipped).toEqual([
      {
        path: "Travel 2026.enex › Trip plan",
        why: "An attachment did not come with the export (image/jpeg, 00000000000000000000000000000000)",
      },
      { path: "Travel 2026.enex › Budget & costs", why: "Encrypted text was left out: decrypt it in Evernote and export again" },
      { path: "77777777777777777777777777777777", why: "No note uses this file (orphan.zip): it is not attached anywhere" },
    ]);
  });

  it("reports a file that is not an export instead of failing", () => {
    const broken = convert({ kind: "evernote", files: [{ path: "notes.enex", text: "not xml at all" }], assets: [] }, NOW);
    expect(broken).toEqual({
      folders: [],
      notes: [],
      skipped: [{ path: "notes.enex", why: "Not a whole Evernote export: nothing could be read" }],
    });
  });
});
