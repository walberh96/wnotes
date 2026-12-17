import { VAULT_ICONS } from "./icons";

/** The icon a vault, a notebook or a note carries, by the name it stores; nothing when it has none. */
export function Glyph({ name, className }: { name: string | null | undefined; className?: string }) {
  const Icon = name ? VAULT_ICONS[name] : undefined;
  return Icon ? <Icon className={className} aria-hidden="true" /> : null;
}
