import type { Backend } from "./backend";
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_VAULT_SETTINGS,
  type AppSettings,
  type Attachment,
  type Changes,
  type CoreError,
  type Folder,
  type Hue,
  type Id,
  type Note,
  type Opened,
  type VaultEntry,
  type VaultSettings,
  type VaultState,
  type VersionMeta,
} from "./types";

/**
 * The core's stand-in for a plain browser and for tests: the same surface, kept in memory,
 * with sample vaults. Nothing is encrypted and nothing is written anywhere. The password of
 * its protected vaults is `SAMPLE_PASSWORD`.
 */
export const SAMPLE_PASSWORD = "open sesame";
export const SAMPLE_RECOVERY_KEY = "7K3M-9QX2-HTPV-4BND-W8RC-J6FZ";

const fail = (code: CoreError["code"], message: string): CoreError => ({ code, message });
const uid = () => crypto.randomUUID();
const copy = <T>(value: T): T => structuredClone(value);

interface Revision {
  rev: string;
  at: number;
  note: Note;
}

interface Stored {
  entry: VaultEntry;
  password: string | null;
  recoveryKey: string | null;
  notes: Map<Id, Note>;
  folders: Map<Id, Folder>;
  attachments: Map<Id, { meta: Attachment; url: string }>;
  settings: VaultSettings;
  history: Map<Id, Revision[]>;
}

const DAY = 86_400_000;

function note(over: Partial<Note> & Pick<Note, "title" | "body">, now: number): Note {
  return {
    id: uid(),
    folder: null,
    icon: null,
    color: null,
    pinned: false,
    archived: false,
    template: false,
    daily: null,
    created: now,
    updated: now,
    deleted: null,
    ...over,
  };
}

