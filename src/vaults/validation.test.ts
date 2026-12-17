import { describe, expect, it } from "vitest";
import { MAX_NAME, MIN_PASSWORD, nameError, passwordError } from "./validation";

describe("nameError", () => {
  it("requires a non-blank name", () => {
    expect(nameError("")).not.toBeNull();
    expect(nameError("   ")).not.toBeNull();
    expect(nameError(" Work ")).toBeNull();
  });

  it("caps the length in characters, not UTF-16 units", () => {
    expect(nameError("x".repeat(MAX_NAME))).toBeNull();
    expect(nameError("x".repeat(MAX_NAME + 1))).not.toBeNull();
    expect(nameError("🔒".repeat(MAX_NAME))).toBeNull();
  });
});

describe("passwordError", () => {
  it("counts down to the minimum", () => {
    expect(passwordError("abc", "")).toBe(`${MIN_PASSWORD - 3} more characters to go.`);
  });

  it("asks for the confirmation, then checks it", () => {
    expect(passwordError("long password", "")).toBe("Type it again to confirm.");
    expect(passwordError("long password", "long passwor")).toBe("The passwords do not match.");
    expect(passwordError("long password", "long password")).toBeNull();
  });
});
