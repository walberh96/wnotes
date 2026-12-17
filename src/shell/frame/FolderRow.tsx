import { ChevronRight } from "lucide-react";
import type { KeyboardEvent } from "react";
import type { TreeNode } from "../../core/select";
import { useStore } from "../../core/store";
import { Glyph } from "../../ui/Glyph";
import type { Id } from "../../core/types";
import { setLayout } from "../layout";
import { ui, useUi } from "../ui";
import { useDrag } from "./dragState";
import { folderMenu, move } from "./folderMenu";
import "./navigator.css";

interface Props {
  node: TreeNode;
  depth: number;
  counts: Map<Id, number>;
  /** The notebooks whose insides are hidden. */
  folded: Set<Id>;
}

/** A notebook in the tree: it opens its board, is renamed in place, is dragged to another
 *  place or into another notebook, and takes the notes dropped on it. */
export function FolderRow({ node, depth, counts, folded, ...rest }: Props) {
  const on = useStore((s) => s.scope.kind === "folder" && s.scope.id === node.id);
  const renaming = useUi((s) => s.renaming === node.id);
  // where the dragged thing would land on this row: a note always goes inside
  const zone = useDrag((s) => (s.over === node.id && s.drag && s.drag.id !== node.id ? (s.drag.kind === "note" ? "inside" : s.zone) : null));
  const closed = folded.has(node.id);
  const open = () => useStore.getState().setScope({ kind: "folder", id: node.id });
  const fold = (to: boolean) => setLayout({ [`folded:${node.id}`]: to });

  const commit = (value: string) => {
    const name = value.trim();
    if (name && name !== node.name) useStore.getState().updateFolder(node.id, { name });
    ui({ renaming: null });
  };

  const key = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    // Alt and an arrow: one place up or down among the notebooks beside it
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) move(node.id, e.key === "ArrowUp" ? -1 : 1);
    else if (e.key === "Enter" || e.key === " ") open();
    else if (e.key === "F2") ui({ renaming: node.id });
    else if (e.key === "ArrowRight" && node.children.length && closed) fold(false);
    else if (e.key === "ArrowLeft" && node.children.length && !closed) fold(true);
    else return;
    e.preventDefault();
  };

  return (
    <li role="treeitem" aria-expanded={node.children.length ? !closed : undefined} aria-selected={on}>
      <div
        className={`nav-row ${on ? "on" : ""} ${zone ? `drop-${zone}` : ""}`}
        data-drag={renaming ? undefined : `folder:${node.id}`}
        style={{ paddingLeft: 6 + depth * 14 }}
        data-hue={node.color ?? "none"}
        data-drop={node.id}
        tabIndex={0}
        onClick={open}
        onDoubleClick={() => ui({ renaming: node.id })}
        onKeyDown={key}
        onContextMenu={(e) => {
          e.preventDefault();
          folderMenu({ x: e.clientX, y: e.clientY }, node.id);
        }}
      >
        <button
          type="button"
          className={`nav-twist ${closed ? "" : "open"}`}
          aria-label={closed ? `Expand ${node.name}` : `Collapse ${node.name}`}
          tabIndex={-1}
          style={{ visibility: node.children.length ? "visible" : "hidden" }}
          onClick={(e) => {
            e.stopPropagation();
            fold(!closed);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <ChevronRight />
        </button>
        {node.icon ? <Glyph name={node.icon} className="glyph nav-glyph" /> : <i className="dot" />}
        {renaming ? (
          <input
            className="nav-rename"
            defaultValue={node.name}
            aria-label="Notebook name"
            autoFocus
            maxLength={80}
            onFocus={(e) => e.target.select()}
            onBlur={(e) => commit(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") commit(e.currentTarget.value);
              else if (e.key === "Escape") ui({ renaming: null });
            }}
          />
        ) : (
          <span className="clip nav-label" title={node.name}>
            {node.name}
          </span>
        )}
        <span className="nav-count">{counts.get(node.id) ?? 0}</span>
      </div>
      {node.children.length > 0 && !closed && (
        <ul role="group">
          {node.children.map((child) => (
            <FolderRow key={child.id} node={child} depth={depth + 1} counts={counts} folded={folded} {...rest} />
          ))}
        </ul>
      )}
    </li>
  );
}
