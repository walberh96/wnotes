import { Hash, Plus } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useFolders, useNotes, useTags } from "../../core/hooks";
import { buildTree, countByFolder, inScope } from "../../core/select";
import { MiniMonth } from "../../features/calendar";
import { useStore } from "../../core/store";
import { IconButton } from "../../ui/IconButton";
import { spring } from "../../ui/motion";
import { NAVIGATOR_MAX, NAVIGATOR_MIN, setLayout } from "../layout";
import { sameScope, SCOPES } from "../scopes";
import { ROOT } from "./Drag";
import { useDrag } from "./dragState";
import { FolderRow } from "./FolderRow";
import { newFolder } from "./folderMenu";
import "./navigator.css";

const clamp = (w: number) => Math.max(NAVIGATOR_MIN, Math.min(NAVIGATOR_MAX, Math.round(w)));

/** The panel between the dock and the board: the scopes, the notebooks as a tree, the tags.
 *  Its edge is dragged to resize it; its width is remembered. */
export function Navigator({ width }: { width: number }) {
  const notes = useNotes();
  const folders = useFolders();
  const tags = useTags();
  const scope = useStore((s) => s.scope);
  const stored = useStore((s) => s.app.layout);
  const dragging = useDrag((s) => s.drag?.kind ?? null);
  const overRoot = useDrag((s) => s.over === ROOT);
  // while its edge is dragged the width follows the pointer; it is saved when let go
  const [live, setLive] = useState<number | null>(null);
  const from = useRef({ x: 0, w: 0 });
  const go = useStore.getState().setScope;

  const tree = useMemo(() => buildTree(folders), [folders]);
  const counts = useMemo(() => countByFolder(notes, folders), [notes, folders]);
  const scopeCounts = useMemo(() => SCOPES.map((s) => notes.filter((n) => inScope(n, s.scope, folders)).length), [notes, folders]);
  const folded = useMemo(() => new Set(folders.filter((f) => stored[`folded:${f.id}`] === true).map((f) => f.id)), [folders, stored]);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = { x: e.clientX, w: width };
    setLive(width);
  };
  const move = (e: PointerEvent) => live !== null && setLive(clamp(from.current.w + e.clientX - from.current.x));
  const up = () => {
    if (live !== null && live !== width) setLayout({ navigatorWidth: live });
    setLive(null);
  };
  const resizeKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 16 : e.key === "ArrowLeft" ? -16 : 0;
    if (!step) return;
    e.preventDefault();
    setLayout({ navigatorWidth: clamp(width + step) });
  };

  // the arrows walk the rows, as in any list
  const walk = (e: KeyboardEvent<HTMLElement>) => {
    if (e.altKey || (e.key !== "ArrowDown" && e.key !== "ArrowUp") || !(e.target as Element).matches(".nav-row")) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(".nav-row")];
    const next = rows[rows.indexOf(e.target as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  const w = live ?? width;
  return (
    <motion.aside
      className="nav"
      aria-label="Navigator"
      initial={{ width: 0, opacity: 0 }}
      animate={{ width: w, opacity: 1 }}
      exit={{ width: 0, opacity: 0 }}
      transition={live === null ? spring.soft : { duration: 0 }}
    >
      <nav className="nav-in" style={{ width: w }} onKeyDown={walk}>
        <ul className="nav-list">
          {SCOPES.map((s, i) => {
            const Icon = s.icon;
            const on = sameScope(scope, s.scope);
            return (
              <li key={s.scope.kind}>
                <button type="button" className={`nav-row ${on ? "on" : ""}`} aria-current={on ? "page" : undefined} onClick={() => go(s.scope)}>
                  <Icon />
                  <span className="clip nav-label">{s.label}</span>
                  <span className="nav-count">{scopeCounts[i]}</span>
                </button>
                {s.scope.kind === "daily" && (
                  <div className="nav-month">
                    <MiniMonth />
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <div className="nav-head">
          <span className="eyebrow">Notebooks</span>
          <IconButton icon={Plus} label="New notebook" size="sm" onClick={() => newFolder(null)} />
        </div>
        {tree.length === 0 ? (
          <p className="nav-none">No notebooks yet. A notebook groups notes and gives them its color.</p>
        ) : (
          <ul className="nav-list" role="tree" aria-label="Notebooks">
            {tree.map((node) => (
              <FolderRow key={node.id} node={node} depth={0} counts={counts} folded={folded} />
            ))}
          </ul>
        )}
        <div data-drop={ROOT} className={`nav-root ${dragging ? "armed" : ""} ${overRoot ? "over" : ""}`}>
          {dragging === "folder" ? "Drop here for the top level" : dragging === "note" ? "Drop here for no notebook" : ""}
        </div>

        {tags.length > 0 && (
          <>
            <div className="nav-head">
              <span className="eyebrow">Tags</span>
            </div>
            <ul className="nav-list">
              {tags.map(([tag, n]) => {
                const on = scope.kind === "tag" && scope.tag.toLowerCase() === tag.toLowerCase();
                return (
                  <li key={tag}>
                    <button type="button" className={`nav-row ${on ? "on" : ""}`} aria-current={on ? "page" : undefined} onClick={() => go({ kind: "tag", tag })}>
                      <Hash />
                      <span className="clip nav-label" title={tag}>
                        {tag}
                      </span>
                      <span className="nav-count">{n}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </nav>
      <div
        className={`nav-edge ${live !== null ? "live" : ""}`}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the navigator"
        aria-valuenow={w}
        aria-valuemin={NAVIGATOR_MIN}
        aria-valuemax={NAVIGATOR_MAX}
        tabIndex={0}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={resizeKey}
      />
    </motion.aside>
  );
}
