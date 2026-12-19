// Turns a tool call into a short verb and target for the window: "Running pnpm test".

const VERBS: Record<string, string> = {
  Bash: "Running",
  Read: "Reading",
  Edit: "Editing",
  MultiEdit: "Editing",
  Write: "Writing",
  NotebookEdit: "Editing",
  Grep: "Searching",
  Glob: "Finding files",
  WebSearch: "Searching the web",
  WebFetch: "Reading",
  Agent: "Subagent",
  Task: "Subagent",
  Skill: "Using skill",
  ToolSearch: "Loading tools",
  AskUserQuestion: "Asking",
  ExitPlanMode: "Plan ready",
  TaskCreate: "Adding task",
  TaskUpdate: "Updating task",
  TaskStop: "Stopping task",
  SendMessage: "Messaging",
  Monitor: "Watching",
  ScheduleWakeup: "Scheduling",
};

function base(path: unknown) {
  return typeof path === "string" ? path.split("/").pop() ?? path : "";
}

function firstLine(value: unknown, max = 80) {
  if (typeof value !== "string") return "";
  const line = value.split("\n")[0]!.trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export function describe(tool: string, input: Record<string, unknown>): { verb: string; target: string } {
  if (tool.startsWith("mcp__")) {
    const [, server = "", name = ""] = tool.split("__");
    return { verb: server.replace(/^claude_ai_/, "").replace(/_/g, " "), target: name.replace(/_/g, " ") };
  }
  const verb = VERBS[tool] ?? tool;
  switch (tool) {
    case "Bash":
      return { verb, target: firstLine(input.description) || firstLine(input.command) };
    case "Read":
    case "Edit":
    case "MultiEdit":
    case "Write":
      return { verb, target: base(input.file_path) };
    case "NotebookEdit":
      return { verb, target: base(input.notebook_path) };
    case "Grep":
    case "Glob":
      return { verb, target: firstLine(input.pattern) };
    case "WebSearch":
      return { verb, target: firstLine(input.query) };
    case "WebFetch":
      try {
        return { verb, target: new URL(String(input.url)).host };
      } catch {
        return { verb, target: "" };
      }
    case "Agent":
    case "Task":
      return { verb, target: firstLine(input.description) };
    case "Skill":
      return { verb, target: firstLine(input.skill) };
    case "AskUserQuestion": {
      const q = (input.questions as { question?: string }[] | undefined)?.[0]?.question;
      return { verb, target: firstLine(q) };
    }
    case "TaskCreate":
    case "TaskUpdate":
      return { verb, target: firstLine(input.subject ?? input.description) };
    default:
      return { verb, target: firstLine(input.description ?? input.prompt ?? "") };
  }
}
