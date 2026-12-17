/** Images and files: `![alt](url)` draws the image under its line, `[name](wn-blob:id)` draws as a
 *  file chip; pasting or dropping files stores them through `attach` and writes the Markdown. */
import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { ImageOff, Paperclip } from "lucide-react";
import { el, propsOf, revealer, staleTr } from "./host";
import { icon } from "./icons";

/** The Markdown of an attachment: an image is drawn, any other file is a link. */
export function attachmentMarkdown(name: string, url: string, image: boolean): string {
  return `${image ? "!" : ""}[${name.replace(/[[\]\\]/g, "\\$&")}](${url})`;
}

/** Sizes of the images already seen: a redrawn image takes its room before it loads, so nothing jumps. */
const sizes = new Map<string, [number, number]>();

class ImageWidget extends WidgetType {
  constructor(
    readonly url: string,
    readonly src: string,
    readonly alt: string,
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt;
  }
  toDOM(view: EditorView) {
    const wrap = el("div", "wn-img");
    const missing = () => {
      wrap.classList.add("wn-img-missing");
      wrap.replaceChildren(icon(ImageOff, 15), this.alt || "Image not found");
      view.requestMeasure();
    };
    if (!this.src) missing();
    else {
      const img = el("img");
      const size = sizes.get(this.src);
      if (size) [img.width, img.height] = size;
      img.alt = this.alt;
      img.draggable = false;
      img.addEventListener("load", () => {
        sizes.set(this.src, [img.naturalWidth, img.naturalHeight]);
        view.requestMeasure();
      });
      img.addEventListener("error", missing);
      img.src = this.src;
      wrap.append(img);
    }
    // a click selects the image's Markdown: it shows, and Delete takes the image away
    wrap.addEventListener("mousedown", (event) => {
      event.preventDefault();
      if (view.state.readOnly) return;
      const line = view.state.doc.lineAt(view.posAtDOM(wrap));
      syntaxTree(view.state).iterate({
        from: line.from,
        to: line.to,
        enter: (node) => {
          if (node.name !== "Image") return;
          const url = node.node.getChild("URL");
          if (url && view.state.sliceDoc(url.from, url.to) === this.url) view.dispatch({ selection: { anchor: node.from, head: node.to } });
          view.focus();
          return false;
        },
      });
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

class FileChip extends WidgetType {
  constructor(
    readonly name: string,
    readonly url: string,
  ) {
    super();
  }
  eq(other: FileChip) {
    return other.name === this.name && other.url === this.url;
  }
  toDOM(view: EditorView) {
    const chip = el("span", "wn-file", icon(Paperclip, 13), this.name);
    chip.setAttribute("role", "link");
    chip.addEventListener("mousedown", (event) => {
      event.preventDefault();
      propsOf(view.state).onOpenUrl(this.url);
    });
    return chip;
  }
  ignoreEvent() {
    return true;
  }
}

function build(state: EditorState): DecorationSet {
  const reveal = revealer(state);
  const { resolveUrl } = propsOf(state);
  const out: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name !== "Image" && node.name !== "Link") return;
      const url = node.node.getChild("URL");
      const marks = node.node.getChildren("LinkMark");
      if (!url || marks.length < 2) return false;
      const href = state.sliceDoc(url.from, url.to);
      const text = state.sliceDoc(marks[0].to, marks[1].from).replace(/\\([[\]\\])/g, "$1");
      const shown = reveal(node.from, node.to);
      if (node.name === "Link") {
        if (href.startsWith("wn-blob:") && !shown) out.push(Decoration.replace({ widget: new FileChip(text, href) }).range(node.from, node.to));
        return false;
      }
      const line = state.doc.lineAt(node.from);
      const widget = new ImageWidget(href, resolveUrl(href), text);
      // an image alone on its line takes the line's place; otherwise it goes under the line
      if (!shown && line.text.trim().length === node.to - node.from) out.push(Decoration.replace({ widget, block: true }).range(line.from, line.to));
      else {
        out.push(shown ? Decoration.mark({ class: "wn-mark" }).range(node.from, node.to) : Decoration.replace({}).range(node.from, node.to));
        out.push(Decoration.widget({ widget, block: true, side: 1 }).range(line.to));
      }
      return false;
    },
  });
  return Decoration.set(out, true);
}

