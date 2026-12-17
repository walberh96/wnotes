import { useEffect, useMemo, useRef, type KeyboardEvent } from "react";
import { useFolders, useNotes } from "../../core/hooks";
import { buildTree, hueOf, inScope, type TreeNode } from "../../core/select";
import { useStore } from "../../core/store";
import type { Box } from "../../ui/place";
import { Popover } from "../../ui/Popover";
import { Choice } from "./Choice";
import "./popover.css";

interface Props {
  /** Where it opens from; `null` closes it. */
  anchor: Box | null;
  onClose(): void;
}

/** The daily notes' setup: what a new day's note is made from, and the notebook it goes into. */
export function Setup({ anchor, onClose }: Props) {
  return (
    <Popover anchor={anchor} side="bottom-end" onClose={onClose} className="cal-setup" label="Daily notes">
      <Choices />
    </Popover>
  );
}

/** Every notebook with how deep it lies, in the tree's order. */
const flat = (nodes: TreeNode[], depth = 0): { node: TreeNode; depth: number }[] =>
  nodes.flatMap((node) => [{ node, depth }, ...flat(node.children, depth + 1)]);

function Choices() {
  const notes = useNotes();
  const folders = useFolders();
  const template = useStore((s) => s.settings.dailyTemplate);
  const folder = useStore((s) => s.settings.dailyFolder);
  const set = useStore.getState().setVaultSettings;

  const templates = useMemo(
    () => notes.filter((n) => inScope(n, { kind: "templates" }, folders)).sort((a, b) => a.title.localeCompare(b.title)),
    [notes, folders],
  );
  const notebooks = useMemo(() => flat(buildTree(folders)), [folders]);

  // it floats outside the page's order of tabs: as it opens, the template in force takes the focus
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }, []);

  // up and down walk every choice of the popover
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")];
    const at = all.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    all[(at + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
  };

  return (
    <div ref={root} className="cal-setup-in" onKeyDown={onKeyDown}>
      <div role="radiogroup" aria-labelledby="cal-setup-from">
        <h3 id="cal-setup-from" className="eyebrow">
          A new day's note starts from
        </h3>
        <Choice checked={!templates.some((t) => t.id === template)} onPick={() => set({ dailyTemplate: null })}>
          None <small>a blank note</small>
        </Choice>
        {templates.map((t) => (
          <Choice key={t.id} hue={hueOf(t, folders)} checked={t.id === template} onPick={() => set({ dailyTemplate: t.id })}>
            {t.title.trim() || "Untitled"}
          </Choice>
        ))}
        {templates.length === 0 && <p className="cal-setup-hint">This vault has no template yet. Any note can be made one.</p>}
      </div>
      <div role="radiogroup" aria-labelledby="cal-setup-into">
        <h3 id="cal-setup-into" className="eyebrow">
          And goes into
        </h3>
        <Choice checked={!folders.some((f) => f.id === folder)} onPick={() => set({ dailyFolder: null })}>
          No notebook
        </Choice>
        {notebooks.map(({ node, depth }) => (
          <Choice key={node.id} hue={node.color} depth={depth} checked={node.id === folder} onPick={() => set({ dailyFolder: node.id })}>
            {node.name}
          </Choice>
        ))}
      </div>
    </div>
  );
}
