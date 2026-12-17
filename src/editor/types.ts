/** The editor's public surface: the shell is written against it. */

export interface EditorProps {
  /** Changing it swaps the document. Each note keeps its own undo history and scroll while the app runs. */
  noteId: string;
  /** The body when the note is opened. While mounted for that noteId the editor owns the text. */
  value: string;
  onChange(body: string): void;
  readOnly?: boolean;
  focusMode?: boolean;
  typography: { font: "sans" | "serif" | "mono"; size: number; width: number }; // width in characters
  spellcheck: boolean;
  /** For `[[` completion, resolving a link and the hover preview. */
  notes: { id: string; title: string; excerpt: string }[];
  /** For `#` completion. */
  tags: string[];
  /** For the slash menu. */
  templates: { id: string; title: string; body: string }[];
  onOpenNote(title: string, where: "here" | "tab"): void;
  onOpenTag(tag: string): void;
  onOpenUrl(url: string): void;
  /** Stores a pasted or dropped file; resolves with what goes in the Markdown link, `wn-blob:<id>`. */
  attach(file: File): Promise<string>;
  /** `wn-blob:<id>` (or any URL) to a URL the WebView can load. */
  resolveUrl(url: string): string;
  /** The selection's counts, or null with no selection: for the footer. */
  onSelection?(sel: { words: number; chars: number } | null): void;
}

export type EditorCommand =
  | "bold" | "italic" | "strike" | "code" | "highlight" | "link"
  | "h1" | "h2" | "h3" | "bullet" | "numbered" | "task" | "quote" | "codeblock"
  | "table" | "divider" | "callout" | "math" | "date" | "find" | "foldAll" | "unfoldAll";

export interface EditorHandle {
  focus(): void;
  run(command: EditorCommand): void;
  /** Scrolls a line of the body into view and puts the caret there (the outline uses it). */
  goToLine(line: number): void;
  insert(text: string): void;
  /** Replaces the whole text from outside (another computer changed the note), keeping the caret where it can. */
  replace(body: string): void;
}
