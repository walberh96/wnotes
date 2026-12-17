import type { Announcements } from "@dnd-kit/core";
import type { TaskState } from "../../core/markdown";
import { STATE_LABEL, type Entry } from "./model";

type Part = { id: string | number; data: { current?: { entry?: Entry } } };

/** A task by its words, a column by its name: never the key the drag knows it by. */
const words = ({ id, data }: Part) => data.current?.entry?.task.text ?? STATE_LABEL[id as TaskState] ?? String(id);

/** What a screen reader hears while a task is dragged, in a list or on the board. */
export const announcements: Announcements = {
  onDragStart: ({ active }) => `Picked up ${words(active)}.`,
  onDragOver: ({ active, over }) => (over ? `${words(active)} is over ${words(over)}.` : `${words(active)} is over nothing.`),
  onDragEnd: ({ active, over }) => (over ? `${words(active)} was dropped on ${words(over)}.` : `${words(active)} was put back.`),
  onDragCancel: ({ active }) => `${words(active)} was put back.`,
};
