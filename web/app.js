/* Intelligent Gomoku - browser front end.
 * Draws the board, handles clicks, menus, levels, sounds and animations.
 * Every AI decision is made in Python (web_app.py -> agents.py). */
"use strict";

const CELL = 40, PAD = 40;
const SVG_NS = "http://www.w3.org/2000/svg";

const OPPONENTS = {
  Easy:    { face: "", name: "Random", short: "Random", tier: "Beginner", stars: 1, tech: "Random agent, uninformed",
             blurb: "Picks any empty square at random. Useful for learning the rules." },
  Blind:   { face: "", name: "Blind search", short: "Blind", tier: "Beginner", stars: 1, tech: "Blind minimax, uninformed search",
             blurb: "Searches every square but can only tell a win from a loss, so most moves look equal." },
  Medium:  { face: "", name: "Rule-based", short: "Rules", tier: "Intermediate", stars: 2, tech: "Goal-based agent",
             blurb: "Follows fixed rules in order: win, block, then build its own line." },
  Minimax: { face: "", name: "Minimax", short: "Minimax", tier: "Intermediate", stars: 2, tech: "Minimax with a heuristic, informed search",
             blurb: "Scores every board two moves ahead and plays the best result." },
  Hard:    { face: "", name: "Alpha-beta", short: "Alpha-beta", tier: "Advanced", stars: 3, tech: "Minimax with alpha-beta pruning",
             blurb: "Looks three moves ahead and skips branches that cannot change the decision." },
  Expert:  { face: "", name: "Deep search", short: "Deep", tier: "Expert", stars: 4, tech: "Iterative deepening with a transposition table",
             blurb: "Searches as deep as it can in two seconds and remembers boards it has seen." },
};

const LEVELS = [
  { size: 9, op: "Easy", title: "First steps",
    learn: "The Random opponent is a <b>simple reflex agent</b> with <b>no search</b>: it picks a square at random. That is an <b>uninformed</b> strategy." },
  { size: 9, op: "Blind", title: "Searching in the dark",
    learn: "Blind search is <b>uninformed</b>: it looks at every square, about 6,000 boards per move on 9x9, but only knows win or lose." },
  { size: 11, op: "Medium", title: "Rule-based play",
    learn: "The rule-based opponent is a <b>goal-based agent</b>: fixed rules (win, block, attack) lead it towards five in a row." },
  { size: 11, op: "Minimax", title: "Minimax",
    learn: "Minimax uses a <b>heuristic function</b>: an <b>informed search</b> that gives every board a score." },
  { size: 13, op: "Medium", first: "ai", title: "Moving second",
    learn: "In Gomoku, <b>moving first is an advantage</b>. Can you still win as White?" },
  { size: 13, op: "Hard", title: "Alpha-beta pruning",
    learn: "<b>Alpha-beta pruning</b> gives the same answer as minimax but skips branches that cannot change the decision." },
  { size: 15, op: "Hard", title: "The full board",
    learn: "A bigger board means <b>more states</b>. <b>Candidate move generation</b> keeps the search small by looking only near the stones." },
  { size: 15, op: "Hard", first: "ai", title: "Engine moves first",
    learn: "The alpha-beta opponent is a <b>utility-based agent</b>: it picks the move with the highest heuristic utility." },
  { size: 15, op: "Expert", title: "Iterative deepening",
    learn: "Deep search uses <b>iterative deepening</b> (search deeper and deeper until time runs out) and a <b>transposition table</b> (memory of boards it has seen)." },
  { size: 15, op: "Expert", first: "ai", title: "Final",
    learn: "You beat the strongest agent. You now know the path from <b>uninformed</b> to <b>informed</b> adversarial search." },
];

// The Python engine already returns plain-language reasons; show them as they are.
const kid = (reason) => reason || "Best evaluated move.";

/* ------------------------------------------------------------------ utils */
const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* storage unavailable */ } },
};
const emptyBoard = (n) => Array.from({ length: n }, () => Array(n).fill(null));
const other = (c) => (c === "black" ? "white" : "black");
const cellName = (r, c) => String.fromCharCode(65 + c) + (r + 1);
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const clock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

async function api(path, body) {
  const opts = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const res = await fetch(path, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 2600);
}

function confirmBox(title, text) {
  return new Promise((resolve) => {
    $("confirmTitle").textContent = title; $("confirmText").textContent = text; $("confirm").hidden = false;
    const done = (v) => { $("confirm").hidden = true; $("confirmYes").onclick = $("confirmNo").onclick = null; resolve(v); };
    $("confirmYes").onclick = () => done(true); $("confirmNo").onclick = () => done(false);
    $("confirmYes").focus();
  });
}

function winningLine(board, r, c) {
  const n = board.length, color = board[r][c];
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const line = [[r, c]];
    for (const s of [1, -1]) {
      let rr = r + s * dr, cc = c + s * dc;
      while (rr >= 0 && rr < n && cc >= 0 && cc < n && board[rr][cc] === color) { line.push([rr, cc]); rr += s * dr; cc += s * dc; }
    }
    if (line.length >= 5) return line.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }
  return null;
}
const isFull = (board) => board.every((row) => row.every((v) => v !== null));

/* ------------------------------------------------------------------ sound */
const Sound = {
  on: store.get("gomoku-sound", true),
  ctx: null,
  tone(freq, dur = 0.12, type = "sine", vol = 0.18, delay = 0) {
    if (!this.on) return;
    try {
      this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
      const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(this.ctx.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch { /* audio unavailable */ }
  },
  place(color) { this.tone(color === "black" ? 420 : 560, 0.1, "triangle", 0.22); },
  hint() { [660, 880].forEach((f, i) => this.tone(f, 0.15, "sine", 0.15, i * 0.09)); },
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, "triangle", 0.2, i * 0.12)); },
  lose() { [440, 370, 311].forEach((f, i) => this.tone(f, 0.25, "sine", 0.16, i * 0.15)); },
  oops() { this.tone(200, 0.12, "square", 0.08); },
  click() { this.tone(700, 0.05, "sine", 0.1); },
};
function setSound(on) {
  Sound.on = on; store.set("gomoku-sound", on);
  $("soundBtn").textContent = on ? "Sound on" : "Sound off";
  $("pSoundBtn").textContent = on ? "Sound: on" : "Sound: off";
}

/* ------------------------------------------------------------------ confetti */
function confetti() {
  const cv = $("confetti"), ctx = cv.getContext("2d");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  cv.width = innerWidth; cv.height = innerHeight;
  const colors = ["#2a78d6", "#eb6834", "#1baf7a", "#ffcf3d", "#e87ba4", "#6250d6"];
  const parts = Array.from({ length: 160 }, () => ({
    x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * 0.5, vx: (Math.random() - 0.5) * 4,
    vy: 2 + Math.random() * 4, s: 6 + Math.random() * 8, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3,
    c: colors[Math.floor(Math.random() * colors.length)],
  }));
  const end = performance.now() + 3500;
  (function frame(now) {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.04; p.a += p.va;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (now < end) requestAnimationFrame(frame); else ctx.clearRect(0, 0, cv.width, cv.height);
  })(performance.now());
}

/* ------------------------------------------------------------------ board themes */
// Two boards, one design system: a mid-tone steel-blue slate (default) and a light alternate.
const THEMES = {
  slate: { name: "Slate", accent: "#35d39a", fill: "#557591", edge: "#9bb4ca", line: "#2a4258", star: "#1f3346", coord: "#ffffff", whiteEdge: "rgba(0,0,0,.28)", blackRim: "rgba(255,255,255,.34)" },
  light: { name: "Light", accent: "#0b8f64", fill: "#eef4f7", edge: "#c3d1dc", line: "#b4c4d2", star: "#8fa5b8", coord: "#587087", whiteEdge: "#5f7388", blackRim: "rgba(255,255,255,.22)" },
};
let themeKey = store.get("gomoku-theme", "slate");
if (!THEMES[themeKey]) themeKey = "slate";
const theme = () => THEMES[themeKey];