/** The notes of the design prototype, in the app's own Markdown. */
export function sampleStudio(now: number): { notes: Map<Id, Note>; folders: Map<Id, Folder> } {
  const f = (name: string, color: Hue | null, parent: Id | null, order: number): Folder => ({
    id: uid(),
    name,
    parent,
    order,
    icon: null,
    color,
  });
  const projects = f("Projects", "coral", null, 0);
  const atlas = f("Atlas", "coral", projects.id, 0);
  const website = f("Website", "orchid", projects.id, 1);
  const meetings = f("Meetings", "mint", null, 1);
  const reading = f("Reading", "sky", null, 2);
  const ideas = f("Ideas", "amber", null, 3);
  const today = new Date(now);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const inDays = (n: number) => iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n));

  const notes = [
    note(
      {
        title: "Atlas 2.0 release plan",
        folder: atlas.id,
        pinned: true,
        updated: now - 40 * 60_000,
        created: now - 9 * DAY,
        body: [
          "Ship the new sync engine behind a flag, then widen it in three steps. Nothing ships on a Friday. #release #atlas",
          "",
          "## Before the rollout",
          "",
          "- [x] Freeze the API surface",
          "- [x] Migrate the staging data",
          `- [ ] Write the rollback runbook @due(${inDays(1)})`,
          `- [ ] Dry run with the support team @due(${inDays(3)} 10:00)`,
          "",
          "## Rollout",
          "",
          "```sh",
          "atlas deploy --env production --flag sync-v2=10%",
          "atlas watch errors --threshold 0.5% --for 5m",
          "```",
          "",
          "> [!decision] Decision",
          "> The rollout pauses on its own if the error rate stays above 0.5% for five minutes.",
          "",
          "If it goes wrong, follow the [[Rollback runbook]].",
        ].join("\n"),
      },
      now,
    ),
    note(
      {
        title: "Weekly sync · Dec 14",
        folder: meetings.id,
        updated: now - DAY,
        created: now - 3 * DAY,
        body: [
          "Attendees: Ana, Marco, Priya. #release",
          "",
          "## Decisions",
          "",
          "- Launch moves to January 12.",
          "- Support gets the dry run a week before.",
          "",
          "## Actions",
          "",
          "- [ ] Marco: draft the announcement",
          "- [x] Priya: staging data migrated",
          "",
          "See the [[Atlas 2.0 release plan]].",
        ].join("\n"),
      },
      now,
    ),
    note(
      {
        title: "Rollback runbook",
        folder: atlas.id,
        updated: now - DAY - 3_600_000,
        created: now - 5 * DAY,
        body: [
          "Who to call, what to switch off, in what order. #release",
          "",
          "1. Set the flag `sync-v2` to 0%.",
          "2. Confirm the queue drains.",
          "3. Tell support in #atlas-launch.",
          "4. Open the incident note.",
          "",
          "Back to the [[Atlas 2.0 release plan]].",
        ].join("\n"),
      },
      now,
    ),
    note(
      {
        title: "Reading list",
        folder: reading.id,
        updated: now - 5 * DAY,
        created: now - 40 * DAY,
        body: [
          "#research",
          "",
          "- [x] Crafting Interpreters",
          "- [ ] The Rust Book, chapters 4 to 10",
          "- [ ] Thinking in Systems",
          "- [ ] A Philosophy of Software Design",
          "- [ ] The Design of Everyday Things",
        ].join("\n"),
      },
      now,
    ),
    note(
      {
        title: "Rust ownership, in my words",
        folder: ideas.id,
        updated: now - 8 * DAY,
        created: now - 8 * DAY,
        body: [
          "A value has one owner. When the owner goes out of scope, the value is dropped. #research",
          "",
          "```rust",
          "let a = String::from(\"note\");",
          "let b = a; // a is moved: only b owns the text now",
          "```",
          "",
          "Borrowing lends it without giving it away: many readers, or one writer.",
        ].join("\n"),
      },
      now,
    ),
    note(
      {
        title: "Quotes worth keeping",
        folder: reading.id,
        updated: now - 15 * DAY,
        created: now - 60 * DAY,
        body: "> Make it work, make it right, make it fast.\n\nKent Beck. #someday",
      },
      now,
    ),
    note(
      {
        title: "Garden plan for spring",
        folder: ideas.id,
        updated: now - 20 * DAY,
        created: now - 20 * DAY,
        body: "Tomatoes on the south wall, herbs by the door. #someday\n\n- [ ] Order seeds\n- [ ] Fix the hose",
      },
      now,
    ),
    note(
      {
        title: "Website copy, second pass",
        folder: website.id,
        updated: now - 27 * DAY,
        created: now - 30 * DAY,
        body: "Shorter hero. One promise, one button. #design\n\n| Section | State |\n| --- | --- |\n| Hero | rewritten |\n| Pricing | waiting |",
      },
      now,
    ),
    note(
      {
        title: "Meeting notes",
        template: true,
        updated: now - 50 * DAY,
        created: now - 50 * DAY,
        body: "Attendees: \n\n## Decisions\n\n- \n\n## Actions\n\n- [ ] ",
      },
      now,
    ),
    note(
      {
        title: "Old launch checklist",
        folder: atlas.id,
        deleted: now - 2 * DAY,
        updated: now - 12 * DAY,
        created: now - 90 * DAY,
        body: "- [x] Everything here shipped.",
      },
      now,
    ),
  ];
  return {
    notes: new Map(notes.map((n) => [n.id, n])),
    folders: new Map([projects, atlas, website, meetings, reading, ideas].map((x) => [x.id, x])),
  };
}

function stored(
  name: string,
  color: Hue,
  password: string | null,
  now: number,
  seed?: Pick<Stored, "notes" | "folders">,
): Stored {
  const id = uid();
  return {
    entry: {
      id,
      name,
      color,
      icon: null,
      protected: password !== null,
      created: now - 200 * DAY,
      status: "ok",
      path: `/sample/vaults/${id}`,
      external: false,
    },
    password,
    recoveryKey: password ? SAMPLE_RECOVERY_KEY : null,
    notes: seed?.notes ?? new Map(),
    folders: seed?.folders ?? new Map(),
    attachments: new Map(),
    settings: copy(DEFAULT_VAULT_SETTINGS),
    history: new Map(),
  };
}

