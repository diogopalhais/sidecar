// A session's creature: a small pixel figure in the build of the Claude Code
// mascot (a block body, two square eyes, side arms, four legs), drawn for Ward.
// Each session keeps one colour, picked from its key, in two tones with an
// ordered dither between them, the way the ward logo is shaded. The colours
// never match a status colour and are never orange: orange is the waiting
// signal, and it keeps them apart from Anthropic's own orange mascot.
//
// The pose shows the state, so the colour never has to, and each pose moves in
// a short loop of two pixel frames, so a glance tells working from waiting:
//   working  looks aside at its task and marches its legs in place
//   waiting  looks up, one arm raised under an orange "!", and waves it
//   idle     sits low with its legs tucked, eyes shut, a grey "z" coming and going
// Working and waiting creatures also blink now and then. Each creature starts
// its loops at its own point, so a list of them never moves in step. Under
// reduced motion, and for a session that has ended, the creature stays still.
import type React from "react";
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

/** b: light tone, s: dark tone, !: the waiting mark, z: the sleeping mark. */
type Cell = "b" | "s" | "!" | "z" | " ";

/** The two frames of a pose's loop, and frame a with the eyes shut, for the blink. */
type Frame = "a" | "b" | "shut";

function draw(pose: CreaturePose, frame: Frame): Cell[] {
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
    // The raised arm, then reaching a pixel higher: a hand up, waving for you.
    for (const r of frame === "b" ? [top, top + 1, top + 2, top + 3] : [top + 1, top + 2, top + 3]) set(r, right + 2, "b");
    for (const r of [0, 1, 2, 4]) set(r, 17, "!");
  } else {
    set(top + 4, right + 1, "b");
    set(top + 4, right + 2, "s");
    set(top + 5, right + 1, "s");
  }
  // Working marches: one pair of legs lifts, then the other.
  for (const c of [5, 7, 10, 12]) {
    const lifted = pose === "working" && (frame === "b" ? c === 7 || c === 12 : c === 5 || c === 10);
    const legs = pose === "idle" || lifted ? 1 : 2;
    for (let k = 1; k <= legs; k++) set(bot + k, c, "s");
  }

  const open: [number, number][] =
    pose === "working"
      ? [[top + 2, 7], [top + 3, 7], [top + 2, 12], [top + 3, 12]]
      : pose === "waiting"
        ? [[top + 1, 6], [top + 2, 6], [top + 1, 11], [top + 2, 11]]
        : [[top + 2, 5], [top + 2, 6], [top + 2, 10], [top + 2, 11]];
  // Shut, a two-pixel eye keeps only its lower pixel.
  const eyes = frame === "shut" ? open.filter(([r, c]) => open.some(([er, ec]) => er === r + 1 && ec === c)) .map(([r, c]): [number, number] => [r + 1, c]) : open;
  const isEye = (r: number, c: number) => open.some(([er, ec]) => er === r && ec === c);
  // A light pixel beside each open eye, so it never melts into the dots. Shut eyes keep
  // the same light pixels, so a blink changes the eye and nothing around it.
  for (const [r, c] of open) {
    for (const [rr, cc] of [[r, c - 1], [r, c + 1], [r - 1, c]] as const) {
      if (cc >= left && cc <= right && rr >= top && get(rr, cc) === "s" && !isEye(rr, cc)) set(rr, cc, "b");
    }
  }
  for (const [r, c] of eyes) set(r, c, "s");
  if (pose === "idle") {
    // The "z" comes and goes: it snores.
    const z: [number, number][] = [[0, 14], [0, 15], [0, 16], [0, 17], [1, 16], [2, 15], [3, 14], [3, 15], [3, 16], [3, 17]];
    if (frame !== "b") for (const [r, c] of z) set(r, c, "z");
  }
  return g;
}

/** Cells as horizontal runs of one tone, so a creature is a handful of rects. */
type Run = { x: number; y: number; w: number; tone: Exclude<Cell, " "> };
function runsOf(g: Cell[]): Run[] {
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
  return runs;
}

/**
 * Each pose as the cells both frames share, the cells only frame a or only
 * frame b has, and the eyelids: the top pixel of each eye in the light tone,
 * shown for a moment to blink.
 */
type Sprite = { still: Run[]; a: Run[]; b: Run[]; lids: Run[] };
const SPRITES = Object.fromEntries(
  (["working", "waiting", "idle"] as const).map((pose) => {
    const a = draw(pose, "a");
    const b = draw(pose, "b");
    const shut = draw(pose, "shut");
    const diff = (g: Cell[], other: Cell[]) => g.map((cell, i) => (cell === other[i] ? " " : cell));
    return [
      pose,
      {
        still: runsOf(a.map((cell, i) => (cell === b[i] ? cell : " "))),
        a: runsOf(diff(a, b)),
        b: runsOf(diff(b, a)),
        // Idle eyes are already shut, so it has no lids.
        lids: pose === "idle" ? [] : runsOf(diff(shut, a)),
      },
    ];
  }),
) as Record<CreaturePose, Sprite>;

/** FNV-1a, so the same session key always gets the same colour, and the same point in its loops (0 to 10 s). */
function traitsOf(key: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  h >>>= 0;
  return { hue: HUES[h % HUES.length] ?? HUES[0], phase: (Math.floor(h / HUES.length) % 1000) / 100 };
}

/**
 * The creature, `size` px tall (18 wide for every 14 tall). Sizes that are a
 * multiple of 14 keep every pixel the same size: 14 in lists and chips, 28 on a card.
 */
export function Creature(props: { hash: string; pose?: CreaturePose; size?: number; still?: boolean; className?: string }) {
  const { hash, pose = "idle", size = 14, still = false, className } = props;
  const { hue, phase } = traitsOf(hash);
  const fill = { b: `oklch(0.78 0.09 ${hue})`, s: `oklch(0.46 0.08 ${hue})`, "!": "var(--status-waiting)", z: "var(--muted-foreground)" };
  const sprite = SPRITES[pose];
  const rects = (runs: Run[]) =>
    runs.map((r) => <rect key={`${r.x}.${r.y}`} x={r.x} y={r.y} width={r.w} height={1} fill={fill[r.tone]} />);
  return (
    <svg
      aria-hidden
      width={Math.round((size * W) / H)}
      height={size}
      viewBox={`0 0 ${W} ${H}`}
      shapeRendering="crispEdges"
      data-pose={pose}
      data-still={still || undefined}
      style={{ "--creature-phase": `${-phase}s` } as React.CSSProperties}
      className={cn("creature shrink-0", className)}
    >
      {rects(sprite.still)}
      <g data-frame="a">{rects(sprite.a)}</g>
      <g data-frame="b">{rects(sprite.b)}</g>
      <g data-frame="lid">{rects(sprite.lids)}</g>
    </svg>
  );
}

/** The pose for a session's state. */
export function poseOf(state: string): CreaturePose {
  return state === "working" || state === "background" ? "working" : state === "waiting" ? "waiting" : "idle";
}
