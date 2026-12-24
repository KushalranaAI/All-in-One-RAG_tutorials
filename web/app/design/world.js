/* =========================================================================
   Kuna Learn design system - the shared elements: framework-free custom elements used by every path.
   Reference copy: design-system/design/world.js (`node design-system/sync.mjs` copies it into each app).

   <kr-world current="ml" here="03-trees" resume-href="…" resume-label="…">
       The path overview for a home page: every section with its progress, and the one next step.
       Set `el.places = [{ id, title, href, done, total, sub? }]` (or a JSON `places` attribute).
       Nothing is locked: every section is a link.
   <kr-guide say="…" tone="good|bad|glow">
       A plain note about what is on screen: the reading of a simulation result, a hint. Children
       replace `say`. With class "kr-announce" it is the one-time note on how lessons work, shown on
       the first lesson a learner opens and never again.
   <kr-recall world="ml" lesson-id="…" title="…" href="…" source="article">
       The end of a lesson: recall it from memory before the key points are shown, then grade yourself.
       That saves the lesson for spaced review (memory.js).
       Key points come from `cues` / `qa` (JSON attributes or properties) or are read from `source`.
   <kr-lantern world="ml">
       "Review" in the top bar: how many lessons are due, and the review session itself.
       With `href` (and `due`) it is only a link, for apps that already have their own review page.
   <kr-character name="hop" size="34">
       One path marker, on its own.

   Each renders into a shadow root and reads the shared tokens (design/tokens.css), so it follows
   the app's theme. Motion stops under prefers-reduced-motion. Element and file names are kept from
   the earlier system so no app markup changes.
   ========================================================================= */

import { CHARACTER_CSS, characterSvg, lanternSvg } from "./characters.js";
import { LANTERN_EVENT, dueOf, grade, light, read, summary, whenText } from "./memory.js";
import { ROADMAPS, roadmapById, tileSvg, worldOf } from "./roadmaps.js";

export { CAST, characterSvg, characterInner, lanternSvg, localOf } from "./characters.js";
export * as memory from "./memory.js";

export const REVIEW_OPEN_EVENT = "kr:review-open";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ARROW = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>';

const BASE_CSS = `
:host { font-family: var(--font, system-ui, sans-serif); color: var(--text, #f1eeff); }
:host([hidden]) { display: none !important; }
* { box-sizing: border-box; }
a { color: inherit; text-decoration: none; }
p { margin: 0; }
:focus-visible { outline: none; box-shadow: var(--ring, 0 0 0 3px #9d8cff59); border-radius: 8px; }
.kbtn { all: unset; box-sizing: border-box; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 38px; padding: 7px 16px; border-radius: 980px; font-size: 0.875rem; font-weight: 500; line-height: 1.25; color: var(--text, #f1eeff); background: var(--panel-2, #242347); border: 1px solid var(--line-2, #3d3b6c); box-shadow: 0 var(--lip, 3px) 0 var(--line-2, #3d3b6c); transition: transform 0.08s, box-shadow 0.08s, background 0.15s; }
.kbtn:hover { background: var(--panel-3, #302e5a); }
.kbtn:active { opacity: 0.8; }
.kbtn:focus-visible { box-shadow: 0 var(--lip, 3px) 0 var(--line-2, #3d3b6c), var(--ring, 0 0 0 3px #9d8cff59); border-radius: 980px; }
@media (pointer: coarse) { .kbtn { min-height: 44px; } }
.kbtn.primary { background: var(--accent, #9d8cff); border-color: var(--accent, #9d8cff); color: var(--on-accent, #14112e); box-shadow: 0 var(--lip, 3px) 0 var(--accent-deep, #6a58d6); }
.kbtn.primary:hover { filter: brightness(1.1); }
.kbtn.primary:active { box-shadow: 0 0 0 var(--accent-deep, #6a58d6); }
.kbtn.glow { background: var(--glow, #ffb938); border-color: var(--glow, #ffb938); color: var(--on-glow, #2a1c00); box-shadow: 0 var(--lip, 3px) 0 var(--glow-deep, #c98412); }
.kbtn.glow:active { box-shadow: 0 0 0 var(--glow-deep, #c98412); }
.kbtn.quiet { background: transparent; border-color: transparent; box-shadow: none; color: var(--text-2, #cbc6e8); }
.kbtn.quiet:hover { background: var(--panel-2, #242347); }
.eyebrow { margin: 0; color: var(--muted, #9a94bf); font-size: 0.7rem; font-weight: 650; letter-spacing: 0.1em; text-transform: uppercase; }
.krl { display: block; flex: none; overflow: visible; }
${CHARACTER_CSS}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; animation: none !important; } }
`;

const sheets = new Map();
function adopt(root, css) {
  try {
    if (!sheets.has(css)) {
      const s = new CSSStyleSheet();
      s.replaceSync(css);
      sheets.set(css, s);
    }
    root.adoptedStyleSheets = [sheets.get(css)];
  } catch {
    root.innerHTML = `<style>${css}</style>`; // older browsers
  }
}
/** Replace the shadow content, keeping a fallback <style> if adopt() had to use one. */
function paint(root, html) {
  const style = root.querySelector("style");
  root.innerHTML = html;
  if (style) root.prepend(style);
}
const asList = (v) => {
  try {
    if (typeof v === "string") v = JSON.parse(v);
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};
const jsonAttr = (el, name) => asList(el.getAttribute(name));
/** A property set before the element was defined hides the class setter: move it back through the setter. */
const adoptProp = (el, name) => { if (Object.hasOwn(el, name)) { const v = el[name]; delete el[name]; el[name] = v; } };

const Base = typeof HTMLElement === "undefined" ? class {} : HTMLElement;

/* ---------- <kr-character> ---------- */
class KrCharacter extends Base {
  static observedAttributes = ["name", "size"];
  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
    adopt(this.root, `:host { display: inline-block; line-height: 0; vertical-align: middle; }${BASE_CSS}`);
  }
  connectedCallback() { this.render(); }
  attributeChangedCallback() { if (this.isConnected) this.render(); }
  render() {
    paint(this.root, characterSvg(this.getAttribute("name") || "pip", { size: Number(this.getAttribute("size")) || 64, title: this.getAttribute("aria-label") || "" }));
  }
}

