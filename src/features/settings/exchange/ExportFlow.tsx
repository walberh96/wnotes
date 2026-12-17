import { FolderOutput, Printer } from "lucide-react";
import { useMemo, useState } from "react";
import { backend } from "../../../core/backend";
import { useStore } from "../../../core/store";
import { errorText } from "../../../core/types";
import { Button } from "../../../ui/Button";
import { Choices } from "../parts/Choices";
import { count } from "../parts/format";
import { Group, Row, Said } from "../parts/Row";
import { exportFiles, printable, type ExportFormat } from "./files";
import { printHtml } from "./print";
import { exportChoices, type ExportWhat } from "./scope";

const FORMATS: { value: ExportFormat; label: string; detail: string }[] = [
  { value: "markdown-front", label: "Markdown, with front matter", detail: "One .md file per note, opening with its title, dates and tags. Obsidian and most apps read them." },
  { value: "markdown", label: "Markdown, plain", detail: "One .md file per note: the note's text and nothing before it." },
  { value: "html", label: "HTML", detail: "One page per note, to open in any browser. A note with attachments gets a folder of its own." },
];

/** Export: what, as what, where; then how many files were written. And one note on paper. */
export function ExportFlow() {
  const notes = useStore((s) => s.notes);
  const folders = useStore((s) => s.folders);
  const attachments = useStore((s) => s.attachments);
  const scope = useStore((s) => s.scope);
  const selected = useStore((s) => s.selected);
  const open = useStore((s) => (s.active ? (s.notes[s.active] ?? null) : null));
  const choices = useMemo(() => exportChoices({ notes, folders, scope, selected }), [notes, folders, scope, selected]);

  const [asked, setAsked] = useState<ExportWhat>("vault");
  const [format, setFormat] = useState<ExportFormat>("markdown-front");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok?: string; bad?: string }>({});
  const [printError, setPrintError] = useState<string | null>(null);
  // a choice that emptied meanwhile (the selection was cleared) gives way to the first that holds notes
  const choice = choices.find((c) => c.what === asked && c.notes.length) ?? choices.find((c) => c.notes.length) ?? choices[0];

  const run = async () => {
    setSaid({});
    setBusy(true);
    try {
      const b = await backend();
      const dir = await b.pickFolder("Choose the folder to export into");
      // the dialog was closed: nothing is written
      if (!dir) return;
      const files = exportFiles(choice.notes, Object.values(folders), Object.values(attachments), format);
      await b.writeExport(dir, files);
      const copies = files.filter((f) => "attachment" in f).length;
      const pages = files.length - copies;
      setSaid({
        ok: `${count(files.length, "file")} written to ${dir}: ${count(pages, "note")}${copies ? ` and ${count(copies, "attachment")}` : ""}.`,
      });
    } catch (e) {
      setSaid({ bad: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const print = async () => {
    if (!open) return;
    setPrintError(null);
    try {
      const s = useStore.getState();
      await printHtml(printable(open, Object.values(s.attachments), (id) => s.attachmentUrl(`wn-blob:${id}`)));
    } catch (e) {
      setPrintError(errorText(e));
    }
  };

  return (
    <>
      <Group title="Export">
        <Row label="What" hint="The notes that are written out.">
          <Choices<ExportWhat>
            label="What to export"
            value={choice.what}
            options={choices.map((c) => ({ value: c.what, label: c.label, detail: c.detail, disabled: c.notes.length === 0 }))}
            onChange={setAsked}
          />
        </Row>
        <Row label="As" hint="The kind of file each note becomes.">
          <Choices<ExportFormat> label="Export as" value={format} options={FORMATS} onChange={setFormat} />
        </Row>
        <Row label="Where" hint="The notebooks become folders inside the one you choose.">
          <Button icon={FolderOutput} loading={busy} disabled={choice.notes.length === 0} onClick={() => void run()}>
            Export {count(choice.notes.length, "note")} to a folder…
          </Button>
          <Said>{said.ok}</Said>
          <Said tone="bad">{said.bad}</Said>
        </Row>
      </Group>

      <Group title="On paper">
        <Row
          label="Print or save as PDF"
          hint={
            open
              ? `The note that is open, “${open.title.trim() || "Untitled"}”. The print dialog of your system can save it as a PDF.`
              : "Open a note first: the one in front is what prints."
          }
          error={printError}
        >
          <Button icon={Printer} disabled={!open} onClick={() => void print()}>
            Print or save as PDF…
          </Button>
        </Row>
      </Group>
    </>
  );
}
