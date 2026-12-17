import { useStore } from "../../../core/store";
import { Toggle } from "../../../ui/Toggle";
import { useApply } from "../parts/apply";
import { Group, Row } from "../parts/Row";
import { Segmented } from "../parts/Segmented";

/** Minutes of quiet before a protected vault closes; 0 is never. */
const AFTER = [
  { value: 0, label: "Never" },
  { value: 1, label: "1 min" },
  { value: 5, label: "5 min" },
  { value: 15, label: "15 min" },
  { value: 30, label: "30 min" },
  { value: 60, label: "1 hour" },
];

/** When a vault closes by itself, and what the window lets others see. */
export function PrivacySection() {
  const minutes = useStore((s) => s.app.autoLockMinutes);
  const onSleep = useStore((s) => s.app.lockOnSleep);
  const screen = useStore((s) => s.app.privacyScreen);
  const [minutesError, setMinutes] = useApply();
  const [sleepError, setSleep] = useApply();
  const [screenError, setScreen] = useApply();

  return (
    <>
      <Group title="Lock">
        <Row
          label="Lock when idle"
          hint="Closes a vault that has a password after this long without a key press or a pointer move. A warning shows 30 seconds before."
          error={minutesError}
        >
          <Segmented label="Lock when idle" value={minutes} options={AFTER} onChange={(autoLockMinutes) => void setMinutes({ autoLockMinutes })} />
        </Row>
        <Row label="Lock after sleep" hint="Closes a vault that has a password when the computer wakes from sleep." error={sleepError}>
          <Toggle checked={onSleep} onChange={(lockOnSleep) => void setSleep({ lockOnSleep })}>
            <span className="sr-only">Lock after sleep</span>
          </Toggle>
        </Row>
      </Group>
      <Group title="Privacy">
        <Row
          label="Privacy screen"
          hint="Blurs the notes while the window is not in front, and keeps it out of screenshots, recordings and screen sharing."
          error={screenError}
        >
          <Toggle checked={screen} onChange={(privacyScreen) => void setScreen({ privacyScreen })}>
            <span className="sr-only">Privacy screen</span>
          </Toggle>
        </Row>
      </Group>
    </>
  );
}
