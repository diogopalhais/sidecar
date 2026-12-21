// Collie's landing page: the collie logo, the live demo and the copy button.
// No build step: this file and vendor/hashvatar.js are served as they are.
import { renderHashvatar } from "./vendor/hashvatar.js";

const reduceQuery = matchMedia("(prefers-reduced-motion: reduce)");
const reduced = () => reduceQuery.matches;

/* ---------- Collie: the app's logo (src/components/collie), in plain JS ---------- */

// Opacity per character: dark fur, the folded ear tips, the white blaze and ruff. "_" is an open eye.
const ALPHA = { "#": 0.92, "+": 0.62, ".": 0.3 };
const FACE = ["  ###..###  ", "   ##..##   ", "   #....#   ", "    ....    ", "    .##.    ", " ..      .. ", "............"];
const EYES_OPEN = " ##_#..#_## ";
const EYES_SHUT = " ####..#### ";
const SPRITES = {
  watch: [" +        + ", "  ##    ##  ", " ####  #### ", " ####..#### ", EYES_OPEN, ...FACE],
  blink: [" +        + ", "  ##    ##  ", " ####  #### ", " ####..#### ", EYES_SHUT, ...FACE],
  alert: ["  #      #  ", "  ##    ##  ", " ####  #### ", " ####..#### ", EYES_OPEN, ...FACE],
  sleep: ["            ", " +        + ", " ###    ### ", " ####..#### ", EYES_SHUT, ...FACE],
};
const GRID = 12;

function drawCollie(ctx, size, cell, rows, [r, g, b]) {
  ctx.clearRect(0, 0, size, size);
  const offset = Math.round((size - GRID * cell) / 2);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const alpha = ALPHA[row[x]];
      if (!alpha) continue;
      ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
      ctx.fillRect(offset + x * cell, offset + y * cell, cell, cell);
    }
  });
}

/** Any CSS colour (the theme uses oklch) as RGB: paint one pixel with it and read it back. */
function rgbOf(el) {
  const probe = document.createElement("canvas");
  probe.width = probe.height = 1;
  const ctx = probe.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = getComputedStyle(el).color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

/** Every canvas.collie on the page, by element. Each has a mood: watch, alert or sleep. */
const collies = new Map();

function paintCollie(c) {
  drawCollie(c.ctx, c.size, c.cell, SPRITES[c.shut ? "blink" : c.mood], c.color);
}

/** Changes a collie's mood, such as alert while the demo session waits. */
function setMood(canvas, mood) {
  const c = collies.get(canvas);
  if (!c || c.mood === mood) return;
  c.mood = mood;
  paintCollie(c);
}

function startCollies() {
  for (const canvas of document.querySelectorAll("canvas.collie")) {
    const size = Number(canvas.dataset.size || 24);
    const scale = Math.max(2, devicePixelRatio || 1);
    canvas.width = canvas.height = size * scale;
    canvas.style.width = canvas.style.height = `${size}px`;
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    const c = { ctx, size, cell: Math.max(1, Math.floor(size / GRID)), color: rgbOf(canvas), mood: canvas.dataset.mood || "watch", shut: false };
    collies.set(canvas, c);
    paintCollie(c);
  }

  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () =>
    requestAnimationFrame(() => {
      for (const [canvas, c] of collies) {
        c.color = rgbOf(canvas);
        paintCollie(c);
      }
    }),
  );

  // Watching collies blink now and then. An alert one stares, a sleeping one is shut.
  setInterval(() => {
    if (reduced()) return;
    const watching = [...collies.values()].filter((c) => c.mood === "watch");
    for (const c of watching) {
      c.shut = true;
      paintCollie(c);
    }
    setTimeout(() => {
      for (const c of watching) {
        c.shut = false;
        paintCollie(c);
      }
    }, 140);
  }, 4800);
}

/* ---------- The terminal: the session you work in ---------- */

