// The files and settings that shape what Claude Code does in a run, and the
// skills it can use, for Sidecar's Setup and Skills lists. Each entry gets an
// id; the open endpoint accepts only ids from the last list, so the page can
// never ask the server to open any other path.

import { createHash } from "node:crypto";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { SkillUsage } from "./skill-usage.ts";

const HOME = homedir();
const CLAUDE = join(HOME, ".claude");

export interface SetupFile {
  id: string;
  label: string; // the path as shown, with ~ for home
  kind: "instructions" | "settings" | "mcp" | "memory" | "keys" | "policy";
  facts: string[];
  modifiedAt: number;
}

export interface SetupGroup {
  title: string;
  hint: string;
  files: SetupFile[];
}

export interface Skill {
  id?: string; // missing when the skill has no file here (built-in or plugin)
  name: string; // as you type it
  source: "personal" | "project" | "command" | "claude.ai" | "other";
  project?: string;
  description?: string;
  hint?: string; // argument hint
  usage?: SkillUsage;
}

const ids = new Map<string, string>(); // id → path

function idFor(path: string) {
  const id = createHash("sha1").update(path).digest("hex").slice(0, 12);
  ids.set(id, path);
  return id;
}

/** The path for an id from the last list, if any. */
export function pathFor(id: string) {
  return ids.get(id);
}

const show = (path: string) => (path.startsWith(HOME) ? `~${path.slice(HOME.length)}` : path);
const sanitize = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, "-");

