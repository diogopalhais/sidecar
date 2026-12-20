// Sidecar's logo: a pixel jellyfish that pulses and drifts. Adapted from the
// pixloader jellyfish loader. It draws in the element's text colour, holds
// still when the person asks for reduced motion, and also makes the favicon.
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

type Rgb = [number, number, number];

// The bell, as cells around the centre.
const BELL: [number, number][] = [
  [-2, -5], [-1, -5], [0, -5], [1, -5], [2, -5],
  [-3, -4], [-2, -4], [-1, -4], [0, -4], [1, -4], [2, -4], [3, -4],
  [-4, -3], [-3, -3], [-2, -3], [-1, -3], [0, -3], [1, -3], [2, -3], [3, -3], [4, -3],
  [-4, -2], [-3, -2], [-2, -2], [-1, -2], [0, -2], [1, -2], [2, -2], [3, -2], [4, -2],
  [-4, -1], [-3, -1], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [3, -1], [4, -1],
  [-3, 0], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [3, 0],
];
const TENTACLES = [-4, -2, 0, 2, 4];

const rgba = ([r, g, b]: Rgb, a: number) => `rgba(${r},${g},${b},${a})`;

/** Draws one frame at time `t` (ms) on a square of `size` px, with cells of `cell` px. */
function draw(ctx: CanvasRenderingContext2D, size: number, cell: number, t: number, color: Rgb) {
  ctx.clearRect(0, 0, size, size);
  const cx = size / 2;
  const cy = size / 2 - cell / 2; // the tentacles hang lower than the bell rises
  const bob = Math.sin(0.0014 * t) * (cell > 1 ? 1.5 : 0.7);
  for (const [x, y] of BELL) {
    // A brightness wave runs out from the centre of the bell.
    const wave = Math.max(0, Math.sin(0.002 * t - 0.28 * Math.hypot(x, y))) ** 2;
    ctx.fillStyle = rgba(color, 0.2 + 0.6 * wave);
    ctx.fillRect(Math.round(cx + x * cell), Math.round(cy + y * cell + bob), cell, cell);
  }
  TENTACLES.forEach((x0, i) => {
    const phase = 0.0022 * t + 0.8 * i;
    for (let k = 1; k <= 5; k++) {
      const sway = 1.2 * Math.sin(phase + 0.5 * k);
      const alpha = (0.55 - 0.08 * k) * Math.abs(Math.sin(phase + 0.3 * k));
      if (alpha < 0.04) continue;
      ctx.fillStyle = rgba(color, alpha);
      ctx.fillRect(Math.round(cx + (x0 + sway) * cell), Math.round(cy + k * cell + bob), cell, cell);
    }
  });
}

/** The element's text colour as RGB, so the logo follows the theme. Any CSS colour
 * works (the theme uses oklch): one pixel is painted with it and read back. */
function textColor(el: Element): Rgb {
  const probe = document.createElement("canvas");
  probe.width = probe.height = 1;
  const ctx = probe.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = getComputedStyle(el).color;
  ctx.fillRect(0, 0, 1, 1);
  const [r = 148, g = 148, b = 148] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

const STILL_AT = 900; // a frame where the bell is lit and the tentacles show

/** The animated logo. `still` draws one frame, as reduced motion does. */
export function Jellyfish({ size = 24, still: fixed = false, className }: { size?: number; still?: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const scale = window.devicePixelRatio || 2;
    canvas.width = size * scale;
    canvas.height = size * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    const cell = Math.max(1, Math.floor(size / 12));

    let color = textColor(canvas);
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const recolor = () =>
      requestAnimationFrame(() => {
        color = textColor(canvas);
        if (fixed) draw(ctx, size, cell, STILL_AT, color);
      });
    scheme.addEventListener("change", recolor);

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const start = performance.now();
    let raf = 0;
    const loop = () => {
      const stop = fixed || still.matches;
      draw(ctx, size, cell, stop ? STILL_AT : performance.now() - start, color);
      raf = stop ? 0 : requestAnimationFrame(loop);
    };
    loop();
    const onMotion = () => {
      cancelAnimationFrame(raf);
      loop();
    };
    still.addEventListener("change", onMotion);
    return () => {
      cancelAnimationFrame(raf);
      scheme.removeEventListener("change", recolor);
      still.removeEventListener("change", onMotion);
    };
  }, [size, fixed]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={cn("shrink-0 [image-rendering:pixelated]", className)}
      style={{ width: size, height: size }}
    />
  );
}

/** Sets the page's favicon to a still jellyfish, in grey that reads on light and dark tabs. */
export function setJellyfishFavicon() {
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  draw(canvas.getContext("2d")!, size, 2, STILL_AT, [128, 128, 128]);
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.append(link);
  }
  link.href = canvas.toDataURL("image/png");
}