/* ------------------------------------------------------------------ board view */
class BoardView {
  constructor(svg, { onClick, numbers = false, size = 15, coords = true } = {}) {
    this.svg = svg; this.onClick = onClick; this.numbers = numbers; this.id = svg.id; this.coords = coords;
    this.setSize(size);
  }
  el(tag, attrs, parent) {
    const e = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    (parent || this.svg).appendChild(e);
    return e;
  }
  xy(r, c) { return [PAD + c * CELL, PAD + r * CELL]; }
  setSize(n) { this.n = n; this.placed = []; this.last = null; this.win = null; this.draw(); }
  redraw() {
    // re-draw the board (e.g. a new theme) keeping the stones, last move and winning line
    const placed = this.placed, last = this.last, win = this.win;
    this.draw(); this.placed = [];
    placed.forEach((p) => this.addStone(p.r, p.c, p.color, p.num, false));
    this.markLast(...(last || []));
    if (win) this.showWin(win);
  }
  draw() {
    const svg = this.svg, n = this.n, W = PAD * 2 + (n - 1) * CELL, id = this.id, t = theme();
    svg.setAttribute("viewBox", `0 0 ${W} ${W}`);
    for (const [k, v] of Object.entries({ accent: t.accent, fill: t.fill, edge: t.edge, line: t.line, star: t.star, coord: t.coord })) svg.style.setProperty(`--board-${k}`, v);
    svg.innerHTML = "";
    const defs = this.el("defs", {});
    defs.innerHTML = `
      <radialGradient id="${id}-gBlack" cx=".34" cy=".3" r=".8"><stop offset="0" stop-color="#46526a"/><stop offset=".44" stop-color="#121825"/><stop offset="1" stop-color="#05080f"/></radialGradient>
      <radialGradient id="${id}-gSpec" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <radialGradient id="${id}-gWhite" cx=".34" cy=".3" r=".85"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#eef3f7"/><stop offset="1" stop-color="#d3dde5"/></radialGradient>
      <filter id="${id}-shadow" x="-30%" y="-30%" width="170%" height="170%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.5" flood-color="#000" flood-opacity=".42"/></filter>`;
    this.el("rect", { x: .5, y: .5, width: W - 1, height: W - 1, rx: 4, class: "board-surface" });
    const end = PAD + (n - 1) * CELL;
    for (let i = 0; i < n; i++) {
      const p = PAD + i * CELL;
      this.el("line", { x1: PAD, y1: p, x2: end, y2: p, class: "grid-line" });
      this.el("line", { x1: p, y1: PAD, x2: p, y2: end, class: "grid-line" });
      if (this.coords) {
        this.el("text", { x: p, y: 24, "text-anchor": "middle", class: "coord" }).textContent = String.fromCharCode(65 + i);
        this.el("text", { x: 20, y: p + 4, "text-anchor": "middle", class: "coord" }).textContent = i + 1;
      }
    }
    const m = Math.floor(n / 2), k = n >= 13 ? 3 : 2;
    const stars = n >= 9 ? [[k, k], [k, n - 1 - k], [m, m], [n - 1 - k, k], [n - 1 - k, n - 1 - k]] : [[m, m]];
    for (const [r, c] of stars) { const [x, y] = this.xy(r, c); this.el("circle", { cx: x, cy: y, r: 3.5, class: "star" }); }
    this.stones = this.el("g", { class: "stones" });
    this.overlay = this.el("g", {});
    this.ghost = this.el("circle", { r: 17, class: "ghost-stone", fill: `url(#${id}-gBlack)` });
    this.hit = this.el("rect", { x: 0, y: 0, width: W, height: W, fill: "transparent" });
    this.hit.addEventListener("click", (e) => { const rc = this.cellAt(e); if (rc && this.onClick) this.onClick(...rc); });
    this.hit.addEventListener("mousemove", (e) => this.hover(this.cellAt(e)));
    this.hit.addEventListener("mouseleave", () => this.ghost.classList.remove("show"));
  }
  cellAt(e) {
    const pt = this.svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(this.svg.getScreenCTM().inverse());
    const c = Math.round((p.x - PAD) / CELL), r = Math.round((p.y - PAD) / CELL);
    return r >= 0 && r < this.n && c >= 0 && c < this.n ? [r, c] : null;
  }
  hover(rc) {
    if (!rc || !this.canHover || !this.canHover(...rc)) { this.ghost.classList.remove("show"); return; }
    const [x, y] = this.xy(...rc);
    this.ghost.setAttribute("cx", x); this.ghost.setAttribute("cy", y);
    this.ghost.setAttribute("fill", `url(#${this.id}-${this.hoverColor === "white" ? "gWhite" : "gBlack"})`);
    this.ghost.classList.add("show");
  }
  clear() {
    this.stones.innerHTML = ""; this.stones.classList.remove("has-win"); this.overlay.innerHTML = ""; this.ghost.classList.remove("show");
    this.placed = []; this.last = null; this.win = null;
  }
  addStone(r, c, color, num, animate = true) {
    const [x, y] = this.xy(r, c);
    this.placed.push({ r, c, color, num });
    const g = this.el("g", { class: "stone" + (animate ? " drop" : ""), "data-rc": `${r},${c}` }, this.stones);
    const rim = color === "black" ? { stroke: "rgba(3,6,12,.9)", "stroke-width": 1 } : { stroke: theme().whiteEdge, "stroke-width": 1 };
    this.el("circle", { cx: x, cy: y, r: 17, fill: `url(#${this.id}-${color === "black" ? "gBlack" : "gWhite"})`, filter: `url(#${this.id}-shadow)`, ...rim }, g);
    if (color === "black") {
      this.el("circle", { cx: x, cy: y, r: 15.4, fill: "none", stroke: theme().blackRim, "stroke-width": 1, "pointer-events": "none" }, g);
      this.el("ellipse", { cx: x - 5.5, cy: y - 7, rx: 5.5, ry: 3.6, fill: `url(#${this.id}-gSpec)`, "pointer-events": "none" }, g);
    }
    if (this.numbers && num) {
      this.el("text", { x, y: y + 4, "text-anchor": "middle", class: "move-num", fill: color === "black" ? "#fff" : "#16202e" }, g).textContent = num;
    }
    this.markLast(r, c);
  }
  removeStone(r, c) {
    const s = this.stones.querySelector(`[data-rc="${r},${c}"]`); if (s) s.remove();
    this.placed = this.placed.filter((p) => p.r !== r || p.c !== c);
  }
  markLast(r, c) {
    this.overlay.querySelectorAll(".last-ring").forEach((e) => e.remove());
    this.last = r === undefined ? null : [r, c];
    if (r === undefined || this.numbers) return;
    const [x, y] = this.xy(r, c);
    this.el("circle", { cx: x, cy: y, r: 21.5, class: "last-ring" }, this.overlay);
  }
  showWin(line) {
    this.win = line;
    const [x1, y1] = this.xy(...line[0]), [x2, y2] = this.xy(...line[line.length - 1]);
    this.stones.classList.add("has-win");
    for (const [r, c] of line) {
      const g = this.stones.querySelector(`[data-rc="${r},${c}"]`); if (g) g.classList.add("win");
      const [x, y] = this.xy(r, c); this.el("circle", { cx: x, cy: y, r: 21.5, class: "win-ring" }, this.overlay);
    }
    this.overlay.querySelectorAll(".last-ring").forEach((e) => e.remove());
    this.el("line", { x1, y1, x2, y2, class: "win-line", pathLength: 1 }, this.overlay);
  }
  showHints(hints) {
    this.clearHints();
    hints.forEach((h, i) => {
      const [x, y] = this.xy(h.row, h.col);
      const g = this.el("g", { class: "hint" }, this.overlay);
      this.el("circle", { cx: x, cy: y, r: 16, class: "hint-ring" }, g);
      this.el("text", { x, y: y + 5, "text-anchor": "middle", class: "hint-num" }, g).textContent = i + 1;
    });
  }
  clearHints() { this.overlay.querySelectorAll(".hint").forEach((e) => e.remove()); }
  async think(list, step = 140, dice = false) {
    // show the moves the AI compared: weaker options first, the chosen move last.
    // dice = a random agent: it compares nothing, so the squares just flicker
    this.clearThinking();
    const layer = this.el("g", { class: "thinking-layer" }, this.overlay);
    const order = list.map((m, i) => ({ ...m, rank: i + 1 })).reverse();
    for (const m of order) {
      if (!layer.isConnected) return;
      const [x, y] = this.xy(m.row, m.col);
      const g = this.el("g", { class: "think" + (m.rank === 1 ? " best" : "") + (dice ? " dice" : "") }, layer);
      this.el("circle", { cx: x, cy: y, r: m.rank === 1 ? 18 : 15 }, g);
      this.el("text", { x, y: y + 5, "text-anchor": "middle" }, g).textContent = m.rank === 1 ? "\u2713" : dice ? "?" : m.rank;
      if (dice && m.rank !== 1) { await sleep(step); g.remove(); } else await sleep(m.rank === 1 ? 0 : step);
    }
    await sleep(list.length === 1 ? 700 : 420);
  }
  clearThinking() { this.overlay.querySelectorAll(".thinking-layer").forEach((e) => e.remove()); }
  clearCoach() { this.overlay.querySelectorAll(".coach-mark").forEach((e) => e.remove()); }
  flashCoach(r, c) {
    // the coach points at a better square; it stays until the player's next move
    this.clearCoach();
    const [x, y] = this.xy(r, c), g = this.el("g", { class: "coach-mark" }, this.overlay);
    this.el("circle", { cx: x, cy: y, r: 17 }, g);
    this.el("text", { x, y: y + 5, "text-anchor": "middle" }, g).textContent = "\u2605";
  }
  marks(cells, cls, label = "") {
    const g = this.el("g", { class: cls }, this.overlay);
    cells.forEach(([r, c]) => {
      const [x, y] = this.xy(r, c);
      this.el("circle", { cx: x, cy: y, r: 17 }, g);
      if (label) this.el("text", { x, y: y + 5, "text-anchor": "middle" }, g).textContent = label;
    });
    return g;
  }
}

