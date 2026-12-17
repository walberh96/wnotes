/**
 * A development page: the map alone, on the stand-in's sample vault with enough notes and links
 * for a real graph (map-demo.html). In the address:
 *   ?n=600           that many notes, to check it stays smooth
 *   ?state=nolinks   a vault with notes and no link; ?state=empty   a vault with no notes
 *   ?view=local      the small map of one note (&note=Its title)
 *   ?w=900           the frame's width, 1280 when not given
 */
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/onest";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SAMPLE_PASSWORD } from "../../core/memory";
import { useStore } from "../../core/store";
import "../../ui/base.css";
import "../../ui/tokens.css";
import { Tooltips } from "../../ui/Tooltip";
import { LocalMap, MapScreen } from "./index";
import { seed } from "./sample";

const params = new URLSearchParams(location.search);
const state = params.get("state");

function Demo() {
  const active = useStore((s) => s.active);
  const first = useStore((s) => Object.values(s.notes).find((n) => n.title === (params.get("note") ?? "Atlas 2.0 release plan"))?.id);
  if (params.get("view") === "local") {
    // as in the strip beside a note: the map follows the note that is open
    const id = active ?? first;
    return (
      <aside className="demo-strip">
        <h4 className="eyebrow">Linked notes</h4>
        {id && <LocalMap noteId={id} />}
      </aside>
    );
  }
  return (
    <div className="demo-frame" style={{ width: Number(params.get("w")) || undefined }}>
      <MapScreen />
      <Tooltips />
    </div>
  );
}

async function start() {
  const s = useStore.getState;
  await s().boot();
  // "Personal" is the stand-in's vault with no notes; "Studio" has the sample ones
  const vault = s().vaults.find((v) => v.name === (state ? "Personal" : "Studio"))!;
  await s().openVault(vault.id, vault.protected ? SAMPLE_PASSWORD : null);
  if (state === "nolinks") seed("unlinked");
  else if (!state) seed("studio", Number(params.get("n")) || undefined);
  s().setScreen("map");
  // the store is at hand, to look at and to drive from a check script
  (window as unknown as { __wn: typeof useStore }).__wn = useStore;
  createRoot(document.getElementById("root")!).render(
    // as the app does: effects run twice in development, which a map that cleans up after itself survives
    <StrictMode>
      <Demo />
    </StrictMode>,
  );
}

void start();
