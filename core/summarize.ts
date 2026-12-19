// Turns Claude's proposal at the end of a reply into a short plan you can
// decide on from the side panel: what accepting will do, in a few steps.
// One headless Haiku call per proposal (about $0.002), run one at a time and
// cached on disk by the reply's hash, so a restart does not repeat a call.
// The call loads no settings (so no hooks or status line), no MCP servers and
// no tools, and saves no transcript.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Proposal } from "./types.ts";

/** The folder the summary call runs in. Sidecar hides sessions from it. */
export const SUMMARIZER_DIR = join(homedir(), ".claude", "sidecar", "summarizer");
const CACHE = join(homedir(), ".claude", "sidecar", "summaries.json");
const KEEP = 200; // cached summaries
const RETRY_AFTER = 10 * 60_000; // after a failed call
const MAX_INPUT = 12_000; // characters of the reply sent, from its end

const SYSTEM = `You summarise the end of a coding agent's reply for a busy developer who decides, from a small side panel, whether to accept the next step the agent proposes.
Return title: what accepting will do, as one plain sentence of at most 12 words, starting with a verb.
Return steps: at most 5 short items, each at most 10 words, naming the concrete changes or actions that will happen if accepted, most important first. Include a cost, risk or irreversible action if the reply mentions one.
Use only what the reply states. Never add a warning, a guess, a precondition or a fact the reply does not state, even when it seems likely. Fewer steps are better than an invented one.
Plain text, no markdown.`;

const SCHEMA = JSON.stringify({
  type: "object",
  properties: { title: { type: "string" }, steps: { type: "array", items: { type: "string" } } },
  required: ["title", "steps"],
});

export class Summarizer {
  private cache = new Map<string, Proposal>();
  private failed = new Map<string, number>();
  private queue: { hash: string; text: string }[] = [];
  private running = false;
  private loaded: Promise<void>;

  constructor(private onChange: () => void) {
    this.loaded = this.load();
  }

  /** The proposal's summary if it is ready; "pending" while one is made; undefined after a failure. */
  get(reply: string): Proposal | "pending" | undefined {
    const hash = createHash("sha1").update(reply).digest("hex");
    const hit = this.cache.get(hash);
    if (hit) return hit;
    if ((this.failed.get(hash) ?? 0) > Date.now()) return undefined;
    if (!this.queue.some((q) => q.hash === hash)) this.queue.push({ hash, text: reply.slice(-MAX_INPUT) });
    void this.next();
    return "pending";
  }

  private async next() {
    await this.loaded;
    if (this.running) return;
    const job = this.queue.shift();
    if (!job) return;
    if (this.cache.has(job.hash)) return void this.next();
    this.running = true;
    try {
      this.cache.set(job.hash, await summarize(job.text));
      await this.save();
      this.onChange();
    } catch (error) {
      this.failed.set(job.hash, Date.now() + RETRY_AFTER);
      console.warn(`[sidecar] summary failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
      void this.next();
    }
  }

  private async load() {
    try {
      const saved = JSON.parse(await readFile(CACHE, "utf8")) as [string, Proposal][];
      this.cache = new Map(saved);
    } catch {
      // No cache yet.
    }
  }

  private async save() {
    const entries = [...this.cache].slice(-KEEP);
    this.cache = new Map(entries);
    await writeFile(CACHE, JSON.stringify(entries));
  }
}

export async function summarize(reply: string): Promise<Proposal> {
  await mkdir(SUMMARIZER_DIR, { recursive: true });
  const args = [
    "-p",
    "--model", "haiku",
    "--setting-sources", "",
    "--strict-mcp-config",
    "--tools", "",
    "--no-session-persistence",
    "--disable-slash-commands",
    "--system-prompt", SYSTEM,
    "--output-format", "json",
    "--json-schema", SCHEMA,
  ];
  const out = await new Promise<string>((resolve, reject) => {
    const child = spawn("claude", args, { cwd: SUMMARIZER_DIR, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 90_000);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => (clearTimeout(timer), reject(e)));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`claude exited with ${code}: ${stderr.slice(0, 200)}`));
    });
    child.stdin.end(reply);
  });
  return toProposal(JSON.parse(out));
}

/** Checks the call's output and trims it to what the panel shows. */
export function toProposal(output: any): Proposal {
  const data = output?.structured_output;
  if (output?.is_error || typeof data?.title !== "string" || !Array.isArray(data.steps)) {
    throw new Error("The summary came back without a title and steps.");
  }
  const steps = data.steps.filter((s: unknown): s is string => typeof s === "string" && s.trim() !== "");
  return { title: data.title.trim(), steps: steps.slice(0, 5).map((s: string) => s.trim()) };
}
