// A project's repo line. On GitHub: the PRs and CI fold, with the repo's own
// details at the top. Not on GitHub: a helper that asks the usual questions
// (owner, name, private or public, description, licence), shows the prompt,
// and sends it to an idle session of the project, so Claude does the work there.

import { Check, Copy, Send } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { publishPrompt, repoName, type PublishChoice } from "../core/publish.ts";
import type { LocalRepo, Project, PullRequests, Session } from "../core/types.ts";
import { ChainOfThought, ChainOfThoughtContent, ChainOfThoughtHeader } from "@/components/chain-of-thought/chain-of-thought";
import { cn } from "@/lib/utils";
import { act } from "./Actions.tsx";
import { useOpen } from "./Progress.tsx";
import { ProjectPrs } from "./Prs.tsx";

export function ProjectRepo({ project, prs, now, sessions }: { project: Project; prs: PullRequests; now: number; sessions: Session[] }) {
  const local = project.local;
  if (project.repo) return <ProjectPrs project={project} prs={prs} now={now} />;
  if (!local || local.holdsRepos) return null; // not read yet, or a folder of repos
  if (local.remote) {
    return (
      <p title={local.remote} className="mb-1.5 truncate border-l-2 border-border px-2 pl-2.5 font-mono text-[11px] text-subtle-foreground">
        origin is not on GitHub: {local.remote}
      </p>
    );
  }
  return <PublishHelper project={project} local={local} sessions={sessions} />;
}

type Accounts = { login?: string; orgs: string[]; error?: string };

function useAccounts(enabled: boolean) {
  const [accounts, setAccounts] = useState<Accounts>();
  useEffect(() => {
    if (!enabled || accounts) return;
    if (new URLSearchParams(location.search).has("demo")) return setAccounts({ login: "me", orgs: ["my-team"] });
    fetch("/api/github/accounts")
      .then((r) => r.json() as Promise<Accounts>)
      .then(setAccounts, () => setAccounts({ orgs: [], error: "Could not reach the Sidecar server." }));
  }, [enabled, accounts]);
  return accounts;
}

/** Sessions of the project that can take the prompt now: idle, in a pane Sidecar can type into. */
const canTake = (s: Session) => s.state === "idle" && s.kind !== "bg" && (s.terminal === "iTerm" || s.terminal === "Rex");

const field =
  "h-7 min-w-0 rounded-md border border-border bg-background px-2 text-[12px] text-foreground transition-[border-color] hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring";

