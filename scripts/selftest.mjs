// pnpm selftest: opens the app (a debug build) on its self-test page, waits for the report the
// page writes, prints it, and exits 1 if a step failed. The window shows for a few seconds.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = mkdtempSync(join(tmpdir(), "wnotes-selftest-"));
const base = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url)));
const file = { darwin: "macos", win32: "windows" }[process.platform] ?? "linux";
const system = JSON.parse(readFileSync(new URL(`../src-tauri/tauri.${file}.conf.json`, import.meta.url)));
// the main window as this system has it, opened on the self-test page instead of the app
const windows = (system.app?.windows ?? base.app.windows).map((w) =>
  w.label === "main" ? { ...w, url: `selftest.html#${encodeURIComponent(out)}` } : w,
);

// --bypass-lock: Vite refuses a second dev server of one project, and one may be running
const config = { app: { windows }, build: { beforeDevCommand: "pnpm exec vite --bypass-lock" } };
const app = spawn("pnpm", ["exec", "tauri", "dev", "--no-watch", "--config", JSON.stringify(config)], {
  stdio: ["ignore", "inherit", "inherit"],
  detached: true,
  // the core takes a path from the page only when the person picked it; a debug build also
  // takes what is under this folder
  env: { ...process.env, WNOTES_DEV_GRANT: out },
});
const stop = () => {
  try {
    process.kill(-app.pid, "SIGTERM");
  } catch {}
};

const report = join(out, "report.json");
const deadline = Date.now() + 8 * 60_000; // a first build takes minutes
const timer = setInterval(() => {
  if (existsSync(report)) {
    clearInterval(timer);
    const { failed, results } = JSON.parse(readFileSync(report, "utf8"));
    for (const r of results) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.step}${r.detail ? `: ${r.detail}` : ""}`);
    console.log(failed ? `\n${failed} of ${results.length} steps failed` : `\nall ${results.length} steps passed`);
    setTimeout(() => {
      stop();
      process.exit(failed ? 1 : 0);
    }, 1500);
  } else if (Date.now() > deadline || app.exitCode !== null) {
    clearInterval(timer);
    console.error(app.exitCode !== null ? "The app exited without writing its report." : "The self-test timed out.");
    stop();
    process.exit(1);
  }
}, 500);
