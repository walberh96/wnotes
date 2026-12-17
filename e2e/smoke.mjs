// pnpm e2e: builds the UI, serves that build, and walks the app as a person would, in Chromium
// and in WebKit (the engine of the app's window on macOS and Linux), on the in-browser stand-in.
// It fails on a broken step and on any page or console error.
import { execFileSync, spawn } from "node:child_process";
import { chromium, webkit } from "playwright-core";

const PORT = 4173;
const BASE = `http://localhost:${PORT}/`;
const PASSWORD = "open sesame"; // the stand-in's sample vaults

execFileSync("pnpm", ["exec", "vite", "build"], { stdio: "inherit" });
// its own process group: stopping pnpm alone would leave the server it started running
const server = spawn("pnpm", ["exec", "vite", "preview", "--port", String(PORT), "--strictPort"], {
  stdio: "ignore",
  detached: true,
});
const stop = () => {
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {}
};
process.on("exit", stop);

async function ready() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(BASE)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("the preview server did not start");
}

async function walk(engine, launcher) {
  const browser = await launcher.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  const steps = [];
  const step = async (name, run) => {
    await run();
    steps.push(name);
  };
  const see = (text) => page.getByText(text, { exact: false }).first().waitFor({ state: "visible", timeout: 8000 });
  const password = page.locator('input[type="password"]');
  const dock = (name) => page.getByRole("navigation").getByRole("button", { name, exact: true }).click();

  try {
    await page.goto(BASE);
    await step("the vaults are listed", () => see("Open a vault"));
    await step("a wrong password is refused", async () => {
      await page.getByText("Studio", { exact: true }).first().click();
      await password.fill("not the password");
      await page.keyboard.press("Enter");
      await see("Incorrect password");
    });
    await step("the right password opens the vault", async () => {
      // the field is closed while it shakes: wait for it rather than type into nothing
      await password.fill(PASSWORD);
      await page.keyboard.press("Enter");
      await see("Atlas 2.0 release plan");
    });
    await step("a card opens its note, and typing is saved", async () => {
      await page.getByText("Atlas 2.0 release plan").first().click();
      const text = page.locator(".cm-content").first();
      await text.waitFor({ state: "visible", timeout: 8000 });
      await text.click();
      await page.keyboard.press(`${mod}+End`);
      await page.keyboard.type(" Written by the smoke test.");
      await see("Saved");
      await page.keyboard.press("Escape");
    });
    await step("the palette finds a note and opens it", async () => {
      await page.keyboard.press(`${mod}+k`);
      await page.keyboard.type("roll");
      await see("Rollback runbook");
      await page.keyboard.press("Enter");
      await page.locator(".cm-content").first().waitFor({ state: "visible", timeout: 8000 });
      await page.keyboard.press("Escape");
    });
    await step("the tasks, calendar and map screens open", async () => {
      await dock("Tasks");
      await see("Write the rollback runbook");
      await dock("Calendar");
      await see(new Intl.DateTimeFormat("en", { month: "long" }).format(new Date()));
      await dock("Map");
      await page.getByPlaceholder("Find a note").waitFor({ state: "visible", timeout: 8000 });
      await dock("Board");
    });
    await step("settings open and close", async () => {
      await dock("Settings");
      await see("Lock and privacy");
      await page.keyboard.press("Escape");
    });
    await step("locking returns to the vaults", async () => {
      await dock("Lock vault");
      await see("Open a vault");
    });
  } catch (e) {
    errors.push(`after "${steps.at(-1) ?? "start"}": ${e.message.split("\n")[0]}`);
  }
  await browser.close();
  console.log(`${engine}: ${steps.length} steps${errors.length ? `, FAILED\n  ${errors.join("\n  ")}` : ", no errors"}`);
  return errors.length === 0;
}

await ready();
const ok = [await walk("chromium", chromium), await walk("webkit", webkit)].every(Boolean);
stop();
process.exit(ok ? 0 : 1);
