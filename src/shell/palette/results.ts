/** What the palette lists for a query, and where a hit shows in a note's words. */
import { fold, parseQuery, snippet, type Snippet } from "../../core/search";
import type { Command } from "../commands";

/**
 * The place in `text` where the search matched, for marking. The index matches whole words
 * ("rollback" for "roll"): when the query is the beginning of the word, only what was typed
 * is marked, as the eye expects.
 */
export function highlight(text: string, terms: string[], query: string, radius = 48): Snippet | null {
  const hit = snippet(text, terms, radius);
  if (!hit) return null;
  const word = fold(hit.match);
  const typed = parseQuery(query).text.split(/\s+/).map(fold).filter((t) => t && word.startsWith(t));
  const length = Math.max(0, ...typed.map((t) => t.length));
  if (length === 0 || length >= hit.match.length) return hit;
  return { before: hit.before, match: hit.match.slice(0, length), after: hit.match.slice(length) + hit.after };
}

/** The commands whose title has every word of the query, the ones that start with it first. */
export function matchCommands(commands: Command[], query: string): Command[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return commands;
  const rank = (c: Command) => (fold(c.title).startsWith(words[0]) ? 0 : 1);
  return commands
    .filter((c) => words.every((w) => fold(c.title).includes(w)))
    .sort((a, b) => rank(a) - rank(b));
}

/** Where a query's first word is in a command's title, for marking. */
export function markTitle(title: string, query: string): Snippet | null {
  const word = fold(query).split(/\s+/).filter(Boolean)[0];
  if (!word) return null;
  const at = fold(title).indexOf(word);
  if (at < 0) return null;
  return { before: title.slice(0, at), match: title.slice(at, at + word.length), after: title.slice(at + word.length) };
}
