// A session's creature: a small pixel figure in the build of the Claude Code
// mascot (a block body, two square eyes, side arms, four legs), drawn for Ward.
// Each session keeps one colour, picked from its key, in two tones with an
// ordered dither between them, the way the ward logo is shaded. The colours
// never match a status colour and are never orange: orange is the waiting
// signal, and it keeps them apart from Anthropic's own orange mascot.
//
// The pose shows the state, so the colour never has to:
//   working  looks aside at its task and sways (still under reduced motion)
//   waiting  looks up, one arm raised under an orange "!"
//   idle     sits low with its legs tucked, eyes shut, a small "z"
import { cn } from "@/lib/utils";

export type CreaturePose = "working" | "waiting" | "idle";

const W = 18;
const H = 14;

/** 4 x 4 ordered-dither thresholds. */
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** Body hues, in oklch: none near orange (waiting), green (working) or the blue accent. */
const HUES = [90, 112, 180, 200, 265, 290, 315, 345];

/** b: light tone, s: dark tone, !: the waiting mark. */
type Cell = "b" | "s" | "!" | " ";

function draw(pose: CreaturePose): Cell[] {
  const g: Cell[] = Array<Cell>(W * H).fill(" ");
  const set = (r: number, c: number, cell: Cell) => {
    g[r * W + c] = cell;
  };
  const get = (r: number, c: number) => g[r * W + c] ?? " ";
  const dy = pose === "idle" ? 1 : 0;
  const top = 3 + dy;
  const bot = 10 + dy;
  const left = 4;
  const right = 13;
  // The body: light above, then dots of the dark tone that thicken toward the feet and the right side.
  const shade = [0, 0, 0, 0, 0.25, 0.5, 0.75, 1];
  for (let r = top; r <= bot; r++) {
    for (let c = left; c <= right; c++) {
      const t = (shade[r - top] ?? 1) + (c === right ? 0.25 : c === right - 1 ? 0.12 : 0);
      set(r, c, t * 16 > (BAYER[r % 4]?.[c % 4] ?? 0) + 0.5 ? "s" : "b");
    }
  }
  set(top + 4, left - 1, "b");
  set(top + 4, left - 2, "b");
  set(top + 5, left - 1, "s");
  if (pose === "waiting") {
    set(top + 4, right + 1, "s");
    for (const r of [top + 1, top + 2, top + 3]) set(r, right + 2, "b");
    for (const r of [0, 1, 2, 4]) set(r, 17, "!");
  } else {
    set(top + 4, right + 1, "b");
    set(top + 4, right + 2, "s");
    set(top + 5, right + 1, "s");
  }
  const legs = pose === "idle" ? 1 : 2;
  for (const c of [5, 7, 10, 12]) for (let k = 1; k <= legs; k++) set(bot + k, c, "s");

  const eyes: [number, number][] =
    pose === "working"
      ? [[top + 2, 7], [top + 3, 7], [top + 2, 12], [top + 3, 12]]
      : pose === "waiting"
        ? [[top + 1, 6], [top + 2, 6], [top + 1, 11], [top + 2, 11]]
        : [[top + 2, 5], [top + 2, 6], [top + 2, 10], [top + 2, 11]];
  const isEye = (r: number, c: number) => eyes.some(([er, ec]) => er === r && ec === c);
  for (const [r, c] of eyes) {
    set(r, c, "s");
    // A light pixel beside each eye, so it never melts into the dots.
    for (const cc of [c - 1, c + 1]) if (cc >= left && cc <= right && get(r, cc) === "s" && !isEye(r, cc)) set(r, cc, "b");
  }
  if (pose === "idle") {
    const z: [number, number][] = [[0, 14], [0, 15], [0, 16], [0, 17], [1, 16], [2, 15], [3, 14], [3, 15], [3, 16], [3, 17]];
    for (const [r, c] of z) set(r, c, "s");
  }
  return g;
}

/** Each pose as horizontal runs of one tone, so a creature is a handful of rects. */
type Run = { x: number; y: number; w: number; tone: Exclude<Cell, " "> };
const RUNS: Record<CreaturePose, Run[]> = Object.fromEntries(
  (["working", "waiting", "idle"] as const).map((pose) => {
    const g = draw(pose);
    const runs: Run[] = [];
    for (let y = 0; y < H; y++) {
      let x = 0;
      while (x < W) {
        const tone = g[y * W + x] ?? " ";
        let w = 1;
        while (x + w < W && g[y * W + x + w] === tone) w++;
        if (tone !== " ") runs.push({ x, y, w, tone });
        x += w;
      }
    }
    return [pose, runs];
  }),
) as Record<CreaturePose, Run[]>;

/** FNV-1a, so the same session key always gets the same colour. */
function hueOf(key: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  return HUES[(h >>> 0) % HUES.length] ?? HUES[0];
}

/**
 * The creature, `size` px tall (18 wide for every 14 tall). Sizes that are a
 * multiple of 14 keep every pixel the same size: 14 in lists and chips, 28 on a card.
 */
export function Creature({ hash, pose = "idle", size = 14, className }: { hash: string; pose?: CreaturePose; size?: number; className?: string }) {
  const hue = hueOf(hash);
  const fill = { b: `oklch(0.78 0.09 ${hue})`, s: `oklch(0.46 0.08 ${hue})`, "!": "var(--status-waiting)" };
  return (
    <svg
      aria-hidden
      width={Math.round((size * W) / H)}
      height={size}
      viewBox={`0 0 ${W} ${H}`}
      shapeRendering="crispEdges"
      className={cn("shrink-0", pose === "working" && "creature-sway", className)}
    >
      {RUNS[pose].map((r) => (
        <rect key={`${r.x}.${r.y}`} x={r.x} y={r.y} width={r.w} height={1} fill={fill[r.tone]} />
      ))}
    </svg>
  );
}

/** The pose for a session's state. */
export function poseOf(state: string): CreaturePose {
  return state === "working" || state === "background" ? "working" : state === "waiting" ? "waiting" : "idle";
}
