// Builds a session's activity from transcript records: turns (your prompt and
// the tool calls that followed), subagents and background work, and counts of
// the tools and skills used. Fed one record at a time by TranscriptReader.

import { describe } from "./describe.ts";
import type { ActivityData, AgentRun, ToolEvent, Turn } from "./types.ts";

const KEEP_TURNS = 8;
const KEEP_TOOLS_PER_TURN = 40;

export class Activity {
  private turns: Turn[] = [];
  private tools = new Map<string, ToolEvent>(); // by tool_use id, for matching results
  private agents = new Map<string, AgentRun>(); // by tool_use id
  private taskIds = new Map<string, string>(); // background task id → tool_use id
  private toolCounts: Record<string, number> = {};
  private skillCounts: Record<string, number> = {};
  private toolTotal = 0;
  private turnSeq = 0;

  snapshot(): ActivityData {
    return {
      turns: this.turns.slice(-KEEP_TURNS).reverse(),
      agents: [...this.agents.values()],
      tools: { ...this.toolCounts },
      skills: { ...this.skillCounts },
      toolTotal: this.toolTotal,
    };
  }

  record(r: any) {
    const time = r.timestamp ? Date.parse(r.timestamp) : Date.now();
    const content = r.message?.content;

    // Background work that finished arrives as a notification, either queued
    // or as a user message.
    const text = typeof content === "string" ? content : r.type === "queue-operation" ? r.content : undefined;
    if (typeof text === "string" && text.includes("<task-notification>")) {
      this.notification(text, time);
      return;
    }
    if (r.type === "system" && r.subtype === "turn_duration") {
      const turn = this.turns.at(-1);
      if (turn && !turn.endedAt) {
        turn.endedAt = time;
        if (typeof r.durationMs === "number") turn.durationMs = r.durationMs;
      }
      return;
    }

    if (r.type === "user" && !r.isMeta) {
      if (typeof content === "string") this.prompt(content, time);
      else if (Array.isArray(content)) for (const b of content) if (b?.type === "text") this.prompt(b.text, time);
    }
    if (!Array.isArray(content)) return;

    if (r.type === "assistant") {
      for (const block of content) if (block?.type === "tool_use") this.toolUse(block, time);
    }
    if (r.type === "user") {
      for (const block of content) if (block?.type === "tool_result") this.toolResult(block, r.toolUseResult, time);
    }
  }

  private prompt(raw: string, time: number) {
    const text = String(raw ?? "").trim();
    if (!text) return;
    const command = /<command-name>\/?([^<\s]+)<\/command-name>/.exec(text);
    if (command) {
      const args = /<command-args>([^<]*)<\/command-args>/.exec(text)?.[1]?.trim();
      this.newTurn(`/${command[1]}${args ? ` ${args}` : ""}`, time);
      return;
    }
    if (text.startsWith("<")) return; // reminders, command output and other wrappers
    this.newTurn(text, time);
  }

  private newTurn(prompt: string, time: number) {
    const last = this.turns.at(-1);
    if (last && !last.endedAt) last.endedAt = time;
    this.turns.push({ id: String(++this.turnSeq), prompt: prompt.slice(0, 400), time, tools: [], toolCount: 0 });
    if (this.turns.length > KEEP_TURNS * 2) this.turns.splice(0, this.turns.length - KEEP_TURNS);
  }

  private toolUse(block: any, time: number) {
    const name = String(block.name ?? "");
    const input = (block.input ?? {}) as Record<string, any>;
    const event: ToolEvent = { id: block.id, tool: name, ...describe(name, input), time, status: "running" };
    this.tools.set(block.id, event);
    if (this.tools.size > 400) this.tools.delete(this.tools.keys().next().value!);

    if (!this.turns.length) this.newTurn("(before the first prompt Sidecar saw)", time);
    const turn = this.turns.at(-1)!;
    turn.toolCount++;
    turn.tools.push(event);
    if (turn.tools.length > KEEP_TOOLS_PER_TURN) turn.tools.shift();

    const key = name.startsWith("mcp__") ? `mcp: ${name.split("__")[1]?.replace(/^claude_ai_/, "")}` : name;
    this.toolCounts[key] = (this.toolCounts[key] ?? 0) + 1;
    this.toolTotal++;
    if (name === "Skill" && typeof input.skill === "string") {
      this.skillCounts[input.skill] = (this.skillCounts[input.skill] ?? 0) + 1;
    }

    if (name === "Agent" || name === "Task") {
      this.agents.set(block.id, {
        id: block.id,
        kind: "subagent",
        label: String(input.description ?? "Subagent"),
        type: typeof input.subagent_type === "string" ? input.subagent_type : undefined,
        background: Boolean(input.run_in_background),
        started: time,
        status: "running",
      });
    } else if (name === "Bash" && input.run_in_background) {
      this.agents.set(block.id, {
        id: block.id,
        kind: "shell",
        label: String(input.description || input.command || "Background command").split("\n")[0]!,
        background: true,
        started: time,
        status: "running",
      });
    } else if (name === "Monitor") {
      this.agents.set(block.id, {
        id: block.id,
        kind: "monitor",
        label: String(input.description ?? input.command ?? "Monitor").split("\n")[0]!,
        background: true,
        started: time,
        status: "running",
      });
    } else if (name === "TaskStop") {
      for (const value of Object.values(input)) {
        const id = typeof value === "string" ? this.taskIds.get(value) : undefined;
        const agent = id ? this.agents.get(id) : undefined;
        if (agent && agent.status === "running") Object.assign(agent, { status: "stopped", ended: time });
      }
    }
  }

  private toolResult(block: any, result: any, time: number) {
    const event = this.tools.get(block.tool_use_id);
    if (event) event.status = block.is_error ? "error" : "done";

    const agent = this.agents.get(block.tool_use_id);
    if (!agent || agent.status !== "running") return;
    const text = typeof block.content === "string" ? block.content : JSON.stringify(block.content ?? "");
    const taskId =
      result?.agentId ?? result?.backgroundTaskId ?? result?.taskId ?? /(?:agentId|with ID):?\s*([\w-]+)/.exec(text)?.[1];
    const launched = result?.isAsync || result?.status === "async_launched" || result?.backgroundTaskId || /in background|launched/i.test(text);
    if (block.is_error) Object.assign(agent, { status: "failed", ended: time });
    else if (launched) {
      agent.background = true;
      if (taskId) this.taskIds.set(String(taskId), agent.id);
    } else if (agent.kind === "subagent") Object.assign(agent, { status: "done", ended: time });
  }

  private notification(text: string, time: number) {
    const toolUseId = /<tool-use-id>([^<]+)<\/tool-use-id>/.exec(text)?.[1];
    const taskId = /<task-id>([^<]+)<\/task-id>/.exec(text)?.[1];
    const status = /<status>([^<]+)<\/status>/.exec(text)?.[1] ?? "completed";
    const summary = /<summary>([^<]+)<\/summary>/.exec(text)?.[1];
    const id = (toolUseId && this.agents.has(toolUseId) ? toolUseId : undefined) ?? (taskId ? this.taskIds.get(taskId) : undefined);
    const agent = id ? this.agents.get(id) : undefined;
    if (!agent || agent.status !== "running") return;
    agent.status = status === "completed" ? "done" : status === "killed" || status === "stopped" ? "stopped" : "failed";
    agent.ended = time;
    if (summary) agent.summary = summary.replace(/&quot;/g, '"');
  }
}
