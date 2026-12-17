import { CalendarDays, ListChecks, Waypoints } from "lucide-react";
import { useStore, type Screen } from "../../core/store";
import { Button } from "../../ui/Button";
import "./frame.css";

const WHAT = {
  tasks: { icon: ListChecks, title: "Tasks", text: "Every task of every note in one place, by due date." },
  calendar: { icon: CalendarDays, title: "Calendar", text: "Daily notes and due tasks on a month." },
  map: { icon: Waypoints, title: "Map", text: "Your notes and the links between them." },
};

/** A screen that is not built yet: it says so quietly and shows the way back. */
export function ComingSoon({ screen }: { screen: Exclude<Screen, "notes"> }) {
  const { icon: Icon, title, text } = WHAT[screen];
  return (
    <div className="soon">
      <span className="soon-icon">
        <Icon />
      </span>
      <h2>{title}</h2>
      <p>{text}</p>
      <p className="soon-note">Coming in this version.</p>
      <Button onClick={() => useStore.getState().setScreen("notes")}>Back to the board</Button>
    </div>
  );
}
