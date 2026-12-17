/** A motion token as the stylesheet has it, for what CSS cannot reach: a wait, another
 *  library's animation. Reduced motion is already in the value. Read once: tokens do not change. */
const read = new Map<string, string>();

export function curve(name: string): string {
  if (!read.has(name)) read.set(name, getComputedStyle(document.documentElement).getPropertyValue(name).trim());
  return read.get(name)!;
}

/** A time token (`380ms`, `0.38s`) in milliseconds. */
export function ms(name: string): number {
  const value = curve(name);
  return parseFloat(value) * (value.endsWith("ms") ? 1 : 1000);
}
