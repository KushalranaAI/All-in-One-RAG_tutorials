# Day 04 - Chunking strategies

**Goal:** split documents into pieces that are small enough to retrieve precisely and big enough to
make sense on their own.

Retrieval returns chunks, not documents, so the chunk is the unit of everything that follows: what gets one vector, what gets ranked, what the model reads and what a citation points to. **Chunking** is the step that cuts each loaded document into those units. Cut too coarsely and the one relevant sentence is buried in a page of unrelated text. Cut too finely and the sentence arrives without the words that say what it is about.

## Why chunk at all?

Two limits force the cut. The embedding model has a maximum input (256 tokens by default for the MiniLM model in this course) and silently ignores the rest, so a 50-page PDF embedded whole is represented by its first paragraph. Even inside the limit, one vector is an average over everything in the passage: a chunk that covers pricing, discounts and add-ons matches a question about discounts less strongly than a chunk about discounts alone. Smaller units give sharper vectors and more precise retrieval.

The prompt is the second limit. Every retrieved chunk is paid for in input tokens and read by the model, so four 200-token chunks cost 800 tokens of context and four whole documents cost many thousands, most of it irrelevant to the question. The opposing force is context. A chunk that reads "It costs $79 per month" is useless: nothing in it says what costs $79, so it matches a question about the Pro plan weakly, and if it is retrieved the model cannot attribute the price. The design problem of this lesson is to make chunks small and still self-describing.

## Strategies

The strategies differ in what they treat as a boundary. **Fixed-size** chunking takes a window of N characters (or tokens) and slides it forward by N minus an **overlap**, the number of characters repeated between neighbours so that a sentence cut at one boundary appears whole in the next chunk. It is predictable and ignores the text entirely. **Recursive** chunking tries a list of separators from coarse to fine: it splits on blank lines, and only where a piece is still too large does it split on single newlines, then sentence ends, then spaces. It then packs adjacent pieces back together up to the size limit, so boundaries fall between paragraphs when they can.

**Structure-aware** chunking uses the document's own outline. `chunk_by_headings` in `rag_common/chunking.py` walks a Markdown file, tracks the current heading path, and emits one chunk per section with that path prepended, for example `Nimbus Cloud Pricing > Plans > Pro`. A section longer than the limit is passed to the recursive splitter. Two further strategies cost more. **Semantic** chunking embeds every sentence and starts a new chunk where the similarity between neighbouring sentences drops, which follows topic shifts in text that has no headings. **Contextual** chunking asks an LLM to write a sentence that situates each chunk in its document (Day 13).

| Strategy | How | Pros | Cons |
| --- | --- | --- | --- |
| **Fixed-size** | every N characters/tokens, with overlap | predictable sizes | cuts sentences and tables in half |
| **Recursive** | split on `\n\n`, then `\n`, then `. `, then spaces until pieces fit | respects natural boundaries | unaware of document structure |
| **Structure-aware** | split on Markdown headings / HTML sections / PDF pages | chunks are coherent topics; keeps the heading path | needs structured input |
| **Semantic** | start a new chunk where embedding similarity between sentences drops | topic-coherent chunks | slower, needs a tuned threshold |
| **Contextual** | prepend an LLM-written note on where the chunk sits in the doc (Day 13) | large retrieval gains | one LLM call per chunk (cache it) |

## Worked example: one page, three chunkers

`pricing.md` is 1,030 characters. With `chunk_fixed(text, size=300, overlap=50)` the window advances 300 - 50 = 250 characters at a time, so chunks start at 0, 250, 500 and 750: four chunks of 300, 300, 300 and 280 characters. They hold 1,180 characters in total, 14.6% more than the document, which is the storage and embedding cost of the overlap. The cuts land wherever the count runs out. The first chunk ends with the heading `### Pro` and none of its content, and the fourth chunk begins mid-word with `orage: $0.10 per GB per month.` and no heading at all, so nothing in it says these are add-on prices.

`chunk_recursive(text, size=300)` returns five chunks of 144 to 291 characters, and every one starts at a heading and ends at the end of a line. The second chunk starts `### Pro` and contains the price, but it does not say which product or which document it belongs to. `chunk_by_headings(text, max_size=600)` returns six chunks of 106 to 247 characters, one per section, and the third reads `Nimbus Cloud Pricing > Plans > Pro` followed by the bullet list. The words "pricing", "plans" and "Pro" are now part of the text that is embedded, so the chunk matches "how much is the Pro plan" on its own.

## Rules of thumb

Start with structure-aware chunks when the source has headings, and recursive chunks when it does not; use fixed-size only as a fallback inside those. A common starting range is 200 to 800 tokens per chunk with 10 to 20% overlap, and the upper bound is whatever your embedding model reads without truncating. This course uses 800 characters, about 200 tokens, which stays under MiniLM's 256. Then tune size with measurements, not taste: Day 14 gives you the eval set to do it.

Prepend the title or section path to every chunk. It costs a few tokens per chunk and repairs the most common failure, the chunk that is correct and cannot be found. Treat tables and code blocks as atomic where you can: half a table is a list of numbers without column names, and half a function does not parse. When a table is larger than the chunk size, repeat its header row in each piece.

## What it costs and where it breaks

Chunk size trades precision against context in both directions, and there is no setting that wins everywhere. Halving the size doubles the number of vectors to embed, store and search, and it raises the chance that an answer spans two chunks so that neither alone is sufficient. Doubling it halves the count and makes each vector a blurrier average. Overlap softens boundary cuts at a steady cost of overlap / step extra text, 20% for the 300 and 50 above on a long document. Semantic and contextual chunking add model calls at index time, once per sentence or per chunk.

The first-time mistakes are consistent. Engineers measure size in characters while the model's limit is in tokens, and feed 4,000-character chunks to a 256-token embedder that reads the first quarter. They change the chunker and forget that every stored vector is now stale, so the index must be rebuilt. They drop headings during cleaning and then wonder why chunks are ambiguous. And they pick a size by reading a few chunks instead of measuring retrieval on real questions.

## In production

LangChain's `RecursiveCharacterTextSplitter`, the splitter most tutorials reach for, works the way `chunk_recursive` does: it tries the separators `"\n\n"`, `"\n"`, `" "` and `""` in order. Its defaults are a chunk size of 4,000 and an overlap of 200, measured by `len`, which means characters.

At roughly 4 characters per token that default is about 1,000 tokens per chunk. Paired with an embedding model that truncates at 256 tokens, three quarters of every chunk never reaches the vector, and retrieval quietly degrades with no error anywhere. Before you index, look up your embedding model's maximum input, convert your chunk size to tokens, and set the size explicitly.

## Run it

```bash
python days/day-04-chunking/chunking_demo.py
```

It chunks `pricing.md` three ways and prints the chunk count, the size range and the first chunk of each strategy, plus the opening of the second chunk. Compare how the second chunk starts in each case: mid-sentence for fixed-size, at `### Pro` for recursive, and with the full path `Nimbus Cloud Pricing > Plans > Starter` for heading-aware chunks.

## Exercises

1. Implement **semantic chunking**: split into sentences, embed each, start a new chunk when the cosine
   similarity between neighbours drops below a threshold.
2. Count tokens instead of characters (`client.messages.count_tokens`) and chunk by tokens.
3. Plot a histogram of chunk lengths across the whole handbook for each strategy.
