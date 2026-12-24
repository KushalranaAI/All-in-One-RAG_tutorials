# Day 28 - Cost and latency optimisation

**Goal:** make RAG cheap and fast enough for production without losing quality.

A pipeline that answers correctly can still fail in production because each answer costs too much or arrives too slowly. Both problems have the same root: tokens. You pay per token read and written, and the model writes tokens one after another, so long outputs take long. Today you learn where the tokens go, which reductions are free, and which ones trade quality for money and must be measured before you ship them.

## Where the money and time go

The cost of one model call is `input_tokens × input_price + output_tokens × output_price`, and the cost of one user question is that sum over every call the question triggers. A plain RAG question makes one call. The Day 24 chatbot makes two, and an agent or a multi-agent system makes many, each one resending the growing conversation. Before optimising anything, log input tokens, output tokens and model for every call, grouped by question. The `UsageTracker` in `optimizations.py` does this from the `usage` field that every API response carries.

Input and output are priced differently, with output tokens typically several times more expensive, so which side dominates depends on your shape. RAG sends a lot of retrieved text and gets a short answer, so input usually leads. That can flip once you trim the context, as the worked example shows. Latency follows a different rule. Retrieval here takes about 10 ms. Nearly all the waiting is the model: a delay before the first token, then generation time that grows with the number of output tokens. Cutting input lowers cost more than latency. Shorter outputs and smaller models lower both.

## The levers, in order of "free" to "trade-off"

Some changes cannot make answers worse. **Prompt caching** bills a repeated prompt prefix at a fraction of the normal input price and speeds up the request, with no change to the output. The Batch API halves the price of work that can wait up to a day, such as contextualising chunks or running evaluations. Streaming and parallel calls reduce waiting without touching content. Take these first.

The rest are trade-offs. Sending fewer chunks saves input tokens and risks dropping the one chunk that held the answer. **Model routing** sends each question to the cheapest model that can handle it and risks a weaker answer when the router misjudges. A **semantic cache** stores answers keyed by the question's embedding and returns the stored answer when a new question is similar enough; it skips the model entirely and risks returning an answer to a different question. Each of these needs a number from your Day 14 evaluation set before and after.

| Lever | Saves | How |
| --- | --- | --- |
| Prompt caching | most of the price of a repeated prefix, some latency | stable content first, `cache_control` (Day 13) |
| Batch API | 50% | offline jobs: contextualising chunks, evals, nightly reports |
| Streaming | perceived latency | first words early (Day 27) |
| Parallel calls | latency | run independent retrievals or sub-agents concurrently |
| Send less context | input tokens | rerank and keep the top 3 of 10; drop low scores |
| Exact cache | whole calls | hash of question plus document version |
| Semantic cache | whole calls | return a stored answer when cosine similarity passes a threshold |
| Model routing | price per token | fast model for rewriting, grading and single-fact questions |
| Effort | output and thinking tokens | `output_config={"effort": "low"}` for simple tasks |

## Worked example: one question's bill

Use the price table hard-coded in `optimizations.py`: 4.00 and 20.00 dollars per million input and output tokens for the main model, 0.10 and 0.50 for the fast model. Prices change, so check the current ones; the method is what carries over. Assume a production corpus where a question retrieves 10 chunks of 800 characters. At 4 characters per token that is 2,000 tokens, plus 200 for the system prompt and question, and the answer is 300 tokens.

Baseline, everything on the main model: 2,200 × 4.00 / 1,000,000 = 0.0088 dollars of input and 300 × 20.00 / 1,000,000 = 0.0060 of output, 0.0148 per question. Rerank and keep 3 chunks: input falls to 800 tokens, or 0.0032, and the question costs 0.0092. Output is now 65 percent of the bill, so further context trimming has little left to save.

