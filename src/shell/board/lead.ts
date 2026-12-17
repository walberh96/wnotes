/** What a card and a row say of a note's text: its opening words. */
import { excerptOf } from "../../core/markdown";
import type { Note } from "../../core/types";

const cache = new WeakMap<Note, string>();

/** Tags written on their own after a sentence (or at the start) are not words of it: the
 *  card shows them as tags. A tag inside a sentence stays. */
export const withoutLooseTags = (text: string) =>
  text.replace(/(^|[.!?…:])(?:\s*#\p{L}[\p{L}\p{N}_/-]*)+(?=\s|$)/gu, "$1").replace(/\s+/g, " ").trim();

/** The words a note opens with, before its first heading or task, without loose tags, table
 *  rows or a callout's mark. Empty when it opens with a heading or a task. */
export function openingOf(note: Note): string {
  let opening = cache.get(note);
  if (opening === undefined) {
    const head = note.body.split(/\n(?=\s{0,3}#{1,6}\s|\s*(?:[-*+]|\d+[.)])\s+\[[ xX/]\]\s)/)[0];
    opening = /^\s{0,3}#{1,6}\s|^\s*(?:[-*+]|\d+[.)])\s+\[[ xX/]\]\s/.test(head) ? "" : withoutLooseTags(excerptOf(tidy(head)));
    cache.set(note, opening);
  }
  return opening;
}

/** What a card says of a note: how it opens, or else its first words wherever they are. */
export const leadOf = (note: Note): string => openingOf(note) || withoutLooseTags(excerptOf(tidy(note.body)));

/** Table rows and a callout's `[!kind]` are layout, not words. */
const tidy = (body: string) =>
  body
    .split("\n")
    .filter((line) => !/^\s*\|/.test(line))
    .join("\n")
    .replace(/\[!\w+\]\s*/g, "");
