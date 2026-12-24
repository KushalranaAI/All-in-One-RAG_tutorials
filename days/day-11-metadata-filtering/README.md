# Day 11 - Metadata filtering and self-querying retrieval

**Goal:** narrow the search space with structured filters - and let the LLM write those filters.

Similarity search ranks every chunk in the index against the query, including chunks that should never be candidates: last year's version of the policy, another product's manual, another customer's tickets. Some of those will score well because they are about the same subject. A **metadata filter** is a structured condition on the fields stored with each chunk, such as `category = "security"` or `year >= 2025`, that removes ineligible chunks before ranking. Similarity then decides the order among chunks that are allowed to be answers at all.

## Why filter?

The first reason is precision. An embedding captures what a passage is about and almost nothing about its status: a refund policy from 2023 and its 2025 replacement are near-duplicates in vector space. No amount of tuning the retriever separates them, and a single filter on a date or version field does. The same applies to product lines, languages, document types and regions. Any attribute that is a fact about the document, and not part of its meaning, belongs in metadata and is enforced by a filter.

The second reason is access control, and here a filter is the only acceptable mechanism. In a system that serves several customers from one index, each query must carry `tenant_id = <the caller's tenant>`, set by your application code from the authenticated session. Do not ask the model to ignore other tenants' chunks in the prompt: a chunk that reaches the context window can be quoted, summarised or leaked through a prompt injection (Day 29). Data the caller may not see must never be retrieved.

## Self-query retrieval

Users do not type filters; they type "what are the security backup rules?". **Self-query retrieval** puts a fast model in front of the search to split the question into two parts: a semantic query for the vector search and structured filters for the metadata.

```text
"What are the security backup rules?"
  → query: "backup retention rules"   filters: {"category": "security"}
```

`self_query.py` first labels every chunk with one of five categories derived from its file name, then defines the plan as a Pydantic model, `SearchPlan`, with a `query` string and an optional `category` typed as `Literal["billing", "security", "engineering", "hr", "product"]`. `plan()` sends the question to the fast model through `rag_common.parse`, which requests structured output conforming to that schema. The `Literal` type is the important detail: the model cannot return a category that does not exist, so the filter value never needs validating or fuzzy matching. The prompt tells the model to set a category "only if the question clearly belongs to one", because a filter is a hard constraint and a wrong one is worse than none.

## Pre- vs. post-filtering

There are two places to apply a filter, and they behave differently when the filter is selective. **Pre-filtering** restricts the candidate set first and ranks only what remains, so it always returns the best k among eligible chunks. `SimpleVectorStore.search(where=...)` is exact in this sense: it scores every vector, walks them in order of similarity, skips the ones whose metadata does not match, and stops at k. **Post-filtering** runs the ordinary top-k search and then discards results that fail the condition. It is trivial to add to any index and it can return fewer than k results, including none.

The difference becomes a design problem with approximate indexes (Day 05). An HNSW graph is built over all vectors, and its search visits a bounded number of nodes; if most of those nodes fail the filter, few results survive. Vector databases handle this in different ways: filtering while traversing the graph, switching to an exact scan when the filter matches few rows, or continuing the scan until enough matches are found. Which one your database does, and at what selectivity it changes strategy, is worth reading in its documentation before you rely on filtered search for multi-tenant data.

## Worked example: how many results survive

In `self_query.py` the 32 chunks fall into categories of 10 (billing), 7 (engineering), 6 (product), 5 (security) and 4 (hr). Ask "How long do you keep backups?" with k = 3. The unfiltered top 3 are `security#3` at 0.71, then `refund_policy#0` at 0.39 and `refund_policy#1` at 0.31. Post-filtering to `category = "security"` drops the two billing chunks and leaves one result where three were requested. Pre-filtering returns three security chunks: `security#3` at 0.71, `security#1` at 0.25 and `security#4` at 0.09.

Two things follow. First, the general rule for post-filtering: if a filter matches a fraction p of the index, a top-k' search keeps about k' × p results, so to end with k you must fetch about k / p. For a tenant that owns 1% of a shared index and k = 4, that is 400 candidates per query. Second, look at the pre-filtered scores. Ranks 2 and 3 are at 0.25 and 0.09: the filter guarantees they are security chunks, not that they are relevant. A filter narrows where you search and says nothing about whether a good answer exists there.

## What it costs and where it breaks

Self-querying adds one model call per question, and a filter is only as good as the metadata behind it. Fields have to be captured at load time (Day 03), kept consistent, and backfilled when you add a new one, which means re-indexing. Free-text values are a trap: "Security", "security" and "sec" are three different filter values, so normalise fields to a fixed vocabulary when you load.

The characteristic failure is the confident wrong filter. Ask "How long do you keep my data?" and two chunks are nearly tied without a filter: `refund_policy#0` (data is retained 30 days after cancellation) at 0.51 and `security#3` (backup retention) at 0.50. If the planner chooses `security`, the cancellation rule becomes unreachable. The script's fallback, `store.search(..., where=where) or store.search(...)`, repeats the search without the filter only when the filtered search returns nothing, so it does not catch this case. Engineers also tend to let the model choose every filter. Split them: filters that express user intent (category, date range) may come from the model; filters that express permission (tenant, role) come from your code and are never optional.

## In production

The pgvector documentation states the post-filtering problem with a number: with approximate indexes, filtering is applied after the index is scanned, so if a condition matches 10% of rows, an HNSW search with the default `hnsw.ef_search` of 40 returns only about 4 matching rows on average. Later versions added iterative index scans, which keep scanning until enough rows pass the filter.

Before you ship a filtered query on an approximate index, test it at your real selectivity. Run it for your smallest tenant or rarest category, count the rows that come back, and compare them with an exact scan. If the count falls short of k, raise the search parameter, enable the iterative mode, or partition the index by the filter field.

## Run it

```bash
python days/day-11-metadata-filtering/self_query.py
```

For three questions it prints the plan the model produced (the rewritten query and the category, or `None`) and the ids of the top 3 hits. Check that the vacation question is routed to `hr` and the rate-limit question to `engineering`, then add an ambiguous question of your own and see which category the planner commits to.

## Exercises

1. Add a `doc_type` field (policy / reference / guide) and let the self-query model filter on it.
2. Support range filters (`updated_after`) in `SimpleVectorStore.search`.
3. Fall back to unfiltered search when a filtered search returns nothing.
