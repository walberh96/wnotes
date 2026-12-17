/** What differs between two texts, word by word. */

export interface Piece {
  kind: "same" | "added" | "removed";
  text: string;
}

/** Past this many words on a side (after what both share at the ends) the comparison would
 *  hold the window: the middle is then shown as one piece out and one piece in. */
const MAX = 4000;

/** Words and the spaces between them, each a token: joined again they are the text. */
const tokens = (text: string) => text.split(/(\s+)/).filter((t) => t !== "");

/**
 * The pieces that turn `from` into `to`: what both have, what only `to` has (`added`) and
 * what only `from` has (`removed`), in reading order.
 */
export function diffWords(from: string, to: string): Piece[] {
  const a = tokens(from);
  const b = tokens(to);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);

  const out: Piece[] = [];
  const push = (kind: Piece["kind"], text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last?.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  push("same", a.slice(0, head).join(""));

  if (x.length > MAX || y.length > MAX) {
    push("removed", x.join(""));
    push("added", y.join(""));
  } else {
    // the longest run of tokens both keep, from the end back
    const rows = x.length + 1;
    const cols = y.length + 1;
    const lcs = new Uint16Array(rows * cols);
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) {
        lcs[i * cols + j] = x[i] === y[j] ? lcs[(i + 1) * cols + j + 1] + 1 : Math.max(lcs[(i + 1) * cols + j], lcs[i * cols + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < x.length && j < y.length) {
      if (x[i] === y[j]) {
        push("same", x[i]);
        i++;
        j++;
      } else if (lcs[(i + 1) * cols + j] >= lcs[i * cols + j + 1]) push("removed", x[i++]);
      else push("added", y[j++]);
    }
    push("removed", x.slice(i).join(""));
    push("added", y.slice(j).join(""));
  }

  push("same", a.slice(a.length - tail).join(""));
  return out;
}
