// Ward's own folder: ~/.claude/ward, for its settings, plan files and caches.
// The app was first called Sidecar (~/.claude/sidecar), then Collie
// (~/.claude/collie). The newest of those folders moves here once, at the
// first start, so nothing is lost.
import { existsSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const DATA_DIR = join(homedir(), ".claude", "ward");

for (const old of ["collie", "sidecar"]) {
  const OLD_DIR = join(homedir(), ".claude", old);
  if (existsSync(DATA_DIR) || !existsSync(OLD_DIR)) continue;
  try {
    renameSync(OLD_DIR, DATA_DIR);
  } catch (error) {
    console.warn(`[ward] could not move ${OLD_DIR} to ${DATA_DIR}: ${(error as Error).message}`);
  }
}
