/** Menus, the toolbar and cards are drawn on <body>, where no sheet clips them. The layer carries
 *  the note's hue, which they would otherwise lose by leaving the note's element. */
import type { Extension } from "@codemirror/state";
import { tooltips, ViewPlugin } from "@codemirror/view";
import { el } from "./host";

export function layer(): Extension {
  const host = el("div", "wn-layer");
  return [
    tooltips({ parent: host, position: "fixed" }),
    ViewPlugin.define((view) => {
      document.body.append(host);
      const sync = () => host.style.setProperty("--hue", getComputedStyle(view.dom).getPropertyValue("--hue"));
      const frame = requestAnimationFrame(sync);
      view.dom.addEventListener("pointerenter", sync);
      view.dom.addEventListener("focusin", sync);
      return {
        destroy() {
          cancelAnimationFrame(frame);
          view.dom.removeEventListener("pointerenter", sync);
          view.dom.removeEventListener("focusin", sync);
          host.remove();
        },
      };
    }),
  ];
}

/** A menu's quick way out: CodeMirror removes it at once, so a copy fades in its place. */
export function leave(dom: HTMLElement) {
  const host = document.querySelector(".wn-layer");
  if (!host) return;
  const ghost = dom.cloneNode(true) as HTMLElement;
  ghost.classList.add("wn-leaving");
  host.append(ghost);
  ghost.addEventListener("animationend", () => ghost.remove());
  // in case the animation never runs (a hidden window)
  setTimeout(() => ghost.remove(), 400);
}
