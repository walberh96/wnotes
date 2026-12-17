/** Notes put in order by hand. */

/** `order` with the `moving` notes taken out and put back together beside `target`: after it,
 *  or before it. The moving notes keep the order they had among themselves. */
export function placeNotes(order: string[], moving: string[], target: string, after: boolean): string[] {
  const set = new Set(moving);
  if (set.has(target)) return order;
  const picked = order.filter((id) => set.has(id));
  // a note the order did not know yet still moves
  for (const id of moving) if (!picked.includes(id)) picked.push(id);
  const rest = order.filter((id) => !set.has(id));
  const at = rest.indexOf(target);
  if (at < 0) return order;
  rest.splice(at + (after ? 1 : 0), 0, ...picked);
  return rest;
}
