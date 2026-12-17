/** Where an import can come from, and how each is picked on disk. */
import { BookOpen, FileText, Notebook, NotebookText, type LucideIcon } from "lucide-react";
import type { ImportSource } from "../../../core/types";

export interface Way {
  /** The button that picks it. */
  label: string;
  /** The dialog's title. */
  title: string;
  /** A file's extension; none: a folder is picked. */
  ext?: string;
}

export interface Source {
  kind: ImportSource["kind"];
  name: string;
  what: string;
  icon: LucideIcon;
  ways: Way[];
}

export const SOURCES: Source[] = [
  {
    kind: "markdown",
    name: "Markdown or Obsidian",
    what: "A folder of Markdown files, or an Obsidian vault.",
    icon: FileText,
    ways: [{ label: "Choose the folder…", title: "Choose the folder of Markdown files" }],
  },
  {
    kind: "notion",
    name: "Notion",
    what: "An export from Notion: its folder, or the .zip as it was downloaded.",
    icon: NotebookText,
    ways: [
      { label: "Choose a folder…", title: "Choose the folder of the Notion export" },
      { label: "Choose a .zip…", title: "Choose the .zip of the Notion export", ext: "zip" },
    ],
  },
  {
    kind: "evernote",
    name: "Evernote",
    what: "An .enex file, as Evernote exports a notebook.",
    icon: BookOpen,
    ways: [{ label: "Choose an .enex file…", title: "Choose the .enex file", ext: "enex" }],
  },
  {
    kind: "joplin",
    name: "Joplin",
    what: "A Joplin export: its folder, or a .jex file.",
    icon: Notebook,
    ways: [
      { label: "Choose a folder…", title: "Choose the folder of the Joplin export" },
      { label: "Choose a .jex file…", title: "Choose the .jex file", ext: "jex" },
    ],
  },
];
