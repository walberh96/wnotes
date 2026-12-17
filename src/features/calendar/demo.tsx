/** A development page: the calendar alone on the sample vault, to be driven in a browser
 *  without the rest of the app (calendar-demo.html). `?vault=Journal` opens the vault that has
 *  no daily note yet; `?view=mini` shows the side panel's month instead of the screen. */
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
import type { Hue, Id } from "../../core/types";
import { Button } from "../../ui/Button";
import { Menu } from "../../ui/Menu";
import { motionConfig } from "../../ui/motion";
import { Tooltips } from "../../ui/Tooltip";
import { CalendarScreen, MiniMonth } from "./index";
import { addDays } from "./month";

const query = new URLSearchParams(location.search);

/** Daily notes on a dozen days of this month and the last, tasks due across the month, and a
 *  template for the day's note: all made through the store, as a person's own would be. */
function seed() {
  const s = useStore.getState();
  const today = dayOf(Date.now());
  const day = (offset: number) => addDays(today, offset);
  const at = (offset: number, hour: number) => new Date(`${day(offset)}T${String(hour).padStart(2, "0")}:10:00`).getTime();
  const journal = s.createFolder("Journal", null, "sky");

  /** A day's note, written that morning. */
  const daily = (offset: number, lines: string[], where: { folder?: Id | null; color?: Hue } = {}) =>
    s.createNote({
      title: new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(at(offset, 12)),
      daily: day(offset),
      folder: journal,
      body: lines.join("\n"),
      created: at(offset, 8),
      updated: at(offset, 9),
      ...where,
    });

  // five days in a row up to yesterday: a streak that today's note would carry on
  daily(-1, ["Dry run prep went well. Priya found the stale flag in staging before anyone else did.", "", `- [ ] Send the dry run agenda @due(${today} 09:30)`, `- [x] Book the big room @due(${day(-1)})`]);
  daily(-2, ["Long walk at lunch. The rollback runbook finally reads like something a tired person could follow."], { color: "rose" });
  daily(-3, ["Pairing with Marco on the announcement.", "", `- [ ] Reply to the support team's questions @due(${day(-3)})`, `- [x] Review Marco's first draft @due(${day(-3)} 15:00)`]);
  daily(-4, ["Quiet day. Cleared the inbox and wrote down what the error budget really is."]);
  daily(-5, ["Kickoff for the staged rollout: three steps, nothing on a Friday."], { folder: null });
  // then scattered days, back into last month
  daily(-7, ["Reading day: two chapters of the Rust book, notes in the reading list."]);
  daily(-8, ["Half a day lost to the staging database. Wrote it up so it does not happen twice.", "", `- [x] Write the staging postmortem @due(${day(-8)})`]);
  daily(-10, ["Planning the month with Ana."], { folder: null });
  daily(-13, ["First frost. Moved the herbs inside."], { color: "mint" });
  daily(-20, ["Sketches for the website's second pass."]);
  daily(-24, ["Offsite with the whole team: what we want Atlas to be next year."]);
  daily(-27, ["Travel day."], { folder: null });
  daily(-16, ["Started the release plan."]);

  // tasks due across the month, in the notes they belong to
  const note = (title: string) => Object.values(useStore.getState().notes).find((n) => n.title === title && n.deleted === null);
  const add = (title: string, after: string, lines: string[]) => {
    const n = note(title);
    if (n) s.updateNote(n.id, { body: n.body.replace(after, [after, ...lines].join("\n")), updated: n.updated });
  };
  add("Atlas 2.0 release plan", "- [x] Migrate the staging data", [
    `- [ ] Confirm the on-call rota @due(${day(-6)})`,
    `- [/] Review the error budget with Priya @due(${today} 23:30)`,
    `- [x] Freeze the changelog @due(${today})`,
    `- [ ] Widen the flag to 50% @due(${day(5)} 11:00)`,
    `- [ ] Widen the flag to everyone @due(${day(8)})`,
    `- [ ] Write the launch retrospective @due(${day(12)})`,
  ]);
  add("Weekly sync · Dec 14", "- [ ] Marco: draft the announcement", [
    `- [ ] Ana: send the notes of the sync to support @due(${today} 16:00)`,
    `- [x] Book next week's sync @due(${day(-2)} 09:00)`,
    `- [ ] Agenda for the next sync @due(${day(5)})`,
    `- [/] Collect questions from support @due(${day(5)} 15:30)`,
  ]);
  add("Garden plan for spring", "- [ ] Order seeds", [`- [ ] Sharpen the secateurs @due(${day(-9)})`, `- [ ] Cover the beds before the frost @due(${day(2)})`]);
  add("Reading list", "- [ ] Thinking in Systems", [`- [ ] Return the library books @due(${day(4)})`]);

  s.createNote({
    title: "Daily note",
    template: true,
    body: "## Today\n\n- [ ] The one thing that matters\n\n## Notes\n\n## Tomorrow\n",
    created: at(-40, 10),
    updated: at(-40, 10),
  });

  // making a note opens it: the page starts on the calendar, with nothing open
  [...useStore.getState().tabs].forEach((id) => useStore.getState().closeNote(id));
}

async function start() {
  const s = useStore.getState();
  await s.boot();
  const name = query.get("vault") ?? "Studio";
  const vault = useStore.getState().vaults.find((v) => v.name === name);
  if (!vault) throw new Error(`No sample vault named ${name}`);
  await s.openVault(vault.id, vault.protected ? SAMPLE_PASSWORD : null);
  document.documentElement.dataset.vaultHue = vault.color;
  if (name === "Studio") seed();
}

function Demo() {
  const open = useStore((s) => s.status === "open");
  // the shell would open the note's sheet: here a line says which, and gives the way back
  const active = useStore((s) => (s.active ? s.notes[s.active] : null));
  if (!open) return null;
  return (
    <MotionConfig {...motionConfig}>
      {query.get("view") === "mini" ? (
        <div className="demo-side">
          <MiniMonth />
        </div>
      ) : (
        <div className="demo-frame">
          <CalendarScreen />
        </div>
      )}
      {active && (
        <div className="demo-opened" role="status">
          <span>
            The shell would open <b>{active.title || "Untitled"}</b>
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
