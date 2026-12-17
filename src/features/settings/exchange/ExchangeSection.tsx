import { useStore } from "../../../core/store";
import { Group } from "../parts/Row";
import { ExportFlow } from "./ExportFlow";
import { ImportFlow } from "./ImportFlow";
import { ShareNotes } from "./ShareNotes";
import "./exchange.css";

/** Notes in and out of the open vault: import, export, print, and encrypted files to share. */
export function ExchangeSection() {
  const open = useStore((s) => s.status === "open");
  if (!open) {
    return (
      <Group>
        <p className="set-text ex-closed">Notes come into a vault and go out of one: open a vault to import or export.</p>
      </Group>
    );
  }
  return (
    <>
      <Group title="Import">
        <ImportFlow />
      </Group>
      <ExportFlow />
      <ShareNotes />
    </>
  );
}
