# Day 09 - Reranking

**Goal:** retrieve broadly, then re-order a short list with a slower, much more accurate model.

The retrievers of Days 02 to 08 are fast because they never look at the query and a chunk together: each chunk was reduced to a vector or a bag of words before the query existed. That is also why their ordering is rough, and why the chunk that answers the question often sits at position 8 instead of position 1. A **reranker** is a second model that reads the query and one candidate chunk together and outputs a relevance score. It is too slow to run over the whole corpus and accurate enough to be worth running over the top 20.

## Two-stage retrieval

The embedding model of Day 02 is a **bi-encoder**: it encodes the query and each document separately, and relevance is the similarity of the two resulting vectors. Separate encoding is what allows document vectors to be computed once and indexed. The cost is that all interaction between a query word and a document word has to pass through two fixed-length vectors. The model cannot notice that "after a month" in the query conflicts with "within 14 days" in the chunk, because it never sees both at once.

A **cross-encoder** takes the query and one document as a single input, separated by a marker token, and runs the transformer over both. Every query token can attend to every document token, so the model sees word-level matches, negations and conditions, and its single output is a relevance score for that pair. Nothing can be precomputed, since the score depends on the query. The standard design therefore has two stages: a fast first stage whose job is **recall** (get the right chunk somewhere into the candidate list) and a reranker whose job is **precision** (put it at the top).

```text
query ─► fast retriever (top 20-50) ─► reranker (scores each query+chunk pair) ─► top 3-5 ─► LLM
```

## Worked example: one query, reranked

`rerank.py` asks "If I stop paying for an annual subscription after a month, what money do I get back?". The answer is in `refund_policy#1`: annual plans get a prorated refund within the first 60 days. Hybrid search returns ten candidates, and that chunk is eighth, behind chunks about cancellation, discounts, rate limits and the free trial. With k = 4 it would never reach the model, which would have to answer without the one rule that decides the question, although the corpus contains it.

The cross-encoder `cross-encoder/ms-marco-MiniLM-L-6-v2` scores all ten pairs. Its top three are `pricing#5` at -6.59, `refund_policy#1` at -7.27 and `refund_policy#0` at -8.13, with the other seven between -10.2 and -11.4. The answer chunk moved from eighth to second. Two details are worth reading closely. The scores are raw logits, not probabilities, so they are all negative here and only their order is meaningful. And the reranker is not perfect: first place went to the discounts chunk, which mentions annual billing and nothing about refunds. Scoring the ten pairs took about 100 ms on a laptop CPU, roughly 10 ms per pair for chunks of this length.

That timing explains the two-stage design. At 10 ms per pair, reranking 20 candidates adds 200 ms to a query and 50 candidates add 500 ms. Scoring a corpus of one million chunks the same way would take 10,000 seconds, close to three hours for one query.

## Reranker options

You have three kinds of reranker to choose from, and they trade speed against flexibility. A local cross-encoder such as the MiniLM model above is free, runs on a CPU, and was trained on MS MARCO, a large set of web search queries with relevant passages; it is strong on short factual questions in English and weaker on other languages and on jargon it has not seen. A larger open model or a hosted reranking API improves accuracy and language coverage at the cost of a GPU or a network call and a per-request fee.

The third option is to use an LLM. `llm_rerank` sends all candidates in one prompt to the fast model, each wrapped in a numbered `<chunk>` tag, and asks for a relevance grade from 0 to 10 for each. It uses `rag_common.parse`, which requests structured output matching the `Grades` Pydantic model, so the reply is a validated object and not text to be parsed. An LLM reranker is slower and costs tokens for every candidate on every query, but it follows instructions that no trained cross-encoder can: "prefer the most recent document", "ignore marketing pages", "a chunk is relevant only if it states a number".

| Reranker | Notes |
| --- | --- |
| `cross-encoder/ms-marco-MiniLM-L-6-v2` | free, local, roughly 10 to 20 ms per pair on CPU |
| `BAAI/bge-reranker-v2-m3` | stronger, multilingual |
| Cohere Rerank, Voyage rerank | hosted APIs |
| **LLM as reranker** | a fast Claude model grades relevance 0-10; flexible, can follow instructions such as "prefer recent docs" |

## What it costs and where it breaks

Reranking adds latency in proportion to the number of candidates, and with an LLM reranker it adds input tokens too: ten chunks of 200 tokens are 2,000 tokens per query before the answer is generated. The gain flattens quickly. Going from 5 to 20 candidates often rescues a buried chunk; going from 50 to 200 mostly adds time. A sound default is to rerank 20 to 50 candidates and keep 3 to 5.

A reranker fixes ordering and nothing else. If the right chunk is not among the candidates, no second stage can produce it, so the first stage must be tuned for recall, with a larger candidate count than you would ever send to the LLM. The other first-time mistakes: always passing the top k to the model even when every score is low, when a relevance threshold would let the system say "I don't know" instead; comparing raw scores across different reranker models or treating logits as percentages; and loading the cross-encoder inside the request handler, as `cross_encoder_rerank` does for brevity, which reloads the model on every call.

## In production

Nogueira and Cho, 2019, "Passage Re-ranking with BERT", is the result that made two-stage retrieval standard. They took the top 1,000 passages returned by BM25 for each MS MARCO query and re-scored them with a BERT cross-encoder. Mean reciprocal rank at 10 roughly doubled, from about 0.17 for BM25 alone to about 0.36, with no change to the first stage.

The practical reading is about where to spend effort. When the right chunk is usually in your top 20 and rarely in your top 3, a reranker is the cheapest large improvement available, and it should come before a bigger embedding model or a re-chunking project. Check that condition first with the retrieval metrics of Day 14.

## Run it

```bash
python days/day-09-reranking/rerank.py
```

The script prints the hybrid top 10, then the cross-encoder's top 3 if `sentence-transformers` is installed, then the LLM reranker's top 3 with its 0 to 10 grades. Compare the two rerankers: check where each places `refund_policy#1`, and whether the LLM grades the discounts chunk as low as it deserves.

## Exercises

1. Measure MRR before/after reranking with the Day 14 eval set.
2. Add a threshold: drop LLM scores < 4. How often does the answer become "I don't know"?
3. Rerank with the cross-encoder, then let the LLM pick the final 3 - is the combo worth it?
