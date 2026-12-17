/** A line of Markdown as DOM, for text drawn outside the document (a table's cells): the same
 *  parser as the editor, the same classes. */
import type { SyntaxNode } from "@lezer/common";
import { el } from "./host";
import { parser } from "./syntax";

const TAGS: Record<string, [keyof HTMLElementTagNameMap, string]> = {
  StrongEmphasis: ["strong", "wn-strong"],
  Emphasis: ["em", "wn-em"],
  Strikethrough: ["s", "wn-strike"],
  Highlight: ["mark", "wn-hl"],
  InlineCode: ["code", "wn-code"],
};
const DROPPED = /Mark$|^URL$|^LinkTitle$/;

function walk(node: SyntaxNode, text: string, into: ParentNode) {
  let pos = node.from;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.from > pos) into.append(text.slice(pos, child.from));
    pos = child.to;
    if (DROPPED.test(child.name)) continue;
    const url = child.name === "Link" ? child.getChild("URL") : null;
    if (url) {
      const link = el("span", "wn-url");
      link.dataset.href = text.slice(url.from, url.to);
      walk(child, text, link);
      into.append(link);
    } else if (TAGS[child.name]) {
      const inner = el(...TAGS[child.name]);
      walk(child, text, inner);
      into.append(inner);
    } else if (child.name === "Escape") into.append(text.slice(child.from + 1, child.to));
    else walk(child, text, into);
  }
  if (node.to > pos) into.append(text.slice(pos, node.to));
}

export function renderInline(text: string): DocumentFragment {
  const out = document.createDocumentFragment();
  walk(parser.parse(text).topNode, text, out);
  return out;
}
