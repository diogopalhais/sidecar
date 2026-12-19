// A plan file lets a session show its steps when it has no task tools: a
// markdown checklist at ~/.claude/sidecar/plans/<sessionId>.md, written by the
// session itself.
//
//   - [x] Spec and interview          done
//   - [~] Progress list per session   in progress (also [>])
//   - [ ] Session detail              pending
//
// Any other line is ignored.

import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Step } from "./types.ts";

export const PLANS = join(homedir(), ".claude", "sidecar", "plans");

const cache = new Map<string, { mtime: number; steps: Step[] }>();

export function parsePlan(text: string): Step[] {
  const steps: Step[] = [];
  for (const line of text.split("\n")) {
    const m = /^\s*[-*]\s+\[([ xX~>])\]\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    const mark = m[1]!;
    steps.push({
      id: String(steps.length + 1),
      subject: m[2]!,
      status: mark === " " ? "pending" : mark === "~" || mark === ">" ? "in_progress" : "completed",
    });
  }
  return steps;
}

/** The steps in the session's plan file, or undefined when it has none. */
export async function readPlan(sessionId: string): Promise<Step[] | undefined> {
  const path = join(PLANS, `${sessionId}.md`);
  try {
    const { mtimeMs } = await stat(path);
    const hit = cache.get(path);
    if (hit && hit.mtime === mtimeMs) return hit.steps;
    const steps = parsePlan(await readFile(path, "utf8"));
    cache.set(path, { mtime: mtimeMs, steps });
    return steps;
  } catch {
    cache.delete(path);
    return undefined;
  }
}
