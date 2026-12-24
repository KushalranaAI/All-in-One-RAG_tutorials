# Day 14 - Evaluating RAG: retrieval metrics and LLM-as-judge

**Goal:** stop guessing. Measure retrieval and answer quality so every change is a measured improvement.

For two weeks you have changed chunk sizes, added keyword search, reranked and rewritten queries, and judged each change by trying a few questions. That method cannot tell a real improvement from a lucky sample, and it cannot detect that a change which fixed one question broke three others. **Evaluation** replaces it with a fixed set of questions with known answers, a program that runs the pipeline on all of them, and numbers you can compare before and after a change.

## Evaluate the two halves separately

A RAG answer can be wrong for two unrelated reasons: the right text was never retrieved, or it was retrieved and the model misused it. One end-to-end score ("70% of answers were correct") does not say which, and the repairs are in different parts of the system. So measure the halves separately. **Retrieval evaluation** needs no model call: for each question you know which document holds the answer, and you check where it appears in the ranked results. It is fast, free and deterministic, which makes it the metric to run on every change.

**Generation evaluation** asks whether the written answer is right, and it is harder because two correct answers rarely share wording. "$790 per year" and "The Pro plan is $790 annually" must both pass, so string comparison is useless and you need a judge that understands meaning. Always look at retrieval first. If the source is missing from the top k, the generation score for that question says nothing about your prompt.

| Half | Question | Metrics |
| --- | --- | --- |
| **Retrieval** | did we fetch the right chunks? | hit-rate@k (recall@k), **MRR**, precision@k, nDCG |
| **Generation** | is the answer right and grounded? | correctness, **faithfulness** (no claims beyond the sources), answer relevance |

## Metrics in plain words

**hit@k** is the share of questions for which a correct source appears among the top k results. When each question has exactly one correct source, it equals **recall@k**. It answers "would the model have seen the evidence?", and k should be the number of chunks you actually send. **MRR**, mean reciprocal rank, is the average over questions of 1 / rank of the first correct result: 1.0 if it is first, 0.5 if second, 0.33 if third, and 0 if absent. MRR rewards putting the right chunk at the top, so it moves when a reranker helps even if hit@k was already perfect. Precision@k (the share of the top k that is relevant) and nDCG (a rank-weighted score for graded relevance) matter when several chunks are relevant per question.

For answers, **correctness** means the answer conveys the same facts as the reference answer. **Faithfulness** means every claim in the answer is supported by the retrieved sources. The two are independent, and both failure combinations occur. An answer can be correct and unfaithful: the model answered from memory and happened to be right, which will fail on your private facts. It can be faithful and incorrect: it accurately reported a retrieved chunk that was the wrong one.

## Worked example: hit@k and MRR on the eval set

`data/eval_set.json` has 16 questions, each with a reference answer and the handbook file that contains it. `retrieval_metrics` retrieves 10 chunks per question and finds the rank of the first chunk whose `title` equals the expected `source`. With the Day 06 index and the MiniLM embedder, 14 questions have the right document at rank 1 and 2 have it at rank 2 ("How much does the Pro plan cost per year?" and "Is a HIPAA BAA available on the Pro plan?").

So hit@1 = 14 / 16 = 0.875, hit@3 = 16 / 16 = 1.00, and MRR = (14 × 1 + 2 × 0.5) / 16 = 15 / 16 = 0.9375, which the script prints as 0.94. Now ask how far to trust those figures. With 16 questions, each one is worth 6.25 points. The standard error of a proportion p over n questions is sqrt(p(1 - p) / n); for p = 0.875 and n = 16 that is sqrt(0.109 / 16) = 0.083, so a 95% interval is roughly ±16 points. A change that moves hit@1 from 0.875 to 0.94 is one question and well inside the noise. With 200 questions the same interval shrinks to about ±4.6 points.

## The eval set

The eval set is the asset; the metrics are arithmetic on top of it. Sixteen questions are enough to learn the mechanics and too few to decide anything, as the interval above shows. A working set has 50 to 200 examples, and the best source is real user questions, because they contain the vague, misspelled and compound phrasing your system will meet. You can bootstrap by asking a model to write questions from your chunks, but review every one by hand: generated questions tend to reuse the chunk's wording, which makes retrieval look better than it is.

Include questions the corpus cannot answer, and expect the refusal for them. Record the expected source at the finest level you can. This script matches at document level: a hit means some chunk of the right file was retrieved, not that the chunk with the answer was. For the Pro price question, any `pricing` chunk counts, including the discounts section. Document-level labels are quick to write and they overstate quality, so move to chunk-level or passage-level labels once the set is stable. Keep the set in version control and never tune prompts against the same examples you report on.

## LLM-as-judge

For correctness and faithfulness, `judge()` sends a strong model four things in XML tags: the retrieved sources, the question, the reference answer and the candidate answer. It asks for a `Verdict`, a Pydantic model with three fields in this order: `reasoning`, `correct` and `faithful`. The order is deliberate. Structured output is generated field by field, so putting `reasoning` first makes the model write its explanation before it commits to the two booleans, and a verdict that follows an explanation is more consistent than a bare label.

A judge is a model with its own error rate, so calibrate it. Grade about 20 answers yourself, compare with the judge, and read every disagreement: usually the rubric was ambiguous, and tightening the definition fixes it. Prefer binary or short scales with a definition per level; a 1 to 10 scale invites scores no one can interpret. Libraries such as **Ragas**, **DeepEval**, **TruLens** and **Phoenix** package these metrics, which saves writing the prompts and does not remove the need to check them against your own judgement.

## What it costs and where it breaks

Retrieval metrics cost nothing but compute. The judged run makes two model calls per question, one to answer and one to grade, so 200 questions are 400 calls each time you run it. Run retrieval metrics on every change and the judged evaluation before a release. The larger cost is human: writing and maintaining the eval set, and re-labelling when documents change and a reference answer goes stale.

The mistakes that invalidate an evaluation are quiet ones. Tuning on the eval set until the score is high measures your memory of 16 questions. Reporting a gain smaller than the noise, as above, sends the team in a random direction. Using the same model to answer and to judge with no human check lets shared blind spots pass. And measuring only hit@k hides a system that retrieves well and answers badly.

## In production

Es et al., 2023, "RAGAS: Automated Evaluation of Retrieval Augmented Generation", defined metrics that need no reference answers, which is what makes them usable on live traffic. Their faithfulness score is computed in two steps: a model splits the answer into individual statements, then checks each statement against the retrieved context, and the score is the number of supported statements divided by the total.

Adopt the statement-level idea even if you do not adopt the library. A single boolean hides whether one claim in ten was unsupported or all of them were. Score faithfulness as a fraction, log the unsupported statements, and you get a list of exactly what the model made up.

## Run it

```bash
python days/day-14-evaluation/evaluate.py              # retrieval metrics only (free, no API calls)
python days/day-14-evaluation/evaluate.py --judge      # + answer correctness/faithfulness with Claude
```

The first command prints hit@3 and MRR in a second or two. The second also generates an answer per question, prints one line per question with a pass or fail mark and its faithfulness flag, and ends with the correctness and faithfulness percentages. Pass `-k 1` to see hit@1 drop to 0.88.

## Exercises

1. Compare dense, BM25 and hybrid retrieval (Day 08) - which has the best MRR?
2. Sweep chunk size (300, 600, 1200) and k (1, 3, 5). Make a table.
3. Add 10 questions of your own, including two unanswerable ones. Does the system say "I don't know"?
