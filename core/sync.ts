import type { FileChanges } from "./types.ts";

/** What of a session's work is only on this Mac: uncommitted files it changed, and commits not pushed. */
export function toSync(files?: FileChanges) {
  const uncommitted = files?.edited.filter((f) => f.uncommitted) ?? [];
  const ahead = files?.ahead ?? 0;
  return { uncommitted, ahead, any: uncommitted.length > 0 || ahead > 0 };
}
