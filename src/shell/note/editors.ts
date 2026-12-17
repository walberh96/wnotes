/** The editors on screen, by note: the outline asks one to go to a line. */
import type { RefObject } from "react";
import type { EditorHandle } from "../../editor";
import type { Id } from "../../core/types";

export const editors = new Map<Id, RefObject<EditorHandle | null>>();
