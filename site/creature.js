// A session's creature, as the app draws it (src/components/creature/creature.tsx):
// an 18 x 14 pixel figure in two tones of one colour, with an ordered dither
// between them. Its pose shows the session's state, and each pose loops two
// frames (the loops are in style.css). Keep this file in step with the app's.

const W = 18;
const H = 14;
const SVG = "http://www.w3.org/2000/svg";

const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** Body hues, in oklch: none near orange (waiting), green (working) or the blue accent. */
const HUES = [90, 112, 180, 200, 265, 290, 315, 345];

function draw(pose, frame) {
  const g = Array(W * H).fill(" ");
  const set = (r, c, cell) => {
    g[r * W + c] = cell;
  };
  const get = (r, c) => g[r * W + c] ?? " ";
  const dy = pose === "idle" ? 1 : 0;
  const top = 3 + dy;
  const bot = 10 + dy;
  const left = 4;
  const right = 13;
  const shade = [0, 0, 0, 0, 0.25, 0.5, 0.75, 1];
  for (let r = top; r <= bot; r++) {
    for (let c = left; c <= right; c++) {
      const t = (shade[r - top] ?? 1) + (c === right ? 0.25 : c === right - 1 ? 0.12 : 0);
      set(r, c, t * 16 > BAYER[r % 4][c % 4] + 0.5 ? "s" : "b");
    }
  }
  set(top + 4, left - 1, "b");
  set(top + 4, left - 2, "b");
  set(top + 5, left - 1, "s");
  if (pose === "waiting") {
    set(top + 4, right + 1, "s");
    for (const r of frame === "b" ? [top, top + 1, top + 2, top + 3] : [top + 1, top + 2, top + 3]) set(r, right + 2, "b");
    for (const r of [0, 1, 2, 4]) set(r, 17, "!");
  } else {
    set(top + 4, right + 1, "b");
    set(top + 4, right + 2, "s");
    set(top + 5, right + 1, "s");
  }
  for (const c of [5, 7, 10, 12]) {
    const lifted = pose === "working" && (frame === "b" ? c === 7 || c === 12 : c === 5 || c === 10);
    const legs = pose === "idle" || lifted ? 1 : 2;
    for (let k = 1; k <= legs; k++) set(bot + k, c, "s");
  }
  const open =
    pose === "working"
      ? [[top + 2, 7], [top + 3, 7], [top + 2, 12], [top + 3, 12]]
      : pose === "waiting"
        ? [[top + 1, 6], [top + 2, 6], [top + 1, 11], [top + 2, 11]]
        : [[top + 2, 5], [top + 2, 6], [top + 2, 10], [top + 2, 11]];
  const eyes =
    frame === "shut"
      ? open.filter(([r, c]) => open.some(([er, ec]) => er === r + 1 && ec === c)).map(([r, c]) => [r + 1, c])
      : open;
  const isEye = (r, c) => open.some(([er, ec]) => er === r && ec === c);
  for (const [r, c] of open) {
    for (const [rr, cc] of [[r, c - 1], [r, c + 1], [r - 1, c]]) {
      if (cc >= left && cc <= right && rr >= top && get(rr, cc) === "s" && !isEye(rr, cc)) set(rr, cc, "b");
    }
  }
  for (const [r, c] of eyes) set(r, c, "s");
  if (pose === "idle" && frame !== "b") {
    for (const [r, c] of [[0, 14], [0, 15], [0, 16], [0, 17], [1, 16], [2, 15], [3, 14], [3, 15], [3, 16], [3, 17]]) set(r, c, "z");
  }
  return g;
}

function runsOf(g) {
  const runs = [];
  for (let y = 0; y < H; y++) {
    let x = 0;
    while (x < W) {
      const tone = g[y * W + x];
      let w = 1;
      while (x + w < W && g[y * W + x + w] === tone) w++;
      if (tone !== " ") runs.push({ x, y, w, tone });
      x += w;
    }
  }
  return runs;
}

const SPRITES = {};
for (const pose of ["working", "waiting", "idle"]) {
  const a = draw(pose, "a");
  const b = draw(pose, "b");
  const shut = draw(pose, "shut");
  const diff = (g, other) => g.map((cell, i) => (cell === other[i] ? " " : cell));
  SPRITES[pose] = {
    still: runsOf(a.map((cell, i) => (cell === b[i] ? cell : " "))),
    a: runsOf(diff(a, b)),
    b: runsOf(diff(b, a)),
    lid: pose === "idle" ? [] : runsOf(diff(shut, a)),
  };
}

function traitsOf(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  h >>>= 0;
  return { hue: HUES[h % HUES.length], phase: (Math.floor(h / HUES.length) % 1000) / 100 };
}

/** An <svg> creature for `key`, `size` px tall. Use multiples of 14 to keep the pixels even. */
export function creature(key, pose = "idle", size = 14) {
  const { hue, phase } = traitsOf(key);
  const fill = { b: `oklch(0.78 0.09 ${hue})`, s: `oklch(0.46 0.08 ${hue})`, "!": "var(--waiting)", z: "var(--fg-2)" };
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", String(Math.round((size * W) / H)));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("class", "creature");
  svg.dataset.pose = pose;
  svg.style.setProperty("--creature-phase", `${-phase}s`);
  const rects = (parent, runs) => {
    for (const r of runs) {
      const rect = document.createElementNS(SVG, "rect");
      rect.setAttribute("x", r.x);
      rect.setAttribute("y", r.y);
      rect.setAttribute("width", r.w);
      rect.setAttribute("height", 1);
      rect.setAttribute("fill", fill[r.tone]);
      parent.append(rect);
    }
  };
  const sprite = SPRITES[pose];
  rects(svg, sprite.still);
  for (const frame of ["a", "b", "lid"]) {
    const group = document.createElementNS(SVG, "g");
    group.dataset.frame = frame;
    rects(group, sprite[frame]);
    svg.append(group);
  }
  return svg;
}
