// Prints one snapshot of what the watcher sees, then exits. For checking the
// data without the window: pnpm probe
import { Watcher } from "../core/watcher.ts";

const w = new Watcher();
w.start();
await w.ready;
const snap = w.snapshot();
for (const p of snap.projects) {
  console.log(`\n${p.name}  (${p.key})`);
  for (const s of snap.sessions.filter((x) => x.projectKey === p.key)) {
    const action = s.action ? `${s.action.verb} ${s.action.target}${s.action.done ? " (done)" : ""}` : "-";
    console.log(
      `  [${s.state}/${s.registryStatus}] ${s.title} · ${s.branch ?? "?"} · ${action} · ctx ${s.contextTokens ?? "?"}${
        s.waiting ? ` · WAITING: ${s.waiting.text}` : ""
      }${s.transcriptFound ? "" : " · no transcript"}`,
    );
  }
}
w.stop();
process.exit(0); // timers for GitHub and summaries would keep the process alive
