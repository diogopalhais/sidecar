// A plan that is ready to start: the markdown file a session writes when you
// ask it for a plan, in ~/.claude/plans/<sessionId>-drafts/. The card shows it
// with a "Start plan" button until you start or hide it. Which plans those
// are is kept in ~/.claude/ward/started-plans.json, by session and by the
// time the plan was written, so a plan written again shows again.

import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DATA_DIR } from "./data-dir.ts";
import type { ReadyPlan } from "./types.ts";

const DRAFTS = join(homedir(), ".claude", "plans");
const STARTED = join(DATA_DIR, "started-plans.json");
const KEEP = 200; // sessions remembered

const cache = new Map<string, ReadyPlan>();

/** The title and the parts: the first heading, and the headings one level below it. */
export function parsePlanFile(text: string): { title?: string; parts: string[] } {
  const clean = (s: string) => s.replace(/[*`]/g, "").replace(/^\d+[.)]\s+/, "").trim();
  let title: string | undefined;
  const parts: string[] = [];
  let code = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) code = !code;
    const m = code ? null : /^(#{1,2})\s+(.+?)\s*#*$/.exec(line);
    if (!m) continue;
    if (m[1] === "#") title ??= clean(m[2]!);
    else parts.push(clean(m[2]!));
  }
  return { title, parts };
}

/** The session's newest plan, unless it was started or hidden since it was written. */
export async function readyPlan(sessionId: string, drafts = DRAFTS, started = STARTED): Promise<ReadyPlan | undefined> {
  if (!/^[\w-]+$/.test(sessionId)) return undefined;
  const dir = join(drafts, `${sessionId}-drafts`);
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith(".md"));
  const files = await Promise.all(names.map(async (n) => ({ path: join(dir, n), at: (await stat(join(dir, n)).catch(() => undefined))?.mtimeMs ?? 0 })));
  const newest = files.sort((a, b) => b.at - a.at)[0];
  if (!newest?.at) return undefined;
  if (((await readStarted(started))[sessionId] ?? 0) >= newest.at) return undefined;
  const hit = cache.get(newest.path);
  if (hit?.updatedAt === newest.at) return hit;
  const text = await readFile(newest.path, "utf8").catch(() => "");
  if (!text.trim()) return undefined;
  const { title, parts } = parsePlanFile(text);
  const plan = { path: newest.path, title: title ?? "Plan", parts, updatedAt: newest.at };
  cache.set(newest.path, plan);
  return plan;
}

/** The session wrote a plan, whether or not you started it. */
export async function hasPlan(sessionId: string, drafts = DRAFTS) {
  if (!/^[\w-]+$/.test(sessionId)) return false;
  return (await readdir(join(drafts, `${sessionId}-drafts`)).catch(() => [] as string[])).some((n) => n.endsWith(".md"));
}

/** Remembers that a plan was started or hidden. */
export async function settlePlan(sessionId: string, plan: ReadyPlan, started = STARTED) {
  const all = await readStarted(started);
  delete all[sessionId]; // goes to the end: the oldest are dropped first
  all[sessionId] = plan.updatedAt;
  await mkdir(dirname(started), { recursive: true });
  await writeFile(started, `${JSON.stringify(Object.fromEntries(Object.entries(all).slice(-KEEP)), null, 2)}\n`);
}

async function readStarted(path: string): Promise<Record<string, number>> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return {};
  }
}

const GO = String.raw`(?:start|begin|go|go ahead|proceed|implement|build)`;
const START = new RegExp(String.raw`^(?:(?:ok|okay|yes|yep|sure|great|perfect|please|now)[\s,.!]*)*(?:${GO}(?:\s+(?:with|the|this|it|plan|implementing|implementation|building|now|please))*)?[\s.!]*$`, "i");

/** True for a message that only says to start, such as "start" or "ok, go ahead": you can also type it. */
export function saysStart(prompt: string) {
  return !!prompt.trim() && START.test(prompt.trim());
}

export function startPrompt(plan: ReadyPlan) {
  return [
    `Start implementing the plan in ${plan.path} now. I approve it.`,
    "",
    "Read the file again first, because I may have edited it. Do the work in the order it gives, and add its parts to your task list so I can follow. Leave the plan file as it is.",
    "If something in it is unclear or turns out to be wrong, ask me before you go a different way. Ask me at the points where the plan says you need my approval.",
  ].join("\n");
}
