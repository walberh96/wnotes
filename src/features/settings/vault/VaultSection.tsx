import { KeyRound } from "lucide-react";
import { useState } from "react";
import { useStore } from "../../../core/store";
import { errorText, type Hue } from "../../../core/types";
import { Button } from "../../../ui/Button";
import { HuePicker } from "../../../ui/HuePicker";
import { IconPicker } from "../../../ui/IconPicker";
import { Orb } from "../../../ui/Orb";
import { TextField } from "../../../ui/TextField";
import { Group, Row, Said } from "../parts/Row";
import { MoveVault } from "./MoveVault";
import { PasswordDialog, type PasswordTask } from "./PasswordDialog";
import "./vault.css";

const created = (at: number) => new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(at);

/** The open vault: what it is called and looks like, its password, where it lives, and how
 *  to keep it on two computers. */
export function VaultSection() {
  const vault = useStore((s) => s.current);
  const [name, setName] = useState(vault?.name ?? "");
  const [failed, setFailed] = useState<{ at: "name" | "color" | "icon"; text: string } | null>(null);
  const [task, setTask] = useState<PasswordTask | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  // the vault closed (it was moved, or locked): the sheet is already taking this section away
  if (!vault) return null;

  const describe = async (at: "name" | "color" | "icon", patch: { name?: string; color?: Hue; icon?: string | null }) => {
    try {
      await useStore.getState().describeVault(vault.id, patch);
      setFailed(null);
    } catch (e) {
      setFailed({ at, text: errorText(e) });
    }
  };
  const error = (at: "name" | "color" | "icon") => (failed?.at === at ? failed.text : null);

  /** A name applies when the field is left or Enter is pressed, not at every letter. */
  const commitName = () => {
    if (name.trim() === vault.name) {
      setName(vault.name);
      if (failed?.at === "name") setFailed(null);
    } else void describe("name", { name: name.trim() });
  };

  return (
    <>
      <Group>
        <div className="vt-card" data-hue={vault.color}>
          <Orb hue={vault.color} icon={vault.icon} locked={vault.protected} />
          <div className="vt-card-text">
            <b className="clip" title={vault.name}>
              {vault.name}
            </b>
            <span>
              {vault.protected ? "Protected with a password" : "No password"} · made on {created(vault.created)}
            </span>
          </div>
        </div>
      </Group>

      <Group title="Name and look">
        <Row label="Name" hint="Shown in the list of vaults and in the window's title.">
          <TextField
            aria-label="Name"
            value={name}
            maxLength={60}
            error={error("name")}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => e.key === "Enter" && commitName()}
          />
        </Row>
        <Row label="Color" hint="The vault's color tints its buttons, its marks and this sheet." error={error("color")}>
          <HuePicker label="Color" value={vault.color} onChange={(color) => void describe("color", { color })} />
        </Row>
        <Row label="Icon" hint="Drawn on the vault's orb." error={error("icon")}>
          <IconPicker label="Icon" value={vault.icon} onChange={(icon) => void describe("icon", { icon })} />
        </Row>
      </Group>

      <Group title="Password">
        <Row
          label="Password"
          hint={
            vault.protected
              ? "The notes are encrypted with it. It is asked each time the vault is opened."
              : "This vault has no password: it opens for anyone who can use this computer, and its notes are not encrypted."
          }
        >
          <div className="set-buttons">
            {vault.protected ? (
              <>
                <Button onClick={() => setTask("change")}>Change…</Button>
                <Button onClick={() => setTask("remove")}>Remove…</Button>
              </>
            ) : (
              <Button onClick={() => setTask("add")}>Add a password…</Button>
            )}
          </div>
          <Said>{said}</Said>
        </Row>
        {vault.protected && (
          <Row label="Recovery key" hint="The way back in if the password is lost. A new key replaces the one you have, which stops working.">
            <Button icon={KeyRound} onClick={() => setTask("recovery")}>
              Make a new recovery key…
            </Button>
          </Row>
        )}
      </Group>

      <Group title="Where it lives">
        <Row label="Folder" hint="Select the path to copy it.">
          <code className="set-code selectable vt-path">{vault.path}</code>
          <MoveVault vault={vault} />
        </Row>
      </Group>

      <Group title="On two computers">
        <ol className="vt-steps set-text">
          <li>
            Move this vault into a folder that <strong>iCloud Drive, Dropbox, OneDrive or Syncthing</strong> already syncs.
          </li>
          <li>
            On the other computer, choose <strong>Add a vault from a folder</strong> in the list of vaults and pick that folder.
          </li>
        </ol>
        <p className="set-text vt-why">
          {vault.protected
            ? "The vault travels encrypted: the sync service only ever sees locked files."
            : "This vault has no password, so its notes travel as readable text: add one and they travel encrypted."}{" "}
          Each computer writes a file of its own, so two of them never change the same file and nothing conflicts.
        </p>
      </Group>

      <PasswordDialog task={task} onClose={() => setTask(null)} onDone={setSaid} />
    </>
  );
}