function paintPlayerStones() {
  $("stoneBlack").innerHTML = `${stoneIcon("black")} Black`;
  $("stoneWhite").innerHTML = `${stoneIcon("white")} White`;
}
function applyTheme(key) {
  themeKey = THEMES[key] ? key : "slate";
  store.set("gomoku-theme", themeKey);
  [Game.view, Watch.view, Lab.heurView, Tutor.view].forEach((v) => v && v.redraw());
  renderThemes(); paintPlayerStones();
}
function stoneIcon(color) { return `<i class="mini ${color}"></i>`; }
function themePreview(t) {
  const stone = (x, y, color) => color === "black"
    ? `<circle cx="${x}" cy="${y}" r="8" fill="#121825" stroke="rgba(255,255,255,.45)"/>`
    : `<circle cx="${x}" cy="${y}" r="8" fill="#eef4f7" stroke="${t.whiteEdge}"/>`;
  let grid = "";
  for (let i = 0; i < 5; i++) {
    grid += `<line x1="12" y1="${12 + i * 19}" x2="88" y2="${12 + i * 19}" stroke="${t.line}"/><line x1="${12 + i * 19}" y1="12" x2="${12 + i * 19}" y2="88" stroke="${t.line}"/>`;
  }
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><rect x=".5" y=".5" width="99" height="99" rx="4" fill="${t.fill}" stroke="${t.edge}"/>${grid}
    ${stone(31, 31, "black")}${stone(50, 50, "white")}${stone(69, 31, "black")}${stone(31, 69, "white")}</svg>`;
}
function renderThemes() {
  $("themeGrid").innerHTML = Object.entries(THEMES).map(([k, t]) => `
    <button class="theme-tile ${k === themeKey ? "active" : ""}" data-theme="${k}" aria-pressed="${k === themeKey}">
      ${themePreview(t)}<span>${t.name}</span></button>`).join("");
  document.querySelectorAll(".theme-name").forEach((e) => { e.textContent = theme().name; });
}
function openThemes() {
  renderThemes();
  const reopenPause = !$("pauseMenu").hidden;
  $("pauseMenu").hidden = true; $("themeModal").hidden = false;
  $("themeClose").onclick = () => { $("themeModal").hidden = true; if (reopenPause) $("pauseMenu").hidden = false; };
}

/* ------------------------------------------------------------------ AI thinking panel */
function verdict(v) {
  if (v >= 4e6) return "wins ";
  if (v >= 2e6) return "strong attack ";
  if (v <= -4e6) return "loses ";
  if (v <= -2e6) return "dangerous ";
  const a = Math.abs(v), t = a >= 1000 ? `${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k` : String(a);
  return (v > 0 ? "+" : v < 0 ? "−" : "") + t;
}
function renderThoughts(s, level) {
  const box = $("thoughts"), list = s.considered || [];
  if (level === "Easy" || !list.length) {
    box.innerHTML = `<h4>Moves compared</h4><p class="small">None. This agent is random: it picked 1 of ${s.nodes.toLocaleString()} empty squares without comparing them. The "?" marks on the board are only a visual.</p>`;
    return;
  }
  if (list.length === 1) {
    box.innerHTML = `<h4>Moves compared</h4><p class="small"><b>${cellName(list[0].row, list[0].col)}</b> was the <b>only</b> sensible move (${escapeHtml(s.reason.toLowerCase())}), so every other square was pruned before searching.</p>`;
    return;
  }
  const vals = list.map((m) => m.score), max = Math.max(...vals), min = Math.min(...vals);
  const allSame = max === min;
  box.innerHTML = `<h4>Moves compared, best first</h4>` + list.slice(0, 6).map((m, i) => `
    <div class="thought ${i === 0 ? "chosen" : ""}">
      <span class="t-rank">${i === 0 ? "✓" : i + 1}</span><span class="t-cell">${cellName(m.row, m.col)}</span>
      <span class="t-bar"><i style="width:${allSame ? 50 : 12 + 88 * ((m.score - min) / (max - min))}%"></i></span>
      <span class="t-val">${level === "Blind" && m.score === 0 ? "safe?" : verdict(m.score)}</span>
    </div>`).join("") +
    (level === "Blind" ? `<p class="small">Blind search only knows win or lose. ${allSame ? "Every square scored the same, so it cannot tell them apart." : "Most squares look equal; only wins and losses register."}</p>` : "");
}

/* ------------------------------------------------------------------ navigation */
let currentScreen = "home";
function go(name) {
  if (name === "friend") { startGame({ mode: "friend", size: 15 }); return; }
  if (currentScreen === "game" && name !== "game") Game.suspend();
  if (name !== "watch") Watch.pause();
  currentScreen = name;
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === "screen-" + name));
  const navKey = name === "game" ? (Game.mode === "friend" ? "friend" : Game.levelIdx !== null ? "levels" : "pick") : name;
  document.querySelectorAll(".topnav [data-go]").forEach((b) => b.classList.toggle("current", b.dataset.go === navKey));
  $("modal").hidden = true; $("pauseMenu").hidden = true;
  if (name === "home") refreshContinue();
  if (name === "levels") renderLevels();
  if (name === "lab") Lab.open();
  if (name === "scores") Scores.open();
  scrollTo({ top: 0, behavior: "smooth" });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-go]");
  if (!b) return;
  if (currentScreen === "game" && Game.inProgress() && b.dataset.go !== "game") {
    toast("Game saved. Select Continue on the home screen to resume it.");
  }
  go(b.dataset.go);
});

/* ------------------------------------------------------------------ main game */
const Game = {
  board: emptyBoard(15), size: 15, moves: [], turn: "black", mode: "ai", level: "Medium", human: "black",
  levelIdx: null, over: false, busy: false, paused: false, gen: 0, hints: 3, started: null, elapsed: 0,
  view: null,

  inProgress() { return this.moves.length > 0 && !this.over; },
  isHumanTurn() { return !this.over && !this.busy && !this.paused && (this.mode === "friend" || this.turn === this.human); },

  title() {
    if (this.mode === "friend") return `Two players · ${this.size}×${this.size}`;
    const op = OPPONENTS[this.level];
    if (this.levelIdx !== null) return `Level ${this.levelIdx + 1}: ${LEVELS[this.levelIdx].title} · ${this.size}×${this.size}`;
    return `vs ${op.name} · ${this.size}×${this.size}`;
  },

  setup(cfg) {
    this.gen++;
    Object.assign(this, { mode: cfg.mode, size: cfg.size || 15, levelIdx: cfg.levelIdx ?? null });
    if (cfg.level) this.level = cfg.level;
    this.human = cfg.mode === "ai" && cfg.first === "ai" ? "white" : "black";
    this.board = emptyBoard(this.size); this.moves = []; this.turn = "black";
    this.over = false; this.winner = null; this.busy = false; this.paused = false; this.hints = cfg.hints ?? 3;
    this.started = new Date().toISOString(); this.elapsed = cfg.elapsed || 0;
    if (this.view.n !== this.size) this.view.setSize(this.size); else this.view.clear();
    $("hintCount").textContent = this.hints; $("gameTitle").textContent = this.title();
    $("pausedCover").hidden = true;
    this.setupPlayers(); this.resetBrain(); this.tick(true);
  },

  begin() {
    this.updateTurn();
    if (this.mode === "ai" && this.turn !== this.human) this.aiMove();
  },

  restart() { this.setup({ mode: this.mode, size: this.size, level: this.level, levelIdx: this.levelIdx, first: this.human === "white" ? "ai" : "human" }); this.save(); this.begin(); },

  setupPlayers() {
    const op = OPPONENTS[this.level];
    const you = { name: "You" }, friend1 = { name: "Player 1" }, friend2 = { name: "Player 2" };
    let black, white;
    if (this.mode === "friend") { black = friend1; white = friend2; }
    else if (this.human === "black") { black = you; white = op; } else { black = op; white = you; }
    $("nameBlack").textContent = black.name; $("nameWhite").textContent = white.name;
    paintPlayerStones();
    $("brainPanel").style.display = this.mode === "friend" ? "none" : "";
    $("levelSec").style.display = this.mode === "friend" ? "none" : "";
    this.paintLevels();
  },

  /* ---- difficulty selector ---- */
  paintLevels() {
    $("levelSeg").innerHTML = Object.entries(OPPONENTS).map(([k, o]) =>
      `<button class="tab" role="radio" data-lvl="${k}">${o.short}</button>`).join("");
    this.syncLevels();
  },
  syncLevels() {
    const locked = this.levelIdx !== null, o = OPPONENTS[this.level];
    $("levelSeg").querySelectorAll("[data-lvl]").forEach((b) => {
      const on = b.dataset.lvl === this.level;
      b.classList.toggle("active", on); b.setAttribute("aria-checked", on); b.disabled = locked || this.busy;
    });
    $("levelNote").textContent = locked ? "Fixed for this level." : `${o.tier}. ${o.tech}.`;
  },
  async setLevel(lvl) {
    if (this.mode !== "ai" || this.levelIdx !== null || this.busy || lvl === this.level || !OPPONENTS[lvl]) return;
    if (this.inProgress() && !(await confirmBox("Change difficulty?", `This starts a new game against ${OPPONENTS[lvl].name}, so your rating stays fair.`))) return;
    this.level = lvl; $("coachBar").hidden = true;
    this.restart();
  },

  resetBrain() {
    const op = OPPONENTS[this.level], info = Lab.agents && Lab.agents[this.level];
    this.say(this.mode === "ai" ? `${op.name}. ${op.blurb}` : "");
    $("bsBoards").textContent = "-"; $("bsDepth").textContent = "-"; $("bsTime").textContent = "-";
    $("bsTech").textContent = `Algorithm: ${op.tech}`;
    $("thoughts").innerHTML = "";
    $("agentTags").innerHTML = info
      ? `<span class="tag">${info.agent_type}</span><span class="tag ${info.search.startsWith("Uninformed") ? "tag-un" : "tag-in"}">${info.search}</span>`
      : "";
  },

  say(text, thinking = false) {
    $("bubbleText").innerHTML = thinking ? `${text || "Searching"}<span class="dots"></span>` : text;
    $("brainPanel").classList.toggle("thinking", thinking);
  },

  updateTurn() {
    $("pcBlack").classList.toggle("turn", !this.over && this.turn === "black");
    $("pcWhite").classList.toggle("turn", !this.over && this.turn === "white");
    const op = OPPONENTS[this.level];
    let text;
    if (this.over) {
      const w = this.winner;
      text = w === "draw" ? "Draw"
        : this.mode === "friend" ? `${w === "black" ? "Player 1" : "Player 2"} wins`
        : w === this.human ? "You win" : `${op.name} wins`;
    }
    else if (this.paused) text = "Paused";
    else if (this.mode === "friend") text = `${this.turn === "black" ? "Player 1" : "Player 2"} to move`;
    else text = this.turn === this.human ? "Your move" : `${op.name} is thinking`;
    $("turnBanner").textContent = text;
    $("statusStone").className = "status-stone " + (this.over ? (this.winner && this.winner !== "draw" ? this.winner : "none") : this.turn);
    $("statusBox").classList.toggle("busy", this.busy && !this.paused);
    $("moveCount").textContent = `Move ${this.moves.length}`;
    $("undoBtn").disabled = this.busy || this.paused || this.moves.length === 0;
    $("hintBtn").disabled = !this.isHumanTurn() || this.hints <= 0;
    $("newBtn").disabled = this.paused;
    $("pauseBtn").disabled = this.over;
    this.view.hoverColor = this.turn;
    this.syncLevels(); this.renderHistory();
  },

  renderHistory() {
    const list = $("moveList"), m = this.moves, lastIdx = m.length - 1;
    if (!m.length) { list.innerHTML = `<li class="move-empty">No moves yet. Black plays first.</li>`; return; }
    const cell = (i) => m[i] ? `<span class="mv${i === lastIdx ? " last" : ""}">${cellName(m[i].row, m[i].col)}</span>` : "<span></span>";
    let rows = "";
    for (let i = 0; i < m.length; i += 2) rows += `<li><span class="n">${i / 2 + 1}</span>${cell(i)}${cell(i + 1)}</li>`;
    list.innerHTML = rows; list.scrollTop = list.scrollHeight;
  },

  /* ---- timer ---- */
  tick(resetOnly = false) {
    clearInterval(this.timerId);
    $("timer").textContent = "" + clock(this.elapsed);
    if (resetOnly && this.elapsed === 0) { /* fall through to start */ }
    this.timerId = setInterval(() => {
      if (this.paused || this.over || currentScreen !== "game" || !this.moves.length) return;
      this.elapsed++; $("timer").textContent = "" + clock(this.elapsed);
      if (this.elapsed % 5 === 0) this.save();
    }, 1000);
  },

  /* ---- pause / resume / exit ---- */
  pause() {
    if (this.over || this.paused) return;
    this.paused = true; this.save();
    $("pausedCover").hidden = false;
    $("pauseInfo").textContent = `${this.title()} · move ${this.moves.length} · ${clock(this.elapsed)}`;
    $("pauseMenu").hidden = false; $("resumeBtn").focus();
    this.updateTurn();
  },
  resume() {
    if (!this.paused) return;
    this.paused = false; $("pauseMenu").hidden = true; $("pausedCover").hidden = true;
    this.updateTurn();
  },
  suspend() {
    // leaving the game screen: freeze silently, the game stays saved
    if (!this.over) { this.paused = true; this.save(); }
    $("pauseMenu").hidden = true;
  },
  async exit() {
    $("pauseMenu").hidden = true;
    if (this.inProgress()) {
      const ok = await confirmBox("Exit this game?", "Your game is saved. Select Continue on the home screen to resume it.");
      if (!ok) { if (this.paused) $("pauseMenu").hidden = false; return; }
    }
    go(this.levelIdx !== null ? "levels" : "home");
  },

  /* ---- save / continue ---- */
  save() {
    if (!this.inProgress()) return;
    store.set("gomoku-save", {
      mode: this.mode, size: this.size, level: this.level, levelIdx: this.levelIdx, human: this.human,
      moves: this.moves, hints: this.hints, elapsed: this.elapsed, savedAt: Date.now(),
    });
  },
  clearSave() { store.del("gomoku-save"); },
  restore(s) {
    this.setup({ mode: s.mode, size: s.size, level: s.level, levelIdx: s.levelIdx, first: s.human === "white" ? "ai" : "human", hints: s.hints, elapsed: s.elapsed });
    for (const m of s.moves) {
      this.board[m.row][m.col] = m.player; this.moves.push(m); this.view.addStone(m.row, m.col, m.player, 0, false);
    }
    this.turn = this.moves.length % 2 === 0 ? "black" : "white";
    this.say("Game restored.");
    go("game");
    this.begin();
  },

  /* ---- moves ---- */
  click(r, c) {
    if (this.paused) { toast("The game is paused. Select Resume to continue."); return; }
    if (!this.isHumanTurn()) { if (this.busy) toast("Wait for the engine to move."); return; }
    if (this.board[r][c]) { Sound.oops(); return; }
    const before = this.board.map((row) => row.slice()), mover = this.turn;
    Coach.clear();   // last move's feedback goes away as soon as you move again
    this.place(r, c, this.turn);
    if ($("coachOn").checked) Coach.judge(before, mover, r, c, this.gen);
  },

  place(r, c, color, meta = {}) {
    this.board[r][c] = color;
    this.moves.push({ player: color, row: r, col: c, elapsed_ms: this.elapsed * 1000, ...meta });
    this.view.clearHints();
    this.view.addStone(r, c, color);
    Sound.place(color);
    const line = winningLine(this.board, r, c);
    if (line) { this.view.showWin(line); return this.finish(color); }
    if (isFull(this.board)) return this.finish("draw");
    this.turn = other(color);
    this.save();
    this.updateTurn();
    if (this.mode === "ai" && this.turn !== this.human) this.aiMove();
  },

  async aiMove() {
    const gen = this.gen;
    this.busy = true; this.updateTurn(); this.say("", true);
    const started = performance.now();
    try {
      const res = await api("/api/ai-move", { board: this.board, color: this.turn, level: this.level });
      await sleep(Math.max(0, 450 - (performance.now() - started)));  // let kids see the "thinking"
      while (this.paused && gen === this.gen) await sleep(150);       // hold the move while paused
      if (gen !== this.gen || this.over) return;
      const s = res.stats;
      renderThoughts(s, this.level);
      if ($("showThinking").checked && s.considered && s.considered.length) {
        const n = Math.min(6, s.considered.length);
        const msg = this.level === "Easy" ? "Choosing at random"
          : n === 1 ? `Searched ${s.nodes.toLocaleString()} boards. Only one sensible move`
          : `Searched ${s.nodes.toLocaleString()} boards. Comparing the best ${n} moves`;
        this.say(msg, true);
        await this.view.think(s.considered.slice(0, 6), n === 1 ? 0 : Math.max(90, 520 / n), this.level === "Easy");
        while (this.paused && gen === this.gen) await sleep(150);
        this.view.clearThinking();
        if (gen !== this.gen || this.over) return;
      }
      this.busy = false;
      this.say(kid(s.reason));
      $("bsBoards").textContent = s.nodes.toLocaleString();
      $("bsDepth").textContent = s.depth || "1";
      $("bsTime").textContent = s.time_ms < 1000 ? `${Math.round(s.time_ms)} ms` : `${(s.time_ms / 1000).toFixed(1)} s`;
      $("bsTech").textContent = `${s.agent}: ${s.nodes.toLocaleString()} states, depth ${s.depth}, ${s.cutoffs.toLocaleString()} prunes` +
        (s.tt_hits ? `, ${s.tt_hits.toLocaleString()} memory hits` : "") + `. Reason: ${s.reason}`;
      if (res.move) {
        this.place(res.move[0], res.move[1], this.turn,
          { ai_engine: s.agent, ai_nodes: s.nodes, ai_depth: s.depth, ai_time_ms: Math.round(s.time_ms), ai_reason: s.reason });
      } else this.finish("draw");
    } catch (err) {
      if (gen !== this.gen) return;
      this.busy = false; this.updateTurn();
      this.say("Could not reach the Python server. Check that web_app.py is running.");
      console.error(err);
    }
  },

  async hint() {
    if (!this.isHumanTurn() || this.hints <= 0) return;
    try {
      const { hints } = await api("/api/hint", { board: this.board, color: this.turn });
      this.hints--; $("hintCount").textContent = this.hints; this.updateTurn(); this.save();
      this.view.showHints(hints);
      Sound.hint();
      this.say(`Suggested moves:<br>${hints.map((h, i) => `<b>${i + 1}.</b> ${cellName(h.row, h.col)}: ${h.reason}`).join("<br>")}`);
    } catch (err) { toast("Could not get a hint."); console.error(err); }
  },

  undo() {
    if (this.busy || this.paused || !this.moves.length) return;
    this.gen++;
    let n = 1;
    if (this.mode === "ai" && this.moves.length > 1 && this.moves[this.moves.length - 1].player !== this.human) n = 2;
    for (let i = 0; i < n; i++) {
      const m = this.moves.pop(); this.board[m.row][m.col] = null; this.view.removeStone(m.row, m.col);
    }
    this.over = false; this.winner = null; this.busy = false;
    this.view.overlay.innerHTML = ""; this.view.stones.classList.remove("has-win");
    const last = this.moves[this.moves.length - 1];
    if (last) this.view.markLast(last.row, last.col);
    this.turn = this.moves.length % 2 === 0 ? "black" : "white";
    if (this.moves.length) this.save(); else this.clearSave();
    this.updateTurn();
    if (this.mode === "ai" && this.turn !== this.human) this.aiMove();
  },

  async finish(winner) {
    this.over = true; this.busy = false; this.updateTurn(); this.clearSave();
    const humanWon = this.mode === "friend" ? winner !== "draw" : winner === this.human;
    const op = OPPONENTS[this.level];
    this.winner = winner; this.updateTurn();
    let face = "", title, sub;
    if (winner === "draw") { title = "Draw"; sub = "The board is full."; }
    else if (this.mode === "friend") { title = `${winner === "black" ? "Player 1" : "Player 2"} wins`; sub = "Five in a row."; }
    else if (humanWon) { title = this.levelIdx !== null ? `Level ${this.levelIdx + 1} complete` : "You win"; sub = `You beat ${op.name}.`; }
    else { title = `${op.name} wins`; sub = "Review the notes below and try again."; }
    if (humanWon) Sound.win(); else if (winner !== "draw") Sound.lose();
    if (this.mode === "ai") this.say(humanWon ? "You won." : winner === "draw" ? "Draw." : "Game over.");

    $("modalFace").textContent = face; $("modalTitle").textContent = title; $("modalSub").textContent = sub;
    $("modalStars").innerHTML = ""; $("modalReport").innerHTML = "<p>The AI is grading your game…</p>";
    $("modalRating").hidden = true; $("modalSmart").hidden = true; $("modalTabs").hidden = true;
    const isLevel = this.levelIdx !== null, nextIdx = isLevel ? this.levelIdx + 1 : null;
    $("nextLevelBtn").hidden = !(isLevel && humanWon && nextIdx < LEVELS.length);
    $("againBtn").textContent = isLevel && !humanWon ? "Try again" : "Play again";
    $("modalLearned").hidden = !isLevel;
    if (isLevel) $("modalLearned").innerHTML = `<b>AI idea in this level:</b> ${LEVELS[this.levelIdx].learn}`;
    await sleep(900);
    if (currentScreen === "game") $("modal").hidden = false;

    const black = this.mode === "friend" ? "Player 1" : this.human === "black" ? "Human" : op.name;
    const white = this.mode === "friend" ? "Player 2" : this.human === "white" ? "Human" : op.name;
    const modeName = this.mode === "friend" ? "friend" : isLevel ? `level${this.levelIdx + 1}` : `ai_${this.level}`;
    api("/api/save", { mode: modeName, winner, moves: this.moves, size: this.size, started_at: this.started, black, white })
      .catch((e) => console.error(e));

    // analyse both players: one /api/result call for the signed-in human (also records the rating), the rest via /api/analyze
    const players = this.reportPlayers(), humanColor = this.mode === "ai" ? this.human : null;
    const me = Player.get();
    try {
      const analyses = {};
      let rating = null;
      const jobs = players.map(async (p) => {
        if (p.color === humanColor) {
          const r = await api("/api/result", {
            player: me.name, avatar: me.avatar, level: this.level, human_color: this.human, winner,
            moves: this.moves, size: this.size, duration_s: this.elapsed, mode: isLevel ? `level${this.levelIdx + 1}` : "quick",
          });
          analyses[p.color] = r.analysis; rating = r.rating;
          renderSmartNext(r.smart_match);
          Player.cacheRating(rating);
        } else {
          analyses[p.color] = await api("/api/analyze", { moves: this.moves, perspective: p.color, size: this.size });
        }
      });
      await Promise.all(jobs);
      this.renderAnalysis(players, analyses, rating, winner === "draw" ? "black" : winner);
      if (isLevel && humanWon) Progress.complete(this.levelIdx, analyses[this.human].stars);
    } catch (err) {
      $("modalTabs").hidden = true; $("modalReport").innerHTML = "<p>Game analysis is not available right now.</p>"; console.error(err);
      if (isLevel && humanWon) Progress.complete(this.levelIdx, 1);
    }
  },

  // names and symbols of both sides, as set up on the setup screen
  reportPlayers() {
    if (this.mode === "friend") {
      return [{ color: "black", name: "Player 1", symbol: "●" }, { color: "white", name: "Player 2", symbol: "○" }];
    }
    const me = Player.get(), ai = `${OPPONENTS[this.level].name} (AI)`;
    return ["black", "white"].map((color) => ({
      color, symbol: color === "black" ? "●" : "○", name: color === this.human ? me.name : ai, ai: color !== this.human,
    }));
  },

  // comparison line + one tab per player; picking a tab re-renders stars, grade block and report for that player
  renderAnalysis(players, analyses, rating, activeColor) {
    $("modalCompare").innerHTML = players.map((p) => `<b>${escapeHtml(p.name)}</b> ${analyses[p.color].accuracy}%`).join(" · ");
    const tabs = $("modalTabBar");
    const show = (color) => {
      const p = players.find((x) => x.color === color);
      tabs.innerHTML = players.map((x) => `<button class="tab ${x.color === color ? "active" : ""}" role="tab" aria-selected="${x.color === color}" data-color="${x.color}">
        <span aria-hidden="true">${x.symbol}</span> ${escapeHtml(x.name)}</button>`).join("");
      const a = analyses[color];
      this.renderReport(a, p.name);
      renderGameRating(a, p.color === this.human ? rating : null, p.name);
    };
    tabs.onclick = (e) => { const b = e.target.closest("[data-color]"); if (b) show(b.dataset.color); };
    $("modalTabs").hidden = false;
    show(activeColor);
  },

  renderReport(a, who) {
    $("modalStars").innerHTML = [1, 2, 3].map((i) => `<span class="${i <= a.stars ? "" : "off"}">★</span>`).join("");
    const label = { missed_win: "Missed win", missed_block: "Missed block", missed_defence: "Missed open three",
                    weak_move: "Could be better", strong_move: "Great move", danger: "Watch out" };
    // list every event of these types, so the list always matches the counts in the summary line
    const pick = (types) => a.events.filter((e) => types.includes(e.type))
      .map((e) => `<li><b>Move ${e.move_no} (${e.cell})</b>: ${label[e.type]}. ${e.text}</li>`).join("");
    const good = pick(["strong_move"]), bad = pick(["missed_win", "missed_block", "missed_defence", "weak_move"]);
    const lost = a.losing_move
      ? `<div class="rp-lost"><b>The move that lost the game:</b> move ${a.losing_move.move_no} (${a.losing_move.cell}). Playing ${a.losing_move.better} instead would have stopped the five.</div>`
      : "";
    $("modalReport").innerHTML = `
      <h4>How ${escapeHtml(who)} played</h4>
      <p>${a.your_moves} moves · ${a.strong_moves} great moves · ${a.total_mistakes} mistakes · ${a.dangers} danger moments</p>
      ${lost}
      ${good ? `<h4>Great moves</h4><ul>${good}</ul>` : ""}
      ${bad ? `<h4>Things to practise</h4><ul>${bad}</ul>` : ""}
      <div class="tip"><b>Tip:</b> ${a.tip}</div>`;
  },
};

/* ------------------------------------------------------------------ live coach */
const Coach = {
  seq: 0,
  clear() { this.seq++; $("coachBar").hidden = true; if (Game.view) Game.view.clearCoach(); },
  async judge(board, color, r, c, gen) {
    const seq = ++this.seq;
    try {
      const d = await api("/api/coach", { board, color, move: [r, c] });
      // drop stale answers: new game, left the screen, a newer move, or coaching switched off meanwhile
      if (gen !== Game.gen || currentScreen !== "game" || seq !== this.seq || !$("coachOn").checked) return;
      const icon = "";
      const title = { great: "Great move", good: "Good move", warning: "Careful", mistake: "Mistake" }[d.verdict];
      const who = Game.mode === "friend" ? `${color === "black" ? "Player 1" : "Player 2"} played ${cellName(r, c)}. ` : "";
      const bar = $("coachBar");
      bar.className = `coach-bar v-${d.verdict}`;
      bar.innerHTML = `<span class="cb-icon">${icon}</span><div><b>${title}.</b> ${who}${escapeHtml(d.text)}${d.text.endsWith(".") || d.text.endsWith("!") ? "" : "."}
        <small>Move quality ${d.quality}%${d.better_cell ? ` · ★ marks ${d.better_cell} on the board` : ""}</small></div>`;
      bar.hidden = false;
      if (d.better) Game.view.flashCoach(d.better[0], d.better[1]);
    } catch (err) { console.error(err); }
  },
};

async function smartMatch(size, first) {
  if (!Player.get()) await askPlayer();
  const me = Player.get();
  let d;
  try { d = await api(`/api/smart-match?player=${encodeURIComponent(me.name)}`); }
  catch (err) { toast("Couldn't reach the Python server."); return; }
  const o = OPPONENTS[d.level];
  toast(`Smart Match picked ${o.face} ${o.name}. ${d.why}`);
  startGame({ mode: "ai", size: size || pickSize, level: d.level, first: first || firstMove });
}

async function startGame(cfg) {
  if (cfg.mode === "ai" && !Player.get()) await askPlayer();
  Game.setup(cfg);
  $("coachBar").hidden = true;
  go("game");
  Game.begin();
}

/* ------------------------------------------------------------------ player, rating, scoreboard */
const LOCK_SVG = '<svg class="lock-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const AVATARS = ["dot", "ring", "sq", "dia", "tri", "plus", "bars", "x"];
const AV_SHAPES = {
  dot: '<circle cx="12" cy="12" r="7" fill="currentColor"/>',
  ring: '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2.4"/>',
  sq: '<rect x="5" y="5" width="14" height="14" fill="currentColor"/>',
  dia: '<path d="M12 3l9 9-9 9-9-9z" fill="currentColor"/>',
  tri: '<path d="M12 4l9 15H3z" fill="currentColor"/>',
  plus: '<path d="M12 4v16M4 12h16" stroke="currentColor" stroke-width="2.6" fill="none"/>',
  bars: '<path d="M5 7h14M5 12h14M5 17h14" stroke="currentColor" stroke-width="2.4" fill="none"/>',
  x: '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.6" fill="none"/>',
};
// a geometric mark for known keys; anything else (old emoji avatars) falls back to the initial
function avatarHtml(a, name) {
  return AV_SHAPES[a] ? `<svg class="av-mark" viewBox="0 0 24 24" aria-hidden="true">${AV_SHAPES[a]}</svg>`
    : `<span class="av-init">${escapeHtml(String(name || "?").trim().charAt(0).toUpperCase() || "?")}</span>`;
}
const Player = {
  get() { return store.get("gomoku-player", null); },
  set(p) { store.set("gomoku-player", p); renderPlayerChip(); },
  cacheRating(r) { const p = this.get(); if (p && r) { p.rating = r.rating_after; p.title = r.title; p.icon = r.icon; this.set(p); } },
};
function askPlayer() {
  return new Promise((resolve) => {
    const cur = Player.get();
    let avatar = (cur && cur.avatar) || AVATARS[0];
    $("playerName").value = cur ? cur.name : "";
    const paint = () => { $("avatarPick").innerHTML = AVATARS.map((a) => `<button class="av ${a === avatar ? "active" : ""}" data-av="${a}" role="radio" aria-label="${a}" aria-checked="${a === avatar}">${avatarHtml(a)}</button>`).join(""); };
    paint();
    $("avatarPick").onclick = (e) => { const b = e.target.closest("[data-av]"); if (b) { avatar = b.dataset.av; paint(); } };
    const setError = (on) => { $("playerError").hidden = !on; $("playerName").classList.toggle("invalid", on); };
    setError(false);
    $("playerModal").hidden = false; $("playerName").focus();
    const save = async () => {
      const name = $("playerName").value.trim();
      if (!name) { $("playerName").value = ""; setError(true); $("playerName").focus(); return; }
      $("playerModal").hidden = true;
      try {
        const prof = await api("/api/player", { name, avatar });
        Player.set({ name: prof.name, avatar: prof.avatar, rating: prof.rating, title: prof.title, icon: prof.icon });
        toast(`Signed in as ${prof.name}. Rating ${prof.rating}.`);
      } catch (err) { Player.set({ name, avatar }); }
      resolve(Player.get());
    };
    $("playerSave").onclick = save;
    $("playerName").oninput = () => setError(false);
    $("playerName").onkeydown = (e) => {
      if (e.key === "Enter") save();
      // a name is required, so Escape only closes the box when someone is already signed in
      else if (e.key === "Escape" && cur) { $("playerModal").hidden = true; resolve(cur); }
    };
  });
}
function renderPlayerChip() {
  const p = Player.get();
  $("playerChip").innerHTML = p
    ? `Playing as <b>${avatarHtml(p.avatar, p.name)} ${escapeHtml(p.name)}</b>${p.rating ? ` · ${p.rating} ${p.title || ""}` : ""} · <button class="link" id="chipChange">change</button>`
    : `<button class="link" id="chipChange">Set your name to get a rating</button>`;
  $("chipChange").onclick = () => askPlayer();
}
function escapeHtml(t) { return String(t).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]); }

function renderGameRating(a, r, who) {
  const box = $("modalRating");
  const gradeClass = a.grade.replace("+", "plus");
  box.innerHTML = `
    <div class="grade-big g-${gradeClass}" aria-label="Grade ${a.grade}">${a.grade}</div>
    <div class="rating-body">
      <b>The AI's rating of how ${escapeHtml(who)} played</b>
      <div class="acc-bar" aria-label="Accuracy ${a.accuracy}%"><i style="width:${a.accuracy}%"></i></div>
      <span>Accuracy <b>${a.accuracy}%</b> · ${a.grade_words}</span>
      ${r ? `<div class="rating-line">Rating ${r.rating_before} → <b>${r.rating_after}</b>
              <span class="${r.rating_change >= 0 ? "up" : "down"}">${r.rating_change >= 0 ? "+" : ""}${r.rating_change}</span>
              · ${r.title}</div>` : ""}
    </div>`;
  box.hidden = false;
}

function renderSmartNext(sm) {
  if (!sm || !sm.fuzzy) return;
  const o = OPPONENTS[sm.level], same = sm.level === Game.level;
  $("modalSmart").innerHTML = `
    <div><b>Fuzzy-logic coach</b> (your last ${sm.recent.games} game${sm.recent.games > 1 ? "s" : ""}):
      skill <b>${Math.round(sm.fuzzy.skill)}/100 (${sm.fuzzy.skill_label})</b>, difficulty: <b>${sm.fuzzy.adjust_label}</b>.
      <br>${same ? "Stay with" : "Next, try"} ${o.face} <b>${o.name}</b>.</div>
    <button class="big-btn green" id="smartPlay">Play ${o.name.split(" ")[0]}</button>`;
  $("modalSmart").hidden = false;
  $("smartPlay").onclick = () => { $("modal").hidden = true; startGame({ mode: "ai", size: Game.size, level: sm.level, first: Game.human === "white" ? "ai" : "human" }); };
}

function ratingChart(values) {
  if (values.length < 2) return `<p class="small">Play a game against a robot to start your rating chart.</p>`;
  const W = 520, H = 180, P = 30;
  let lo = Math.min(...values), hi = Math.max(...values);
  if (hi - lo < 120) { const mid = (hi + lo) / 2; lo = mid - 60; hi = mid + 60; }  // keep axis labels apart
  const min = lo - 20, max = hi + 20;
  const x = (i) => P + (i * (W - 2 * P)) / (values.length - 1), y = (v) => H - P - ((v - min) * (H - 2 * P)) / (max - min);
  const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const grid = [min + 20, Math.round((min + max) / 2), max - 20].map((v) =>
    `<line x1="${P}" x2="${W - P}" y1="${y(v)}" y2="${y(v)}" class="chart-grid"/><text x="${P - 6}" y="${y(v) + 4}" text-anchor="end" class="chart-label">${Math.round(v)}</text>`).join("");
  const dots = values.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="${i === values.length - 1 ? 6 : 4}" class="chart-dot"><title>${i === 0 ? "Start" : "Game " + i}: ${v}</title></circle>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" class="rating-chart" role="img" aria-label="Rating over time, now ${values[values.length - 1]}">
    ${grid}<polyline points="${pts}" class="chart-line"/>${dots}
    <text x="${x(values.length - 1)}" y="${y(values[values.length - 1]) - 12}" text-anchor="end" class="chart-value">${values[values.length - 1]}</text></svg>`;
}

const Scores = {
  async open() {
    const me = Player.get();
    let d;
    try { d = await api(`/api/scoreboard${me ? `?player=${encodeURIComponent(me.name)}` : ""}`); }
    catch (err) { $("scoresMain").innerHTML = `<div class="panel"><p>Couldn't reach the Python server. Is web_app.py running?</p></div>`; return; }
    const p = d.player;
    if (!p) {
      $("scoresMain").innerHTML = `<div class="panel center-text"><div class="big-face"></div><h3>No rating yet</h3>
        <p>Set your name, then play any robot. The AI will grade every game and give you a rating.</p>
        <button class="big-btn primary" id="scoreSetName">Set my name</button></div>`;
      $("scoreSetName").onclick = async () => { await askPlayer(); Scores.open(); };
    } else {
      Player.set({ name: p.name, avatar: p.avatar, rating: p.rating, title: p.title, icon: p.icon });
      const res = { win: "Won", loss: "Lost", draw: "Draw" };
      $("scoresMain").innerHTML = `
        <div class="panel profile">
          <div class="profile-face">${avatarHtml(p.avatar, p.name)}</div>
          <div class="profile-info">
            <h3>${escapeHtml(p.name)} <button class="link" id="switchPlayer">switch player</button>
              <button class="link danger-link" id="deleteMe">delete my data</button></h3>
            <div class="profile-rating"><b>${p.rating}</b> <span>${p.title}${p.rank ? ` · rank #${p.rank}` : ""}</span></div>
            <div class="profile-stats">
              <span><b>${p.games}</b> games</span><span><b>${p.wins}</b> wins</span><span><b>${p.draws}</b> draws</span>
              <span><b>${p.losses}</b> losses</span><span><b>${p.avg_accuracy ?? "–"}%</b> avg accuracy</span>
              <span><b>${p.best_accuracy ?? "–"}%</b> best</span>
            </div>
          </div>
        </div>
        <div class="panel"><h3>What the AI noticed about you</h3>
          <div class="insights">${(p.insights || []).map((i) => `<div class="insight"><span>${i.icon}</span><div><b>${escapeHtml(i.title)}</b><p>${escapeHtml(i.text)}</p></div></div>`).join("")}</div>
        </div>
        <div class="panel"><h3>My rating over time</h3>${ratingChart(p.rating_history)}</div>
        <div class="panel"><h3>My record against each robot</h3>
          ${p.vs_robots.length ? `<table class="lab-table"><tr><th>Robot</th><th>Robot rating</th><th>Won</th><th>Draw</th><th>Lost</th></tr>
            ${p.vs_robots.map((v) => `<tr><td>${OPPONENTS[v.opponent].face} ${v.name}</td><td>${v.robot_rating}</td><td>${v.win}</td><td>${v.draw}</td><td>${v.loss}</td></tr>`).join("")}</table>`
            : `<p class="small">No games yet.</p>`}
        </div>
        <div class="panel"><h3>My games (newest first)</h3>
          ${p.history.length ? `<div class="table-scroll"><table class="lab-table history"><tr><th>Date</th><th>Robot</th><th>Board</th><th>Result</th><th>Accuracy</th><th>Grade</th><th>Rating</th></tr>
            ${p.history.map((h) => `<tr><td>${h.played_at.slice(0, 16).replace("T", " ")}</td><td>${OPPONENTS[h.opponent].face} ${h.opponent_name}</td>
              <td>${h.board_size}×${h.board_size}</td><td>${res[h.result]}</td><td>${h.accuracy}%</td><td><b>${h.grade}</b></td>
              <td>${h.rating_after} <span class="${h.rating_change >= 0 ? "up" : "down"}">${h.rating_change >= 0 ? "+" : ""}${h.rating_change}</span></td></tr>`).join("")}
          </table></div>` : `<p class="small">No games yet.</p>`}
        </div>`;
      $("switchPlayer").onclick = async () => { await askPlayer(); Scores.open(); };
      $("deleteMe").onclick = async () => {
        if (!(await confirmBox("Delete my data?", `This permanently removes ${p.name}'s rating and all ${p.games} recorded games from this computer.`))) return;
        await fetch(`/api/player?name=${encodeURIComponent(p.name)}`, { method: "DELETE" });
        store.del("gomoku-player"); renderPlayerChip(); toast("Your data was deleted."); Scores.open();
      };
    }
    $("leaderboard").innerHTML = d.leaderboard.length ? d.leaderboard.map((r) => `
      <div class="lb-row ${me && r.name.toLowerCase() === me.name.toLowerCase() ? "me" : ""}">
        <span class="lb-rank">${r.rank <= 3 ? ["", "", ""][r.rank - 1] : r.rank}</span>
        <span class="lb-name">${avatarHtml(r.avatar, r.name)} ${escapeHtml(r.name)}<small>${r.title} · ${r.games} games</small></span>
        <b class="lb-rating">${r.rating}</b>
      </div>`).join("") : `<p class="small">No ratings yet. Finish a game against an engine to appear here.</p>`;
    $("robotRatings").innerHTML = d.robots.map((r) => `<div><span>${OPPONENTS[r.level].face} ${r.name}</span><b>${r.rating}</b></div>`).join("");
  },
};

