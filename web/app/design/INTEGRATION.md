# Wiring an app into the Kuna Learn design system

Read `DESIGN.md` (next to this file) first. The worked example is `system_learn_app`: every step below exists there, so copy from it.

## Rules

- The files in the app's design folder (`characters.js`, `memory.js`, `world.js`, `world.d.ts`, `roadmaps.js`, `roadmaps.d.ts`, `tokens.css`, `base.css`, `lantern.css`, `fonts/`, the `.md` files) are copies. **Never edit them.** If one needs a change, change `design-system/design/` and run `node design-system/sync.mjs` from the workspace root.
- Smallest diff that works. Reuse what the app has. No new dependencies.
- Do not commit, push, or touch `KushalranaAI.github.io`.
- Amber (`--glow`) is only for the learner's memory. Do not use it for anything else.
- No mascots and no speaker: interface text is plain sentences. A path marker is drawn only as the thing moving inside a diagram.
- No streaks, and no review count for lessons the learner has not recalled yet.
- Lesson text goes in `.prose`, so it gets the shared size and line length. Lessons follow `WRITING.md`.
- Use the shared words: a course is a "path", the switcher is "Paths", spaced recall is "Review", the AI helper is "Ask AI".
- Lesson content has tests in some apps that forbid emoji and em dashes. Keep UI copy plain too.

## Steps

1. **Load order.** Tokens first, the app's own CSS, then `lantern.css` last. Import `world.js` once, next to where `roadmaps.js` is imported (it registers the custom elements and is safe to import twice).
   - Vite: `import "./design/world.js";` and `import "./design/lantern.css";` in `main.tsx` (see `system_learn_app/src/main.tsx`).
   - Next.js: `lantern.css` is imported in `app/layout.tsx` after the other CSS. `world.js` is loaded the same way that app already loads `roadmaps.js` (a dynamic `import()` inside `useEffect` in a client component), because custom elements need `window`.
   - Flask/Jinja: a `<link>` for `lantern.css` after the app's CSS and a `<script type="module">` for `world.js`, both through `url_for('static', ...)`, next to the existing `roadmaps.js` tag.
2. **Tokens.** If the app defines its own `:root { --bg ... }` palette, replace it with the shared `tokens.css` (keep any token names only that app uses by aliasing them to shared ones). If the app has a theme switch, it must set `data-theme="light"` on `<html>` for day and remove it (or set `dark`) for night.
3. **Top bar.** The brand reads "Kuna Learn" with the path name beside it in a `<small>` (`.brand small` is styled in `lantern.css`). The nav item for the path's own lesson list is "Lessons". Add `<kr-lantern world="ID">` beside `<kr-roadmaps>`. If the app already has its own spaced-review page, do not add a second system: use `<kr-lantern world="ID" href="/that/page" due={count}>`, which is only a link with the due count.
4. **Home.** Add `<kr-world current="ID">` under the hero. Set `el.places = [{ id, title, href, done, total }]` (one entry per section, around 5 to 40), `here` = id of the section holding the next unfinished lesson, `resume-href` and `resume-label` = that lesson. In React set `places` through a ref (see `system_learn_app/src/pages/Home.tsx`); in plain HTML set the property from a small module script, or pass JSON in the `places` attribute.
5. **Lesson page.**
   - Top, after the meta row: `<kr-guide class="kr-announce">`. It writes its own text and shows only on the first lesson a learner opens.
   - End, before the "mark complete" row: `<kr-recall world="ID" lesson-id="..." title="..." href="..." cues='[...]' qa='[...]'>`. Get `cues` and `qa` from `cuesFromMarkdown(markdownBody)` (or `cuesFromElement(articleEl)` when only HTML exists). In Jinja, give it `source="#selector-of-the-article"` and leave `cues` out; the element reads the article itself.
   - If the lesson ends with a summary section ("Key takeaways", "Revise in 60 seconds"), move that section below the recall card inside `<details class="takeaways">` so the answer is not sitting above the question (see `system_learn_app/src/pages/LessonPage.tsx`).
   - `lesson-id` must be unique inside the roadmap and stable. `href` is what the review session links back to.
6. **Simulations and widgets.** In the shared frame that shows a simulation's result or explanation, wrap that text in `<kr-guide class="kr-host" tone="good|bad">...</kr-guide>`. It renders as a plain note (older `name`, `mood` and `size` attributes are ignored). Do not change simulation logic. Remove the old coloured box around the text if it now doubles up with the note.
7. **Canvas edges.** Where dots travel along wires (`<circle>` with `<animateMotion>`), draw the path's marker instead. Copy `system_learn_app/src/ui/Packet.tsx` and use `<Packet who="LOCAL" bad={...} size={18}>` with the `<animateMotion>` as its child. Node sizes must not change.
8. **Verify.** Run the app's own typecheck, tests and build. Then load the built app and look at the home page, a lesson, a simulation and (if any) the canvas, in night and day.

## Small screens

Every roadmap must be usable on a phone (360 px wide) and a tablet (768 px), because people read lessons on the go.

- **The page never scrolls sideways.** Wide things (tables, code, diagrams, charts) scroll inside their own box.
- **Lessons and simulations are responsive.** Columns stack: controls first, then the result. The top bar fits on one row (icons, a scrolling row, or a menu). Tap targets are at least 40 px and body text at least 15 px.
- **Sections that truly need a wide screen say so.** A canvas you drag things on, or three panes side by side, cannot work at 390 px. Mount `<kr-desktop-only what="The sandbox" back-href="LINK_TO_LESSONS">` inside that page's component. Below 900 px it opens a dialog (laptop or desktop recommended, a way back, and "Show it anyway"); above that it does nothing. Use it only for those sections, never for a lesson or a simulation.
- **Measure, do not guess.** `node design-system/tools/audit.mjs --out=<folder> <url> ...` loads each page at 390 and 768 px in headless Chrome, prints what overflows, and saves screenshots. `--height=2400` shows more of a long page, `--eval="js"` runs a click first (open a menu, switch a tab), `--widths=360,390,768,1024` adds sizes. Look at the screenshots too: a page can fit and still be unusable.

## IDs and markers

| App folder | `ID` | `LOCAL` |
| --- | --- | --- |
| OOP-All-In-One | `oop` | `boxy` |
| Python-Projects | `python` | `kit` |
| machine-learning-1-to-100 | `ml` | `dot` |
| Learn_llm | `llm` | `tok` |
| All-in-One-RAG_tutorials | `rag` | `fetch` |
| AI-engineering | `ai` | `relay` |
| system_learn_app | `system` | `hop` |
| backend-from-first-principle | `backend` | `req` |
| data_engineer | `dataeng` | `tick` |

## Adding a tenth app

Add it to `ROADMAPS` and `WORLDS` in `design/roadmaps.js`, draw its marker in `design/characters.js`, add it to `APPS` in `sync.mjs`, run `node sync.mjs`, then follow the steps above.
