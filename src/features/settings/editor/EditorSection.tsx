import { useStore } from "../../../core/store";
import type { AppSettings } from "../../../core/types";
import { Toggle } from "../../../ui/Toggle";
import { useApply } from "../parts/apply";
import { Group, Row } from "../parts/Row";
import { Segmented } from "../parts/Segmented";
import { Slider } from "../parts/Slider";
import { Sample } from "./Sample";

const FACES: { value: AppSettings["editorFont"]; label: string }[] = [
  { value: "sans", label: "Sans" },
  { value: "serif", label: "Serif" },
  { value: "mono", label: "Mono" },
];

/** The face, the size and the column of a note's text, with a sample that follows them. */
export function EditorSection() {
  const font = useStore((s) => s.app.editorFont);
  const size = useStore((s) => s.app.editorSize);
  const width = useStore((s) => s.app.editorWidth);
  const spellcheck = useStore((s) => s.app.spellcheck);
  const [fontError, setFont] = useApply();
  const [sizeError, setSize] = useApply();
  const [widthError, setWidth] = useApply();
  const [spellError, setSpell] = useApply();

  return (
    <>
      <Group>
        <Sample font={font} size={size} width={width} />
      </Group>
      <Group title="Text">
        <Row label="Typeface" hint="The face of a note's running text. Code is always monospaced." error={fontError}>
          <Segmented label="Typeface" value={font} options={FACES} onChange={(editorFont) => void setFont({ editorFont })} />
        </Row>
        <Row label="Size" hint="The height of the text, from 13 to 22 pixels." error={sizeError}>
          <Slider label="Size" value={size} min={13} max={22} unit="px" say={(v) => `${v} pixels`} onChange={(editorSize) => void setSize({ editorSize })} />
        </Row>
        <Row label="Line width" hint="The most characters a line holds before it wraps, from 56 to 100." error={widthError}>
          <Slider
            label="Line width"
            value={width}
            min={56}
            max={100}
            unit="characters"
            say={(v) => `${v} characters`}
            onChange={(editorWidth) => void setWidth({ editorWidth })}
          />
        </Row>
      </Group>
      <Group title="Spelling">
        <Row label="Check spelling" hint="Underlines the words your system's dictionary does not know, as you write." error={spellError}>
          <Toggle checked={spellcheck} onChange={(on) => void setSpell({ spellcheck: on })}>
            <span className="sr-only">Check spelling</span>
          </Toggle>
        </Row>
      </Group>
    </>
  );
}
