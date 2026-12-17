// node scripts/shots.mjs <out dir> <steps> : opens the app (a debug build, macOS) on shots.html,
// lets its driver walk the steps, and captures the app's own window at every `shot:<name>`.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const [outArg, steps] = process.argv.slice(2);
if (!outArg || !steps) {
  console.error("usage: node scripts/shots.mjs <out dir> '<step>|<step>|…'");
  process.exit(2);
}
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (/\.(ready|txt)$/.test(f)) rmSync(join(out, f));

const mac = JSON.parse(readFileSync(new URL("../src-tauri/tauri.macos.conf.json", import.meta.url)));
const url = `shots.html?out=${encodeURIComponent(out)}&steps=${encodeURIComponent(steps)}`;
const windows = mac.app.windows.map((w) => (w.label === "main" ? { ...w, url } : w));
const config = { app: { windows }, build: { beforeDevCommand: "pnpm exec vite --bypass-lock" } };
const app = spawn("pnpm", ["exec", "tauri", "dev", "--no-watch", "--config", JSON.stringify(config)], {
  stdio: "ignore",
  detached: true,
  // a debug build takes paths under this folder without the person picking them
  env: { ...process.env, WNOTES_DEV_GRANT: out },
});
const stop = () => {
  try {
    process.kill(-app.pid, "SIGTERM");
  } catch {}
};

// the id of the app's own window, so nothing else on the screen is captured
const windowId = () => {
  const script = `ObjC.import('CoreGraphics');
    const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)));
    const w = list.find((w) => w.kCGWindowOwnerName === 'wnotes' && w.kCGWindowLayer === 0 && w.kCGWindowBounds.Width > 300);
    w ? String(w.kCGWindowNumber) : ''`;
  return execFileSync("osascript", ["-l", "JavaScript", "-e", script], { encoding: "utf8" }).trim();
};

const taken = new Set();
const deadline = Date.now() + 10 * 60_000;
const timer = setInterval(() => {
  for (const f of readdirSync(out)) {
    if (!f.endsWith(".ready") || taken.has(f)) continue;
    taken.add(f);
    const id = windowId();
    if (id) execFileSync("screencapture", ["-x", "-o", "-l", id, join(out, f.replace(/\.ready$/, ".png"))]);
    rmSync(join(out, f));
    console.log(`captured ${f.replace(/\.ready$/, "")}`);
  }
  const failed = existsSync(join(out, "failed.txt"));
  if (failed) console.error(readFileSync(join(out, "failed.txt"), "utf8"));
  if (app.exitCode !== null || failed || Date.now() > deadline) {
    clearInterval(timer);
    stop();
    process.exit(failed ? 1 : 0);
  }
}, 100);
