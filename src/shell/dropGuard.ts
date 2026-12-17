/**
 * A file dropped on the window where nothing takes files must not make the WebView leave the
 * app for that file. The editor takes its own drops and says so (`preventDefault`); whatever
 * reaches the window unanswered is cancelled here, and shown as not droppable.
 */
export function guardDrops() {
  const stop = (e: DragEvent) => {
    if (e.defaultPrevented || !e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "none";
  };
  window.addEventListener("dragover", stop);
  window.addEventListener("drop", stop);
}
