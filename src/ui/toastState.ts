/** Short messages at the bottom of the window. */
import { create } from "zustand";

export interface ToastItem {
  id: string;
  text: string;
  tone?: "info" | "ok" | "bad";
  action?: { label: string; run(): void };
  /** When there is more than one answer; a `quiet` one is drawn as a plain button. */
  actions?: { label: string; run(): void; quiet?: boolean }[];
  /** Stays until it is dismissed. */
  sticky?: boolean;
}

export const useToasts = create<{ items: ToastItem[] }>(() => ({ items: [] }));

let count = 0;

/** Shows a message; with the `id` of one on screen it replaces that one. */
export function toast(text: string, options: Partial<Omit<ToastItem, "text">> = {}): string {
  const item: ToastItem = { id: options.id ?? `toast-${++count}`, text, ...options };
  useToasts.setState((s) => ({
    items: s.items.some((t) => t.id === item.id) ? s.items.map((t) => (t.id === item.id ? item : t)) : [...s.items, item],
  }));
  return item.id;
}

export const dismissToast = (id: string) => useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) }));
