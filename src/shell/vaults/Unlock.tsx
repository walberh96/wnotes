import { useAnimate } from "motion/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorText, isCoreError, type VaultEntry } from "../../core/types";
import { shake, wait } from "../../ui/motion";
import { openDialog } from "../ui";
import { openFromPicker } from "./open";
import { PasswordField } from "./PasswordField";
import { useCountdown } from "./useCountdown";
import "./vaults.css";

/** Under the picked vault: its password field, or its opening when it has none. */
export function Unlock({ vault }: { vault: VaultEntry }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [until, setUntil] = useState(0);
  const left = useCountdown(until);
  const [scope, animate] = useAnimate<HTMLFormElement>();
  const input = useRef<HTMLInputElement>(null);

  const open = async (password: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await openFromPicker(vault, password);
    } catch (e) {
      setBusy(false);
      setValue("");
      setError(errorText(e));
      if (isCoreError(e) && e.code === "too-many-attempts") setUntil(Date.now() + (e.wait ?? 30) * 1000);
      if (scope.current) void animate(scope.current, { x: shake.x }, shake.transition);
      requestAnimationFrame(() => input.current?.focus());
    }
  };

  // a vault without a password opens by itself, a beat after its orb reaches the center
  useEffect(() => {
    if (vault.protected) return;
    const timer = setTimeout(() => void open(null), wait.pick);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault.id, vault.protected]);

  // once the wait is over the field is ready again
  useEffect(() => {
    if (until && left === 0) {
      setUntil(0);
      setError(null);
      input.current?.focus();
    }
  }, [until, left]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value && !busy && left === 0) void open(value);
  };

  const legacy = vault.status === "legacy" ? "From an older version of WNotes. Opening it converts it; the old file is kept." : null;

  if (!vault.protected) {
    return (
      <div className="pw" data-hue={vault.color}>
        {error ? (
          <>
            <p className="pw-note bad" role="alert">
              {error}
            </p>
            <button type="button" className="linkbtn" onClick={() => void open(null)}>
              Try again
            </button>
          </>
        ) : (
          <p className="pw-note">{legacy ?? "Opening…"}</p>
        )}
      </div>
    );
  }

  return (
    <form ref={scope} className="pw" data-hue={vault.color} onSubmit={submit}>
      <PasswordField ref={input} value={value} onChange={setValue} label={`Password for ${vault.name}`} busy={busy} disabled={left > 0} />
      {left > 0 ? (
        <p className="pw-note bad" role="alert">
          Too many attempts. Try again in <b>{left} s</b>.
        </p>
      ) : error ? (
        <p className="pw-note bad" role="alert">
          {error}
        </p>
      ) : (
        <p className="pw-note">{legacy ?? "Press Enter to unlock"}</p>
      )}
      <button type="button" className="linkbtn pw-forgot" onClick={() => openDialog({ kind: "forgot", id: vault.id })}>
        Forgot the password?
      </button>
    </form>
  );
}
