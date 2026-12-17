/** A note as one HTML document: light, good on paper (it is also what prints to PDF), and with
 *  nothing in it that runs: raw HTML in a note is shown as the text it is. */
import MarkdownIt, { type StateCore, type StateInline } from "markdown-it";
import { ATTACHMENT_RE, LINK_RE, TAG_RE, tasksOf } from "../../core/markdown";
import type { Attachment, ExportFile, Id, Note } from "../../core/types";
import { copier, linkPath } from "./fileNames";

/** What a render is given as `env.copy`: where an attachment's copy is, or `null` when there is none. */
type Copy = (id: Id) => string | null;

const LINK_AT = new RegExp(LINK_RE.source, "y");
const TAG_AT = new RegExp(TAG_RE.source, "uy");
/** An address that is an attachment and nothing else. */
const BLOB_AT = new RegExp(`^${ATTACHMENT_RE.source}$`);

/** `[[Title]]`, `[[Title|shown]]`: a document has nowhere to follow it to, so it is emphasised text. */
function noteLink(state: StateInline, silent: boolean): boolean {
  if (state.src.charCodeAt(state.pos) !== 0x5b) return false;
  LINK_AT.lastIndex = state.pos;
  const m = LINK_AT.exec(state.src);
  if (!m || state.pos + m[0].length > state.posMax) return false;
  if (!silent) state.push("wn_link", "em", 0).content = (m[2] ?? m[1]).trim();
  state.pos += m[0].length;
  return true;
}

/** `#tag`, where the core reads one. */
function tag(state: StateInline, silent: boolean): boolean {
  if (state.src.charCodeAt(state.pos) !== 0x23) return false;
  // the core's expression starts one character back, at what must come before a tag
  TAG_AT.lastIndex = Math.max(0, state.pos - 1);
  const m = TAG_AT.exec(state.src);
  if (!m || m.index + m[1].length !== state.pos || state.pos + 1 + m[2].length > state.posMax) return false;
  if (!silent) state.push("wn_tag", "span", 0).content = m[2];
  state.pos += 1 + m[2].length;
  return true;
}

/** Before the text is read: a list item that is a task gets its state as a class and loses its
 *  `[ ]`; a quote that opens with `[!kind] Title` becomes a titled block. */
function tasksAndCallouts(state: StateCore): void {
  const tokens = state.tokens;
  for (let i = 0; i + 2 < tokens.length; i++) {
    const [open, paragraph, text] = [tokens[i], tokens[i + 1], tokens[i + 2]];
    if (paragraph.type !== "paragraph_open" || text.type !== "inline") continue;
    if (open.type === "list_item_open") {
      const task = tasksOf(`- ${text.content.split("\n", 1)[0]}`)[0];
      if (!task) continue;
      open.attrJoin("class", `task task-${task.state}`);
      text.content = text.content.replace(/^\[.\]\s+/, "");
    } else if (open.type === "blockquote_open") {
      const m = /^\[!(\w+)\][+-]?[ \t]*([^\n]*)\n?/.exec(text.content);
      if (!m) continue;
      const kind = m[1].toLowerCase();
      const close = tokens.find((t, at) => at > i && t.type === "blockquote_close" && t.level === open.level);
      open.tag = "div";
      if (close) close.tag = "div";
      open.attrSet("class", `callout callout-${kind}`);
      const title = [new state.Token("paragraph_open", "p", 1), new state.Token("inline", "", 0), new state.Token("paragraph_close", "p", -1)];
      for (const token of title) token.block = true;
      title[0].attrSet("class", "callout-title");
      title[1].content = m[2].trim() || kind[0].toUpperCase() + kind.slice(1);
      title[1].children = [];
      text.content = text.content.slice(m[0].length);
      // a callout that is only its title has no paragraph left
      tokens.splice(i + 1, text.content ? 0 : 3, ...title);
    }
  }
}

/** After the text is read: an image or a link to an attachment points at its copy. */
function pointAtCopies(state: StateCore): void {
  for (const block of state.tokens) {
    for (const token of block.children ?? []) {
      const attr = token.type === "image" ? "src" : token.type === "link_open" ? "href" : null;
      const id = attr && BLOB_AT.exec(String(token.attrGet(attr) ?? ""))?.[1];
      if (!attr || !id) continue;
      const copy = (state.env.copy as Copy)(id);
      if (copy !== null) token.attrSet(attr, linkPath(copy));
    }
  }
  // a picture that is not one of the note's own files would be fetched from wherever it
  // points when the page is opened: it is left out
  for (const block of state.tokens) {
    for (const token of block.children ?? []) {
      if (token.type !== "image") continue;
      const src = String(token.attrGet("src") ?? "");
      // (a file the vault no longer has keeps its `wn-blob:` address, which no browser fetches)
      if (!/^(attachments\/|wn-blob:|data:image\/(png|jpe?g|gif|webp);)/i.test(src)) token.attrSet("src", "");
    }
  }
}

