# Kuna Learn design system

The design system for every Kuna Learn path (not the portfolio).

**The idea in one line:** one product for working engineers. Every path looks, reads and remembers the same way, so the only new thing in a lesson is the subject.

See it live: open `design-system/index.html` through any static server (`?theme=light` for day, `?demo=1` for a path with progress and reviews).

## Names

| Thing | Name |
| --- | --- |
| The family | Kuna Learn |
| One course | a path, named for its subject: "Kuna Learn · Backend" |
| A group of lessons | a section |
| A path's own lesson list, in the top bar | Lessons (never "Path": it would sit beside "Paths") |
| The switcher between paths | Paths |
| The spaced-recall feature | Review |
| The AI chat | Ask AI |
| Where a learner adds their own AI key | AI settings |
| Interactive models | Simulations |

The nine paths are OOP, Python Projects, Machine Learning, LLMs, RAG, AI Engineering, Backend, System Design and Data Engineering (`roadmaps.js`).

## What a learner meets

| Moment | What they see | Element |
| --- | --- | --- |
| Opening a path | Every section with its progress, and one button for the next lesson (or for reviews that are due). | `<kr-world>` |
| The first lesson, once | A short note on how lessons work: read to explain, recall at the end. It never shows again. | `<kr-guide class="kr-announce">` |
| Ending a lesson | Recall it in your own words, say how sure you are, then see the key points and grade yourself. | `<kr-recall>` |
| Any day after | "Review" in the top bar shows how many lessons are due. One tap opens a short session (6 at most). | `<kr-lantern>` |
| Inside a simulation | A plain note reads the result and says what to change. | `<kr-guide class="kr-host">` |
| A canvas on a phone | A dialog saying this part needs a laptop or desktop, with a way back and a way to carry on. | `<kr-desktop-only>` |
| On a canvas | The shape moving along the wires is the path's marker. A dropped request is a red one. | `characterInner(name)` |

## Why it is built this way

Each rule below is tied to the finding it comes from. Where the evidence is thin, that is said.

1. **Recall before reveal.** Pulling an idea out of memory strengthens it more than reading it again (Roediger and Karpicke 2006; Rowland 2014 meta-analysis, g about 0.50). So a lesson does not end on a summary. It ends on a question, and the lesson's own "key takeaways" wait behind that question.
2. **Spacing on a fixed ladder: 1, 3, 7, 21, 60 days.** Spread-out review beats massed review (Cepeda et al. 2008). Expanding and equal schedules perform about the same, so the ladder is deliberately simple instead of a tuned algorithm. A miss moves a lesson down one rung.
3. **Confidence first, and confident mistakes go back to the start.** Errors made with high confidence are corrected best when they are caught at once (Butterfield and Metcalfe). The learner taps "Sure" or "Not sure" before seeing the answer; sure and wrong returns to the first rung.
4. **Explain it to someone.** Self-explanation and expecting to teach both improve learning (Bisra et al. 2018; Kobayashi). The prompt is "explain it as you would to a colleague who missed this lesson", not "did you understand?".
5. **No mascots, no story layer.** Decoration beside prose hurts learning (the seductive-details effect, g about -0.33), and a cast of characters sets a register that a working engineer reads as "not for me". The interface speaks in plain sentences with no speaker. The only drawn shapes are path markers, and they appear only as the thing moving inside a diagram.
6. **An instruction is said once.** The same sentence above every lesson stops being read after the second time. The note on how lessons work shows on the first lesson a learner opens and never again.
7. **The path overview is for finding your way, not for memory.** It answers "where am I, what is next, what have I finished" at a glance, in as little height as possible. No memory claim is made for it.
8. **No streaks, no leaderboards, no timers.** Loss-framed streaks drive opening the app, not learning, and punish a missed day. A due review is information, never a penalty: nothing is lost, and one recall clears it. A count of reviews is shown only for lessons the learner has already recalled once; a new visitor sees none.
9. **Short sessions.** A review session stops at 6. The rest wait until tomorrow.

Honest limits: grading is self-reported, the schedule is a fixed ladder and not adaptive, and everything lives in the browser's local storage (key `kr:lantern:v1`), so it does not follow the learner to another device. The paths share one origin on GitHub Pages, so one review count covers all of them.

## Look

The model is Apple's documentation and product pages: neutral surfaces, one accent, generous space, and nothing decorative.

- **Day first.** White page (`--bg`), soft grey tiles (`--panel`), near-black text. Night is a toggle: `<html data-theme="dark">` gives true black with graphite tiles.
- **One accent.** Blue (`--accent`, `#0071e3`) marks what can be pressed and where you are: primary buttons, links, the current item, focus. Nothing else is blue.
- **No decoration.** No gradients, no coloured category chips, no tinted section backgrounds, no purple, teal or decorative green. Path tiles, logos and diagrams are monochrome. Levels (beginner, advanced) and categories are told apart by their words.
- **Orange is memory.** `--glow` is used only for what the learner has retained: the memory mark and the review count.
- **Status colours stay status.** `--good`, `--warm`, `--hot`, `--bad`, `--info` are for results only: a right or wrong answer, a passing test, a failed run. Data charts may use a categorical palette.
- **The memory mark.** An empty ring (not learned yet), a dashed orange ring (review due), a solid orange ring with a core (retained).
- **Type.** One sans typeface for everything: the system font on Apple devices, Inter elsewhere (`--font`; `--display` is the same family, kept so old CSS resolves). No serif. Titles are set tight and heavy (650 to 700); body is regular. Inter ships in `fonts/`. Code uses `--mono`.
- **Reading.** Lesson text lives in `.prose`: 17 px, line height 1.65, running text held to `--measure` (about 62 characters). Code, tables and diagrams may use the full column.
- **Contrast.** Every text token is at least 4.5:1 on `--bg` and `--panel` in both themes, `--faint` included. White on the accent is 4.7:1.
- **Shape.** Radii 10 / 14 / 18 px. Buttons are flat pills with no border, shadow or ledge. Cards are borderless grey tiles. Motion is small and stops under `prefers-reduced-motion`.

Tokens are in `design/tokens.css`. Old token names from the earlier themes still resolve, so existing app CSS keeps working.

## Words

How lessons are written (reader, voice, lesson shape, what counts as an example) is in `WRITING.md`, next to this file.

## Files

This folder is a copy. The source is `design-system/design/` in the Kuna Learn workspace; `design-system/sync.mjs` copies it into every app and `--check` fails on drift. Edit the source, run the sync, never edit a copy.

Element, file and storage names (`kr-lantern`, `lantern.css`, `characters.js`, `kr:lantern:v1`) are kept from the earlier Lantern system on purpose: renaming them would touch every app's imports and reset every learner's saved reviews.

```
tokens.css      colours, type, reading, shape (day and night)
base.css        shared primitives
lantern.css     the skin; load it last
characters.js   path markers and the memory mark, as SVG strings
memory.js       the scheduler and storage (memory.test.mjs in the source checks it)
world.js        <kr-world> <kr-guide> <kr-recall> <kr-lantern> <kr-character> <kr-desktop-only>
roadmaps.js     the path list, the "Paths" switcher and "next path" cards
WRITING.md      how lessons are written
INTEGRATION.md  how to wire an app
```
