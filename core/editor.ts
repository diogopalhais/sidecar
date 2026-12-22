// Opens a file from the Setup or Skills list in the editor picked in Ward's
// settings ("editor"). The setting holds an app's bundle id, "system" for the
// Mac's default app for that file type, or, from older settings, a command.
// Apps open with `open -b`, so an editor works without its command on the PATH.

import { execFile } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import { extname } from "node:path";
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

// Files that `open` runs instead of showing.
const RUNS = /^\.(sh|zsh|bash|fish|command|tool|terminal|app|workflow|action|jar|pkg|mpkg|scpt|applescript)$/i;
// TypeScript: macOS takes these for video, so their default app is a video player.
const NOT_VIDEO = /^\.[mc]?ts$/i;

/** Whether a file must open as text in the editor, not in its default app. Exported for tests. */
export function needsEditor(path: string, mode: number) {
  const ext = extname(path);
  return RUNS.test(ext) || NOT_VIDEO.test(ext) || (mode & 0o111) !== 0;
}

/**
 * Opens a file in the Mac's default app for its type. A script or program opens in the
 * editor, because its default app would run it. So does a file with no default app.
 */
export async function openFile(path: string) {
  const target = await realpath(path).catch(() => undefined);
  const info = target ? await stat(target) : undefined;
  if (!target || !info) throw new Error("That file is no longer there.");
  if (!info.isFile()) throw new Error("That is not a file.");
  if (!needsEditor(target, info.mode)) {
    try {
      await run("open", [target], { timeout: 10_000 });
      return;
    } catch {
      // no app is set for this type
    }
  }
  const { current } = await editors();
  if (current === SYSTEM.id) await run("open", ["-t", target], { timeout: 10_000 }); // the default text editor
  else await openInEditor(target);
}
