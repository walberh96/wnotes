// node scripts/look.mjs <url> <out.png> [webkit|chromium] [width] [height] [wait ms]
// One screenshot of a page of the dev server, in the engine asked for, with the page's errors.
import { chromium, webkit } from "playwright-core";

const [url, out, engine = "webkit", w = "1280", h = "800", wait = "1500"] = process.argv.slice(2);
const browser = await (engine === "webkit" ? webkit : chromium).launch();
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(+wait);
await page.screenshot({ path: out });
console.log(JSON.stringify({ engine, title: await page.title(), errors: errors.slice(0, 8) }));
await browser.close();
