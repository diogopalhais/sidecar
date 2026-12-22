// Whether a project runs on this Mac already. Pure, so the window uses it too.

import type { LocalRun, Service } from "./types.ts";

/**
 * The services that are this project running: those in its folder. One that
 * launchd keeps running can be another part of the project, such as an agent,
 * so it counts only when the script names its program.
 */
export function runningApp(run: LocalRun, services: Service[]): Service[] {
  return services.filter((s) => {
    if (s.cwd !== run.dir && !s.cwd?.startsWith(`${run.dir}/`)) return false;
    if (s.cwd.slice(run.dir.length).startsWith("/.claude/worktrees/")) return false; // another copy of the project
    return s.starter.kind !== "launchd" || run.script.split(/[^\w.-]+/).includes(s.name.split(" ")[0]!);
  });
}
