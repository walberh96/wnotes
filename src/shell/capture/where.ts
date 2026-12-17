/** Which window gets the quick-capture page. */

/**
 * Inside the app only the window the core made for it, named `capture`: a `#capture` in the
 * main window's address (a link in a note could put it there) changes nothing. In a plain
 * browser there are no windows to tell apart, so the address decides and the page can be
 * looked at in development.
 */
export function isCaptureWindow(native: boolean, label: string | null, hash: string): boolean {
  return native ? label === "capture" : hash === "#capture";
}
