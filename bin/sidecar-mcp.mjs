#!/usr/bin/env node
// Sidecar's MCP server: one tool, `report`, that Claude calls to tell you about
// issues, diversions, insights, follow-ups, decisions, risks and milestones.
// It stores nothing: Sidecar reads each call back from the session transcript.
// It speaks MCP's JSON-RPC over stdio, one message per line, with no packages.

import { createInterface } from "node:readline";

const KINDS = ["issue", "diversion", "insight", "follow_up", "decision", "risk", "milestone"];

const TOOL = {
  name: "report",
  title: "Report to Sidecar",
  description: [
    "Tell the person watching this session something they should know. It shows under this session in the Sidecar app beside their terminal.",
    "Report as you work, at the moment it happens, not in a summary at the end. Report when you:",
    "- issue: find a bug or problem, whether or not you fix it",
    "- diversion: leave the task to do something else (set caused_by)",
    "- insight: learn something about the code, tools or project worth keeping",
    "- follow_up: leave work for later",
    "- decision: choose between options in a way the person may want to check",
    "- risk: see something that could break or go wrong",
    "- milestone: finish a meaningful part of the work",
    "Do not report routine steps: the task list shows progress. One item per call. The title is plain English, under 80 characters, and makes sense alone.",
  ].join("\n"),
  inputSchema: {
    type: "object",
    properties: {
      type: { type: "string", enum: KINDS, description: "What kind of item this is." },
      title: { type: "string", description: "One line, under 80 characters, that makes sense alone." },
      detail: { type: "string", description: "Optional. One to three sentences: what, where (file:line) and why it matters." },
      caused_by: {
        type: "string",
        enum: ["user", "claude", "external"],
        description: "For a diversion: who caused it. user = the person asked; claude = you chose to; external = a failing tool, CI, service or dependency.",
      },
    },
    required: ["type", "title"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
};

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const text = (t, isError = false) => ({ content: [{ type: "text", text: t }], ...(isError ? { isError: true } : {}) });

function call(params) {
  if (params?.name !== "report") return text(`Unknown tool: ${params?.name}`, true);
  const a = params.arguments ?? {};
  if (!KINDS.includes(a.type)) return text(`type must be one of: ${KINDS.join(", ")}`, true);
  if (typeof a.title !== "string" || !a.title.trim()) return text("title is required", true);
  return text("Reported.");
}

createInterface({ input: process.stdin }).on("line", (line) => {
  let m;
  try {
    m = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: -32700, message: "Parse error" } });
  }
  if (m.id === undefined || m.id === null) return; // a notification
  switch (m.method) {
    case "initialize":
      return send({
        id: m.id,
        result: {
          protocolVersion: m.params?.protocolVersion ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "sidecar", version: "0.1.0" },
        },
      });
    case "ping":
      return send({ id: m.id, result: {} });
    case "tools/list":
      return send({ id: m.id, result: { tools: [TOOL] } });
    case "tools/call":
      return send({ id: m.id, result: call(m.params) });
    default:
      return send({ id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } });
  }
});
