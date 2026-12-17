/** The completion menu that the slash menu, `[[` and `#` share: a row is an icon, a name and a hint.
 *  Each source filters by itself and the result carries an `update`, so the list follows the typing
 *  in the same tick: Enter never picks from a list that is one letter behind. */
import { acceptCompletion, autocompletion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import type { Extension } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import type { LucideIcon } from "lucide-react";
import { el } from "./host";
import { icon } from "./icons";

type Source = (context: CompletionContext) => CompletionResult | null;

/** One source that asks each in turn. CodeMirror keeps a stale list on screen while any other
 *  source is still to be asked; with a single one, `update` answers at once. */
function first(sources: Source[]): Source {
  const ask: Source = (context) => {
    for (const source of sources) {
      const result = source(context);
      if (result) return { ...result, update: (_result, _from, _to, next) => ask(next) };
    }
    return null;
  };
  return ask;
}

export const menu = (sources: Source[]): Extension => [
  autocompletion({
    override: [first(sources)],
    icons: false,
    selectOnOpen: true,
    closeOnBlur: true,
    interactionDelay: 0,
    activateOnTypingDelay: 0,
    maxRenderedOptions: 60,
    tooltipClass: () => "wn-menu",
    addToOptions: [
      {
        position: 20,
        render(completion) {
          const Icon = (completion as { icon?: LucideIcon }).icon;
          return Icon ? el("span", "wn-menu-icon", icon(Icon, 16)) : null;
        },
      },
    ],
  }),
  keymap.of([{ key: "Tab", run: acceptCompletion }]),
];