Next, route. On the fast model the same question costs 800 × 0.10 / 1,000,000 + 300 × 0.50 / 1,000,000 = 0.00023 dollars. If 70 percent of traffic is single-fact questions, the blended cost is 0.7 × 0.00023 + 0.3 × 0.0092 = 0.0029, ignoring the router's own call, which at fast-model prices is a small fraction of a cent. A semantic cache with a 20 percent hit rate removes a fifth of what remains: 0.0023. At 100,000 questions a month the bill moves from 1,480 dollars to 920, then about 292, then about 234. Routing did most of the work, and it is also the lever most able to hurt quality.

## The semantic cache and its threshold

`SemanticCache` embeds each answered question and stores the answer as metadata. On a new question it finds the nearest stored one and returns its answer if the cosine similarity is at least the threshold, 0.92 with the MiniLM embedder. In `OptimizedRAG.answer` the cache is checked first, so a hit costs one embedding lookup and no model call.

The scores below were measured with this repo's embedder against one cached question, "How much is the Pro plan per month?". The paraphrases behave as intended: "How much does the Pro plan cost per month?" scores 0.980 and "What does the Pro plan cost monthly?" scores 0.954, both hits. "How much is the Enterprise plan per month?" scores 0.784, a correct miss. Then "How much is the Pro plan per year?" scores 0.925. That is a hit at 0.92, and the user who asked for the annual price of 790 dollars receives the cached monthly price of 79.

Raising the threshold to 0.93 fixes this pair and proves nothing about the next one. Embeddings measure topical closeness, and two questions that differ in one word (month and year, Pro and Starter, include and exclude) are close in topic and opposite in answer. Exercise 2 asks you to find the best threshold; do it on real question pairs and count wrong hits as well as hit rate.

## What it costs and where it breaks

Every lever has its own failure. A cache serves stale answers after the documents change unless the document version is part of the key, and the script's cache never expires. An answer that depended on who asked, such as "the rate limit on my plan" from Day 24, must never be cached across users. The router adds a fast-model call, and its latency, to every cache miss, and a hard question misfiled as simple gets a weak answer with three chunks at low effort.

Prompt caching disappoints in plain RAG more often than people expect. It caches a prefix, and it requires that prefix to exceed a minimum length that depends on the model. In single-turn RAG the stable part is a short system prompt and the long part, the retrieved chunks, changes on every question. Caching pays when there is a long stable prefix: a large instruction block, tool definitions, a whole document reused across calls as in Day 13, or a multi-turn conversation. Verify with the cache fields in `usage` instead of assuming.

The mistake that ties these together is measuring cost per request. A cheaper configuration that answers wrongly produces retries, support tickets and lost trust. Measure cost per correct answer: total spend divided by the number of evaluation questions answered correctly. A change that cuts spend by 60 percent and accuracy from 90 to 80 percent may still be right for your product, but you should be choosing it with both numbers in view.

## In production

FrugalGPT (Chen, Zaharia and Zou, 2023, "FrugalGPT: How to Use Large Language Models While Reducing Cost and Improving Performance") studied these levers as a system: prompt shortening, answer caching, and a **cascade** that sends each query to a cheap model first, scores the reply with a small learned scorer, and escalates to a stronger model only when the score is low. On the paper's benchmark datasets the authors report matching the best single model with up to 98 percent lower cost.

Note the design difference from today's script. A router decides from the question alone, before any answer exists. A cascade decides from the cheap model's answer, which is better evidence but costs a wasted cheap call on every escalation. The headline saving also depends on how much of the traffic is simple, and benchmark traffic is not yours. Run your own evaluation set through each configuration and compare cost per correct answer before changing the default model.

## Run it

```bash
python days/day-28-cost-latency/optimizations.py
```

Demonstrates a semantic cache, a Haiku/Opus router, and a usage tracker that prints token counts and
estimated dollars per question.

## Exercises

1. Put the semantic cache in front of the Day 27 API.
2. Find the best similarity threshold: too low returns wrong cached answers, too high never hits.
3. Re-run Day 14's eval with Haiku for generation. Is the quality drop acceptable for the savings?
