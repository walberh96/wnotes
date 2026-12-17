import type { Folder } from "../../core/types";
import { Chip } from "../../ui/Chip";
import { useDrag } from "../frame/dragState";

interface Props {
  folder: Folder;
  on: boolean;
  count: number;
  onClick(): void;
}

/** A notebook's chip in the top bar: a card or a row dropped on it moves there. */
export function DropChip({ folder, on, count, onClick }: Props) {
  const target = useDrag((s) => s.drag?.kind === "note" && s.over === folder.id);
  return (
    <span data-drop={folder.id} data-drop-notes="" className={`chip-drop ${target ? "target" : ""}`} data-hue={folder.color ?? "none"}>
      <Chip on={on} hue={folder.color} icon={folder.icon} count={count} onClick={onClick} title={folder.name}>
        {folder.name}
      </Chip>
    </span>
  );
}
