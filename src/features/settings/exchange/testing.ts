/** For the tests of this folder: a note and a notebook with only what a test names. */
import type { Folder, Note } from "../../../core/types";

export const note = (id: string, over: Partial<Note> = {}): Note => ({
  id,
  folder: null,
  title: id,
  body: "",
  icon: null,
  color: null,
  pinned: false,
  archived: false,
  template: false,
  daily: null,
  created: 0,
  updated: 0,
  deleted: null,
  ...over,
});

export const folder = (id: string, parent: string | null = null): Folder => ({ id, name: id, parent, order: 0, icon: null, color: null });

export const byId = <T extends { id: string }>(list: T[]): Record<string, T> => Object.fromEntries(list.map((x) => [x.id, x]));
