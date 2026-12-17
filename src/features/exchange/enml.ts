/** Evernote's note markup (ENML, a kind of XHTML) as Markdown. */
import type { Attachment } from "../../core/types";
import { attachmentLink } from "./shared";

export interface Enml {
  /** The attachment an `<en-media hash="…">` names. */
  media(hash: string): Attachment | null;
  /** Something in the note that could not come. */
  miss(why: string): void;
}

/** A piece of the note. `line` pieces sit right under each other; the rest stand apart. */
interface Block {
  text: string;
  line: boolean;
}

const BLOCKS = "div,p,ul,ol,li,table,pre,blockquote,hr,h1,h2,h3,h4,h5,h6";
const BLOCK_TAGS = new Set(BLOCKS.split(","));
/** Stands for a checkbox until its line is known: a private-use character no note has. */
const BOX = "\uE000";
const SELF_CLOSED = /<([a-zA-Z][\w-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*\/>/g;
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;

const style = (el: Element) => el.getAttribute("style") ?? "";

/** A wrapper that holds blocks (a `span` around `div`s, in a web clip) is a block too. */
const isBlock = (node: Node): node is Element =>
  node.nodeType === 1 && (BLOCK_TAGS.has((node as Element).localName) || (node as Element).querySelector(BLOCKS) !== null);

/** Text that must not read as Markdown; `snake_case` needs nothing. */
const escape = (text: string) => text.replace(/[\\`*]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\$&");

/** `text` between two marks, with the white space around it left outside them. */
const wrap = (text: string, before: string, after = before) =>
  text.trim() ? text.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, a: string, b: string, c: string) => `${a}${before}${b}${after}${c}`) : text;

const code = (text: string) => (!text ? "" : text.includes("`") ? `\`\` ${text} \`\`` : `\`${text}\``);

function fence(text: string): string {
  const body = text.replace(/\u00A0/g, " ").replace(/^\n+|\s+$/g, "");
  const ticks = "`".repeat(Math.max(2, ...(body.match(/`+/g) ?? []).map((run) => run.length)) + 1);
  return `${ticks}\n${body}\n${ticks}`;
}

/** Code as it was typed: a `<br>` and the end of an inner `<div>` are its line ends. */
function codeText(el: Element): string {
  let out = "";
  for (const node of el.childNodes) {
    if (node.nodeType === 3) out += node.nodeValue ?? "";
    if (node.nodeType !== 1) continue;
    const child = node as Element;
    if (child.localName === "br") out += "\n";
    else if (child.localName === "div" || child.localName === "p") out += `${codeText(child).replace(/\n$/, "")}\n`;
    else out += codeText(child);
  }
  return out;
}

/** Bold, italic and struck text that Evernote wrote as a style instead of a tag. */
function styled(el: Element, text: string): string {
  let out = text;
  if (/font-weight:\s*(bold|[6-9]00)/i.test(style(el))) out = wrap(out, "**");
  if (/font-style:\s*italic/i.test(style(el))) out = wrap(out, "*");
  if (/text-decoration[^;]*line-through/i.test(style(el))) out = wrap(out, "~~");
  return out;
}

function link(el: Element, text: string): string {
  const href = el.getAttribute("href")?.trim() ?? "";
  // a link to another note has that note's title as its text
  if (/^evernote:/i.test(href)) return wrap((el.textContent ?? "").replace(/[[\]|\s]+/g, " "), "[[", "]]");
  if (!href || /^(javascript|vbscript|data):/i.test(href)) return text;
  const to = /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href;
  // brackets in the text would end the link early, unless they are an image's own
  return wrap(text.includes("](") ? text : text.replace(/[[\]]/g, "\\$&"), "[", `](${to})`);
}

function element(el: Element, ctx: Enml): string {
  const inner = () => inline(el.childNodes, ctx);
  switch (el.localName) {
    case "br":
      return "\n";
    case "b":
    case "strong":
      return wrap(inner(), "**");
    case "i":
    case "em":
      return wrap(inner(), "*");
    case "s":
    case "strike":
    case "del":
      return wrap(inner(), "~~");
    case "code":
    case "tt":
      return code(el.textContent ?? "");
    case "a":
      return link(el, inner());
    case "img": {
      const src = el.getAttribute("src") ?? "";
      if (/^https?:/i.test(src)) return `![${el.getAttribute("alt") ?? ""}](${src})`;
      ctx.miss("An image that is neither an attachment nor on the web was left out");
      return "";
    }
    case "en-todo":
      return `${BOX}${el.getAttribute("checked") === "true" ? "x" : " "}`;
    case "en-media": {
      const hash = (el.getAttribute("hash") ?? "").toLowerCase();
      const attachment = ctx.media(hash);
      if (attachment) return attachmentLink(attachment);
      ctx.miss(`An attachment did not come with the export (${el.getAttribute("type") || "file"}, ${hash || "no hash"})`);
      return "(missing attachment)";
    }
    case "en-crypt":
      ctx.miss("Encrypted text was left out: decrypt it in Evernote and export again");
      return "(encrypted text)";
    default:
      return styled(el, inner());
  }
}

function inline(nodes: Iterable<Node>, ctx: Enml): string {
  let out = "";
  for (const node of nodes) {
    if (node.nodeType === 3) out += escape((node.nodeValue ?? "").replace(/\s+/g, " "));
    else if (node.nodeType === 1) out += element(node as Element, ctx);
  }
  return out;
}

/** Inline text as the lines of a note: each checkbox starts a task line of its own. */
const lines = (text: string) =>
  text
    .replace(new RegExp(` *${BOX}(.) *`, "g"), "\n- [$1] ")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .trim();

const indent = (text: string, width: number) => text.replace(/^(?=.)/gm, " ".repeat(width));
/** Every line but the first moved in by `width`: what hangs under a list item. */
const hang = (text: string, width: number) => indent(text, width).slice(width);

function list(el: Element, ctx: Enml): string {
  const out: string[] = [];
  let n = 1;
  let width = 2;
  for (const child of el.children) {
    if (child.localName === "ul" || child.localName === "ol") {
      // Evernote nests a list beside the item it belongs under, not inside it
      out.push(indent(list(child, ctx), width));
      continue;
    }
    const text = blocks(child, ctx)
      .map((b) => b.text)
      .filter(Boolean)
      .join("\n");
    if (!text) continue;
    const checked = /--en-checked:\s*(true|false)/.exec(style(child)); // a checklist of Evernote 10
    const task = /^- \[[ x]\] /.test(text); // an <en-todo/> already made the item a task
    const marker = task ? "" : checked ? `- [${checked[1] === "true" ? "x" : " "}] ` : el.localName === "ol" ? `${n++}. ` : "- ";
    width = task || checked ? 2 : marker.length;
    out.push(hang(marker + text, width));
  }
  return out.join("\n");
}

function table(el: Element, ctx: Enml): string {
  const rows = [...el.querySelectorAll("tr")]
    .filter((tr) => tr.closest("table") === el)
    .map((tr) => [...tr.children].map((cell) => join(blocks(cell, ctx)).replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|")));
  const width = Math.max(0, ...rows.map((cells) => cells.length));
  if (!width) return "";
  const row = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  // Markdown has no table without a header: the first row is it
  return [row(rows[0]), row(Array<string>(width).fill("---")), ...rows.slice(1).map(row)].join("\n");
}

function block(el: Element, ctx: Enml): Block[] {
  const tag = el.localName;
  const apart = (text: string): Block[] => [{ text, line: false }];
  if (/^h[1-6]$/.test(tag)) {
    const text = lines(inline(el.childNodes, ctx)).replace(/\n+/g, " ");
    return apart(text && `${"#".repeat(Number(tag[1]))} ${text}`);
  }
  switch (tag) {
    case "ul":
    case "ol":
      return apart(list(el, ctx));
    case "table":
      return apart(table(el, ctx));
    case "pre":
      return apart(fence(codeText(el)));
    case "hr":
      return apart("---");
    case "p":
      return apart(join(blocks(el, ctx)));
    case "blockquote": {
      const quoted = join(blocks(el, ctx));
      return apart(quoted && quoted.replace(/^/gm, "> ").replace(/^> $/gm, ">"));
    }
    case "a": // a link around whole blocks, as web clips have: its address must not be lost
      return apart(link(el, join(blocks(el, ctx)).replace(/\s*\n\s*/g, " ")));
    case "div":
      if (/--en-codeblock:\s*true/.test(style(el))) return apart(fence(codeText(el))); // a code block of Evernote 10
  }
  return blocks(el, ctx); // a div, a list item, any wrapper: its pieces are its parent's
}

function blocks(parent: Element, ctx: Enml): Block[] {
  const out: Block[] = [];
  let run: Node[] = [];
  const flush = () => {
    // white space between two blocks is how the file was laid out, not text; `<div><br/></div>` is an empty line
    if (run.some((n) => n.nodeType === 1 || (n.nodeType === 3 && (n.nodeValue ?? "").trim()))) {
      out.push({ text: lines(inline(run, ctx)), line: true });
    }
    run = [];
  };
  for (const child of parent.childNodes) {
    if (isBlock(child)) {
      flush();
      out.push(...block(child, ctx));
    } else run.push(child);
  }
  flush();
  return out;
}

/** Lines one under the other, everything else a blank line apart; an empty piece is a blank line. */
function join(pieces: Block[]): string {
  let out = "";
  let before: Block | null = null;
  let gap = false;
  for (const piece of pieces) {
    if (!piece.text) {
      gap = true;
      continue;
    }
    if (before) out += before.line && piece.line && !gap ? "\n" : "\n\n";
    out += piece.text;
    before = piece;
    gap = false;
  }
  return out;
}

export function enmlToMarkdown(enml: string, ctx: Enml): string {
  // ENML is XML, where `<div/>` is an empty div; it is read as HTML (which knows `&nbsp;` and its
  // kind), where the same tag would swallow everything after it
  const html = enml
    .replace(/<\?xml[^>]*\?>|<!DOCTYPE[^>]*>/gi, "")
    .replace(SELF_CLOSED, (whole, tag: string, attrs: string) => (VOID.test(tag) ? whole : `<${tag}${attrs}></${tag}>`));
  const doc = new DOMParser().parseFromString(html, "text/html");
  return join(blocks(doc.querySelector("en-note") ?? doc.body, ctx));
}
