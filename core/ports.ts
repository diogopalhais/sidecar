// The ports Ward uses, from ports.env in this repo and ~/.claude/ward/ports.env,
// which can replace the main and dev ports. The shell scripts read the same files.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DATA_DIR } from "./data-dir.ts";

export interface Ports {
  main: number; // the Ward in use every day
  dev: number; // a branch beside it, from scripts/dev.sh
  door: number; // where port 80 arrives, when scripts/install-domain.sh is installed
}

/** Reads NAME=number lines. Anything else is ignored. */
export function parsePorts(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of text.matchAll(/^\s*(WARD_\w+)=["']?(\d+)["']?\s*(?:#.*)?$/gm)) {
    const port = Number(m[2]);
    if (port > 0 && port < 65536) out[m[1]!] = port;
  }
  return out;
}

export function loadPorts(own = join(DATA_DIR, "ports.env")): Ports {
  const base = parsePorts(readFileSync(fileURLToPath(new URL("../ports.env", import.meta.url)), "utf8"));
  let over: Record<string, number> = {};
  try {
    over = parsePorts(readFileSync(own, "utf8"));
  } catch {
    // no ports of your own
  }
  return {
    main: over.WARD_MAIN_PORT ?? base.WARD_MAIN_PORT!,
    dev: over.WARD_DEV_PORT ?? base.WARD_DEV_PORT!,
    door: base.WARD_DOOR_PORT!,
  };
}
