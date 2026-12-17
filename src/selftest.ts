/**
 * The real core, driven from inside the app's window: what no unit test can show (the commands
 * through Tauri's IPC, the attachment scheme, the content policy). `pnpm selftest` opens the app
 * on this page with a folder in the address, and reads the report this writes there. It only
 * runs in a debug build, whose vaults live in WNotes-dev, apart from the real ones.
 */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { tauri as core } from "./core/tauri";
import type { Folder, Note } from "./core/types";

const out = decodeURIComponent(location.hash.slice(1));
const results: { step: string; ok: boolean; detail: string }[] = [];
const log = document.getElementById("log")!;

async function step(name: string, run: () => Promise<unknown>) {
  try {
    const detail = await run();
    results.push({ step: name, ok: true, detail: detail === undefined ? "" : String(detail) });
  } catch (e) {
    results.push({ step: name, ok: false, detail: e instanceof Error ? e.message : JSON.stringify(e) });
  }
  log.textContent = results.map((r) => `${r.ok ? "ok  " : "FAIL"} ${r.step} ${r.detail}`).join("\n");
}

function expect(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

const fails = async (code: string, run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (e) {
    if ((e as { code?: string }).code === "too-many-attempts" && code !== "too-many-attempts") throw e;
    expect((e as { code?: string }).code === code, `expected ${code}, got ${JSON.stringify(e)}`);
    return code;
  }
  throw new Error(`expected ${code}, but it succeeded`);
};

/** Runs it again after the wait the core imposes once a wrong password was tried. */
async function patient<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      const err = e as { code?: string; wait?: number };
      if (err.code !== "too-many-attempts" || attempt >= 6) throw e;
      await new Promise((r) => setTimeout(r, (err.wait ?? 1) * 1000 + 200));
    }
  }
}

// a 1 × 1 PNG
const PIXEL = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

const loads = (url: string) =>
  new Promise<number>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth);
    img.onerror = () => reject(new Error(`the image did not load from ${url}`));
    img.src = url;
  });

const note = (title: string, body: string, folder: string | null): Note => ({
  id: crypto.randomUUID(), folder, title, body, icon: null, color: null, pinned: false, archived: false,
  template: false, daily: null, created: Date.now(), updated: Date.now(), deleted: null,
});

