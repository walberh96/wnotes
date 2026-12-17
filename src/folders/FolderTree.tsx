import { useState } from "react";
import { buildTree, countInFolder, useStore } from "../vault/store";
import type { TreeNode } from "../vault/types";

interface MenuAt {
  x: number;
  y: number;
  id: string;
}

export function FolderTree() {
  const folders = useStore((s) => s.vault.folders);
  const notes = useStore((s) => s.vault.notes);
  const selected = useStore((s) => s.selectedFolder);
  const selectFolder = useStore((s) => s.selectFolder);
  const createFolder = useStore((s) => s.createFolder);
  const renameFolder = useStore((s) => s.renameFolder);
  const deleteFolder = useStore((s) => s.deleteFolder);
  const moveNote = useStore((s) => s.moveNote);
  const current = useStore((s) => s.current);
  const closeVault = useStore((s) => s.closeVault);

  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [creatingUnder, setCreatingUnder] = useState<string | null | undefined>(undefined);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const tree = buildTree(folders);

  function toggle(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function commitNew(name: string) {
    const trimmed = name.trim();
    if (trimmed) createFolder(trimmed, creatingUnder ?? null);
    setCreatingUnder(undefined);
    setDraft("");
  }

  function commitRename(id: string, name: string) {
    const trimmed = name.trim();
    if (trimmed) renameFolder(id, trimmed);
    setEditing(null);
    setDraft("");
  }

  function onDropInto(folderId: string | null, e: React.DragEvent) {
    e.preventDefault();
    setDropTarget(null);
    const noteId = e.dataTransfer.getData("wnotes/note");
    if (noteId) moveNote(noteId, folderId);
  }

  function renderNode(node: TreeNode, depth: number) {
    const isOpen = !collapsed.has(node.id);
    const hasChildren = node.children.length > 0;
    return (
      <div key={node.id}>
        <div
          className={
            "folder-row" +
            (selected === node.id ? " active" : "") +
            (dropTarget === node.id ? " drop-target" : "")
          }
          style={{ paddingLeft: 9 + depth * 15 }}
          onClick={() => selectFolder(node.id)}
          onDoubleClick={() => {
            setEditing(node.id);
            setDraft(node.name);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ x: e.clientX, y: e.clientY, id: node.id });
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDropTarget(node.id);
          }}
          onDragLeave={() => setDropTarget((t) => (t === node.id ? null : t))}
          onDrop={(e) => onDropInto(node.id, e)}
        >
          <span
            className={`chev${isOpen ? " open" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              if (hasChildren) toggle(node.id);
            }}
          >
            {hasChildren ? "▶" : ""}
          </span>
          <span className="glyph">{isOpen && hasChildren ? "\u{1F4C2}" : "\u{1F4C1}"}</span>
          {editing === node.id ? (
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => commitRename(node.id, draft)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename(node.id, draft);
                if (e.key === "Escape") setEditing(null);
              }}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <>
              <span className="name">{node.name}</span>
              <span className="count">{countInFolder(notes, folders, node.id) || ""}</span>
            </>
          )}
        </div>

        {isOpen && node.children.map((c) => renderNode(c, depth + 1))}
        {creatingUnder === node.id && (
          <NewFolderRow
            depth={depth + 1}
            value={draft}
            onChange={setDraft}
            onCommit={() => commitNew(draft)}
            onCancel={() => setCreatingUnder(undefined)}
          />
        )}
      </div>
    );
  }

  return (
    <>
      <div className="col-label">
        <span className="vault-label" title={current?.name}>
          {current?.name ?? "Vault"}
        </span>
        <button
          title="New folder"
          onClick={() => {
            setCreatingUnder(null);
            setDraft("");
          }}
        >
          +
        </button>
      </div>

      <div className="folder-scroll">
        <div
          className={
            "folder-row" +
            (selected === null ? " active" : "") +
            (dropTarget === "__root__" ? " drop-target" : "")
          }
          onClick={() => selectFolder(null)}
          onDragOver={(e) => {
            e.preventDefault();
            setDropTarget("__root__");
          }}
          onDragLeave={() => setDropTarget((t) => (t === "__root__" ? null : t))}
          onDrop={(e) => onDropInto(null, e)}
        >
          <span className="chev" />
          <span className="glyph">&#9635;</span>
          <span className="name">All notes</span>
          <span className="count">{notes.length || ""}</span>
        </div>

        {tree.map((n) => renderNode(n, 0))}

        {creatingUnder === null && (
          <NewFolderRow
            depth={0}
            value={draft}
            onChange={setDraft}
            onCommit={() => commitNew(draft)}
            onCancel={() => setCreatingUnder(undefined)}
          />
        )}
      </div>

      <div className="folder-lock">
        {/* A failed save keeps the vault open; the error banner says why. */}
        <div className="folder-row" onClick={() => void closeVault().catch(() => {})}>
          <span className="chev" />
          <span className="glyph">{current?.protected ? "\u{1F512}" : "↩"}</span>
          <span className="name">Close vault</span>
        </div>
      </div>

      {menu && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 39 }}
            onClick={() => setMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu(null);
            }}
          />
          <div className="menu" style={{ left: menu.x, top: menu.y, position: "fixed" }}>
            <button
              onClick={() => {
                setCreatingUnder(menu.id);
                setDraft("");
                setCollapsed((p) => {
                  const n = new Set(p);
                  n.delete(menu.id);
                  return n;
                });
                setMenu(null);
              }}
            >
              New subfolder
            </button>
            <button
              onClick={() => {
                const f = folders.find((x) => x.id === menu.id);
                setEditing(menu.id);
                setDraft(f?.name ?? "");
                setMenu(null);
              }}
            >
              Rename
            </button>
            <div className="sep" />
            <button
              className="danger"
              onClick={() => {
                deleteFolder(menu.id);
                setMenu(null);
              }}
            >
              Delete folder
            </button>
          </div>
        </>
      )}
    </>
  );
}

function NewFolderRow({
  depth,
  value,
  onChange,
  onCommit,
  onCancel,
}: {
  depth: number;
  value: string;
  onChange: (v: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="folder-row" style={{ paddingLeft: 9 + depth * 15 }}>
      <span className="chev" />
      <span className="glyph">&#128193;</span>
      <input
        autoFocus
        value={value}
        placeholder="Folder name"
        onChange={(e) => onChange(e.target.value)}
        onBlur={onCommit}
        onKeyDown={(e) => {
          if (e.key === "Enter") onCommit();
          if (e.key === "Escape") onCancel();
        }}
      />
    </div>
  );
}
