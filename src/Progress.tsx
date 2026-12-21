import { Check } from "lucide-react";
import { useCallback, useState } from "react";
import type { Progress as ProgressData, Step } from "../core/types.ts";
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtHeader,
  ChainOfThoughtStep,
  type ChainOfThoughtStepStatus,
} from "@/components/chain-of-thought/chain-of-thought";
import { cn } from "@/lib/utils";

const STATUS: Record<Step["status"], ChainOfThoughtStepStatus> = {
  completed: "complete",
  in_progress: "active",
  pending: "pending",
};

/** The open or closed state of a fold, kept across reloads. */
export function useOpen(storageKey: string, initial: boolean) {
  const [open, setState] = useState(() => {
    const saved = localStorage.getItem(storageKey);
    return saved ? saved === "open" : initial;
  });
  // Saved only when you open or close it, so a changed default reaches folds you never touched.
  const setOpen = useCallback(
    (next: boolean) => {
      setState(next);
      localStorage.setItem(storageKey, next ? "open" : "closed");
    },
    [storageKey],
  );
  return [open, setOpen] as const;
}

/** A session's steps: a summary line that opens into the full list. */
export function Progress({ sessionKey, progress }: { sessionKey: string; progress: ProgressData }) {
  const [open, setOpen] = useOpen(`ward.fold.steps.${sessionKey}`, false);
  const { steps } = progress;
  const done = steps.filter((s) => s.status === "completed").length;
  const active = steps.find((s) => s.status === "in_progress");
  const next = active ?? steps.find((s) => s.status === "pending");
  const summary = active ? active.activeForm || active.subject : next ? `Next: ${next.subject}` : "All steps done";

  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="mt-2">
      <ChainOfThoughtHeader className="pointer-events-auto w-full">
        <Segments steps={steps} />
        <span className="shrink-0 font-mono text-[11px] tabular-nums">
          {done}/{steps.length}
        </span>
        <span className={cn("min-w-0 truncate", active && "text-foreground")}>{summary}</span>
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent>
        {steps.map((step) => (
          <ChainOfThoughtStep
            key={step.id}
            status={STATUS[step.status]}
            label={step.status === "in_progress" ? step.activeForm || step.subject : step.subject}
            icon={step.status === "completed" ? <Check strokeWidth={2.25} /> : undefined}
          />
        ))}
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}

/**
 * One short bar per step, dithered like the logo: done is solid, in progress a
 * green checkerboard, to do a sparse grid of dots. The count beside it carries
 * the same news in words.
 */
function Segments({ steps }: { steps: Step[] }) {
  return (
    <span aria-hidden className="mx-0.5 flex h-1 w-16 shrink-0 gap-px overflow-hidden">
      {steps.map((step) => (
        <span
          key={step.id}
          className={cn(
            "h-full flex-1",
            step.status === "completed" && "bg-muted-foreground",
            step.status === "in_progress" && "dither-50 text-status-working",
            step.status === "pending" && "dither-25 text-subtle-foreground",
          )}
        />
      ))}
    </span>
  );
}
