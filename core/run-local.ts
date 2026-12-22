// Whether a session's project can run on this Mac, and with which command. The
// command comes from the project's own files: the
// dev, start or serve script in package.json, or a dev or run target in a
// Makefile. The session's folder comes first, then the top of its repo.

import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { repoRoot } from "./git.ts";
import type { LocalRun } from "./types.ts";

const SCRIPTS = ["dev", "start", "serve"];
const TARGETS = ["dev", "run"];
const MANAGERS = ["pnpm", "npm", "yarn", "bun"];
const LOCKS: [string, string][] = [
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
  ["package-lock.json", "npm"],
];
const TTL = 10_000;

const cache = new Map<string, { at: number; value: Promise<LocalRun | undefined> }>();

/** How to run the project a session works in. Kept for 10 seconds. */
export function localRun(cwd: string, now = Date.now()): Promise<LocalRun | undefined> {
  const hit = cache.get(cwd);
  if (hit && now - hit.at < TTL) return hit.value;
  const value = find(cwd);
  cache.set(cwd, { at: now, value });
  return value;
}

async function find(cwd: string): Promise<LocalRun | undefined> {
  const top = (await repoRoot(cwd)) ?? cwd;
  for (const dir of new Set([cwd, top])) {
    const run = (await fromPackage(dir, top)) ?? (await fromMakefile(dir));
    if (run) return run;
  }
  return undefined;
}

const read = (path: string) => readFile(path, "utf8").catch(() => undefined);
const exists = (path: string) => access(path).then(() => true, () => false);

async function fromPackage(dir: string, top: string): Promise<LocalRun | undefined> {
  const pkg = parse(await read(join(dir, "package.json")));
  const name = SCRIPTS.find((s) => typeof pkg?.scripts?.[s] === "string" && pkg.scripts[s].trim());
  if (!pkg || !name) return undefined;
  const places = [...new Set([dir, top])]; // a workspace package has its lockfile at the top
  const manager = await managerOf(places);
  const needs = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length > 0;
  const installed = (await Promise.all(places.flatMap((p) => [exists(join(p, "node_modules")), exists(join(p, ".pnp.cjs"))]))).some(Boolean);
  const start = `${manager} run ${name}`;
  // A new worktree has no packages yet.
  return { dir, command: needs && !installed ? `${manager} install && ${start}` : start, script: pkg.scripts[name] };
}

async function managerOf(places: string[]) {
  for (const place of places) {
    const named = String(parse(await read(join(place, "package.json")))?.packageManager ?? "").split("@")[0]!;
    if (MANAGERS.includes(named)) return named;
    for (const [file, manager] of LOCKS) if (await exists(join(place, file))) return manager;
  }
  return "npm";
}

async function fromMakefile(dir: string): Promise<LocalRun | undefined> {
  const text = await read(join(dir, "Makefile"));
  const target = TARGETS.find((t) => new RegExp(`^${t}[ \\t]*:(?!=)`, "m").test(text ?? ""));
  return target ? { dir, command: `make ${target}`, script: "" } : undefined;
}

function parse(text?: string): any {
  try {
    const value = JSON.parse(text ?? "");
    return value && typeof value === "object" ? value : undefined;
  } catch {
    return undefined; // no file, or it is being written
  }
}