/** Links an exported page may carry: the web, mail, a place in the page, a file beside it. */
const SAFE_LINK = /^(https?:|mailto:|#|wn-blob:|[^:/?#]*(?:[/?#]|$))/i;

// `html: false` is what keeps a note's own markup from running; markdown-it itself refuses
// `javascript:`, `vbscript:`, `file:` and `data:` links
const md = new MarkdownIt({ html: false, breaks: true });
const refuses = md.validateLink.bind(md);
md.validateLink = (url) => refuses(url) && SAFE_LINK.test(url.trim()) && !url.trim().startsWith("//");
md.inline.ruler.before("link", "wn_link", noteLink);
md.inline.ruler.push("wn_tag", tag);
md.core.ruler.after("block", "wn_tasks_callouts", tasksAndCallouts);
md.core.ruler.after("inline", "wn_attachments", pointAtCopies);
md.renderer.rules.wn_link = (tokens, i) => `<em class="link">${md.utils.escapeHtml(tokens[i].content)}</em>`;
md.renderer.rules.wn_tag = (tokens, i) => `<span class="tag">#${md.utils.escapeHtml(tokens[i].content)}</span>`;

/** Black on white, and no background that matters: a printer leaves backgrounds out. The colors
 *  are the paper's, not the app's: this document leaves the app and its tokens behind. */
const CSS = `
:root { color-scheme: light; }
body { margin: 0; background: white; color: black; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
article { max-width: 44rem; margin: 0 auto; padding: 2.5rem 1.5rem; overflow-wrap: break-word; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.6em 0 0.5em; break-after: avoid; }
h1.title { margin-top: 0; font-size: 2rem; }
a { color: inherit; }
img { max-width: 100%; }
pre, code { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 0.9em; }
pre { padding: 0.8em 1em; border: 1px solid rgb(0 0 0 / 0.2); border-radius: 6px; white-space: pre-wrap; break-inside: avoid; }
:not(pre) > code { border: 1px solid rgb(0 0 0 / 0.15); border-radius: 4px; padding: 0 0.3em; }
blockquote { margin: 1em 0; padding-left: 1em; border-left: 3px solid rgb(0 0 0 / 0.25); }
table { border-collapse: collapse; margin: 1em 0; }
th, td { border: 1px solid rgb(0 0 0 / 0.3); padding: 0.35em 0.7em; text-align: left; }
hr { border: 0; border-top: 1px solid rgb(0 0 0 / 0.25); margin: 2em 0; }
.tag { font-size: 0.8em; border: 1px solid rgb(0 0 0 / 0.35); border-radius: 999px; padding: 0.05em 0.6em; white-space: nowrap; }
.callout { border: 1px solid rgb(0 0 0 / 0.3); border-left-width: 4px; border-radius: 6px; padding: 0 1em; margin: 1em 0; break-inside: avoid; }
.callout-title { font-weight: 700; }
li.task { list-style: none; position: relative; }
li.task::before { content: ""; position: absolute; left: -1.9em; top: 0.35em; box-sizing: border-box; width: 1.25em; height: 1.25em; border: 1.5px solid currentColor; border-radius: 3px; font: 700 0.75em/1.05 sans-serif; text-align: center; }
li.task-doing::before { content: "/"; }
li.task-done::before { content: "\\2713"; }
@media print { article { max-width: none; padding: 0; } }
@page { margin: 2cm; }
`;

export function toHtml(
  note: Note,
  attachments: Attachment[],
  options: { title: boolean },
): { html: string; files: ExportFile[] } {
  const files: ExportFile[] = [];
  const copy = copier(attachments, new Set(), files);
  const env: { copy: Copy } = { copy: (id) => copy(id, "attachments") };
  const title = md.utils.escapeHtml(note.title);
  const heading = options.title && note.title.trim() ? `<h1 class="title">${title}</h1>\n` : "";
  // the policy is a second lock: even markup that got past the escaping could not run a script
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'">
<title>${title}</title>
<style>${CSS}</style>
</head>
<body>
<article>
${heading}${md.render(note.body, env)}</article>
</body>
</html>
`;
  return { html, files };
}