async function main() {
  const name = `Selftest ${Date.now()}`;
  const password = "selftest password";
  const folder: Folder = { id: crypto.randomUUID(), name: "Inbox", parent: null, order: 0, icon: null, color: "sky" };
  const plan = note("Plan", "Ship it. #release\n- [ ] one\n- [x] two\nSee [[Runbook]].", folder.id);
  const runbook = note("Runbook", "1. Stop.\n2. Think.", null);
  let id = "";
  let recoveryKey = "";
  let attachment = "";

  await step("platform", async () => core.platform);
  await step("settings read and written", async () => {
    const before = await core.getSettings();
    const after = await core.setSettings({ editorSize: before.editorSize });
    expect(after.editorSize === before.editorSize && typeof after.autoLockMinutes === "number", "settings lost a field");
    return `editorSize ${after.editorSize}`;
  });
  await step("create a protected vault", async () => {
    const opened = await core.createVault({ name, password, color: "sky", icon: null, dir: null });
    id = opened.entry.id;
    recoveryKey = opened.recoveryKey ?? "";
    expect(opened.entry.protected, "not protected");
    expect(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){5}$/.test(recoveryKey), `recovery key looks wrong: ${recoveryKey.length} chars`);
    return "with a recovery key";
  });
  await step("write folders and notes, and each note gets its revision", async () => {
    await core.putFolders([folder]);
    const saved = await core.putNotes([plan, runbook]);
    expect(!!saved.revs[plan.id] && !!saved.revs[runbook.id], `revisions: ${JSON.stringify(saved.revs)}`);
    plan.rev = saved.revs[plan.id];
  });
  await step("a folder the person did not pick is refused", () =>
    fails("invalid", () => core.writeExport("/private/tmp/wnotes-never-picked", [{ path: "x.md", text: "x" }])));
  await step("an attachment is stored and loads through its URL", async () => {
    const meta = await core.addAttachment("pixel.png", "image/png", PIXEL);
    attachment = meta.id;
    expect(meta.size === PIXEL.byteLength, `size ${meta.size}`);
    const url = core.attachmentUrl(meta.id);
    expect((await loads(url)) === 1, "wrong image");
    return url.replace(meta.id, "<id>");
  });
  await step("edit a note and list its versions", async () => {
    await core.putNotes([{ ...plan, body: `${plan.body}\nMore.`, updated: Date.now() + 700_000 }]);
    return `${(await core.listVersions(plan.id)).length} kept`;
  });
  await step("export text and an attachment", async () => {
    await core.writeExport(out, [
      { path: "export/Inbox/Plan.md", text: `${plan.body}\n\n![pixel](attachments/pixel.png)` },
      { path: "export/Inbox/attachments/pixel.png", attachment },
    ]);
  });
  await step("an export that climbs out of its folder is refused", () =>
    fails("invalid", () => core.writeExport(out, [{ path: "../escape.md", text: "x" }])));
  await step("read that export back as an import", async () => {
    const source = await core.readImport(`${out}/export`, "markdown");
    expect(source.files.some((f) => f.path === "Inbox/Plan.md"), `files: ${source.files.map((f) => f.path)}`);
    expect(source.assets.some((a) => a.attachment.mime === "image/png"), "the image did not come as an asset");
    return `${source.files.length} file, ${source.assets.length} asset`;
  });
  await step("share a note in an encrypted file and read it back", async () => {
    await core.writeShared(`${out}/shared.wnote`, "shared password", [plan]);
    await fails("wrong-password", () => core.readShared(`${out}/shared.wnote`, "not the password"));
    const notes = await patient(() => core.readShared(`${out}/shared.wnote`, "shared password"));
    expect(notes.length === 1 && notes[0].title === "Plan" && notes[0].id !== plan.id, "the shared note came back wrong");
  });
  await step("back the vault up", async () => {
    const made = await core.backupNow();
    expect((await core.listBackups()).some((b) => b.id === made.id), "the backup is not listed");
    return `${made.size} bytes`;
  });
  await step("another computer's changes can be listened for", async () => {
    core.onChanged(() => {})();
  });
  await step("close, and a wrong password is refused", async () => {
    await core.closeVault();
    return patient(() => fails("wrong-password", () => core.openVault(id, "not the password")));
  });
  await step("the right password opens it with everything intact", async () => {
    const opened = await patient(() => core.openVault(id, password));
    const titles = opened.state.notes.map((n) => n.title).sort().join(", ");
    expect(titles === "Plan, Runbook", `notes: ${titles}`);
    expect(opened.state.folders.length === 1 && opened.state.attachments.length >= 1, "folders or attachments lost");
    expect(opened.state.notes.find((n) => n.title === "Plan")!.body.endsWith("More."), "the edit was lost");
    return titles;
  });
  await step("the recovery key opens it and sets a new password", async () => {
    await core.closeVault();
    const opened = await core.openWithRecoveryKey(id, recoveryKey, "a new selftest password");
    expect(!!opened.recoveryKey && opened.recoveryKey !== recoveryKey, "no new recovery key");
    await core.closeVault();
    await fails("wrong-password", () => core.openVault(id, password));
    await patient(() => core.openVault(id, "a new selftest password"));
  });
  await step("remove the password, and it opens without one", async () => {
    const { entry } = await core.setPassword("a new selftest password", null);
    expect(!entry.protected, "still protected");
    await core.closeVault();
    const opened = await core.openVault(id, null);
    expect(opened.state.notes.length === 2, "notes lost when the password was removed");
  });
  await step("the local model answers or says it is not there", async () => {
    try {
      return `models: ${(await core.aiModels()).join(", ") || "none"}`;
    } catch (e) {
      expect((e as { code?: string }).code === "unavailable", JSON.stringify(e));
      return "unavailable (no model server running)";
    }
  });
  await step("keep the window out of captures, and back", async () => {
    await core.setContentProtected(true);
    await core.setContentProtected(false);
  });
  await step("delete the vault", async () => {
    await core.closeVault();
    await core.deleteVault(id);
    expect(!(await core.listVaults()).some((v) => v.id === id), "still listed");
  });

  const failed = results.filter((r) => !r.ok).length;
  await core
    .writeExport(out, [{ path: "report.json", text: JSON.stringify({ failed, results }, null, 1) }])
    .catch((e) => (log.textContent += `\nCould not write the report: ${JSON.stringify(e)}`));
  await getCurrentWindow().destroy();
}

void main();