export interface MemoryOptions {
  /** Start with no vault at all. */
  empty?: boolean;
  /** Milliseconds each call takes; unlocking takes five times as long. */
  latency?: number;
  now?: () => number;
}

/** A backend in memory, with a `remote` method that plays another computer's changes. */
export function memory(options: MemoryOptions = {}): Backend & { remote(changes: Partial<Changes>): void } {
  const now = options.now ?? Date.now;
  const latency = options.latency ?? 60;
  const wait = (ms = latency) => (ms ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve());

  const vaults = new Map<Id, Stored>();
  if (!options.empty) {
    for (const v of [
      stored("Personal", "mint", null, now()),
      stored("Studio", "coral", SAMPLE_PASSWORD, now(), sampleStudio(now())),
      stored("Journal", "orchid", SAMPLE_PASSWORD, now()),
    ]) {
      vaults.set(v.entry.id, v);
    }
  }
  let open: Stored | null = null;
  let settings: AppSettings = copy(DEFAULT_APP_SETTINGS);
  let failed = 0;
  let revision = 0;
  const changed = new Set<(c: Changes) => void>();
  const captured = new Set<(text: string) => void>();

  const state = (v: Stored): VaultState => ({
    notes: copy([...v.notes.values()]),
    folders: copy([...v.folders.values()]),
    attachments: copy([...v.attachments.values()].map((a) => a.meta)),
    settings: copy(v.settings),
  });
  const opened = (v: Stored, recoveryKey: string | null = null): Opened => ({
    entry: copy(v.entry),
    state: state(v),
    recoveryKey,
    warnings: [],
  });
  const need = (): Stored => {
    if (!open) throw fail("not-open", "No vault is open.");
    return open;
  };
  const find = (id: Id): Stored => {
    const v = vaults.get(id);
    if (!v) throw fail("missing", "That vault is not on this computer.");
    return v;
  };
  const checkNew = (password: string) => {
    if ([...password].length < 8) throw fail("invalid", "The password must be at least 8 characters.");
  };
  const checkName = (name: string, except?: Id): string => {
    const trimmed = name.trim();
    if (!trimmed) throw fail("invalid", "The vault needs a name.");
    if ([...trimmed].length > 60) throw fail("invalid", "The name can be at most 60 characters.");
    const taken = [...vaults.values()].some(
      (v) => v.entry.id !== except && v.entry.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (taken) throw fail("invalid", "A vault with that name already exists.");
    return trimmed;
  };
  const wrong = (): never => {
    failed += 1;
    throw failed >= 5
      ? { ...fail("too-many-attempts", "Too many attempts. Wait 30 s."), wait: 30 }
      : fail("wrong-password", "Incorrect password.");
  };

  return {
    platform: "browser",

    async listVaults() {
      await wait();
      return [...vaults.values()].map((v) => copy(v.entry)).sort((a, b) => a.name.localeCompare(b.name));
    },

    async createVault({ name, password, color, icon, dir }) {
      await wait();
      const clean = checkName(name);
      if (password !== null) checkNew(password);
      const v = stored(clean, color, password, now());
      v.entry.icon = icon;
      v.entry.created = now();
      if (dir) {
        v.entry.path = `${dir}/${clean}`;
        v.entry.external = true;
      }
      vaults.set(v.entry.id, v);
      open = v;
      return opened(v, v.recoveryKey);
    },

    async openVault(id, password) {
      open = null;
      const v = find(id);
      await wait(v.password ? latency * 5 : latency);
      if (v.password !== null && password !== v.password) wrong();
      failed = 0;
      open = v;
      return opened(v);
    },

    async openWithRecoveryKey(id, recoveryKey, newPassword) {
      open = null;
      const v = find(id);
      await wait(latency * 5);
      const tidy = (k: string) => k.replace(/[^0-9a-z]/gi, "").toUpperCase();
      if (!v.recoveryKey || tidy(recoveryKey) !== tidy(v.recoveryKey)) wrong();
      checkNew(newPassword);
      failed = 0;
      v.password = newPassword;
      open = v;
      return opened(v, v.recoveryKey);
    },

    async closeVault() {
      await wait();
      open = null;
    },

    async describeVault(id, patch) {
      await wait();
      const v = find(id);
      if (patch.name !== undefined) v.entry.name = checkName(patch.name, id);
      if (patch.color !== undefined) v.entry.color = patch.color;
      if (patch.icon !== undefined) v.entry.icon = patch.icon;
      return copy(v.entry);
    },

    async setPassword(current, next) {
      const v = need();
      await wait(latency * 3);
      if (v.password !== null && current !== v.password) wrong();
      if (next !== null) checkNew(next);
      const added = v.password === null && next !== null;
      v.password = next;
      v.entry.protected = next !== null;
      v.recoveryKey = next === null ? null : (v.recoveryKey ?? SAMPLE_RECOVERY_KEY);
      return { entry: copy(v.entry), recoveryKey: added ? v.recoveryKey : null };
    },

    async newRecoveryKey(password) {
      const v = need();
      await wait(latency * 3);
      if (v.password === null) throw fail("invalid", "A vault without a password has no recovery key.");
      if (password !== v.password) wrong();
      v.recoveryKey = SAMPLE_RECOVERY_KEY.split("-").reverse().join("-");
      return v.recoveryKey;
    },

    async addVault(dir) {
      await wait();
      const v = stored(dir.split("/").filter(Boolean).pop() ?? "Vault", "sky", null, now());
      v.entry.path = dir;
      v.entry.external = true;
      vaults.set(v.entry.id, v);
      return copy(v.entry);
    },

    async moveVault(id, dir) {
      await wait();
      const v = find(id);
      v.entry.path = `${dir}/${v.entry.name}`;
      v.entry.external = true;
      return copy(v.entry);
    },

    async forgetVault(id) {
      await wait();
      if (open?.entry.id === id) open = null;
      vaults.delete(id);
    },

    async deleteVault(id) {
      await wait();
      if (open?.entry.id === id) open = null;
      vaults.delete(id);
    },

    async putNotes(notes) {
      const v = need();
      await wait();
      const revs: Record<Id, string> = {};
      for (const n of notes) {
        const before = v.notes.get(n.id);
        if (before && (before.body !== n.body || before.title !== n.title)) {
          const list = v.history.get(n.id) ?? [];
          // as the core does: revisions closer than ten minutes to a kept one are not history
          if (!list.length || before.updated - list[0].at >= 600_000) {
            list.unshift({ rev: `${list.length + 1}.sample`, at: before.updated, note: copy(before) });
            v.history.set(n.id, list);
          }
        }
        revision += 1;
        const saved = { ...copy(n), rev: `${revision}-sample` };
        v.notes.set(n.id, saved);
        revs[n.id] = saved.rev;
      }
      return { revs, conflicts: [] };
    },

    async putFolders(folders) {
      const v = need();
      await wait();
      for (const f of folders) v.folders.set(f.id, copy(f));
    },

    async removeFolders(ids) {
      const v = need();
      await wait();
      for (const id of ids) v.folders.delete(id);
    },

    async purgeNotes(ids) {
      const v = need();
      await wait();
      for (const id of ids) {
        v.notes.delete(id);
        v.history.delete(id);
      }
    },

    async putSettings(next) {
      need().settings = copy(next);
      await wait();
    },

    async listVersions(noteId) {
      const v = need();
      await wait();
      return (v.history.get(noteId) ?? []).map<VersionMeta>((r) => ({
        rev: r.rev,
        at: r.at,
        device: "This computer",
        title: r.note.title,
        size: [...r.note.body].length,
      }));
    },

    async readVersion(noteId, rev) {
      const v = need();
      await wait();
      const found = (v.history.get(noteId) ?? []).find((r) => r.rev === rev);
      if (!found) throw fail("missing", "That version is no longer kept.");
      return copy(found.note);
    },

    async addAttachment(name, mime, bytes) {
      const v = need();
      await wait();
      if (bytes.byteLength > 50 * 1024 * 1024) throw fail("invalid", "Attachments can be at most 50 MB.");
      const meta: Attachment = { id: uid(), name, mime, size: bytes.byteLength, created: now() };
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
      v.attachments.set(meta.id, { meta, url });
      return copy(meta);
    },

    attachmentUrl(id) {
      return open?.attachments.get(id)?.url ?? "";
    },

    async getSettings() {
      await wait();
      return copy(settings);
    },

    async setSettings(patch) {
      settings = { ...settings, ...copy(patch) };
      await wait();
      return copy(settings);
    },

    async backupNow() {
      const v = need();
      await wait();
      return { id: `${v.entry.id}/${now()}`, vault: v.entry.id, vaultName: v.entry.name, at: now(), size: 48_000 };
    },

    async listBackups() {
      await wait();
      return [...vaults.values()].map((v) => ({
        id: `${v.entry.id}/sample`,
        vault: v.entry.id,
        vaultName: v.entry.name,
        at: now() - DAY,
        size: 48_000,
      }));
    },

    async restoreBackup(id) {
      await wait();
      const v = find(id.split("/")[0]);
      if (open === v) throw fail("invalid", "Close the vault before restoring a backup of it.");
      return copy(v.entry);
    },

    async pickFolder() {
      return "/sample/folder";
    },
    async pickFile(_title, extensions) {
      return `/sample/file.${extensions[0] ?? "md"}`;
    },
    async pickSave(_title, name) {
      return `/sample/${name}`;
    },

    async readImport(_path, kind) {
      need();
      await wait();
      return {
        kind,
        files: [
          { path: "Imported/Trip to Lisbon.md", text: "# Trip to Lisbon\n\n- [ ] Book the train\n\nSee [[Packing list]]. #travel" },
          { path: "Imported/Packing list.md", text: "- [ ] Passport\n- [ ] Charger" },
        ],
        assets: [],
      };
    },

    async writeExport() {
      await wait();
    },
    async writeShared() {
      await wait();
    },
    async readShared(_path, password) {
      need();
      await wait();
      if (password !== SAMPLE_PASSWORD) throw fail("wrong-password", "Incorrect password.");
      return [note({ title: "A shared note", body: "Sent to you, encrypted." }, now())];
    },

    async aiModels() {
      await wait();
      return ["sample-model"];
    },

    async aiChat(_model, messages, onToken) {
      const asked = messages[messages.length - 1]?.content ?? "";
      const answer = `This is the stand-in model. You asked about ${[...asked].length} characters of text; the real answer comes from the model running on your computer.`;
      for (const word of answer.split(" ")) {
        await wait(Math.min(latency, 30));
        onToken(`${word} `);
      }
      return answer;
    },

    async aiStop() {},
    async notify() {},
    async openExternal(url) {
      window.open(url, "_blank", "noopener");
    },
    async setContentProtected() {},
    async checkUpdate() {
      return null;
    },
    async installUpdate() {},

    onChanged(listener) {
      changed.add(listener);
      return () => changed.delete(listener);
    },
    onCapture(listener) {
      captured.add(listener);
      return () => captured.delete(listener);
    },
    onClosed: () => () => {},
    onDescribed: () => () => {},
    onQuitRequested: () => () => {},
    async quit() {},

    remote(changes) {
      const full: Changes = {
        notes: [],
        folders: [],
        attachments: [],
        settings: null,
        purgedNotes: [],
        removedFolders: [],
        warnings: [],
        ...copy(changes),
      };
      if (open) {
        for (const n of full.notes) open.notes.set(n.id, n);
        for (const f of full.folders) open.folders.set(f.id, f);
        for (const id of full.purgedNotes) open.notes.delete(id);
        for (const id of full.removedFolders) open.folders.delete(id);
      }
      changed.forEach((l) => l(copy(full)));
    },
  };
}
