import { passwordProblem } from "./rules";

describe("a new password", () => {
  it("needs eight characters, counted as a person counts them", () => {
    expect(passwordProblem("short", "short")).toMatch(/8 characters/);
    expect(passwordProblem("1234567", "1234567")).toMatch(/8 characters/);
    expect(passwordProblem("ñandúes!", "ñandúes!")).toBeNull();
    expect(passwordProblem("😀😀😀😀😀😀😀", "😀😀😀😀😀😀😀")).toMatch(/8 characters/);
  });

  it("must be typed the same twice", () => {
    expect(passwordProblem("open sesame", "open sesame!")).toMatch(/not the same/);
    expect(passwordProblem("open sesame", "open sesame")).toBeNull();
  });
});
