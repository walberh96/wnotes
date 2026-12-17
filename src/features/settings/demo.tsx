/**
 * A development page: the settings alone, over a stand-in for the window, on the core's
 * stand-in with the vault "Studio" open (settings-demo.html). In the address:
 *   ?section=backups     the section to open on
 *   ?platform=macos      how shortcuts are shown (⌘ instead of Ctrl)
 *   ?closed              start with the sheet closed
 * A check script drives the core's stand-in through `window.__demo`: `cancel` makes every
 * dialog answer as if it was closed, `aiDown` makes the model server silent, `fail.<method>`
 * makes that method refuse with the message given, `answer.<method>` makes it answer with the
 * value given, `calls` is what was asked of it, and `go(section)` opens the sheet on a section
 * as the shell would.
 */
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/onest";
import "../../ui/tokens.css";
import "../../ui/base.css";

import { MotionConfig } from "motion/react";
import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { setBackend, type Backend } from "../../core/backend";
import { memory, SAMPLE_PASSWORD } from "../../core/memory";
import { alive, hueOf, parsed } from "../../core/select";
import { useStore } from "../../core/store";
import type { CoreError } from "../../core/types";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Menu } from "../../ui/Menu";
import { motionConfig } from "../../ui/motion";
import { Toasts } from "../../ui/Toast";
import { Tooltips } from "../../ui/Tooltip";
import { Settings, ShortcutSheet, useShortcutSheetKey, type SectionId } from "./index";

const query = new URLSearchParams(location.search);

const knobs = {
  cancel: false,
  aiDown: false,
  fail: {} as Record<string, string>,
  answer: {} as Record<string, unknown>,
  calls: [] as { name: string; args: unknown[] }[],
  go: (_section: SectionId) => {},
};

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/;
const refuse = (code: CoreError["code"], message: string) => Promise.reject<never>({ code, message } satisfies CoreError);

/** The core's stand-in with what it lacks to try every path: dialogs that are cancelled,
 *  methods that fail, a model server that is silent, and the core's own refusal of a model
 *  address that is not this computer. */
function standIn(real: Backend): Backend {
  return new Proxy(real, {
    get(target, name, receiver) {
      const value: unknown = Reflect.get(target, name, receiver);
      if (typeof value !== "function" || typeof name !== "string") return value;
      return (...args: unknown[]) => {
        knobs.calls.push({ name, args });
        if (knobs.fail[name]) return refuse("io", knobs.fail[name]);
        if (name in knobs.answer) return Promise.resolve(knobs.answer[name]);
        if (knobs.cancel && name.startsWith("pick")) return Promise.resolve(null);
        if (name === "aiModels" || name === "aiChat") {
          return target.getSettings().then((s) => {
            if (!LOCAL.test(s.aiEndpoint.trim())) {
              return refuse(
                "invalid",
                "Notes are only sent to a model on this computer: the model's address must be http://localhost, http://127.0.0.1 or http://[::1].",
              );
            }
            if (knobs.aiDown) return refuse("unavailable", "The model server did not answer. Is Ollama running?");
            return value.apply(target, args) as unknown;
          });
        }
        return value.apply(target, args) as unknown;
      };
    },
  });
}

async function openStudio() {
  const s = useStore.getState();
  const vault = s.vaults.find((v) => v.name === "Studio") ?? s.vaults[0];
  if (vault) await s.openVault(vault.id, vault.protected ? SAMPLE_PASSWORD : null);
}

async function start() {
  setBackend(standIn(memory()));
  await useStore.getState().boot();
  await openStudio();
  const platform = query.get("platform");
  if (platform) useStore.setState({ platform: platform as Backend["platform"] });
}

/** What the shell does when a recovery key is made: it shows it once. Here, a plain dialog. */
function RecoveryKey() {
  const key = useStore((s) => s.recoveryKey);
  return (
    <Dialog
      open={key !== null}
      onClose={() => {}}
      title="The shell shows the recovery key"
      persistent
      footer={
        <Button variant="primary" onClick={() => useStore.getState().dismissRecoveryKey()} data-autofocus>
          Done
        </Button>
      }
    >
      <p>
        In the app this is the shell's own dialog. The key: <code data-testid="recovery-key">{key}</code>
      </p>
    </Dialog>
  );
}

function Demo() {
  const vault = useStore((s) => (s.status === "open" ? s.current : null));
  const notes = useStore((s) => s.notes);
  const folders = useStore((s) => s.folders);
  const scope = useStore((s) => s.scope);
  const selected = useStore((s) => s.selected);
  const active = useStore((s) => (s.active ? s.notes[s.active] : null));
  const [settings, setSettings] = useState(!query.has("closed"));
  // the section the shell would ask for: a check script changes it with `__demo.go("backups")`
  const [asked, setAsked] = useState(query.get("section") as SectionId | null);
  useEffect(() => {
    knobs.go = (section) => {
      setAsked(section);
      setSettings(true);
    };
  }, []);
  const [sheet, setSheet] = useState(false);
  const closeSettings = useCallback(() => setSettings(false), []);
  useShortcutSheetKey(useCallback(() => setSheet(true), []));

  // color is identity: the sheet takes the open vault's hue, as the shell gives it to the window
  useEffect(() => {
    if (vault) document.documentElement.dataset.vaultHue = vault.color;
  }, [vault]);

  const shown = Object.values(notes)
    .filter(alive)
    .sort((a, b) => b.updated - a.updated)
    .slice(0, 8);
  const pick = (id: string) => useStore.getState().select(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <MotionConfig {...motionConfig}>
      <div className="demo-frame">
        <div className="demo-bar">{vault?.name ?? "WNotes"}</div>
        <div className="demo-board">
          <div className="demo-top">
            <h1>{vault ? vault.name : "No vault is open"}</h1>
            {!vault && <Button onClick={() => void openStudio()}>Open Studio again</Button>}
            <Button onClick={() => setSheet(true)} keys="Shift+?">
              Shortcuts
            </Button>
            <Button variant="primary" onClick={() => setSettings(true)}>
              Settings
            </Button>
          </div>
          <p className="demo-state" data-testid="demo-state">
            On screen: {scope.kind === "folder" ? `the notebook “${folders[scope.id]?.name}”` : scope.kind} · selected: {selected.length} · open note:{" "}
            {active ? active.title : "none"}. Click a card to select it.
          </p>
          <div className="demo-cards">
            {shown.map((note) => (
              <button
                key={note.id}
                type="button"
                className="demo-card"
                data-hue={hueOf(note, Object.values(folders)) ?? "none"}
                aria-pressed={selected.includes(note.id)}
                onClick={() => pick(note.id)}
              >
                <b>{note.title}</b>
                <span>{parsed(note).excerpt}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <Settings open={settings} onClose={closeSettings} section={asked ?? undefined} />
      <ShortcutSheet open={sheet} onClose={() => setSheet(false)} />
      <RecoveryKey />
      <Menu />
      <Tooltips />
      <Toasts />
    </MotionConfig>
  );
}

// the store and the stand-in's knobs are at hand, to look at and to drive from a check script
Object.assign(window, { __wn: useStore, __demo: knobs });

void start().then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Demo />
    </StrictMode>,
  ),
);