/* ------------------------------------------------------------------ continue */
function refreshContinue() {
  const s = store.get("gomoku-save", null);
  $("continueBtn").hidden = !s; $("continueInfo").hidden = !s;
  if (s) {
    const who = s.mode === "friend" ? "Friend game" : s.levelIdx !== null && s.levelIdx !== undefined
      ? `Level ${s.levelIdx + 1}: ${LEVELS[s.levelIdx].title}` : `vs ${OPPONENTS[s.level].face} ${OPPONENTS[s.level].name}`;
    $("continueInfo").textContent = `Saved: ${who}, ${s.size}×${s.size}, move ${s.moves.length}, ${clock(s.elapsed || 0)} played`;
  }
}
$("continueBtn").onclick = () => { const s = store.get("gomoku-save", null); if (s) Game.restore(s); };

/* ------------------------------------------------------------------ levels */
const Progress = {
  data: store.get("gomoku-progress", { unlocked: 1, stars: {} }),
  complete(idx, stars) {
    const prev = this.data.stars[idx] || 0;
    this.data.stars[idx] = Math.max(prev, stars);
    this.data.unlocked = Math.max(this.data.unlocked, Math.min(LEVELS.length, idx + 2));
    store.set("gomoku-progress", this.data);
    if (!prev) toast(idx + 1 < LEVELS.length ? `Level ${idx + 2} unlocked.` : "All levels complete.");
  },
  reset() { this.data = { unlocked: 1, stars: {} }; store.set("gomoku-progress", this.data); },
};
function renderLevels() {
  const d = Progress.data, done = Object.keys(d.stars).length;
  const starTotal = Object.values(d.stars).reduce((a, b) => a + b, 0);
  $("progressFill").style.width = `${(done / LEVELS.length) * 100}%`;
  $("progressText").textContent = `${done} / ${LEVELS.length} levels · ${starTotal} / ${LEVELS.length * 3} ★`;
  $("levelGrid").innerHTML = LEVELS.map((L, i) => {
    const op = OPPONENTS[L.op], locked = i + 1 > d.unlocked, stars = d.stars[i] || 0;
    return `<button class="level ${locked ? "locked" : ""} ${stars ? "done" : ""}" data-level-idx="${i}" ${locked ? "aria-disabled=\"true\"" : ""}>
      <span class="lv-num">${locked ? LOCK_SVG : i + 1}</span>
      <span class="lv-face">${op.face}</span>
      <b>${L.title}</b>
      <small>${L.size}×${L.size} · vs ${op.name}${L.first === "ai" ? " · engine first" : ""}</small>
      <span class="lv-stars">${[1, 2, 3].map((s) => `<i class="${s <= stars ? "" : "off"}">★</i>`).join("")}</span>
    </button>`;
  }).join("");
}
$("levelGrid").addEventListener("click", (e) => {
  const b = e.target.closest("[data-level-idx]");
  if (!b) return;
  const i = +b.dataset.levelIdx;
  if (i + 1 > Progress.data.unlocked) { Sound.oops(); toast(`Beat level ${i} first to unlock this one.`); return; }
  playLevel(i);
});
function playLevel(i) {
  const L = LEVELS[i];
  startGame({ mode: "ai", size: L.size, level: L.op, levelIdx: i, first: L.first || "human" });
  toast(`Level ${i + 1}: ${L.title}`);
}
$("resetProgress").onclick = async () => {
  if (await confirmBox("Reset progress?", "This locks all levels again and clears your stars.")) { Progress.reset(); renderLevels(); }
};

