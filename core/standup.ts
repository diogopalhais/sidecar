// The last two days, per project, for the Standup panel: what shipped (merged
// pull requests, and your commits on the default branch that came without
// one), what is still open, and what each session worked on. Sessions come
// from their transcripts, so ended ones count too; the rest from git on this
// Mac and from GitHub through `gh`.

import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { commonDir, gitState } from "./git.ts";
import { graphql, message } from "./github.ts";
import { tail } from "./launch.ts";
import { parseGithubRemote } from "./repo.ts";
import { Reports } from "./reports.ts";
import { firstSentence } from "./suggest.ts";
import { SUMMARIZER_DIR } from "./summarize.ts";
import type { Shipped, Standup, StandupProject, StandupSession } from "./types.ts";

const run = promisify(execFile);
const PROJECTS = join(homedir(), ".claude", "projects");
const WINDOW = 48 * 60 * 60_000;
const TAIL = 4 * 1024 * 1024; // the title, the recap and the last reply are near the end
const KEEP = 60_000;

let last: { at: number; value: Promise<Standup> } | undefined;

/** The last 48 hours. Kept for a minute, and shared by the pages that ask at the same time. */
export function standup(now = Date.now()): Promise<Standup> {
  if (!last || now - last.at > KEEP) {
    const value = build(now);
    last = { at: now, value };
    value.catch(() => (last = undefined));
  }
  return last.value;
}

async function build(now: number): Promise<Standup> {
  const since = now - WINDOW;
  const [sessions, prs] = await Promise.all([
    readSessions(since),
    readPrs(since).catch((error): Prs => ({ merged: [], open: [], error: message(error) })),
  ]);
  const projects = new Map<string, StandupProject>();
  const byRepo = new Map<string, StandupProject>();
  const folders = new Map<string, StandupProject>(); // the folders sessions ran in
  const add = (key: string, name: string, repo?: string) => {
    let p = (repo && byRepo.get(repo.toLowerCase())) || projects.get(key);
    if (!p) projects.set(key, (p = { key, name, repo, shipped: [], open: [], sessions: [], later: [], uncommitted: 0, ahead: 0 }));
    if (repo) byRepo.set(repo.toLowerCase(), p);
    return p;
  };

  for (const { cwd, later, ...s } of sessions) {
    let p = folders.get(cwd);
    if (!p) {
      const common = await commonDir(cwd);
      const root = basename(common) === ".git" ? dirname(common) : common;
      folders.set(cwd, (p = add(root, basename(root), await githubOf(cwd))));
    }
    p.sessions.push(s);
    p.later.push(...later.filter((r) => r.at >= since));
  }

  const seen = new Set<string>(); // two folders can be one repo, or one worktree
  await Promise.all(
    [...folders].map(async ([cwd, p]) => {
      const git = await gitState(cwd, now);
      if (!git) return;
      if (!seen.has(git.root)) {
        seen.add(git.root);
        p.uncommitted += git.uncommitted.size;
        p.ahead += git.ahead ?? 0;
      }
      const common = await commonDir(git.root);
      if (seen.has(common)) return;
      seen.add(common);
      p.shipped.push(...withoutPrs(await pushedCommits(git.root, since, p.repo), prs.merged.filter((pr) => sameRepo(pr.repo, p.repo))));
    }),
  );
  for (const { repo, oid: _oid, headlines: _headlines, ...item } of prs.merged) add(repo, basename(repo), repo).shipped.push(item);
  for (const { repo, ...item } of prs.open) add(repo, basename(repo), repo).open.push(item);

  const newest = (a: { at: number }, b: { at: number }) => b.at - a.at;
  const latest = (p: StandupProject) => Math.max(0, ...[...p.shipped, ...p.open, ...p.sessions].map((x) => x.at));
  const list = [...projects.values()];
  for (const p of list) for (const part of [p.shipped, p.open, p.sessions, p.later]) part.sort(newest);
  return { since, projects: list.sort((a, b) => latest(b) - latest(a)), error: prs.error };
}

const sameRepo = (a?: string, b?: string) => !!a && a.toLowerCase() === b?.toLowerCase();

// ---- sessions ----

type Found = StandupSession & { cwd: string; later: { title: string; at: number }[] };
const cache = new Map<string, { size: number; value: Found | undefined }>();

async function readSessions(since: number): Promise<Found[]> {
  const paths: { path: string; size: number }[] = [];
  for (const dir of await readdir(PROJECTS).catch(() => [])) {
    for (const name of await readdir(join(PROJECTS, dir)).catch(() => [])) {
      if (!name.endsWith(".jsonl")) continue;
      const path = join(PROJECTS, dir, name);
      const info = await stat(path).catch(() => undefined);
      if (info && info.mtimeMs >= since) paths.push({ path, size: info.size });
    }
  }
  for (const path of cache.keys()) if (!paths.some((p) => p.path === path)) cache.delete(path);
  const out: Found[] = [];
  for (const { path, size } of paths) {
    let hit = cache.get(path);
    if (hit?.size !== size) cache.set(path, (hit = { size, value: parseSession(basename(path, ".jsonl"), await tail(path, TAIL)) }));
    if (hit.value && hit.value.at >= since && hit.value.cwd !== SUMMARIZER_DIR) out.push(hit.value);
  }
  return out;
}

