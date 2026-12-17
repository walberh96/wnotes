/** The demo's notes: enough of them, linked like a real vault, added through the store. */
import { alive } from "../../core/select";
import { useStore } from "../../core/store";
import type { Hue } from "../../core/types";

/** A note to add: its title, its notebook's name, and the titles it links to. */
type Row = [title: string, notebook: string, links?: string[]];

const week = (day: string, next: string): Row => [`Weekly sync · ${day}`, "Meetings", [`Weekly sync · ${next}`]];

/** About sixty notes with the sample vault's own: three hubs, a long chain of weekly syncs, and a few notes with no link. */
const STUDIO: Row[] = [
  ["Sync engine design", "Atlas", ["Atlas 2.0 release plan", "Conflict resolution", "Offline queue", "Lamport clocks"]],
  ["Conflict resolution", "Atlas", ["Lamport clocks"]],
  ["Offline queue", "Atlas"],
  ["Lamport clocks", "Atlas"],
  ["Feature flags", "Atlas", ["Atlas 2.0 release plan"]],
  ["Canary rollout", "Atlas", ["Feature flags", "Atlas 2.0 release plan", "Error budget"]],
  ["Error budget", "Atlas", ["On-call handbook"]],
  ["On-call handbook", "Atlas", ["Rollback runbook", "Incident: sync stall"]],
  ["Incident: sync stall", "Atlas", ["Sync engine design", "Postmortem template"]],
  ["Postmortem template", "Atlas"],
  ["API surface freeze", "Atlas", ["Atlas 2.0 release plan"]],
  ["Staging data migration", "Atlas", ["Atlas 2.0 release plan", "API surface freeze"]],
  ["Support dry run", "Atlas", ["Atlas 2.0 release plan", "Weekly sync · Dec 14"]],

  week("Dec 7", "Dec 14"),
  week("Nov 30", "Dec 7"),
  week("Nov 23", "Nov 30"),
  week("Nov 16", "Nov 23"),
  week("Nov 9", "Nov 16"),
  week("Nov 2", "Nov 9"),
  week("Oct 26", "Nov 2"),
  week("Oct 19", "Oct 26"),
  ["Design review · November", "Meetings", ["Homepage redesign", "Brand voice"]],
  ["Launch retro agenda", "Meetings", ["Atlas 2.0 release plan", "Postmortem template"]],
  ["Quarterly planning", "Meetings", ["Roadmap 2027", "Atlas 2.0 release plan", "Homepage redesign"]],
  ["One on one with Ana", "Meetings"],

  ["Homepage redesign", "Website", ["Website copy, second pass", "Brand voice", "Pricing page", "Launch announcement"]],
  ["Brand voice", "Website", ["Quotes worth keeping"]],
  ["Pricing page", "Website", ["Customer interviews"]],
  ["Launch announcement", "Website", ["Atlas 2.0 release plan", "Brand voice"]],
  ["Customer interviews", "Website", ["Ideas for onboarding"]],
  ["SEO checklist", "Website", ["Homepage redesign"]],
  ["Changelog page", "Website", ["Launch announcement", "Homepage redesign"]],
  ["Docs navigation", "Website", ["Homepage redesign"]],
  ["Press kit", "Website"],

  ["Designing Data-Intensive Applications", "Reading", ["Reading list", "Lamport clocks", "Conflict resolution"]],
  ["The Art of Doing Science", "Reading", ["Reading list"]],
  ["A Pattern Language", "Reading", ["Reading list", "Garden plan for spring"]],
  ["Thinking in Systems", "Reading", ["Reading list", "Feedback loops"]],
  ["How Buildings Learn", "Reading", ["Reading list", "A Pattern Language"]],
  ["The Elements of Typographic Style", "Reading", ["Reading list", "Brand voice"]],
  ["Shape Up", "Reading", ["Reading list", "Roadmap 2027"]],
  ["Local-first software", "Reading", ["Reading list", "Sync engine design", "Offline queue"]],
  ["Highlights: CRDT papers", "Reading", ["Local-first software", "Conflict resolution"]],
  ["Poems to reread", "Reading"],

  ["Roadmap 2027", "Ideas", ["Ideas for onboarding", "Plugin system"]],
  ["Ideas for onboarding", "Ideas"],
  ["Plugin system", "Ideas", ["Rust ownership, in my words"]],
  ["Feedback loops", "Ideas", ["Error budget"]],
  ["Note graph experiments", "Ideas", ["Plugin system", "Feedback loops"]],
  ["Keyboard-first interface", "Ideas", ["Ideas for onboarding"]],
  ["Spring planting calendar", "Ideas", ["Garden plan for spring"]],
  ["Compost notes", "Ideas", ["Garden plan for spring"]],
  ["Seed order", "Ideas", ["Spring planting calendar"]],
  ["Gift ideas", "Ideas"],
  ["Podcast pitch", "Ideas"],
  ["Rainy day list", "Ideas"],
];

