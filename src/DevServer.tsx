import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown, GitBranch } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { DevState } from "../core/types.ts";
import { cn } from "./lib/utils.ts";

interface Instance {
  dev: boolean;
  branch: string;
  pid?: number;
}

const instance = () => fetch("/api/instance").then((r) => r.json() as Promise<Instance>);
const devState = () => fetch("/api/dev").then((r) => (r.ok ? (r.json() as Promise<DevState | null>) : null));

/** Which server this page comes from: the main one, or the dev one with its branch. */
export function useInstance(demo: boolean): Instance | undefined {
  const [value, setValue] = useState<Instance>();
  useEffect(() => {
    if (demo) return;
    const check = () => instance().then(setValue, () => {});
    check();
    addEventListener("focus", check);
    return () => removeEventListener("focus", check);
  }, [demo]);
  useEffect(() => {
    document.title = value?.dev ? `Ward dev · ${value.branch || "detached"}` : "Ward";
  }, [value]);
  return value;
}

/**
 * In the dev page's header: says that this is not the main Ward, with the
 * branch it runs, so the two are never mixed up. Click it to run another one.
 */
export function DevMarker({ branch }: { branch: string }) {
  return (
    <BranchMenu
      here
      align="start"
      label={`Dev server, on ${branch || "a detached commit"}: change the branch`}
      className="inline-flex h-6 max-w-full min-w-0 shrink items-center gap-1 rounded-sm bg-primary/15 px-1.5 font-mono text-[11px] leading-none font-normal text-primary transition-[background-color] hover:bg-primary/25"
    >
      {(target) => (
        <>
          {/* In a sidebar the colour says "dev", so the branch gets the room. */}
          <span className="hidden shrink-0 @[40rem]:inline">dev ·</span>
          <span className="min-w-0 truncate">{target ? `to ${target}…` : branch || "detached"}</span>
          <ChevronDown size={11} strokeWidth={2} className="shrink-0" aria-hidden />
        </>
      )}
    </BranchMenu>
  );
}

/** In the main page's header, when there is a dev folder: the way back when the dev page's own branch has no menu. */
export function DevButton() {
  const [exists, setExists] = useState(false);
  useEffect(() => {
    devState().then((s) => setExists(!!s), () => {});
  }, []);
  if (!exists) return null;
  return (
    <BranchMenu
      align="end"
      label="Dev server: change the branch"
      className="relative grid size-6 place-items-center rounded-sm text-muted-foreground transition-[color] after:absolute after:-inset-2 hover:text-foreground"
    >
      {(target) => <GitBranch size={16} strokeWidth={1.75} className={cn(target && "text-primary")} aria-hidden />}
    </BranchMenu>
  );
}

const TIMEOUT = 120_000;

