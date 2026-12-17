import { List, Maximize, RotateCcw, Search } from "lucide-react";
import type { KeyboardEvent } from "react";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { Enter } from "../../ui/Enter";
import { TextField } from "../../ui/TextField";
import { Toggle } from "../../ui/Toggle";
import type { Notebook } from "./model";

interface Props {
  query: string;
  /** How many notes the query found. */
  hits: number;
  onQuery(query: string): void;
  /** Enter in the search: fly to the next match. */
  onNext(): void;
  notebooks: Notebook[];
  /** The legend entry that is on; `null` for none. */
  notebook: string | null;
  onNotebook(key: string | null): void;
  loose: boolean;
  /** How many notes have no link at all. */
  looseCount: number;
  onLoose(on: boolean): void;
  onList(at: Element): void;
  onFit(): void;
  onReset(): void;
}

/** Over the graph: the search, the legend of notebooks, the switch for notes with no link, and the camera's buttons. */
export function MapBar(p: Props) {
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Enter") p.onNext();
    else if (e.key === "Escape" && p.query) {
      // the first Esc empties the search; the next one is the window's
      e.stopPropagation();
      p.onQuery("");
    }
  };

  return (
    <header className="map-bar">
      <Enter y={-10} order={0}>
        <TextField
          className="map-find"
          icon={Search}
          placeholder="Find a note"
          aria-label="Find a note on the map"
          value={p.query}
          onChange={(e) => p.onQuery(e.target.value)}
          onKeyDown={keys}
          right={p.query.trim() ? <span className="map-hits">{p.hits || "None"}</span> : null}
        />
      </Enter>
      <Enter y={-10} order={2} className="map-legend-in">
        <div className="map-legend" role="group" aria-label="Notebooks">
          {p.notebooks.map((n) => (
            <Chip
              key={n.key}
              on={p.notebook === n.key}
              hue={n.hue ?? undefined}
              count={n.count}
              data-tip={p.notebook === n.key ? "Show every notebook" : `Only ${n.name} and what it links to`}
              onClick={() => p.onNotebook(p.notebook === n.key ? null : n.key)}
            >
              {!n.hue && <i className="dot map-plain" />}
              {n.name}
            </Chip>
          ))}
        </div>
      </Enter>
      <Enter y={-10} order={5} className="map-tools">
        <Toggle checked={p.loose} onChange={p.onLoose} disabled={!p.looseCount}>
          Unlinked <span className="map-n">{p.looseCount}</span>
        </Toggle>
        <Button size="sm" icon={List} aria-label="List" aria-haspopup="dialog" data-tip="Every note as a list" onClick={(e) => p.onList(e.currentTarget)}>
          <span className="map-word">List</span>
        </Button>
        <Button size="sm" icon={Maximize} keys="0" aria-label="Fit" data-tip="Fit every note in view" onClick={p.onFit}>
          <span className="map-word">Fit</span>
        </Button>
        <Button size="sm" icon={RotateCcw} aria-label="Reset layout" data-tip="Let go of moved notes and lay the map out again" onClick={p.onReset}>
          <span className="map-word">Reset layout</span>
        </Button>
      </Enter>
    </header>
  );
}