function PublishHelper({ project, local, sessions }: { project: Project; local: LocalRepo; sessions: Session[] }) {
  const [open, setOpen] = useOpen(`sidecar.publish.${project.key}`, false);
  const accounts = useAccounts(open);
  const id = useId();
  const [owner, setOwner] = useState("");
  const [name, setName] = useState(() => repoName(project.name));
  const [visibility, setVisibility] = useState<PublishChoice["visibility"]>("private");
  const [description, setDescription] = useState(local.description ?? "");
  const [license, setLicense] = useState<PublishChoice["license"]>("MIT");
  const [target, setTarget] = useState<string>();
  const [status, setStatus] = useState<{ ok: boolean; text: string }>();
  const [copied, setCopied] = useState(false);

  const who = owner || accounts?.login || "";
  const prompt = useMemo(
    () => publishPrompt({ owner: who || "your-account", name, visibility, description, license: visibility === "public" ? license : "none" }, local),
    [who, name, visibility, description, license, local],
  );
  const takers = sessions.filter(canTake);
  const to = takers.find((s) => s.key === target) ?? takers[0];
  const what = local.git ? "Not on GitHub" : "Not a git repo";

  async function send() {
    if (!to) return;
    setStatus(undefined);
    const error = await act(to.key, { action: "reply", text: prompt });
    setStatus(
      error
        ? { ok: false, text: error }
        : { ok: true, text: `Sent to ${to.title}. Follow it there: this line shows the repo once it's pushed.` },
    );
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatus({ ok: false, text: "Could not copy: select the prompt and copy it." });
    }
  }

  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="mb-1.5 px-2">
      <ChainOfThoughtHeader className="w-full">
        <span className="min-w-0 truncate font-mono text-[11px]">
          {what}
          <span className="text-subtle-foreground"> · set it up</span>
        </span>
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent list={false}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className="flex flex-col gap-2.5 pt-1 pb-2 pl-1 text-[12px]"
        >
          {accounts?.error && <p className="text-status-waiting-foreground">{accounts.error}</p>}

          <div className="flex min-w-0 flex-col gap-1">
            <span id={`${id}-repo`} className="text-muted-foreground">
              Repo
            </span>
            <div role="group" aria-labelledby={`${id}-repo`} className="flex min-w-0 items-center gap-1">
              {accounts && !accounts.error ? (
                <select aria-label="Owner" value={who} onChange={(e) => setOwner(e.target.value)} className={cn(field, "max-w-[45%] shrink-0")}>
                  {[accounts.login, ...accounts.orgs].filter(Boolean).map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  aria-label="Owner"
                  value={owner}
                  placeholder={accounts ? "owner" : "Reading accounts…"}
                  onChange={(e) => setOwner(e.target.value)}
                  className={cn(field, "w-28 shrink-0")}
                />
              )}
              <span aria-hidden className="text-subtle-foreground">
                /
              </span>
              <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} className={cn(field, "flex-1 font-mono text-[11px]")} />
            </div>
          </div>

          <fieldset className="flex min-w-0 flex-col gap-1">
            <legend className="mb-1 text-muted-foreground">Who can see it</legend>
            <div className="flex gap-1">
              {(["private", "public"] as const).map((v) => (
                <label
                  key={v}
                  className={cn(
                    "inline-flex h-7 cursor-pointer items-center rounded-md px-2.5 transition-[background-color,color] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-ring",
                    visibility === v ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                  )}
                >
                  <input type="radio" name={`${id}-visibility`} value={v} checked={visibility === v} onChange={() => setVisibility(v)} className="sr-only" />
                  {v === "private" ? "Private: only you" : "Public: anyone"}
                </label>
              ))}
            </div>
          </fieldset>

          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-muted-foreground">Description (optional)</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className={cn(field, "w-full")} />
          </label>

          {visibility === "public" && !local.hasLicense && (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-muted-foreground">Licence</span>
              <select value={license} onChange={(e) => setLicense(e.target.value as PublishChoice["license"])} className={cn(field, "w-full")}>
                <option value="MIT">MIT: anyone can use it, with credit</option>
                <option value="Apache-2.0">Apache 2.0: like MIT, with a patent grant</option>
                <option value="none">None: all rights reserved</option>
              </select>
            </label>
          )}

          <div className="flex min-w-0 flex-col gap-1">
            <span id={`${id}-prompt`} className="text-muted-foreground">
              Prompt for Claude
            </span>
            <pre
              aria-labelledby={`${id}-prompt`}
              tabIndex={0}
              className="max-h-48 overflow-auto rounded-md border border-border bg-card px-2 py-1.5 font-mono text-[11px] leading-[16px] whitespace-pre-wrap text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
            >
              {prompt}
            </pre>
          </div>

          {takers.length > 1 && (
            <label className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 text-muted-foreground">Send to</span>
              <select value={to?.key} onChange={(e) => setTarget(e.target.value)} className={cn(field, "flex-1")}>
                {takers.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="submit"
              disabled={!to || !who}
              className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-md bg-primary px-2.5 font-medium text-primary-foreground transition-[background-color] hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:bg-primary/50"
            >
              <Send size={12} strokeWidth={2} aria-hidden className="shrink-0" />
              <span className="truncate">{to ? `Send to ${to.title}` : "Send"}</span>
            </button>
            <button
              type="button"
              onClick={copy}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2.5 text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {copied ? <Check size={12} strokeWidth={2} aria-hidden /> : <Copy size={12} strokeWidth={2} aria-hidden />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          {!to && (
            <p className="text-subtle-foreground">
              {sessions.some((s) => s.state === "working" || s.state === "waiting")
                ? "The sessions here are busy. Send it when one is idle, or copy it."
                : "No session here can take it from Sidecar: copy it into one."}
            </p>
          )}
          {status && (
            <p role="status" className={status.ok ? "text-muted-foreground" : "text-status-waiting-foreground"}>
              {status.text}
            </p>
          )}
        </form>
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
