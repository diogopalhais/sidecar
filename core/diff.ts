// What changed in a file a session worked on: how many lines, and the diff.
// A diff has one part for the changes not committed yet, and one for each of
// the session's commits that the folder has checked out, newest first.

import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { GitState } from "./git.ts";
import type { DiffPart, FileChanges } from "./types.ts";

const run = promisify(execFile);
const MAX_FILE = 1024 * 1024; // a new file larger than this is not counted
const MAX_FILES = 500; // new files counted in one repo
const MAX_PATCH = 200_000; // characters of a diff sent to the window
const MAX_COMMITS = 20;

export type Lines = [added: number, removed: number];
type ChangedFile = FileChanges["edited"][number];

const commits = new WeakMap<ChangedFile, { id: string; subject: string }[]>();
/** Keeps a file's commits here, so that the snapshot does not carry them. */
export const setCommits = (f: ChangedFile, list: { id: string; subject: string }[]) => void commits.set(f, list);

/** Reads `git diff --numstat` lines: "12\t3\tpath". A binary file has "-" for both and is left out. Exported for tests. */
export function parseNumstat(output: string, root: string): Map<string, Lines> {
  const out = new Map<string, Lines>();
  for (const line of output.split("\n")) {
    const m = /^(\d+)\t(\d+)\t(.+)$/.exec(line);
    if (m) out.set(join(root, m[3]!), [Number(m[1]), Number(m[2])]);
  }
  return out;
}

const cache = new WeakMap<GitState, Promise<Map<string, Lines>>>();

/** Lines added and removed in each uncommitted file. Read once per git state, which is itself cached for a few seconds. */
export function uncommittedLines(git: GitState): Promise<Map<string, Lines>> {
  let hit = cache.get(git);
  if (!hit) cache.set(git, (hit = readLines(git)));
  return hit;
}

async function readLines(git: GitState): Promise<Map<string, Lines>> {
  if (!git.uncommitted.size) return new Map();
  const args = ["-c", "core.quotePath=false", "diff", "--no-ext-diff", "--no-renames", "--numstat", "HEAD"];
  const out = git.head
    ? await run("git", args, { cwd: git.root, timeout: 5000, maxBuffer: 8 * 1024 * 1024 }).then((r) => parseNumstat(r.stdout, git.root), () => new Map<string, Lines>())
    : new Map<string, Lines>();
  await Promise.all(
    [...git.untracked].slice(0, MAX_FILES).map(async (path) => {
      const n = await lineCount(path);
      if (n !== undefined) out.set(path, [n, 0]);
    }),
  );
  return out;
}

async function lineCount(path: string) {
  const info = await stat(path).catch(() => undefined);
  if (!info?.isFile() || info.size > MAX_FILE) return undefined;
  const body = await readFile(path).catch(() => undefined);
  if (!body || body.includes(0)) return undefined; // gone, or binary
  let n = 0;
  for (const byte of body) if (byte === 10) n++;
  return body.length && body.at(-1) !== 10 ? n + 1 : n;
}

/** The diff of one file from a session's Changes list. */
export async function fileDiff(f: ChangedFile): Promise<DiffPart[]> {
  if (!f.root) throw new Error("This file is not in a git repo, so there is no diff.");
  const root = f.root;
  const git = async (...args: string[]) => {
    const opts = { cwd: root, timeout: 8000, maxBuffer: 32 * 1024 * 1024 };
    // git diff --no-index exits with 1 when the files differ, which is the answer and not a failure.
    return run("git", ["--literal-pathspecs", ...args], opts).then((r) => r.stdout, (e: { code?: unknown; stdout?: string; stderr?: string }) => {
      if (e.code === 1 && e.stdout) return e.stdout;
      throw new Error(e.stderr?.trim().split("\n")[0] || "git could not read the diff.");
    });
  };
  const flags = ["--no-ext-diff", "--no-color", "--no-renames"];
  const parts: DiffPart[] = [];
  if (f.uncommitted) {
    const tracked = (await git("ls-files", "--", f.path)).trim() !== "";
    const head = await git("rev-parse", "--verify", "HEAD").then(() => true, () => false);
    const patch = tracked && head ? await git("diff", ...flags, "HEAD", "--", f.path) : await git("diff", ...flags, "--no-index", "--", "/dev/null", f.path);
    if (patch) parts.push(part("Not committed", patch));
  }
  for (const c of (commits.get(f) ?? []).slice(0, MAX_COMMITS)) {
    const patch = await git("show", ...flags, "--format=", c.id, "--", f.path);
    if (patch) parts.push(part(`${c.id.slice(0, 7)} ${c.subject}`, patch));
  }
  return parts;
}

function part(title: string, patch: string): DiffPart {
  if (/^Binary files /m.test(patch)) return { title, patch: "", binary: true };
  const at = patch.search(/^@@ /m); // the lines before it name the file, which the row already does
  const body = at < 0 ? "" : patch.slice(at);
  return body.length > MAX_PATCH ? { title, patch: body.slice(0, body.lastIndexOf("\n", MAX_PATCH)), cut: true } : { title, patch: body };
}
