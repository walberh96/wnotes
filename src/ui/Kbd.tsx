import { useStore } from "../core/store";
import { formatKeys } from "./keys";
import "./controls.css";

/** A shortcut as the person's keyboard names it. */
export function Kbd({ keys }: { keys: string }) {
  const platform = useStore((s) => s.platform);
  return <kbd className="kbd">{formatKeys(keys, platform)}</kbd>;
}
