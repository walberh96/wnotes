import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

/** Los colores salen de los tokens; aca no hay ningun hex. */
export const noirTheme = EditorView.theme(
  {
    "&": {
      color: "var(--tx-2)",
      backgroundColor: "transparent",
      fontSize: "13.5px",
    },
    ".cm-scroller": {
      fontFamily: "var(--font)",
      lineHeight: "1.68",
      overflow: "visible",
    },
    ".cm-content": {
      padding: 0,
      caretColor: "var(--ac-light)",
      userSelect: "text",
    },
    ".cm-line": {
      padding: "0 2px 0 0",
    },
    "&.cm-focused": { outline: "none" },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "var(--ac-light)",
      borderLeftWidth: "1.5px",
    },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
      backgroundColor: "var(--ac-line)",
    },
    ".cm-activeLine": { backgroundColor: "transparent" },
    ".cm-placeholder": { color: "var(--tx-4)" },
  },
  { dark: true },
);

export const noirHighlight = syntaxHighlighting(
  HighlightStyle.define([
    {
      tag: tags.heading1,
      color: "#fff",
      fontSize: "1.55em",
      fontWeight: "700",
      lineHeight: "1.35",
      letterSpacing: "-0.02em",
    },
    {
      tag: tags.heading2,
      color: "#fff",
      fontSize: "1.25em",
      fontWeight: "670",
      lineHeight: "1.4",
      letterSpacing: "-0.012em",
    },
    {
      tag: [tags.heading3, tags.heading4, tags.heading5, tags.heading6],
      color: "#fff",
      fontSize: "1.08em",
      fontWeight: "660",
    },
    { tag: tags.strong, color: "var(--tx)", fontWeight: "680" },
    { tag: tags.emphasis, fontStyle: "italic", color: "var(--tx)" },
    { tag: tags.strikethrough, textDecoration: "line-through", color: "var(--tx-4)" },
    {
      tag: tags.monospace,
      fontFamily: "var(--mono)",
      fontSize: "0.9em",
      color: "var(--ac-light)",
      background: "var(--bg-input)",
      padding: "1px 5px",
      borderRadius: "var(--r-sm)",
    },
    { tag: tags.quote, color: "var(--tx-3)", fontStyle: "italic" },
    { tag: tags.link, color: "var(--ac-light)", textDecoration: "underline" },
    { tag: tags.url, color: "var(--tx-4)" },
    { tag: tags.list, color: "var(--tx-2)" },
    { tag: tags.processingInstruction, color: "var(--ac)", opacity: "0.5" },
  ]),
);