/* ------------------------------------------------------------------ quick play */
let firstMove = "human", pickSize = 15;
function buildPicker() {
  const wrap = $("opponentCards");
  wrap.innerHTML = Object.entries(OPPONENTS).map(([lvl, o]) => `
    <div class="op-card">
      <div class="op-head"><h3>${o.name}</h3><span class="op-tier">${o.tier}</span></div>
      <div class="op-meter" role="img" aria-label="Strength ${o.stars} of 4">${[1, 2, 3, 4].map((i) => `<i class="${i <= o.stars ? "on" : ""}"></i>`).join("")}</div>
      <p>${o.blurb}</p>
      <div class="op-tech">${o.tech}</div>
      <button class="big-btn" data-level="${lvl}">Play ${o.name}</button>
    </div>`).join("");
  $("smartBtn").onclick = () => smartMatch(pickSize, firstMove);
  document.querySelectorAll("[data-practice]").forEach((b) => b.addEventListener("click", () => {
    $("coachOn").checked = true; store.set("gomoku-coach", true);
    if (b.dataset.practice === "smart") smartMatch(9, "human");
    else startGame({ mode: "ai", size: 9, level: b.dataset.practice, first: "human" });
  }));
  wrap.addEventListener("click", (e) => {
    const b = e.target.closest("[data-level]");
    if (b) startGame({ mode: "ai", size: pickSize, level: b.dataset.level, first: firstMove });
  });
  const seg = (attr, set) => document.querySelectorAll(`[data-${attr}]`).forEach((b) => b.addEventListener("click", () => {
    set(b.dataset[attr]);
    document.querySelectorAll(`[data-${attr}]`).forEach((x) => { x.classList.toggle("active", x === b); x.setAttribute("aria-checked", x === b); });
  }));
  seg("first", (v) => { firstMove = v; });
  seg("size", (v) => { pickSize = +v; });
}

