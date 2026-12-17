/** Prints a document from outside it: the page a note exports as forbids scripts inside
 *  itself, so its own `print()` is called from here. */
export function printHtml(html: string): Promise<void> {
  // the frame of the last print, if its `afterprint` never came
  document.querySelectorAll("iframe.ex-print").forEach((old) => old.remove());
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    // out of sight but laid out: an engine prints nothing of a frame that is `display: none`
    frame.className = "ex-print";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    // one more lock: nothing in the note's page can run a script, open a window or leave the
    // frame; same-origin so its `print()` can be called from here, modals for the print dialog
    frame.setAttribute("sandbox", "allow-same-origin allow-modals");
    frame.srcdoc = html;
    // `load` comes after the page's pictures: none is missing on paper
    frame.addEventListener("load", () => {
      const page = frame.contentWindow;
      if (!page) return reject(new Error("The note could not be prepared for printing."));
      page.addEventListener("afterprint", () => frame.remove(), { once: true });
      page.focus();
      page.print();
      resolve();
    });
    document.body.append(frame);
  });
}