async function fileInfo(path: string) {
  try {
    const info = await stat(path);
    return info.isFile() ? { text: await readFile(path, "utf8"), modifiedAt: info.mtimeMs } : undefined;
  } catch {
    return undefined;
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function instructionFacts(text: string) {
  const lines = text.split("\n").filter((l) => l.trim()).length;
  const imports = (text.match(/^@\S+/gm) ?? []).length;
  return [plural(lines, "line"), imports ? plural(imports, "import") : ""].filter(Boolean);
}

function settingsFacts(text: string) {
  let s: any;
  try {
    s = JSON.parse(text);
  } catch {
    return ["not valid JSON"];
  }
  const hookEvents = Object.keys(s.hooks ?? {}).length;
  const allow = s.permissions?.allow?.length ?? 0;
  const deny = s.permissions?.deny?.length ?? 0;
  const plugins = Object.values(s.enabledPlugins ?? {}).filter(Boolean).length;
  return [
    s.model ? `model ${s.model}` : "",
    hookEvents ? `hooks on ${plural(hookEvents, "event")}` : "",
    allow ? `${allow} allowed` : "",
    deny ? `${deny} denied` : "",
    s.permissions?.defaultMode ? `mode ${s.permissions.defaultMode}` : "",
    s.statusLine ? "status line" : "",
    plugins ? plural(plugins, "plugin") : "",
    s.env ? plural(Object.keys(s.env).length, "env variable") : "",
  ].filter(Boolean);
}

function mcpFacts(servers: Record<string, unknown> | undefined) {
  const names = Object.keys(servers ?? {});
  return names.length ? [`MCP: ${names.join(", ")}`] : [];
}

async function entry(path: string, kind: SetupFile["kind"], facts: (text: string) => string[], label = show(path)): Promise<SetupFile | undefined> {
  const info = await fileInfo(path);
  if (!info) return undefined;
  return { id: idFor(path), label, kind, facts: facts(info.text), modifiedAt: info.modifiedAt };
}

/** User-wide files, then each project's own, in the order Claude Code applies them. */
export async function readSetup(projects: { key: string; name: string }[]): Promise<SetupGroup[]> {
  const claudeJson = await fileInfo(join(HOME, ".claude.json"));
  let global: any = {};
  try {
    global = JSON.parse(claudeJson?.text ?? "{}");
  } catch {
    // Being written.
  }

  const managed = "/Library/Application Support/ClaudeCode";
  const policy = (
    await Promise.all([
      entry(join(managed, "managed-settings.json"), "policy", settingsFacts),
      entry(join(managed, "CLAUDE.md"), "policy", instructionFacts),
    ])
  ).filter((f): f is SetupFile => !!f);

  const user = (
    await Promise.all([
      entry(join(CLAUDE, "CLAUDE.md"), "instructions", instructionFacts),
      entry(join(CLAUDE, "settings.json"), "settings", settingsFacts),
      entry(join(HOME, ".claude.json"), "mcp", () => mcpFacts(global.mcpServers)),
      entry(join(CLAUDE, "keybindings.json"), "keys", () => []),
    ])
  ).filter((f): f is SetupFile => !!f);

  const groups: SetupGroup[] = [];
  if (policy.length) groups.push({ title: "Organization policy", hint: "Set by your organization; overrides your settings", files: policy });
  groups.push({ title: "You", hint: "Applies to every project", files: user });

  for (const p of projects) {
    const root = p.key;
    const memory = join(CLAUDE, "projects", sanitize(root), "memory", "MEMORY.md");
    const local = global.projects?.[root]?.mcpServers;
    const files = (
      await Promise.all([
        entry(join(root, "CLAUDE.md"), "instructions", instructionFacts, "CLAUDE.md"),
        entry(join(root, ".claude", "CLAUDE.md"), "instructions", instructionFacts, ".claude/CLAUDE.md"),
        entry(join(root, "CLAUDE.local.md"), "instructions", instructionFacts, "CLAUDE.local.md"),
        entry(join(root, ".claude", "settings.json"), "settings", settingsFacts, ".claude/settings.json"),
        entry(join(root, ".claude", "settings.local.json"), "settings", settingsFacts, ".claude/settings.local.json"),
        entry(
          join(root, ".mcp.json"),
          "mcp",
          (t) => {
            try {
              return mcpFacts(JSON.parse(t).mcpServers);
            } catch {
              return ["not valid JSON"];
            }
          },
          ".mcp.json",
        ),
        entry(memory, "memory", (t) => [plural((t.match(/^- \[/gm) ?? []).length, "memory", "memories")], "Auto memory: MEMORY.md"),
      ])
    ).filter((f): f is SetupFile => !!f);
    if (local && Object.keys(local).length) {
      files.push({ id: idFor(join(HOME, ".claude.json")), label: "~/.claude.json (this project)", kind: "mcp", facts: mcpFacts(local), modifiedAt: claudeJson?.modifiedAt ?? 0 });
    }
    groups.push({ title: p.name, hint: show(root), files });
  }
  return groups;
}

/** Reads the name, description and argument hint from a SKILL.md or command file's front matter. */
export function frontMatter(text: string): Record<string, string> {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const out: Record<string, string> = {};
  const lines = m[1]!.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i]!.match(/^([\w-]+):\s*(.*)$/);
    if (!kv) continue;
    let value = kv[2]!.trim();
    if (value === ">" || value === "|" || value === ">-" || value === "|-" || value === "") {
      const block: string[] = [];
      while (i + 1 < lines.length && /^\s+/.test(lines[i + 1]!)) block.push(lines[++i]!.trim());
      value = block.join(" ");
    }
    out[kv[1]!] = value.replace(/^["']|["']$/g, "");
  }
  return out;
}

async function skillDir(dir: string, source: Skill["source"], project?: string): Promise<Skill[]> {
  let names: string[] = [];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const out: Skill[] = [];
  for (const name of names) {
    if (name.startsWith(".") || name === "synced") continue;
    const path = join(dir, name, "SKILL.md");
    const info = await fileInfo(path);
    if (!info) continue;
    const fm = frontMatter(info.text);
    out.push({ id: idFor(await realpath(path).catch(() => path)), name: fm.name || name, source, project, description: fm.description, hint: fm["argument-hint"] });
  }
  return out;
}

async function commandDir(dir: string, project?: string): Promise<Skill[]> {
  let names: string[] = [];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith(".md"));
  } catch {
    return [];
  }
  return Promise.all(
    names.map(async (n) => {
      const path = join(dir, n);
      const fm = frontMatter((await fileInfo(path))?.text ?? "");
      return { id: idFor(path), name: basename(n, ".md"), source: "command" as const, project, description: fm.description, hint: fm["argument-hint"] };
    }),
  );
}

/** Every skill on disk, with usage joined in; skills that ran but have no file here are listed as "other". */
export async function readSkills(projects: { key: string; name: string }[], usage: Map<string, SkillUsage>): Promise<Skill[]> {
  const synced: Skill[] = [];
  try {
    for (const bucket of await readdir(join(CLAUDE, "skills", "synced"))) {
      if (!bucket.startsWith(".")) synced.push(...(await skillDir(join(CLAUDE, "skills", "synced", bucket), "claude.ai")));
    }
  } catch {
    // No synced skills.
  }
  const skills = [
    ...(await skillDir(join(CLAUDE, "skills"), "personal")),
    ...synced,
    ...(await commandDir(join(CLAUDE, "commands"))),
    ...(await Promise.all(projects.map((p) => skillDir(join(p.key, ".claude", "skills"), "project", p.name)))).flat(),
    ...(await Promise.all(projects.map((p) => commandDir(join(p.key, ".claude", "commands"), p.name)))).flat(),
  ];

  const used = new Set<string>();
  for (const s of skills) {
    const keys = s.source === "claude.ai" ? [`anthropic-skills:${s.name}`, s.name] : [s.name];
    for (const k of keys) {
      const u = usage.get(k);
      if (!u) continue;
      used.add(k);
      s.usage = s.usage ? merge(s.usage, u) : u;
    }
  }
  for (const [name, u] of usage) {
    if (used.has(name) || (u.invoked === 0 && u.replies === 0)) continue; // typed only: a built-in command such as /clear
    skills.push({ name, source: "other", usage: u });
  }
  return skills;
}

function merge(a: SkillUsage, b: SkillUsage): SkillUsage {
  return {
    invoked: a.invoked + b.invoked,
    typed: a.typed + b.typed,
    replies: a.replies + b.replies,
    tokens: a.tokens + b.tokens,
    last: Math.max(a.last ?? 0, b.last ?? 0) || undefined,
    activeDays: Math.max(a.activeDays, b.activeDays),
    projects: [...new Set([...a.projects, ...b.projects])].sort(),
  };
}
