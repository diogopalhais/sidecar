// From Neon UI (ui.neon.com, MIT), itself inspired by Chain of Thought in
// Vercel's AI Elements. Changed for Sidecar: Lucide icon, no shimmer, no search
// results or images, Sidecar's greys so pending steps stay readable (4.5:1),
// and 12px labels to match the rows.

import { Collapsible } from "@base-ui/react/collapsible";
import { ChevronRight } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

export type ChainOfThoughtProps = Collapsible.Root.Props;

/* ─────────────────────────────────────────────────────
 * Discrete, labelled steps on the house log-line rail,
 * folded behind a header the reader can open and close.
 * ─────────────────────────────────────────────────── */
export const ChainOfThought = ({ className, ...props }: ChainOfThoughtProps) => (
  <Collapsible.Root
    className={cn("w-full min-w-0 border-l-2 border-border pl-2.5", className)}
    data-slot="chain-of-thought"
    {...props}
  />
);

export type ChainOfThoughtHeaderProps = Collapsible.Trigger.Props;

/** The fold's handle. */
export const ChainOfThoughtHeader = ({ children, className, ...props }: ChainOfThoughtHeaderProps) => (
  <Collapsible.Trigger
    className={cn(
      "group inline-flex max-w-full items-center gap-1 rounded-sm py-0.5 text-[12px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
      className,
    )}
    data-slot="chain-of-thought-header"
    {...props}
  >
    <ChevronRight
      aria-hidden
      strokeWidth={2}
      className="size-3 shrink-0 transition-transform duration-200 group-data-[panel-open]:rotate-90 motion-reduce:transition-none"
    />
    {children}
  </Collapsible.Trigger>
);

export type ChainOfThoughtContentProps = Collapsible.Panel.Props & {
  /** false: children are any content, not `ChainOfThoughtStep` items. */
  list?: boolean;
};

/** The unfolding step list. Children are `ChainOfThoughtStep` items, unless `list` is false. */
export const ChainOfThoughtContent = ({ children, className, list = true, ...props }: ChainOfThoughtContentProps) => (
  <Collapsible.Panel
    className={cn(
      "h-[var(--collapsible-panel-height)] overflow-hidden transition-[height] duration-200 ease-out data-[ending-style]:h-0 data-[starting-style]:h-0 motion-reduce:transition-none",
      className,
    )}
    data-slot="chain-of-thought-content"
    {...props}
  >
    {list ? <ol className="flex flex-col pt-1.5">{children}</ol> : <div className="pt-1.5">{children}</div>}
  </Collapsible.Panel>
);

export type ChainOfThoughtStepStatus = "complete" | "active" | "pending";

const STEP_LABEL_CLASS: Record<ChainOfThoughtStepStatus, string> = {
  active: "text-foreground",
  complete: "text-muted-foreground",
  pending: "text-subtle-foreground",
};

const STEP_GLYPH_CLASS: Record<ChainOfThoughtStepStatus, string> = {
  active: "text-status-working",
  complete: "text-muted-foreground",
  pending: "text-subtle-foreground/60",
};

export type ChainOfThoughtStepProps = Omit<ComponentProps<"li">, "children"> & {
  /** Replaces the default square status dot, e.g. a small icon. */
  icon?: ReactNode;
  label: ReactNode;
  /** Dimmed detail line under the label. */
  description?: ReactNode;
  status?: ChainOfThoughtStepStatus;
  children?: ReactNode;
};

/** One step on a connected vertical rail. The active step's dot breathes. */
export const ChainOfThoughtStep = ({
  children,
  className,
  description,
  icon,
  label,
  status = "complete",
  ...props
}: ChainOfThoughtStepProps) => (
  <li
    aria-current={status === "active" ? "step" : undefined}
    className={cn(
      "relative flex gap-2.5 pb-1.5 last:pb-0.5",
      "before:absolute before:top-[15px] before:bottom-0 before:left-[5.5px] before:w-px before:bg-border last:before:hidden",
      className,
    )}
    data-slot="chain-of-thought-step"
    data-status={status}
    {...props}
  >
    <span
      aria-hidden="true"
      className={cn("flex size-3 shrink-0 translate-y-[3px] items-center justify-center [&_svg]:size-3", STEP_GLYPH_CLASS[status])}
    >
      {icon ?? <span className={cn("size-1.5 bg-current", status === "active" && "neon-status-breathe")} />}
    </span>
    <div className="min-w-0 flex-1">
      <div className={cn("text-[12px] leading-[18px]", STEP_LABEL_CLASS[status])}>{label}</div>
      {description ? <div className="text-[11px] text-subtle-foreground">{description}</div> : null}
      {children}
    </div>
  </li>
);
