import { AnimatePresence } from "motion/react";
import { useEffect, type Ref } from "react";
import { useStore } from "../../core/store";
import { Board } from "../board/Board";
import { useLayout } from "../layout";
import { Sheet } from "../note/Sheet";
import { Palette } from "../palette/Palette";
import { ui, useUi } from "../ui";
import { AutoLock } from "./AutoLock";
import { ComingSoon } from "./ComingSoon";
import { Dock } from "./Dock";
import { Drag } from "./Drag";
import { Navigator } from "./Navigator";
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

  // the vault closed, by hand or by itself: nothing of it stays on screen for the next one
  useEffect(
    () => () => {
      const { dialog } = useUi.getState();
      const own = dialog?.kind === "settings" || dialog?.kind === "delete-folder" || dialog?.kind === "quit";
      ui({ palette: null, paletteTab: false, sheetNote: null, renaming: null, closeBlocked: false, leaving: false, dialog: own ? null : dialog });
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
            <div className="main-in">{screen === "notes" ? <Board /> : <ComingSoon screen={screen} />}</div>
          </main>
        </div>
      </Drag>
      <Sheet />
      <Palette />
      <SaveBar />
      <AutoLock />
      <WorkspaceDialogs />
    </div>
  );
}
