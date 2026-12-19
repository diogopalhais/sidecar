// Background jobs, from Claude Code's own job records in ~/.claude/jobs/<id>/:
// state.json holds the job now (name, state, your request, its result, the PRs
// it opened, the shells it runs) and timeline.jsonl every change of state.
// The format is internal to Claude Code, so every field is optional.

import { open, readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Job } from "./types.ts";

const JOBS = join(homedir(), ".claude", "jobs");
const TAIL = 32 * 1024; // the end of timeline.jsonl holds the recent changes
const KEEP = 12; // timeline entries kept

const cache = new Map<string, { mtimeMs: number; job: Job | undefined }>();

export async function readJobs(): Promise<Job[]> {
  let ids: string[] = [];
  try {
    ids = await readdir(JOBS);
  } catch {
    return [];
  }
  const jobs: Job[] = [];
  for (const id of ids) {
    const dir = join(JOBS, id);
    const info = await stat(join(dir, "state.json")).catch(() => undefined);
    if (!info) continue;
    const hit = cache.get(id);
    if (hit && hit.mtimeMs === info.mtimeMs) {
      if (hit.job) jobs.push(hit.job);
      continue;
    }
    const job = await readJob(id, dir).catch(() => undefined);
    cache.set(id, { mtimeMs: info.mtimeMs, job });
    if (job) jobs.push(job);
  }
  return jobs;
}

async function readJob(id: string, dir: string): Promise<Job | undefined> {
  const s = JSON.parse(await readFile(join(dir, "state.json"), "utf8"));
  if (!s || typeof s !== "object") return undefined;
  return toJob(id, s, await tail(join(dir, "timeline.jsonl")));
}

/** Builds a Job from state.json and the last lines of timeline.jsonl. Exported for tests. */
export function toJob(id: string, s: any, timelineLines: string[]): Job {
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const time = (v: unknown) => (typeof v === "string" ? Date.parse(v) || 0 : typeof v === "number" ? v : 0);
  const flags: string[] = Array.isArray(s.respawnFlags) ? s.respawnFlags : [];
  const modeAt = flags.indexOf("--permission-mode");

  const timeline: Job["timeline"] = [];
  for (const line of timelineLines.reverse()) {
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const entry = { at: time(e.at), state: String(e.state ?? ""), detail: str(e.detail) };
    const prev = timeline.at(-1);
    if (prev && prev.state === entry.state && prev.detail === entry.detail) continue; // a repeat
    timeline.push(entry);
    if (timeline.length >= KEEP) break;
  }

  const links: Job["links"] = (Array.isArray(s.children) ? s.children : [])
    .filter((c: any) => typeof c?.href === "string" && /^https?:\/\//.test(c.href))
    .map((c: any) => {
      const pr = c.href.match(/\/pull\/(\d+)/);
      return { kind: String(c.kind ?? "link"), url: c.href, label: pr ? `PR #${pr[1]}` : String(c.kind ?? "link") };
    });

  return {
    id: str(s.daemonShort) ?? id,
    name: str(s.name),
    state: str(s.state) ?? "working",
    detail: str(s.detail),
    intent: str(s.intent),
    result: str(s.output?.result),
    links,
    tasks: (Array.isArray(s.fan) ? s.fan : [])
      .filter((t: any) => typeof t?.label === "string")
      .map((t: any) => ({ kind: String(t.kind ?? "task"), label: t.label, startedAt: typeof t.startedAt === "number" ? t.startedAt : undefined })),
    tokens: typeof s.tokens === "number" ? s.tokens : undefined,
    createdAt: time(s.createdAt),
    updatedAt: time(s.updatedAt) || time(s.lastTerminalAt),
    permissionMode: modeAt >= 0 ? str(flags[modeAt + 1]) : undefined,
    timeline,
    sessionIds: [str(s.sessionId), str(s.resumeSessionId)].filter((x): x is string => !!x),
    cwd: str(s.cwd),
  };
}

async function tail(path: string): Promise<string[]> {
  try {
    const handle = await open(path, "r");
    try {
      const { size } = await handle.stat();
      const start = Math.max(0, size - TAIL);
      const buffer = Buffer.alloc(size - start);
      await handle.read(buffer, 0, buffer.length, start);
      const lines = buffer.toString("utf8").split("\n").filter(Boolean);
      return start > 0 ? lines.slice(1) : lines; // the first line may be cut
    } finally {
      await handle.close();
    }
  } catch {
    return [];
  }
}
