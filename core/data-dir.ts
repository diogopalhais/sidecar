// Collie's own folder: ~/.claude/collie, for its settings, plan files and caches.
// Before the rename the app was Sidecar and used ~/.claude/sidecar. That folder
// moves here once, at the first start, so nothing is lost.
import { existsSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const DATA_DIR = join(homedir(), ".claude", "collie");

const OLD_DIR = join(homedir(), ".claude", "sidecar");
if (!existsSync(DATA_DIR) && existsSync(OLD_DIR)) {
  try {
    renameSync(OLD_DIR, DATA_DIR);
  } catch (error) {
    console.warn(`[collie] could not move ${OLD_DIR} to ${DATA_DIR}: ${(error as Error).message}`);
  }
}
