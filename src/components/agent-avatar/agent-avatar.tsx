// A session's avatar: a dithered hashvatar (https://www.hashvatar.com/, MIT,
// by Médhy Chabour) in a squircle. The same session always gets the same
// pattern and colours; the pattern swirls while the session works.
import { renderHashvatar } from "hashvatar";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** A superellipse (|x|^4 + |y|^4 = 1) as an SVG mask, the squircle shape. */
const SQUIRCLE = (() => {
  const n = 4;
  const points: string[] = [];
  for (let i = 0; i < 96; i++) {
    const t = (i / 96) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const x = 50 + 50 * Math.sign(c) * Math.abs(c) ** (2 / n);
    const y = 50 + 50 * Math.sign(s) * Math.abs(s) ** (2 / n);
    points.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><polygon points="${points.join(" ")}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();

function useReducedMotion() {
  const [reduce, setReduce] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduce(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return reduce;
}

export function AgentAvatar({
  hash,
  size = 20,
  animated = false,
  className,
}: {
  hash: string;
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();
  const moving = animated && !reduce;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    // Cells of 2 px keep the dither visible at small sizes.
    return renderHashvatar(canvas, { hash, size, mode: "dither", dotScale: 2, animated: moving });
  }, [hash, size, moving]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={cn("shrink-0", className)}
      style={{ width: size, height: size, maskImage: SQUIRCLE, WebkitMaskImage: SQUIRCLE, maskSize: "100% 100%", WebkitMaskSize: "100% 100%" }}
    />
  );
}
