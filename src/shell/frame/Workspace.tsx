import { AnimatePresence } from "motion/react";
import { EyeOff } from "lucide-react";
import { useEffect, type Ref } from "react";
import { useStore } from "../../core/store";
import { usePrivacyScreen } from "../../core/hooks";
import { useReminders } from "../../core/reminders";
import { CalendarScreen } from "../../features/calendar";
import { MapScreen } from "../../features/map";
import { TasksScreen } from "../../features/tasks";
import { Assistant } from "../assistant/Assistant";
import { Board } from "../board/Board";
import { useLayout } from "../layout";
import { Sheet } from "../note/Sheet";
import { Palette } from "../palette/Palette";
import { ui, useUi } from "../ui";
import { AutoLock } from "./AutoLock";
import { Dock } from "./Dock";
import { LookPopover } from "./LookPopover";
import { Drag } from "./Drag";
import { Navigator } from "./Navigator";
import { useRemoteToast } from "./remote";
import { SaveBar } from "./SaveBar";
import { WorkspaceDialogs } from "./WorkspaceDialogs";
import "./frame.css";

/** The open vault: the dock, the board, and the note's sheet over them. */
export function Workspace({ ref }: { ref: Ref<HTMLDivElement> }) {
  const screen = useStore((s) => s.screen);
  const open = useStore((s) => s.active !== null);
  const focus = useStore((s) => s.focus && s.active !== null);
  const leaving = useUi((s) => s.leaving);
  const layout = useLayout();
  const hidden = usePrivacyScreen();
  useReminders();
  useRemoteToast();

  // the vault closed, by hand or by itself: nothing of it stays on screen for the next one
  useEffect(
    () => () => {
      const { dialog } = useUi.getState();
      const own = dialog?.kind === "settings" || dialog?.kind === "delete-folder" || dialog?.kind === "quit";
      ui({ palette: null, paletteTab: false, sheetNote: null, renaming: null, closeBlocked: false, leaving: false, dialog: own ? null : dialog, sheetView: "note", sheetBoard: false, assistant: false, shortcuts: false, look: null });
    },
    [],
  );

  return (
    <div ref={ref} className={`workspace ${open ? "open" : ""} ${focus ? "focus" : ""} ${leaving ? "leaving" : ""}`}>
      <Drag>
        <div className="shell" inert={open || undefined}>
          <Dock />
          <AnimatePresence initial={false}>{layout.navigator && <Navigator key="navigator" width={layout.navigatorWidth} />}</AnimatePresence>
          <main className="main">
            <div className="main-in">
              {screen === "notes" ? <Board /> : screen === "tasks" ? <TasksScreen /> : screen === "calendar" ? <CalendarScreen /> : <MapScreen />}
            </div>
          </main>
        </div>
      </Drag>
      <Sheet />
      <Palette />
      <SaveBar />
      <Assistant />
      <AutoLock />
      {/* the window is not in front and the person asked for privacy: at once on, a short fade off */}
      <div className={`privacy ${hidden ? "on" : ""}`} aria-hidden={!hidden}>
        <p>
          <EyeOff />
          Hidden while WNotes is not in front
        </p>
      </div>
      <WorkspaceDialogs />
      <LookPopover />
    </div>
  );
}
