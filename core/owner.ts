// Whether a change in a repo is this session's. A change made through Bash has
// no record, only a time, and other agents work in the same repos at the same
// time. So a change counts only when:
//   - it was made while a command of this session that names that repo ran, and
//   - in a repo that is not this session's own, no agent that lives there was
//     running a command there at that moment, and
//   - no other agent changed that file with its edit tools.

import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { rootFor } from "./files.ts";
import { repoRoot } from "./git.ts";
import { duringRun, type OtherSession, type ShellRun } from "./shell.ts";

export interface Owner {
  /** The repos this session's commands named. */
  roots: Set<string>;
  /** True when something that happened in `root` at `at` is this session's. Give `path` for a file that is not committed yet. */
  mine(root: string, at: number, path?: string): boolean;
}

export async function ownerOf(cwd: string, shell: ShellRun[], others: OtherSession[], now: number): Promise<Owner> {
  const [own, runs, rest] = await Promise.all([
    repoRoot(cwd),
    byRoot(shell),
    Promise.all(others.map(async (o) => ({ own: await repoRoot(o.cwd), runs: o.shell, edited: await realPaths(o) }))),
  ]);
  // Only the agents that live in a repo this session visited, and only their commands there.
  const residents = new Map<string, ShellRun[]>();
  for (const o of rest) {
    if (!o.own || o.own === own || !runs.has(o.own)) continue;
    residents.set(o.own, [...(residents.get(o.own) ?? []), ...((await byRoot(o.runs)).get(o.own) ?? [])]);
  }
  return {
    roots: new Set(runs.keys()),
    mine: (root, at, path) =>
      duringRun(runs.get(root) ?? [], at, now) &&
      !duringRun(residents.get(root) ?? [], at, now) &&
      !(path && rest.some((o) => o.edited.has(path))),
  };
}

/** The runs that name each repo. */
async function byRoot(shell: ShellRun[]): Promise<Map<string, ShellRun[]>> {
  const out = new Map<string, ShellRun[]>();
  const found = await Promise.all(shell.map(async (r) => new Set(await Promise.all(r.paths.map(rootFor)))));
  shell.forEach((r, i) => {
    for (const root of found[i]!) {
      if (!root) continue;
      const list = out.get(root);
      if (list) list.push(r);
      else out.set(root, [r]);
    }
  });
  return out;
}

const real = new Map<string, Promise<string>>();

/** git reports real paths, so a file edited through a link must be compared by its own. */
async function realPaths(o: OtherSession): Promise<Set<string>> {
  return new Set(
    await Promise.all(
      [...o.edited].map((raw) => {
        const path = resolve(o.cwd, raw);
        let hit = real.get(path);
        if (!hit) real.set(path, (hit = realpath(path).catch(() => (real.delete(path), path))));
        return hit;
      }),
    ),
  );
}
