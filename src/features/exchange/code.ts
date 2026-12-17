/** Where a note's Markdown is prose and where it is code, so a conversion never rewrites code. */

/** Applies `edit` to every line outside a fenced code block. */
export function proseLines(body: string, edit: (line: string) => string): string {
  let fence: string | null = null;
  return body
    .split("\n")
    .map((line) => {
      const m = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (fence) {
        if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
        return line;
      }
      if (m) {
        fence = m[1];
        return line;
      }
      return edit(line);
    })
    .join("\n");
}

/** Applies `edit` to every stretch of text that is neither in a fenced block nor inline code. */
export function outsideCode(body: string, edit: (text: string) => string): string {
  return proseLines(body, (line) =>
    line
      .split(/(`[^`\n]*`)/)
      .map((part, i) => (i % 2 ? part : edit(part)))
      .join(""),
  );
}
