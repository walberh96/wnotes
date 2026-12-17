/** Which notes go to the model with a question. */
import type { Hit } from "../../core/search";
import type { Id } from "../../core/types";

/** Words that say nothing about what a question is about. */
const STOP = new Set(
  "the and for with that this from what when where which who whom how why are was were does did has have had not but can could should would will about into over under than then them they their there here your our you his her its it's is in on of to a an do we i my me be by at as or if so".split(" "),
);

export const KEYWORDS = 6;

/** The words of a question worth searching for, each once, the longer ones first. The search
 *  wants every word of a query in a note, and a question's words are seldom all in one:
 *  each word is searched alone and the results are added up. */
export function keywords(question: string): string[] {
  const words = question.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
  return [...new Set(words.filter((w) => w.length > 2 && !STOP.has(w)))].sort((a, b) => b.length - a.length).slice(0, KEYWORDS);
}

/** The notes that matched the most, and the best, of the words: at most `max`, best first. */
export function bestOf(results: Hit[][], max = 8): Id[] {
  const score = new Map<Id, number>();
  for (const hits of results) {
    const top = hits[0]?.score || 1;
    // each word counts the same, whatever scale its scores are on
    for (const h of hits) score.set(h.id, (score.get(h.id) ?? 0) + 1 + h.score / top);
  }
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([id]) => id);
}
