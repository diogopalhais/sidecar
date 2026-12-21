import { Tabs as Base } from "@base-ui/react/tabs";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

/* ─────────────────────────────────────────────────────────
 * Tabs inside a project: a quiet segmented row. The selected
 * tab is a card on a muted track (outer radius 6 = inner 4 +
 * 2 padding). Switching happens many times an hour, so it
 * does not animate. Base UI gives the roles, arrow keys and
 * the link between each tab and its panel.
 * ───────────────────────────────────────────────────────── */

export const Tabs = Base.Root;

export function TabList({ className, ...props }: ComponentProps<typeof Base.List>) {
  return (
    <Base.List
      activateOnFocus
      className={cn("inline-flex max-w-full min-w-0 items-center gap-0.5 overflow-hidden rounded-md bg-muted p-0.5", className)}
      {...props}
    />
  );
}

export function Tab(props: { value: string; icon?: ReactNode; label: string; count?: number; warn?: boolean; title?: string }) {
  const { value, icon, label, count, warn, title } = props;
  return (
    <Base.Tab
      value={value}
      title={title}
      className={cn(
        "group inline-flex h-6 min-w-0 items-center gap-1.5 rounded-[4px] px-2 text-[12px] text-muted-foreground [&>svg]:shrink-0",
        "transition-[background-color,color] duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        "data-[active]:bg-card data-[active]:text-foreground data-[active]:shadow-[0_1px_2px_rgb(15_23_42/0.08)] dark:data-[active]:bg-foreground/10 dark:data-[active]:shadow-none",
      )}
    >
      {icon}
      <span className="min-w-0 truncate">{label}</span>
      {count != null && (
        <span className={cn("shrink-0 font-mono text-[11px] tabular-nums", warn ? "text-status-waiting-foreground" : "text-subtle-foreground")}>
          {count}
        </span>
      )}
    </Base.Tab>
  );
}

export function TabPanel({ className, ...props }: ComponentProps<typeof Base.Panel>) {
  return <Base.Panel className={cn("min-w-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/60", className)} {...props} />;
}