/* ---------- <kr-guide> ---------- */
const ANNOUNCE_KEY = "kr:announce:v1";
const announced = () => { try { return !!localStorage.getItem(ANNOUNCE_KEY); } catch { return false; } };
const NOTE_CSS = `
:host { display: block; }
.note { padding: 11px 15px; border-radius: var(--r-sm, 10px); border: 1px solid var(--line, #2b2a52); border-left: 3px solid var(--accent-line, #9d8cff55); background: var(--panel, #1b1a3a); color: var(--text-2, #cbc6e8); font-size: 0.92rem; line-height: 1.55; }
.note b.n { display: block; margin-bottom: 2px; color: var(--text, #f1eeff); font-size: 0.72rem; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; }
:host([tone="good"]) .note { border-left-color: var(--good, #3ddc84); background: color-mix(in srgb, var(--good, #3ddc84) 6%, var(--panel, #1b1a3a)); }
:host([tone="bad"]) .note { border-left-color: var(--bad, #ff6b6b); background: color-mix(in srgb, var(--bad, #ff6b6b) 6%, var(--panel, #1b1a3a)); }
:host([tone="glow"]) .note { border-left-color: var(--glow, #ffb938); background: color-mix(in srgb, var(--glow, #ffb938) 7%, var(--panel, #1b1a3a)); }
::slotted(a) { color: var(--accent-strong, #b9acff) !important; font-weight: 600; }
::slotted(p) { margin: 0; }
`;
class KrGuide extends Base {
  static observedAttributes = ["say", "label"];
  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
    adopt(this.root, BASE_CSS + NOTE_CSS);
    this.seen = () => { if (this.showing) try { localStorage.setItem(ANNOUNCE_KEY, "1"); } catch { /* private mode */ } };
  }
  connectedCallback() {
    this.render();
    window.addEventListener("pagehide", this.seen);
  }
  /** Leaving the first lesson is what counts as having read the note. */
  disconnectedCallback() {
    window.removeEventListener("pagehide", this.seen);
    this.seen();
  }
  attributeChangedCallback() { if (this.isConnected) this.render(); }
  render() {
    const label = this.getAttribute("label");
    if (!this.classList.contains("kr-announce")) {
      paint(this.root, `<div class="note" part="guide bubble">${label ? `<b class="n">${esc(label)}</b>` : ""}<slot>${esc(this.getAttribute("say"))}</slot></div>`);
      return;
    }
    // The same sentence above every lesson stops being read. Say it once, on the first lesson only.
    if (!this.showing && announced()) { this.hidden = true; paint(this.root, ""); return; }
    this.showing = true;
    paint(this.root, `<div class="note" part="guide bubble"><b class="n">How lessons work here</b>Read so that you could explain it. Every lesson ends by asking you to recall it from memory, and its key points stay hidden until you have answered. What you recall is saved for spaced review.</div>`);
  }
}

