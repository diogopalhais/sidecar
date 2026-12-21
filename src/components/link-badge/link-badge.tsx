import { Globe, Server, type LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

/* ─────────────────────────────────────────────────────────
 * A link to something outside Sidecar, drawn as a small
 * badge with the icon of where it goes: GitHub's mark for
 * github.com, a server for a local port, a globe otherwise.
 * The icon tells you where a click takes you before you
 * read the label.
 * ───────────────────────────────────────────────────────── */

/** GitHub's mark (Octicons mark-github, MIT). Lucide has no brand icons. */
function GitHubMark({ size = 12, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden className={className}>
      <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
    </svg>
  );
}

type Source = { name: string; icon: LucideIcon | typeof GitHubMark };

/** Where a URL goes, for its icon and the hover text. */
export function sourceOf(url: string): Source {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return { name: "link", icon: Globe };
  }
  if (host === "github.com" || host.endsWith(".github.com")) return { name: "GitHub", icon: GitHubMark };
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") return { name: "this Mac", icon: Server };
  return { name: host.replace(/^www\./, ""), icon: Globe };
}

export type LinkBadgeProps = Omit<ComponentProps<"a">, "children"> & {
  href: string;
  children: ReactNode;
  /** Amber, for a link that needs you, such as a PR waiting on your review. */
  warn?: boolean;
};

export function LinkBadge({ href, children, warn, className, title, ...props }: LinkBadgeProps) {
  const { name, icon: Icon } = sourceOf(href);
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={title ?? `Open in ${name === "this Mac" ? "your browser" : name}: ${href}`}
      data-slot="link-badge"
      className={cn(
        // 20px tall in dense rows; the pseudo-element brings the target to 24px.
        "pointer-events-auto relative inline-flex h-5 max-w-full min-w-0 shrink-0 items-center gap-1 rounded-sm border px-1.5 font-mono text-[11px] tabular-nums",
        "before:absolute before:-inset-y-0.5 before:inset-x-0",
        "transition-[background-color,color,border-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring active:bg-foreground/10",
        warn
          ? "border-status-waiting/40 bg-status-waiting-surface text-status-waiting-foreground hover:bg-status-waiting/15"
          : "border-border bg-card text-muted-foreground hover:border-foreground/20 hover:text-foreground",
        className,
      )}
      {...props}
    >
      <Icon size={11} aria-hidden className="shrink-0" />
      <span className="min-w-0 truncate">{children}</span>
    </a>
  );
}
