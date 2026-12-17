import { ArrowLeft, FolderInput, Lock, Plus, TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { backend } from "../../core/backend";
import { useStore } from "../../core/store";
import { errorText } from "../../core/types";
import { Button } from "../../ui/Button";
import { spring, stagger } from "../../ui/motion";
import { toast } from "../../ui/toastState";
import { openDialog, ui, useUi } from "../ui";
import { sayNoPassword } from "./open";
import { Unlock } from "./Unlock";
import { VaultItem } from "./VaultItem";
import { VaultTrouble } from "./VaultTrouble";
import "./vaults.css";

async function addFromFolder() {
  try {
    const dir = await (await backend()).pickFolder("Choose a vault's folder");
    if (!dir) return;
    const before = new Set(useStore.getState().vaults.map((v) => v.id));
    await useStore.getState().addVault(dir);
    const added = useStore.getState().vaults.find((v) => !before.has(v.id));
    toast(added ? `“${added.name}” was added to the list` : "The vault was added to the list", { tone: "ok" });
    if (added && !added.protected && added.status === "ok") sayNoPassword();
  } catch (e) {
    toast(errorText(e), { tone: "bad" });
  }
}

/** The first screen: every vault of this computer as an orb in its hue. Picking one brings it
 *  to the center and asks for its password. `leaving`: the unlock's flood is covering it. */
export function Picker({ leaving }: { leaving: boolean }) {
  const status = useStore((s) => s.status);
  const vaults = useStore((s) => s.vaults);
  const bootError = useStore((s) => s.bootError);
  const closedReason = useStore((s) => s.closedReason);
  const pickedId = useUi((s) => s.picked);
  const dialog = useUi((s) => s.dialog);
  const picked = vaults.find((v) => v.id === pickedId) ?? null;
  const row = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState({ dx: 0, dy: 0 });
  const pickedAt = vaults.findIndex((v) => v.id === pickedId);

  // the picked orb goes to the middle of the first row, whatever row and place it was in
  useLayoutEffect(() => {
    const el = pickedId ? row.current?.querySelector<HTMLElement>(`[data-slot="${CSS.escape(pickedId)}"]`) : null;
    if (!el || !row.current) return;
    setShift({ dx: row.current.clientWidth / 2 - (el.offsetLeft + el.offsetWidth / 2), dy: -el.offsetTop });
  }, [pickedId, vaults.length]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && useUi.getState().picked && !useUi.getState().flood) ui({ picked: null });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const booting = status === "booting";
  const empty = !booting && vaults.length === 0;

  return (
    <div
      className={`picker ${picked ? "picked" : ""} ${leaving ? "flooding" : ""}`}
      inert={leaving || dialog !== null || undefined}
      onPointerDown={(e) => {
        // a click on the ground lets go of the picked vault
        if (picked && e.target === e.currentTarget) ui({ picked: null });
      }}
    >
      {picked && (
        <Button className="pk-back" variant="quiet" size="sm" icon={ArrowLeft} onClick={() => ui({ picked: null })}>
          All vaults
        </Button>
      )}
      {closedReason && (
        <div className="pk-error pk-closed" role="alert">
          <Lock />
          <span className="selectable">
            <b>The vault was closed.</b> {closedReason}
          </span>
          <Button size="sm" onClick={() => useStore.getState().dismissClosed()}>
            OK
          </Button>
        </div>
      )}
      {bootError && (
        <div className="pk-error" role="alert">
          <TriangleAlert />
          <span className="selectable">WNotes could not read its vaults: {bootError}</span>
          <Button size="sm" onClick={() => void useStore.getState().boot()}>
            Try again
          </Button>
        </div>
      )}

      <div className="pk-stage">
        {empty ? (
          <motion.div className="pk-empty" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={spring.pop}>
            <button type="button" className="pk-first" aria-label="New vault" onClick={() => openDialog({ kind: "new-vault" })}>
              <Plus />
            </button>
            <h2>Create your first vault</h2>
            <p>A vault is a folder of notes on this computer, encrypted with a password only you know. No account, no cloud.</p>
            <div className="pk-f">
              <Button variant="primary" icon={Plus} onClick={() => openDialog({ kind: "new-vault" })}>
                New vault
              </Button>
              <Button icon={FolderInput} onClick={() => void addFromFolder()}>
                Add a vault from a folder
              </Button>
            </div>
          </motion.div>
        ) : (
          <>
            <div className="pk-h">
              <h2>{booting ? "Opening WNotes…" : "Open a vault"}</h2>
              <p>Each vault is encrypted on this computer. No account, no cloud.</p>
            </div>
            <div className="pk-orbs" ref={row} data-count={vaults.length > 8 ? "many" : vaults.length > 4 ? "some" : "few"}>
              {booting
                ? [0, 1, 2].map((i) => <span key={i} className="pk-ghost pulse" />)
                : vaults.map((v, i) => (
                    <motion.div
                      key={v.id}
                      className="pk-slot"
                      data-slot={v.id}
                      initial={{ opacity: 0, scale: 0.6, y: 18 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={{ ...spring.pop, delay: i * stagger.orb }}
                    >
                      <VaultItem vault={v} picked={v.id === pickedId} shift={shift} side={pickedAt < 0 ? 0 : Math.sign(i - pickedAt)} onPick={() => ui({ picked: v.id })} />
                    </motion.div>
                  ))}
            </div>
            <div className="pk-under">
              {picked && (picked.status === "damaged" || picked.status === "missing" ? <VaultTrouble vault={picked} /> : <Unlock key={picked.id} vault={picked} />)}
            </div>
            <div className="pk-f">
              <Button icon={Plus} onClick={() => openDialog({ kind: "new-vault" })} disabled={booting}>
                New vault
              </Button>
              <Button icon={FolderInput} onClick={() => void addFromFolder()} disabled={booting}>
                Add a vault from a folder
              </Button>
            </div>
          </>
        )}
      </div>

      {!empty && !booting && (
        <div className="pk-n">
          <Lock />
          {vaults.length === 1 ? "1 vault on this computer" : `${vaults.length} vaults on this computer`}
        </div>
      )}
    </div>
  );
}
