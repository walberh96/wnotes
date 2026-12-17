/**
 * Walks the real app through steps given in the address, so `pnpm shots` can capture the app's
 * own window in each state. Development only: `shots.html` loads it beside the app.
 *
 *   shots.html?out=<folder>&steps=<step>|<step>|…
 *
 *   seed                 make the sample vaults in this debug build's folder, once
 *   click:<text>         click the element showing exactly that text (or `css=<selector>`)
 *   type:<text>          type into the focused field
 *   key:<Mod+k|Enter|…>  press a key on the focused element
 *   do:<action>:<json>   call a store action with arguments
 *   wait:<ms>
 *   shot:<name>          ask for a capture of the window, and give it time to be taken
 *   quit                 close the window
 */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { SAMPLE_PASSWORD, sampleStudio } from "../core/memory";
import { useStore } from "../core/store";
import { tauri as core } from "../core/tauri";

const params = new URLSearchParams(location.search);
const out = params.get("out") ?? "";
const steps = (params.get("steps") ?? "").split("|").filter(Boolean);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Safe to run again: a vault that exists is kept, and Studio gets its notes only when empty. */
async function seed() {
  const have = new Set((await core.listVaults()).map((v) => v.name));
  if (!have.has("Personal")) {
    await core.createVault({ name: "Personal", password: null, color: "mint", icon: null, dir: null });
    await core.closeVault();
  }
  if (!have.has("Journal")) {
    await core.createVault({ name: "Journal", password: SAMPLE_PASSWORD, color: "orchid", icon: null, dir: null });
    await core.closeVault();
  }
  if (!have.has("Studio")) {
    await core.createVault({ name: "Studio", password: SAMPLE_PASSWORD, color: "coral", icon: null, dir: null });
    await core.closeVault();
  }
  const studio = (await core.listVaults()).find((v) => v.name === "Studio")!;
  const opened = await core.openVault(studio.id, SAMPLE_PASSWORD);
  if (!opened.state.notes.length) {
    const sample = sampleStudio(Date.now());
    await core.putFolders([...sample.folders.values()]);
    await core.putNotes([...sample.notes.values()]);
  }
  await core.closeVault();
  await core.setSettings({ lastVault: null });
  await useStore.getState().refreshVaults();
}

function find(target: string): HTMLElement {
  if (target.startsWith("css=")) {
    const el = document.querySelector<HTMLElement>(target.slice(4));
    if (!el) throw new Error(`nothing matches ${target}`);
    return el;
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (n.textContent?.trim() === target && el && el.getClientRects().length) return el;
  }
  throw new Error(`no element shows "${target}"`);
}

function press(combo: string) {
  const parts = combo.split("+");
  const key = parts.pop()!;
  const mac = navigator.userAgent.includes("Mac");
  const mod = parts.includes("Mod");
  const init: KeyboardEventInit = {
    key,
    code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
    bubbles: true,
    cancelable: true,
    metaKey: parts.includes("Meta") || (mod && mac),
    ctrlKey: parts.includes("Ctrl") || (mod && !mac),
    shiftKey: parts.includes("Shift"),
    altKey: parts.includes("Alt"),
  };
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(new KeyboardEvent("keydown", init));
  target.dispatchEvent(new KeyboardEvent("keyup", init));
}

/** React only hears a value set through the element's own setter. */
function type(text: string) {
  const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
  if (!el || !("value" in el)) throw new Error("no field has the focus");
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, el.value + text);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function run() {
  await sleep(1200); // the app boots first
  for (const step of steps) {
    const [name, ...rest] = step.split(":");
    const arg = rest.join(":");
    try {
      if (name === "seed") await seed();
      else if (name === "click") find(arg).click();
      else if (name === "type") type(arg);
      else if (name === "key") press(arg);
      else if (name === "wait") await sleep(Number(arg));
      else if (name === "do") {
        const at = arg.indexOf(":");
        const action = at < 0 ? arg : arg.slice(0, at);
        const args = at < 0 ? [] : (JSON.parse(arg.slice(at + 1)) as unknown[]);
        await (useStore.getState() as unknown as Record<string, (...a: unknown[]) => unknown>)[action](...args);
      } else if (name === "shot") {
        await core.writeExport(out, [{ path: `${arg}.ready`, text: "" }]);
        await sleep(900);
      } else if (name === "quit") await getCurrentWindow().destroy();
      else throw new Error(`unknown step ${name}`);
    } catch (e) {
      await core.writeExport(out, [{ path: "failed.txt", text: `${step}: ${e instanceof Error ? e.message : JSON.stringify(e)}` }]).catch(() => {});
    }
    await sleep(120);
  }
}

if (out && steps.length) void run();