/** What a transcript says a session did. Undefined when you sent it nothing. Exported for tests. */
export function parseSession(id: string, text: string): Found | undefined {
  let title: string | undefined;
  let cwd: string | undefined;
  let prompt: string | undefined;
  let recap: string | undefined;
  let reply: string | undefined;
  let at = 0;
  const reports = new Reports();
  for (const line of text.split("\n")) {
    let r: any;
    try {
      r = JSON.parse(line);
    } catch {
      continue; // a cut line
    }
    if (!r || typeof r !== "object" || r.isSidechain) continue;
    if (typeof r.cwd === "string") cwd = r.cwd; // the last one: a session can start in a parent folder, then make the project it works on
    if (r.type === "ai-title" && r.aiTitle) title = String(r.aiTitle);
    if (r.type === "system" && r.subtype === "away_summary" && typeof r.content === "string") recap = r.content;
    const content = r.message?.content;
    if (r.type !== "user" && r.type !== "assistant") continue;
    reports.record(r);
    const time = Date.parse(r.timestamp);
    if (time > at) at = time;
    const said = typeof content === "string" ? content : Array.isArray(content) ? content.filter((b) => b?.type === "text").map((b) => b.text).join("\n\n") : "";
    if (!said.trim()) continue;
    if (r.type === "assistant") reply = said;
    else if (!r.isMeta && !said.trim().startsWith("<")) prompt = said.trim();
  }
  if (!cwd || !at || !(prompt || recap)) return undefined;
  return {
    id, cwd, at,
    title: title ?? prompt?.split("\n")[0]!.slice(0, 120) ?? "Session",
    text: recap?.replace(/\s*\([^()]*\/config\)\s*$/, "").trim() || firstSentence(reply),
    later: reports.list().filter((x) => x.kind === "follow_up").map((x) => ({ title: x.title, at: x.time })),
  };
}

// ---- git ----

async function githubOf(cwd: string) {
  const url = await run("git", ["remote", "get-url", "origin"], { cwd, timeout: 3000 }).then((r) => r.stdout.trim(), () => "");
  return url ? parseGithubRemote(url) : undefined;
}

interface PushedCommit {
  id: string;
  subject: string;
  at: number;
  url?: string;
}

/** Your commits since a time on the remote's default branch, as this Mac last saw it. */
async function pushedCommits(root: string, since: number, repo?: string): Promise<PushedCommit[]> {
  const git = (...args: string[]) => run("git", args, { cwd: root, timeout: 5000, maxBuffer: 8 * 1024 * 1024 }).then((r) => r.stdout.trim(), () => "");
  const [head, email] = await Promise.all([git("symbolic-ref", "--short", "refs/remotes/origin/HEAD"), git("config", "user.email")]);
  const base = head || (await git("rev-parse", "--abbrev-ref", "origin/main")) || (await git("rev-parse", "--abbrev-ref", "origin/master"));
  if (!base || !email) return [];
  const out = await git("log", base, "--no-merges", "--fixed-strings", `--author=<${email}>`, `--since=${Math.floor(since / 1000)}`, "--format=%H%x09%ct%x09%s");
  return out.split("\n").filter(Boolean).map((line) => {
    const [id = "", at, ...subject] = line.split("\t");
    return { id, at: Number(at) * 1000, subject: subject.join("\t"), url: repo && `https://github.com/${repo}/commit/${id}` };
  });
}

/** Commits that no merged pull request brought in, whichever way it was merged. Exported for tests. */
export function withoutPrs(commits: PushedCommit[], merged: Pick<MergedPr, "number" | "oid" | "headlines">[]): Shipped[] {
  const known = new Set(merged.flatMap((pr) => pr.headlines));
  return commits
    .filter((c) => !known.has(c.subject) && !merged.some((pr) => pr.oid === c.id || c.subject.endsWith(`(#${pr.number})`)))
    .map((c) => ({ title: c.subject, at: c.at, url: c.url }));
}

// ---- GitHub ----

interface MergedPr extends Shipped {
  repo: string;
  number: number;
  oid?: string; // the commit the merge made
  headlines: string[]; // the subjects of its commits, which a rebase keeps
}
interface Prs {
  merged: MergedPr[];
  open: (StandupProject["open"][number] & { repo: string })[];
  error?: string;
}

async function readPrs(since: number): Promise<Prs> {
  const from = new Date(since).toISOString().slice(0, 19) + "Z";
  const fields = "number title url isDraft mergedAt updatedAt repository { nameWithOwner }";
  const search = (q: string, more = "") => `search(query: ${JSON.stringify(q)}, type: ISSUE, first: 50) { nodes { ... on PullRequest { ${fields} ${more} } } }`;
  const data = await graphql(`query {
    merged: ${search(`is:pr is:merged author:@me merged:>=${from}`, "mergeCommit { oid } commits(first: 100) { nodes { commit { messageHeadline } } }")}
    open: ${search(`is:pr is:open archived:false author:@me updated:>=${from}`)}
  }`);
  const nodes = (x: any): any[] => (x?.nodes ?? []).filter((n: any) => n?.url);
  const common = (n: any) => ({ repo: String(n.repository.nameWithOwner), number: Number(n.number), title: String(n.title), url: String(n.url) });
  return {
    merged: nodes(data.merged).map((n) => ({
      ...common(n), at: Date.parse(n.mergedAt), oid: n.mergeCommit?.oid,
      headlines: (n.commits?.nodes ?? []).map((c: any) => String(c.commit.messageHeadline)),
    })),
    open: nodes(data.open).map((n) => ({ ...common(n), at: Date.parse(n.updatedAt), draft: !!n.isDraft })),
  };
}