/* ------------------------------------------------------------------ AI vs AI */
const Watch = {
  /* Robot Battle. Robot 1 and Robot 2 swap colours every game, and each random
     opening is played twice (once with each robot as Black), so the scoreboard
     compares the robots fairly; Black's first-move advantage is counted apart. */
  view: null, board: emptyBoard(15), moves: [], running: false, gen: 0, gamesLeft: 0, gameNo: 0,
  stats: {}, colors: { A: "black", B: "white" }, opening: [],
  score: store.get("gomoku-score2", { A: 0, B: 0, draw: 0, black: 0, white: 0 }),

  init() {
    const opts = Object.entries(OPPONENTS).map(([lvl, o]) => `<option value="${lvl}">${o.face} ${o.name} (${o.tech})</option>`).join("");
    $("watchA").innerHTML = opts; $("watchB").innerHTML = opts;
    $("watchA").value = "Medium"; $("watchB").value = "Hard";
    $("watchStart").onclick = () => this.start();
    $("watchPause").onclick = () => this.pause();
    $("watchReset").onclick = () => this.reset();
    $("watchSize").onchange = () => this.reset();
    $("watchA").onchange = $("watchB").onchange = () => { this.clearScore(); this.renderStats(); };
    $("scoreReset").onclick = () => this.clearScore();
    this.renderScore(); this.renderStats();
  },
  size() { return +$("watchSize").value; },
  robot(id) { return OPPONENTS[$(id === "A" ? "watchA" : "watchB").value]; },
  // when both sides use the same agent, tell them apart: "Rule-based A" and "Rule-based B"
  label(id) { const o = this.robot(id); return this.level("A") === this.level("B") ? `${o.name} ${id}` : o.name; },
  level(id) { return $(id === "A" ? "watchA" : "watchB").value; },
  idOf(color) { return this.colors.A === color ? "A" : "B"; },

  clearScore() { this.score = { A: 0, B: 0, draw: 0, black: 0, white: 0 }; store.set("gomoku-score2", this.score); this.renderScore(); },
  renderScore() {
    const s = this.score, a = this.robot("A"), b = this.robot("B");
    $("scA").textContent = s.A; $("scB").textContent = s.B; $("scDraw").textContent = s.draw;
    $("scAFace").textContent = a.face; $("scBFace").textContent = b.face;
    $("scAName").textContent = `${this.label("A")} wins`; $("scBName").textContent = `${this.label("B")} wins`;
    $("scBlack").textContent = s.black; $("scWhite").textContent = s.white;
    const decided = s.black + s.white;
    $("colourNote").textContent = decided
      ? `Black won ${Math.round((100 * s.black) / decided)}% of decided games. Gomoku is known to favour the first player, which is why the robots swap colours.`
      : "";
  },
  renderStats() {
    $("watchStats").innerHTML = ["A", "B"].map((id) => {
      const o = this.robot(id), s = this.stats[id], color = this.colors[id];
      const body = s && s.moves
        ? `${s.moves} moves · ${Math.round(s.nodes / s.moves).toLocaleString()} boards/move · ${Math.round(s.ms / s.moves).toLocaleString()} ms/move<br><i>${kid(s.last)}</i>`
        : o.blurb;
      return `<div class="rs"><b>${this.label(id)}</b> <small>(${color} this game)</small><br>${body}</div>`;
    }).join("");
  },
  reset() {
    this.gen++; this.running = false; this.board = emptyBoard(this.size()); this.moves = []; this.stats = {};
    this.gamesLeft = 0; this.gameNo = 0; this.colors = { A: "black", B: "white" }; this.opening = [];
    this.view.setSize(this.size()); $("watchStatus").textContent = "Pick two robots and press Start"; this.renderStats();
  },
  pause() { if (this.running) { this.running = false; $("watchStatus").textContent = "Paused (press Start to resume)"; } },
  async start() {
    if (this.running) return;
    if (!this.gamesLeft) { this.gamesLeft = parseInt($("watchGames").value, 10); this.gameNo = 0; await this.newGame(); }
    this.running = true;
    this.loop(this.gen);
  },
  async newGame() {
    this.gen++; this.gameNo++;
    this.board = emptyBoard(this.size()); this.moves = []; this.stats = {};
    const swap = $("watchSwap").checked, secondOfPair = this.gameNo % 2 === 0;
    this.colors = swap && secondOfPair ? { A: "white", B: "black" } : { A: "black", B: "white" };
    const stones = +$("watchOpening").value;
    // a new random opening for every pair of games; the second game of a pair reuses it with colours swapped
    // identical agents on both sides gain nothing from colour-swapped pairs, so every game gets its own opening
    const sameAgent = this.level("A") === this.level("B");
    const fresh = !swap || sameAgent || !secondOfPair || this.opening.length !== stones;
    if (fresh) this.pairSeed = Math.floor(Math.random() * 2 ** 30);
    // one seed per game: seed >> 1 picks the opening (shared by a swapped pair), the seed itself drives tie-breaks.
    // agents.play_battle(level_a, level_b, seed, a_black) replays the game exactly.
    this.seed = this.pairSeed * 2 + (fresh ? 0 : 1);
    if (fresh) {
      this.opening = [];
      if (stones) {
        try { this.opening = (await api(`/api/opening?stones=${stones}&size=${this.size()}&seed=${this.pairSeed}`)).moves; }
        catch (err) { console.error(err); }
      }
    }
    this.view.setSize(this.size());
    for (const m of this.opening) { this.board[m.row][m.col] = m.player; this.moves.push({ ...m }); this.view.addStone(m.row, m.col, m.player, this.moves.length, false); }
    this.view.markLast();
    this.renderStats();
  },
  async loop(gen) {
    while (this.running && gen === this.gen) {
      const color = this.moves.length % 2 === 0 ? "black" : "white", id = this.idOf(color), robot = this.robot(id);
      $("watchStatus").textContent = `Game ${this.gameNo}: ${this.label(id)} (${color}) is thinking… · seed ${this.seed} · ${this.gamesLeft} game(s) left`;
      let res;
      try { res = await api("/api/ai-move", { board: this.board, color, level: this.level(id), seed: this.seed }); }
      catch (err) { $("watchStatus").textContent = "Can't reach the Python server. Is web_app.py running?"; this.running = false; return; }
      while (!this.running && gen === this.gen) await sleep(150);  // paused mid-think: hold the move
      if (gen !== this.gen) return;
      const s = res.stats, st = this.stats[id] || (this.stats[id] = { moves: 0, nodes: 0, ms: 0, last: "" });
      st.moves++; st.nodes += s.nodes; st.ms += s.time_ms; st.last = s.reason;
      if (!res.move) return this.endGame("draw", gen);
      const [r, c] = res.move;
      this.board[r][c] = color; this.moves.push({ player: color, row: r, col: c, ai_engine: s.agent, ai_nodes: s.nodes, ai_depth: s.depth, ai_time_ms: Math.round(s.time_ms), ai_reason: s.reason });
      this.view.addStone(r, c, color, this.moves.length); Sound.place(color); this.renderStats();
      const line = winningLine(this.board, r, c);
      if (line) { this.view.showWin(line); return this.endGame(color, gen); }
      if (isFull(this.board)) return this.endGame("draw", gen);
      await sleep(+$("watchSpeed").max - +$("watchSpeed").value);
    }
  },
  async endGame(winner, gen) {
    if (winner === "draw") this.score.draw++;
    else { this.score[winner]++; this.score[this.idOf(winner)]++; }
    store.set("gomoku-score2", this.score); this.renderScore();
    const who = winner === "draw" ? null : this.robot(this.idOf(winner));
    $("watchStatus").textContent = winner === "draw" ? `Game ${this.gameNo}: draw.` : `Game ${this.gameNo}: ${this.label(this.idOf(winner))} (${winner}) wins in ${this.moves.length} moves. Seed ${this.seed}.`;
    const black = this.label(this.idOf("black")), white = this.label(this.idOf("white"));
    api("/api/save", { mode: "watch", winner, moves: this.moves, size: this.size(), black, white }).catch(() => {});
    this.gamesLeft--;
    if (this.gamesLeft > 0 && this.running && gen === this.gen) {
      await sleep(1500);
      if (!this.running || gen !== this.gen) return;
      await this.newGame();
      this.loop(this.gen);
    } else this.running = false;
  },
};

/* ------------------------------------------------------------------ AI Lab */
const FUZZY_ORDER = { accuracy: ["low", "medium", "high"], mistakes: ["few", "some", "many"], results: ["losing", "even", "winning"] };

