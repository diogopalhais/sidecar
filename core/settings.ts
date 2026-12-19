// Sidecar's own settings, kept in ~/.claude/sidecar/settings.json.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export interface Settings {
  sound: boolean; // a short sound when a session starts waiting on you
  editor?: string; // the app that opens files: a bundle id, "system" for the macOS default, or a command; the first editor installed when missing
}

const PATH = join(homedir(), ".claude", "sidecar", "settings.json");
const DEFAULTS: Settings = { sound: true };

export async function loadSettings(): Promise<Settings> {
  try {
    return { ...DEFAULTS, ...JSON.parse(await readFile(PATH, "utf8")) };
  } catch {
    return { ...DEFAULTS };
  }
}

export async function saveSettings(settings: Settings) {
  await mkdir(dirname(PATH), { recursive: true });
  await writeFile(PATH, `${JSON.stringify(settings, null, 2)}\n`);
}
