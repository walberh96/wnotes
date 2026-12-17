/** A development page: the Tasks screen alone on the sample vault, to be driven in a browser
 *  without the rest of the app (tasks-demo.html). `?vault=Journal` opens the empty vault;
 *  `?board=<a note's title>` shows that note's own board. */
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/onest";
import "../../ui/tokens.css";
import "../../ui/base.css";

import { MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SAMPLE_PASSWORD } from "../../core/memory";
import { dayOf } from "../../core/select";
import { useStore } from "../../core/store";
import { Button } from "../../ui/Button";
import { Menu } from "../../ui/Menu";
import { motionConfig } from "../../ui/motion";
import { Tooltips } from "../../ui/Tooltip";
import { shiftDay } from "./due";
import { TaskBoard, TasksScreen } from "./index";

const query = new URLSearchParams(location.search);

/** More tasks than the sample vault has, so that every state shows. */
function seed() {
  const s = useStore.getState();
  const today = dayOf(Date.now());
  const note = (title: string) => Object.values(useStore.getState().notes).find((n) => n.title === title && n.deleted === null);
  const add = (title: string, after: string, lines: string[]) => {
    const n = note(title);
    if (n) s.updateNote(n.id, { body: n.body.replace(after, [after, ...lines].join("\n")), updated: n.updated });
  };
  add("Atlas 2.0 release plan", `- [ ] Dry run with the support team @due(${shiftDay(today, 3)} 10:00)`, [
    "    - [ ] Book the big room",
    "    - [/] Send the agenda to support",
    `    - [ ] Print the runbook @due(${shiftDay(today, 2)})`,
    `- [ ] Confirm the on-call rota @due(${shiftDay(today, -2)})`,
    `- [/] Review the error budget with Priya @due(${today} 23:30)`,
  ]);
  add("Weekly sync · Dec 14", "- [ ] Marco: draft the announcement", [
    `- [ ] Ana: write up what we decided about the staged rollout, the pause rule and who is on call during each step, then send it to the whole team and to support before Friday so that nobody is surprised when the flag moves @due(${today})`,
    `- [x] Book next week's sync @due(${shiftDay(today, -1)} 09:00)`,
  ]);
  add("Garden plan for spring", "- [ ] Order seeds", [`- [ ] Sharpen the secateurs @due(${shiftDay(today, -9)})`]);
  add("Reading list", "- [ ] Thinking in Systems", [`- [/] Designing Data-Intensive Applications, part two @due(${shiftDay(today, 12)})`]);
}

async function start() {
  const s = useStore.getState();
  await s.boot();
  const name = query.get("vault") ?? "Studio";
  const vault = useStore.getState().vaults.find((v) => v.name === name);
  if (!vault) throw new Error(`No sample vault named ${name}`);
  await s.openVault(vault.id, vault.protected ? SAMPLE_PASSWORD : null);
  document.documentElement.dataset.vaultHue = vault.color;
  seed();
}

function Demo() {
  const open = useStore((s) => s.status === "open");
  const notes = useStore((s) => s.notes);
  // the shell would open the note's sheet: here a line says which, and gives the way back
  const active = useStore((s) => (s.active ? s.notes[s.active] : null));
  const board = query.get("board");
  const one = board ? Object.values(notes).find((n) => n.title === board) : null;
  if (!open) return null;
  return (
    <MotionConfig {...motionConfig}>
      <div className="demo-frame">
        {board ? (
          <div className="demo-sheet" data-hue="coral">
            <h1>{one?.title ?? `No note titled ${board}`}</h1>
            {one && <TaskBoard noteId={one.id} />}
          </div>
        ) : (
          <TasksScreen />
        )}
      </div>
      {active && (
        <div className="demo-opened" role="status">
          <span>
            The shell would open <b>{active.title}</b>
          </span>
          <Button size="sm" onClick={() => useStore.getState().showBoard()}>
            Back
          </Button>
        </div>
      )}
      <Menu />
      <Tooltips />
    </MotionConfig>
  );
}

// the store is at hand, to look at and to drive from a check script
(window as unknown as { __wn: typeof useStore }).__wn = useStore;

void start().then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Demo />
    </StrictMode>,
  ),
);
