import { Plus } from "lucide-react";
import { excerptOf } from "../../core/markdown";
import { parsed, progressOf } from "../../core/select";
import { useStore } from "../../core/store";
import type { Hue, Note } from "../../core/types";
import { Button } from "../../ui/Button";
import { ProgressRing } from "../../ui/ProgressRing";
import "./panel.css";

interface Props {
  day: string;
  note: Note | null;
  hue: Hue | null;
}

/** The selected day's note as a card in its hue, with the way in; or, when the day has none,
 *  the offer to start it and what it would be made from. */
export function DailyCard({ day, note, hue }: Props) {
  const folder = useStore((s) => (note?.folder ? s.folders[note.folder]?.name : undefined));
  // as `openDaily` reads it: the note the setting names, whatever became of it
  const template = useStore((s) => (s.settings.dailyTemplate ? s.notes[s.settings.dailyTemplate] : undefined));
  const open = () => useStore.getState().openDaily(day);

  if (!note) {
    return (
      <div className="cal-daily cal-daily-none">
        <p>No note for this day.</p>
        <Button icon={Plus} onClick={open}>
          Start this day's note
        </Button>
        <span className="cal-daily-from">{template ? `From the template “${template.title.trim() || "Untitled"}”` : "A blank note"}</span>
      </div>
    );
  }

  const { done, total } = progressOf(parsed(note).tasks);
  const words = excerptOf(note.body, 320);
  return (
    <article className="cal-daily" data-hue={hue ?? "none"}>
      <span className="cal-daily-nb">
        <i className="dot" />
        <span className="clip">{folder ?? "Daily note"}</span>
      </span>
      <h3 className={note.title.trim() ? undefined : "untitled"}>{note.title.trim() || "Untitled"}</h3>
      <p className={words ? undefined : "untitled"}>{words || "Nothing written yet."}</p>
      <footer>
        {total > 0 ? <ProgressRing done={done} total={total} long /> : <span />}
        <Button variant="primary" size="sm" onClick={open}>
          Open
        </Button>
      </footer>
    </article>
  );
}