function BranchMenu({ here = false, align, label, className, children }: {
  here?: boolean; align: "start" | "end"; label: string; className: string; children: (target?: string) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<DevState | null>();
  const [target, setTarget] = useState<string>();
  const [error, setError] = useState<string>();

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) devState().then(setState, () => setState(null));
    else setError(undefined);
  }

  function fail(message: string) {
    setTarget(undefined);
    setError(message);
    setOpen(true);
    devState().then(setState, () => {});
  }

  async function pick(branch: string) {
    setError(undefined);
    setTarget(branch);
    const before = state?.running?.pid;
    const res = await fetch("/api/dev", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ branch }) }).catch(() => undefined);
    if (res && !res.ok) return fail((await res.text()) || "The branch did not change.");
    // Done when a new server process answers with the branch. The old one says the branch as soon as its files change.
    for (const end = Date.now() + TIMEOUT; Date.now() < end; ) {
      await new Promise((r) => setTimeout(r, 700));
      const now = here ? undefined : await devState().catch(() => undefined);
      const running = here ? await instance().catch(() => undefined) : now?.running;
      if (running?.branch === branch && (running.pid === undefined || running.pid !== before)) {
        if (here) return location.reload();
        return setTarget(undefined);
      }
      const failed = here ? (await devState().catch(() => undefined))?.error : now?.error;
      if (failed) return fail(failed);
    }
    fail("The dev server did not start on this branch. Its log is ~/Library/Logs/ward-dev.log.");
  }

  return (
    <Menu.Root open={open} onOpenChange={onOpenChange}>
      <Menu.Trigger
        disabled={!!target}
        aria-label={target ? `The dev server changes to ${target}` : label}
        title={target ? `Changing to ${target}` : label}
        className={cn(className, "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring")}
      >
        {children(target)}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align={align} sideOffset={6} collisionPadding={8} className="z-50">
          <Menu.Popup className="max-h-[min(28rem,var(--available-height))] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border border-border bg-card p-1 text-[12px] text-foreground shadow-[0_12px_40px_-12px_rgb(15_23_42/0.18),0_1px_2px_rgb(15_23_42/0.06)] outline-none">
            <p className="px-2 pt-1 pb-1.5 text-muted-foreground">Branch on the dev server</p>
            {(error || state?.blocked) && (
              <p role={error ? "alert" : undefined} className={cn("px-2 pb-1.5 [overflow-wrap:anywhere]", error ? "text-destructive" : "text-status-waiting-foreground")}>
                {error ?? state?.blocked}
              </p>
            )}
            {state === undefined && <p className="px-2 pb-1.5 text-subtle-foreground">Reading the branches…</p>}
            {state === null && <p className="px-2 pb-1.5 text-subtle-foreground">Could not read the branches.</p>}
            {state?.branches.map((b) => {
              const current = b.name === state.running?.branch;
              const note = b.blocked && "Too old to run here";
              return (
                <Menu.Item
                  key={b.name}
                  title={b.blocked ?? (b.plain && here ? "This branch has no branch menu. To come back, use the main Ward or scripts/dev.sh." : undefined)}
                  disabled={current || !!b.blocked || !!state.blocked}
                  onClick={() => pick(b.name)}
                  className="flex min-h-7 cursor-default items-start gap-1.5 rounded-sm px-2 py-1.5 outline-none select-none data-[disabled]:text-subtle-foreground data-[highlighted]:bg-foreground/[0.07]"
                >
                  <span className="grid h-4 w-3 shrink-0 place-items-center">{current && <Check size={12} strokeWidth={2.25} className="text-status-working" aria-label="Runs now" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate font-mono text-[11px] leading-4", current && "text-foreground")} title={b.name}>{b.name}</span>
                    {note && !current && <span className="block text-[11px] leading-4 text-subtle-foreground">{note}</span>}
                  </span>
                  <span className="shrink-0 text-[11px] leading-4 text-subtle-foreground tabular-nums">{ago(b.at)}</span>
                </Menu.Item>
              );
            })}
            {state && !here && !state.running && <p className="px-2 pt-1 pb-1.5 text-subtle-foreground">The dev server is stopped. Choose a branch to start it.</p>}
            {here && state?.branches.some((b) => b.plain && !b.blocked && b.name !== state.running?.branch) && (
              <p className="mt-1 border-t border-border px-2 pt-1.5 pb-1 text-[11px] text-subtle-foreground">Older branches have no such menu. To come back from one, use the main Ward or scripts/dev.sh.</p>
            )}
            {state?.running && !here && (
              <>
                <div className="my-1 h-px bg-border" />
                <Menu.Item
                  render={<a href={state.url} />}
                  className="flex h-7 cursor-default items-center rounded-sm px-2 pl-[1.625rem] outline-none data-[highlighted]:bg-foreground/[0.07]"
                >
                  Open the dev page
                </Menu.Item>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function ago(at: number) {
  const m = Math.max(1, Math.round((Date.now() - at) / 60_000));
  return m < 60 ? `${m}m` : m < 60 * 24 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
}