/* ---------- <kr-world> ---------- */
const WORLD_CSS = `
:host { display: block; --world: #ffb938; }
.map { border-radius: var(--r-lg, 20px); border: 1px solid var(--line, #2b2a52); background: var(--bg-2, #151430); overflow: hidden; }
.top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px 28px; padding: 22px 24px 18px; border-bottom: 1px solid var(--line, #2b2a52); }
.top h2 { margin: 2px 0 4px; font-family: var(--display, inherit); font-size: 1.45rem; font-weight: 600; letter-spacing: -0.015em; line-height: 1.15; color: var(--text, #f1eeff); }
.top .count { color: var(--muted, #9a94bf); font-size: 0.86rem; font-variant-numeric: tabular-nums; }
.top .count b { color: var(--glow-strong, #ffd27a); font-weight: 650; }
.next { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; max-width: 560px; color: var(--text-2, #cbc6e8); font-size: 0.92rem; line-height: 1.5; }
.next p { flex: 1 1 220px; }
.next p b { color: var(--text, #f1eeff); }
.next a.kbtn { max-width: 100%; }
.next a.kbtn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.next a.more { color: var(--accent-strong, #b9acff); font-weight: 600; font-size: 0.86rem; border-radius: 6px; }
.next a.more:hover { text-decoration: underline; text-underline-offset: 3px; }
.can { display: flex; flex-wrap: wrap; gap: 8px 28px; padding: 14px 24px; border-bottom: 1px solid var(--line, #2b2a52); }
.can .eyebrow { flex: none; padding-top: 3px; }
.can ul { flex: 1 1 520px; margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 6px 24px; color: var(--text-2, #cbc6e8); font-size: 0.88rem; line-height: 1.45; }
.can li { padding-left: 14px; position: relative; }
.can li::before { content: ""; position: absolute; left: 0; top: 0.62em; width: 5px; height: 5px; border-radius: 50%; background: var(--accent, #9d8cff); }
ol { list-style: none; margin: 0; padding: 16px; display: grid; grid-template-columns: repeat(auto-fill, minmax(212px, 1fr)); gap: 10px; }
.stop { display: grid; grid-template-columns: 30px minmax(0, 1fr); gap: 10px 12px; align-items: center; height: 100%; padding: 12px 14px; border-radius: var(--r, 14px); border: 1px solid var(--line, #2b2a52); background: var(--panel, #1b1a3a); transition: border-color 0.15s, background 0.15s; }
.stop:hover { border-color: var(--line-3, #55528a); background: var(--panel-2, #242347); }
.stop.here { border-color: var(--accent, #9d8cff); box-shadow: inset 0 0 0 1px var(--accent-line, #9d8cff55); }
.num { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 8px; background: var(--panel-3, #302e5a); color: var(--text-2, #cbc6e8); font-family: var(--mono, ui-monospace, monospace); font-size: 0.76rem; font-weight: 600; font-variant-numeric: tabular-nums; }
.stop.here .num { background: var(--accent, #9d8cff); color: var(--on-accent, #14112e); }
.stop.done .num { background: var(--glow-soft, #ffb9381f); color: var(--glow-strong, #ffd27a); box-shadow: inset 0 0 0 1px var(--glow-line, #ffb93859); }
.label b { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; color: var(--text, #f1eeff); font-size: 0.88rem; font-weight: 600; line-height: 1.3; }
.label small { display: block; margin-top: 2px; color: var(--muted, #9a94bf); font-size: 0.76rem; font-variant-numeric: tabular-nums; }
.bar { grid-column: 1 / -1; display: block; height: 3px; border-radius: 99px; background: var(--panel-3, #302e5a); overflow: hidden; }
.bar > span { display: block; height: 100%; border-radius: 99px; background: var(--glow, #ffb938); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@media (max-width: 560px) { .can { padding: 12px 16px; } .top { padding: 18px 16px 14px; } .top h2 { font-size: 1.25rem; } ol { padding: 12px; grid-template-columns: 1fr; } }
`;
class KrWorld extends Base {
  static observedAttributes = ["current", "here", "places", "resume-href", "resume-label"];
  #places = [];
  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
    adopt(this.root, BASE_CSS + WORLD_CSS);
    this.refresh = () => this.isConnected && this.render();
  }
  get places() { return this.#places; }
  set places(v) { this.#places = asList(v) ?? []; if (this.isConnected) this.render(); }
  connectedCallback() {
    adoptProp(this, "places");
    this.render();
    window.addEventListener(LANTERN_EVENT, this.refresh);
  }
  disconnectedCallback() { window.removeEventListener(LANTERN_EVENT, this.refresh); }
  attributeChangedCallback(name) {
    if (!this.isConnected) return;
    if (name === "places") this.#places = jsonAttr(this, "places") ?? this.#places;
    this.render();
  }
  render() {
    const id = this.getAttribute("current");
    const road = roadmapById(id);
    const places = this.#places.length ? this.#places : (jsonAttr(this, "places") ?? []);
    this.#places = places;
    this.style.setProperty("--world", worldOf(id).hue);
    const count = (p) => { const total = Math.max(1, Number(p.total ?? 1)); return [Math.min(total, Math.max(0, Number(p.done ?? 0))), total]; };
    const wanted = this.getAttribute("here");
    let here = places.findIndex((p) => String(p.id) === wanted);
    if (here < 0) here = places.findIndex((p) => count(p)[0] < count(p)[1]);
    if (here < 0) here = places.length - 1;
    const mem = summary(read(), Date.now(), id);
    const done = places.reduce((n, p) => n + count(p)[0], 0), total = places.reduce((n, p) => n + count(p)[1], 0);
    const allDone = total > 0 && done >= total;
    const href = this.getAttribute("resume-href"), label = this.getAttribute("resume-label");
    const go = (cls) => (href ? `<a class="${cls}" href="${esc(href)}"><span>${esc(label || "Open the next lesson")}</span>${cls === "more" ? "" : ARROW}</a>` : "");

    let next;
    if (mem.due > 0) next = `<p><b>${mem.due} ${mem.due === 1 ? "review is" : "reviews are"} due.</b> A minute of recall now saves re-reading later.</p><button class="kbtn glow relight" type="button">Review now</button>${go("more")}`;
    else if (allDone) next = `<p><b>Path complete.</b> ${mem.total ? "Reviews come due one at a time; the Review button shows when." : "Every section stays open if you want to go back."}</p>`;
    else if (href) next = `<p><b>${done > 0 ? "Next up" : "Start here"}</b></p>${go("kbtn primary")}`;
    else next = `<p>Pick any section. Nothing is locked.</p>`;

    const stops = places.map((p, i) => {
      const [d, t] = count(p);
      const state = d >= t ? "done" : d > 0 ? "part" : "new";
      const status = state === "done" ? "finished" : t > 1 ? `${d} of ${t} done` : state === "part" ? "started" : "not started";
      return `<li><a class="stop ${state}${i === here ? " here" : ""}" href="${esc(p.href || "#")}"${i === here ? ' aria-current="step"' : ""}>
        <span class="num">${state === "done" ? CHECK : esc(String(p.num ?? i + 1).padStart(2, "0"))}</span>
        <span class="label"><b>${esc(p.title)}</b><small>${t > 1 ? `${d}/${t}` : ""}${t > 1 && p.sub ? " · " : ""}${esc(p.sub ?? "")}</small><span class="sr">, ${status}${i === here ? ", you are here" : ""}</span></span>
        <span class="bar"><span style="width:${Math.round((d / t) * 100)}%"></span></span>
      </a></li>`;
    });

    paint(
      this.root,
      `<nav class="map" aria-label="${esc(road?.name ?? "Path")} sections">
        <div class="top">
          <div><p class="eyebrow">${esc(road?.name ?? "Path")}</p><h2>Your path</h2>
            <p class="count">${done} of ${total} ${total === 1 ? "lesson" : "lessons"} done${mem.total ? ` · <b>${mem.lit}</b> of ${mem.total} retained` : ""}</p></div>
          <div class="next">${next}</div>
        </div>${road?.outcomes?.length ? `<div class="can"><p class="eyebrow">By the end you can</p><ul>${road.outcomes.map((o) => `<li>${esc(o)}</li>`).join("")}</ul></div>` : ""}
        <ol>${stops.join("")}</ol>
      </nav>`,
    );
    this.root.querySelector(".relight")?.addEventListener("click", () => window.dispatchEvent(new CustomEvent(REVIEW_OPEN_EVENT, { detail: { world: id } })));
  }
}

/* ---------- key points from a lesson ---------- */
const SUMMARY_H = /^(key takeaways?|takeaways?|revise in 60 seconds|summary|recap|in short|tl;?dr|what to remember|things to remember|remember)\b/i;
const SKIP_H = /^(check yourself|practice|try it|exercises?|quiz|quick check|next|what'?s next|sources?|references?|further reading|in everyday life|go deeper|resources|key takeaways?|summary|recap|revise in 60 seconds|wrong vs right)\b/i;
const tidy = (s) => String(s ?? "").replace(/\s+/g, " ").replace(/^[\d.)\s]+(?=\D)/, "").trim();

/** { cues, qa } read from rendered lesson HTML: its own Q&A blocks and takeaways first, its headings last. */
export function cuesFromElement(el) {
  if (!el) return { cues: [], qa: [] };
  const qa = [...el.querySelectorAll("details")]
    .map((d) => {
      const q = tidy(d.querySelector("summary")?.textContent);
      const copy = d.cloneNode(true);
      copy.querySelector("summary")?.remove();
      return [q, tidy(copy.textContent)];
    })
    .filter(([q, a]) => q.length > 12 && a.length > 3 && !/^(answer|solution|hint|show|reveal)\b/i.test(q));
  const heads = [...el.querySelectorAll("h2, h3")];
  let cues = [];
  const sum = heads.find((h) => SUMMARY_H.test(tidy(h.textContent)));
  if (sum) {
    for (let n = sum.nextElementSibling; n && !/^H[1-3]$/.test(n.tagName); n = n.nextElementSibling) cues.push(...[...n.querySelectorAll("li")].map((li) => tidy(li.textContent)));
  }
  if (cues.length < 2) cues = heads.filter((h) => h.tagName === "H2").map((h) => tidy(h.textContent)).filter((t) => t && !SKIP_H.test(t));
  return { cues: cues.slice(0, 6), qa: qa.slice(0, 3) };
}

/** The same, from lesson Markdown, for apps that do not have the lesson in the DOM when the card shows. */
export function cuesFromMarkdown(md) {
  const text = String(md ?? "").replace(/```[\s\S]*?```/g, "");
  const plain = (s) => tidy(s.replace(/<[^>]+>/g, " ").replace(/[*_`#>]|\[([^\]]+)\]\([^)]*\)/g, (m, t) => t ?? ""));
  const qa = [...text.matchAll(/<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)]
    .map((m) => [plain(m[1]), plain(m[2])])
    .filter(([q, a]) => q.length > 12 && a.length > 3 && !/^(answer|solution|hint|show|reveal)\b/i.test(q));
  const lines = text.split(/\r?\n/);
  let cues = [];
  const at = lines.findIndex((l) => /^#{2,3}\s/.test(l) && SUMMARY_H.test(plain(l)));
  if (at >= 0) for (let i = at + 1; i < lines.length && !/^#{1,3}\s/.test(lines[i]); i++) if (/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) cues.push(plain(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, "")));
  if (cues.length < 2) cues = lines.filter((l) => /^##\s/.test(l)).map(plain).filter((t) => t && !SKIP_H.test(t));
  return { cues: cues.slice(0, 6), qa: qa.slice(0, 3) };
}

/* ---------- <kr-recall> ---------- */
const CARD_CSS = `
:host { display: block; }
.card { border-radius: var(--r-lg, 20px); border: 1px solid var(--glow-line, #ffb93859); background: var(--panel, #1b1a3a); padding: 22px 24px 24px; }
.lead { margin: 0 0 14px; color: var(--text-2, #cbc6e8); font-size: 0.92rem; line-height: 1.55; }
.lead b { display: block; margin-bottom: 2px; color: var(--text, #f1eeff); font-family: var(--display, inherit); font-size: 1.12rem; font-weight: 600; letter-spacing: -0.01em; }
h3 { margin: 0 0 6px; font-family: var(--display, inherit); font-size: 1.2rem; font-weight: 600; letter-spacing: -0.01em; color: var(--text, #f1eeff); }
.q { margin: 0 0 12px; color: var(--text, #f1eeff); font-size: 1rem; line-height: 1.5; font-weight: 550; }
.hint { color: var(--muted, #9a94bf); font-size: 0.82rem; line-height: 1.5; }
textarea { display: block; width: 100%; min-height: 84px; margin: 10px 0 6px; padding: 10px 12px; resize: vertical; font: inherit; font-size: 0.92rem; line-height: 1.5; color: var(--text, #f1eeff); background: var(--bg-2, #151430); border: 1px solid var(--line-2, #3d3b6c); border-radius: var(--r, 14px); }
textarea:focus { outline: none; border-color: var(--accent, #9d8cff); box-shadow: var(--ring, 0 0 0 3px #9d8cff59); }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 14px; }
.row .hint { flex: 1 1 180px; }
ul.cues { margin: 10px 0 0; padding: 0; list-style: none; display: grid; gap: 8px; }
ul.cues li { display: grid; grid-template-columns: 20px 1fr; gap: 8px; align-items: start; padding: 9px 12px; border-radius: var(--r-sm, 10px); background: var(--bg-2, #151430); border: 1px solid var(--line, #2b2a52); color: var(--text-2, #cbc6e8); font-size: 0.9rem; line-height: 1.45; }
ul.cues li::before { content: ""; width: 8px; height: 8px; margin: 6px 0 0 4px; border-radius: 50%; background: var(--glow, #ffb938); }
.mine { margin: 10px 0 0; padding: 9px 12px; border-left: 3px solid var(--accent-line, #9d8cff55); color: var(--text-2, #cbc6e8); font-size: 0.9rem; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.ans { margin: 10px 0 0; padding: 11px 14px; border-radius: var(--r-sm, 10px); background: var(--bg-2, #151430); border: 1px solid var(--line, #2b2a52); color: var(--text-2, #cbc6e8); font-size: 0.92rem; line-height: 1.55; }
.lit { display: flex; align-items: center; gap: 12px; }
.lit p { color: var(--text-2, #cbc6e8); font-size: 0.92rem; line-height: 1.5; }
.lit b { color: var(--glow-strong, #ffd27a); }
.lit .again { all: unset; cursor: pointer; margin-left: auto; color: var(--muted, #9a94bf); font-size: 0.82rem; font-weight: 600; border-radius: 6px; white-space: nowrap; }
.lit .again:hover { color: var(--text, #f1eeff); }
@media (max-width: 560px) { .card { padding: 16px; } .lit { flex-wrap: wrap; } }
`;
class KrRecall extends Base {
  static observedAttributes = ["lesson-id", "title", "world"];
  cues = null;
  qa = null;
  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
    adopt(this.root, BASE_CSS + CARD_CSS);
    this.state = "ask";
  }
  connectedCallback() { this.reset(); }
  attributeChangedCallback(name, a, b) { if (this.isConnected && a !== b && name === "lesson-id") this.reset(); }
  get key() { return `${this.getAttribute("world") || "x"}:${this.getAttribute("lesson-id") || ""}`; }
  reset() {
    const item = read()[this.key];
    this.state = item && item.due > Date.now() ? "lit" : "ask";
    this.item = item ?? null;
    this.mine = "";
    this.render();
  }
  material() {
    const sel = this.getAttribute("source");
    const src = sel ? (this.closest(sel) ?? document.querySelector(sel)) : (this.closest("article, main") ?? this.parentElement);
    const found = cuesFromElement(src);
    return { cues: asList(this.cues) ?? jsonAttr(this, "cues") ?? found.cues, qa: asList(this.qa) ?? jsonAttr(this, "qa") ?? found.qa };
  }
  finish(ok) {
    const m = this.material();
    this.item = light(this.key, { world: this.getAttribute("world") || "", title: this.getAttribute("title") || document.title, href: this.getAttribute("href") || location.href, cues: m.cues, qa: m.qa }, ok, this.sure);
    this.ok = ok;
    this.state = "done";
    this.render();
    this.dispatchEvent(new CustomEvent("kr-recalled", { bubbles: true, composed: true, detail: { ok, sure: this.sure, id: this.getAttribute("lesson-id") } }));
  }
  render() {
    const title = this.getAttribute("title") || "this lesson";
    const head = (text) => `<p class="lead">${text}</p>`;
    let html;
    if (this.state === "lit") {
      html = `<div class="lit">${lanternSvg(1, 34)}<p><b>Saved for review.</b> Next recall ${whenText(this.item.due, Date.now())}.</p><button class="again" type="button">Recall it now</button></div>`;
    } else if (this.state === "ask") {
      html =
        head(`<b>Before you go: recall it.</b> Don't scroll back up. Re-reading feels like knowing; pulling it out of memory is what makes it stay.`) +
        `<p class="q">In your own words: what is <i>${esc(title)}</i> about, and why does it matter?</p>
        <label class="hint" for="mine">Type it, or say it out loud. Nobody checks this but you.</label>
        <textarea id="mine" placeholder="Explain it as you would to a colleague who missed this lesson…"></textarea>
        <div class="row"><span class="hint">How sure are you that you have it?</span><button class="kbtn" type="button" data-sure="0">Not sure, show me</button><button class="kbtn primary" type="button" data-sure="1">Sure, show me</button></div>`;
    } else if (this.state === "reveal") {
      const { cues } = this.material();
      html =
        head(`<b>Now compare.</b> These are the lesson's key points. Grade yourself honestly: a miss only brings the lesson back sooner.`) +
        (this.mine ? `<p class="hint">You said</p><p class="mine">${esc(this.mine)}</p>` : "") +
        (cues.length ? `<ul class="cues">${cues.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : `<p class="hint">Scroll back through the lesson and check what you said against it.</p>`) +
        `<div class="row"><span class="hint">Did you have the main points?</span><button class="kbtn" type="button" data-ok="0">I missed some</button><button class="kbtn glow" type="button" data-ok="1">${CHECK} I had it</button></div>`;
    } else {
      const when = whenText(this.item.due, Date.now());
      const text = this.ok
        ? this.sure
          ? `<b>Saved for review.</b> You knew it, and you knew that you knew it. Next recall ${when}, just before it starts to fade.`
          : `<b>Saved for review.</b> You had it without being sure, so trust yourself a little more. Next recall ${when}.`
        : this.sure
          ? `<b>Saved, as a confident miss.</b> Being sure and wrong is the most useful miss there is: you now know exactly what to fix. Next recall ${when}.`
          : `<b>Saved, due again soon.</b> Skim the points you missed once more. Next recall ${when}.`;
      html = head(text);
    }
    paint(this.root, `<section class="card" aria-label="Recall this lesson">${html}</section>`);
    if (this.state === "lit") this.root.querySelector(".again").addEventListener("click", () => { this.state = "ask"; this.render(); });
    this.root.querySelectorAll("[data-sure]").forEach((b) => b.addEventListener("click", () => {
      this.sure = b.dataset.sure === "1";
      this.mine = this.root.querySelector("textarea")?.value.trim() ?? "";
      this.state = "reveal";
      this.render();
      this.root.querySelector("[data-ok]")?.focus({ preventScroll: true });
    }));
    this.root.querySelectorAll("[data-ok]").forEach((b) => b.addEventListener("click", () => this.finish(b.dataset.ok === "1")));
  }
}

/* ---------- <kr-lantern> ---------- */
const LANTERN_CSS = `
:host { display: inline-flex; position: relative; flex: none; }
.btn { all: unset; box-sizing: border-box; cursor: pointer; position: relative; display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 10px 0 8px; border-radius: var(--r-sm, 10px); color: var(--muted, #9a94bf); font-size: 0.9rem; font-weight: 500; white-space: nowrap; transition: color 0.15s, background 0.15s; }
.btn:hover, .btn[aria-expanded="true"] { color: var(--text, #f1eeff); background: var(--panel, #1b1a3a); }
.btn:focus-visible { box-shadow: var(--ring, 0 0 0 3px #9d8cff59); }
.btn .krl { color: currentColor; }
.btn.due { color: var(--glow-strong, #ffd27a); }
.badge { min-width: 18px; height: 18px; padding: 0 5px; display: inline-grid; place-items: center; border-radius: 99px; background: var(--glow, #ffb938); color: var(--on-glow, #2a1c00); font-size: 0.7rem; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; }
:host([label="none"]) .label { display: none; }
@media (max-width: 1180px) { .label { display: none; } }
@media (pointer: coarse) { .btn { height: 40px; min-width: 40px; justify-content: center; } }
.panel { position: fixed; inset: auto; margin: 0; padding: 0; width: min(420px, calc(100vw - 24px)); max-height: min(640px, calc(100vh - 76px)); overflow: auto; overscroll-behavior: contain; border: 1px solid var(--line-2, #3d3b6c); border-radius: var(--r-lg, 20px); background: var(--bg-2, #151430); color: var(--text, #f1eeff); box-shadow: var(--shadow-lg, 0 24px 60px #05041499); z-index: 1000; }
.panel:not([popover]) { display: none; }
.panel:not([popover]).open { display: block; }
.top { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--line, #2b2a52); background: var(--panel, #1b1a3a); }
.top b { display: block; font-family: var(--display, inherit); font-size: 1.05rem; }
.top small { display: block; color: var(--muted, #9a94bf); font-size: 0.78rem; }
.top small i { font-style: normal; color: var(--glow-strong, #ffd27a); font-weight: 650; }
.body { padding: 16px; }
.from { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; color: var(--muted, #9a94bf); font-size: 0.78rem; }
.from .tile { border-radius: 7px; flex: none; }
.from .tile .f { fill: var(--bg, #fff); stroke: none; }
.from .of { margin-left: auto; font-variant-numeric: tabular-nums; }
.empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 14px 8px 8px; text-align: center; color: var(--text-2, #cbc6e8); font-size: 0.92rem; line-height: 1.5; }
.empty b { color: var(--text, #f1eeff); font-family: var(--display, inherit); font-size: 1.1rem; }
.open { display: inline-flex; align-items: center; gap: 4px; margin-top: 10px; color: var(--accent-strong, #b9acff); font-size: 0.84rem; font-weight: 600; border-radius: 6px; }
.open:hover { text-decoration: underline; text-underline-offset: 3px; }
`;
class KrLantern extends Base {
  static observedAttributes = ["world", "due", "href"];
  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
    adopt(this.root, BASE_CSS + CARD_CSS.replace(":host { display: block; }", "") + LANTERN_CSS);
    this.sync = () => this.isConnected && this.paintButton();
    this.openFor = () => this.open();
    this.place = this.place.bind(this);
    this.onOutside = (e) => { if (!e.composedPath().includes(this)) this.close(); };
    this.onKey = (e) => { if (e.key === "Escape") this.close(true); };
  }
  connectedCallback() {
    this.render();
    window.addEventListener(LANTERN_EVENT, this.sync);
    window.addEventListener(REVIEW_OPEN_EVENT, this.openFor);
    window.addEventListener("resize", this.place);
  }
  disconnectedCallback() {
    window.removeEventListener(LANTERN_EVENT, this.sync);
    window.removeEventListener(REVIEW_OPEN_EVENT, this.openFor);
    window.removeEventListener("resize", this.place);
    this.close();
  }
  attributeChangedCallback() { if (this.isConnected) this.render(); }
  /** With `href` the app runs its own review page; we only show its count. */
  get external() { return this.hasAttribute("href"); }
  counts() {
    if (this.external) return { due: Math.max(0, Number(this.getAttribute("due")) || 0), lit: 0, total: 0, next: null };
    return summary(read(), Date.now());
  }
  render() {
    const pop = !this.external && "popover" in HTMLElement.prototype;
    this.pop = pop;
    const tag = this.external ? "a" : "button";
    paint(
      this.root,
      `<${tag} class="btn" part="button" ${this.external ? `href="${esc(this.getAttribute("href"))}"` : `type="button" aria-expanded="false" aria-controls="kr-lp" ${pop ? 'popovertarget="kr-lp"' : ""}`}></${tag}>` +
        (this.external ? "" : `<div class="panel" id="kr-lp" role="dialog" aria-label="Review" ${pop ? 'popover="auto"' : ""}></div>`),
    );
    this.btn = this.root.querySelector(".btn");
    this.panel = this.root.querySelector(".panel");
    this.paintButton();
    if (!this.panel) return;
    if (pop) {
      this.panel.addEventListener("beforetoggle", (e) => { if (e.newState === "open") { this.start(); this.place(true); } });
      this.panel.addEventListener("toggle", (e) => this.btn.setAttribute("aria-expanded", String(e.newState === "open")));
    } else {
      this.btn.addEventListener("click", () => (this.isOpen() ? this.close(true) : this.open()));
    }
  }
  paintButton() {
    if (!this.btn) return;
    const c = this.counts();
    this.btn.className = `btn${c.due ? " due" : ""}`;
    this.btn.title = c.due ? `${c.due} ${c.due === 1 ? "review is" : "reviews are"} due` : "Review: lessons you have recalled, and when each comes back";
    this.btn.setAttribute("aria-label", c.due ? `Review: ${c.due} due` : "Review");
    this.btn.innerHTML = `${lanternSvg(c.due ? 0.5 : c.total ? 1 : 0, 20)}<span class="label" part="label">Review</span>${c.due ? `<span class="badge">${c.due > 99 ? "99+" : c.due}</span>` : ""}`;
  }
  isOpen() { return this.pop ? this.panel?.matches(":popover-open") : this.panel?.classList.contains("open"); }
  open() {
    if (this.external) { location.href = this.btn.href; return; }
    if (this.isOpen()) return;
    if (this.pop) { this.panel.showPopover(); return; }
    this.start();
    this.panel.classList.add("open");
    this.place(true);
    this.btn.setAttribute("aria-expanded", "true");
    document.addEventListener("keydown", this.onKey);
    document.addEventListener("pointerdown", this.onOutside, true);
  }
  close(refocus = false) {
    if (!this.panel || this.pop) return;
    this.panel.classList.remove("open");
    this.btn?.setAttribute("aria-expanded", "false");
    document.removeEventListener("keydown", this.onKey);
    document.removeEventListener("pointerdown", this.onOutside, true);
    if (refocus) this.btn?.focus();
  }
  place(force = false) {
    if (!this.panel || !(force === true || this.isOpen())) return;
    const b = this.btn.getBoundingClientRect(), vw = document.documentElement.clientWidth, w = Math.min(420, vw - 24);
    const left = b.left + b.width / 2 > vw / 2 ? b.right - w : b.left;
    this.panel.style.left = `${Math.max(12, Math.min(left, vw - w - 12))}px`;
    this.panel.style.top = `${Math.round(b.bottom + 8)}px`;
  }
  /** A session is the lessons due right now, mixed across paths, capped so it stays a few minutes. */
  start() {
    this.queue = dueOf(read(), Date.now());
    this.at = 0;
    this.phase = "ask";
    this.results = [];
    this.fill();
  }
  fill() {
    const c = summary(read(), Date.now());
    const top = `<div class="top">${lanternSvg(c.due ? 0.5 : c.total ? 1 : 0, 30)}<span><b>Review</b><small>${c.total ? `<i>${c.lit}</i> retained · ${c.due} due` : "Lessons you have recalled from memory"}</small></span></div>`;
    const item = this.queue[this.at];
    let body;
    if (!item) {
      const did = this.results.length, good = this.results.filter(Boolean).length;
      body = !c.total
        ? `<div class="empty">${lanternSvg(0, 44)}<b>Nothing to review yet</b><p>Finish a lesson and recall it at the end. It is saved here and comes back just before you would forget it.</p></div>`
        : did
          ? `<div class="empty">${lanternSvg(1, 44)}<b>${good === did ? "All recalled" : `${good} of ${did} recalled`}</b><p>${good === did ? "Every one came back." : "The ones you missed come back sooner. That is the schedule working."}${c.due ? ` ${c.due} more ${c.due === 1 ? "is" : "are"} due when you want ${c.due === 1 ? "it" : "them"}.` : c.next ? ` The next review is ${whenText(c.next, Date.now())}.` : ""}</p>${c.due ? '<button class="kbtn primary" type="button" data-more>Keep going</button>' : ""}</div>`
          : `<div class="empty">${lanternSvg(1, 44)}<b>Nothing due</b><p>${c.next ? `The next review is ${whenText(c.next, Date.now())}.` : "Nothing is scheduled yet."}</p></div>`;
    } else {
      const road = roadmapById(item.w);
      const pair = item.q?.length ? item.q[(item.n ?? 0) % item.q.length] : null;
      const from = `<div class="from">${road ? tileSvg(road.id, 20) : ""}<span>${esc(road?.name ?? "")}${road ? " · " : ""}${esc(item.t)}</span><span class="of">${this.at + 1} of ${this.queue.length}</span></div>`;
      if (this.phase === "ask") {
        body = from +
          `<p class="q">${pair ? esc(pair[0]) : `What do you remember about <i>${esc(item.t)}</i>? Name its main ideas before you look.`}</p>
          <p class="hint">Answer in your head or out loud first. Then say how sure you are.</p>
          <div class="row"><button class="kbtn" type="button" data-sure="0">Not sure, show me</button><button class="kbtn primary" type="button" data-sure="1">Sure, show me</button></div>`;
      } else {
        body = from +
          `<p class="q">${pair ? esc(pair[0]) : `<i>${esc(item.t)}</i>`}</p>` +
          (pair ? `<p class="ans">${esc(pair[1])}</p>` : item.c?.length ? `<ul class="cues">${item.c.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p class="hint">Open the lesson and check yourself against it.</p>`) +
          (item.h ? `<a class="open" href="${esc(item.h)}">Open the lesson ${ARROW}</a>` : "") +
          `<div class="row"><span class="hint">Did you have it?</span><button class="kbtn" type="button" data-ok="0">I missed it</button><button class="kbtn glow" type="button" data-ok="1">${CHECK} I had it</button></div>`;
      }
    }
    this.panel.innerHTML = `${top}<div class="body">${body}</div>`;
    this.panel.querySelectorAll("[data-sure]").forEach((b) => b.addEventListener("click", () => { this.sure = b.dataset.sure === "1"; this.phase = "show"; this.fill(); this.panel.querySelector("[data-ok]")?.focus({ preventScroll: true }); }));
    this.panel.querySelectorAll("[data-ok]").forEach((b) => b.addEventListener("click", () => {
      const ok = b.dataset.ok === "1";
      grade(item.id, ok, this.sure);
      this.results.push(ok);
      this.at += 1;
      this.phase = "ask";
      this.fill();
      this.panel.querySelector("button")?.focus({ preventScroll: true });
    }));
    this.panel.querySelector("[data-more]")?.addEventListener("click", () => this.start());
  }
}

/* ---------- <kr-desktop-only> ---------- */
const WIDE_CSS = `
:host { display: contents; }
dialog { box-sizing: border-box; width: min(430px, calc(100vw - 28px)); max-height: calc(100dvh - 28px); margin: auto; padding: 20px; overflow: auto; border-radius: var(--r-lg, 20px); border: 1px solid var(--line-2, #3d3b6c); background: var(--panel, #1b1a3a); color: var(--text, #f1eeff); box-shadow: var(--shadow, 0 18px 50px rgba(0,0,0,.45)); font-family: var(--font, system-ui, sans-serif); }
dialog::backdrop { background: color-mix(in srgb, var(--bg, #100f24) 90%, transparent); backdrop-filter: blur(6px); }
h2 { margin: 0 0 6px; font-family: var(--display, inherit); font-size: 1.3rem; font-weight: 600; letter-spacing: -0.01em; line-height: 1.2; }
p { margin: 0 0 16px; color: var(--text-2, #cbc6e8); font-size: 0.94rem; line-height: 1.55; }
.row { display: flex; flex-wrap: wrap; gap: 10px; }
.row > * { flex: 1 1 150px; text-align: center; }
a.kbtn { text-decoration: none; }
`;
/**
 * A page section that needs a wide screen (a canvas, panes side by side). Below `min` pixels it opens a
 * dialog that says so, with a way back and a way to carry on anyway. It never blocks a wide screen.
 */
class KrDesktopOnly extends Base {
  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
    adopt(this.root, BASE_CSS + WIDE_CSS);
    this.check = this.check.bind(this);
  }
  connectedCallback() {
    this.leaving = false;
    this.mq = matchMedia(`(max-width: ${(Number(this.getAttribute("min")) || 900) - 1}px)`);
    this.mq.addEventListener("change", this.check);
    const what = this.getAttribute("what") || "This section";
    const back = this.getAttribute("back-href");
    paint(
      this.root,
      `<dialog aria-labelledby="t"><h2 id="t">${esc(what)} needs a bigger screen</h2>` +
        `<p>It is built for a wide window and a mouse: panels side by side and things to drag. Open this page on a laptop or desktop. The lessons and simulations work fine on this screen.</p>` +
        `<div class="row">${back ? `<a class="kbtn primary" href="${esc(back)}">${esc(this.getAttribute("back-label") || "Back to the lessons")}</a>` : ""}<button class="kbtn" type="button">Show it anyway</button></div></dialog>`,
    );
    const d = this.root.querySelector("dialog");
    d.querySelector("button").addEventListener("click", () => d.close());
    // closed by the learner (button or Esc) while the screen is still small: do not ask again this session
    d.addEventListener("close", () => { if (!this.leaving && this.mq.matches) try { sessionStorage.setItem(this.key, "1"); } catch { /* private mode */ } });
    this.check();
  }
  disconnectedCallback() {
    this.leaving = true;
    this.mq?.removeEventListener("change", this.check);
    this.root.querySelector("dialog")?.close();
  }
  get key() { return `kr:wide:${location.pathname}:${this.getAttribute("what") || ""}`; }
  check() {
    const d = this.root.querySelector("dialog");
    if (!d) return;
    let dismissed = false;
    try { dismissed = !!sessionStorage.getItem(this.key); } catch { /* private mode */ }
    const want = this.mq.matches && !dismissed;
    if (want && !d.open) d.showModal();
    else if (!want && d.open) d.close();
  }
}

if (typeof window !== "undefined" && window.customElements) {
  for (const [tag, cls] of [["kr-character", KrCharacter], ["kr-guide", KrGuide], ["kr-world", KrWorld], ["kr-recall", KrRecall], ["kr-lantern", KrLantern], ["kr-desktop-only", KrDesktopOnly]]) {
    if (!customElements.get(tag)) customElements.define(tag, cls);
  }
}

export { ROADMAPS, worldOf };
