import { useRef } from "react";
import { useVisibleNotes } from "../../core/hooks";
import { useStore } from "../../core/store";
import { viewOf } from "../actions";
import { scopeKey } from "../scopes";
import { Cards } from "./Cards";
import { EmptyBoard } from "./EmptyBoard";
import { ListView } from "./ListView";
import { ScopeLine } from "./ScopeLine";
import { SelectionBar } from "./SelectionBar";
import { TopBar } from "./TopBar";
import "./board.css";

/** The vault's notes as a board of cards or as a list, for the scope in force. */
export function Board() {
  const live = useVisibleNotes();
  const scope = useStore((s) => s.scope);
  const view = useStore((s) => viewOf(s.settings.views, s.scope));
  const sort = useStore((s) => s.settings.sort);
  // while a note is open the board behind it stands still: nothing moves while a person types
  const open = useStore((s) => s.active !== null);
  const still = useRef(live);
  if (!open) still.current = live;
  const notes = still.current;
  // a new scope or order is a new hand: the cards are dealt again
  const key = `${scopeKey(scope)}/${sort}`;

  return (
    <div className="board">
      <TopBar />
      <ScopeLine count={notes.length} />
      {scope.kind === "templates" && (
        <p className="scope-hint">
          A template is a note to make other notes from. In it, <code>{"{{date}}"}</code>, <code>{"{{time}}"}</code>, <code>{"{{weekday}}"}</code> and{" "}
          <code>{"{{title}}"}</code> are filled in when the note is made.
        </p>
      )}
      {notes.length === 0 ? <EmptyBoard key={key} /> : view === "board" ? <Cards key={key} notes={notes} /> : <ListView key={key} notes={notes} />}
      <SelectionBar />
    </div>
  );
}
