import { FolderOpen, History } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { backend } from "../../../core/backend";
import { useStore } from "../../../core/store";
import { errorText, type AppSettings, type BackupMeta } from "../../../core/types";
import { whenFull } from "../../../shell/when";
import { Button } from "../../../ui/Button";
import { spring } from "../../../ui/motion";
import { useApply } from "../parts/apply";
import { bytes, count } from "../parts/format";
import { Group, Row, Said } from "../parts/Row";
import { Segmented } from "../parts/Segmented";
import { defaultBackupDir, groupBackups, withBackup } from "./backups";
import { RestoreDialog } from "./RestoreDialog";
import "./backups.css";

const EVERY: { value: AppSettings["backupEvery"]; label: string }[] = [
  { value: "never", label: "Never" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
];

/** Where backups go, how often, one made now, and the list to restore from. */
export function BackupsSection() {
  const dir = useStore((s) => s.app.backupDir);
  const every = useStore((s) => s.app.backupEvery);
  const vaults = useStore((s) => s.vaults);
  const open = useStore((s) => (s.status === "open" ? s.current : null));
  const [dirError, setDir] = useApply();
  const [everyError, setEvery] = useApply();
  const [pickError, setPickError] = useState<string | null>(null);

  const [list, setList] = useState<BackupMeta[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<{ id?: string; said?: string; error?: string }>({});
  const [asked, setAsked] = useState<BackupMeta | null>(null);
  const [restored, setRestored] = useState<string | null>(null);

  // only the answer to the last question counts: the folder may change while one is on its way
  const asking = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asking.current;
    setList(null);
    try {
      const found = await (await backend()).listBackups();
      if (mine !== asking.current) return;
      setList(found);
      setListError(null);
    } catch (e) {
      if (mine !== asking.current) return;
      setList([]);
      setListError(errorText(e));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const groups = useMemo(() => groupBackups(list ?? [], open?.id ?? null), [list, open]);
  const fallback = useMemo(() => defaultBackupDir(vaults), [vaults]);

  /** The list is the folder's: once the core has the new folder, it is read again from there. */
  const moveTo = async (backupDir: string | null) => {
    if (await setDir({ backupDir })) await load();
  };

  const choose = async () => {
    setPickError(null);
    try {
      const picked = await (await backend()).pickFolder("Choose the folder for backups");
      if (picked) await moveTo(picked);
    } catch (e) {
      setPickError(errorText(e));
    }
  };

  const backUp = async () => {
    setMaking(true);
    setMade({});
    try {
      // a backup copies what is on disk: what was just written in a note goes there first
      await useStore.getState().flush();
      if (useStore.getState().save === "error") throw new Error("Your latest changes could not be saved, so a backup made now would miss them.");
      const backup = await (await backend()).backupNow();
      setList((now) => withBackup(now ?? [], backup));
      setMade({ id: backup.id, said: `“${backup.vaultName}” was backed up just now: ${bytes(backup.size)}.` });
    } catch (e) {
      setMade({ error: errorText(e) });
    } finally {
      setMaking(false);
    }
  };

  return (
    <>
      <Group title="Where and how often">
        <Row label="Folder" hint="Each backup is a whole copy of a vault, as encrypted as the vault itself." error={dirError ?? pickError}>
          <p className="bk-dir">
            <code className="set-code selectable">{dir ?? fallback ?? "The “backups” folder beside the app's own vaults"}</code>
            {dir === null && <span className="bk-default">Default</span>}
          </p>
          <div className="set-buttons">
            <Button icon={FolderOpen} onClick={() => void choose()}>
              Choose a folder…
            </Button>
            {dir !== null && (
              <Button variant="quiet" onClick={() => void moveTo(null)}>
                Use the default
              </Button>
            )}
          </div>
        </Row>
        <Row
          label="Automatic backups"
          hint="Made when a vault closes, if its newest backup is older than that. The seven newest are kept, then one a week for four weeks."
          error={everyError}
        >
          <Segmented label="Automatic backups" value={every} options={EVERY} onChange={(backupEvery) => void setEvery({ backupEvery })} />
        </Row>
        <Row label="Back up now" hint={open ? `Copies “${open.name}” as it is at this moment.` : "Open a vault to back it up."}>
          <Button icon={History} loading={making} disabled={!open} onClick={() => void backUp()}>
            Back up now
          </Button>
          <Said>{made.said}</Said>
          <Said tone="bad">{made.error}</Said>
        </Row>
      </Group>

      <Group title="Backups">
        <Said>{restored}</Said>
        <Said tone="bad">{listError}</Said>
        {list === null ? (
          <p className="bk-empty pulse">Looking in the backup folder…</p>
        ) : groups.length === 0 ? (
          !listError && <p className="bk-empty">No backup yet. The first one is made when a vault closes, or with “Back up now”.</p>
        ) : (
          groups.map((group) => {
            const vault = vaults.find((v) => v.id === group.vault);
            return (
              <section key={group.vault} className="bk-group" aria-label={`Backups of ${group.name}`}>
                <h5>
                  <span className="dot" data-hue={vault?.color ?? "slate"} />
                  <b className="clip">{group.name}</b>
                  <span>{count(group.backups.length, "backup")}</span>
                  {!vault && <span>· not in the list of vaults</span>}
                </h5>
                <ul>
                  <AnimatePresence initial={false}>
                    {group.backups.map((backup) => (
                      <motion.li
                        key={backup.id}
                        layout="position"
                        className="bk-row"
                        data-fresh={backup.id === made.id || undefined}
                        // the mark is for its arrival: a row that is moved later does not arrive again
                        onAnimationEnd={() => setMade((now) => ({ ...now, id: undefined }))}
                        initial={{ opacity: 0, y: -14, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0 }}
                        transition={spring.pop}
                      >
                        <History />
                        <time dateTime={new Date(backup.at).toISOString()}>{whenFull(backup.at)}</time>
                        <span className="bk-size">{bytes(backup.size)}</span>
                        <Button size="sm" onClick={() => setAsked(backup)} aria-label={`Restore ${group.name} from ${whenFull(backup.at)}`}>
                          Restore…
                        </Button>
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              </section>
            );
          })
        )}
      </Group>

      <RestoreDialog backup={asked} onClose={() => setAsked(null)} onDone={setRestored} />
    </>
  );
}