const TERM_LINES = [
  `<span class="dim">~/projects/api</span> <span class="you">❯</span> claude`,
  ``,
  `<span class="you">&gt; Add rate limits to the public endpoints</span>`,
  ``,
  `⏺ Read(src/routes/public.ts)`,
  `  <span class="dim">⎿  Read 142 lines</span>`,
  `⏺ Edit(src/middleware/limit.ts)`,
  `  <span class="dim">⎿  Added 24 lines</span>`,
  `⏺ Bash(pnpm test)`,
  `  <span class="ok">⎿  48 passed</span>`,
  ``,
  `⏺ The public routes now allow 60 requests a minute`,
  `  for each API key. All 48 tests pass.`,
  ``,
  `<span class="you">&gt;</span> <span class="cursor"></span>`,
];

function startTerminal() {
  const term = document.getElementById("term");
  if (!term) return;
  if (reduced()) {
    term.innerHTML = TERM_LINES.join("\n");
    return;
  }
  let shown = 0;
  const tick = () => {
    shown = shown >= TERM_LINES.length + 10 ? 0 : shown + 1; // hold the full text for 10 ticks, then start again
    term.innerHTML = TERM_LINES.slice(0, Math.min(shown, TERM_LINES.length)).join("\n");
    setTimeout(tick, shown === 0 ? 600 : shown <= 3 ? 500 : 700);
  };
  tick();
}

/* ---------- The panel: Collie beside the terminal ---------- */

const SESSIONS = [
  {
    id: "deploy",
    project: "site",
    title: "Deploy the preview",
    age: "8m",
    meta: ["main", "Opus 5.5", "38% context", "$0.62"],
    start: { state: "working", kind: "Bash", detail: "pnpm build" },
    ask: { kind: "permission", detail: "pnpm deploy --prod", options: ["Yes", "Yes, and don’t ask again for pnpm deploy", "No"] },
    after: {
      0: [{ state: "working", kind: "Bash", detail: "pnpm deploy --prod" }, { state: "idle", text: "Deployed. The preview is live at preview.site.dev." }],
      1: [{ state: "working", kind: "Bash", detail: "pnpm deploy --prod" }, { state: "idle", text: "Deployed. The preview is live at preview.site.dev." }],
      2: [{ state: "idle", text: "Stopped before the deploy, as you asked." }],
    },
  },
  {
    id: "grid",
    project: "site",
    title: "Fix the grid on phones",
    age: "3m",
    meta: ["fix/grid", "Sonnet 5.5", "21% context", "$0.31"],
    start: { state: "working", kind: "Edit", detail: "Grid.tsx" },
    cycle: [
      { kind: "Edit", detail: "Grid.tsx" },
      { kind: "Bash", detail: "pnpm test grid" },
      { kind: "Read", detail: "Grid.css" },
      { kind: "Edit", detail: "Grid.css" },
    ],
  },
  {
    id: "notes",
    project: "notes",
    title: "Add export to the notes tool",
    age: "14m",
    meta: ["main", "Opus 5.5", "52% context", "$1.04"],
    start: { state: "working", kind: "Write", detail: "export.ts" },
    ask: { kind: "question", detail: "Which export format should come first?", options: ["Markdown", "PDF"] },
    after: {
      0: [{ state: "working", kind: "Edit", detail: "export.ts" }, { state: "idle", text: "Markdown export works, and its 6 tests pass." }],
      1: [{ state: "working", kind: "Bash", detail: "pnpm add pdfkit" }, { state: "idle", text: "PDF export works, and its 6 tests pass." }],
    },
  },
];

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

function avatar(canvas, hash, size, animated) {
  canvas.width = canvas.height = size;
  canvas.style.width = canvas.style.height = `${size}px`;
  return renderHashvatar(canvas, { hash, size, mode: "dither", dotScale: 2, animated: animated && !reduced() });
}

