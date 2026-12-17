/** What is sent to the model that runs on the person's computer. The notes go only there. */
import type { ChatMessage, Note } from "../../core/types";

/** Characters of notes a question may carry: local models have small windows. */
export const CONTEXT_BUDGET = 12_000;

const SYSTEM =
  "You are the assistant inside a private notes app. Answer only from the notes given. " +
  "If they do not hold the answer, say so. Be brief. Name the note a fact comes from.";

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}\n[…cut]` : text);

export function summaryMessages(note: Note): ChatMessage[] {
  return [
    { role: "system", content: "Summarize the note in at most five short bullet points, then list its open tasks if it has any. Use only what the note says." },
    { role: "user", content: `# ${note.title || "Untitled"}\n\n${clip(note.body, CONTEXT_BUDGET)}` },
  ];
}

/** `notes` best first: each gets what is left of the budget, so the best ones go in whole. */
export function askMessages(question: string, notes: Note[], budget = CONTEXT_BUDGET): ChatMessage[] {
  let left = budget;
  const parts: string[] = [];
  for (const n of notes) {
    if (left < 200) break;
    const text = clip(n.body, left);
    parts.push(`## ${n.title || "Untitled"}\n${text}`);
    left -= text.length;
  }
  return [
    { role: "system", content: SYSTEM },
    { role: "user", content: `Notes:\n\n${parts.join("\n\n") || "(no note matched)"}\n\nQuestion: ${question.trim()}` },
  ];
}
