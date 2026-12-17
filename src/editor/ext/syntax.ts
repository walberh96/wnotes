/** The language: GitHub's Markdown plus `==highlight==`, `$math$` and `$$` blocks, with code blocks
 *  parsed in their own language (loaded when first seen). */
import { markdown, markdownLanguage, pasteURLAsLink } from "@codemirror/lang-markdown";
import { syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { classHighlighter } from "@lezer/highlight";
import type { MarkdownConfig } from "@lezer/markdown";

const PUNCTUATION = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~\xA1‐-‧]/;
const HighlightDelim = { resolve: "Highlight", mark: "HighlightMark" };

/** `==text==`, with the flanking rules of `~~strikethrough~~`. */
const Highlight: MarkdownConfig = {
  defineNodes: [{ name: "Highlight" }, { name: "HighlightMark" }],
  parseInline: [
    {
      name: "Highlight",
      parse(cx, next, pos) {
        if (next !== 61 || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61) return -1;
        const before = cx.slice(pos - 1, pos);
        const after = cx.slice(pos + 2, pos + 3);
        const spaceBefore = /\s|^$/.test(before);
        const spaceAfter = /\s|^$/.test(after);
        const punctBefore = PUNCTUATION.test(before);
        const punctAfter = PUNCTUATION.test(after);
        return cx.addDelimiter(
          HighlightDelim,
          pos,
          pos + 2,
          !spaceAfter && (!punctAfter || spaceBefore || punctBefore),
          !spaceBefore && (!punctBefore || spaceAfter || punctAfter),
        );
      },
      after: "Emphasis",
    },
  ],
};

/** `$x^2$` on one line: no space inside the marks and no digit after, so "$5 and $10" stays text. */
const InlineMath: MarkdownConfig = {
  defineNodes: [{ name: "InlineMath" }, { name: "InlineMathMark" }],
  parseInline: [
    {
      name: "InlineMath",
      parse(cx, next, pos) {
        if (next !== 36 || cx.char(pos + 1) === 36) return -1;
        const first = cx.char(pos + 1);
        if (first < 0 || first === 32 || first === 10) return -1;
        for (let i = pos + 1; i < cx.end; i++) {
          const ch = cx.char(i);
          if (ch === 10) return -1;
          if (ch === 92) i++;
          else if (ch === 36) {
            const after = cx.char(i + 1);
            if (cx.char(i - 1) === 32 || (after >= 48 && after <= 57)) return -1;
            return cx.addElement(
              cx.elt("InlineMath", pos, i + 1, [cx.elt("InlineMathMark", pos, pos + 1), cx.elt("InlineMathMark", i, i + 1)]),
            );
          }
        }
        return -1;
      },
    },
  ],
};

/** `$$` to `$$`, on one line or several. */
const MathBlock: MarkdownConfig = {
  defineNodes: [{ name: "MathBlock", block: true }],
  parseBlock: [
    {
      name: "MathBlock",
      parse(cx, line) {
        if (line.next !== 36 || line.text.charCodeAt(line.pos + 1) !== 36) return false;
        const from = cx.lineStart + line.pos;
        let to = -1;
        if (/\S\s*\$\$\s*$/.test(line.text.slice(line.pos + 2))) {
          to = cx.lineStart + line.text.length;
          cx.nextLine();
        } else {
          while (cx.nextLine()) {
            if (/\$\$\s*$/.test(line.text)) {
              to = cx.lineStart + line.text.length;
              cx.nextLine();
              break;
            }
          }
          if (to < 0) to = cx.prevLineEnd();
        }
        cx.addElement(cx.elt("MathBlock", from, to));
        return true;
      },
      endLeaf: (_, line) => line.next === 36 && line.text.charCodeAt(line.pos + 1) === 36,
    },
  ],
};

const language = markdown({
  base: markdownLanguage,
  codeLanguages: languages,
  extensions: [Highlight, InlineMath, MathBlock],
  addKeymap: false,
  completeHTMLTags: false,
});

/** The same parser, for Markdown that is drawn outside the document (a table's cells). */
export const parser = language.language.parser;

export const syntax = [
  language,
  pasteURLAsLink,
  // tok-* classes, colored in editor.css inside code blocks only
  syntaxHighlighting(classHighlighter),
];