const fmtWait = (ms) => {
  const s = Math.floor(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m`;
};

function startPanel() {
  const cardsEl = document.getElementById("cards");
  const strip = document.getElementById("strip");
  const counts = document.getElementById("counts");
  const panelCollie = document.getElementById("panel-collie");
  if (!cardsEl) return;

  const stripInner = el("div");
  strip.append(stripInner);

  const timers = new Set();
  const later = (fn, ms) => {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };

  // Build each card once; later changes only update its parts.
  const cards = new Map();
  let lastProject = "";
  for (const s of SESSIONS) {
    if (s.project !== lastProject) {
      cardsEl.append(el("div", "project", s.project));
      lastProject = s.project;
    }
    const card = el("article", "s-card");
    card.tabIndex = -1;
    card.setAttribute("aria-label", s.title);
    const top = el("div", "s-top");
    const av = el("canvas", "avatar");
    av.setAttribute("aria-hidden", "true");
    top.append(av, el("span", "s-title", s.title), el("span", "s-age", s.age));
    const line = el("div", "s-line");
    const state = el("span", "state");
    const what = el("span", "what");
    line.append(state, what);
    const text = el("p", "s-text");
    const options = el("div", "options");
    const optionsInner = el("div");
    options.append(optionsInner);
    const meta = el("div", "s-meta");
    s.meta.forEach((m) => meta.append(el("span", null, m)));
    card.append(top, line, text, options, meta);
    cardsEl.append(card);
    cards.set(s.id, { s, card, av, state, what, text, options, optionsInner, stopAvatar: null, status: null, waitingSince: 0, step: 0 });
  }

  function setStatus(id, status) {
    const c = cards.get(id);
    const wasWorking = c.status?.state === "working";
    c.status = status;
    const { card, state, what, text, options, optionsInner } = c;
    const waiting = status.state === "waiting";

    card.classList.toggle("is-waiting", waiting);
    state.className = `state ${status.state}`;
    if (waiting) c.waitingSince = performance.now();
    state.textContent = waiting ? `waiting ${fmtWait(0)}` : status.state;

    what.replaceChildren();
    text.hidden = status.state !== "idle";
    what.hidden = status.state === "idle";
    if (status.state === "idle") {
      text.textContent = status.text;
    } else {
      what.append(el("span", "kind", status.kind), el(waiting && status.kind === "question" ? "span" : "code", null, status.detail));
    }

    if (waiting) {
      optionsInner.replaceChildren(
        ...status.options.map((label, i) => {
          const b = el("button", "option");
          b.type = "button";
          b.append(el("span", "n", String(i + 1)), el("span", null, label));
          b.addEventListener("click", () => answer(id, i));
          return b;
        }),
      );
    }
    options.inert = !waiting;

    // The avatar swirls while the session works, as in the app.
    const working = status.state === "working";
    if (!c.stopAvatar || working !== wasWorking) {
      c.stopAvatar?.();
      c.stopAvatar = avatar(c.av, c.s.id, 20, working);
    }
    render();
  }

  function render() {
    const all = [...cards.values()];
    const n = (st) => all.filter((c) => c.status?.state === st).length;
    const waiting = n("waiting");
    counts.innerHTML =
      (waiting ? `<span class="w">${waiting} waiting</span> · ` : "") + `${n("working")} working · ${n("idle")} idle`;
    // The panel's collie puts its ears up while a session waits.
    setMood(panelCollie, waiting ? "alert" : "watch");

    // The "Needs you" strip.
    const waitingCards = all.filter((c) => c.status?.state === "waiting");
    const have = new Set(waitingCards.map((c) => c.s.id));
    for (const chip of [...stripInner.children]) if (!have.has(chip.dataset.id)) chip.remove();
    for (const c of waitingCards) {
      if (stripInner.querySelector(`[data-id="${c.s.id}"]`)) continue;
      const chip = el("button", "chip");
      chip.type = "button";
      chip.dataset.id = c.s.id;
      chip.setAttribute("aria-label", `${c.s.title} needs you. Show it.`);
      const av = el("canvas", "avatar");
      av.setAttribute("aria-hidden", "true");
      av.style.borderRadius = "4px";
      chip.append(av, el("span", "t", c.s.title), el("span", "mono", "0s"));
      avatar(av, c.s.id, 14, false);
      chip.addEventListener("click", () => {
        c.card.classList.remove("flash");
        void c.card.offsetWidth; // restart the animation
        c.card.classList.add("flash");
        c.card.querySelector(".option")?.focus();
      });
      stripInner.append(chip);
    }
    strip.classList.toggle("has-items", waitingCards.length > 0);

    // The terminal tab of a project with a waiting session gets a dot.
    for (const tab of document.querySelectorAll(".term-tab[data-tab]")) {
      tab.classList.toggle("is-waiting", waitingCards.some((c) => c.s.project === tab.dataset.tab));
    }
  }

  // Waiting times count up.
  setInterval(() => {
    for (const c of cards.values()) {
      if (c.status?.state !== "waiting") continue;
      const t = fmtWait(performance.now() - c.waitingSince);
      c.state.textContent = `waiting ${t}`;
      const chip = stripInner.querySelector(`[data-id="${c.s.id}"] .mono`);
      if (chip) chip.textContent = t;
    }
  }, 1000);

  // Working sessions move through their tools.
  setInterval(() => {
    for (const c of cards.values()) {
      if (!c.s.cycle || c.status?.state !== "working") continue;
      c.step = (c.step + 1) % c.s.cycle.length;
      const next = c.s.cycle[c.step];
      setStatus(c.s.id, { state: "working", ...next });
    }
  }, 2600);

  // The story: one session asks, you answer, then the other asks. It waits for you, as Collie does.
  const ORDER = ["deploy", "notes"];
  let turn = 0;

  function ask(id) {
    const { s } = cards.get(id);
    setStatus(id, { state: "waiting", ...s.ask });
  }

  function answer(id, choice) {
    const c = cards.get(id);
    const steps = c.s.after[choice];
    c.card.focus({ preventScroll: true });
    setStatus(id, steps[0]);
    if (steps[1]) later(() => setStatus(id, steps[1]), 2200);
    turn += 1;
    if (turn < ORDER.length) {
      later(() => ask(ORDER[turn]), steps[1] ? 4200 : 2600);
    } else {
      // Both answered: start again after a pause.
      later(() => {
        turn = 0;
        for (const s of SESSIONS) setStatus(s.id, s.start);
        later(() => ask(ORDER[0]), 2400);
      }, 7000);
    }
  }

  for (const s of SESSIONS) setStatus(s.id, s.start);

  // Ask the first question once the demo is on screen, so the change is seen.
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      later(() => ask(ORDER[0]), 1800);
    },
    { threshold: 0.4 },
  );
  io.observe(document.getElementById("panel"));
}

/* ---------- Copy button ---------- */

const CHECK = `<path d="M20 6 9 17l-5-5"/>`;

function startCopy() {
  for (const button of document.querySelectorAll("[data-copy]")) {
    const icon = button.querySelector("svg");
    const label = button.querySelector("span");
    const original = icon.innerHTML;
    let reset = 0;
    button.addEventListener("click", async () => {
      const text = document.getElementById(button.dataset.copy).textContent.trim();
      try {
        await navigator.clipboard.writeText(text);
        icon.innerHTML = CHECK;
        label.textContent = "Copied";
      } catch {
        label.textContent = "Select and copy";
      }
      clearTimeout(reset);
      reset = setTimeout(() => {
        icon.innerHTML = original;
        label.textContent = "Copy";
      }, 1800);
    });
  }
}

startCollies();
startTerminal();
startPanel();
startCopy();
