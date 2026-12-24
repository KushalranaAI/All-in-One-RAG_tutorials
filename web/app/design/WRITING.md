# Writing for Kuna Learn

One page. It applies to every lesson in every path, and to interface text.

## The reader

A working engineer, or a student who already reads code. They are comfortable with a formula, a stack trace and a config file. They may be new to this topic; they are not new to learning. They read a lesson to be able to build, debug or decide something.

Two failures follow from forgetting this reader. Explaining what they already know reads as talking down. Skipping the one step they could not have guessed reads as showing off. Write for the smart colleague from another team.

## Voice

1. **Say the thing first.** The opening sentence states the problem or the claim. No warm-up, no "in this lesson we will".
2. **Define a term once, where it first appears,** in the same sentence, in bold. Then use the term; do not swap in synonyms.
3. **Use numbers with units.** Not "slow" but "150 ms". Not "large" but "12 layers, 124M parameters". Give the scale so the reader can check it.
4. **Give the trade-off, not the virtue.** Every technique costs something and is wrong somewhere. Say what it costs and when not to use it.
5. **One explanation per idea.** Do not explain it again in simpler words afterwards. If the first explanation needs help, rewrite the first explanation.
6. **Take a position where there is a real default.** "Use X unless Y" beats a neutral list of options.
7. **Second person, present tense, active verbs.** "The mask sets those scores to minus infinity", not "those scores are then set".
8. **Plain punctuation.** No emoji, no exclamation marks, no em dashes. Leave out "simply", "just", "easy", "obviously" and "of course".

## Analogies

An analogy is allowed only when all three hold: the mapping is structural (the parts and the relations line up, not the mood), it takes one or two sentences, and you say where it breaks. Draw it from engineering the reader knows (a hash table, a queue, a database index), not from household life. No tea stalls, kitchens, school exams or family trips.

If the idea has a formula or a diagram, that is the explanation. An analogy placed after it explains nothing new.

## Lesson shape

Every lesson uses this order. A section with nothing real to say is left out, not padded.

| # | Section | What goes in it |
| --- | --- | --- |
| 1 | Opening (no heading) | The problem and the claim, in two to four sentences. |
| 2 | The idea | The mechanism: the formula, diagram or code, with each part named. |
| 3 | Worked example | Real numbers, carried all the way through by hand or in code. |
| 4 | In production | One real case, 80 to 160 words. See below. A few one-line implementation notes may follow as a list. |
| 5 | Try it | A simulation or exercise. Ask for a prediction before the reader touches it. |
| 6 | Check yourself | Questions to answer from memory. |

Key points are not a visible section: they wait behind the recall card at the end.

## Depth: every section earns its heading

A reader must not be able to scroll past a section in one glance and feel they have "done" it. Short is not the goal; nothing wasted is the goal.

- Under every `##` heading there are at least two full paragraphs (about 120 words) of explanation before any list, table, diagram or widget. The exceptions are a section that is only a simulation, an exercise or a quiz.
- A lesson answers these questions, in this order: What problem does this solve, and what happens without it? How does it work, step by step, with every term defined? What does it look like with real numbers or real code, carried to the end? What does it cost, and where does it break? What do engineers get wrong the first time?
- A list never replaces an explanation. A bullet that names a term is followed by at least one full sentence that says why it matters or how it works.
- Explain the step a newcomer to this topic could not have guessed. Say why the obvious alternative is wrong.
- A diagram, simulation or code sample is introduced by a sentence that says what to look for, and followed by a sentence that says what it showed.
- Depth is not repetition. Do not say the same thing again in simpler words; add the next fact, the reason, the number or the failure.

## In production

This section answers "where does this decide something in a real system?". It replaces the old "In everyday life" section and its animated scene.

A real example is one of these:

- a named system or library, and what it does with this idea;
- a published number, from a paper, a benchmark or a postmortem, with its source;
- a failure and its cause;
- a decision and what it cost.

Name the source in the sentence ("Vaswani et al., 2017", "the PostgreSQL docs"). End with what the reader should do differently because of it. If you cannot name a real case, leave the section out: an invented company or a household scene is not a substitute.

Only state what you can stand behind. A number you are unsure of is given as a range or left out.

## Length and time

Nine hundred to fifteen hundred words of prose per lesson, not counting code, tables and widgets. Under seven hundred is too thin unless the lesson is a pure exercise or lab. Longer than fifteen hundred, split it. Reading time is computed from the word count (220 words a minute) and never typed by hand.

## Before and after

Before, from a lesson that had already shown the attention formula:

> Picture a cook making a masala for one particular dish. The cook has a row of spice jars. First, the cook tastes the dish and rates how well each jar's label matches what the dish needs.

After:

> **In production.** PyTorch 2.0 added `scaled_dot_product_attention`, one call that computes this formula and can dispatch to a fused kernel such as FlashAttention (Dao et al., 2022). The reason is the $n \times n$ matrix: at $n = 8{,}192$, one head's scores take 128 MiB in 16-bit floats, and 32 heads take 4 GiB per layer. Call the library function in real code, and keep a hand-written version as the test it must agree with.

The first restates the formula as a scene and adds no fact. The second adds a number, a source and a decision.

## Checklist

- Does the first sentence state the problem or the claim?
- Does every section have at least two full paragraphs of explanation, and the lesson 900 words or more?
- Is every new term defined once, in bold, where it first appears?
- Is every quantity a number with a unit?
- Is each idea explained exactly once?
- Does "In production" name a real system, paper or incident, and end in a decision?
- Could a sentence be cut without losing a fact? Cut it.
