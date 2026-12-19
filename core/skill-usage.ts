// How often each skill ran in the last 30 days, read from the transcripts:
// - invoked: Claude called the Skill tool with it
// - typed: you typed /name
// - replies: Claude's replies made while the skill was active (attributionSkill),
//   with their output tokens, a measure of how much work it did
// The first scan reads about 2 GB and takes a while, so it runs in the
// background; totals per file and day are kept on disk with the byte offset
// read so far, and later scans read only what each file has added.

import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";

const PROJECTS = join(homedir(), ".claude", "projects");
const CACHE = join(homedir(), ".claude", "sidecar", "skill-usage.json");
const WINDOW_DAYS = 30;
const MAX_LINE = 1_000_000; // larger lines are request copies, not records that matter here

/** [invoked, typed, replies, output tokens] */
type Counts = [number, number, number, number];

interface FileUsage {
  size: number;
  offset: number;
  days: Record<string, Record<string, Counts>>; // day → skill → counts
  last: Record<string, number>;
  projects: Record<string, string[]>; // skill → project folder names
}

export interface SkillUsage {
  invoked: number;
  typed: number;
  replies: number;
  tokens: number;
  last?: number;
  activeDays: number;
  projects: string[];
}

export class SkillUsageScanner {
  private files: Record<string, FileUsage> = {};
  private loaded = false;
  scanning = false;
  scannedAt?: number;

  /** Usage per skill name as transcripts record it ("dp-taste", "anthropic-skills:docs"). */
  totals(now = Date.now()): Map<string, SkillUsage> {
    const from = day(now - WINDOW_DAYS * 86_400_000);
    const out = new Map<string, SkillUsage & { days: Set<string>; places: Set<string> }>();
    for (const f of Object.values(this.files)) {
      for (const [d, skills] of Object.entries(f.days)) {
        if (d < from) continue;
        for (const [name, [invoked, typed, replies, tokens]] of Object.entries(skills)) {
          let u = out.get(name);
          if (!u) out.set(name, (u = { invoked: 0, typed: 0, replies: 0, tokens: 0, activeDays: 0, projects: [], days: new Set(), places: new Set() }));
          u.invoked += invoked;
          u.typed += typed;
          u.replies += replies;
          u.tokens += tokens;
          u.days.add(d);
        }
      }
      for (const [name, at] of Object.entries(f.last)) {
        const u = out.get(name);
        if (u && at > (u.last ?? 0)) u.last = at;
        for (const p of f.projects[name] ?? []) u?.places.add(p);
      }
    }
    return new Map(
      [...out].map(([name, { days, places, ...u }]) => [name, { ...u, activeDays: days.size, projects: [...places].sort() }]),
    );
  }

  /** Reads what the transcripts added since the last scan. Safe to call often: one scan runs at a time. */
  async scan(onProgress?: () => void) {
    if (this.scanning) return;
    this.scanning = true;
    try {
      if (!this.loaded) await this.load();
      const since = Date.now() - WINDOW_DAYS * 86_400_000;
      const seen = new Set<string>();
      let dirs: string[] = [];
      try {
        dirs = await readdir(PROJECTS);
      } catch {
        return;
      }
      for (const dir of dirs) {
        let names: string[] = [];
        try {
          names = (await readdir(join(PROJECTS, dir))).filter((n) => n.endsWith(".jsonl"));
        } catch {
          continue;
        }
        for (const name of names) {
          const path = join(PROJECTS, dir, name);
          const info = await stat(path).catch(() => undefined);
          if (!info || info.mtimeMs < since) continue;
          seen.add(path);
          let f = this.files[path];
          if (!f || info.size < f.offset) f = this.files[path] = { size: 0, offset: 0, days: {}, last: {}, projects: {} };
          if (info.size === f.size) continue;
          await readFrom(path, f, info.size);
          await this.save();
          onProgress?.();
        }
      }
      for (const path of Object.keys(this.files)) if (!seen.has(path)) delete this.files[path];
      await this.save();
      this.scannedAt = Date.now();
    } finally {
      this.scanning = false;
    }
  }

  private async load() {
    this.loaded = true;
    try {
      const saved = JSON.parse(await readFile(CACHE, "utf8"));
      if (saved?.version === 1) this.files = saved.files;
    } catch {
      // No cache yet.
    }
  }

  private async save() {
    await mkdir(join(homedir(), ".claude", "sidecar"), { recursive: true });
    await writeFile(CACHE, JSON.stringify({ version: 1, files: this.files }));
  }
}

function day(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function readFrom(path: string, f: FileUsage, size: number) {
  let rest = "";
  let position = f.offset;
  const stream = createReadStream(path, { start: f.offset, end: size - 1, encoding: "utf8" });
  for await (const chunk of stream) {
    const text = rest + chunk;
    let start = 0;
    let end: number;
    while ((end = text.indexOf("\n", start)) !== -1) {
      const line = text.slice(start, end);
      position += Buffer.byteLength(line) + 1;
      if (line.length < MAX_LINE) usageLine(line, f);
      start = end + 1;
    }
    rest = text.slice(start);
    if (rest.length > MAX_LINE * 4) {
      // Part of a huge line: count its bytes and drop it; the line is skipped.
      position += Buffer.byteLength(rest);
      rest = "\u0000".repeat(MAX_LINE); // keeps the line's tail over MAX_LINE, so it is skipped too
      position -= MAX_LINE; // the filler is not in the file
    }
  }
  f.offset = position;
  f.size = size;
}

/** Counts one transcript record, if it is about a skill. Exported for tests. */
export function usageLine(line: string, f: FileUsage) {
  const attributed = line.includes('"attributionSkill":"');
  const invoked = line.includes('"name":"Skill"');
  const typed = line.includes("<command-name>/");
  if (!attributed && !invoked && !typed) return;
  let r: any;
  try {
    r = JSON.parse(line);
  } catch {
    return;
  }
  const at = r.timestamp ? Date.parse(r.timestamp) : NaN;
  if (Number.isNaN(at)) return;
  const place = typeof r.cwd === "string" ? basename(r.cwd) : undefined;
  const add = (name: string, i: 0 | 1 | 2 | 3, n = 1) => {
    const counts = ((f.days[day(at)] ??= {})[name] ??= [0, 0, 0, 0]);
    counts[i] += n;
    if (at > (f.last[name] ?? 0)) f.last[name] = at;
    if (place) {
      const list = (f.projects[name] ??= []);
      if (!list.includes(place)) list.push(place);
    }
  };
  if (r.type === "assistant") {
    if (typeof r.attributionSkill === "string" && r.attributionSkill) {
      add(r.attributionSkill, 2);
      const out = r.message?.usage?.output_tokens;
      if (typeof out === "number") add(r.attributionSkill, 3, out);
    }
    for (const block of r.message?.content ?? []) {
      if (block?.type === "tool_use" && block.name === "Skill" && typeof block.input?.skill === "string") add(block.input.skill, 0);
    }
  }
  // A slash command you typed is recorded as a user message made of <command-…> tags.
  const content = r.message?.content;
  if (r.type === "user" && typeof content === "string" && content.trimStart().startsWith("<command-")) {
    const m = content.match(/<command-name>\/([^<\s]+)<\/command-name>/);
    if (m) add(m[1]!, 1);
  }
}
