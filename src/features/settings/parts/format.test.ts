import { bytes, count, listed } from "./format";

describe("words for numbers", () => {
  it("counts one and many", () => {
    expect(count(1, "note")).toBe("1 note");
    expect(count(0, "note")).toBe("0 notes");
    expect(count(2, "copy", "copies")).toBe("2 copies");
  });

  it("says a size as a file manager does", () => {
    expect(bytes(0)).toBe("0 B");
    expect(bytes(820)).toBe("820 B");
    expect(bytes(48_000)).toBe("48 KB");
    expect(bytes(1_240_000)).toBe("1.2 MB");
    expect(bytes(2_000_000)).toBe("2 MB");
    expect(bytes(999_900)).toBe("1 MB");
    expect(bytes(3_400_000_000)).toBe("3.4 GB");
  });

  it("joins a list with a last and", () => {
    expect(listed([])).toBe("");
    expect(listed(["a"])).toBe("a");
    expect(listed(["a", "b"])).toBe("a and b");
    expect(listed(["a", "b", "c"])).toBe("a, b and c");
  });
});
