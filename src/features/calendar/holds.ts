/** What a day holds: its daily note, the tasks due on it, the notes written on it; and the
 *  streak of days with a note. Pure functions: no state, no effects. */
import type { Task } from "../../core/markdown";
import { alive, allTasks, dayOf, dueBucket, hueOf } from "../../core/select";
import type { Folder, Hue, Note } from "../../core/types";
import { addDays, fullDate } from "./month";

export interface DayTask {
  note: Note;
  task: Task;
  /** Its note's hue: a task carries the color of where it lives. */
  hue: Hue | null;
}

export interface Holds {
  /** The day's note, the one `openDaily` would open. */
  daily: Note | null;
  hue: Hue | null;
  /** Due that day, in the order of the clock; without a time first. */
  tasks: DayTask[];
}

/** How a task due on a day reads: red once overdue and open, amber today, struck when done. */
export type Tone = "overdue" | "today" | "upcoming" | "done";

export const toneOf = (task: Task, now: number): Tone =>
  task.state === "done" ? "done" : (dueBucket(task.due, now) as Exclude<Tone, "done">);

const WORST: Tone[] = ["overdue", "today", "upcoming", "done"];

/** The tone a count of several tasks takes: the most pressing one among them. */
export const worstTone = (tasks: DayTask[], now: number): Tone =>
  WORST.find((tone) => tasks.some((t) => toneOf(t.task, now) === tone)) ?? "done";

/** Every day that holds a daily note or a task due, by day. */
export function daysOf(notes: Note[], folders: Folder[]): Map<string, Holds> {
  const days = new Map<string, Holds>();
  const at = (day: string) => {
    let holds = days.get(day);
    if (!holds) days.set(day, (holds = { daily: null, hue: null, tasks: [] }));
    return holds;
  };
  const hues = new Map<Note, Hue | null>();
  const hue = (note: Note) => {
    if (!hues.has(note)) hues.set(note, hueOf(note, folders));
    return hues.get(note)!;
  };
  for (const note of notes) {
    // as `dailyNote` finds it: the first living note of that day
    if (!note.daily || note.deleted !== null || days.get(note.daily)?.daily) continue;
    const holds = at(note.daily);
    holds.daily = note;
    holds.hue = hue(note);
  }
  for (const { note, task } of allTasks(notes)) {
    if (task.due) at(task.due.slice(0, 10)).tasks.push({ note, task, hue: hue(note) });
  }
  for (const holds of days.values()) {
    holds.tasks.sort((a, b) => a.task.due!.localeCompare(b.task.due!) || a.note.title.localeCompare(b.note.title) || a.task.line - b.task.line);
  }
  return days;
}

/** A cell's few chips: what is still open first, the done ones last. */
export const openFirst = (tasks: DayTask[]): DayTask[] =>
  [...tasks].sort((a, b) => Number(a.task.state === "done") - Number(b.task.state === "done"));

export interface Streak {
  /** Days in a row with a daily note, counting back from today, or from yesterday while
   *  today's is not written. */
  days: number;
  /** Today's note is among them. */
  today: boolean;
}

export function streakOf(has: (day: string) => boolean, today: string): Streak {
  let days = 0;
  for (let day = has(today) ? today : addDays(today, -1); has(day); day = addDays(day, -1)) days++;
  return { days, today: has(today) };
}

export interface DayNote {
  note: Note;
  /** Made that day, or made before and last edited that day. */
  what: "created" | "edited";
  at: number;
}

/** The living notes made or last edited on a day, the latest first; the day's own note apart. */
export function notesOn(notes: Note[], day: string): DayNote[] {
  const out: DayNote[] = [];
  for (const note of notes) {
    if (!alive(note) || note.daily === day) continue;
    const created = dayOf(note.created) === day;
    if (created || dayOf(note.updated) === day) {
      out.push({ note, what: created ? "created" : "edited", at: created && dayOf(note.updated) !== day ? note.created : note.updated });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}

const many = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A day's name for a screen reader: its full date and what it holds. */
export function dayLabel(day: string, holds: Holds | undefined, today: string, now: number): string {
  const parts = [fullDate(day)];
  if (day === today) parts.push("today");
  if (holds?.daily) parts.push("daily note");
  const tasks = holds?.tasks ?? [];
  if (tasks.length) {
    parts.push(`${many(tasks.length, "task")} due`);
    const overdue = tasks.filter((t) => toneOf(t.task, now) === "overdue").length;
    const done = tasks.filter((t) => t.task.state === "done").length;
    if (overdue) parts.push(`${overdue} overdue`);
    if (done === tasks.length) parts.push("all done");
    else if (done) parts.push(`${done} done`);
  }
  return parts.join(", ");
}
