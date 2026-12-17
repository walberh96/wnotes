/** What a new password must be, said once for every form that sets one. */
export function passwordProblem(password: string, again: string): string | null {
  if ([...password].length < 8) return "The password needs at least 8 characters.";
  if (password !== again) return "The two passwords are not the same.";
  return null;
}
