/** The note editor: CodeMirror with the extensions of ./ext, behind the surface of ./types. */
import { defaultKeymap, history, historyField, historyKeymap } from "@codemirror/commands";
import { foldState, indentUnit } from "@codemirror/language";
import { Compartment, EditorState, type Extension, type StateEffect } from "@codemirror/state";
import { drawSelection, dropCursor, EditorView, keymap, placeholder } from "@codemirror/view";
import { type CSSProperties, forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { statsOf } from "../core/markdown";
import { callouts } from "./ext/callouts";
import { code } from "./ext/code";
import { external, formatKeymap, replaceSpec, runText } from "./ext/commands";
import { find, openFind } from "./ext/find";
import { focusMode } from "./ext/focus";
import { foldAll, folding, unfoldAll } from "./ext/folding";
import { focusTracking, hostFacet, propsChanged, syncFocus } from "./ext/host";
import { layer } from "./ext/layer";
import { linkSource, links } from "./ext/links";
import { live } from "./ext/live";
import { math } from "./ext/math";
import { media } from "./ext/media";
import { menu } from "./ext/menu";
import { slashSource } from "./ext/slash";
import { syntax } from "./ext/syntax";
import { tables } from "./ext/tables";
import { tagSource, tags } from "./ext/tags";
import { tasks } from "./ext/tasks";
import { toolbar } from "./ext/toolbar";
import type { EditorHandle, EditorProps } from "./types";
import "./editor.css";

const FIELDS = { history: historyField, fold: foldState };
const KEPT = 20;
/** Each note as it last was on screen: text, undo history, folds, selection, scroll. Lives while the app runs. */
const kept = new Map<string, { json: unknown; scroll: StateEffect<unknown> }>();
const editable = new Compartment();
const spelling = new Compartment();
const FONTS = { sans: "var(--f-ui)", serif: "var(--f-serif)", mono: "var(--f-mono)" };

const editableOf = (readOnly: boolean): Extension => [
  EditorState.readOnly.of(readOnly),
  EditorView.editable.of(!readOnly),
  // still focusable, so its text can be selected and copied
  readOnly ? EditorView.contentAttributes.of({ tabindex: "0" }) : [],
];
const spellingOf = (on: boolean): Extension =>
  EditorView.contentAttributes.of({ spellcheck: String(on), autocorrect: on ? "on" : "off", autocapitalize: on ? "sentences" : "off" });

/** Whether each editor's last report was a selection: "none" is said once, not on every keystroke. */
const counted = new WeakMap<object, boolean>();

/** The selection's counts for the footer, or null when nothing is selected. */
function reportSelection(state: EditorState, host: { current: EditorProps }, always = false) {
  const text = state.selection.ranges.filter((r) => !r.empty).map((r) => state.sliceDoc(r.from, r.to));
  if (!text.length && !counted.get(host) && !always) return;
  counted.set(host, text.length > 0);
  const stats = text.length ? statsOf(text.join("\n")) : null;
  host.current.onSelection?.(stats && { words: stats.words, chars: stats.chars });
}

function extensions(host: { current: EditorProps }): Extension {
  return [
    hostFacet.of(host),
    focusTracking,
    history(),
    drawSelection(),
    dropCursor(),
    EditorView.lineWrapping,
    EditorState.allowMultipleSelections.of(true),
    indentUnit.of("    "),
    EditorState.tabSize.of(4),
    syntax,
    layer(),
    live,
    tasks,
    code,
    callouts,
    tables,
    links,
    tags,
    media,
    math,
    folding,
    focusMode,
    find,
    toolbar,
    menu([slashSource, linkSource, tagSource]),
    keymap.of([...formatKeymap, ...defaultKeymap, ...historyKeymap]),
    placeholder("Write, or press / for commands"),
    editable.of(editableOf(!!host.current.readOnly)),
    spelling.of(spellingOf(host.current.spellcheck)),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && u.transactions.some((tr) => tr.docChanged && !tr.annotation(external)))
        host.current.onChange(u.state.doc.toString());
      if (u.docChanged || u.selectionSet) reportSelection(u.state, host);
    }),
  ];
}

/** The note's state: as it was left if it is still kept, with the text the shell has now. */
function open(host: { current: EditorProps }): EditorState {
  const { noteId, value } = host.current;
  const config = { extensions: extensions(host) };
  const saved = kept.get(noteId);
  let state: EditorState | null = null;
  if (saved) {
    try {
      state = EditorState.fromJSON(saved.json, config, FIELDS);
    } catch {
      kept.delete(noteId);
    }
  }
  state ??= EditorState.create({ doc: value, ...config });
  return state.doc.toString() === value ? state : state.update(replaceSpec(state, value)).state;
}

function keep(noteId: string, view: EditorView) {
  kept.delete(noteId);
  kept.set(noteId, { json: view.state.toJSON(FIELDS), scroll: view.scrollSnapshot() });
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
}

function show(view: EditorView, host: { current: EditorProps }) {
  const scroll = kept.get(host.current.noteId)?.scroll;
  view.setState(open(host));
  if (scroll) view.dispatch({ effects: scroll });
  syncFocus(view);
  reportSelection(view.state, host, true);
}

export const Editor = forwardRef<EditorHandle, EditorProps>(function Editor(props, ref) {
  const parent = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const host = useRef(props);
  host.current = props;
  const shown = useRef(props.noteId);

  useEffect(() => {
    const view = new EditorView({ parent: parent.current! });
    viewRef.current = view;
    shown.current = host.current.noteId;
    show(view, host);
    return () => {
      keep(shown.current, view);
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || shown.current === props.noteId) return;
    keep(shown.current, view);
    shown.current = props.noteId;
    show(view, host);
  }, [props.noteId]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: editable.reconfigure(editableOf(!!props.readOnly)) });
  }, [props.readOnly]);
  useEffect(() => {
    viewRef.current?.dispatch({ effects: spelling.reconfigure(spellingOf(props.spellcheck)) });
  }, [props.spellcheck]);
  useEffect(() => {
    viewRef.current?.dispatch({ effects: propsChanged.of(null) });
  }, [props.notes, props.focusMode]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => viewRef.current?.focus(),
      run(command) {
        const view = viewRef.current;
        if (!view) return;
        if (command === "find") openFind(view);
        else if (command === "foldAll") foldAll(view);
        else if (command === "unfoldAll") unfoldAll(view);
        else runText(view, command);
      },
      goToLine(line) {
        const view = viewRef.current;
        if (!view) return;
        const { doc } = view.state;
        const at = doc.line(Math.max(1, Math.min(doc.lines, line + 1))).from;
        view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "start", yMargin: 24 }) });
        view.focus();
      },
      insert(text) {
        const view = viewRef.current;
        if (!view || view.state.readOnly) return;
        view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: "input" });
        view.focus();
      },
      replace(body) {
        const view = viewRef.current;
        if (view && view.state.doc.toString() !== body) view.dispatch(replaceSpec(view.state, body));
      },
    }),
    [],
  );

  const { font, size, width } = props.typography;
  const style = { "--editor-font": FONTS[font], "--editor-size": `${size}px`, "--editor-width": `${width}ch` } as CSSProperties;
  return (
    <div
      ref={parent}
      className={`wn-editor${props.focusMode ? " wn-focusmode" : ""}${props.readOnly ? " wn-readonly" : ""}`}
      style={style}
    />
  );
});
