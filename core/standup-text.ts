// The standup as plain text, to paste in a chat. Pure, so the window uses it.

import { firstSentence } from "./suggest.ts";
import type { Standup, StandupProject } from "./types.ts";

/** What is only on this Mac: "3 files not committed, 1 commit not pushed". */
export function localWork(p: Pick<StandupProject, "uncommitted" | "ahead">): string | undefined {
  const text = [
    p.uncommitted > 0 && `${p.uncommitted} ${p.uncommitted === 1 ? "file" : "files"} not committed`,
    p.ahead > 0 && `${p.ahead} ${p.ahead === 1 ? "commit" : "commits"} not pushed`,
  ].filter(Boolean).join(", ");
  return text || undefined;
}

const LINES = 6; // of one list; the rest are counted
const LENGTH = 100; // a commit's subject can be a paragraph
const short = (text: string) => (text.length > LENGTH ? `${text.slice(0, LENGTH - 1).trimEnd()}…` : text);

export function standupText(s: Standup): string {
  return s.projects
    .map((p) => {
      const local = localWork(p);
      const ref = (x: { number?: number }) => (x.number ? ` (#${x.number})` : "");
      const part = (name: string, lines: string[]) => 
        lines.length ? [`${name}:`, ...lines.slice(0, LINES).map((l) => `- ${l}`), ...(lines.length > LINES ? [`- and ${lines.length - LINES} more`] : [])] : [];
      return [
        p.name,
        ...part("Shipped", p.shipped.map((x) => `${short(x.title)}${ref(x)}`)),
        ...part("Open", [...p.open.map((x) => `${short(x.title)}${ref(x)}${x.draft ? ", draft" : ""}`), ...(local ? [local] : [])]),
        ...part("Worked on", p.sessions.map((x) => (x.text ? `${x.title}: ${firstSentence(x.text)}` : x.title))),
        ...part("Left for later", p.later.map((x) => x.title)),
      ].join("\n");
    })
    .join("\n\n");
}
