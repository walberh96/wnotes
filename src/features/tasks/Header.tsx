import { CalendarClock, Columns3, FileText, Rows3 } from "lucide-react";
import { buildTree, folderPath, type TreeNode } from "../../core/select";
import type { Folder } from "../../core/types";
import { Chip } from "../../ui/Chip";
import { Enter } from "../../ui/Enter";
import { openMenu, type MenuItem } from "../../ui/menuState";
import { ProgressRing } from "../../ui/ProgressRing";
import { Count } from "./Count";
import { folderHue } from "./model";
import { hash, setPrefs, type Prefs } from "./prefs";
import { Segmented } from "./Segmented";
import "./screen.css";

export interface Counts {
  open: number;
  overdue: number;
  today: number;
  done: number;
}

interface Props {
  prefs: Prefs;
  counts: Counts;
  folders: Folder[];
  /** The notebook filtered by. */
  folder: Folder | null;
  /** The tags that can be filtered by, and the one that is. */
  tags: string[];
  tag: string | null;
}

function notebookMenu(at: Element, folders: Folder[], current: Folder | null) {
  const items = (nodes: TreeNode[]): MenuItem[] =>
    nodes.flatMap((f) => [
      {
        label: folderPath(folders, f.id).join(" / "),
        hue: folderHue(folders, f.id),
        checked: f.id === current?.id,
        run: () => setPrefs({ folder: hash(f.id) }),
      },
      ...items(f.children),
    ]);
  openMenu(at, [{ label: "All notebooks", checked: !current, run: () => setPrefs({ folder: 0 }) }, { separator: true }, ...items(buildTree(folders))], "Notebook");
}

function tagMenu(at: Element, tags: string[], current: string | null) {
  openMenu(
    at,
    [
      { label: "All tags", checked: !current, run: () => setPrefs({ tag: 0 }) },
      { separator: true },
      ...tags.map((t) => ({ label: `#${t}`, checked: t === current, run: () => setPrefs({ tag: hash(t.toLowerCase()) }) })),
    ],
    "Tag",
  );
}

const many = (n: number, one: string) => (n === 1 ? one : `${one}s`);

/** Over the tasks: the screen's name, what to look at (a notebook, a tag, done or not), how it is
 *  grouped and drawn, and how much there is. */
export function Header({ prefs, counts, folders, folder, tags, tag }: Props) {
  return (
    <>
      <header className="tk-bar">
        <Enter y={-10} order={0} className="tk-bar-name">
          <h1 className="tk-title">Tasks</h1>
        </Enter>
        <Enter y={-10} order={2} className="tk-bar-filters">
          <Chip
            on={folder !== null}
            hue={folder ? folderHue(folders, folder.id) : undefined}
            aria-haspopup="menu"
            aria-label={folder ? `Notebook: ${folder.name}` : "Filter by notebook"}
            disabled={folders.length === 0}
            onClick={(e) => notebookMenu(e.currentTarget, folders, folder)}
          >
            {folder ? folder.name : "Notebook"}
          </Chip>
          <Chip
            on={tag !== null}
            aria-haspopup="menu"
            aria-label={tag ? `Tag: ${tag}` : "Filter by tag"}
            disabled={tags.length === 0}
            onClick={(e) => tagMenu(e.currentTarget, tags, tag)}
          >
            {tag ? `#${tag}` : "Tag"}
          </Chip>
          {!prefs.board && (
            <Chip on={prefs.done} onClick={() => setPrefs({ done: !prefs.done })}>
              Show done
            </Chip>
          )}
        </Enter>
        <Enter y={-10} order={5} className="tk-bar-tools">
          {!prefs.board && (
            <Segmented
              label="Group by"
              value={prefs.byNote ? "note" : "due"}
              options={[
                { value: "due", label: "Due date", icon: CalendarClock },
                { value: "note", label: "Note", icon: FileText },
              ]}
              onChange={(v) => setPrefs({ byNote: v === "note" })}
            />
          )}
          <Segmented
            label="View"
            value={prefs.board ? "board" : "list"}
            options={[
              { value: "list", label: "List", icon: Rows3 },
              { value: "board", label: "Board", icon: Columns3 },
            ]}
            onChange={(v) => setPrefs({ board: v === "board" })}
          />
        </Enter>
      </header>
      <Enter y={-6} order={7} className="tk-counts eyebrow">
        <span className="tk-counts-in">
          <b>
            <Count n={counts.open} /> open
          </b>
          {counts.overdue > 0 && (
            <span data-tone="overdue">
              <Count n={counts.overdue} /> overdue
            </span>
          )}
          {counts.today > 0 && (
            <span data-tone="today">
              <Count n={counts.today} /> today
            </span>
          )}
        </span>
        <span className="tk-counts-done" title={`${counts.done} of ${counts.done + counts.open} ${many(counts.done + counts.open, "task")} done`}>
          <ProgressRing done={counts.done} total={counts.done + counts.open} long />
          done
        </span>
      </Enter>
    </>
  );
}
