// Ward's landing page: the live demo, with the logo's mood, and the copy button.
// No build step: this file and creature.js are served as they are.
import { creature } from "./creature.js";

const reduceQuery = matchMedia("(prefers-reduced-motion: reduce)");
const reduced = () => reduceQuery.matches;

/* ---------- Ward: the app's logo (src/components/ward) ---------- */

// A pixel-art ward. Each img.ward names its height in data-size (16 or 24), and its
// mood picks the picture: watch, or alert while a session waits.
function setMood(img, mood) {
  if (!img) return;
  const src = `images/ward-${img.dataset.size}-${mood}.png`;
  if (img.getAttribute("src") !== src) img.setAttribute("src", src);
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

/* ---------- The panel: Ward beside the terminal ---------- */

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

const poseOf = (state) => (state === "working" ? "working" : state === "waiting" ? "waiting" : "idle");

const fmtWait = (ms) => {
  const s = Math.floor(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m`;
};

function startPanel() {
  const cardsEl = document.getElementById("cards");
  const counts = document.getElementById("counts");
  const waiters = document.getElementById("waiters");
  const panelWard = document.getElementById("panel-ward");
  if (!cardsEl) return;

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
    const av = creature(s.id, "idle", 28);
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
    // A working card's strip of moving dots, as in the app.
    const sheen = el("span", "card-sheen");
    sheen.setAttribute("aria-hidden", "true");
    card.append(sheen, top, line, text, options, meta);
    cardsEl.append(card);
    cards.set(s.id, { s, card, av, state, what, text, options, optionsInner, status: null, waitingSince: 0, step: 0 });
  }

  function setStatus(id, status) {
    const c = cards.get(id);
    c.status = status;
    const { card, state, what, text, options, optionsInner } = c;
    const waiting = status.state === "waiting";

    card.classList.toggle("is-waiting", waiting);
    card.classList.toggle("is-working", status.state === "working");
    state.className = `state ${status.state}`;
    if (waiting) c.waitingSince = performance.now();
    state.replaceChildren(status.state);
    if (waiting) state.append(el("span", "since", fmtWait(0)));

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

    // The creature's pose is the session's state.
    const pose = poseOf(status.state);
    if (c.av.dataset.pose !== pose) {
      const next = creature(c.s.id, pose, 28);
      c.av.replaceWith(next);
      c.av = next;
    }
    render();
  }

  function render() {
    const all = [...cards.values()];
    const n = (st) => all.filter((c) => c.status?.state === st).length;
    const waiting = n("waiting");
    const working = n("working");
    // One line, as in the app's header. While sessions wait, their creatures take its place on screen,
    // and the line stays for screen readers.
    counts.textContent = waiting
      ? `${waiting} ${waiting === 1 ? "session waits" : "sessions wait"} on you`
      : working
        ? `${working} working`
        : "All quiet";
    counts.classList.toggle("sr-only", waiting > 0);
    // The panel's ward glows while a session waits.
    setMood(panelWard, waiting ? "alert" : "watch");

    // Each waiting session's creature waves in the header. Hover it for what it asks; click it to show the card.
    const waitingCards = all.filter((c) => c.status?.state === "waiting");
    const have = new Set(waitingCards.map((c) => c.s.id));
    for (const w of [...waiters.children]) if (!have.has(w.dataset.id)) w.remove();
    for (const c of waitingCards) {
      if (waiters.querySelector(`[data-id="${c.s.id}"]`)) continue;
      const wrap = el("span", "waiter");
      wrap.dataset.id = c.s.id;
      const b = el("button", "waiter-button");
      b.type = "button";
      b.setAttribute("aria-label", `${c.s.title} waits on you: ${c.status.detail}. Show it.`);
      b.append(creature(c.s.id, "waiting", 14));
      b.addEventListener("click", () => {
        c.card.classList.remove("flash");
        void c.card.offsetWidth; // restart the animation
        c.card.classList.add("flash");
        c.card.querySelector(".option")?.focus();
      });
      const info = el("span", "hovercard");
      info.setAttribute("aria-hidden", "true");
      const head = el("span", "hc-head");
      head.append(el("span", "hc-title", c.s.title), el("span", "hc-time mono", "0s"));
      const ask = el("span", "hc-ask");
      ask.append(el("span", "kind", c.status.kind), document.createTextNode(c.status.detail));
      info.append(head, ask);
      wrap.append(b, info);
      waiters.append(wrap);
    }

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
      const since = c.state.querySelector(".since");
      if (since) since.textContent = t;
      const time = waiters.querySelector(`[data-id="${c.s.id}"] .hc-time`);
      if (time) time.textContent = t;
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

  // The story: one session asks, you answer, then the other asks. It waits for you, as Ward does.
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

startTerminal();
startPanel();
startCopy();
