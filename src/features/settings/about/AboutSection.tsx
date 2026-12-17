import { HardDrive, ServerOff, UserX } from "lucide-react";
import { useMemo } from "react";
import { useStore } from "../../../core/store";
import { Orb } from "../../../ui/Orb";
import { defaultBackupDir } from "../backups/backups";
import { Group } from "../parts/Row";
import "./about.css";

/** What WNotes is, which version, and where its data is on this computer. */
export function AboutSection() {
  const vaults = useStore((s) => s.vaults);
  const hue = useStore((s) => s.current?.color ?? "coral");
  const backupDir = useStore((s) => s.app.backupDir);
  const backups = useMemo(() => backupDir ?? defaultBackupDir(vaults), [backupDir, vaults]);

  return (
    <>
      <Group>
        <div className="ab-mark" data-hue={hue}>
          <Orb hue={hue} />
          <div>
            <h4>
              WNotes <span className="ab-version">version {__APP_VERSION__}</span>
            </h4>
            <p>
              Notes and task lists in Markdown, kept in vaults that live on your computer and that a password encrypts. A color for every notebook,
              and nothing between you and what you write.
            </p>
          </div>
        </div>
      </Group>

      <Group title="Yours alone">
        <ul className="ab-facts">
          <li>
            <UserX />
            <span>
              <b>No account.</b> There is nothing to sign up for and nothing to sign in to.
            </span>
          </li>
          <li>
            <ServerOff />
            <span>
              <b>No server.</b> WNotes never sends your notes anywhere. Syncing, if you want it, is a folder you choose.
            </span>
          </li>
          <li>
            <HardDrive />
            <span>
              <b>On this computer.</b> Every vault is a folder you can see, copy and back up.
            </span>
          </li>
        </ul>
      </Group>

      <Group title="Where your data is">
        <ul className="ab-places">
          {vaults.map((vault) => (
            <li key={vault.id}>
              <span className="dot" data-hue={vault.color} />
              <b className="clip" title={vault.name}>
                {vault.name}
              </b>
              <code className="set-code selectable">{vault.path}</code>
            </li>
          ))}
          {vaults.length === 0 && <li className="ab-none">No vault yet.</li>}
          {backups && (
            <li>
              <span className="dot" data-hue="slate" />
              <b>Backups</b>
              <code className="set-code selectable">{backups}</code>
            </li>
          )}
        </ul>
      </Group>
    </>
  );
}
