import { isCaptureWindow } from "./where";

describe("which window is the quick capture", () => {
  it("is the window named capture, inside the app", () => {
    expect(isCaptureWindow(true, "capture", "")).toBe(true);
    expect(isCaptureWindow(true, "capture", "#capture")).toBe(true);
  });

  it("is never the main window, whatever its address says", () => {
    expect(isCaptureWindow(true, "main", "#capture")).toBe(false);
    expect(isCaptureWindow(true, "main", "")).toBe(false);
    expect(isCaptureWindow(true, null, "#capture")).toBe(false);
  });

  it("follows the address in a plain browser, for development", () => {
    expect(isCaptureWindow(false, null, "#capture")).toBe(true);
    expect(isCaptureWindow(false, null, "")).toBe(false);
    expect(isCaptureWindow(false, null, "#other")).toBe(false);
  });
});
