import { CalendarDays, LayoutDashboard, ListChecks, Lock, PanelLeft, Search, SlidersHorizontal, Waypoints } from "lucide-react";
import { useStore, type Screen } from "../../core/store";
import { Enter } from "../../ui/Enter";
import { Orb } from "../../ui/Orb";
import { lock, toggleNavigator } from "../actions";
import { useLayout } from "../layout";
import { openDialog, ui, useUi } from "../ui";
import { useArrival } from "./arrival";
import { DockButton } from "./DockButton";
import "./frame.css";

const SCREENS: { screen: Screen; label: string; icon: typeof Lock }[] = [
  { screen: "notes", label: "Board", icon: LayoutDashboard },
  { screen: "tasks", label: "Tasks", icon: ListChecks },
  { screen: "calendar", label: "Calendar", icon: CalendarDays },
  { screen: "map", label: "Map", icon: Waypoints },
];

/** The window's left edge: the vaults as orbs, the screens, search, and what closes the vault. */
export function Dock() {
  const vaults = useStore((s) => s.vaults);
  const current = useStore((s) => s.current);
  const screen = useStore((s) => s.screen);
  const navigator = useLayout().navigator;
  // while the unlock plays, the flying orb is this vault's marker
  const landing = useUi((s) => s.flood !== null);
  const delay = useArrival();

  return (
    <nav className="dock" aria-label="Vaults and screens">
      <div className="dock-vaults">
        {vaults.map((v) => {
          const on = v.id === current?.id;
          return (
            <button
              key={v.id}
              type="button"
              className={`vorb ${on ? "on" : ""} ${on && landing ? "landing" : ""}`}
              aria-label={on ? `${v.name} (open)` : `Close this vault and go to ${v.name}`}
              aria-current={on ? "true" : undefined}
              data-tip={v.name}
              data-tip-side="right"
              onClick={() => !on && void lock(v.id)}
            >
              <Orb hue={v.color} icon={on ? v.icon : null} locked={v.protected} />
            </button>
          );
        })}
      </div>
      <Enter x={-14} order={1} delay={delay} className="dock-group">
        {SCREENS.map((s) => (
          <DockButton key={s.screen} icon={s.icon} label={s.label} current={screen === s.screen} onClick={() => useStore.getState().setScreen(s.screen)} />
        ))}
        <DockButton icon={Search} label="Search" command="search" onClick={() => ui({ palette: "all" })} />
      </Enter>
      <span className="dock-space" />
      <Enter x={-14} order={3} delay={delay} className="dock-group">
        <DockButton icon={PanelLeft} label="Navigator" command="navigator.toggle" pressed={navigator} onClick={toggleNavigator} />
        <DockButton icon={SlidersHorizontal} label="Settings" command="settings.open" onClick={() => openDialog({ kind: "settings" })} />
        <DockButton icon={Lock} label="Lock vault" command="vault.lock" onClick={() => void lock()} />
      </Enter>
    </nav>
  );
}
