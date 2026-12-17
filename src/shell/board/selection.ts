/** Selecting several notes on the board or the list. */

/** What a click selects. A plain click selects nothing (it opens the note): `null`. */
export function clickSelection(
  order: string[],
  selected: string[],
  anchor: string | null,
  id: string,
  keys: { toggle: boolean; range: boolean },
): string[] | null {
  if (keys.range) {
    // from the last note clicked to this one, as they are shown
    const from = order.indexOf(anchor && order.includes(anchor) ? anchor : (selected[selected.length - 1] ?? id));
    const to = order.indexOf(id);
    if (from < 0 || to < 0) return [id];
    const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
    // with Ctrl or Cmd too, the range is added to what was selected
    return keys.toggle ? [...selected.filter((s) => !range.includes(s)), ...range] : range;
  }
  if (keys.toggle) return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
  return null;
}
