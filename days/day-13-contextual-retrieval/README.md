# Day 13 - Contextual retrieval and prompt caching

**Goal:** make every chunk self-explanatory by prepending LLM-written context, and use prompt caching
to make that cheap.

A chunk is cut out of a document and then embedded alone. Whatever the document established earlier (which company, which product, which plan, which quarter) is gone from the chunk unless the chunk happens to repeat it. **Contextual retrieval** repairs this at index time: for every chunk, a model reads the whole document and writes one or two sentences that say where the chunk fits, and that text is prepended before the chunk is embedded and keyword-indexed. It costs one model call per chunk, and **prompt caching** is what brings that cost down to something you can pay.

## The problem: chunks lose their context

Some chunks stand alone. "Daily backups are kept for 7 days on Starter, 30 days on Pro, and 90 days on Enterprise" names its subject and its conditions. Others do not: "Price: $79 per month, or $790 per year (two months free)" never says which plan it describes or which company sells it. Its embedding is about a price, and it matches "how much is Nimbus Pro?" only as well as every other price in the corpus does. BM25 fails on it for the same reason: the words "Pro" and "Nimbus" are not in the chunk.

Day 04's heading path is the cheap version of the fix, and it works when the headings are informative. It does nothing for documents without headings, such as transcripts, contracts, emails and long reports, or when the missing context is not in a heading: a table whose units were defined three pages earlier, a paragraph that says "the company" after the introduction named it, a figure that is "up 3% over the previous quarter" in a filing whose date appears only on the cover.

## Contextual retrieval

The method, published by Anthropic in 2024, is one prompt applied to every chunk. The model receives the full document and then the chunk, with the instruction to write a short context that situates the chunk within the document for the purpose of improving search. `contextualize()` in `contextualize.py` does this with the fast model, `max_tokens=300` and low effort, and the result is joined to the chunk as `context + "\n\n" + chunk`.

```text
Before: "- Price: $79 per month, or $790 per year (two months free)."
After:  "This chunk describes the price of the Nimbus Cloud Pro plan, the mid-tier plan.
         - Price: $79 per month, or $790 per year (two months free)."
```

The combined text is what gets embedded, and the same text should be given to BM25, so both the dense and the sparse index gain the missing words. The original chunk is still what you show to the answering model and cite; the context is a search aid. Compared with a heading path, a generated context can draw on anything in the document, and it is written to be matched: it names entities, periods and topics in plain words that a user is likely to type.

## Prompt caching makes it affordable

The naive cost is the problem. A document with n chunks is sent to the model n times, once per chunk, so the tokens processed grow with the square of the document length. Prompt caching removes most of that. You mark the end of a stable prefix with `cache_control`, and the API stores the processed prefix; a later request that starts with exactly the same bytes reads it from the cache at a small fraction of the normal input price, and faster.

```python
content = [
    {"type": "text", "text": f"<document>{doc}</document>", "cache_control": {"type": "ephemeral"}},
    {"type": "text", "text": f"<chunk>{chunk}</chunk> Situate this chunk..."},   # varies per chunk
]
```

Three rules decide whether you get a hit. Caching is a **prefix match**, so the stable content (the document) goes first and the varying content (the chunk) last; one changed byte before the breakpoint invalidates everything after it. The first request pays a premium to write the cache, and the entry expires after a few minutes without use, so the chunks of one document should be processed together. And a prefix shorter than the model's minimum cacheable length, somewhere between about 500 and 4,000 tokens depending on the model, is not cached at all. `response.usage` reports `cache_creation_input_tokens` and `cache_read_input_tokens`; the script sums both so you can see what happened.

## Worked example: the cost with and without the cache

Take one document of 8,000 tokens cut into 10 chunks of 800 tokens, and a 50-token instruction. Each call sends 8,000 + 800 + 50 = 8,850 input tokens. Without caching, the document costs 10 × 8,850 = 88,500 input tokens to contextualise, eleven times its own length.

Now cache the document, and assume a write is billed at 1.25 times the normal input price and a read at 0.1 times (the multipliers differ by model, so check the current pricing page). The first call writes 8,000 tokens at 1.25, which is 10,000 token-equivalents, plus 850 at the normal rate: 10,850. Each of the other nine calls reads 8,000 tokens at 0.1, which is 800, plus 850 fresh: 1,650, or 14,850 for the nine. The total is 25,700 token-equivalents against 88,500, a reduction of 71%. Output is about 100 tokens per chunk in both cases. The handbook files are about 220 tokens each, below every model's minimum, so the script reports zero cached tokens on the sample data; the saving appears with real documents.

## What it costs and where it breaks

Contextual retrieval moves cost to index time: one model call per chunk, repeated for every chunk of a document whenever that document changes. Each stored chunk also grows by the length of its context, 50 to 100 tokens, which slightly enlarges both indexes. Query-time cost is unchanged, which is the attraction: there is no extra latency for the user. The technique is also bounded by document size, since the whole document must fit in the model's context; very long documents need to be contextualised section by section.

The first-time mistakes are mostly about the cache. Sending all chunks of a document in parallel defeats it, because the cache entry becomes available only once the first response has started; send one request, then the rest. Putting the chunk before the document, or a timestamp in the prefix, yields zero cache reads with no error. Engineers also regenerate contexts on every run instead of saving them next to the chunks, and they contextualise the embedding index and forget BM25. For a corpus you index offline, the Message Batches API halves the price again in exchange for waiting.

## In production

Anthropic's post "Introducing Contextual Retrieval" (September 2024) measured the failure rate of top-20 retrieval, the share of questions for which the relevant chunk was not among the 20 retrieved. Contextual embeddings alone reduced it from 5.7% to 3.7%, a 35% reduction. Adding contextual BM25 brought it to 2.9% (49%), and adding a reranker to 1.9% (67%). The same post notes that a knowledge base under about 200,000 tokens can be placed in the prompt whole, with caching, and needs no retrieval.

Read the numbers as an order of work. Check first whether your corpus is small enough to skip retrieval. If it is not, contextualise both indexes before you add a reranker, and measure each step on your own evaluation set.

## Run it

```bash
python days/day-13-contextual-retrieval/contextualize.py
```

It cuts the handbook into chunks of at most 400 characters, contextualises each with the fast model, and builds two indexes, plain and contextual. It prints one contextualised chunk, the total cache-write and cache-read tokens, and the hit rate at 3 on `data/eval_set.json` for both indexes.

## Exercises

1. Also build contextual BM25 and fuse it with contextual dense search (Day 08).
2. Save the contextualised chunks to disk so you only pay once.
3. Use the Message Batches API (50% cheaper) to contextualise a large corpus offline.