const Lab = {
  agents: null, heurView: null, heurBoard: emptyBoard(9), heurColor: "black",

  async loadAgents() {
    if (this.agents) return this.agents;
    try { this.agents = await api("/api/agents"); } catch (err) { console.error(err); }
    return this.agents;
  },
  async open() {
    const a = await this.loadAgents();
    if (!a) return;
    $("agentTable").innerHTML = `<tr><th>Robot</th><th>Algorithm</th><th>Agent type</th><th>Search</th><th>Knowledge used</th></tr>` +
      Object.entries(a).map(([lvl, info]) => {
        const o = OPPONENTS[lvl];
        return `<tr><td>${o.face} ${o.name}</td><td>${info.algorithm}</td><td>${info.agent_type}</td>
          <td><span class="tag ${info.search.startsWith("Uninformed") ? "tag-un" : "tag-in"}">${info.search}</span></td><td>${info.knowledge}</td></tr>`;
      }).join("");
  },
  sampleBoard(n) {
    const b = emptyBoard(n), c = Math.floor(n / 2);
    b[c][c] = "black"; b[c][c + 1] = "white"; b[c + 1][c] = "black";
    return b;
  },
  async compare() {
    const n = +$("cmpSize").value;
    $("cmpRun").disabled = true; $("cmpOut").innerHTML = "<p>Running the searches… </p>";
    try {
      const d = await api("/api/compare", { board: this.sampleBoard(n), color: "white" });
      const max = Math.max(...d.results.map((r) => r.nodes));
      $("cmpOut").innerHTML = `<p class="small">${n}×${n} board: <b>${d.empty_cells}</b> empty cells, but only <b>${d.candidate_cells}</b> candidate cells near the stones.</p>` +
        d.results.map((r) => `
          <div class="bar-row">
            <div class="bar-label"><b>${r.algorithm}</b> <span class="tag ${r.kind === "Uninformed" ? "tag-un" : "tag-in"}">${r.kind}</span></div>
            <div class="bar-track"><div class="bar-fill ${r.kind === "Uninformed" ? "un" : "in"}" style="width:${Math.max(1.5, (Math.log10(r.nodes + 1) / Math.log10(max + 1)) * 100)}%"></div></div>
            <div class="bar-val">${r.nodes.toLocaleString()} states · ${r.time_ms} ms</div>
          </div>`).join("") +
        `<p class="small">Bar length uses a log scale. Same position, same depth: the informed searches look at far fewer boards and still find a sensible move.</p>`;
    } catch (err) { $("cmpOut").innerHTML = "<p>Couldn't run the experiment. Is web_app.py running?</p>"; }
    $("cmpRun").disabled = false;
  },
  async space() {
    $("spaceRun").disabled = true;
    const t = $("spaceTable");
    t.querySelectorAll("tr:not(:first-child)").forEach((r) => r.remove());
    for (const n of [7, 9, 11, 13, 15]) {
      const row = t.insertRow(); row.innerHTML = `<td>${n}×${n}</td><td>${n * n}</td><td>≈ 10<sup>${Math.round(n * n * Math.log10(3))}</sup></td><td>…</td><td>…</td>`;
      try {
        const d = await api("/api/compare", { board: this.sampleBoard(n), color: "white" });
        const get = (name) => d.results.find((r) => r.algorithm === name).nodes.toLocaleString();
        row.cells[3].textContent = get("Blind Minimax"); row.cells[4].textContent = get("Alpha-Beta");
      } catch { row.cells[3].textContent = row.cells[4].textContent = "error"; }
    }
    $("spaceRun").disabled = false;
  },
  heurClick(r, c) {
    const b = this.heurBoard;
    b[r][c] = this.heurColor === "erase" ? null : (b[r][c] === this.heurColor ? null : this.heurColor);
    this.heurRender();
  },
  heurRender() {
    const b = this.heurBoard;
    this.heurView.clear();
    b.forEach((row, rr) => row.forEach((v, cc) => { if (v) this.heurView.addStone(rr, cc, v, 0, false); }));
    this.heurView.markLast();
    this.heurEval();
  },
  async heurEval() {
    try {
      const d = await api("/api/evaluate", { board: this.heurBoard });
      const capped = Math.max(-1, Math.min(1, Math.sign(d.score) * Math.log10(Math.abs(d.score) + 1) / 7));
      $("heurMeter").style.width = `${50 + capped * 50}%`;
      $("heurVerdict").innerHTML = d.score === 0 ? "Score 0: even position" :
        `Score <b>${d.score.toLocaleString()}</b>: ${d.score > 0 ? "Black" : "White"} is ahead${Math.abs(d.score) >= d.win_score ? " (five in a row!)" : ""}`;
      const rows = d.patterns.black.map((p, i) => {
        const w = d.patterns.white[i];
        return `<tr><td>${p.name}</td><td>${p.weight.toLocaleString()}</td><td>${p.count}</td><td>${w.count}</td></tr>`;
      }).join("");
      $("heurTable").innerHTML = `<table class="lab-table"><tr><th>Pattern</th><th>Weight</th><th>count</th><th>count</th></tr>${rows}
        <tr><th>Total points</th><td></td><th>${d.black_points.toLocaleString()}</th><th>${d.white_points.toLocaleString()}</th></tr></table>`;
    } catch (err) { $("heurVerdict").textContent = "Couldn't reach the Python server."; }
  },
  async formulation() {
    let board, color, src;
    if (Game.inProgress()) { board = Game.board; color = Game.turn; src = `Filled in live from your current game (${Game.size}×${Game.size}, move ${Game.moves.length}).`; }
    else {
      board = this.sampleBoard(15); color = "white";
      src = "Filled in from a sample 15×15 position. Start a game and come back to see your own board here.";
    }
    $("formSource").textContent = src;
    try {
      const d = await api("/api/formulation", { board, color });
      $("formTable").innerHTML = d.components.map((c) => `<tr><th>${c.name}</th><td>${escapeHtml(c.text)}</td></tr>`).join("");
      const big = (n) => n.toLocaleString();
      $("formNumbers").innerHTML = `
        <div><b>${d.size}×${d.size}</b><span>board</span></div>
        <div><b>${d.empty}</b><span>legal actions now</span></div>
        <div><b>${d.candidates}</b><span>candidates the AI keeps</span></div>
        <div><b>≈ 10<sup>${d.state_space_digits}</sup></b><span>possible boards (upper bound)</span></div>
        <div><b>${big(d.tree_depth3_uninformed)}</b><span>boards 3 moves ahead, uninformed</span></div>
        <div><b>${big(d.tree_depth3_informed)}</b><span>boards 3 moves ahead, with candidates</span></div>`;
    } catch (err) { $("formTable").innerHTML = "<tr><td>Couldn't reach the Python server.</td></tr>"; }
  },
  fuzzyTimer: null,
  fuzzyInit() {
    const upd = () => {
      $("fzAccV").textContent = `${$("fzAcc").value}%`; $("fzMisV").textContent = $("fzMis").value; $("fzResV").textContent = `${$("fzRes").value}%`;
      clearTimeout(this.fuzzyTimer); this.fuzzyTimer = setTimeout(() => this.fuzzy(), 120);
    };
    ["fzAcc", "fzMis", "fzRes"].forEach((id) => $(id).addEventListener("input", upd));
    $("fzMine").onclick = async () => {
      const me = Player.get();
      if (!me) return;
      const d = await api(`/api/smart-match?player=${encodeURIComponent(me.name)}`);
      if (!d.recent) { toast("Play a game against a robot first."); return; }
      $("fzAcc").value = Math.round(d.recent.accuracy); $("fzMis").value = Math.min(10, Math.round(d.recent.mistakes * 2) / 2);
      $("fzRes").value = Math.round(d.recent.results * 100); upd();
    };
  },
  fuzzyChart(curve, crisp, lo, hi, labels) {
    const W = 320, H = 120, P = 10, x = (v) => P + ((v - lo) / (hi - lo)) * (W - 2 * P), y = (v) => H - 22 - v * (H - 40);
    const area = `M${x(curve[0][0])},${y(0)} ` + curve.map(([vx, vy]) => `L${x(vx).toFixed(1)},${y(vy).toFixed(1)}`).join(" ") + ` L${x(curve[curve.length - 1][0])},${y(0)} Z`;
    const ticks = labels.map(([v, t]) => `<text x="${x(v)}" y="${H - 6}" text-anchor="middle" class="chart-label">${t}</text>`).join("");
    return `<svg viewBox="0 0 ${W} ${H}" class="fz-chart"><line x1="${P}" x2="${W - P}" y1="${y(0)}" y2="${y(0)}" class="chart-grid"/>
      <path d="${area}" class="fz-area"/><line x1="${x(crisp)}" x2="${x(crisp)}" y1="${y(1.05)}" y2="${y(0)}" class="fz-crisp"/>
      <text x="${x(crisp)}" y="${y(1.05) - 2}" text-anchor="middle" class="chart-value">${crisp}</text>${ticks}</svg>`;
  },
  async fuzzy() {
    const body = { accuracy: +$("fzAcc").value, mistakes: +$("fzMis").value, results: +$("fzRes").value / 100 };
    let d;
    try { d = await api("/api/fuzzy", body); } catch (err) { $("fzOut").textContent = "Couldn't reach the Python server."; return; }
    const names = { accuracy: "Accuracy", mistakes: "Mistakes", results: "Results" };
    $("fzMemb").innerHTML = Object.entries(d.memberships).map(([v, sets]) => `
      <div class="fz-var"><b>${names[v]} = ${v === "results" ? Math.round(d.inputs[v] * 100) + "%" : d.inputs[v]}</b>
        ${(FUZZY_ORDER[v] || Object.keys(sets)).map((k) => [k, sets[k]]).map(([k, m]) => `<div class="fz-row"><span>${k}</span><span class="t-bar"><i style="width:${m * 100}%"></i></span><span class="t-val">${m.toFixed(2)}</span></div>`).join("")}
      </div>`).join("");
    $("fzRules").innerHTML = d.rules.map((r) => `
      <div class="fz-rule ${r.strength > 0 ? "on" : ""}"><span>${escapeHtml(r.rule)}</span>
        <span class="t-bar"><i style="width:${r.strength * 100}%"></i></span><span class="t-val">${r.strength.toFixed(2)}</span></div>`).join("");
    const rec = d.adjust > 0.3 ? "a stronger robot" : d.adjust < -0.3 ? "an easier robot" : "a robot of the same strength";
    $("fzOut").innerHTML = `
      <p><b>Skill = ${d.skill.toFixed(1)} / 100 → ${d.skill_label}</b></p>
      ${this.fuzzyChart(d.skill_curve, Math.round(d.skill), 0, 100, [[10, "beginner"], [50, "intermediate"], [90, "advanced"]])}
      <p><b>Difficulty change = ${d.adjust.toFixed(2)} → ${d.adjust_label}</b></p>
      ${this.fuzzyChart(d.adjust_curve, +d.adjust.toFixed(2), -1, 1, [[-0.8, "easier"], [0, "same"], [0.8, "harder"]])}
      <p class="small">Smart Match would now pick <b>${rec}</b>. The shaded shape is the aggregated output, and the line is its centroid.</p>`;
    $("fzMine").hidden = !Player.get();
  },
  async fairness() {
    $("fairRun").disabled = true; $("fairOut").innerHTML = "<p>Foxy is playing Foxy 10 times… (about 10 seconds)</p>";
    try {
      const d = await api("/api/fairness?games=10");
      const bar = (label, n, cls) => `<div class="bar-row"><div class="bar-label">${label}</div><div class="bar-track"><div class="bar-fill ${cls}" style="width:${(n / d.games) * 100}%"></div></div><div class="bar-val">${n} of ${d.games}</div></div>`;
      $("fairOut").innerHTML = bar("Black wins", d.black, "un") + bar("White wins", d.white, "in") + bar("Draws", d.draw, "") +
        `<p><b>${d.conclusion}</b> That's why the project swaps colours and adjusts ratings for colour.</p>`;
    } catch (err) { $("fairOut").textContent = "Couldn't reach the Python server."; }
    $("fairRun").disabled = false;
  },
  init() {
    document.querySelectorAll(".lab-tab").forEach((t) => t.addEventListener("click", () => {
      document.querySelectorAll(".lab-tab").forEach((x) => x.classList.toggle("active", x === t));
      document.querySelectorAll(".lab-panel").forEach((p) => p.classList.toggle("active", p.id === "lab-" + t.dataset.lab));
      if (t.dataset.lab === "form") this.formulation();
      if (t.dataset.lab === "fuzzy") this.fuzzy();
    }));
    this.fuzzyInit();
    $("fairRun").onclick = () => this.fairness();
    $("cmpRun").onclick = () => this.compare();
    $("spaceRun").onclick = () => this.space();
    this.heurView = new BoardView($("heurBoard"), { size: 9, coords: false, onClick: (r, c) => this.heurClick(r, c) });
    this.heurView.canHover = (r, c) => !this.heurBoard[r][c] && this.heurColor !== "erase";
    document.querySelectorAll("[data-heur]").forEach((b) => b.addEventListener("click", () => {
      this.heurColor = b.dataset.heur; this.heurView.hoverColor = this.heurColor;
      document.querySelectorAll("[data-heur]").forEach((x) => x.classList.toggle("active", x === b));
    }));
    $("heurClear").onclick = () => { this.heurBoard = emptyBoard(9); this.heurView.clear(); this.heurEval(); };
    // a small example position to start with
    [[4, 3, "black"], [4, 4, "black"], [4, 5, "black"], [3, 4, "white"], [5, 5, "white"]].forEach(([r, c, v]) => { this.heurBoard[r][c] = v; });
    this.heurRender();
  },
};

/* ------------------------------------------------------------------ AI tutor */
const LESSONS = [
  { kind: "win", seed: 3, title: "Finish the job", idea: "When you have four in a row with an empty end, play there and win. <b>Always check this first.</b>" },
  { kind: "block", seed: 3, title: "Block the four", idea: "If your opponent has four in a row, you <b>must</b> block the empty end, or you lose on the next move." },
  { kind: "open_three", seed: 3, title: "Stop the open three", idea: "Three in a row with space on <b>both</b> sides turns into an open four, which can't be stopped. Block one end now." },
  { kind: "open_four", seed: 3, title: "The open four", idea: "Four in a row with <b>both ends empty</b>: your opponent can block only one end, so you win next move." },
  { kind: "fork", seed: 3, title: "The double attack", idea: "Make <b>two threats with one stone</b>. Your opponent can stop only one of them." },
];
const PUZZLE_TYPES = { win: "Win now", block: "Block", open_three: "Stop open three", open_four: "Open four", fork: "Double attack" };