/** A vault with notes and not one link: what the map shows before the first `[[`. */
const UNLINKED: Row[] = [
  ["Groceries", "Home"],
  ["Paint colors for the hall", "Home"],
  ["Bike repair log", "Home"],
  ["Trip to Lisbon", "Travel"],
  ["Packing list", "Travel"],
  ["Train times", "Travel"],
  ["Restaurants to try", "Travel"],
  ["Books of the year", "Reading"],
  ["Podcast queue", "Reading"],
  ["Birthday ideas", "Home"],
  ["Loose thought", ""],
  ["Phone numbers", ""],
];

const HUES: Hue[] = ["coral", "mint", "sky", "amber", "orchid"];
const FIRST = ["Notes on", "Plan for", "Review of", "Draft:", "Questions about", "Ideas for", "Log of", "Summary of", "Sketch of", "Report on"];
const SECOND = ["the launch", "onboarding", "pricing", "the roadmap", "search", "sync", "the editor", "backups", "the garden", "typography", "caching", "interviews", "the budget", "hiring", "the offsite", "metrics"];

/** `count` notes linked the way a vault grows: most to an older note of their notebook (the oldest
 *  become hubs), some across notebooks, one long chain, and about one in eight with no link. */
function generated(count: number, notebooks: string[]): Row[] {
  let seed = 11;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const rows: Row[] = [];
  const inBook = new Map<string, string[]>(notebooks.map((n) => [n, []]));
  for (let i = 0; i < count; i++) {
    const notebook = notebooks[Math.floor(random() * random() * notebooks.length)];
    const title = `${FIRST[i % FIRST.length]} ${SECOND[(i * 7 + Math.floor(i / FIRST.length)) % SECOND.length]} ${i + 1}`;
    const mates = inBook.get(notebook)!;
    const links: string[] = [];
    if (i < 24 && i > 0) links.push(rows[i - 1][0]);
    else if (random() > 0.13) {
      // the square pulls toward the oldest notes of the notebook: those become its hubs
      if (mates.length) links.push(mates[Math.floor(random() ** 2.6 * mates.length)]);
      if (rows.length && (random() < 0.22 || !mates.length)) links.push(rows[Math.floor(random() * rows.length)][0]);
    }
    rows.push([title, notebook, links]);
    mates.push(title);
  }
  return rows;
}

/** Adds the demo's notes to the open vault. `total`: how many living notes it ends with; none: the curated sixty. */
export function seed(kind: "studio" | "unlinked", total?: number) {
  const s = useStore.getState;
  const folderOf = (name: string) => {
    if (!name) return null;
    const found = Object.values(s().folders).find((f) => f.name === name);
    return found?.id ?? s().createFolder(name, null, HUES[Object.keys(s().folders).length % HUES.length]);
  };
  const have = Object.values(s().notes).filter(alive).length;
  const rows =
    kind === "unlinked" ? UNLINKED : total ? generated(Math.max(0, total - have), ["Atlas", "Website", "Meetings", "Reading", "Ideas"]) : STUDIO;
  for (const [title, notebook, links = []] of rows) {
    const body = links.length ? `Goes with ${links.map((l) => `[[${l}]]`).join(", ")}.` : "Nothing links here yet.";
    s().createNote({ title, body, folder: folderOf(notebook), pinned: false, template: false });
  }
  // making a note opens it: the demo starts with none open
  s().closeNote();
}
