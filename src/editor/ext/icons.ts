/** lucide-react's icons as plain SVG nodes, for widgets and menus that CodeMirror draws without React. */
import type { LucideIcon } from "lucide-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const cache = new Map<LucideIcon, string>();

export function icon(Icon: LucideIcon, size = 16): SVGElement {
  let html = cache.get(Icon);
  if (!html) {
    html = renderToStaticMarkup(createElement(Icon, { strokeWidth: 1.75, "aria-hidden": true }));
    cache.set(Icon, html);
  }
  const host = document.createElement("span");
  host.innerHTML = html;
  const svg = host.firstElementChild as SVGElement;
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  return svg;
}
