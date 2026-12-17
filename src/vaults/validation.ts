/** Mirrors the backend rules so forms can say what is wrong before a round
 *  trip. The backend still validates, and alone checks name uniqueness. */

export const MIN_PASSWORD = 8;
export const MAX_NAME = 60;

/** Code points, like Rust's `chars().count()`. */
const length = (s: string) => [...s].length;

export function nameError(name: string): string | null {
  const n = name.trim();
  if (!n) return "The vault needs a name.";
  if (length(n) > MAX_NAME) return `The name can be at most ${MAX_NAME} characters.`;
  return null;
}

export function passwordError(password: string, confirm: string): string | null {
  const len = length(password);
  if (len < MIN_PASSWORD) return `${MIN_PASSWORD - len} more characters to go.`;
  if (!confirm) return "Type it again to confirm.";
  if (confirm !== password) return "The passwords do not match.";
  return null;
}
