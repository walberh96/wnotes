import { useEffect, useRef } from "react";
import { newId, progressOf, toggleItem, useStore } from "../vault/store";
import type { Note, TodoItem } from "../vault/types";
import { metaLine } from "../editor/NoteEditor";

export function TodoEditor({ note }: { note: Note }) {
  const updateNote = useStore((s) => s.updateNote);
  const { done, total } = progressOf(note);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const title = useRef<HTMLInputElement>(null);

  // Same as notes: an untitled todo is a freshly created one.
  useEffect(() => {
    if (!note.title) title.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  function setItems(items: TodoItem[]) {
    updateNote(note.id, { items });
  }

  function focusItem(id: string) {
    requestAnimationFrame(() => inputs.current[id]?.focus());
  }

  function addAfter(index: number) {
    const item: TodoItem = { id: newId(), text: "", done: false };
    const items = [...note.items];
    items.splice(index + 1, 0, item);
    setItems(items);
    focusItem(item.id);
  }

  function removeAt(index: number) {
    if (note.items.length === 1) return;
    const previous = note.items[index - 1];
    setItems(note.items.filter((_, i) => i !== index));
    if (previous) focusItem(previous.id);
  }

  return (
    <>
      <span className="pill todo">&#10003; Todo</span>
      <input
        ref={title}
        className="doc-title"
        value={note.title}
        placeholder="Untitled"
        spellCheck={false}
        onChange={(e) => updateNote(note.id, { title: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && note.items[0]) {
            e.preventDefault();
            focusItem(note.items[0].id);
          }
        }}
      />
      <div className="doc-meta">
        {total > 0 ? `${done} of ${total} done · ` : ""}
        {metaLine(note)}
      </div>

      {total > 0 && (
        <div className="progress todo-progress">
          <i style={{ width: `${Math.round((done / total) * 100)}%` }} />
        </div>
      )}

      <div className="todo-list">
        {note.items.map((item, index) => (
          <div key={item.id} className={`task${item.done ? " done" : ""}`}>
            <button
              className={`cb${item.done ? " on" : ""}`}
              aria-label={item.done ? "Mark as not done" : "Mark as done"}
              onClick={() => setItems(toggleItem(note, item.id).items)}
            >
              &#10003;
            </button>
            <input
              ref={(el) => {
                inputs.current[item.id] = el;
              }}
              value={item.text}
              placeholder="New task"
              spellCheck={false}
              onChange={(e) =>
                setItems(
                  note.items.map((i) =>
                    i.id === item.id ? { ...i, text: e.target.value } : i,
                  ),
                )
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addAfter(index);
                } else if (e.key === "Backspace" && item.text === "") {
                  e.preventDefault();
                  removeAt(index);
                } else if (e.key === "ArrowUp" && note.items[index - 1]) {
                  e.preventDefault();
                  focusItem(note.items[index - 1].id);
                } else if (e.key === "ArrowDown" && note.items[index + 1]) {
                  e.preventDefault();
                  focusItem(note.items[index + 1].id);
                }
              }}
            />
          </div>
        ))}

        <button className="task-add" onClick={() => addAfter(note.items.length - 1)}>
          <span className="cb ghost">+</span>
          <span>Add a task</span>
        </button>
      </div>
    </>
  );
}
