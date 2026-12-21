import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/* ─────────────────────────────────────────────────────────
 * Round graphics for the totals, all the same size and
 * stroke so a row of them reads as one set:
 *
 *   Gauge     a 270° track open at the bottom, filled to a
 *             percent. Blue, amber from 80%, red from 95%.
 *             The track is the fill's own colour, faint.
 *   Donut     a full ring split into parts, 2px apart.
 *   IconRing  an empty track with an icon, for a figure that
 *             has no ratio to draw, so its tile lines up.
 *
 * The caller says in words what the colour says, such as
 * "near limit" or "5 waiting".
 * ───────────────────────────────────────────────────────── */

const STROKE = 3.5;
const GAP = 2;

export function gaugeTone(percent: number) {
  return percent >= 95 ? "text-destructive" : percent >= 80 ? "text-status-waiting" : "text-primary";
}

function Frame({ size, className, children, svg }: { size: number; className?: string; children?: ReactNode; svg: ReactNode }) {
  return (
    <span aria-hidden className={cn("relative inline-grid shrink-0 place-items-center", className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0">
        {svg}
      </svg>
      {children}
    </span>
  );
}

function circle(size: number) {
  const r = (size - STROKE) / 2;
  return { r, c: 2 * Math.PI * r, cx: size / 2 };
}

export function Gauge({ percent, size = 32, className }: { percent: number; size?: number; className?: string }) {
  const { r, c, cx } = circle(size);
  const arc = c * 0.75;
  const share = Math.min(1, Math.max(0, percent / 100));
  const common = { cx, cy: cx, r, fill: "none", stroke: "currentColor", strokeWidth: STROKE, strokeLinecap: "round" as const };
  return (
    <Frame
      size={size}
      className={cn(gaugeTone(percent), className)}
      svg={
        <g transform={`rotate(135 ${cx} ${cx})`}>
          <circle {...common} strokeOpacity={0.16} strokeDasharray={`${arc} ${c}`} />
          {share > 0 && (
            <circle
              {...common}
              strokeDasharray={`${arc * share} ${c}`}
              className="transition-[stroke-dasharray] duration-300 ease-out motion-reduce:transition-none"
            />
          )}
        </g>
      }
    >
      <span className="relative font-mono text-[9px] font-medium text-foreground tabular-nums">{Math.round(percent)}%</span>
    </Frame>
  );
}

export type DonutPart = { key: string; value: number; color: string };

export function Donut({ parts, size = 32, children, className }: { parts: DonutPart[]; size?: number; children?: ReactNode; className?: string }) {
  const { r, c, cx } = circle(size);
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((n, p) => n + p.value, 0);
  const gap = shown.length > 1 ? GAP : 0;
  let start = 0;
  return (
    <Frame
      size={size}
      className={cn("text-subtle-foreground", className)}
      svg={
        <g transform={`rotate(-90 ${cx} ${cx})`}>
          <circle cx={cx} cy={cx} r={r} fill="none" stroke="currentColor" strokeOpacity={0.16} strokeWidth={STROKE} />
          {total > 0 &&
            shown.map((p) => {
              const length = (c * p.value) / total;
              const dash = Math.max(length - gap, 1);
              const el = (
                <circle
                  key={p.key}
                  cx={cx}
                  cy={cx}
                  r={r}
                  fill="none"
                  stroke={p.color}
                  strokeWidth={STROKE}
                  strokeDasharray={`${dash} ${c}`}
                  strokeDashoffset={-start}
                />
              );
              start += length;
              return el;
            })}
        </g>
      }
    >
      {children}
    </Frame>
  );
}

export function IconRing({ size = 32, children, className }: { size?: number; children: ReactNode; className?: string }) {
  const { r, cx } = circle(size);
  return (
    <Frame
      size={size}
      className={cn("text-subtle-foreground", className)}
      svg={<circle cx={cx} cy={cx} r={r} fill="none" stroke="currentColor" strokeOpacity={0.16} strokeWidth={STROKE} />}
    >
      {children}
    </Frame>
  );
}
