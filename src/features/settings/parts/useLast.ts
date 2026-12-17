import { useRef } from "react";

/** The last value that was not null: what a dialog shows stays while it fades out. */
export function useLast<T>(value: T | null): T | null {
  const last = useRef(value);
  if (value !== null) last.current = value;
  return last.current;
}