const drawn = StateField.define<DecorationSet>({
  create: build,
  update: (value, tr) => (staleTr(tr) ? build(tr.state) : value),
  provide: (field) => EditorView.decorations.from(field),
});

/* ── pasting and dropping ────────────────────────────────────────────────── */

interface Upload {
  id: number;
  pos: number;
  name: string;
  error?: string;
}
const started = StateEffect.define<Upload>();
const failed = StateEffect.define<{ id: number; error: string }>();
const ended = StateEffect.define<number>();
/** How long a failed upload stays on screen. */
const FAILED_MS = 6000;
let serial = 0;

class Placeholder extends WidgetType {
  constructor(readonly upload: Upload) {
    super();
  }
  eq(other: Placeholder) {
    return other.upload.id === this.upload.id && other.upload.error === this.upload.error;
  }
  toDOM() {
    const { name, error } = this.upload;
    return error
      ? el("span", "wn-upload wn-upload-failed", `Could not attach ${name}: ${error}`)
      : el("span", "wn-upload", el("i", "wn-spin"), `Attaching ${name}…`);
  }
}

/** The files being stored, each where its Markdown will go. */
const uploads = StateField.define<Upload[]>({
  create: () => [],
  update(value, tr) {
    if (tr.docChanged) value = value.map((u) => ({ ...u, pos: tr.changes.mapPos(u.pos, 1) }));
    for (const e of tr.effects) {
      if (e.is(started)) value = [...value, e.value];
      else if (e.is(failed)) value = value.map((u) => (u.id === e.value.id ? { ...u, error: e.value.error } : u));
      else if (e.is(ended)) value = value.filter((u) => u.id !== e.value);
    }
    return value;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (value) =>
      Decoration.set(
        value.map((u) => Decoration.widget({ widget: new Placeholder(u), side: 1 }).range(u.pos)),
        true,
      ),
    ),
});

function attachFiles(view: EditorView, files: File[], pos: number) {
  files.forEach((file, index) => {
    const id = ++serial;
    view.dispatch({ effects: started.of({ id, pos, name: file.name }) });
    // shortcut: a note switched away before `attach` resolves loses the Markdown (the blob is stored);
    // upgrade by writing into the kept state if attaching ever takes long
    const alive = () => view.dom.isConnected && view.state.field(uploads, false)?.find((u) => u.id === id);
    propsOf(view.state)
      .attach(file)
      .then(
        (url) => {
          const upload = alive();
          if (!upload) return;
          const text = (index ? "\n" : "") + attachmentMarkdown(file.name, url, file.type.startsWith("image/"));
          const { main } = view.state.selection;
          view.dispatch({
            changes: { from: upload.pos, insert: text },
            // a caret that waited at that spot goes on after what was attached
            selection: main.empty && main.head === upload.pos ? { anchor: upload.pos + text.length } : undefined,
            effects: ended.of(id),
            userEvent: "input.paste",
          });
        },
        (error: unknown) => {
          if (!alive()) return;
          view.dispatch({ effects: failed.of({ id, error: error instanceof Error ? error.message : String(error) }) });
          setTimeout(() => alive() && view.dispatch({ effects: ended.of(id) }), FAILED_MS);
        },
      );
  });
}

const receive = EditorView.domEventHandlers({
  paste(event, view) {
    const files = [...(event.clipboardData?.files ?? [])];
    // text copied from an office program also carries a picture of itself: the text wins
    if (!files.length || view.state.readOnly || event.clipboardData?.getData("text/plain")) return false;
    event.preventDefault();
    attachFiles(view, files, view.state.selection.main.head);
    return true;
  },
  drop(event, view) {
    const files = [...(event.dataTransfer?.files ?? [])];
    if (!files.length || view.state.readOnly) return false;
    event.preventDefault();
    attachFiles(view, files, view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head);
    return true;
  },
});

export const media = [drawn, uploads, receive];
