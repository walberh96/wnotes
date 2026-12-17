import { ChevronsUpDown, CircleStop, Laptop, MessageSquare, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { backend } from "../../../core/backend";
import { useStore } from "../../../core/store";
import { errorText, isCoreError } from "../../../core/types";
import { Button } from "../../../ui/Button";
import { openMenu } from "../../../ui/menuState";
import { TextField } from "../../../ui/TextField";
import { useApply } from "../parts/apply";
import { Group, Row, Said } from "../parts/Row";
import "./assistant.css";

/** What the model server answered when it was asked for its models. */
type Server =
  | { is: "asking" }
  | { is: "up"; models: string[] }
  /** Nothing answered at that address. */
  | { is: "down" }
  /** The core would not ask (the address is not this computer), or the server refused. */
  | { is: "refused"; why: string };

const QUESTION = "In one short sentence, say hello and say what you are.";

/** The local model: where it answers, which one, and a question to try it. */
export function AssistantSection() {
  const endpoint = useStore((s) => s.app.aiEndpoint);
  const model = useStore((s) => s.app.aiModel);
  const [address, setAddress] = useState(endpoint);
  const [addressError, setEndpoint] = useApply();
  const [modelError, setModel] = useApply();
  const [server, setServer] = useState<Server>({ is: "asking" });
  const [test, setTest] = useState<{ running: boolean; answer: string; error?: string }>({ running: false, answer: "" });
  const asked = useRef(0);

  const look = useCallback(async () => {
    const mine = ++asked.current;
    setServer({ is: "asking" });
    let next: Server;
    try {
      next = { is: "up", models: await (await backend()).aiModels() };
    } catch (e) {
      next = isCoreError(e) && e.code === "unavailable" ? { is: "down" } : { is: "refused", why: errorText(e) };
    }
    // only the answer about the address now in force counts
    if (mine === asked.current) setServer(next);
  }, []);

  useEffect(() => void look(), [look]);
  // the field follows the setting: a refused address gives way to the one in force
  useEffect(() => setAddress(endpoint), [endpoint]);

  /** The address applies when the field is left or Enter is pressed, not at every letter. Its
   *  models are asked for once the core has it. */
  const commit = async () => {
    const next = address.trim();
    if (!next || next === endpoint) return setAddress(endpoint);
    if (!(await setEndpoint({ aiEndpoint: next }))) return;
    // an answer belongs to the server that gave it
    setTest({ running: false, answer: "" });
    await look();
  };

  const ask = async () => {
    if (!model) return;
    setTest({ running: true, answer: "" });
    try {
      const b = await backend();
      const answer = await b.aiChat(model, [{ role: "user", content: QUESTION }], (token) =>
        setTest((now) => ({ ...now, answer: now.answer + token })),
      );
      setTest({ running: false, answer });
    } catch (e) {
      if (isCoreError(e) && e.code === "unavailable") setServer({ is: "down" });
      setTest((now) => ({ running: false, answer: now.answer, error: errorText(e) }));
    }
  };

  const stop = () => void backend().then((b) => b.aiStop());

  const models = server.is === "up" ? server.models : [];
  const pickModel = (anchor: Element) =>
    openMenu(
      anchor,
      models.map((name) => ({ label: name, checked: name === model, run: () => void setModel({ aiModel: name }) })),
      "Model",
    );

  return (
    <>
      <Group>
        <p className="ai-promise">
          <Laptop />
          <span>
            <strong>Notes are only ever sent to a model running on this computer.</strong> The assistant talks to a model server here, and the app
            refuses any address that is somewhere else.
          </span>
        </p>
      </Group>

      <Group title="The model">
        <Row
          label="Server address"
          hint="Where the model server answers on this computer. Ollama's own is http://localhost:11434."
          error={addressError ?? (server.is === "refused" ? server.why : null)}
        >
          <TextField
            aria-label="Server address"
            className="mono"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onBlur={() => void commit()}
            onKeyDown={(e) => e.key === "Enter" && void commit()}
          />
        </Row>

        <Row label="Model" hint="One of the models the server has." error={modelError}>
          {server.is === "asking" && <p className="ai-quiet pulse">Asking the server for its models…</p>}
          {server.is === "refused" && <p className="ai-quiet">The models are listed once the address is one on this computer.</p>}
          {server.is === "down" && (
            <div className="ai-how set-wide">
              <p>
                <strong>Nothing answers at that address yet.</strong> To get a model running:
              </p>
              <ol>
                <li>
                  Install Ollama from <code className="set-code selectable">ollama.com</code> and open it.
                </li>
                <li>
                  Pull a model, in a terminal: <code className="set-code selectable">ollama pull llama3.2</code>
                </li>
              </ol>
              <Button size="sm" icon={RefreshCw} onClick={() => void look()}>
                Look again
              </Button>
            </div>
          )}
          {server.is === "up" &&
            (models.length === 0 ? (
              <div className="ai-how set-wide">
                <p>
                  <strong>The server answers, but it has no model yet.</strong> Pull one, in a terminal:{" "}
                  <code className="set-code selectable">ollama pull llama3.2</code>
                </p>
                <Button size="sm" icon={RefreshCw} onClick={() => void look()}>
                  Look again
                </Button>
              </div>
            ) : (
              <>
                <button type="button" className="ai-pick" aria-haspopup="menu" aria-label={`Model: ${model ?? "none chosen"}`} onClick={(e) => pickModel(e.currentTarget)}>
                  <span className={model ? "set-code" : "ai-none"}>{model ?? "Choose a model"}</span>
                  <ChevronsUpDown />
                </button>
                {model !== null && !models.includes(model) && <Said tone="info">The server no longer has “{model}”: choose another.</Said>}
              </>
            ))}
        </Row>

        <Row label="Test" hint="Asks the model one short question, to see that it answers.">
          <div className="set-buttons">
            <Button icon={MessageSquare} disabled={!model || server.is !== "up" || test.running} onClick={() => void ask()}>
              Ask it something
            </Button>
            {test.running && (
              <Button variant="quiet" icon={CircleStop} onClick={stop}>
                Stop
              </Button>
            )}
          </div>
          {(test.running || test.answer) && (
            <div className="ai-answer set-wide" aria-live="polite" aria-busy={test.running}>
              <b>{QUESTION}</b>
              <p>
                {test.answer}
                {test.running && <i className="ai-caret" aria-hidden="true" />}
              </p>
            </div>
          )}
          <Said tone="bad">{server.is === "down" ? null : test.error}</Said>
          {!model && server.is === "up" && models.length > 0 && <p className="ai-quiet">Choose a model first.</p>}
        </Row>
      </Group>
    </>
  );
}
