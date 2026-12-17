/** Which tasks should raise a notification now. A task with a time is due at that time; one
 *  with only a day, at nine in the morning. Each is raised once, and not at all when the app
 *  comes back more than a day late. */
import { useEffect } from "react";
import { backend } from "./backend";
import { allTasks, type NoteTask } from "./select";
import { useStore } from "./store";

const DAY = 86_400_000;

export interface Reminder {
  /** Names the task and its due moment: a task whose date changes is raised again. */
  key: string;
  title: string;
  body: string;
}

const dueAt = (due: string): number => {
  const [day, time = "09:00"] = due.split(" ");
  return new Date(`${day}T${time}:00`).getTime();
};

export function dueReminders(tasks: NoteTask[], now: number, raised: ReadonlySet<string>): Reminder[] {
  return tasks.flatMap(({ note, task }) => {
    if (!task.due || task.state === "done") return [];
    const at = dueAt(task.due);
    const key = `${note.id}|${task.text}|${task.due}`;
    if (at > now || now - at >= DAY || raised.has(key)) return [];
    return [{ key, title: task.text || "A task is due", body: note.title || "Untitled" }];
  });
}

/** Raises the open vault's reminders while the app runs. What was raised is remembered on
 *  this computer, per vault, so a restart does not repeat it. */
export function useReminders() {
  const vault = useStore((s) => (s.status === "open" ? s.current?.id : undefined));
  useEffect(() => {
    if (!vault) return;
    const slot = `wnotes.reminders.${vault}`;
    const read = (): string[] => {
      try {
        return JSON.parse(localStorage.getItem(slot) ?? "[]") as string[];
      } catch {
        return [];
      }
    };
    const check = async () => {
      const raised = read();
      const due = dueReminders(allTasks(Object.values(useStore.getState().notes)), Date.now(), new Set(raised));
      if (!due.length) return;
      const b = await backend();
      for (const r of due) await b.notify(r.title, r.body).catch(() => {});
      try {
        localStorage.setItem(slot, JSON.stringify([...raised, ...due.map((r) => r.key)].slice(-500)));
      } catch {
        // without storage a reminder may repeat after a restart; it is still raised
      }
    };
    void check();
    const timer = setInterval(() => void check(), 30_000);
    return () => clearInterval(timer);
  }, [vault]);
}
