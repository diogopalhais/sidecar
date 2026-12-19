// Opens a file from the Setup or Skills list in the editor picked in Sidecar's
// settings ("editor"). The setting holds an app's bundle id, "system" for the
// Mac's default app for that file type, or, from older settings, a command.
// Apps open with `open -b`, so an editor works without its command on the PATH.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { loadSettings, saveSettings } from "./settings.ts";

const run = promisify(execFile);

export interface EditorChoice {
  id: string;
  name: string;
}

export const SYSTEM: EditorChoice = { id: "system", name: "macOS default for the file type" };

// In order of preference: when nothing is picked, the first one installed opens files.
const KNOWN: EditorChoice[] = [
  { id: "com.microsoft.VSCode", name: "VS Code" },
  { id: "com.todesktop.230313mzl4w4u92", name: "Cursor" },
  { id: "dev.zed.Zed", name: "Zed" },
  { id: "com.exafunction.windsurf", name: "Windsurf" },
  { id: "com.microsoft.VSCodeInsiders", name: "VS Code Insiders" },
  { id: "com.sublimetext.4", name: "Sublime Text" },
  { id: "com.panic.Nova", name: "Nova" },
  { id: "com.barebones.bbedit", name: "BBEdit" },
  { id: "com.apple.TextEdit", name: "TextEdit" },
];

let found: { at: number; apps: Promise<EditorChoice[]> } | undefined;

/** The known editors installed on this Mac, looked up with Spotlight and kept for 5 minutes. */
function installed() {
  if (!found || Date.now() - found.at > 5 * 60_000) {
    const apps = Promise.all(
      KNOWN.map(async (app) => {
        try {
          const { stdout } = await run("mdfind", [`kMDItemCFBundleIdentifier == '${app.id}'`], { timeout: 5000 });
          return stdout.trim() ? app : undefined;
        } catch {
          return undefined;
        }
      }),
    ).then((apps) => apps.filter((a): a is EditorChoice => !!a));
    found = { at: Date.now(), apps };
  }
  return found.apps;
}

/** What the picker shows: the installed editors, the macOS default, and which one is in use. */
export async function editors() {
  const [settings, apps] = await Promise.all([loadSettings(), installed()]);
  const options = [...apps, SYSTEM];
  const saved = settings.editor;
  if (saved && !options.some((o) => o.id === saved)) options.push({ id: saved, name: `Command: ${saved}` });
  const current = saved ?? apps.find((a) => a.id !== "com.apple.TextEdit")?.id ?? SYSTEM.id;
  return { current, options };
}

/** Saves the editor picked in the window. Only an option the picker offers is accepted. */
export async function pickEditor(id: string) {
  const { options } = await editors();
  if (!options.some((o) => o.id === id)) throw new Error("That editor is not installed.");
  await saveSettings({ ...(await loadSettings()), editor: id });
}

export async function openInEditor(path: string) {
  const { current } = await editors();
  if (current === SYSTEM.id) await run("open", [path], { timeout: 10_000 });
  else if (KNOWN.some((k) => k.id === current)) await run("open", ["-b", current, path], { timeout: 10_000 });
  else await run(current, [path], { timeout: 10_000 }); // a command from older settings
}
