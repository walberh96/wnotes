import { Trash2 } from "lucide-react";
import { useStore } from "../../core/store";
import { Button } from "../../ui/Button";
import { Enter } from "../../ui/Enter";
import { useArrival } from "../frame/arrival";
import { scopeTitle } from "../scopes";
import { SORTS } from "./TopBar";
import "./board.css";

/** Under the top bar: what the board is showing, how many, and in which order. */
export function ScopeLine({ count }: { count: number }) {
  const scope = useStore((s) => s.scope);
  const folders = useStore((s) => s.folders);
  const sort = useStore((s) => s.settings.sort);
  const delay = useArrival();
  const trash = scope.kind === "trash";
  const empty = () => {
    const s = useStore.getState();
    s.purgeNotes(Object.values(s.notes).filter((n) => n.deleted !== null).map((n) => n.id));
  };
  return (
    <Enter y={-6} order={7} delay={delay} className="blabel eyebrow">
      <span className="clip">
        <b>{scopeTitle(scope, folders)}</b>
        <i>·</i>
        {count === 1 ? "1 note" : `${count} notes`}
        {trash && count > 0 && <em>Deleted for good after 30 days</em>}
      </span>
      {trash ? (
        count > 0 && (
          <Button size="sm" variant="danger" icon={Trash2} onClick={empty}>
            Empty the trash
          </Button>
        )
      ) : (
        <span>{SORTS.find((s) => s.sort === sort)?.label ?? "By hand"}</span>
      )}
    </Enter>
  );
}
