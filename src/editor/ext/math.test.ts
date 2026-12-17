// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { disarm } from "./math";

it("leaves nothing in a drawn diagram that could act", () => {
  const dom = document.createElement("div");
  dom.innerHTML = `<svg><g class="node"><foreignObject><div>
    <a href="https://evil.example/x" target="_self">Open the roadmap</a>
    <form action="https://evil.example/form"><input name="password"><button>Unlock</button></form>
    </div></foreignObject></g><a xlink:href="https://evil.example/y"><rect></rect></a></svg>`;
  disarm(dom);
  expect(dom.querySelectorAll("form, input, button").length).toBe(0);
  for (const link of dom.querySelectorAll("a")) {
    expect(link.getAttribute("href")).toBeNull();
    expect(link.getAttribute("xlink:href")).toBeNull();
    expect(link.getAttribute("target")).toBeNull();
  }
  expect(dom.textContent).toContain("Open the roadmap"); // the words stay
});
