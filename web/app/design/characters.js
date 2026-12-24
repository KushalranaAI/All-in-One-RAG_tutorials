/* =========================================================================
   Kuna Learn design system - markers and the memory mark.

   A marker is the thing that moves through a path's diagrams: a packet on a wire, a token in a
   sequence, an order ticket in a pipeline. It is a flat shape with one fill and no face, so it reads
   as part of the diagram and holds at 18 px. One marker per path; `pip` is the neutral dot.

   characterSvg(name, { size, title })   a complete <svg> string
   characterInner(name)                  the drawing only, in a 120 x 120 box, for nesting inside
                                         another <svg> (a packet moving along an edge)
   lanternSvg(level, size)               the memory mark: 0 not learned, 0.5 review due, 1 retained
   CHARACTER_CSS                         the glow on a retained mark; include once per shadow root

   The file and function names are kept from the earlier system so no app import changes.
   Framework-free and DOM-free: these are string builders, safe to call during server rendering.
   ========================================================================= */

export const INK = "#1d1d1f";

/** marker id -> the path it belongs to (null = every path) and its two flat colours. */
export const CAST = Object.freeze({
  pip: { name: "Marker", world: null, fill: "#2997ff", shade: "#0071e3" },
  boxy: { name: "Object", world: "oop", fill: "#2997ff", shade: "#0071e3" },
  kit: { name: "Script", world: "python", fill: "#2997ff", shade: "#0071e3" },
  dot: { name: "Data point", world: "ml", fill: "#2997ff", shade: "#0071e3" },
  tok: { name: "Token", world: "llm", fill: "#2997ff", shade: "#0071e3" },
  fetch: { name: "Retrieved chunk", world: "rag", fill: "#2997ff", shade: "#0071e3" },
  relay: { name: "Agent step", world: "ai", fill: "#2997ff", shade: "#0071e3" },
  hop: { name: "Packet", world: "system", fill: "#2997ff", shade: "#0071e3" },
  req: { name: "Request", world: "backend", fill: "#2997ff", shade: "#0071e3" },
  tick: { name: "Order ticket", world: "dataeng", fill: "#2997ff", shade: "#0071e3" },
});

/** Kept so old `mood` attributes still type-check; markers have no moods. */
export const MOODS = Object.freeze(["idle", "happy", "think", "oops", "sleep"]);

/** The marker of a path id; the neutral dot when the path has none. */
export const localOf = (world) => Object.keys(CAST).find((k) => CAST[k].world === world) ?? "pip";

const SHAPES = {
  pip: (c) => `<circle cx="60" cy="60" r="34" fill="${c.fill}"/>`,
  boxy: (c) => `<rect x="20" y="24" width="80" height="80" rx="16" fill="${c.fill}"/><path d="M20 52h80" stroke="${c.shade}" stroke-width="8"/>`,
  kit: (c) => `<rect x="18" y="30" width="84" height="72" rx="18" fill="${c.fill}"/><rect x="18" y="30" width="84" height="20" rx="10" fill="${c.shade}"/>`,
  dot: (c) => `<circle cx="60" cy="60" r="38" fill="${c.fill}"/>`,
  tok: (c) => `<rect x="12" y="30" width="96" height="60" rx="16" fill="${c.fill}"/><path d="M34 60h52" stroke="${c.shade}" stroke-width="9" stroke-linecap="round"/>`,
  fetch: (c) => `<path d="M30 16h44l18 18v70H30z" fill="${c.fill}"/><path d="M74 16v18h18z" fill="${c.shade}"/>`,
  relay: (c) => `<rect x="18" y="22" width="84" height="84" rx="26" fill="${c.fill}"/><circle cx="60" cy="64" r="15" fill="${c.shade}"/>`,
  hop: (c) => `<rect x="6" y="30" width="108" height="60" rx="30" fill="${c.fill}"/>`,
  req: (c) => `<rect x="10" y="26" width="100" height="72" rx="12" fill="${c.fill}"/><path d="M10 34a8 8 0 0 1 8-8h84a8 8 0 0 1 8 8L60 64z" fill="${c.shade}"/>`,
  tick: (c) => `<rect x="24" y="14" width="72" height="96" rx="10" fill="${c.fill}"/><rect x="24" y="14" width="72" height="22" rx="10" fill="${c.shade}"/>`,
};

/** The drawing alone, in a 120 x 120 box. */
export function characterInner(name) {
  const id = CAST[name] ? name : "pip";
  return SHAPES[id](CAST[id]);
}

/** A complete, self-contained <svg>. Decorative unless `title` is given. */
export function characterSvg(name, { size = 64, title = "" } = {}) {
  const a11y = title ? `role="img" aria-label="${String(title).replace(/"/g, "&quot;")}"` : 'aria-hidden="true" focusable="false"';
  return `<svg class="krc" width="${size}" height="${size}" viewBox="0 0 120 120" ${a11y}>${characterInner(name)}</svg>`;
}

/** The memory mark. `level`: 0 not learned yet (an empty ring), 0.5 review due (a dashed amber ring), 1 retained (amber). */
export function lanternSvg(level = 1, size = 24) {
  const kept = level >= 1, due = level > 0 && level < 1;
  const amber = "var(--glow, #ffb938)";
  return (
    `<svg class="krl" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">` +
    (kept ? `<circle class="krc-glow" cx="12" cy="12" r="11" fill="${amber}" opacity="0.28"/>` : "") +
    `<circle cx="12" cy="12" r="7.5" fill="none" stroke="${kept || due ? amber : "currentColor"}" stroke-width="2"${due ? ' stroke-dasharray="3.2 2.7"' : ""}/>` +
    (kept ? `<circle cx="12" cy="12" r="4" fill="${amber}"/>` : due ? `<circle cx="12" cy="12" r="2.6" fill="${amber}"/>` : "") +
    `</svg>`
  );
}

export const CHARACTER_CSS = `
.krc { display: block; flex: none; overflow: visible; }
@media (prefers-reduced-motion: no-preference) { .krl .krc-glow { animation: krc-glow 2.8s ease-in-out infinite; } }
@keyframes krc-glow { 50% { opacity: 0.12; } }
`;
