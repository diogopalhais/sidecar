// Collie's logo: a pixel border collie, seen from the front. It draws in the
// element's text colour, so it follows the theme, and it shows the app's state:
// it watches while sessions work and blinks now and then, its ears go up when a
// session waits on you, and it sleeps when all is quiet. With reduced motion it
// does not blink. site/main.js draws the same sprite on the website.
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export type CollieMood = "watch" | "alert" | "sleep";

type Rgb = [number, number, number];

// Opacity per character: dark fur, the folded ear tips, the white blaze and ruff.
const ALPHA: Record<string, number> = { "#": 0.92, "+": 0.62, ".": 0.3 };

// The face from the eyes down, shared by every mood. "_" is an open eye (left empty).
const FACE = [
  "  ###..###  ",
  "   ##..##   ",
  "   #....#   ",
  "    ....    ",
  "    .##.    ",
  " ..      .. ",
  "............",
];
const EYES_OPEN = " ##_#..#_## ";
const EYES_SHUT = " ####..#### ";

const SPRITES: Record<CollieMood | "blink", string[]> = {
  // Ear tips folded forward, as a collie's are at rest.
  watch: [" +        + ", "  ##    ##  ", " ####  #### ", " ####..#### ", EYES_OPEN, ...FACE],
  blink: [" +        + ", "  ##    ##  ", " ####  #### ", " ####..#### ", EYES_SHUT, ...FACE],
  // Ears straight up: something needs you.
  alert: ["  #      #  ", "  ##    ##  ", " ####  #### ", " ####..#### ", EYES_OPEN, ...FACE],
  // Ears down a row and eyes shut.
  sleep: ["            ", " +        + ", " ###    ### ", " ####..#### ", EYES_SHUT, ...FACE],
};
const GRID = 12;

const BLINK_EVERY = 4800; // ms between blinks
const BLINK_FOR = 140; // ms the eyes stay shut

/** Draws one frame on a square of `size` px with cells of `cell` px. */
export function drawCollie(ctx: CanvasRenderingContext2D, size: number, cell: number, rows: string[], [r, g, b]: Rgb) {
  ctx.clearRect(0, 0, size, size);
  const offset = Math.round((size - GRID * cell) / 2);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const alpha = ALPHA[row.charAt(x)];
      if (!alpha) continue;
      ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
      ctx.fillRect(offset + x * cell, offset + y * cell, cell, cell);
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

/** The logo. `still` never blinks, as reduced motion does. */
export function Collie({
  size = 24,
  mood = "watch",
  still: fixed = false,
  className,
}: {
  size?: number;
  mood?: CollieMood;
  still?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const scale = window.devicePixelRatio || 2;
    canvas.width = size * scale;
    canvas.height = size * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    const cell = Math.max(1, Math.floor(size / GRID));

    let color = textColor(canvas);
    let shut = false;
    const paint = () => drawCollie(ctx, size, cell, SPRITES[shut ? "blink" : mood], color);
    paint();

    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const recolor = () =>
      requestAnimationFrame(() => {
        color = textColor(canvas);
        paint();
      });
    scheme.addEventListener("change", recolor);

    // Only the watching collie blinks: an alert one stares, a sleeping one is shut.
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer = 0;
    const blink = () => {
      if (reduced.matches) return;
      shut = true;
      paint();
      timer = window.setTimeout(() => {
        shut = false;
        paint();
      }, BLINK_FOR);
    };
    const every = fixed || mood !== "watch" ? 0 : window.setInterval(blink, BLINK_EVERY);

    return () => {
      window.clearInterval(every);
      window.clearTimeout(timer);
      scheme.removeEventListener("change", recolor);
    };
  }, [size, mood, fixed]);

  // The header's text already says what waits, so the picture stays silent.
  return (
    <canvas
      ref={ref}
      aria-hidden
      className={cn("shrink-0 [image-rendering:pixelated]", className)}
      style={{ width: size, height: size }}
    />
  );
}

/** Sets the page's favicon to the watching collie, in grey that reads on light and dark tabs. */
export function setCollieFavicon() {
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  drawCollie(canvas.getContext("2d")!, size, 2, SPRITES.watch, [128, 128, 128]);
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.append(link);
  }
  link.href = canvas.toDataURL("image/png");
}