const Tutor = {
  view: null, mode: "lessons", idx: 0, kind: "win", p: null, done: false,
  solved: store.get("gomoku-tutor", { lessons: {}, puzzles: 0 }),
  init() {
    this.view = new BoardView($("tutorBoard"), { size: 9, onClick: (r, c) => this.click(r, c) });
    this.view.canHover = (r, c) => this.p && !this.done && !this.p.board[r][c];
    document.querySelectorAll(".learn-tab").forEach((t) => t.addEventListener("click", () => this.tab(t.dataset.learn)));
    $("tutorHint").onclick = () => this.hint();
    $("tutorShow").onclick = () => this.show();
    $("tutorNext").onclick = () => this.next();
    $("tutorList").onclick = (e) => {
      const b = e.target.closest("[data-item]");
      if (!b) return;
      if (this.mode === "lessons") this.loadLesson(+b.dataset.item); else this.loadPuzzle(b.dataset.item);
    };
  },
  tab(name) {
    document.querySelectorAll(".learn-tab").forEach((x) => x.classList.toggle("active", x.dataset.learn === name));
    $("learn-rules").hidden = name !== "rules";
    $("learn-practice").hidden = name !== "practice";
    $("learn-tutor").hidden = !(name === "lessons" || name === "puzzles");
    if (name === "lessons") { this.mode = "lessons"; this.loadLesson(this.idx); }
    if (name === "puzzles") { this.mode = "puzzles"; this.loadPuzzle(this.kind); }
  },
  renderList() {
    $("tutorListTitle").textContent = this.mode === "lessons" ? "Lessons" : "New puzzle from the AI";
    $("tutorList").innerHTML = this.mode === "lessons"
      ? LESSONS.map((l, i) => `<button class="tutor-item ${i === this.idx ? "active" : ""}" data-item="${i}">
          <span>${this.solved.lessons[i] ? "" : i + 1}</span>${l.title}</button>`).join("")
      : Object.entries(PUZZLE_TYPES).map(([k, t]) => `<button class="tutor-item ${k === this.kind ? "active" : ""}" data-item="${k}"><span></span>${t}</button>`).join("")
        + `<p class="small">Every click makes a brand-new puzzle: two robots play until the AI finds a position worth learning from.</p>`;
    $("tutorScore").textContent = `Lessons done: ${Object.keys(this.solved.lessons).length} / ${LESSONS.length} · AI puzzles solved: ${this.solved.puzzles}`;
  },
  async fetch(url) {
    this.done = false; this.p = null;
    $("tutorSay").innerHTML = this.mode === "puzzles" ? `The AI is inventing a puzzle for you<span class="dots"></span>` : "Loading the lesson…";
    try { this.p = await api(url); } catch (err) { $("tutorSay").textContent = "Couldn't reach the Python server. Is web_app.py running?"; return false; }
    this.view.setSize(this.p.size); this.view.hoverColor = this.p.color;
    this.p.board.forEach((row, r) => row.forEach((v, c) => { if (v) this.view.addStone(r, c, v, 0, false); }));
    this.view.markLast();
    $("tutorTurn").innerHTML = `You play <span class="mini ${this.p.color}"></span> <b>${this.p.color}</b>. Click the right square.`;
    return true;
  },
  async loadLesson(i) {
    this.idx = i; this.renderList();
    const L = LESSONS[i];
    if (!(await this.fetch(`/api/puzzle?kind=${L.kind}&size=9&seed=${L.seed}`))) return;
    $("tutorSay").innerHTML = `<b>Lesson ${i + 1}: ${L.title}.</b> ${this.p.task}`;
    $("tutorIdea").innerHTML = `${L.idea}`;
  },
  async loadPuzzle(kind) {
    this.kind = kind; this.renderList();
    if (!(await this.fetch(`/api/puzzle?kind=${kind}&size=9`))) return;
    $("tutorSay").innerHTML = `<b>${PUZZLE_TYPES[kind]}</b>: ${this.p.task}`;
    $("tutorIdea").innerHTML = `This puzzle was made by the AI just now from a robot-vs-robot game.`;
  },
  async click(r, c) {
    if (!this.p || this.done) return;
    if (this.p.board[r][c]) { Sound.oops(); return; }
    let d;
    try { d = await api("/api/check", { board: this.p.board, color: this.p.color, kind: this.p.kind, move: [r, c] }); }
    catch (err) { return; }
    if (d.correct) {
      this.done = true;
      this.view.addStone(r, c, this.p.color);
      this.view.marks([[r, c]], "good-mark", "✓");
      $("tutorSay").innerHTML = `<b>${escapeHtml(d.message)}</b>`;
      Sound.win();
      if (this.mode === "lessons") this.solved.lessons[this.idx] = true; else this.solved.puzzles++;
      store.set("gomoku-tutor", this.solved); this.renderList();
      if (this.mode === "lessons" && Object.keys(this.solved.lessons).length === LESSONS.length) confetti();
    } else {
      Sound.oops();
      const g = this.view.marks([[r, c]], "bad-mark", "✗");
      setTimeout(() => g.remove(), 1500);
      $("tutorSay").innerHTML = `${escapeHtml(d.message.replace(/ The answers? (is|are) .*$/, ""))} Try again, or ask for a hint.`;
    }
  },
  hint() {
    if (!this.p) return;
    const [r, c] = this.p.answers[0];
    const g = this.view.marks([[r - (r > 0 ? 1 : 0), c]], "hint-area");
    $("tutorSay").innerHTML = `Look near row ${r + 1}, around column ${String.fromCharCode(65 + c)}. ${this.p.task}`;
    setTimeout(() => g.remove(), 2500);
  },
  show() {
    if (!this.p) return;
    this.done = true;
    this.view.marks(this.p.answers, "good-mark", "✓");
    $("tutorSay").innerHTML = `The answer: <b>${this.p.answers.map(([r, c]) => cellName(r, c)).join(", ")}</b>. ${this.p.task}`;
  },
  next() {
    if (this.mode === "lessons") this.loadLesson((this.idx + 1) % LESSONS.length);
    else this.loadPuzzle(this.kind);
  },
};

/* ------------------------------------------------------------------ learn page + hero */
function miniBoard(stones, size = 7, ring = []) {
  const s = 24, p = 14, w = p * 2 + (size - 1) * s;
  let out = `<svg viewBox="0 0 ${w} ${w}"><rect width="${w}" height="${w}" rx="4" fill="#557591" stroke="#9bb4ca"/>`;
  for (let i = 0; i < size; i++) {
    out += `<line x1="${p}" y1="${p + i * s}" x2="${p + (size - 1) * s}" y2="${p + i * s}" stroke="#2a4258" stroke-width="1"/>`;
    out += `<line x1="${p + i * s}" y1="${p}" x2="${p + i * s}" y2="${p + (size - 1) * s}" stroke="#2a4258" stroke-width="1"/>`;
  }
  for (const [r, c, col] of stones) {
    out += `<circle cx="${p + c * s}" cy="${p + r * s}" r="10" fill="${col === "b" ? "#121825" : "#eef4f7"}" stroke="${col === "b" ? "rgba(255,255,255,.5)" : "rgba(0,0,0,.2)"}"/>`;
  }
  for (const [r, c] of ring) out += `<circle cx="${p + c * s}" cy="${p + r * s}" r="11.5" fill="none" stroke="#35d39a" stroke-width="2"/>`;
  return out + "</svg>";
}
function buildLearn() {
  const cards = [
    { t: "Take turns", d: "Black goes first. Then you take turns putting one stone on any empty crossing.", b: miniBoard([[3, 3, "b"], [3, 4, "w"], [4, 4, "b"]]) },
    { t: "Make five in a row", d: "Get 5 of your stones in a line: across, down or diagonally.", b: miniBoard([[1, 1, "b"], [2, 2, "b"], [3, 3, "b"], [4, 4, "b"], [5, 5, "b"], [2, 4, "w"], [3, 4, "w"]], 7, [[1, 1], [5, 5]]) },
    { t: "Block your opponent", d: "If your opponent has 4 in a row, put a stone at the end to stop them.", b: miniBoard([[3, 1, "w"], [3, 2, "w"], [3, 3, "w"], [3, 4, "w"], [3, 5, "b"], [2, 3, "b"]], 7, [[3, 0]]) },
    { t: "Watch for open threes", d: "Three in a row with empty space on both sides is dangerous. Block one end early.", b: miniBoard([[3, 2, "w"], [3, 3, "w"], [3, 4, "w"], [4, 3, "b"]], 7, [[3, 1], [3, 5]]) },
    { t: "Double attack", d: "Make two threats at once. Your opponent can only block one of them.", b: miniBoard([[3, 1, "b"], [3, 2, "b"], [3, 3, "b"], [1, 4, "b"], [2, 4, "b"], [4, 5, "w"], [5, 5, "w"]], 7, [[3, 4]]) },
    { t: "Climb the levels", d: "Ten levels, from random guessing to iterative deepening. Boards grow from 9×9 to 15×15. Pause any time and continue later.", b: miniBoard([[3, 3, "b"], [3, 4, "w"], [4, 4, "b"], [2, 2, "w"]]) },
  ];
  $("learnGrid").innerHTML = cards.map((c, i) => `<div class="learn-card"><span class="step">${i + 1}</span><h3>${c.t}</h3>${c.b}<p>${c.d}</p></div>`).join("");
}
function buildHero() {
  const svg = document.querySelector(".hero-board");
  if (!svg) return;
  svg.innerHTML = miniBoard([[1, 1, "b"], [2, 2, "b"], [3, 3, "b"], [4, 4, "b"], [2, 3, "w"], [3, 2, "w"], [4, 3, "w"], [1, 3, "w"], [5, 2, "b"]], 8, [[5, 5]])
    .replace(/^<svg[^>]*>|<\/svg>$/g, "");
  svg.setAttribute("viewBox", "0 0 196 196");
}

/* ------------------------------------------------------------------ start up */
$("soundBtn").onclick = () => setSound(!Sound.on);
$("themeBtn").onclick = () => openThemes();
document.querySelectorAll("[data-open-themes]").forEach((b) => { b.onclick = () => openThemes(); });
$("pThemeBtn").onclick = () => openThemes();
$("themeGrid").onclick = (e) => { const b = e.target.closest("[data-theme]"); if (b) { applyTheme(b.dataset.theme); Sound.click(); } };
$("showThinking").checked = store.get("gomoku-show-thinking", true);
$("coachOn").checked = store.get("gomoku-coach", true);
$("coachOn").onchange = () => { store.set("gomoku-coach", $("coachOn").checked); if (!$("coachOn").checked) Coach.clear(); };
$("showThinking").onchange = () => store.set("gomoku-show-thinking", $("showThinking").checked);
$("pSoundBtn").onclick = () => setSound(!Sound.on);
setSound(Sound.on);

Game.view = new BoardView($("board"), { onClick: (r, c) => Game.click(r, c) });
Game.view.canHover = (r, c) => Game.isHumanTurn() && !Game.board[r][c];
Watch.view = new BoardView($("watchBoard"), { numbers: true });

$("hintBtn").onclick = () => Game.hint();
$("undoBtn").onclick = () => Game.undo();
$("newBtn").onclick = async () => {
  if (!Game.inProgress() || await confirmBox("Restart?", "Start this game again from the beginning?")) Game.restart();
};
$("pauseBtn").onclick = () => Game.pause();
$("levelSeg").onclick = (e) => { const b = e.target.closest("[data-lvl]"); if (b && !b.disabled) Game.setLevel(b.dataset.lvl); };
$("backBtn").onclick = () => Game.exit();
$("resumeBtn").onclick = () => Game.resume();
$("pRestartBtn").onclick = async () => {
  $("pauseMenu").hidden = true;
  if (await confirmBox("Restart?", "Start this game again from the beginning?")) Game.restart();
  else $("pauseMenu").hidden = false;
};
$("pHelpBtn").onclick = () => { go("learn"); };
$("pExitBtn").onclick = () => Game.exit();
$("pausedCover").onclick = () => Game.resume();

$("againBtn").onclick = () => { $("modal").hidden = true; Game.restart(); };
$("nextLevelBtn").onclick = () => { $("modal").hidden = true; playLevel(Game.levelIdx + 1); };
$("reviewBtn").onclick = () => { $("modal").hidden = true; };
$("menuBtn").onclick = () => go(Game.levelIdx !== null ? "levels" : "home");

document.addEventListener("keydown", (e) => {
  if (e.target.matches("input, select, textarea")) return;
  if (!$("confirm").hidden) { if (e.key === "Escape") $("confirmNo").click(); return; }
  if (!$("themeModal").hidden) { if (e.key === "Escape") $("themeClose").click(); return; }
  if (!$("playerModal").hidden) return;
  if (e.key === "Escape" && !$("modal").hidden) { $("modal").hidden = true; return; }
  if (currentScreen !== "game") return;
  const k = e.key.toLowerCase();
  if (k === "escape" || k === "p") { Game.paused ? Game.resume() : Game.pause(); e.preventDefault(); }
  else if (Game.paused) return;
  else if (k === "h") Game.hint();
  else if (k === "u") Game.undo();
  else if (k === "r") $("newBtn").click();
});
addEventListener("beforeunload", () => Game.save());
document.addEventListener("visibilitychange", () => { if (document.hidden) Game.save(); });

buildPicker(); buildLearn(); buildHero(); Watch.init(); Lab.init(); Lab.loadAgents(); Tutor.init(); renderPlayerChip(); renderThemes();
refreshContinue();
